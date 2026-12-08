import { v } from "convex/values";

import { buildDashboard } from "../src/lib/dashboard";
import { createLogger } from "../src/lib/logger";
import { buildReplyMessage, progressOf, replyGuests } from "../src/lib/slack-reply";
import { internal } from "./_generated/api";
import { internalAction, internalQuery } from "./_generated/server";
import { loadAll } from "./admin";
import { siteUrl } from "./campaigns";

/**
 * Tells the couple's Slack channel when a party replies. Sent through an
 * incoming webhook, SLACK_RSVP_WEBHOOK_URL on the Convex deployment; unset, as
 * in dev and the browser tests, nothing is sent.
 */

const TIMEOUT_MS = 10_000;
const logger = createLogger("slack.notifyReply");

/** The finished message: the party's reply as it now stands, and every party's progress. */
export const replyMessage = internalQuery({
  args: { partyId: v.id("parties"), first: v.boolean() },
  returns: v.union(v.null(), v.object({ text: v.string(), blocks: v.array(v.any()) })),
  handler: async (ctx, { partyId, first }) => {
    const party = await ctx.db.get(partyId);
    if (!party) return null;

    const [{ parties, guestsByParty, sendsByParty, visitsByParty }, campaigns] = await Promise.all([
      loadAll(ctx),
      ctx.db.query("campaigns").collect(),
    ]);
    const entries = parties.map((each) => ({
      party: each,
      guests: guestsByParty.get(each._id) ?? [],
      sends: sendsByParty.get(each._id) ?? [],
      visits: visitsByParty.get(each._id) ?? [],
    }));
    const { seats } = buildDashboard(
      entries,
      campaigns.map((campaign) => ({ id: campaign._id, kind: campaign.kind, createdAt: campaign.createdAt })),
    );

    return buildReplyMessage(
      {
        displayName: party.displayName,
        first,
        declined: party.declined === true,
        guests: replyGuests(party, guestsByParty.get(partyId) ?? []),
        guestNote: party.guestNote,
        headCount: party.headCount,
        plusOneAllowed: party.plusOneAllowed,
        adminUrl: `${siteUrl()}/admin`,
      },
      progressOf(entries),
      seats,
    );
  },
});

/**
 * Scheduled by `rsvp.submit`, so a Slack outage never touches the reply itself.
 * Not retried: a late duplicate is worse than one missed ping, and /admin has it all.
 */
export const notifyReply = internalAction({
  args: { partyId: v.id("parties"), first: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const url = process.env.SLACK_RSVP_WEBHOOK_URL;
    if (!url) return null;

    const message = await ctx.runQuery(internal.slack.replyMessage, args);
    if (!message) return null;

    try {
      const response = await post(url, message);
      if (!response.ok) {
        logger.error("slack refused the message", { status: response.status, body: await response.text() });
        // One block Slack will not take loses the whole message; the headline alone still pings.
        if (response.status === 400) await post(url, { text: message.text });
      }
    } catch (error) {
      logger.error("slack post failed", { error });
    }
    return null;
  },
});

const post = (url: string, body: unknown) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
