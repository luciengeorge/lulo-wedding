// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc, Id } from "../_generated/dataModel";

import { api, internal } from "../_generated/api";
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
      { sendId, to: "+442079460123", params: { button: expect.stringMatching(`\\?s=${sendId}$`) } },
    ]);

    await receive(
      t,
      statusBody({ id: "wamid.first", status: "delivered", timestamp: seconds(), biz_opaque_callback_data: sendId }),
    );

    expect(await read(t, sendId)).toMatchObject({ status: "delivered", waMessageId: "wamid.first" });
    expect(await t.run((ctx) => ctx.db.query("sends").collect())).toHaveLength(1);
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
