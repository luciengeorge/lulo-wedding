// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, expect, it, vi } from "vitest";

import { api, components } from "./_generated/api";
import authSchema from "./betterAuth/schema";
import schema from "./schema";

// The admin module also imports campaign dates from the unrelated RSVP handlers.
vi.mock("./rsvp", () => ({ EVENT_DATES: {} }));

const modules = import.meta.glob("./**/*.ts");
const authModules = import.meta.glob("./betterAuth/**/*.ts");
const details = {
  bank: "Sample Bank",
  holder: "Sample Recipient",
  currency: "eur",
  iban: "fr49 " + "0".repeat(22) + "1",
  bic: "test fr pp",
};
const publish = { slot: "france", previous: null, details } as const;

async function setup({ verified = true, impersonated = false } = {}) {
  const t = convexTest(schema, modules);
  t.registerComponent("betterAuth", authSchema, authModules);
  const email = "owner@example.test";
  vi.stubEnv("ADMIN_EMAILS", email);
  const times = { createdAt: Date.now(), updatedAt: Date.now() };
  const user = await t.mutation(components.betterAuth.adapter.create, {
    input: { model: "user", data: { ...times, name: "Owner", email, emailVerified: verified } },
  });
  const session = await t.mutation(components.betterAuth.adapter.create, {
    input: {
      model: "session",
      data: {
        ...times,
        userId: user._id,
        expiresAt: Date.now() + 60000,
        token: "sample-session",
        impersonatedBy: impersonated ? "team" : null,
      },
    },
  });
  vi.stubEnv("GIFT_REGISTRY_OWNER_ID", user._id);
  const owner = t.withIdentity({ subject: user._id, sessionId: session._id });
  return { t, owner };
}

afterEach(() => vi.unstubAllEnvs());

it("requires a verified owner, including for direct mutations", async () => {
  const { t, owner } = await setup();
  expect(await owner.query(api.admin.giftEditor)).toBe(true);
  await expect(t.mutation(api.admin.saveGiftAccount, publish)).rejects.toThrow();
  for (const id of ["", "different-admin"]) {
    vi.stubEnv("GIFT_REGISTRY_OWNER_ID", id);
    expect(await owner.query(api.admin.giftEditor)).toBe(false);
    await expect(owner.query(api.admin.giftAccounts)).rejects.toThrow("Not authorised");
    await expect(owner.mutation(api.admin.saveGiftAccount, publish)).rejects.toThrow("Not authorised");
  }
});

it.each([{ verified: false }, { impersonated: true }])("refuses an unsafe session %o", async (options) => {
  const { owner } = await setup(options);
  await expect(owner.mutation(api.admin.saveGiftAccount, publish)).rejects.toThrow("Not authorised");
});

it("checks the invitation again for details and retires old links on edit or removal", async () => {
  const { t, owner } = await setup();
  const token = "sample-invite";
  const party = await t.run((ctx) =>
    ctx.db.insert("parties", {
      token,
      importKey: "sample",
      displayName: "Sample",
      surname: "",
      headCount: 1,
      plusOneAllowed: false,
      link: "family",
      who: "mutual",
      wave: "tier1",
      invitedToWedding: true,
      invitedToPreWedding: false,
      invitedToBrunch: false,
      saveTheDateSent: false,
      earlyDecline: false,
    }),
  );
  await owner.mutation(api.admin.saveGiftAccount, publish);
  const [account] = await owner.query(api.admin.giftAccounts);
  const id = account.id;
  expect(await t.query(api.admin.giftLabels, { token })).toEqual([{ id, bank: details.bank, currency: "EUR" }]);
  await expect(t.query(api.admin.giftLabels, {})).rejects.toThrow();
  await expect(t.query(api.admin.publishedGift, { id, token: "wrong" })).rejects.toThrow();
  expect(await t.query(api.admin.publishedGift, { id, token })).toEqual({
    ...details,
    iban: details.iban.replace(" ", "").toUpperCase(),
    currency: "EUR",
    bic: "TESTFRPP",
  });
  await expect(owner.mutation(api.admin.saveGiftAccount, publish)).rejects.toThrow("changed");
  await expect(owner.mutation(api.admin.saveGiftAccount, { ...publish, slot: "revolut" })).rejects.toThrow(
    "already listed",
  );
  await owner.mutation(api.admin.saveGiftAccount, {
    ...publish,
    previous: id,
    details: { ...details, bank: "Example" },
  });
  expect(await t.query(api.admin.publishedGift, { id, token })).toBeNull();
  const [replacement] = await owner.query(api.admin.giftAccounts);
  await t.run((ctx) => ctx.db.delete(party));
  await expect(t.query(api.admin.publishedGift, { id: replacement.id, token })).rejects.toThrow();
  await owner.mutation(api.admin.saveGiftAccount, { ...publish, previous: replacement.id, details: null });
  expect(await owner.query(api.admin.giftLabels, {})).toEqual([]);
});

it("rejects malformed or incomplete accounts before publishing", async () => {
  const { owner } = await setup();
  for (const patch of [
    { iban: details.iban.replace("49", "50") },
    { bic: "x" },
    { currency: "ZZZ" },
    { holder: " " },
    { bank: "" },
  ]) {
    await expect(
      owner.mutation(api.admin.saveGiftAccount, { ...publish, details: { ...details, ...patch } }),
    ).rejects.toThrow("Check the bank details");
  }
  expect(await owner.query(api.admin.giftAccounts)).toEqual([]);
});

it("lists Revolut first and keeps the original details on a rejected change", async () => {
  const { owner } = await setup();
  await owner.mutation(api.admin.saveGiftAccount, publish);
  await owner.mutation(api.admin.saveGiftAccount, {
    slot: "revolut",
    previous: null,
    details: { ...details, bank: "Revolut", iban: "LT86" + "0".repeat(15) + "1", bic: "TESTLT22" },
  });
  const labels = await owner.query(api.admin.giftLabels, {});
  expect(labels.map(({ bank }) => bank)).toEqual(["Revolut", details.bank]);
  const id = labels[0].id;
  await expect(owner.mutation(api.admin.saveGiftAccount, { slot: "revolut", previous: id, details })).rejects.toThrow(
    "already listed",
  );
  expect(await owner.query(api.admin.publishedGift, { id })).toMatchObject({ bank: "Revolut" });
});

it("publishes multiple currencies for one IBAN and checks for duplicates beyond the first row", async () => {
  const { owner } = await setup();
  for (const currency of ["EUR", "USD", "GBP"]) {
    await owner.mutation(api.admin.saveGiftAccount, {
      slot: currency,
      previous: null,
      details: {
        ...details,
        currency,
        ...(currency === "GBP" ? { sortCode: "00-00-12", accountNumber: "0000 0001" } : {}),
      },
    });
  }
  const labels = await owner.query(api.admin.giftLabels, {});
  expect(labels.map((label) => label.currency)).toEqual(["EUR", "USD", "GBP"]);
  expect(await owner.query(api.admin.publishedGift, { id: labels[2].id })).toMatchObject({
    sortCode: "000012",
    accountNumber: "00000001",
  });
  await expect(
    owner.mutation(api.admin.saveGiftAccount, {
      slot: "duplicate",
      previous: null,
      details: { ...details, currency: "usd" },
    }),
  ).rejects.toThrow("already listed");
  await expect(
    owner.mutation(api.admin.saveGiftAccount, {
      slot: "local",
      previous: null,
      details: {
        ...details,
        iban: "LT86" + "0".repeat(15) + "1",
        currency: "GBP",
        sortCode: "000012",
        accountNumber: "00000001",
      },
    }),
  ).rejects.toThrow("already listed");
});

it("requires both UK fields, checks their lengths and keeps them off other currencies", async () => {
  const { owner } = await setup();
  const uk = { ...details, currency: "GBP", sortCode: "000012", accountNumber: "00000001" };
  for (const patch of [
    { sortCode: "" },
    { accountNumber: "" },
    { sortCode: "00001X" },
    { accountNumber: "000000001" },
    { currency: "USD" },
  ]) {
    await expect(
      owner.mutation(api.admin.saveGiftAccount, {
        ...publish,
        details: { ...uk, ...patch },
      }),
    ).rejects.toThrow("Check the bank details");
  }
});
