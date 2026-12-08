// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc, Id } from "../_generated/dataModel";

import { api, internal } from "../_generated/api";
import schema from "../schema";
import { ART_VERSION, isCardCurrent } from "./store";

const auth = vi.hoisted(() => ({ admin: true }));
vi.mock("../lib/adminAuth", () => ({
  requireAdmin: vi.fn(async () => {
    if (!auth.admin) throw new Error("Not authorised");
    return { email: "laura@example.com", emailVerified: true };
  }),
  isAdmin: vi.fn(async () => auth.admin),
}));

// Vite writes this folder's own files as "./x.ts"; convex-test needs them under "../cards/".
const modules = Object.fromEntries(
  Object.entries(import.meta.glob("../**/*.ts")).map(([path, load]) => [path.replace(/^\.\//, "../cards/"), load]),
);
const setup = () => convexTest(schema, modules);
type T = ReturnType<typeof setup>;

type PartyFields = Omit<Doc<"parties">, "_id" | "_creationTime">;
const PARTY: PartyFields = {
  importKey: "rae|haddad",
  displayName: "Rae & Cherif",
  surname: "Haddad",
  token: "token-haddad",
  headCount: 2,
  plusOneAllowed: false,
  link: "family",
  who: "laura",
  wave: "tier2",
  invitedToPreWedding: false,
  invitedToWedding: true,
  invitedToBrunch: false,
  saveTheDateSent: false,
  earlyDecline: false,
};

let count = 0;
const insertParty = (t: T, overrides: Partial<PartyFields> = {}) =>
  t.run((ctx) => ctx.db.insert("parties", { ...PARTY, importKey: `k${++count}`, token: `t${count}`, ...overrides }));

const storeFile = (t: T) => t.run((ctx) => ctx.storage.store(new Blob(["png"], { type: "image/png" })));
const fileExists = (t: T, id: Id<"_storage">) => t.run(async (ctx) => (await ctx.db.system.get(id)) !== null);
const cardOf = (t: T, id: Id<"parties">) => t.run(async (ctx) => (await ctx.db.get(id))?.card ?? null);

beforeEach(() => {
  auth.admin = true;
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("isCardCurrent", () => {
  const party = (card?: Doc<"parties">["card"]) => ({ ...PARTY, _id: "p1", _creationTime: 1, card }) as Doc<"parties">;
  const storageId = "s1" as Id<"_storage">;

  it("needs a card drawn for the party's display name in the current art", () => {
    expect(isCardCurrent(party())).toBe(false);
    expect(isCardCurrent(party({ storageId, name: "Rae & Cherif", art: ART_VERSION }))).toBe(true);
    expect(isCardCurrent(party({ storageId, name: "Rae", art: ART_VERSION }))).toBe(false);
    expect(isCardCurrent(party({ storageId, name: "Rae & Cherif", art: "old-art" }))).toBe(false);
  });
});

describe("saveCard", () => {
  it("drops the new file when the party was renamed while it was drawn", async () => {
    const t = setup();
    const partyId = await insertParty(t, { displayName: "Rae & Cherif Haddad" });
    const storageId = await storeFile(t);

    await t.mutation(internal.cards.store.saveCard, { partyId, storageId, name: "Rae & Cherif" });

    expect(await fileExists(t, storageId)).toBe(false);
    expect(await cardOf(t, partyId)).toBeNull();
  });

  it("drops the new file when the card is already current", async () => {
    const t = setup();
    const kept = await storeFile(t);
    const partyId = await insertParty(t, { card: { storageId: kept, name: "Rae & Cherif", art: ART_VERSION } });
    const storageId = await storeFile(t);

    await t.mutation(internal.cards.store.saveCard, { partyId, storageId, name: "Rae & Cherif" });

    expect(await fileExists(t, storageId)).toBe(false);
    expect(await cardOf(t, partyId)).toEqual({ storageId: kept, name: "Rae & Cherif", art: ART_VERSION });
  });

  it("replaces a stale card and deletes its old file", async () => {
    const t = setup();
    const old = await storeFile(t);
    const partyId = await insertParty(t, { card: { storageId: old, name: "Rae", art: ART_VERSION } });
    const storageId = await storeFile(t);

    await t.mutation(internal.cards.store.saveCard, { partyId, storageId, name: "Rae & Cherif" });

    expect(await fileExists(t, old)).toBe(false);
    expect(await cardOf(t, partyId)).toEqual({ storageId, name: "Rae & Cherif", art: ART_VERSION });
  });
});

describe("listParties", () => {
  it("returns a party that has a card", async () => {
    const t = setup();
    const storageId = await storeFile(t);
    await insertParty(t, { card: { storageId, name: "Rae & Cherif", art: ART_VERSION } });

    const { rows } = await t.query(api.admin.listParties, {});

    expect(rows[0]?.card).toEqual({ storageId, name: "Rae & Cherif", art: ART_VERSION });
  });
});

describe("redrawCards", () => {
  it("schedules only the parties whose card is missing or stale", async () => {
    const t = setup();
    const current = await storeFile(t);
    await insertParty(t, { card: { storageId: current, name: "Rae & Cherif", art: ART_VERSION } });
    await insertParty(t);
    const stale = await storeFile(t);
    await insertParty(t, { card: { storageId: stale, name: "Rae & Cherif", art: "old-art" } });

    expect(await t.mutation(api.cards.store.redrawCards, {})).toBe(2);
    const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(jobs).toHaveLength(2);
  });

  it("needs an admin", async () => {
    const t = setup();
    await insertParty(t);
    auth.admin = false;

    await expect(t.mutation(api.cards.store.redrawCards, {})).rejects.toThrow("Not authorised");
  });
});

describe("drawStaleCards", () => {
  afterEach(() => {
    delete process.env.E2E_CAPTURE_EMAILS;
  });

  it("draws the missing and stale cards with nobody signed in, as the cron runs it", async () => {
    const t = setup();
    auth.admin = false;
    await insertParty(t);
    const stale = await storeFile(t);
    await insertParty(t, { card: { storageId: stale, name: "Rae & Cherif", art: "old-art" } });

    expect(await t.mutation(internal.cards.store.drawStaleCards, {})).toBe(2);
    const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(jobs.map((job) => job.name)).toEqual(["cards/render:renderCard", "cards/render:renderCard"]);
  });

  it("leaves test deployments alone", async () => {
    const t = setup();
    process.env.E2E_CAPTURE_EMAILS = "1";
    await insertParty(t);

    expect(await t.mutation(internal.cards.store.drawStaleCards, {})).toBe(0);
    expect(await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).toHaveLength(0);
  });
});
