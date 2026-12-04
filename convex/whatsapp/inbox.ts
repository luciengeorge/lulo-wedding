import { v } from "convex/values";

import { createLogger } from "../../src/lib/logger";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { brakeWhatsApp, checkSpamBrake } from "../campaigns";
import { applyWhatsAppStatus, type WhatsAppStatus } from "../sends";

const logger = createLogger("whatsapp.inbox");

type Status = WhatsAppStatus & { biz_opaque_callback_data?: string };

type Change = {
  field?: string;
  value?: { statuses?: Status[]; event?: string };
};

async function receiveStatus(ctx: MutationCtx, status: Status): Promise<void> {
  const sendId = status.biz_opaque_callback_data && ctx.db.normalizeId("sends", status.biz_opaque_callback_data);
  const send = sendId
    ? await ctx.db.get(sendId)
    : await ctx.db
        .query("sends")
        .withIndex("by_wa_message_id", (q) => q.eq("waMessageId", status.id))
        .first();
  if (!send || send.channel !== "whatsapp") return;

  const patch = applyWhatsAppStatus(send, status);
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
          // Guests' own messages (`value.messages`) are not read yet.
          for (const status of value.statuses ?? []) await receiveStatus(ctx, status);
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
