import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";

import { createLogger } from "../../src/lib/logger";
import { WHATSAPP_MAX_REPLY, WHATSAPP_REPLY_WINDOW_MS } from "../../src/lib/phones";
import { internal } from "../_generated/api";
import { internalMutation, mutation, type MutationCtx, query, type QueryCtx } from "../_generated/server";
import { reachedParty } from "../admin";
import { brakeWhatsApp, checkSpamBrake, sendsOf, siteUrl, whatsAppSendsTo } from "../campaigns";
import { requireAdmin } from "../lib/adminAuth";
import schema from "../schema";
import { applyWhatsAppStatus, type WhatsAppStatus } from "../sends";

const logger = createLogger("whatsapp.inbox");

type Status = WhatsAppStatus & { biz_opaque_callback_data?: string };

const MEDIA = ["image", "audio", "video", "document", "sticker"] as const;
type Media = { id?: string; caption?: string; filename?: string };
type Message = { id?: string; from?: string; timestamp?: string; type?: string } & {
  [kind in (typeof MEDIA)[number]]?: Media;
} & {
  text?: { body?: string };
  reaction?: { emoji?: string };
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  location?: { latitude?: number | string; longitude?: number | string; name?: string; address?: string };
  contacts?: { name?: { formatted_name?: string } }[];
  errors?: { code?: number }[];
};

type Change = {
  field?: string;
  value?: { statuses?: Status[]; messages?: Message[]; event?: string };
};

const ALERT_EVERY_MS = 60 * 60 * 1000;

const phoneRows = (ctx: QueryCtx, phone: string) =>
  ctx.db.query("whatsappMessages").withIndex("by_phone", (q) => q.eq("phone", phone));
const byWaMessageId = (ctx: QueryCtx, id: string) =>
  ctx.db.query("whatsappMessages").withIndex("by_wa_message_id", (q) => q.eq("waMessageId", id));

/** The parties we reached at a number. None means nobody we know: no message of ours got there. */
async function partiesAt(ctx: QueryCtx, phone: string) {
  const sends = (await whatsAppSendsTo(ctx, phone)).filter(reachedParty);
  const parties = await Promise.all([...new Set(sends.map((send) => send.partyId))].map((id) => ctx.db.get(id)));
  return parties.flatMap((party) => (party ? [{ _id: party._id, displayName: party.displayName }] : []));
}

/** At most one email an hour per number, counted from the last one sent. Carries no message text and no number. */
async function alert(ctx: MutationCtx, phone: string, messageId: Id<"whatsappMessages">) {
  const now = Date.now();
  const to = process.env.SUPPORT_EMAIL;
  if (!to) return;
  const recent = await ctx.db
    .query("whatsappMessages")
    .withIndex("by_phone_alerted", (q) => q.eq("phone", phone).gt("alertedAt", now - ALERT_EVERY_MS))
    .first();
  if (recent) return;
  await ctx.db.patch(messageId, { alertedAt: now });

  const names = (await partiesAt(ctx, phone)).map((party) => party.displayName).join(" and ");
  const title = `New WhatsApp message from ${names || "an unknown number"}`;
  const key = (await phoneRows(ctx, phone).first())?._id ?? messageId;
  await ctx.scheduler.runAfter(0, internal.email.send.sendEmail, {
    to,
    subject: title,
    template: "whatsappAlert",
    props: {
      title,
      body: "Open the conversation in /admin to read it and reply. You can reply for 24 hours after their last message.",
      actionLabel: "Open the conversation",
      actionUrl: `${siteUrl()}/admin/messages?c=${key}`,
    },
  });
}

function contentOf(
  message: Message,
): Pick<Doc<"whatsappMessages">, "kind" | "body" | "latitude" | "longitude"> & { mediaId?: string } {
  const media = MEDIA.find((kind) => kind === message.type);
  if (media) {
    const file = message[media];
    return { kind: media, body: file?.caption ?? file?.filename, mediaId: file?.id };
  }
  if (message.type === "text") return { kind: "text", body: message.text?.body };
  if (message.type === "reaction") return { kind: "reaction", body: message.reaction?.emoji };
  if (message.type === "button") return { kind: "button", body: message.button?.text };
  if (message.type === "interactive") {
    const reply = message.interactive?.button_reply ?? message.interactive?.list_reply;
    return { kind: "button", body: reply?.title };
  }
  if (message.type === "location") {
    const { name, address } = message.location ?? {};
    // Meta's numbers can come as strings.
    const latitude = Number(message.location?.latitude);
    const longitude = Number(message.location?.longitude);
    const at = Number.isFinite(latitude) && Number.isFinite(longitude) ? { latitude, longitude } : {};
    const place = [name, address].filter(Boolean).join(", ");
    return { kind: "location", body: place || ("latitude" in at ? `${latitude}, ${longitude}` : undefined), ...at };
  }
  if (message.type === "contacts") {
    const names = (message.contacts ?? []).flatMap((contact) => contact.name?.formatted_name ?? []);
    return { kind: "contact", body: names.join(", ") || undefined };
  }
  // The type and Meta's code are not guest content, and say what to handle next.
  logger.info("message type not shown", { type: message.type, code: message.errors?.[0]?.code });
  // Meta's word for what it does not pass on to a business: polls, view-once media and the like.
  return { kind: message.type === "unsupported" ? "unsupported" : "other" };
}

/** A guest's message. Meta repeats webhooks, so its message id is the guard against a second row. */
async function receiveMessage(ctx: MutationCtx, message: Message): Promise<void> {
  const { id, from } = message;
  if (!id || !from || (await byWaMessageId(ctx, id).first())) return;

  const now = Date.now();
  const seconds = Number(message.timestamp);
  const phone = `+${from}`;
  const { mediaId, ...content } = contentOf(message);
  const messageId = await ctx.db.insert("whatsappMessages", {
    phone,
    direction: "in",
    waMessageId: id,
    at: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : now,
    ...content,
  });
  if (mediaId) await ctx.scheduler.runAfter(0, internal.whatsapp.send.fetchMedia, { messageId, mediaId });
  await alert(ctx, phone, messageId);
}

async function applyToReply(ctx: MutationCtx, row: Doc<"whatsappMessages"> | null, status: Status): Promise<void> {
  if (row?.direction !== "out" || !row.status) return;
  const patch = applyWhatsAppStatus({ ...row, status: row.status }, status, Date.now());
  if (Object.keys(patch).length > 0) await ctx.db.patch(row._id, patch);
}

async function receiveStatus(ctx: MutationCtx, status: Status): Promise<void> {
  const data = status.biz_opaque_callback_data;
  const replyId = data && ctx.db.normalizeId("whatsappMessages", data);
  if (replyId) return await applyToReply(ctx, await ctx.db.get(replyId), status);

  const sendId = data && ctx.db.normalizeId("sends", data);
  const send = sendId
    ? await ctx.db.get(sendId)
    : await ctx.db
        .query("sends")
        .withIndex("by_wa_message_id", (q) => q.eq("waMessageId", status.id))
        .first();
  if (!send) return await applyToReply(ctx, await byWaMessageId(ctx, status.id).first(), status);
  if (send.channel !== "whatsapp") return;

  const patch = applyWhatsAppStatus(send, status, Date.now());
  if (Object.keys(patch).length === 0) return;
  await ctx.db.patch(send._id, patch);
  if (patch.status === "failed" && send.campaignId) await checkSpamBrake(ctx, send.campaignId);
}

/**
 * Everything Meta posts to the webhook, already signature-checked. Anything the
 * app does not read is ignored, so a new Meta field never fails a delivery.
 */
export async function receiveWebhook(ctx: MutationCtx, body: string): Promise<void> {
  let payload: { object?: string; entry?: { changes?: Change[] }[] };
  try {
    payload = JSON.parse(body);
  } catch {
    logger.warn("unreadable webhook body");
    return;
  }
  if (payload?.object !== "whatsapp_business_account") return;

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      switch (change.field) {
        case "messages":
          for (const status of value.statuses ?? []) await receiveStatus(ctx, status);
          for (const message of value.messages ?? []) await receiveMessage(ctx, message);
          break;
        case "phone_number_quality_update":
          logger.info("quality update", { event: value.event });
          if (value.event === "FLAGGED") await brakeWhatsApp(ctx, "quality");
          break;
        case "account_update":
          logger.info("account update", { event: value.event });
          break;
      }
    }
  }
}

export const receive = internalMutation({
  args: { body: v.string() },
  returns: v.null(),
  handler: async (ctx, { body }) => {
    await receiveWebhook(ctx, body);
    return null;
  },
});

export const attachMedia = internalMutation({
  args: { messageId: v.id("whatsappMessages"), storageId: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, { messageId, storageId }) => {
    if (await ctx.db.get(messageId)) await ctx.db.patch(messageId, { mediaStorageId: storageId });
    else await ctx.storage.delete(storageId);
    return null;
  },
});

/** What became of a reply's send. A status from Meta may have got there first, and then it stands. */
export const settleReply = internalMutation({
  args: {
    messageId: v.id("whatsappMessages"),
    waMessageId: v.optional(v.string()),
    uncertain: v.optional(v.boolean()),
    error: v.optional(v.string()),
    errorCode: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { messageId, ...result }) => {
    if ((await ctx.db.get(messageId))?.status !== "queued") return null;
    await ctx.db.patch(
      messageId,
      result.error === undefined
        ? { status: "sent", ...result }
        : { status: "failed", failedAt: Date.now(), ...result },
    );
    return null;
  },
});

async function requireReplyWindow(ctx: MutationCtx, phone: string, now: number): Promise<void> {
  const messages = await phoneRows(ctx, phone).collect();
  if (!messages.some((message) => message.direction === "in" && now - message.at < WHATSAPP_REPLY_WINDOW_MS)) {
    throw new ConvexError("WhatsApp only lets us reply within 24 hours of their last message.");
  }
}

/**
 * A reply to a guest, typed in /admin. WhatsApp takes free text only within 24
 * hours of the guest's last message, so a later one is refused here first.
 */
export const replyWhatsApp = mutation({
  args: { phone: v.string(), text: v.string() },
  returns: v.id("whatsappMessages"),
  handler: async (ctx, { phone, text }) => {
    const admin = await requireAdmin(ctx);
    const body = text.trim();
    if (!body) throw new ConvexError("Write a message first.");
    if (body.length > WHATSAPP_MAX_REPLY) {
      throw new ConvexError("That is too long for WhatsApp. Keep it under 4,096 characters.");
    }

    const now = Date.now();
    await requireReplyWindow(ctx, phone, now);

    const messageId = await ctx.db.insert("whatsappMessages", {
      phone,
      direction: "out",
      kind: "text",
      body,
      at: now,
      status: "queued",
      sentBy: admin.email,
    });
    await ctx.scheduler.runAfter(0, internal.whatsapp.send.sendReply, { messageId, to: phone, text: body });
    return messageId;
  },
});

/** Sends a failed reply again. An uncertain one may have reached them, so it is never resent. */
export const retryReply = mutation({
  args: { messageId: v.id("whatsappMessages") },
  returns: v.null(),
  handler: async (ctx, { messageId }) => {
    await requireAdmin(ctx);
    const row = await ctx.db.get(messageId);
    if (row?.direction !== "out" || row.status !== "failed" || row.uncertain || !row.body) {
      throw new ConvexError("That reply cannot be sent again.");
    }
    const now = Date.now();
    await requireReplyWindow(ctx, row.phone, now);
    await ctx.db.patch(messageId, {
      status: "queued",
      at: now,
      failedAt: undefined,
      error: undefined,
      errorCode: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.whatsapp.send.sendReply, { messageId, to: row.phone, text: row.body });
    return null;
  },
});

export const markConversationSeen = mutation({
  args: { phone: v.string() },
  returns: v.null(),
  handler: async (ctx, { phone }) => {
    await requireAdmin(ctx);
    const now = Date.now();
    const messages = await phoneRows(ctx, phone).collect();
    for (const message of messages) {
      if (message.direction === "in" && message.seenAt === undefined) await ctx.db.patch(message._id, { seenAt: now });
    }
    return null;
  },
});

const message = v.object({
  ...schema.tables.whatsappMessages.validator.fields,
  _id: v.id("whatsappMessages"),
  _creationTime: v.number(),
});
const partyAt = v.object({ _id: v.id("parties"), displayName: v.string() });

export const conversations = query({
  args: {},
  returns: v.array(
    v.object({
      key: v.id("whatsappMessages"),
      phone: v.string(),
      parties: v.array(partyAt),
      last: message,
      unseen: v.number(),
    }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const byPhone = new Map<string, Doc<"whatsappMessages">[]>();
    for (const row of await ctx.db.query("whatsappMessages").collect()) {
      const rows = byPhone.get(row.phone);
      if (rows) rows.push(row);
      else byPhone.set(row.phone, [row]);
    }
    const list = await Promise.all(
      [...byPhone].map(async ([phone, messages]) => {
        return {
          key: messages[0]._id,
          phone,
          parties: await partiesAt(ctx, phone),
          last: messages.reduce((last, next) => (next.at >= last.at ? next : last)),
          unseen: messages.filter((row) => row.direction === "in" && row.seenAt === undefined).length,
        };
      }),
    );
    return list.sort((a, b) => Number(b.unseen > 0) - Number(a.unseen > 0) || b.last.at - a.last.at);
  },
});

export const conversation = query({
  args: { phone: v.string() },
  returns: v.array(v.object({ ...message.fields, mediaUrl: v.union(v.string(), v.null()) })),
  handler: async (ctx, { phone }) => {
    await requireAdmin(ctx);
    const messages = (await phoneRows(ctx, phone).collect()).sort((a, b) => a.at - b.at);
    return await Promise.all(
      messages.map(async (row) => ({
        ...row,
        mediaUrl: row.mediaStorageId ? await ctx.storage.getUrl(row.mediaStorageId) : null,
      })),
    );
  },
});

export const unseenCount = query({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const unseen = await ctx.db
      .query("whatsappMessages")
      .withIndex("by_unseen", (q) => q.eq("direction", "in").eq("seenAt", undefined))
      .collect();
    return new Set(unseen.map((message) => message.phone)).size;
  },
});

/** The numbers we reached a party at on WhatsApp, each its own conversation, written from or not. */
export const partyWhatsAppNumbers = query({
  args: { partyId: v.id("parties") },
  returns: v.array(v.string()),
  handler: async (ctx, { partyId }) => {
    await requireAdmin(ctx);
    const reached = (await sendsOf(ctx, partyId)).filter((send) => send.channel === "whatsapp" && reachedParty(send));
    return [...new Set(reached.flatMap((send) => send.to ?? []))];
  },
});
