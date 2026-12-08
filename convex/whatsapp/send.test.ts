// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc, Id } from "../_generated/dataModel";

import { api, internal } from "../_generated/api";
import schema from "../schema";

const auth = vi.hoisted(() => ({ admin: true }));
vi.mock("../lib/adminAuth", () => ({
  requireAdmin: vi.fn(async () => {
    if (!auth.admin) throw new Error("Not authorised");
    return { email: "laura@example.com", emailVerified: true };
  }),
  isAdmin: vi.fn(async () => false),
}));

// Vite writes this folder's own files as "./x.ts"; convex-test needs them under "../whatsapp/".
const modules = Object.fromEntries(
  Object.entries(import.meta.glob("../**/*.ts")).map(([path, load]) => [path.replace(/^\.\//, "../whatsapp/"), load]),
);
const setup = () => convexTest(schema, modules);
type T = ReturnType<typeof setup>;

const NOW = Date.parse("2026-10-01T10:00:00.000Z");
const TO = "+442079460123";
const PARAMS = {
  displayName: "Rae & Cherif",
  events: "the wedding on Saturday 17 July 2027",
  replyBy: "Please reply when you can.",
  button: "token-haddad?s=abc",
};
const ENV = {
  WHATSAPP_TOKEN: "test-token",
  WHATSAPP_PHONE_NUMBER_ID: "123456",
  WHATSAPP_INVITE_TEMPLATE: "invite_template",
  WHATSAPP_TEMPLATE_LANGUAGE: "en_GB",
  WHATSAPP_INVITE_IMAGE_URL: "https://example.com/invite.jpg",
};
const KEYS = [...Object.keys(ENV), "E2E_CAPTURE_EMAILS", "SITE_URL"];

let saved: Record<string, string | undefined> = {};
const fetchMock = vi.fn();

beforeEach(() => {
  auth.admin = true;
  saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  Object.assign(process.env, ENV);
  delete process.env.E2E_CAPTURE_EMAILS;
  process.env.SITE_URL = "https://lauralucien.com";
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const accepted = (id = "wamid.TEST1") => reply(200, { messaging_product: "whatsapp", messages: [{ id }] });
const refused = (status: number, code: number, message = "Meta says no") => reply(status, { error: { code, message } });

let parties = 0;
async function insertParty(t: T, overrides: Partial<Doc<"parties">> = {}) {
  parties++;
  return await t.run((ctx) =>
    ctx.db.insert("parties", {
      importKey: `k${parties}`,
      displayName: "Rae & Cherif",
      surname: "Haddad",
      token: `token-${parties}`,
      headCount: 2,
      plusOneAllowed: false,
      link: "family",
      who: "laura",
      wave: "tier1",
      invitedToPreWedding: false,
      invitedToWedding: true,
      invitedToBrunch: false,
      saveTheDateSent: true,
      earlyDecline: false,
      ...overrides,
    }),
  );
}

async function insertRow(t: T, overrides: Partial<Doc<"sends">> = {}) {
  return await t.run(async (ctx) => {
    const partyId = await ctx.db.insert("parties", {
      importKey: `row${++parties}`,
      displayName: "Rae & Cherif",
      surname: "Haddad",
      token: `row-token-${parties}`,
      headCount: 2,
      plusOneAllowed: false,
      link: "family",
      who: "laura",
      wave: "tier1",
      invitedToPreWedding: false,
      invitedToWedding: true,
      invitedToBrunch: false,
      saveTheDateSent: true,
      earlyDecline: false,
    });
    const campaignId = await ctx.db.insert("campaigns", {
      kind: "invite",
      channel: "whatsapp",
      createdAt: NOW,
      createdBy: "laura@example.com",
      total: 1,
      status: "sending",
      clientRequestId: `req-${parties}`,
    });
    return await ctx.db.insert("sends", {
      partyId,
      channel: "whatsapp",
      kind: "invite",
      to: TO,
      status: "queued",
      sentAt: NOW,
      openCount: 0,
      clickCount: 0,
      campaignId,
      ...overrides,
    });
  });
}

const read = (t: T, id: Id<"sends">) => t.run((ctx) => ctx.db.get(id));
const captured = (t: T) => t.run((ctx) => ctx.db.query("capturedWhatsApp").collect());
const jobs = (t: T) => t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());

async function sendInvite(t: T, sendId: Id<"sends">, wait = 10_000) {
  const done = t.action(internal.whatsapp.send.sendInvite, { sendId, to: TO, params: PARAMS });
  await vi.advanceTimersByTimeAsync(wait);
  await done;
}

describe("sendInvite against Meta", () => {
  it("posts the template once and records Meta's message id", async () => {
    const t = setup();
    const sendId = await insertRow(t);
    fetchMock.mockResolvedValueOnce(accepted("wamid.TEST1"));

    await sendInvite(t, sendId);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v27.0/123456/messages");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-token");
    expect(JSON.parse(init.body as string)).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: TO,
      type: "template",
      biz_opaque_callback_data: sendId,
      template: {
        name: "invite_template",
        language: { code: "en_GB" },
        components: [
          { type: "header", parameters: [{ type: "image", image: { link: ENV.WHATSAPP_INVITE_IMAGE_URL } }] },
          {
            type: "body",
            parameters: [
              { type: "text", parameter_name: "display_name", text: PARAMS.displayName },
              { type: "text", parameter_name: "events", text: PARAMS.events },
              { type: "text", parameter_name: "reply_by", text: PARAMS.replyBy },
            ],
          },
          { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: PARAMS.button }] },
        ],
      },
    });
    const row = await read(t, sendId);
    expect(row).toMatchObject({ status: "sent", waMessageId: "wamid.TEST1" });
    expect(row?.uncertain).toBeUndefined();
  });

  it.each([
    ["HTTP 429", 429, 130429],
    ["130429", 400, 130429],
  ])("tries a rate limit (%s) three times in all, then fails with Meta's code", async (_name, status, code) => {
    const t = setup();
    const sendId = await insertRow(t);
    fetchMock.mockImplementation(async () => refused(status, code, "Rate limit hit"));

    await sendInvite(t, sendId);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(await read(t, sendId)).toMatchObject({
      status: "failed",
      errorCode: code,
      error: `Rate limit hit (${code})`,
    });
  });

  it("tries the pair limit (131056) again over 6 s later", async () => {
    const t = setup();
    const sendId = await insertRow(t);
    fetchMock.mockResolvedValueOnce(refused(400, 131056)).mockResolvedValueOnce(accepted("wamid.PAIR"));

    await sendInvite(t, sendId, 1_000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await read(t, sendId)).toMatchObject({ status: "queued" });
    const [job] = (await jobs(t)).filter((row) => row.name === "whatsapp/send:sendInvite");
    expect(job?.scheduledTime).toBeGreaterThan(NOW + 6_000);
    expect(job?.args).toMatchObject([{ sendId, tries: 2 }]);

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await read(t, sendId)).toMatchObject({ status: "sent", waMessageId: "wamid.PAIR" });
  });

  it("counts every limited try toward three POSTs in all, however the limits mix", async () => {
    const t = setup();
    const sendId = await insertRow(t);
    fetchMock
      .mockResolvedValueOnce(refused(429, 130429))
      .mockResolvedValueOnce(refused(400, 131056))
      .mockResolvedValue(refused(429, 130429));

    await sendInvite(t, sendId);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(await read(t, sendId)).toMatchObject({ status: "failed", errorCode: 130429 });
  });

  it("does not post again when Stop lands between tries", async () => {
    const t = setup();
    const sendId = await insertRow(t);
    fetchMock.mockImplementation(async () => refused(429, 130429));

    await sendInvite(t, sendId, 100);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await t.run((ctx) => ctx.db.patch(sendId, { status: "cancelled" }));
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await read(t, sendId)).toMatchObject({ status: "cancelled" });
  });

  it("sends on the retry when a rate limit clears", async () => {
    const t = setup();
    const sendId = await insertRow(t);
    fetchMock.mockResolvedValueOnce(refused(429, 130429)).mockResolvedValueOnce(accepted("wamid.RETRY"));

    await sendInvite(t, sendId);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await read(t, sendId)).toMatchObject({ status: "sent", waMessageId: "wamid.RETRY" });
  });

  it("fails a plain 429 with no error body, without a code", async () => {
    const t = setup();
    const sendId = await insertRow(t);
    fetchMock.mockImplementation(async () => reply(429, {}));

    await sendInvite(t, sendId);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const row = await read(t, sendId);
    expect(row).toMatchObject({ status: "failed", error: "Meta could not send this message." });
    expect(row?.errorCode).toBeUndefined();
  });

  it.each([
    [131026, "This number is not on WhatsApp, or cannot get messages."],
    [131048, "Meta limited the number for spam: too many people blocked or reported it."],
    [131049, "Meta held it back so people do not get too many business messages."],
    [132001, "Meta refused the template: check it is approved and its parameters match."],
    [100, "Invalid parameter (100)"],
  ])("fails once, without retrying, on Meta's code %s", async (code, reason) => {
    const t = setup();
    const sendId = await insertRow(t);
    fetchMock.mockResolvedValueOnce(refused(400, code, "Invalid parameter"));

    await sendInvite(t, sendId);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await read(t, sendId)).toMatchObject({ status: "failed", errorCode: code, error: reason });
  });

  it("calls a dropped connection uncertain: sent, but not known to have gone", async () => {
    const t = setup();
    const sendId = await insertRow(t);
    fetchMock.mockRejectedValueOnce(new Error("socket hang up"));

    await sendInvite(t, sendId);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const row = await read(t, sendId);
    expect(row).toMatchObject({ status: "sent", uncertain: true });
    expect(row?.waMessageId).toBeUndefined();
  });

  it("calls a call that is given up after 15 seconds uncertain", async () => {
    const t = setup();
    const sendId = await insertRow(t);
    fetchMock.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );

    await sendInvite(t, sendId, 15_001);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await read(t, sendId)).toMatchObject({ status: "sent", uncertain: true });
  });

  it("calls a success with no message id, or a server error with no code, uncertain", async () => {
    const t = setup();
    const noId = await insertRow(t);
    const serverError = await insertRow(t);
    fetchMock.mockResolvedValueOnce(reply(200, { messages: [] })).mockResolvedValueOnce(reply(502, {}));

    await sendInvite(t, noId);
    await sendInvite(t, serverError);

    expect(await read(t, noId)).toMatchObject({ status: "sent", uncertain: true });
    expect(await read(t, serverError)).toMatchObject({ status: "sent", uncertain: true });
  });

  it.each(Object.keys(ENV))("fails with a plain line when %s is not set, without calling Meta", async (key) => {
    const t = setup();
    const sendId = await insertRow(t);
    delete process.env[key];

    await sendInvite(t, sendId);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await read(t, sendId)).toMatchObject({ status: "failed", error: "WhatsApp is not set up" });
  });

  it("does nothing for a row that Stop already cancelled", async () => {
    const t = setup();
    const sendId = await insertRow(t, { status: "cancelled", cancelKind: "stopped" });

    await sendInvite(t, sendId);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await read(t, sendId)).toMatchObject({ status: "cancelled" });
  });
});

describe("sendInvite in capture mode", () => {
  beforeEach(() => {
    process.env.E2E_CAPTURE_EMAILS = "1";
  });

  it("writes capturedWhatsApp and marks the row sent, without calling Meta or needing credentials", async () => {
    const t = setup();
    const sendId = await insertRow(t);
    for (const key of Object.keys(ENV)) delete process.env[key];

    await sendInvite(t, sendId);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await captured(t)).toMatchObject([{ to: TO, params: PARAMS }]);
    const row = await read(t, sendId);
    expect(row).toMatchObject({ status: "sent" });
    expect(row?.uncertain).toBeUndefined();
  });

  it("still leaves a stopped row alone", async () => {
    const t = setup();
    const sendId = await insertRow(t, { status: "cancelled", cancelKind: "stopped" });

    await sendInvite(t, sendId);

    expect(await captured(t)).toHaveLength(0);
  });
});

describe("sendTestWhatsApp", () => {
  const test = (t: T, partyId: Id<"parties">, to: string) =>
    t.action(api.whatsapp.send.sendTestWhatsApp, { partyId, to });

  it("captures a test copy with the test link, and writes no send row", async () => {
    process.env.E2E_CAPTURE_EMAILS = "1";
    const t = setup();
    const partyId = await insertParty(t, { token: "token-test" });

    expect(await test(t, partyId, "+44 20 7946 0123")).toEqual({ ok: true });

    expect(await captured(t)).toMatchObject([{ to: TO, params: { button: "token-test?test=1" } }]);
    expect(await t.run((ctx) => ctx.db.query("sends").collect())).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks for exactly one readable number", async () => {
    const t = setup();
    const partyId = await insertParty(t);

    for (const to of ["", "07123 456789", "+442079460123, +442079460456", "+442079460123, nonsense"]) {
      const result = await test(t, partyId, to);
      expect(result).toMatchObject({ ok: false, reason: expect.stringMatching(/one phone number/) });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends with the site's cover picture while the invitation picture is not set", async () => {
    const t = setup();
    const partyId = await insertParty(t);
    delete process.env.WHATSAPP_INVITE_IMAGE_URL;
    fetchMock.mockResolvedValueOnce(accepted());

    expect(await test(t, partyId, TO)).toEqual({ ok: true });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.template.components[0].parameters[0].image.link).toBe("https://lauralucien.com/og-cover.jpg");
    expect(body.biz_opaque_callback_data).toBeUndefined();
    expect(body.template.components[2].parameters[0].text).toMatch(/\?test=1$/);
  });

  it("gives Meta's reason when it refuses, and admits when it did not answer", async () => {
    const t = setup();
    const partyId = await insertParty(t);
    fetchMock.mockResolvedValueOnce(refused(400, 131026)).mockRejectedValueOnce(new Error("offline"));

    expect(await test(t, partyId, TO)).toEqual({
      ok: false,
      reason: "This number is not on WhatsApp, or cannot get messages.",
    });
    expect(await test(t, partyId, TO)).toMatchObject({ ok: false, reason: expect.stringMatching(/did not answer/) });
  });

  it("says so when WhatsApp is not set up", async () => {
    const t = setup();
    const partyId = await insertParty(t);
    delete process.env.WHATSAPP_TOKEN;

    expect(await test(t, partyId, TO)).toEqual({ ok: false, reason: "WhatsApp is not set up on this deployment." });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("preview", () => {
  it("gives the admin one party's words and the picture, never the link's token", async () => {
    const t = setup();
    const partyId = await insertParty(t, { token: "token-secret" });

    const message = await t.query(api.whatsapp.send.preview, { partyId });

    expect(message).toEqual({
      displayName: "Rae & Cherif",
      events: "the Wedding on Saturday 17 July 2027",
      replyBy: expect.stringMatching(/^Please reply/),
      imageUrl: ENV.WHATSAPP_INVITE_IMAGE_URL,
    });
    expect(JSON.stringify(message)).not.toContain("token-secret");
  });

  it("uses the site's cover picture while the invitation picture is not set", async () => {
    const t = setup();
    const partyId = await insertParty(t);
    delete process.env.WHATSAPP_INVITE_IMAGE_URL;

    expect(await t.query(api.whatsapp.send.preview, { partyId })).toMatchObject({
      imageUrl: "https://lauralucien.com/og-cover.jpg",
    });
  });

  it("refuses anyone who is not an admin", async () => {
    const t = setup();
    const partyId = await insertParty(t);
    auth.admin = false;

    await expect(t.query(api.whatsapp.send.preview, { partyId })).rejects.toThrow(/Not authorised/);
  });

  it("says so when the party is gone", async () => {
    const t = setup();
    const partyId = await insertParty(t);
    await t.run((ctx) => ctx.db.delete(partyId));

    await expect(t.query(api.whatsapp.send.preview, { partyId })).rejects.toThrow(/no longer exists/);
  });
});

describe("the account read and starting a run", () => {
  const account = (limit: string, quality: string) =>
    reply(200, { whatsapp_business_manager_messaging_limit: limit, quality_rating: quality });

  it("reads the daily limit and quality from Meta", async () => {
    const t = setup();
    fetchMock.mockResolvedValueOnce(account("TIER_1K", "YELLOW"));

    expect(await t.action(api.whatsapp.send.whatsAppAccount, {})).toEqual({ limit: 1000, quality: "yellow" });

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://graph.facebook.com/v27.0/123456?fields=whatsapp_business_manager_messaging_limit,quality_rating",
    );
  });

  it("falls back to 250 and unknown when it cannot read the account", async () => {
    const t = setup();
    const read = () => t.action(api.whatsapp.send.whatsAppAccount, {});

    fetchMock.mockResolvedValueOnce(account("NOT_SET", "GREEN"));
    expect(await read()).toEqual({ limit: 250, quality: "green" });
    fetchMock.mockResolvedValueOnce(reply(500, {}));
    expect(await read()).toEqual({ limit: 250, quality: "unknown" });
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect(await read()).toEqual({ limit: 250, quality: "unknown" });
    delete process.env.WHATSAPP_TOKEN;
    expect(await read()).toEqual({ limit: 250, quality: "unknown" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not call Meta in capture mode", async () => {
    process.env.E2E_CAPTURE_EMAILS = "1";
    const t = setup();

    expect(await t.action(api.whatsapp.send.whatsAppAccount, {})).toEqual({ limit: 250, quality: "unknown" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("starts a run with the limit it read from Meta, not one the client names", async () => {
    const t = setup();
    const ids = [
      await insertParty(t, { contactPhone: "+442079460111" }),
      await insertParty(t, { contactPhone: "+442079460222" }),
    ];
    fetchMock.mockResolvedValueOnce(account("TIER_50", "GREEN"));

    const result = await t.action(api.whatsapp.send.startWhatsAppCampaign, {
      kind: "invite",
      partyIds: ids,
      clientRequestId: "start-1",
    });

    expect(result).toMatchObject({ total: 2, duplicate: false });
    const dispatch = (await jobs(t)).filter((job) => job.name === "campaigns:dispatch");
    expect(dispatch).toHaveLength(2);
    for (const job of dispatch) expect(job.args).toMatchObject([{ limit: 50 }]);
    expect(await t.run((ctx) => ctx.db.query("campaigns").collect())).toMatchObject([
      { channel: "whatsapp", total: 2 },
    ]);
  });

  it("refuses to start without the invitation picture", async () => {
    const t = setup();
    const ids = [await insertParty(t, { contactPhone: "+442079460111" })];
    delete process.env.WHATSAPP_INVITE_IMAGE_URL;
    fetchMock.mockResolvedValueOnce(account("TIER_50", "GREEN"));

    await expect(
      t.action(api.whatsapp.send.startWhatsAppCampaign, { kind: "invite", partyIds: ids, clientRequestId: "start-2" }),
    ).rejects.toThrow(/WHATSAPP_INVITE_IMAGE_URL/);
    expect(await t.run((ctx) => ctx.db.query("sends").collect())).toHaveLength(0);
  });
});
