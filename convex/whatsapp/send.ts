import { ConvexError, type Infer, v } from "convex/values";

import type { Id } from "../_generated/dataModel";
import type { CampaignKind, WhatsAppInviteParams } from "../campaigns";

import { createLogger } from "../../src/lib/logger";
import { maskPhone, parsePhones } from "../../src/lib/phones";
import { internal } from "../_generated/api";
import { action, internalAction, internalMutation, internalQuery, query, type QueryCtx } from "../_generated/server";
import { startArgs, startResult } from "../admin";
import {
  campaignKind,
  guestsOf,
  invitedEventLines,
  reminderStillNeeded,
  STOPPED,
  WHATSAPP_DEFAULT_LIMIT,
  whatsAppInviteParams,
} from "../campaigns";
import { cardUrl, STAND_IN } from "../cards/store";
import { requireAdmin } from "../lib/adminAuth";
import { whatsAppError } from "../sends";

/**
 * Meta's WhatsApp Cloud API: the invitation and reminder templates, the test
 * send, the account read, replies to guests and the files guests send. Statuses and
 * guests' messages come in through convex/whatsapp/inbox.ts.
 */

const GRAPH_VERSION = "v27.0";
const TIMEOUT_MS = 15_000;
/** Meta's rate limits, refused before it took the message, so safe to try again. */
const RETRY_CODES: ReadonlySet<number> = new Set([429, 130429]);
const TRIES = 3;
/** Meta's pair limit: about one message every 6 s to the same number, which two parties may share. */
const PAIR_LIMIT = 131056;
const PAIR_WAIT_MS = 7_000;
/** Two waits are long enough for "Draw cards" to get through every party (4 a second). */
const CARD_WAITS = 2;
const CARD_WAIT_MS = 60_000;
const MAX_MEDIA_BYTES = 20 * 1024 * 1024;
const retryDelay = (errorCode: number | undefined, attempt: number) =>
  errorCode === PAIR_LIMIT ? PAIR_WAIT_MS : 1000 * 2 ** (attempt - 1);

const logger = createLogger("whatsapp.send");

const params = v.object({ displayName: v.string(), eventsKey: v.string(), replyBy: v.string(), button: v.string() });

type Credentials = { token: string; phoneNumberId: string };
type Setup = Credentials & { template: string; language: string; password: string };
type Outcome =
  | { kind: "sent"; waMessageId: string }
  | { kind: "failed"; errorCode?: number; reason: string; limited?: true }
  | { kind: "uncertain" };
type GraphReply = {
  messages?: { id?: string }[];
  error?: { code?: number; message?: string };
  whatsapp_business_manager_messaging_limit?: string;
  quality_rating?: string;
  url?: string;
  file_size?: number;
};

const capturing = () => process.env.E2E_CAPTURE_EMAILS === "1";
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function credentials(): Credentials | null {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  return token && phoneNumberId ? { token, phoneNumberId } : null;
}

/** An invitation's template is a base name, given an events suffix per party; a reminder's is used as is. */
function setup(kind: CampaignKind = "invite"): Setup | null {
  const base = credentials();
  const template = kind === "invite" ? process.env.WHATSAPP_INVITE_TEMPLATE : process.env.WHATSAPP_REMINDER_TEMPLATE;
  const language = process.env.WHATSAPP_TEMPLATE_LANGUAGE;
  const password = process.env.GUEST_PASSWORD;
  return base && template && language && password ? { ...base, template, language, password } : null;
}

/** Throws on a timeout or dropped connection. */
async function graph(config: Credentials, path: string, init: RequestInit = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${config.token}`, "Content-Type": "application/json" },
      signal: controller.signal,
    });
    const body = (await response.json().catch(() => null)) as GraphReply | null;
    if (controller.signal.aborted) throw new Error("timed out");
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * An invitation carries the party's card as its header and names the events in
 * its template; a reminder has neither. Nor does it carry the password: its button
 * opens the party's own page, which needs none, and Meta refuses a short message
 * built around a password as a login code.
 */
function sendTemplate(
  config: Setup,
  message: { to: string; params: WhatsAppInviteParams; callbackData?: string } & (
    | { kind: "invite"; image: string }
    | { kind: "reminder" }
  ),
): Promise<Outcome> {
  return sendMessage(config, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: message.to,
    type: "template",
    ...(message.callbackData ? { biz_opaque_callback_data: message.callbackData } : {}),
    template: {
      name: message.kind === "invite" ? `${config.template}_${message.params.eventsKey}` : config.template,
      language: { code: config.language },
      components: [
        ...(message.kind === "invite"
          ? [{ type: "header", parameters: [{ type: "image", image: { link: message.image } }] }]
          : []),
        {
          type: "body",
          parameters: [
            { type: "text", parameter_name: "display_name", text: message.params.displayName },
            ...(message.kind === "invite" ? [{ type: "text", parameter_name: "password", text: config.password }] : []),
            { type: "text", parameter_name: "reply_by", text: message.params.replyBy },
          ],
        },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: message.params.button }] },
      ],
    },
  });
}

/**
 * One POST of a message. A refusal for a rate limit says `limited`, so the
 * caller may try again; any other refusal is final. No answer, or an answer
 * without Meta's message id, is uncertain: Meta may have it, so it is never
 * tried again.
 */
async function sendMessage(config: Credentials, message: object): Promise<Outcome> {
  const body = JSON.stringify(message);
  let reply: Awaited<ReturnType<typeof graph>>;
  try {
    reply = await graph(config, `${config.phoneNumberId}/messages`, { method: "POST", body });
  } catch {
    return { kind: "uncertain" };
  }
  const { status, body: answer } = reply;
  if (status >= 200 && status < 300) {
    const waMessageId = answer?.messages?.[0]?.id;
    return waMessageId ? { kind: "sent", waMessageId } : { kind: "uncertain" };
  }
  const code = answer?.error?.code;
  const limited = status === 429 || (code !== undefined && (RETRY_CODES.has(code) || code === PAIR_LIMIT));
  if (!limited && code === undefined && status >= 500) return { kind: "uncertain" };
  return {
    kind: "failed",
    ...(code === undefined ? {} : { errorCode: code }),
    reason: whatsAppError(code, answer?.error?.message),
    ...(limited ? { limited: true as const } : {}),
  };
}

const TIER_LIMITS: Record<string, number> = {
  TIER_50: 50,
  TIER_250: 250,
  TIER_1K: 1000,
  TIER_2K: 2000,
  TIER_10K: 10_000,
  TIER_100K: 100_000,
  TIER_UNLIMITED: 100_000,
};
const QUALITY = { GREEN: "green", YELLOW: "yellow", RED: "red" } as const;
const account = v.object({
  limit: v.number(),
  quality: v.union(v.literal("green"), v.literal("yellow"), v.literal("red"), v.literal("unknown")),
});
type Account = Infer<typeof account>;

/** Meta's daily limit on unique numbers and the number's quality. Anything unread falls back to a new number's 250. */
async function readAccount(): Promise<Account> {
  const fallback: Account = { limit: WHATSAPP_DEFAULT_LIMIT, quality: "unknown" };
  const config = setup();
  if (capturing() || !config) return fallback;
  try {
    const { status, body } = await graph(
      config,
      `${config.phoneNumberId}?fields=whatsapp_business_manager_messaging_limit,quality_rating`,
    );
    if (status !== 200 || !body) return fallback;
    return {
      limit: TIER_LIMITS[body.whatsapp_business_manager_messaging_limit ?? ""] ?? fallback.limit,
      quality: QUALITY[body.quality_rating as keyof typeof QUALITY] ?? "unknown",
    };
  } catch {
    return fallback;
  }
}

export const stillQueued = internalQuery({
  args: { sendId: v.id("sends") },
  returns: v.boolean(),
  handler: async (ctx, { sendId }) => (await ctx.db.get(sendId))?.status === "queued",
});

/** Claim after the card is ready, in the same transaction as the last check for Stop. */
export const claimAttempt = internalMutation({
  args: { sendId: v.id("sends") },
  returns: v.boolean(),
  handler: async (ctx, { sendId }) => {
    const send = await ctx.db.get(sendId);
    if (send?.status !== "queued" || send.whatsAppAttempt) return false;
    if (send.kind === "reminder" && !(await reminderStillNeeded(ctx, send))) return false;
    await ctx.db.patch(sendId, { whatsAppAttempt: "posting" });
    return true;
  },
});

export const releaseForRetry = internalMutation({
  args: { sendId: v.id("sends") },
  returns: v.boolean(),
  handler: async (ctx, { sendId }) => {
    const send = await ctx.db.get(sendId);
    if (send?.status !== "queued" || !send.whatsAppAttempt) return false;
    if (send.whatsAppAttempt === "stopping") {
      await ctx.db.patch(sendId, {
        whatsAppAttempt: undefined,
        status: "cancelled",
        cancelKind: "stopped",
        error: STOPPED,
      });
      return false;
    }
    await ctx.db.patch(sendId, { whatsAppAttempt: undefined });
    return true;
  },
});

export const capture = internalMutation({
  args: { to: v.string(), params },
  returns: v.null(),
  handler: async (ctx, row) => {
    await ctx.db.insert("capturedWhatsApp", row);
    return null;
  },
});

export const checkAdmin = internalQuery({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return null;
  },
});

async function partyFor(ctx: QueryCtx, partyId: Id<"parties">) {
  await requireAdmin(ctx);
  const party = await ctx.db.get(partyId);
  if (!party) throw new ConvexError("That party no longer exists");
  return { party, guests: await guestsOf(ctx, partyId) };
}

export const testParams = internalQuery({
  args: { partyId: v.id("parties"), kind: campaignKind },
  returns: params,
  handler: async (ctx, { partyId, kind }) => {
    const { party, guests } = await partyFor(ctx, partyId);
    return whatsAppInviteParams(kind, party, guests, { test: true });
  },
});

/** Leaves out the button's link, which holds the token. */
export const preview = query({
  args: { partyId: v.id("parties") },
  returns: v.object({
    displayName: v.string(),
    events: v.array(v.string()),
    replyBy: v.string(),
    imageUrl: v.union(v.string(), v.null()),
    standIn: v.boolean(),
  }),
  handler: async (ctx, { partyId }) => {
    const { party, guests } = await partyFor(ctx, partyId);
    const { displayName, replyBy } = whatsAppInviteParams("invite", party, guests);
    return {
      displayName,
      events: invitedEventLines(party, guests),
      replyBy,
      imageUrl: await cardUrl(ctx, party),
      standIn: STAND_IN,
    };
  },
});

/**
 * One message of a run, invitation or reminder, handed over by `campaigns.dispatch`. Looks at the row
 * once more first: Stop may have landed since. A rate limit is tried again as
 * a new job, so that look comes before every try; three tries in all. A card
 * still being drawn gets two waits of its own; after them, a card from older
 * art still goes.
 */
export const sendInvite = internalAction({
  args: {
    sendId: v.id("sends"),
    to: v.string(),
    params,
    kind: v.optional(campaignKind),
    tries: v.optional(v.number()),
    cardWaits: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { sendId, to, params: values, kind = "invite", tries = 1, cardWaits = 0 }): Promise<null> => {
    if (!(await ctx.runQuery(internal.whatsapp.send.stillQueued, { sendId }))) return null;

    if (capturing()) {
      if (!(await ctx.runMutation(internal.whatsapp.send.claimAttempt, { sendId }))) return null;
      await ctx.runMutation(internal.whatsapp.send.capture, { to, params: values });
      await ctx.runMutation(internal.sends.markSent, { sendId });
      return null;
    }

    const config = setup(kind);
    if (!config) {
      await ctx.runMutation(internal.sends.markFailed, { sendId, error: "WhatsApp is not set up" });
      return null;
    }
    const again = (delay: number, counts: { tries: number; cardWaits: number }) =>
      ctx.scheduler.runAfter(delay, internal.whatsapp.send.sendInvite, { sendId, to, params: values, kind, ...counts });

    let message: Parameters<typeof sendTemplate>[1];
    if (kind === "reminder") {
      message = { kind, to, params: values, callbackData: sendId };
    } else {
      const card = await ctx.runQuery(internal.cards.store.cardForSend, { sendId, name: values.displayName });
      if (card && !(card.url && card.current) && cardWaits < CARD_WAITS) {
        await again(CARD_WAIT_MS, { tries, cardWaits: cardWaits + 1 });
        return null;
      }
      if (!card?.url) {
        await ctx.runMutation(internal.sends.markFailed, { sendId, error: "Card not ready" });
        return null;
      }
      message = { kind, to, params: values, image: card.url, callbackData: sendId };
    }

    if (!(await ctx.runMutation(internal.whatsapp.send.claimAttempt, { sendId }))) return null;
    const outcome = await sendTemplate(config, message);
    if (outcome.kind === "failed" && outcome.limited && tries < TRIES) {
      if (await ctx.runMutation(internal.whatsapp.send.releaseForRetry, { sendId })) {
        await again(retryDelay(outcome.errorCode, tries), { tries: tries + 1, cardWaits });
      }
    } else if (outcome.kind === "sent") {
      await ctx.runMutation(internal.sends.markSent, { sendId, waMessageId: outcome.waMessageId });
    } else if (outcome.kind === "failed") {
      logger.warn("meta refused a template message", { kind, to: maskPhone(to), errorCode: outcome.errorCode });
      await ctx.runMutation(internal.sends.markFailed, { sendId, error: outcome.reason, errorCode: outcome.errorCode });
    } else {
      logger.warn("no answer from meta for a template message", { kind, to: maskPhone(to) });
      await ctx.runMutation(internal.sends.markSent, { sendId, uncertain: true });
    }
    return null;
  },
});

export const sendReply = internalAction({
  args: { messageId: v.id("whatsappMessages"), to: v.string(), text: v.string(), tries: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { messageId, to, text, tries = 1 }): Promise<null> => {
    const settle = (result: { waMessageId?: string; uncertain?: boolean; error?: string; errorCode?: number }) =>
      ctx.runMutation(internal.whatsapp.inbox.settleReply, { messageId, ...result });
    if (capturing()) return await settle({});
    const config = credentials();
    if (!config) return await settle({ error: "WhatsApp is not set up on this deployment." });

    const outcome = await sendMessage(config, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { body: text, preview_url: false },
      biz_opaque_callback_data: messageId,
    });
    if (outcome.kind === "sent") return await settle({ waMessageId: outcome.waMessageId });
    if (outcome.kind === "failed" && outcome.limited && tries < TRIES) {
      await ctx.scheduler.runAfter(retryDelay(outcome.errorCode, tries), internal.whatsapp.send.sendReply, {
        messageId,
        to,
        text,
        tries: tries + 1,
      });
      return null;
    }
    if (outcome.kind === "failed") {
      logger.warn("meta refused a reply", { to: maskPhone(to), errorCode: outcome.errorCode });
      return await settle({ error: outcome.reason, errorCode: outcome.errorCode });
    }
    logger.warn("no answer from meta for a reply", { to: maskPhone(to) });
    return await settle({ uncertain: true });
  },
});

/**
 * Copies a file a guest sent from Meta into storage. One try: a file that is not
 * saved says so in its bubble.
 */
export const fetchMedia = internalAction({
  args: { messageId: v.id("whatsappMessages"), mediaId: v.string() },
  returns: v.null(),
  handler: async (ctx, { messageId, mediaId }): Promise<null> => {
    const config = credentials();
    if (capturing() || !config) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const { body } = await graph(config, mediaId);
      if (!body?.url || (body.file_size ?? Infinity) > MAX_MEDIA_BYTES) throw new Error("no file to fetch");
      const file = await fetch(body.url, {
        headers: { Authorization: `Bearer ${config.token}` },
        signal: controller.signal,
      });
      if (!file.ok) throw new Error(`status ${file.status}`);
      const storageId = await ctx.storage.store(await file.blob());
      await ctx.runMutation(internal.whatsapp.inbox.attachMedia, { messageId, storageId });
    } catch {
      logger.warn("could not save a guest's file", { messageId });
    } finally {
      clearTimeout(timer);
    }
    return null;
  },
});

/**
 * One party's invitation or reminder to a number the admin types, with a `test=1`
 * link. No `sends` row. An invitation draws the party's card first if it has none,
 * so the test shows it.
 */
export const sendTestWhatsApp = action({
  args: { partyId: v.id("parties"), to: v.string(), kind: v.optional(campaignKind) },
  returns: v.union(v.object({ ok: v.literal(true) }), v.object({ ok: v.literal(false), reason: v.string() })),
  handler: async (ctx, { partyId, to, kind = "invite" }) => {
    const values = await ctx.runQuery(internal.whatsapp.send.testParams, { partyId, kind });
    const { numbers, unreadable } = parsePhones(to);
    if (numbers.length !== 1 || unreadable.length > 0) {
      return { ok: false as const, reason: "Type one phone number, starting with + and its country code." };
    }
    const number = numbers[0].e164;

    if (capturing()) {
      await ctx.runMutation(internal.whatsapp.send.capture, { to: number, params: values });
      return { ok: true as const };
    }
    const config = setup(kind);
    if (!config) {
      const reason =
        kind === "reminder"
          ? "Reminders on WhatsApp are not set up yet: Meta has to approve the reminder message first."
          : "WhatsApp is not set up on this deployment.";
      return { ok: false as const, reason };
    }

    let message: Parameters<typeof sendTemplate>[1];
    if (kind === "reminder") {
      message = { kind, to: number, params: values };
    } else {
      await ctx.runAction(internal.cards.render.renderCard, { partyId });
      const image = await ctx.runQuery(internal.cards.store.cardUrlFor, { partyId, name: values.displayName });
      if (!image) return { ok: false as const, reason: "Card not ready. Try again in a moment." };
      message = { kind, to: number, params: values, image };
    }
    let outcome = await sendTemplate(config, message);
    for (
      let attempt = 1;
      outcome.kind === "failed" && outcome.limited && outcome.errorCode !== PAIR_LIMIT && attempt < TRIES;
      attempt++
    ) {
      await wait(retryDelay(outcome.errorCode, attempt));
      outcome = await sendTemplate(config, message);
    }
    if (outcome.kind === "sent") return { ok: true as const };
    if (outcome.kind === "failed") return { ok: false as const, reason: outcome.reason };
    return {
      ok: false as const,
      reason: "Meta did not answer, so it may or may not have gone. Check the phone first.",
    };
  },
});

/** The number's daily limit and quality, read from Meta each time. */
export const whatsAppAccount = action({
  args: {},
  returns: account,
  handler: async (ctx): Promise<Account> => {
    await ctx.runQuery(internal.whatsapp.send.checkAdmin, {});
    return await readAccount();
  },
});

/**
 * Starts a WhatsApp invitation run. An action because the run's daily limit is
 * read from Meta first; the client never supplies it.
 */
export const startWhatsAppCampaign = action({
  args: startArgs,
  returns: startResult,
  handler: async (ctx, args): Promise<Infer<typeof startResult>> => {
    await ctx.runQuery(internal.whatsapp.send.checkAdmin, {});
    const { limit } = await readAccount();
    return await ctx.runMutation(internal.admin.startWhatsAppRun, { ...args, limit });
  },
});
