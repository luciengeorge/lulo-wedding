// @vitest-environment edge-runtime
/// <reference types="vite/client" />
import type { EmailStatus } from "@convex-dev/resend";

import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

import { internal } from "./_generated/api";
import schema from "./schema";
import { applyWhatsAppStatus, LOST_AFTER_MS, RECONCILE_AFTER_MS, reconcileWithStatus, whatsAppError } from "./sends";

/** What the Resend component reports for each EmailId; absent means it has no record. */
const component = vi.hoisted(() => ({ statuses: new Map<string, unknown>() }));
vi.mock("./email/resend", () => ({
  resend: { status: vi.fn(async (_ctx: unknown, emailId: string) => component.statuses.get(emailId) ?? null) },
}));

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.parse("2026-10-01T10:00:00.000Z");

function status(overrides: Partial<EmailStatus> = {}): EmailStatus {
  return {
    status: "queued",
    errorMessage: null,
    bounced: false,
    complained: false,
    failed: false,
    deliveryDelayed: false,
    opened: false,
    clicked: false,
    ...overrides,
  };
}

const send = (overrides: Partial<Doc<"sends">> = {}): Doc<"sends"> => ({
  _id: "s1" as Id<"sends">,
  _creationTime: 1,
  partyId: "p1" as Id<"parties">,
  channel: "email",
  kind: "invite",
  to: "rae@example.com",
  emailId: "email-1",
  status: "queued",
  sentAt: NOW - RECONCILE_AFTER_MS - 1,
  openCount: 0,
  clickCount: 0,
  ...overrides,
});

let parties = 0;
async function insertParty(ctx: MutationCtx): Promise<Id<"parties">> {
  parties++;
  return await ctx.db.insert("parties", {
    importKey: `k${parties}`,
    displayName: "Rae & Cherif",
    surname: "Haddad",
    token: `t${parties}`,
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
}

describe("reconcileWithStatus", () => {
  it("marks a failed email failed, with the component's error", () => {
    expect(
      reconcileWithStatus(send(), status({ status: "failed", errorMessage: "Resend API error: 422" }), NOW),
    ).toEqual({ status: "failed", failedAt: NOW, error: "Resend API error: 422" });
  });

  it("marks a cancelled email failed, since it will never go out", () => {
    expect(
      reconcileWithStatus(
        send(),
        status({ status: "cancelled", errorMessage: "Resend API batch job was cancelled" }),
        NOW,
      ),
    ).toEqual({ status: "failed", failedAt: NOW, error: "Resend API batch job was cancelled" });
    expect(reconcileWithStatus(send(), status({ status: "cancelled" }), NOW)).toMatchObject({
      status: "failed",
      error: expect.any(String),
    });
  });

  it("marks an email the component has no record of failed", () => {
    expect(reconcileWithStatus(send(), null, NOW)).toMatchObject({ status: "failed", failedAt: NOW });
  });

  it("leaves an email still in the component's queue alone", () => {
    expect(reconcileWithStatus(send(), status({ status: "waiting" }), NOW)).toEqual({});
    expect(reconcileWithStatus(send(), status({ status: "queued" }), NOW)).toEqual({});
  });

  it("moves a sent, delayed or delivered email forward", () => {
    expect(reconcileWithStatus(send(), status({ status: "sent" }), NOW)).toEqual({ status: "sent" });
    expect(reconcileWithStatus(send(), status({ status: "delivery_delayed" }), NOW)).toEqual({
      status: "delivery_delayed",
    });
    expect(reconcileWithStatus(send(), status({ status: "delivered" }), NOW)).toEqual({
      status: "delivered",
      deliveredAt: NOW,
    });
  });

  it("records a bounce or a spam complaint the webhook missed", () => {
    expect(
      reconcileWithStatus(send(), status({ status: "bounced", bounced: true, errorMessage: "No mailbox" }), NOW),
    ).toEqual({ status: "bounced", bouncedAt: NOW, bounceReason: "No mailbox" });
    expect(reconcileWithStatus(send(), status({ status: "delivered", complained: true }), NOW)).toEqual({
      status: "complained",
      complainedAt: NOW,
    });
  });

  /** Same precedence as `applyEmailEvent`: nothing replaces a terminal status, nothing moves backwards. */
  it("never overrides a terminal status or drags a row backwards", () => {
    for (const terminal of ["bounced", "complained", "failed"] as const) {
      expect(reconcileWithStatus(send({ status: terminal }), status({ status: "delivered" }), NOW)).toEqual({});
      expect(reconcileWithStatus(send({ status: terminal }), null, NOW)).toEqual({});
    }
    expect(reconcileWithStatus(send({ status: "delivered" }), status({ status: "sent" }), NOW)).toEqual({
      status: "delivered",
    });
  });
});

describe("reconcileQueued", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    component.statuses.clear();
  });
  afterEach(() => vi.useRealTimers());

  async function insert(t: ReturnType<typeof convexTest>, overrides: Partial<Doc<"sends">>) {
    return await t.run(async (ctx) => {
      const partyId = await insertParty(ctx);
      const { _id, _creationTime, ...fields } = send({ partyId, ...overrides });
      return await ctx.db.insert("sends", fields);
    });
  }

  const read = (t: ReturnType<typeof convexTest>, id: Id<"sends">) => t.run((ctx) => ctx.db.get(id));

  it("settles stale queued rows from the component, and leaves the rest", async () => {
    const t = convexTest(schema, modules);
    const stale = NOW - RECONCILE_AFTER_MS - 1;

    component.statuses.set("failed", status({ status: "failed", errorMessage: "Resend API error: 500" }));
    component.statuses.set("cancelled", status({ status: "cancelled", errorMessage: "cancelled" }));
    component.statuses.set("delivered", status({ status: "delivered" }));
    component.statuses.set("waiting", status({ status: "waiting" }));
    component.statuses.set("fresh", status({ status: "failed" }));

    const failed = await insert(t, { emailId: "failed", sentAt: stale });
    const cancelled = await insert(t, { emailId: "cancelled", sentAt: stale });
    const delivered = await insert(t, { emailId: "delivered", sentAt: stale });
    const waiting = await insert(t, { emailId: "waiting", sentAt: stale });
    const fresh = await insert(t, { emailId: "fresh", sentAt: NOW - 1000 });
    const alreadySent = await insert(t, { emailId: "failed", sentAt: stale, status: "sent" });

    await t.mutation(internal.sends.reconcileQueued, {});

    expect(await read(t, failed)).toMatchObject({ status: "failed", failedAt: NOW, error: "Resend API error: 500" });
    expect(await read(t, cancelled)).toMatchObject({ status: "failed", error: "cancelled" });
    expect(await read(t, delivered)).toMatchObject({ status: "delivered", deliveredAt: NOW });
    expect(await read(t, waiting)).toMatchObject({ status: "queued" });
    // Too new to judge: the component may still be working on it.
    expect(await read(t, fresh)).toMatchObject({ status: "queued" });
    // Only queued rows are the cron's business; the webhook owns the rest.
    expect(await read(t, alreadySent)).toMatchObject({ status: "sent" });
  });

  it("fails a row that never got an EmailId, once it is clearly lost", async () => {
    const t = convexTest(schema, modules);
    const lost = await insert(t, { emailId: undefined, sentAt: NOW - LOST_AFTER_MS - 1 });
    const pending = await insert(t, { emailId: undefined, sentAt: NOW - RECONCILE_AFTER_MS - 1 });
    const whatsapp = await insert(t, { emailId: undefined, channel: "whatsapp", sentAt: NOW - LOST_AFTER_MS - 1 });

    await t.mutation(internal.sends.reconcileQueued, {});

    expect(await read(t, lost)).toMatchObject({ status: "failed", failedAt: NOW });
    expect(await read(t, pending)).toMatchObject({ status: "queued" });
    expect(await read(t, whatsapp)).toMatchObject({ status: "queued" });
  });
});

describe("markSent", () => {
  it("moves a queued row to sent and never drags a later status back", async () => {
    const t = convexTest(schema, modules);
    const [queued, delivered] = await t.run(async (ctx) => {
      const partyId = await insertParty(ctx);
      const fields = {
        partyId,
        channel: "email" as const,
        kind: "receipt" as const,
        sentAt: 1,
        openCount: 0,
        clickCount: 0,
      };
      return [
        await ctx.db.insert("sends", { ...fields, status: "queued" }),
        await ctx.db.insert("sends", { ...fields, status: "delivered" }),
      ];
    });

    await t.mutation(internal.sends.markSent, { sendId: queued });
    await t.mutation(internal.sends.markSent, { sendId: delivered });

    expect((await t.run((ctx) => ctx.db.get(queued)))?.status).toBe("sent");
    expect((await t.run((ctx) => ctx.db.get(delivered)))?.status).toBe("delivered");
  });
});

describe("applyWhatsAppStatus", () => {
  const MINUTE = 60 * 1000;
  const wa = (overrides: Partial<Doc<"sends">> = {}) =>
    send({ channel: "whatsapp", to: "+442079460123", emailId: undefined, status: "sent", ...overrides });
  const at = (offset = 0) => String(Math.floor(NOW / 1000) + offset);
  const apply = (row: Doc<"sends">, patch: Partial<Doc<"sends">>) => ({ ...row, ...patch }) as Doc<"sends">;

  it("moves a row forward and keeps Meta's id and the status's own time", () => {
    expect(
      applyWhatsAppStatus(wa({ status: "queued" }), { id: "wamid.1", status: "sent", timestamp: at() }, NOW),
    ).toEqual({
      status: "sent",
      waMessageId: "wamid.1",
    });
    expect(
      applyWhatsAppStatus(
        wa({ waMessageId: "wamid.1" }),
        { id: "wamid.1", status: "delivered", timestamp: at(5) },
        NOW,
      ),
    ).toEqual({
      status: "delivered",
      deliveredAt: NOW + 5000,
    });
  });

  it("gives an empty patch for the same status twice", () => {
    const event = { id: "wamid.1", status: "delivered", timestamp: at() };
    const first = applyWhatsAppStatus(wa(), event, NOW);
    expect(first).toMatchObject({ status: "delivered" });
    expect(applyWhatsAppStatus(apply(wa(), first), event, NOW)).toEqual({});
  });

  it("does not drag a row backwards when statuses arrive out of order", () => {
    const delivered = wa({ status: "delivered", deliveredAt: NOW, waMessageId: "wamid.1" });
    expect(applyWhatsAppStatus(delivered, { id: "wamid.1", status: "sent", timestamp: at(-30) }, NOW)).toEqual({});
    const read = wa({ status: "read", deliveredAt: NOW, readAt: NOW, waMessageId: "wamid.1" });
    expect(applyWhatsAppStatus(read, { id: "wamid.1", status: "delivered", timestamp: at(60) }, NOW)).toEqual({});
    expect(applyWhatsAppStatus(read, { id: "wamid.1", status: "sent", timestamp: at(-60) }, NOW)).toEqual({});
  });

  it("still learns Meta's id from a late status that changes nothing else", () => {
    expect(
      applyWhatsAppStatus(wa({ status: "delivered", deliveredAt: NOW }), { id: "wamid.9", status: "sent" }, NOW),
    ).toEqual({
      waMessageId: "wamid.9",
    });
  });

  it("stamps delivery as well when read arrives before delivered", () => {
    const patch = applyWhatsAppStatus(
      wa({ waMessageId: "wamid.1" }),
      {
        id: "wamid.1",
        status: "read",
        timestamp: at(10),
      },
      NOW,
    );
    expect(patch).toEqual({ status: "read", deliveredAt: NOW + 10_000, readAt: NOW + 10_000 });
    expect(
      applyWhatsAppStatus(
        apply(wa({ waMessageId: "wamid.1" }), patch),
        {
          id: "wamid.1",
          status: "delivered",
          timestamp: at(20),
        },
        NOW,
      ),
    ).toEqual({});
  });

  it("keeps the first delivery time when read comes later", () => {
    const row = wa({ status: "delivered", deliveredAt: NOW, waMessageId: "wamid.1" });
    expect(applyWhatsAppStatus(row, { id: "wamid.1", status: "read", timestamp: at(90) }, NOW)).toEqual({
      status: "read",
      readAt: NOW + 90_000,
    });
  });

  it("fails a sent row with Meta's code and a plain reason", () => {
    const patch = applyWhatsAppStatus(
      wa({ waMessageId: "wamid.1" }),
      {
        id: "wamid.1",
        status: "failed",
        timestamp: at(3),
        errors: [{ code: 131049, title: "Healthy ecosystem engagement" }],
      },
      NOW,
    );
    expect(patch).toEqual({
      status: "failed",
      failedAt: NOW + 3000,
      errorCode: 131049,
      error: "Meta held it back so people do not get too many business messages.",
    });
  });

  it("fails a row that has no error attached, and never replaces a failure", () => {
    const patch = applyWhatsAppStatus(wa(), { id: "wamid.1", status: "failed", timestamp: at() }, NOW);
    expect(patch).toMatchObject({ status: "failed", error: "Meta could not send this message." });
    expect(patch).not.toHaveProperty("errorCode");

    const failed = apply(wa(), patch);
    expect(applyWhatsAppStatus(failed, { id: "wamid.1", status: "sent" }, NOW)).toEqual({});
    expect(applyWhatsAppStatus(failed, { id: "wamid.1", status: "failed", errors: [{ code: 131026 }] }, NOW)).toEqual(
      {},
    );
  });

  it("never moves a delivered or read row back to failed", () => {
    const event = { id: "wamid.1", status: "failed" as const, errors: [{ code: 131049 }] };
    expect(applyWhatsAppStatus(wa({ status: "delivered", deliveredAt: NOW }), event, NOW)).toEqual({});
    expect(applyWhatsAppStatus(wa({ status: "read", deliveredAt: NOW, readAt: NOW }), event, NOW)).toEqual({});
  });

  it("lets a delivery or a read clear an earlier failure, which a second try can leave behind", () => {
    const failed = wa({ status: "failed", failedAt: NOW, error: "Meta held it back", errorCode: 131049 });
    for (const status of ["delivered", "read"] as const) {
      const patch = applyWhatsAppStatus(failed, { id: "wamid.1", status, timestamp: at(30) }, NOW);
      expect(patch).toMatchObject({ status });
      const row = apply(failed, patch);
      expect(row.failedAt).toBeUndefined();
      expect(row.error).toBeUndefined();
      expect(row.errorCode).toBeUndefined();
    }
  });

  it("settles an uncertain row with any status, and clears the doubt", () => {
    const uncertain = wa({ uncertain: true });
    expect(applyWhatsAppStatus(uncertain, { id: "wamid.1", status: "delivered", timestamp: at() }, NOW)).toEqual({
      status: "delivered",
      deliveredAt: NOW,
      waMessageId: "wamid.1",
      uncertain: undefined,
    });
    expect(applyWhatsAppStatus(uncertain, { id: "wamid.1", status: "sent" }, NOW)).toEqual({
      waMessageId: "wamid.1",
      uncertain: undefined,
    });
    expect(
      applyWhatsAppStatus(uncertain, { id: "wamid.1", status: "failed", errors: [{ code: 131026 }] }, NOW),
    ).toMatchObject({
      status: "failed",
      errorCode: 131026,
      uncertain: undefined,
    });
  });

  it("lets Meta's word beat a Stop that landed while the message was being taken", () => {
    const stopped = wa({ status: "cancelled", cancelKind: "stopped", error: "Stopped before it was sent." });
    expect(applyWhatsAppStatus(stopped, { id: "wamid.1", status: "sent" }, NOW)).toEqual({
      status: "sent",
      cancelKind: undefined,
      error: undefined,
      waMessageId: "wamid.1",
    });
    expect(applyWhatsAppStatus(stopped, { id: "wamid.1", status: "delivered", timestamp: at() }, NOW)).toMatchObject({
      status: "delivered",
      cancelKind: undefined,
      error: undefined,
    });
    expect(
      applyWhatsAppStatus(stopped, { id: "wamid.1", status: "failed", errors: [{ code: 131026 }] }, NOW),
    ).toMatchObject({
      status: "failed",
      cancelKind: undefined,
      errorCode: 131026,
    });
  });

  it("ignores statuses it does not read", () => {
    expect(applyWhatsAppStatus(wa(), { id: "wamid.1", status: "played" }, NOW)).toEqual({});
    expect(applyWhatsAppStatus(wa(), { id: "wamid.1", status: "deleted" }, NOW)).toEqual({});
  });

  it("falls back to the time it is given when Meta's is missing or not a number", () => {
    expect(applyWhatsAppStatus(wa(), { id: "wamid.1", status: "delivered" }, NOW + MINUTE)).toMatchObject({
      deliveredAt: NOW + MINUTE,
    });
    expect(
      applyWhatsAppStatus(wa(), { id: "wamid.1", status: "delivered", timestamp: "soon" }, NOW + MINUTE),
    ).toMatchObject({
      deliveredAt: NOW + MINUTE,
    });
  });
});

describe("whatsAppError", () => {
  it("puts Meta's codes in plain words", () => {
    expect(whatsAppError(131026)).toBe("This number is not on WhatsApp, or cannot get messages.");
    expect(whatsAppError(131048)).toMatch(/spam/);
    expect(whatsAppError(131049)).toMatch(/too many business messages/);
    expect(whatsAppError(130472)).toMatch(/marketing/);
    expect(whatsAppError(132001)).toMatch(/template/);
    expect(whatsAppError(132999)).toMatch(/template/);
  });

  it("falls back to Meta's title with the code, or a plain line when there is neither", () => {
    expect(whatsAppError(100, "Invalid parameter")).toBe("Invalid parameter (100)");
    expect(whatsAppError(undefined, "Something broke")).toBe("Something broke");
    expect(whatsAppError()).toBe("Meta could not send this message.");
    expect(whatsAppError(100)).toBe("Meta could not send this message. (100)");
  });
});

describe("WhatsApp rows", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  const MINUTE = 60 * 1000;
  async function insert(t: ReturnType<typeof convexTest>, overrides: Partial<Doc<"sends">> = {}) {
    return await t.run(async (ctx) => {
      const partyId = await insertParty(ctx);
      const campaignId = await ctx.db.insert("campaigns", {
        kind: "invite",
        channel: "whatsapp",
        createdAt: NOW,
        createdBy: "laura@example.com",
        total: 1,
        status: "sending",
        clientRequestId: `req-${partyId}`,
      });
      return await ctx.db.insert("sends", {
        partyId,
        channel: "whatsapp",
        kind: "invite",
        to: "+442079460123",
        status: "queued",
        sentAt: NOW - 11 * MINUTE,
        openCount: 0,
        clickCount: 0,
        campaignId,
        ...overrides,
      });
    });
  }
  const read = (t: ReturnType<typeof convexTest>, id: Id<"sends">) => t.run((ctx) => ctx.db.get(id));

  it("marks a row Meta took with its message id, and keeps a later status", async () => {
    const t = convexTest(schema, modules);
    const queued = await insert(t, { sentAt: NOW });
    const delivered = await insert(t, { sentAt: NOW, status: "delivered", waMessageId: "wamid.old" });

    await t.mutation(internal.sends.markSent, { sendId: queued, waMessageId: "wamid.1" });
    await t.mutation(internal.sends.markSent, { sendId: delivered, waMessageId: "wamid.old" });

    expect(await read(t, queued)).toMatchObject({ status: "sent", waMessageId: "wamid.1" });
    expect(await read(t, delivered)).toMatchObject({ status: "delivered" });
  });

  it("marks a row uncertain only while it is still queued", async () => {
    const t = convexTest(schema, modules);
    const queued = await insert(t, { sentAt: NOW });
    const sent = await insert(t, { sentAt: NOW, status: "sent", waMessageId: "wamid.2" });

    await t.mutation(internal.sends.markSent, { sendId: queued, uncertain: true });
    await t.mutation(internal.sends.markSent, { sendId: sent, uncertain: true });

    expect(await read(t, queued)).toMatchObject({ status: "sent", uncertain: true });
    expect((await read(t, sent))?.uncertain).toBeUndefined();
  });

  it("keeps the error code on a refused row", async () => {
    const t = convexTest(schema, modules);
    const id = await insert(t, { sentAt: NOW });

    await t.mutation(internal.sends.markFailed, { sendId: id, error: "Not on WhatsApp", errorCode: 131026 });

    expect(await read(t, id)).toMatchObject({
      status: "failed",
      failedAt: NOW,
      error: "Not on WhatsApp",
      errorCode: 131026,
    });
  });

  it("leaves a delivered or read row alone when a failure is recorded late", async () => {
    const t = convexTest(schema, modules);
    const delivered = await insert(t, { sentAt: NOW, status: "delivered", waMessageId: "wamid.4" });

    await t.mutation(internal.sends.markFailed, { sendId: delivered, error: "Try 2 refused", errorCode: 131049 });

    const row = await read(t, delivered);
    expect(row).toMatchObject({ status: "delivered" });
    expect(row?.error).toBeUndefined();
  });

  it("marks a row uncertain when its action never settled it within ten minutes", async () => {
    const t = convexTest(schema, modules);
    const lost = await insert(t, { sentAt: NOW - 11 * MINUTE });
    const recent = await insert(t, { sentAt: NOW - 9 * MINUTE });
    const answered = await insert(t, { sentAt: NOW - 11 * MINUTE, waMessageId: "wamid.3" });
    const future = await insert(t, { sentAt: NOW + 60 * MINUTE });
    const waiting = await insert(t, { sentAt: NOW - 11 * MINUTE });
    await t.run(async (ctx) => {
      const scheduledId = await ctx.scheduler.runAt(NOW + 60 * MINUTE, internal.sends.reconcileQueued, {});
      await ctx.db.patch(waiting, { scheduledId });
    });
    const handMarked = await insert(t, { sentAt: NOW - 11 * MINUTE, to: undefined, campaignId: undefined });

    await t.mutation(internal.sends.reconcileQueued, {});

    expect(await read(t, lost)).toMatchObject({ status: "sent", uncertain: true });
    expect(await read(t, recent)).toMatchObject({ status: "queued" });
    expect(await read(t, answered)).toMatchObject({ status: "queued" });
    expect(await read(t, future)).toMatchObject({ status: "queued" });
    expect(await read(t, waiting)).toMatchObject({ status: "queued" });
    expect(await read(t, handMarked)).toMatchObject({ status: "queued" });
  });
});
