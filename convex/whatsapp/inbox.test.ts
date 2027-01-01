// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc, Id } from "../_generated/dataModel";

import { api, internal } from "../_generated/api";
import { requireAdmin } from "../lib/adminAuth";
import schema from "../schema";

vi.mock("../lib/adminAuth", () => ({
  requireAdmin: vi.fn(async () => ({ email: "laura@example.com", emailVerified: true })),
  isAdmin: vi.fn(async () => false),
}));

// Vite writes this folder's own files as "./x.ts"; convex-test needs them under "../whatsapp/".
const modules = Object.fromEntries(
  Object.entries(import.meta.glob("../**/*.ts")).map(([path, load]) => [path.replace(/^\.\//, "../whatsapp/"), load]),
);
const setup = () => convexTest(schema, modules);
type T = ReturnType<typeof setup>;

const NOW = Date.parse("2026-10-01T10:00:00.000Z");
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const SECRET = "test-app-secret";
const VERIFY_TOKEN = "test-verify-token";
const KEYS = ["WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "SUPPORT_EMAIL", "SITE_URL"];

let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
  process.env.WHATSAPP_APP_SECRET = SECRET;
  process.env.WHATSAPP_VERIFY_TOKEN = VERIFY_TOKEN;
  process.env.SUPPORT_EMAIL = "support@example.com";
  process.env.SITE_URL = "https://lauralucien.com";
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  for (const key of KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
  vi.useRealTimers();
});

const seconds = (offset = 0) => String(Math.floor(NOW / 1000) + offset);

type Status = {
  id: string;
  status: string;
  timestamp?: string;
  recipient_id?: string;
  biz_opaque_callback_data?: string;
  errors?: { code?: number; title?: string }[];
};

const payload = (...changes: { field: string; value: object }[]) =>
  JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "waba-1", changes }] });
const statusBody = (...statuses: Status[]) =>
  payload({ field: "messages", value: { messaging_product: "whatsapp", statuses } });
const qualityBody = (event: string) =>
  payload({ field: "phone_number_quality_update", value: { display_phone_number: "447700900000", event } });
const accountBody = (event: string) => payload({ field: "account_update", value: { event } });

const receive = (t: T, body: string) => t.mutation(internal.whatsapp.inbox.receive, { body });

let count = 0;
async function insertParty(t: T) {
  count++;
  return await t.run((ctx) =>
    ctx.db.insert("parties", {
      importKey: `k${count}`,
      displayName: "Rae & Cherif",
      surname: "Haddad",
      token: `token-${count}`,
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
    }),
  );
}

async function insertCampaign(t: T) {
  return await t.run((ctx) =>
    ctx.db.insert("campaigns", {
      kind: "invite",
      channel: "whatsapp",
      createdAt: NOW,
      createdBy: "laura@example.com",
      total: 4,
      status: "sending",
      clientRequestId: `req-${++count}`,
    }),
  );
}

async function insertSend(t: T, overrides: Partial<Doc<"sends">> = {}, partyId?: Id<"parties">) {
  const party = partyId ?? (await insertParty(t));
  return await t.run((ctx) =>
    ctx.db.insert("sends", {
      partyId: party,
      channel: "whatsapp",
      kind: "invite",
      to: "+442079460123",
      status: "sent",
      sentAt: NOW,
      openCount: 0,
      clickCount: 0,
      ...overrides,
    }),
  );
}

const read = (t: T, id: Id<"sends">) => t.run((ctx) => ctx.db.get(id));
const campaignOf = (t: T, id: Id<"campaigns">) => t.run((ctx) => ctx.db.get(id));
const alerts = async (t: T) =>
  (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter(
    (job) => job.name === "email/send:sendEmail",
  );

describe("receiving statuses", () => {
  it("finds the row by the id sent as callback data and applies the status", async () => {
    const t = setup();
    const sendId = await insertSend(t, { status: "queued" });

    await receive(
      t,
      statusBody({ id: "wamid.1", status: "sent", timestamp: seconds(), biz_opaque_callback_data: sendId }),
    );
    expect(await read(t, sendId)).toMatchObject({ status: "sent", waMessageId: "wamid.1" });

    await receive(
      t,
      statusBody({ id: "wamid.1", status: "delivered", timestamp: seconds(5), biz_opaque_callback_data: sendId }),
    );
    expect(await read(t, sendId)).toMatchObject({ status: "delivered", deliveredAt: NOW + 5000 });
  });

  it("falls back to Meta's message id when there is no callback data", async () => {
    const t = setup();
    const sendId = await insertSend(t, { waMessageId: "wamid.2" });

    await receive(t, statusBody({ id: "wamid.2", status: "read", timestamp: seconds(9) }));

    expect(await read(t, sendId)).toMatchObject({ status: "read", readAt: NOW + 9000, deliveredAt: NOW + 9000 });
  });

  it("falls back to Meta's message id when the callback data is not a row id", async () => {
    const t = setup();
    const sendId = await insertSend(t, { waMessageId: "wamid.3" });

    await receive(
      t,
      statusBody({ id: "wamid.3", status: "delivered", timestamp: seconds(), biz_opaque_callback_data: "junk" }),
    );

    expect(await read(t, sendId)).toMatchObject({ status: "delivered" });
  });

  it("takes the same status twice, and statuses out of order, without going backwards", async () => {
    const t = setup();
    const sendId = await insertSend(t, { status: "queued" });
    const event = (status: string, offset: number): Status => ({
      id: "wamid.4",
      status,
      timestamp: seconds(offset),
      biz_opaque_callback_data: sendId,
    });

    await receive(t, statusBody(event("delivered", 5)));
    const once = await read(t, sendId);
    await receive(t, statusBody(event("delivered", 5)));
    expect(await read(t, sendId)).toEqual(once);
    expect(once).toMatchObject({ status: "delivered", waMessageId: "wamid.4" });

    await receive(t, statusBody(event("sent", 1)));
    expect(await read(t, sendId)).toMatchObject({ status: "delivered", deliveredAt: NOW + 5000 });

    await receive(t, statusBody(event("read", 20)));
    await receive(t, statusBody(event("delivered", 30)));
    expect(await read(t, sendId)).toMatchObject({ status: "read", readAt: NOW + 20_000, deliveredAt: NOW + 5000 });
  });

  it("applies several statuses of one post, and statuses of several changes", async () => {
    const t = setup();
    const a = await insertSend(t, { waMessageId: "wamid.a" });
    const b = await insertSend(t, { waMessageId: "wamid.b" });

    await receive(
      t,
      statusBody(
        { id: "wamid.a", status: "delivered", timestamp: seconds() },
        { id: "wamid.b", status: "read", timestamp: seconds() },
      ),
    );

    expect((await read(t, a))?.status).toBe("delivered");
    expect((await read(t, b))?.status).toBe("read");

    const c = await insertSend(t, { waMessageId: "wamid.c" });
    const d = await insertSend(t, { waMessageId: "wamid.d" });
    const messages = (...statuses: Status[]) => ({ field: "messages", value: { statuses } });
    await receive(
      t,
      JSON.stringify({
        object: "whatsapp_business_account",
        entry: [
          { id: "waba-1", changes: [messages({ id: "wamid.a", status: "read", timestamp: seconds(1) })] },
          {
            id: "waba-1",
            changes: [
              messages({ id: "wamid.d", status: "failed", timestamp: seconds(1), errors: [{ code: 131026 }] }),
              messages({ id: "wamid.c", status: "delivered", timestamp: seconds(1) }),
            ],
          },
        ],
      }),
    );

    expect((await read(t, a))?.status).toBe("read");
    expect((await read(t, d))?.status).toBe("failed");
    expect((await read(t, c))?.status).toBe("delivered");
  });

  it("records a failure with its code and a plain reason", async () => {
    const t = setup();
    const sendId = await insertSend(t);

    await receive(
      t,
      statusBody({
        id: "wamid.5",
        status: "failed",
        timestamp: seconds(),
        biz_opaque_callback_data: sendId,
        errors: [{ code: 131026, title: "Message undeliverable" }],
      }),
    );

    expect(await read(t, sendId)).toMatchObject({
      status: "failed",
      errorCode: 131026,
      error: "This number is not on WhatsApp, or cannot get messages.",
    });
  });

  it("ignores what it does not know: an unknown row, an email row, other objects, junk and unread fields", async () => {
    const t = setup();
    const email = await insertSend(t, { channel: "email", to: "rae@example.com", status: "sent" });

    await receive(t, statusBody({ id: "wamid.none", status: "delivered", timestamp: seconds() }));
    await receive(t, statusBody({ id: "wamid.x", status: "delivered", biz_opaque_callback_data: email }));
    await receive(
      t,
      JSON.stringify({ object: "page", entry: [{ changes: [{ field: "messages", value: { statuses: [] } }] }] }),
    );
    await receive(t, "not json at all");
    await receive(t, "null");
    await receive(t, payload({ field: "message_template_status_update", value: { event: "APPROVED" } }));
    await receive(
      t,
      payload({ field: "messages", value: { messages: [{ from: "442079460123", text: { body: "Hello" } }] } }),
    );

    expect((await read(t, email))?.status).toBe("sent");
    expect(await t.run((ctx) => ctx.db.query("sends").collect())).toHaveLength(1);
  });

  it("takes an unknown status name in its stride", async () => {
    const t = setup();
    const sendId = await insertSend(t);

    await receive(
      t,
      statusBody({ id: "wamid.6", status: "played", timestamp: seconds(), biz_opaque_callback_data: sendId }),
    );

    expect((await read(t, sendId))?.waMessageId).toBeUndefined();
  });
});

describe("uncertain rows", () => {
  const lostRow = async (t: T) => {
    const campaignId = await insertCampaign(t);
    const partyId = await insertParty(t);
    await t.run((ctx) => ctx.db.patch(partyId, { contactPhone: "+44 20 7946 0123" }));
    return await insertSend(t, { status: "queued", sentAt: NOW - 11 * MINUTE, campaignId }, partyId);
  };

  it("is marked by the sweep after ten minutes, and settled by a late status", async () => {
    const t = setup();
    const sendId = await lostRow(t);

    await t.mutation(internal.sends.reconcileQueued, {});
    expect(await read(t, sendId)).toMatchObject({ status: "sent", uncertain: true });

    await receive(
      t,
      statusBody({ id: "wamid.late", status: "delivered", timestamp: seconds(), biz_opaque_callback_data: sendId }),
    );

    const row = await read(t, sendId);
    expect(row).toMatchObject({ status: "delivered", waMessageId: "wamid.late" });
    expect(row?.uncertain).toBeUndefined();
  });

  it("is settled by a late failure too", async () => {
    const t = setup();
    const sendId = await lostRow(t);
    await t.mutation(internal.sends.reconcileQueued, {});

    await receive(
      t,
      statusBody({
        id: "wamid.late",
        status: "failed",
        timestamp: seconds(),
        biz_opaque_callback_data: sendId,
        errors: [{ code: 131026 }],
      }),
    );

    const row = await read(t, sendId);
    expect(row).toMatchObject({ status: "failed", errorCode: 131026 });
    expect(row?.uncertain).toBeUndefined();
  });

  it("can be sent again, on the same row, which a late status for the first try still reaches", async () => {
    const t = setup();
    const sendId = await lostRow(t);
    await t.mutation(internal.sends.reconcileQueued, {});

    await t.mutation(api.admin.resendWhatsApp, { sendId });

    const requeued = await read(t, sendId);
    expect(requeued).toMatchObject({ status: "queued", sentAt: NOW });
    expect(requeued?.uncertain).toBeUndefined();
    const [job] = (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter(
      (row) => row.name === "whatsapp/send:sendInvite",
    );
    expect(job.args).toMatchObject([
      {
        sendId,
        to: "+442079460123",
        params: { button: expect.stringMatching(`\\?s=${sendId}&home=1$`) },
        kind: "invite",
      },
    ]);

    await receive(
      t,
      statusBody({ id: "wamid.first", status: "delivered", timestamp: seconds(), biz_opaque_callback_data: sendId }),
    );

    expect(await read(t, sendId)).toMatchObject({ status: "delivered", waMessageId: "wamid.first" });
    expect(await t.run((ctx) => ctx.db.query("sends").collect())).toHaveLength(1);
  });

  it("sends a reminder again as the reminder, not the invitation", async () => {
    const t = setup();
    const sendId = await lostRow(t);
    await t.run((ctx) => ctx.db.patch(sendId, { kind: "reminder" }));
    await t.mutation(internal.sends.reconcileQueued, {});

    await t.mutation(api.admin.resendWhatsApp, { sendId });

    const [job] = (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter(
      (row) => row.name === "whatsapp/send:sendInvite",
    );
    expect(job.args).toMatchObject([
      { sendId, kind: "reminder", params: { button: expect.stringMatching(`\\?s=${sendId}$`) } },
    ]);
  });

  it("refuses a number that is no longer on the party", async () => {
    const t = setup();
    const sendId = await lostRow(t);
    await t.mutation(internal.sends.reconcileQueued, {});
    const row = await read(t, sendId);
    await t.run((ctx) => ctx.db.patch(row!.partyId, { contactPhone: "+44 20 7946 0456" }));

    await expect(t.mutation(api.admin.resendWhatsApp, { sendId })).rejects.toThrow(/no longer on this party/);

    expect(await read(t, sendId)).toMatchObject({ status: "sent", uncertain: true });
  });

  it("is the only kind of row that can be sent again", async () => {
    const t = setup();
    const delivered = await insertSend(t, { status: "delivered" });
    const email = await insertSend(t, { channel: "email", to: "rae@example.com", uncertain: true });
    const handMarked = await insertSend(t, { to: undefined, uncertain: true });

    for (const sendId of [delivered, email, handMarked]) {
      await expect(t.mutation(api.admin.resendWhatsApp, { sendId })).rejects.toThrow(/may not have gone/);
    }
  });
});

describe("the brakes", () => {
  async function openRun(t: T, rows = 5) {
    const campaignId = await insertCampaign(t);
    const ids: Id<"sends">[] = [];
    for (let index = 0; index < rows; index++) {
      ids.push(
        await insertSend(t, { status: "sent", sentAt: NOW + index * 2000, campaignId, waMessageId: `wamid.${index}` }),
      );
    }
    return { campaignId, ids };
  }
  const fail = (id: string, code: number, offset = 0): Status => ({
    id,
    status: "failed",
    timestamp: seconds(offset),
    errors: [{ code }],
  });

  it("stops the run after three spam failures reported by Meta, with one email", async () => {
    const t = setup();
    const { campaignId, ids } = await openRun(t, 3);
    const queued = await insertSend(t, { status: "queued", sentAt: NOW + 10_000, campaignId });

    await receive(t, statusBody(fail("wamid.0", 131049)));
    await receive(t, statusBody(fail("wamid.1", 131048)));
    expect(await campaignOf(t, campaignId)).toMatchObject({ status: "sending" });
    await receive(t, statusBody(fail("wamid.2", 131049)));

    expect(await campaignOf(t, campaignId)).toMatchObject({ status: "cancelled", stopReason: "spam" });
    expect(await read(t, queued)).toMatchObject({ status: "cancelled", cancelKind: "stopped" });
    expect((await read(t, ids[2]))?.status).toBe("failed");
    const [alert] = await alerts(t);
    expect(alert.args).toMatchObject([{ to: "support@example.com", template: "whatsappAlert" }]);

    await receive(t, statusBody(fail("wamid.2", 131049)));
    expect(await alerts(t)).toHaveLength(1);
  });

  it("starts counting again after a delivered or read message in between", async () => {
    const t = setup();
    const { campaignId } = await openRun(t, 6);

    await receive(t, statusBody(fail("wamid.0", 131049)));
    await receive(t, statusBody(fail("wamid.1", 131049)));
    await receive(t, statusBody({ id: "wamid.2", status: "delivered", timestamp: seconds() }));
    await receive(t, statusBody(fail("wamid.3", 131049)));
    await receive(t, statusBody(fail("wamid.4", 131049)));
    await receive(t, statusBody({ id: "wamid.5", status: "read", timestamp: seconds() }));

    expect(await campaignOf(t, campaignId)).toMatchObject({ status: "sending" });
    expect(await alerts(t)).toHaveLength(0);
  });

  it("goes by the order the messages were sent, not the order Meta reports them", async () => {
    const t = setup();
    const late = await openRun(t, 4);
    await receive(t, statusBody({ id: "wamid.1", status: "delivered", timestamp: seconds() }));
    for (const index of [0, 2, 3]) await receive(t, statusBody(fail(`wamid.${index}`, 131049)));
    expect(await campaignOf(t, late.campaignId)).toMatchObject({ status: "sending" });

    const early = await openRun(t, 4);
    for (const [index, id] of early.ids.entries())
      await t.run((ctx) => ctx.db.patch(id, { waMessageId: `wamid.e${index}` }));
    await receive(t, statusBody({ id: "wamid.e0", status: "delivered", timestamp: seconds() }));
    for (let index = 1; index < 4; index++) await receive(t, statusBody(fail(`wamid.e${index}`, 131049)));
    expect(await campaignOf(t, early.campaignId)).toMatchObject({ status: "cancelled", stopReason: "spam" });
  });

  it("does not brake on other failures", async () => {
    const t = setup();
    const { campaignId } = await openRun(t, 4);

    for (let index = 0; index < 4; index++) await receive(t, statusBody(fail(`wamid.${index}`, 131026)));

    expect(await campaignOf(t, campaignId)).toMatchObject({ status: "sending" });
  });

  it("stops every open WhatsApp run when the number's quality is flagged, with one email", async () => {
    const t = setup();
    const first = await openRun(t, 1);
    const second = await openRun(t, 1);
    const queuedA = await insertSend(t, { status: "queued", sentAt: NOW + 10_000, campaignId: first.campaignId });
    const queuedB = await insertSend(t, { status: "queued", sentAt: NOW + 10_000, campaignId: second.campaignId });
    const finished = await t.run((ctx) =>
      ctx.db.insert("campaigns", {
        kind: "invite",
        channel: "whatsapp",
        createdAt: NOW,
        createdBy: "laura@example.com",
        total: 1,
        status: "cancelled",
        clientRequestId: "finished",
      }),
    );
    const email = await t.run((ctx) =>
      ctx.db.insert("campaigns", {
        kind: "invite",
        createdAt: NOW,
        createdBy: "laura@example.com",
        total: 1,
        status: "sending",
        clientRequestId: "email-run",
      }),
    );

    await receive(t, qualityBody("FLAGGED"));

    for (const id of [first.campaignId, second.campaignId]) {
      expect(await campaignOf(t, id)).toMatchObject({ status: "cancelled", stopReason: "quality" });
    }
    expect(await read(t, queuedA)).toMatchObject({ status: "cancelled", cancelKind: "stopped" });
    expect(await read(t, queuedB)).toMatchObject({ status: "cancelled", cancelKind: "stopped" });
    expect((await campaignOf(t, finished))?.stopReason).toBeUndefined();
    expect(await campaignOf(t, email)).toMatchObject({ status: "sending" });
    expect(await alerts(t)).toHaveLength(1);

    await receive(t, qualityBody("FLAGGED"));
    expect(await alerts(t)).toHaveLength(1);
  });

  it("keeps the quality warning when the only pending call is rate limited after Stop", async () => {
    const t = setup();
    const { campaignId } = await openRun(t, 1);
    const sendId = await insertSend(t, { status: "queued", campaignId });
    await t.mutation(internal.whatsapp.send.claimAttempt, { sendId });

    await receive(t, qualityBody("FLAGGED"));
    expect(await t.mutation(internal.whatsapp.send.releaseForRetry, { sendId })).toBe(false);
    expect(await campaignOf(t, campaignId)).toMatchObject({ status: "cancelled", stopReason: "quality" });
    expect(await alerts(t)).toHaveLength(1);
  });

  it("leaves a run that already went out in full as it was", async () => {
    const t = setup();
    const { campaignId } = await openRun(t, 2);

    await receive(t, qualityBody("FLAGGED"));

    expect(await campaignOf(t, campaignId)).toMatchObject({ status: "sending" });
    expect(await alerts(t)).toHaveLength(0);
  });

  it("does not brake on other quality events or on account updates", async () => {
    const t = setup();
    const { campaignId } = await openRun(t, 1);
    await insertSend(t, { status: "queued", sentAt: NOW + 10_000, campaignId });

    for (const event of ["UNFLAGGED", "DOWNGRADE", "UPGRADE", "ONBOARDING"]) await receive(t, qualityBody(event));
    for (const event of ["VERIFIED_ACCOUNT", "ACCOUNT_VIOLATION", "DISABLED_UPDATE"])
      await receive(t, accountBody(event));

    expect(await campaignOf(t, campaignId)).toMatchObject({ status: "sending" });
    expect(await alerts(t)).toHaveLength(0);
  });
});

describe("POST /whatsapp-webhook", () => {
  async function sign(body: string, secret = SECRET) {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  const post = (t: T, body: string, headers: Record<string, string> = {}) =>
    t.fetch("/whatsapp-webhook", { method: "POST", body, headers });

  async function delivered(t: T) {
    const sendId = await insertSend(t, { status: "sent", waMessageId: "wamid.http" });
    const body = statusBody({ id: "wamid.http", status: "delivered", timestamp: seconds() });
    return { sendId, body };
  }

  it("applies the status of a post with a good signature", async () => {
    const t = setup();
    const { sendId, body } = await delivered(t);

    const response = await post(t, body, { "X-Hub-Signature-256": `sha256=${await sign(body)}` });

    expect(response.status).toBe(200);
    expect(await read(t, sendId)).toMatchObject({ status: "delivered" });
  });

  it("refuses a bad signature, a signature made with another secret, and a changed body", async () => {
    const t = setup();
    const { sendId, body } = await delivered(t);

    for (const signature of [
      `sha256=${"0".repeat(64)}`,
      `sha256=${await sign(body, "other-secret")}`,
      "sha256=",
      "nonsense",
    ]) {
      expect((await post(t, body, { "X-Hub-Signature-256": signature })).status).toBe(401);
    }
    const tampered = body.replace("delivered", "read");
    expect((await post(t, tampered, { "X-Hub-Signature-256": `sha256=${await sign(body)}` })).status).toBe(401);
    expect((await read(t, sendId))?.status).toBe("sent");
  });

  it("refuses a post with no signature header", async () => {
    const t = setup();
    const { sendId, body } = await delivered(t);

    expect((await post(t, body)).status).toBe(401);
    expect((await read(t, sendId))?.status).toBe("sent");
  });

  it("refuses everything while the app secret is not set", async () => {
    const t = setup();
    const { sendId, body } = await delivered(t);
    const signature = `sha256=${await sign(body)}`;
    delete process.env.WHATSAPP_APP_SECRET;

    expect((await post(t, body, { "X-Hub-Signature-256": signature })).status).toBe(401);
    expect((await post(t, body, { "X-Hub-Signature-256": "sha256=" })).status).toBe(401);
    expect((await read(t, sendId))?.status).toBe("sent");
  });

  it("takes a signed post it has nothing to do with", async () => {
    const t = setup();
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });

    expect((await post(t, body, { "X-Hub-Signature-256": `sha256=${await sign(body)}` })).status).toBe(200);
  });
});

describe("GET /whatsapp-webhook", () => {
  const verify = (t: T, query: string) => t.fetch(`/whatsapp-webhook?${query}`, { method: "GET" });

  it("echoes the challenge for the right token", async () => {
    const t = setup();

    const response = await verify(t, `hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=1158201444`);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("1158201444");
  });

  it("refuses a wrong token, a wrong mode and a missing token", async () => {
    const t = setup();

    expect((await verify(t, "hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1")).status).toBe(403);
    expect((await verify(t, `hub.mode=unsubscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=1`)).status).toBe(403);
    expect((await verify(t, "hub.mode=subscribe&hub.challenge=1")).status).toBe(403);
  });

  it("refuses everything while the verify token is not set", async () => {
    const t = setup();
    delete process.env.WHATSAPP_VERIFY_TOKEN;

    expect((await verify(t, "hub.mode=subscribe&hub.verify_token=&hub.challenge=1")).status).toBe(403);
    expect((await verify(t, "hub.mode=subscribe&hub.verify_token=undefined&hub.challenge=1")).status).toBe(403);
  });
});

const PHONE = "+14165550123";
const FROM = "14165550123";

const incoming = (id: string, extra: object = {}) => ({
  from: FROM,
  id,
  timestamp: seconds(),
  type: "text",
  text: { body: "Hello" },
  ...extra,
});
const inboundBody = (...messages: object[]) =>
  payload({
    field: "messages",
    value: {
      messaging_product: "whatsapp",
      contacts: [{ profile: { name: "Rae" }, wa_id: FROM }],
      messages,
    },
  });
const messagesOf = (t: T) => t.run((ctx) => ctx.db.query("whatsappMessages").collect());
const readMessage = (t: T, id: Id<"whatsappMessages">) => t.run((ctx) => ctx.db.get(id));
const insertMessage = (t: T, overrides: Partial<Doc<"whatsappMessages">> = {}) =>
  t.run((ctx) =>
    ctx.db.insert("whatsappMessages", {
      phone: PHONE,
      direction: "in",
      kind: "text",
      body: "Hi",
      at: NOW,
      ...overrides,
    }),
  );
const insertReply = (t: T, overrides: Partial<Doc<"whatsappMessages">> = {}) =>
  insertMessage(t, { direction: "out", body: "Thanks!", status: "queued", sentBy: "laura@example.com", ...overrides });
const namedParty = async (t: T, displayName: string) => {
  const id = await insertParty(t);
  await t.run((ctx) => ctx.db.patch(id, { displayName }));
  return id;
};
const reached = (t: T, partyId: Id<"parties">, to = PHONE, overrides: Partial<Doc<"sends">> = {}) =>
  insertSend(t, { to, status: "sent", ...overrides }, partyId);
const jobsNamed = async (t: T, name: string) =>
  (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter((job) => job.name === name);

describe("receiving messages", () => {
  it("stores a text message once and alerts once, when Meta posts it twice", async () => {
    const t = setup();
    const body = inboundBody(incoming("wamid.IN1", { timestamp: seconds(30) }));

    await receive(t, body);
    await receive(t, body);

    const rows = await messagesOf(t);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      phone: PHONE,
      direction: "in",
      kind: "text",
      body: "Hello",
      waMessageId: "wamid.IN1",
      at: NOW + 30_000,
    });
    expect(await alerts(t)).toHaveLength(1);
  });

  it("stores a message from a number we never sent to", async () => {
    const t = setup();

    await receive(t, inboundBody(incoming("wamid.IN2")));

    expect(await messagesOf(t)).toMatchObject([{ phone: PHONE, direction: "in" }]);
  });

  it("skips a message with no id or no sender", async () => {
    const t = setup();

    await receive(t, inboundBody({ from: FROM, type: "text", text: { body: "Hello" } }));
    await receive(t, inboundBody({ id: "wamid.IN3", type: "text", text: { body: "Hello" } }));

    expect(await messagesOf(t)).toHaveLength(0);
    expect(await alerts(t)).toHaveLength(0);
  });

  it("stores several messages of one post", async () => {
    const t = setup();

    await receive(t, inboundBody(incoming("wamid.A"), incoming("wamid.B", { text: { body: "Again" } })));

    expect(await messagesOf(t)).toMatchObject([{ body: "Hello" }, { body: "Again" }]);
  });

  it.each([
    ["image", { image: { id: "media-1", mime_type: "image/jpeg", caption: "Look" } }, "Look"],
    ["audio", { audio: { id: "media-1", mime_type: "audio/ogg" } }, undefined],
    ["video", { video: { id: "media-1", mime_type: "video/mp4", caption: "Clip" } }, "Clip"],
    ["document", { document: { id: "media-1", mime_type: "application/pdf", filename: "menu.pdf" } }, "menu.pdf"],
    ["sticker", { sticker: { id: "media-1", mime_type: "image/webp" } }, undefined],
  ])("keeps a %s and schedules the download", async (type, extra, body) => {
    const t = setup();

    await receive(t, inboundBody(incoming("wamid.MEDIA", { type, text: undefined, ...extra })));

    const [row] = await messagesOf(t);
    expect(row).toMatchObject({ kind: type, direction: "in" });
    expect(row.body).toBe(body);
    expect(row.mediaStorageId).toBeUndefined();
    const jobs = await jobsNamed(t, "whatsapp/send:fetchMedia");
    expect(jobs).toHaveLength(1);
    expect(jobs[0].args).toMatchObject([{ messageId: row._id, mediaId: "media-1" }]);
  });

  it("does not schedule a download for text, a reaction, a button or an unknown type", async () => {
    const t = setup();

    await receive(
      t,
      inboundBody(
        incoming("wamid.T"),
        incoming("wamid.R", {
          type: "reaction",
          text: undefined,
          reaction: { message_id: "wamid.X", emoji: "\u{1F44D}" },
        }),
        incoming("wamid.B", { type: "button", text: undefined, button: { text: "Yes" } }),
        incoming("wamid.O", { type: "order", text: undefined }),
      ),
    );

    expect(await messagesOf(t)).toMatchObject([
      { kind: "text", body: "Hello" },
      { kind: "reaction", body: "\u{1F44D}" },
      { kind: "button", body: "Yes" },
      { kind: "other" },
    ]);
    expect(await jobsNamed(t, "whatsapp/send:fetchMedia")).toHaveLength(0);
  });

  it("keeps a place, a contact card, a reply from a list and what Meta will not pass on", async () => {
    const t = setup();

    await receive(
      t,
      inboundBody(
        incoming("wamid.L1", {
          type: "location",
          text: undefined,
          location: { latitude: 34, longitude: 35.8, name: "Mzaar", address: "Faraya" },
        }),
        incoming("wamid.L2", { type: "location", text: undefined, location: { latitude: "34", longitude: "35.8" } }),
        incoming("wamid.C", {
          type: "contacts",
          text: undefined,
          contacts: [{ name: { formatted_name: "Rae Haddad" } }, { name: { formatted_name: "Cherif Haddad" } }],
        }),
        incoming("wamid.I", { type: "interactive", text: undefined, interactive: { list_reply: { title: "Two" } } }),
        incoming("wamid.U", { type: "unsupported", text: undefined, errors: [{ code: 131051 }] }),
      ),
    );

    expect(await messagesOf(t)).toMatchObject([
      { kind: "location", body: "Mzaar, Faraya", latitude: 34, longitude: 35.8 },
      { kind: "location", body: "34, 35.8", latitude: 34, longitude: 35.8 },
      { kind: "contact", body: "Rae Haddad, Cherif Haddad" },
      { kind: "button", body: "Two" },
      { kind: "unsupported" },
    ]);
  });
});

describe("attaching media", () => {
  it("sets the storage id on the row", async () => {
    const t = setup();
    const messageId = await insertMessage(t, { kind: "image" });
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["png"])));

    await t.mutation(internal.whatsapp.inbox.attachMedia, { messageId, storageId });

    expect(await readMessage(t, messageId)).toMatchObject({ mediaStorageId: storageId });
  });

  it("does nothing when the row is gone", async () => {
    const t = setup();
    const messageId = await insertMessage(t, { kind: "image" });
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["png"])));
    await t.run((ctx) => ctx.db.delete(messageId));

    await t.mutation(internal.whatsapp.inbox.attachMedia, { messageId, storageId });

    expect(await messagesOf(t)).toHaveLength(0);
  });
});

describe("the alert for a message", () => {
  it("sends one email with the party name and a link, and none of the message or number", async () => {
    const t = setup();
    await reached(t, await insertParty(t));

    await receive(t, inboundBody(incoming("wamid.AL1", { text: { body: "Secret plans" } })));

    const [row] = await messagesOf(t);
    const sent = await alerts(t);
    expect(sent).toHaveLength(1);
    expect(sent[0].args).toEqual([
      {
        to: "support@example.com",
        subject: "New WhatsApp message from Rae & Cherif",
        template: "whatsappAlert",
        props: {
          title: "New WhatsApp message from Rae & Cherif",
          body: "Open the conversation in /admin to read it and reply. You can reply for 24 hours after their last message.",
          actionLabel: "Open the conversation",
          actionUrl: `https://lauralucien.com/admin/messages?c=${row._id}`,
        },
      },
    ]);
    expect(JSON.stringify(sent[0].args)).not.toMatch(/Secret plans|4165550123/);
    expect(row.alertedAt).toBe(NOW);
  });

  it("names both parties of a shared number, and an unknown number in plain words", async () => {
    const t = setup();
    await reached(t, await namedParty(t, "Rae Haddad"));
    await reached(t, await namedParty(t, "Dee Okafor"));

    await receive(t, inboundBody(incoming("wamid.AL2")));
    await receive(t, inboundBody(incoming("wamid.AL3", { from: "16475550102" })));

    const [shared, unknown] = await alerts(t);
    const { subject } = shared.args[0] as { subject: string };
    expect(subject).toMatch(/^New WhatsApp message from (Rae Haddad and Dee Okafor|Dee Okafor and Rae Haddad)$/);
    expect(unknown.args[0]).toMatchObject({
      subject: "New WhatsApp message from an unknown number",
      props: { title: "New WhatsApp message from an unknown number" },
    });
  });

  it("alerts once an hour for a number, counting from the last alert", async () => {
    const t = setup();

    await receive(t, inboundBody(incoming("wamid.H1")));
    vi.setSystemTime(NOW + 59 * MINUTE);
    await receive(t, inboundBody(incoming("wamid.H2")));
    expect(await alerts(t)).toHaveLength(1);

    vi.setSystemTime(NOW + 61 * MINUTE);
    await receive(t, inboundBody(incoming("wamid.H3")));
    expect(await alerts(t)).toHaveLength(2);

    vi.setSystemTime(NOW + 61 * MINUTE + 59 * MINUTE);
    await receive(t, inboundBody(incoming("wamid.H4")));
    expect(await alerts(t)).toHaveLength(2);
    const rows = await messagesOf(t);
    expect(rows.map((row) => row.alertedAt)).toEqual([NOW, undefined, NOW + 61 * MINUTE, undefined]);
  });

  it("alerts for another number on its own", async () => {
    const t = setup();

    await receive(t, inboundBody(incoming("wamid.N1")));
    await receive(t, inboundBody(incoming("wamid.N2", { from: "16475550102" })));

    expect(await alerts(t)).toHaveLength(2);
  });

  it("keeps the message and sends nothing while SUPPORT_EMAIL is not set", async () => {
    const t = setup();
    delete process.env.SUPPORT_EMAIL;

    await receive(t, inboundBody(incoming("wamid.NS")));

    expect(await messagesOf(t)).toHaveLength(1);
    expect(await alerts(t)).toHaveLength(0);
  });
});

describe("replying", () => {
  const reply = (t: T, text: string, phone = PHONE) => t.mutation(api.whatsapp.inbox.replyWhatsApp, { phone, text });

  it("queues a reply and schedules the send, inside the window", async () => {
    const t = setup();
    await insertMessage(t, { at: NOW - HOUR });

    const id = await reply(t, "  Thanks!  ");

    expect(await readMessage(t, id)).toMatchObject({
      phone: PHONE,
      direction: "out",
      kind: "text",
      body: "Thanks!",
      status: "queued",
      sentBy: "laura@example.com",
      at: NOW,
    });
    const jobs = await jobsNamed(t, "whatsapp/send:sendReply");
    expect(jobs).toHaveLength(1);
    expect(jobs[0].args).toMatchObject([{ messageId: id, to: PHONE, text: "Thanks!" }]);
  });

  it("goes by the latest message from them, not the first", async () => {
    const t = setup();
    await insertMessage(t, { at: NOW - 30 * HOUR });
    await insertMessage(t, { at: NOW - HOUR });

    await expect(reply(t, "Hi")).resolves.toBeDefined();
  });

  it("is allowed at 23 h 59 min and refused at exactly 24 h and after", async () => {
    const t = setup();
    const limit = /WhatsApp only lets us reply within 24 hours of their last message\./;

    await insertMessage(t, { at: NOW - 24 * HOUR + MINUTE });
    await expect(reply(t, "Hi")).resolves.toBeDefined();

    const exact = setup();
    await insertMessage(exact, { at: NOW - 24 * HOUR });
    await expect(reply(exact, "Hi")).rejects.toThrow(limit);

    const later = setup();
    await insertMessage(later, { at: NOW - 24 * HOUR - 1 });
    await expect(reply(later, "Hi")).rejects.toThrow(limit);
    expect(await messagesOf(later)).toHaveLength(1);
  });

  it("is refused when they have not written, or only we have", async () => {
    const t = setup();
    const limit = /WhatsApp only lets us reply within 24 hours of their last message\./;

    await expect(reply(t, "Hi")).rejects.toThrow(limit);
    await insertReply(t, { at: NOW - HOUR });
    await expect(reply(t, "Hi")).rejects.toThrow(limit);
    await insertMessage(t, { phone: "+16475550102", at: NOW - HOUR });
    await expect(reply(t, "Hi")).rejects.toThrow(limit);
  });

  it("refuses an empty text, and one over 4,096 characters, but takes exactly 4,096", async () => {
    const t = setup();
    await insertMessage(t, { at: NOW - HOUR });

    await expect(reply(t, "")).rejects.toThrow("Write a message first.");
    await expect(reply(t, "  \n ")).rejects.toThrow("Write a message first.");
    await expect(reply(t, "a".repeat(4097))).rejects.toThrow(
      "That is too long for WhatsApp. Keep it under 4,096 characters.",
    );
    await expect(reply(t, "a".repeat(4096))).resolves.toBeDefined();
    expect((await messagesOf(t)).filter((row) => row.direction === "out")).toHaveLength(1);
  });

  it("is refused for a non-admin, with nothing stored", async () => {
    const t = setup();
    await insertMessage(t, { at: NOW - HOUR });
    vi.mocked(requireAdmin).mockRejectedValueOnce(new Error("Not authorised"));

    await expect(reply(t, "Hi")).rejects.toThrow("Not authorised");

    expect(await messagesOf(t)).toHaveLength(1);
    expect(await jobsNamed(t, "whatsapp/send:sendReply")).toHaveLength(0);
  });
});

describe("reply statuses", () => {
  const event = (status: string, offset: number, extra: Partial<Status> = {}): Status => ({
    id: "wamid.R1",
    status,
    timestamp: seconds(offset),
    ...extra,
  });

  it("finds the reply by the id sent as callback data, and moves it on without going back", async () => {
    const t = setup();
    const id = await insertReply(t);
    const withId = (status: string, offset: number) => event(status, offset, { biz_opaque_callback_data: id });

    await receive(t, statusBody(withId("sent", 1)));
    expect(await readMessage(t, id)).toMatchObject({ status: "sent", waMessageId: "wamid.R1" });

    await receive(t, statusBody(withId("delivered", 5)));
    const once = await readMessage(t, id);
    expect(once).toMatchObject({ status: "delivered", deliveredAt: NOW + 5000 });
    await receive(t, statusBody(withId("delivered", 5)));
    expect(await readMessage(t, id)).toEqual(once);

    await receive(t, statusBody(withId("sent", 1)));
    expect(await readMessage(t, id)).toMatchObject({ status: "delivered" });

    await receive(t, statusBody(withId("read", 20)));
    await receive(t, statusBody(withId("delivered", 30)));
    expect(await readMessage(t, id)).toMatchObject({ status: "read", readAt: NOW + 20_000, deliveredAt: NOW + 5000 });
  });

  it("falls back to Meta's message id", async () => {
    const t = setup();
    const id = await insertReply(t, { status: "sent", waMessageId: "wamid.R1" });

    await receive(t, statusBody(event("read", 9, { biz_opaque_callback_data: "junk" })));

    expect(await readMessage(t, id)).toMatchObject({ status: "read", readAt: NOW + 9000, deliveredAt: NOW + 9000 });
  });

  it("records a failure with its code and a plain reason", async () => {
    const t = setup();
    const id = await insertReply(t);

    await receive(
      t,
      statusBody(
        event("failed", 0, { biz_opaque_callback_data: id, errors: [{ code: 131026, title: "Undeliverable" }] }),
      ),
    );

    expect(await readMessage(t, id)).toMatchObject({
      status: "failed",
      errorCode: 131026,
      error: "This number is not on WhatsApp, or cannot get messages.",
    });
  });

  it("leaves the sends and the messages from guests alone", async () => {
    const t = setup();
    const sendId = await insertSend(t, { status: "sent", waMessageId: "wamid.S1" });
    const before = await read(t, sendId);
    const inboundId = await insertMessage(t, { waMessageId: "wamid.IN9" });
    const reply = await insertReply(t);

    await receive(t, statusBody(event("delivered", 5, { biz_opaque_callback_data: reply })));
    await receive(t, statusBody({ id: "wamid.IN9", status: "read", timestamp: seconds() }));

    expect(await read(t, sendId)).toEqual(before);
    expect(await readMessage(t, inboundId)).toMatchObject({ direction: "in" });
    expect((await readMessage(t, inboundId))?.status).toBeUndefined();
  });
});

describe("sending a reply again", () => {
  const retry = (t: T, messageId: Id<"whatsappMessages">) => t.mutation(api.whatsapp.inbox.retryReply, { messageId });
  const failed = {
    status: "failed",
    at: NOW - HOUR,
    failedAt: NOW - HOUR,
    errorCode: 131026,
    error: "Not on WhatsApp",
  } as const;

  it("queues a failed reply again, clears the reason and schedules the send", async () => {
    const t = setup();
    await insertMessage(t, { at: NOW - 2 * HOUR });
    const id = await insertReply(t, failed);

    await retry(t, id);

    const row = await readMessage(t, id);
    expect(row).toMatchObject({ status: "queued", at: NOW });
    expect(row?.failedAt).toBeUndefined();
    expect(row?.error).toBeUndefined();
    expect(row?.errorCode).toBeUndefined();
    const jobs = await jobsNamed(t, "whatsapp/send:sendReply");
    expect(jobs).toHaveLength(1);
    expect(jobs[0].args).toMatchObject([{ messageId: id, to: PHONE, text: "Thanks!" }]);
  });

  it("refuses a reply that may have gone, one that went, and a message from them", async () => {
    const t = setup();
    const inbound = await insertMessage(t, { at: NOW - 2 * HOUR });
    const uncertain = await insertReply(t, { ...failed, uncertain: true });
    const sent = await insertReply(t, { status: "sent" });

    for (const id of [uncertain, sent, inbound]) {
      await expect(retry(t, id)).rejects.toThrow("That reply cannot be sent again.");
    }
    expect(await jobsNamed(t, "whatsapp/send:sendReply")).toHaveLength(0);
  });

  it("is refused once 24 hours have passed since their last message", async () => {
    const t = setup();
    await insertMessage(t, { at: NOW - 24 * HOUR });
    const id = await insertReply(t, failed);

    await expect(retry(t, id)).rejects.toThrow("WhatsApp only lets us reply within 24 hours of their last message.");
    expect(await readMessage(t, id)).toMatchObject({ status: "failed" });
  });
});

describe("a reply stuck in the queue", () => {
  it("is marked sent and uncertain after ten minutes, and left alone before", async () => {
    const t = setup();
    const stuck = await insertReply(t, { at: NOW - 11 * MINUTE });
    const fresh = await insertReply(t, { at: NOW - 9 * MINUTE });

    await t.mutation(internal.sends.reconcileQueued, {});

    expect(await readMessage(t, stuck)).toMatchObject({ status: "sent", uncertain: true });
    expect(await readMessage(t, fresh)).toMatchObject({ status: "queued" });
    expect((await readMessage(t, fresh))?.uncertain).toBeUndefined();
  });

  it("is settled by a late status", async () => {
    const t = setup();
    const stuck = await insertReply(t, { at: NOW - 11 * MINUTE });
    await t.mutation(internal.sends.reconcileQueued, {});

    await receive(
      t,
      statusBody({ id: "wamid.LATE", status: "delivered", timestamp: seconds(), biz_opaque_callback_data: stuck }),
    );

    const row = await readMessage(t, stuck);
    expect(row).toMatchObject({ status: "delivered", waMessageId: "wamid.LATE" });
    expect(row?.uncertain).toBeUndefined();
  });
});

describe("who a number belongs to", () => {
  const conversationOf = async (t: T, phone = PHONE) =>
    (await t.query(api.whatsapp.inbox.conversations, {})).find((row) => row.phone === phone);

  it("lists both parties of a shared number", async () => {
    const t = setup();
    const rae = await namedParty(t, "Rae Haddad");
    const dee = await namedParty(t, "Dee Okafor");
    await reached(t, rae);
    await reached(t, dee, PHONE, { status: "delivered" });
    await insertMessage(t);

    const row = await conversationOf(t);

    expect(row?.parties).toHaveLength(2);
    expect(row?.parties).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ _id: rae, displayName: "Rae Haddad" }),
        expect.objectContaining({ _id: dee, displayName: "Dee Okafor" }),
      ]),
    );
  });

  it("counts read sends too, and lists a party once however often we wrote", async () => {
    const t = setup();
    const rae = await namedParty(t, "Rae Haddad");
    await reached(t, rae, PHONE, { status: "read" });
    await reached(t, rae, PHONE, { status: "sent" });
    await insertMessage(t);

    expect((await conversationOf(t))?.parties).toMatchObject([{ _id: rae }]);
  });

  it.each([
    ["never sent to", undefined],
    ["only queued", { status: "queued" }],
    ["only failed", { status: "failed", error: "No" }],
    ["only cancelled", { status: "cancelled", cancelKind: "stopped" }],
    ["only an email", { channel: "email", to: PHONE }],
    ["another number", { to: "+16475550102" }],
  ] as const)("is unknown when we %s", async (_name, overrides) => {
    const t = setup();
    if (overrides) await reached(t, await insertParty(t), PHONE, overrides as Partial<Doc<"sends">>);
    await insertMessage(t);

    expect((await conversationOf(t))?.parties).toEqual([]);
  });

  it("is known again once one send reached them", async () => {
    const t = setup();
    const rae = await namedParty(t, "Rae Haddad");
    await reached(t, rae, PHONE, { status: "failed", error: "No" });
    await reached(t, rae, PHONE, { status: "delivered" });
    await insertMessage(t);

    expect((await conversationOf(t))?.parties).toMatchObject([{ _id: rae }]);
  });
});

describe("the conversation list", () => {
  it("puts unseen first, then the newest message, with the last message and the unseen count", async () => {
    const t = setup();
    const A = "+14165550101";
    const B = "+16475550102";
    const C = "+19055550103";
    const D = "+14165550104";
    await insertMessage(t, { phone: A, at: NOW - 2 * HOUR, seenAt: NOW - HOUR });
    await insertReply(t, { phone: A, at: NOW, body: "Reply" });
    await insertMessage(t, { phone: B, at: NOW - HOUR, body: "Older" });
    await insertMessage(t, { phone: B, at: NOW - 90 * MINUTE, body: "Older still" });
    await insertMessage(t, { phone: B, at: NOW - 2 * HOUR, body: "Oldest" });
    await insertMessage(t, { phone: C, at: NOW - 30 * MINUTE, body: "Newer" });
    await insertMessage(t, { phone: C, at: NOW - 40 * MINUTE, body: "First" });
    await insertMessage(t, { phone: D, at: NOW - 3 * HOUR, seenAt: NOW - 2 * HOUR });

    const rows = await t.query(api.whatsapp.inbox.conversations, {});

    expect(rows.map((row) => row.phone)).toEqual([C, B, A, D]);
    expect(rows.map((row) => row.unseen)).toEqual([2, 3, 0, 0]);
    expect(rows[0]).toMatchObject({ last: { direction: "in", kind: "text", body: "Newer", at: NOW - 30 * MINUTE } });
    expect(rows[2]).toMatchObject({ last: { direction: "out", kind: "text", body: "Reply", at: NOW } });
    expect(rows[0].key).toBe((await messagesOf(t)).find((row) => row.phone === C)?._id);
  });

  it("is for admins only", async () => {
    const t = setup();
    vi.mocked(requireAdmin).mockRejectedValueOnce(new Error("Not authorised"));

    await expect(t.query(api.whatsapp.inbox.conversations, {})).rejects.toThrow("Not authorised");
  });
});

describe("reading one conversation", () => {
  const open = (t: T, phone: string) => t.query(api.whatsapp.inbox.conversation, { phone });

  it("returns that phone's thread only, oldest first by time", async () => {
    const t = setup();
    await insertMessage(t, { at: NOW, body: "Second" });
    await insertMessage(t, { at: NOW - HOUR, body: "First" });
    await insertReply(t, { at: NOW + HOUR, body: "Third" });
    await insertMessage(t, { phone: "+16475550102", body: "Other" });

    const result = await open(t, PHONE);

    expect(result.map((row) => row.body)).toEqual(["First", "Second", "Third"]);
    expect(result.every((row) => row.phone === PHONE)).toBe(true);
    expect(result[2]).toMatchObject({ direction: "out", status: "queued" });
  });

  it("keeps the same key when a later webhook carries an earlier time", async () => {
    const t = setup();
    await receive(t, inboundBody(incoming("wamid.K1")));
    const [first] = await messagesOf(t);
    await receive(t, inboundBody(incoming("wamid.K2", { timestamp: seconds(-3600) })));

    const [row] = await t.query(api.whatsapp.inbox.conversations, {});

    expect(row.key).toBe(first._id);
    const result = await open(t, row.phone);
    expect(result.map((message) => message.waMessageId)).toEqual(["wamid.K2", "wamid.K1"]);
  });

  it("returns an empty list for a phone with no messages", async () => {
    const t = setup();

    expect(await open(t, PHONE)).toEqual([]);
  });

  it("gives a url for stored media and null for the rest", async () => {
    const t = setup();
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob(["png"])));
    await insertMessage(t, { kind: "image", at: NOW - HOUR, mediaStorageId: storageId });
    await insertMessage(t, { kind: "image", at: NOW - 30 * MINUTE });
    await insertMessage(t, { at: NOW });

    const result = await open(t, PHONE);

    expect(result.map((row) => row.mediaUrl)).toEqual([expect.any(String), null, null]);
  });

  it("is for admins only", async () => {
    const t = setup();
    vi.mocked(requireAdmin).mockRejectedValueOnce(new Error("Not authorised"));

    await expect(open(t, PHONE)).rejects.toThrow("Not authorised");
  });
});

describe("unseen messages", () => {
  it("counts numbers with an unseen message, and markConversationSeen clears one number", async () => {
    const t = setup();
    const other = "+16475550102";
    await insertMessage(t);
    await insertMessage(t, { at: NOW + 1 });
    await insertMessage(t, { phone: other });
    await insertMessage(t, { phone: "+19055550103", seenAt: NOW });
    await insertReply(t, { phone: "+14165550104" });

    expect(await t.query(api.whatsapp.inbox.unseenCount, {})).toBe(2);

    expect(await t.mutation(api.whatsapp.inbox.markConversationSeen, { phone: PHONE })).toBeNull();

    expect(await t.query(api.whatsapp.inbox.unseenCount, {})).toBe(1);
    const rows = await messagesOf(t);
    expect(rows.filter((row) => row.phone === PHONE).map((row) => row.seenAt)).toEqual([NOW, NOW]);
    expect(rows.find((row) => row.phone === other)?.seenAt).toBeUndefined();
  });

  it("is for admins only", async () => {
    const t = setup();
    const id = await insertMessage(t);
    vi.mocked(requireAdmin).mockRejectedValueOnce(new Error("Not authorised"));

    await expect(t.mutation(api.whatsapp.inbox.markConversationSeen, { phone: PHONE })).rejects.toThrow(
      "Not authorised",
    );

    expect((await readMessage(t, id))?.seenAt).toBeUndefined();
  });
});

describe("a party's conversations", () => {
  it("lists every number they were reached at, with or without messages, and skips the rest", async () => {
    const t = setup();
    const rae = await namedParty(t, "Rae Haddad");
    const withMessages = "+14165550123";
    const silent = "+16475550102";
    await reached(t, rae, withMessages, { status: "delivered" });
    await reached(t, rae, withMessages);
    await reached(t, rae, silent, { status: "read" });
    await reached(t, rae, "+19055550103", { status: "failed", error: "No" });
    await reached(t, rae, "+19055550104", { status: "queued" });
    await reached(t, rae, undefined, { to: undefined });
    await reached(t, rae, "rae@example.com", { channel: "email", to: "rae@example.com" });
    await reached(t, await insertParty(t), "+14165550105");
    await insertMessage(t, { phone: withMessages });

    const phones = await t.query(api.whatsapp.inbox.partyWhatsAppNumbers, { partyId: rae });

    expect([...phones].sort()).toEqual([silent, withMessages].sort());
  });

  it("is empty for a party we never reached on WhatsApp", async () => {
    const t = setup();
    const rae = await namedParty(t, "Rae Haddad");
    await reached(t, rae, "+19055550103", { status: "failed", error: "No" });

    expect(await t.query(api.whatsapp.inbox.partyWhatsAppNumbers, { partyId: rae })).toEqual([]);
  });
});
