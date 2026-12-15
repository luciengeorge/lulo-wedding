import type { EmailEvent, EmailId, EmailStatus } from "@convex-dev/resend";

import { vOnEmailEventArgs } from "@convex-dev/resend";
import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";

import { internalMutation } from "./_generated/server";
import { checkSpamBrake } from "./campaigns";
import { resend } from "./email/resend";

/**
 * Outbound messages to parties, and what became of them.
 *
 * Email rows are written before the message is queued and matched back to it by
 * the Resend component's EmailId once queued. Delivery, open and click events
 * then arrive through the component's webhook into `handleEmailEvent`.
 *
 * WhatsApp rows carry their own id to Meta and back, and get Meta's message id
 * once it takes them. Statuses arrive through convex/whatsapp/inbox.ts.
 */

type SendStatus = Doc<"sends">["status"];

/** Once one of these is recorded nothing later replaces it, whatever order events arrive in. */
const TERMINAL: ReadonlySet<SendStatus> = new Set(["bounced", "complained", "failed", "cancelled"]);

/**
 * How far along a message is. Webhook events can arrive out of order, and a late
 * `email.sent` must not drag a delivered message back to "sent".
 */
const PROGRESS: Record<SendStatus, number> = {
  queued: 0,
  sent: 1,
  delivery_delayed: 2,
  delivered: 3,
  read: 4,
  bounced: 5,
  complained: 5,
  failed: 5,
  cancelled: 5,
};

function advance(current: SendStatus, next: SendStatus): SendStatus {
  if (TERMINAL.has(current)) return current;
  return PROGRESS[next] >= PROGRESS[current] ? next : current;
}

/**
 * The patch one webhook event makes to a send row. Pure, so the precedence rules
 * are tested without a database.
 *
 * Opens and clicks never move the status, they only stamp times and counters.
 * The clicked URL is never stored: every link in an invitation carries the
 * party's token.
 */
export function applyEmailEvent(send: Doc<"sends">, event: EmailEvent): Partial<Doc<"sends">> {
  const parsed = Date.parse(event.created_at);
  const at = Number.isNaN(parsed) ? Date.now() : parsed;

  switch (event.type) {
    case "email.sent":
      return { status: advance(send.status, "sent") };
    case "email.delivery_delayed":
      return { status: advance(send.status, "delivery_delayed") };
    case "email.delivered":
      return { status: advance(send.status, "delivered"), deliveredAt: send.deliveredAt ?? at };
    case "email.bounced":
      return TERMINAL.has(send.status)
        ? {}
        : { status: "bounced", bouncedAt: at, bounceReason: event.data.bounce.message };
    case "email.complained":
      return TERMINAL.has(send.status) ? {} : { status: "complained", complainedAt: at };
    case "email.failed":
      return TERMINAL.has(send.status) ? {} : { status: "failed", failedAt: at, error: event.data.failed.reason };
    case "email.opened":
      return {
        firstOpenedAt: Math.min(send.firstOpenedAt ?? at, at),
        lastOpenedAt: Math.max(send.lastOpenedAt ?? at, at),
        openCount: send.openCount + 1,
      };
    case "email.clicked":
      return {
        firstClickedAt: Math.min(send.firstClickedAt ?? at, at),
        lastClickedAt: Math.max(send.lastClickedAt ?? at, at),
        clickCount: send.clickCount + 1,
      };
  }
}

/** One entry of a WhatsApp webhook's `statuses`, as far as the app reads it. */
export type WhatsAppStatus = {
  id: string;
  status: string;
  timestamp?: string;
  errors?: { code?: number; title?: string }[];
};

/** Meta's error codes the couple may meet, in plain words. */
export function whatsAppError(code?: number, title?: string): string {
  if (code === 131026) return "This number is not on WhatsApp, or cannot get messages.";
  if (code === 131048) return "Meta limited the number for spam: too many people blocked or reported it.";
  if (code === 131049) return "Meta held it back so people do not get too many business messages.";
  if (code === 130472) return "Meta left this number out of marketing messages as part of a test.";
  if (code !== undefined && code >= 132000 && code < 133000) {
    return "Meta refused the template: check it is approved and its parameters match.";
  }
  const why = title ?? "Meta could not send this message.";
  return code === undefined ? why : `${why} (${code})`;
}

/** What a WhatsApp status reads and writes: a `sends` row, or a reply in `whatsappMessages`. */
type WhatsAppStatusRow = Pick<Doc<"sends">, "status" | "deliveredAt" | "readAt" | "waMessageId" | "uncertain"> &
  Partial<Pick<Doc<"sends">, "channel" | "cancelKind">>;

/** Stop can land while Meta is taking the message; Meta saying it has it wins. */
const stoppedInFlight = (send: WhatsAppStatusRow) =>
  send.channel === "whatsapp" && send.status === "cancelled" && send.cancelKind === "stopped";

/**
 * The patch one WhatsApp status makes to a send row or a reply. Pure: `now` stands in for
 * a status that carries no time of its own.
 *
 * Any status means Meta has the message, so it settles an uncertain row. A
 * repeat or a status behind the row's gives an empty patch. Delivered and read
 * beat failed in either order, since Send again puts two tries on one row: a
 * failure never moves a delivered or read row back, and a delivery clears an
 * earlier failure.
 */
export function applyWhatsAppStatus<R extends WhatsAppStatusRow>(
  send: R,
  event: WhatsAppStatus,
  now: number,
): Partial<R> {
  const seconds = Number(event.timestamp);
  const at = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : now;
  const inFlight = stoppedInFlight(send);
  const recovered = send.status === "failed" && (event.status === "delivered" || event.status === "read");
  const current: SendStatus = inFlight || recovered ? "queued" : send.status;

  let change: Partial<Doc<"sends">>;
  switch (event.status) {
    case "sent":
      change = { status: advance(current, "sent") };
      break;
    case "delivered":
      change = { status: advance(current, "delivered"), deliveredAt: send.deliveredAt ?? at };
      break;
    case "read":
      change = { status: advance(current, "read"), deliveredAt: send.deliveredAt ?? at, readAt: send.readAt ?? at };
      break;
    case "failed": {
      if (TERMINAL.has(current) || current === "delivered" || current === "read") return {};
      const error = event.errors?.[0];
      change = {
        status: "failed",
        failedAt: at,
        error: whatsAppError(error?.code, error?.title),
        ...(error?.code === undefined ? {} : { errorCode: error.code }),
      };
      break;
    }
    default:
      return {};
  }

  const patch: Partial<Doc<"sends">> = {
    ...change,
    waMessageId: send.waMessageId ?? event.id,
    uncertain: undefined,
    whatsAppAttempt: undefined,
    ...(inFlight ? { cancelKind: undefined, error: change.error } : {}),
    ...(recovered ? { failedAt: undefined, error: undefined, errorCode: undefined } : {}),
  };
  return Object.fromEntries(
    Object.entries(patch).filter(([key, value]) => send[key as keyof R] !== value),
  ) as Partial<R>;
}

/**
 * The component's callback for every webhook event.
 *
 * Auth email (magic links, password resets) goes through the same component but
 * has no send row, so an unknown id is the ordinary case, not an error.
 */
export const handleEmailEvent = internalMutation({
  args: vOnEmailEventArgs,
  returns: v.null(),
  handler: async (ctx, { id, event }) => {
    const send = await ctx.db
      .query("sends")
      .withIndex("by_email_id", (q) => q.eq("emailId", id))
      .unique();
    if (!send) return null;

    const patch = applyEmailEvent(send, event);
    if (Object.keys(patch).length > 0) await ctx.db.patch(send._id, patch);
    return null;
  },
});

export const attachEmailId = internalMutation({
  args: { sendId: v.id("sends"), emailId: v.string() },
  returns: v.null(),
  handler: async (ctx, { sendId, emailId }) => {
    if (await ctx.db.get(sendId)) await ctx.db.patch(sendId, { emailId });
    return null;
  },
});

/**
 * For a message that never reached the queue, such as a deployment missing its
 * Resend key, or one Meta refused. A WhatsApp refusal may trip the spam brake.
 */
export const markFailed = internalMutation({
  args: { sendId: v.id("sends"), error: v.string(), errorCode: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { sendId, error, errorCode }) => {
    const send = await ctx.db.get(sendId);
    if (!send || send.status === "delivered" || send.status === "read" || send.status === "cancelled") return null;
    await ctx.db.patch(sendId, {
      status: "failed",
      failedAt: Date.now(),
      error,
      errorCode,
      whatsAppAttempt: undefined,
    });
    if (send.channel === "whatsapp" && send.campaignId) await checkSpamBrake(ctx, send.campaignId);
    return null;
  },
});

/**
 * As far as the app can tell the message went out, as on a deployment that
 * captures email. `waMessageId` is Meta taking a WhatsApp message; `uncertain`
 * is the send action not hearing back, so it may or may not have gone.
 */
export const markSent = internalMutation({
  args: { sendId: v.id("sends"), waMessageId: v.optional(v.string()), uncertain: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { sendId, waMessageId, uncertain }) => {
    const send = await ctx.db.get(sendId);
    if (!send) return null;
    const patch: Partial<Doc<"sends">> = waMessageId
      ? applyWhatsAppStatus(send, { id: waMessageId, status: "sent" }, Date.now())
      : uncertain
        ? send.status === "queued"
          ? { status: "sent", uncertain: true }
          : {}
        : { status: advance(send.status, "sent") };
    if (Object.keys(patch).length > 0) await ctx.db.patch(sendId, { ...patch, whatsAppAttempt: undefined });
    return null;
  },
});

/** How long a row may sit at "queued" before the cron asks the Resend component about it. */
export const RECONCILE_AFTER_MS = 5 * 60 * 1000;
/** A row with no EmailId this long after it was written: the action meant to queue it died. */
export const LOST_AFTER_MS = 60 * 60 * 1000;
/** A WhatsApp row still queued this long after its send action started: the action died, Meta may have it. */
const UNCERTAIN_AFTER_MS = 10 * 60 * 1000;
/** One wedding's worth of email, with room to spare. */
const RECONCILE_BATCH = 100;

/**
 * The patch that brings a row still at "queued" up to what the Resend component
 * knows about its email. Pure, so the mapping is tested without a database.
 *
 * Times are when we noticed, not when it happened: the component does not say.
 * Opens and clicks are left to the webhook, which carries their times.
 */
export function reconcileWithStatus(
  send: Doc<"sends">,
  status: EmailStatus | null,
  now: number,
): Partial<Doc<"sends">> {
  if (TERMINAL.has(send.status)) return {};

  if (status === null) {
    return { status: "failed", failedAt: now, error: "The email queue has no record of this message." };
  }
  if (status.status === "failed" || status.failed) {
    return { status: "failed", failedAt: now, error: status.errorMessage ?? "Resend could not send this email." };
  }
  if (status.status === "cancelled") {
    return {
      status: "failed",
      failedAt: now,
      error: status.errorMessage ?? "The email was cancelled before it went out.",
    };
  }
  if (status.status === "bounced" || status.bounced) {
    return {
      status: "bounced",
      bouncedAt: now,
      ...(status.errorMessage ? { bounceReason: status.errorMessage } : {}),
    };
  }
  if (status.complained) return { status: "complained", complainedAt: now };

  switch (status.status) {
    case "waiting":
    case "queued":
      return {};
    case "sent":
      return { status: advance(send.status, "sent") };
    case "delivery_delayed":
      return { status: advance(send.status, "delivery_delayed") };
    case "delivered":
      return { status: advance(send.status, "delivered"), deliveredAt: send.deliveredAt ?? now };
  }
}

/**
 * Catches email rows the webhook will never move.
 *
 * The Resend component marks an email failed when its batch to Resend's API fails,
 * or cancelled when that batch is cancelled, and in neither case calls
 * `onEmailEvent`: only Resend's webhook does, and Resend never saw the message.
 * Without this the row sits at "queued" for good and /admin reads it as in flight.
 *
 * Runs every five minutes from convex/crons.ts, on rows queued for longer than
 * that. A row the component still has in its queue is left for the next run.
 *
 * A WhatsApp row from a run that the send action never settled is marked sent but uncertain:
 * it counts as reached, and the couple can resend it or wait for a late status.
 * A reply to a guest stuck the same way gets the same mark.
 */
export const reconcileQueued = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const stale = await ctx.db
      .query("sends")
      .withIndex("by_status", (q) => q.eq("status", "queued").lt("sentAt", now - RECONCILE_AFTER_MS))
      .take(RECONCILE_BATCH);

    for (const send of stale) {
      if (send.channel === "whatsapp") {
        const apiSend = send.campaignId !== undefined && !send.waMessageId && send.scheduledId === undefined;
        if (apiSend && send.sentAt < now - UNCERTAIN_AFTER_MS) {
          await ctx.db.patch(send._id, { status: "sent", uncertain: true, whatsAppAttempt: undefined });
        }
        continue;
      }
      if (send.channel !== "email") continue;

      let patch: Partial<Doc<"sends">>;
      if (send.emailId) {
        patch = reconcileWithStatus(send, await resend.status(ctx, send.emailId as EmailId), now);
      } else if (send.sentAt < now - LOST_AFTER_MS) {
        patch = { status: "failed", failedAt: now, error: "This email never reached the queue." };
      } else {
        continue;
      }

      if (Object.keys(patch).length > 0) await ctx.db.patch(send._id, patch);
    }

    const stuckReplies = await ctx.db
      .query("whatsappMessages")
      .withIndex("by_status", (q) => q.eq("status", "queued").lt("at", now - UNCERTAIN_AFTER_MS))
      .take(RECONCILE_BATCH);
    for (const reply of stuckReplies) await ctx.db.patch(reply._id, { status: "sent", uncertain: true });
    return null;
  },
});
