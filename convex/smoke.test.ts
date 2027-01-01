import type { RegisteredMutation } from "convex/server";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MutationCtx } from "./_generated/server";

import { matches, nameKeys } from "../src/lib/name-search";
import { reset as registeredReset, seed as registeredSeed } from "./smoke";

vi.mock("./cards/store", () => ({ deleteCardFile: vi.fn() }));
vi.mock("./rateLimiter", () => ({ rateLimiter: { reset: vi.fn(async () => undefined) } }));

type Row = Record<string, unknown> & { _id: string };
type Handler = { _handler: (ctx: MutationCtx, args: Record<string, never>) => Promise<{ token: string }> };
// Convex strips this internal method from its published declarations.
const handlerOf = (mutation: RegisteredMutation<"internal", Record<string, never>, unknown>) =>
  mutation as unknown as Handler;
const seed = handlerOf(registeredSeed);
const reset = handlerOf(registeredReset);

/** Just enough of a database for the seed: rows by table, found by one indexed field. */
function fakeDb() {
  const tables: Record<string, Row[]> = {
    parties: [],
    guests: [],
    sends: [],
    visits: [],
    visitSummaries: [],
    giftAccounts: [],
  };
  let next = 0;
  const db = {
    query: (table: string) => ({
      first: async () => tables[table]?.[0] ?? null,
      withIndex: (_name: string, where: (q: { eq: (field: string, value: unknown) => unknown }) => unknown) => {
        let found: Row[] = [];
        where({ eq: (field, value) => (found = (tables[table] as Row[]).filter((row) => row[field] === value)) });
        return { collect: async () => found, first: async () => found[0] ?? null };
      },
    }),
    insert: async (table: string, row: Record<string, unknown>) => {
      const _id = `${table}-${next++}`;
      (tables[table] as Row[]).push({ ...row, _id });
      return _id;
    },
    delete: async (id: string) => {
      for (const table of Object.keys(tables)) tables[table] = (tables[table] as Row[]).filter((row) => row._id !== id);
    },
  };
  return {
    ctx: { db } as unknown as MutationCtx,
    parties: () => tables.parties as Row[],
    accounts: () => tables.giftAccounts as Row[],
    summaries: () => tables.visitSummaries as Row[],
  };
}

describe("what a preview is seeded with", () => {
  beforeEach(() => vi.stubEnv("E2E_CAPTURE_EMAILS", "1"));
  afterEach(() => vi.unstubAllEnvs());

  it("has the smoke party for the wedding alone, and one party invited to everything", async () => {
    const { ctx, parties } = fakeDb();
    await seed._handler(ctx, {});
    // A second deploy to the same preview adds nothing.
    await seed._handler(ctx, {});

    expect(parties().map((party) => party.displayName)).toEqual(["Whole & Weekend", "Smoke & Test"]);
    const [weekend, smoke] = parties() as [Row, Row];
    expect(weekend).toMatchObject({ invitedToPreWedding: true, invitedToWedding: true, invitedToBrunch: true });
    expect(smoke).toMatchObject({ invitedToPreWedding: false, invitedToWedding: true, invitedToBrunch: false });
    expect(weekend.token).not.toBe(smoke.token);
  });

  it("adds two sample accounts once and leaves existing details alone", async () => {
    const { ctx, accounts } = fakeDb();
    await seed._handler(ctx, {});
    expect(accounts()).toMatchObject([
      { slot: "revolut", details: { iban: expect.stringMatching(/^LT00X+$/) } },
      { slot: "france", details: { iban: expect.stringMatching(/^FR00X+$/) } },
    ]);
    accounts().pop();
    await seed._handler(ctx, {});
    expect(accounts()).toHaveLength(1);
  });

  it("finds each by its own name and not by the other's", async () => {
    const { ctx, parties } = fakeDb();
    await seed._handler(ctx, {});
    const found = (typed: string) =>
      parties()
        .filter((party) => matches(typed, nameKeys(party as unknown as { displayName: string; surname: string }, [])))
        .map((party) => party.displayName);

    expect(found("Whole Weekend")).toEqual(["Whole & Weekend"]);
    expect(found("Smoke Test")).toEqual(["Smoke & Test"]);
    expect(found("Smoke Preview")).toEqual(["Smoke & Test"]);
  });

  it("leaves the weekend party as it is when the smoke test resets its own", async () => {
    const { ctx, parties } = fakeDb();
    await seed._handler(ctx, {});
    const before = parties().find((party) => party.displayName === "Whole & Weekend");
    const first = parties().find((party) => party.displayName === "Smoke & Test");
    const again = await reset._handler(ctx, {});

    expect(parties().find((party) => party.displayName === "Whole & Weekend")).toEqual(before);
    expect(again.token).not.toBe(first?.token);
    expect(parties()).toHaveLength(2);
  });

  it("only removes visit summaries belonging to the smoke party on reset", async () => {
    const { ctx, parties, summaries } = fakeDb();
    await seed._handler(ctx, {});
    for (const party of parties()) {
      summaries().push({ _id: `summary-${party._id}`, partyId: party._id, count: 1, lastAt: 123 });
    }
    const weekend = parties().find((party) => party.displayName === "Whole & Weekend");
    await reset._handler(ctx, {});
    expect(summaries().map((row) => row.partyId)).toEqual([weekend?._id]);
  });

  it("refuses anywhere mail is not captured", async () => {
    vi.stubEnv("E2E_CAPTURE_EMAILS", "");
    const { ctx, parties } = fakeDb();
    await expect(seed._handler(ctx, {})).rejects.toThrow(/not a preview/);
    expect(parties()).toHaveLength(0);
  });
});
