import { v } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";

import { internal } from "../_generated/api";
import { internalMutation, internalQuery, mutation, type MutationCtx, type QueryCtx } from "../_generated/server";
import { inviteName } from "../campaigns";
import { requireAdmin } from "../lib/adminAuth";

/** Bump when the art changes; the sweep redraws every card within 30 minutes. A "placeholder" version marks the stand-in card. */
export const ART_VERSION = "placeholder-1";
export const STAND_IN = ART_VERSION.startsWith("placeholder");

export const isCardCurrent = (party: Doc<"parties">) =>
  party.card?.name === inviteName(party.displayName) && party.card.art === ART_VERSION;

export async function scheduleCard(ctx: MutationCtx, partyId: Id<"parties">) {
  await ctx.scheduler.runAfter(0, internal.cards.render.renderCard, { partyId });
}

export async function deleteCardFile(ctx: MutationCtx, party: Doc<"parties">) {
  if (party.card) await ctx.storage.delete(party.card.storageId);
}

export async function cardUrl(ctx: QueryCtx, party: Doc<"parties">) {
  return party.card && isCardCurrent(party) ? await ctx.storage.getUrl(party.card.storageId) : null;
}

/** The name to draw, or null when the party is gone or its card is already current. */
export const cardTarget = internalQuery({
  args: { partyId: v.id("parties") },
  returns: v.union(v.object({ name: v.string() }), v.null()),
  handler: async (ctx, { partyId }) => {
    const party = await ctx.db.get(partyId);
    return party && !isCardCurrent(party) ? { name: inviteName(party.displayName) } : null;
  },
});

/** Keeps a drawn card only if it still matches the party; otherwise drops the file. */
export const saveCard = internalMutation({
  args: { partyId: v.id("parties"), storageId: v.id("_storage"), name: v.string() },
  returns: v.null(),
  handler: async (ctx, { partyId, storageId, name }) => {
    const party = await ctx.db.get(partyId);
    if (!party || name !== inviteName(party.displayName) || isCardCurrent(party)) {
      await ctx.storage.delete(storageId);
      return null;
    }
    await deleteCardFile(ctx, party);
    await ctx.db.patch(partyId, { card: { storageId, name, art: ART_VERSION } });
    return null;
  },
});

async function urlIfDrawnFor(ctx: QueryCtx, party: Doc<"parties"> | null, name: string) {
  return party?.card?.name === name ? await cardUrl(ctx, party) : null;
}

/**
 * The card for a queued send. `url` is null while the party still has the queued name but no card for it
 * yet, and `current` is false for a card drawn from older art. Null when the party is gone or was renamed
 * after the send was queued.
 */
export const cardForSend = internalQuery({
  args: { sendId: v.id("sends"), name: v.string() },
  returns: v.union(v.null(), v.object({ url: v.union(v.string(), v.null()), current: v.boolean() })),
  handler: async (ctx, { sendId, name }) => {
    const send = await ctx.db.get(sendId);
    const party = send && (await ctx.db.get(send.partyId));
    if (!party || inviteName(party.displayName) !== name) return null;
    if (party.card?.name !== name) return { url: null, current: false };
    return { url: await ctx.storage.getUrl(party.card.storageId), current: party.card.art === ART_VERSION };
  },
});

export const cardUrlFor = internalQuery({
  args: { partyId: v.id("parties"), name: v.string() },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { partyId, name }) => urlIfDrawnFor(ctx, await ctx.db.get(partyId), name),
});

/** Draws every missing or stale card, a few a second. */
async function drawStale(ctx: MutationCtx) {
  const stale = (await ctx.db.query("parties").collect()).filter((p) => !isCardCurrent(p));
  for (const [i, party] of stale.entries()) {
    await ctx.scheduler.runAfter(i * 250, internal.cards.render.renderCard, { partyId: party._id });
  }
  return stale.length;
}

/** The composer's "Draw cards", for when the sweep below has not come round yet. */
export const redrawCards = mutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return await drawStale(ctx);
  },
});

/**
 * The sweep the crons run, so nobody has to press anything: the first rollout,
 * a new `ART_VERSION` after a deploy and a draw that failed all catch up on
 * their own. Skipped on test deployments, where a burst of draws mid-run slows
 * the specs that don't need cards.
 */
export const drawStaleCards = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => (process.env.E2E_CAPTURE_EMAILS === "1" ? 0 : await drawStale(ctx)),
});
