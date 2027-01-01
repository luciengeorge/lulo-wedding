import { v } from "convex/values";

import type { EventFlags, RsvpEventKey } from "../src/lib/rsvp-rules";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

import { SKIP_REASONS, type SkipReason } from "../src/lib/email-campaign";
import { type ParsedPhone, partyPhones } from "../src/lib/phones";
import { partyInvitedTo, RSVP_EVENTS } from "../src/lib/rsvp-rules";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery } from "./_generated/server";
import { requireAdmin } from "./lib/adminAuth";
import { EVENT_DATES } from "./rsvp";

/**
 * Invitations and reminders sent from the /admin composer, by email or WhatsApp.
 *
 * The admin-facing functions live in convex/admin.ts with the rest of /admin.
 * This is what they share: who a run may go to, what each message says, the
 * WhatsApp daily cap, and the job that hands one message to Resend or Meta.
 */

export const campaignKind = v.union(v.literal("invite"), v.literal("reminder"));
export type CampaignKind = "invite" | "reminder";

export type { SkipReason };
export const skipReason = v.union(...SKIP_REASONS.map((reason) => v.literal(reason)));

/** Why a queued message was not sent after all, written on its row. */
const SKIPPED_AT_SEND: Record<SkipReason, string> = {
  replied: "they replied",
  declinedEarly: "they declined on the sheet",
  noEvents: "they are invited to no events",
  noEmail: "they have no email address",
  complained: "they marked our email as spam",
  bounced: "their address bounced before",
  alreadySent: "this invitation was already queued or sent",
  notInvited: "their invitation never reached them",
  noPhone: "this number is no longer on their record",
  usNumber: "it is a US number",
  unreadablePhone: "the number cannot be read",
  notOnWhatsApp: "the number is not on WhatsApp",
  remindedRecently: "they were reminded in the last 7 days",
};

export function normaliseEmail(address: string): string {
  return address.trim().toLowerCase();
}

/**
 * Addresses never to email again, from every party's sends. A bounce means the
 * address does not work; a complaint means its owner asked us to stop. Both are
 * by address, so a second party sharing a dead address is spared too.
 */
export type Suppression = { bounced: ReadonlySet<string>; complained: ReadonlySet<string> };

export async function loadSuppression(ctx: QueryCtx): Promise<Suppression> {
  const addresses = async (status: "bounced" | "complained") => {
    const rows = await ctx.db
      .query("sends")
      .withIndex("by_status", (q) => q.eq("status", status))
      .collect();
    return new Set(rows.flatMap((row) => (row.to ? [normaliseEmail(row.to)] : [])));
  };
  return { bounced: await addresses("bounced"), complained: await addresses("complained") };
}

/** Includes queued sends so another run cannot reserve the same invitation or reminder. */
export const reachedThem = (send: Doc<"sends">) =>
  send.status !== "failed" && send.status !== "cancelled" && send.status !== "bounced" && send.status !== "complained";

/** A party is reminded at most once a week, on either channel. */
const REMIND_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

/** The couple stamping an invite they sent on WhatsApp themselves: no number, no run. */
export const isHandMarked = (send: Doc<"sends">) =>
  send.channel === "whatsapp" && send.kind === "invite" && send.to === undefined && send.campaignId === undefined;

function replySkipReason(party: Doc<"parties">) {
  if (party.respondedAt !== undefined) return "replied";
  if (party.earlyDecline) return "declinedEarly";
  return null;
}

/**
 * Why a party is left out of a run, or null when it should get the message. The
 * one rule set for the composer's breakdown, the start of a run and the moment
 * each message goes, so the three cannot disagree.
 *
 * A reply of any kind ends both emails: the sheet's early "No" as much as one
 * given on the form. An address that bounced or reported us as spam is never
 * mailed again, and a party that reported us is not mailed at any address. A
 * reminder only follows an invitation that reached them, on either channel (one
 * marked by hand counts), and not within 7 days of another reminder on either
 * channel. Invitations do not switch channels once queued. The couple can lift
 * the last two with `includeAlreadySent`.
 *
 * On WhatsApp, check prior WhatsApp runs per number in `numberSkipReason`
 * so a party with two numbers can still retry the one that failed.
 */
export function skipReasonFor(
  kind: CampaignKind,
  party: Doc<"parties">,
  guests: readonly { invitedTo?: EventFlags }[],
  sends: readonly Doc<"sends">[],
  options: {
    channel?: Doc<"sends">["channel"];
    includeAlreadySent?: boolean;
    suppression?: Suppression;
    now?: number;
  } = {},
): SkipReason | null {
  const reply = replySkipReason(party);
  if (reply) return reply;

  const invited = partyInvitedTo(party, guests);
  if (!RSVP_EVENTS.some((event) => invited[event.key])) return "noEvents";
  if (kind === "invite" && !options.includeAlreadySent) {
    const duplicate = sends.some(
      (send) =>
        send.kind === "invite" &&
        reachedThem(send) &&
        (options.channel !== "whatsapp" || send.channel === "email" || isHandMarked(send)),
    );
    if (duplicate) return "alreadySent";
  }
  if (options.channel === "whatsapp") {
    if (kind === "reminder") return reminderSkipReason(sends, options);
    return null;
  }
  const address = party.contactEmail ? normaliseEmail(party.contactEmail) : "";
  if (!address) return "noEmail";

  const suppression = options.suppression;
  if (sends.some((send) => send.status === "complained") || suppression?.complained.has(address)) {
    return "complained";
  }
  const bouncedHere = sends.some((send) => send.status === "bounced" && send.to && normaliseEmail(send.to) === address);
  if (bouncedHere || suppression?.bounced.has(address)) return "bounced";

  if (kind === "reminder") return reminderSkipReason(sends, options);
  return null;
}

function reminderSkipReason(
  sends: readonly Doc<"sends">[],
  { includeAlreadySent, now = Date.now() }: { includeAlreadySent?: boolean; now?: number },
): SkipReason | null {
  if (!sends.some((send) => send.kind === "invite" && send.status !== "queued" && reachedThem(send)))
    return "notInvited";
  const since = now - REMIND_EVERY_MS;
  const reminded = sends.some(
    (send) => send.kind === "reminder" && reachedThem(send) && (send.sentAt ?? send._creationTime) > since,
  );
  return reminded && !includeAlreadySent ? "remindedRecently" : null;
}

/** Meta's error for a number that has no WhatsApp account. */
export const NOT_ON_WHATSAPP = 131026;

/**
 * Why one of a party's numbers is left out of a WhatsApp run, or null when it
 * should get the message. `sendsToNumber` is every WhatsApp row to that number,
 * from any party, without the row being decided.
 *
 * A number that failed for another reason is tried again; one a run already
 * reached with the invitation (or may have: uncertain rows are "sent") is not,
 * unless the couple say so. Reminders are spaced by `skipReasonFor` instead.
 */
export function numberSkipReason(
  kind: CampaignKind,
  number: ParsedPhone,
  partyId: Id<"parties">,
  sendsToNumber: readonly Doc<"sends">[],
  options: { includeAlreadySent?: boolean } = {},
): SkipReason | null {
  if (number.country === "US") return "usNumber";
  if (sendsToNumber.some((send) => send.errorCode === NOT_ON_WHATSAPP)) return "notOnWhatsApp";
  if (kind === "reminder") return null;
  const sentHere = sendsToNumber.some(
    (send) =>
      send.partyId === partyId && send.kind === "invite" && send.status !== "failed" && send.status !== "cancelled",
  );
  return sentHere && !options.includeAlreadySent ? "alreadySent" : null;
}

export async function whatsAppSendsTo(ctx: QueryCtx, to: string) {
  return await ctx.db
    .query("sends")
    .withIndex("by_channel_to", (q) => q.eq("channel", "whatsapp").eq("to", to))
    .collect();
}

export type InvitationProps = {
  displayName: string;
  events: { label: string; date: string }[];
  rsvpUrl: string;
  /** "Tuesday 1 June 2027". Absent while the couple have not set a deadline. */
  replyBy?: string;
};

export type InvitationMessage = { subject: string; template: CampaignKind; props: InvitationProps };

export const SUBJECTS: Record<CampaignKind, string> = {
  invite: "You are invited: Laura & Lucien",
  reminder: "A gentle reminder from Laura & Lucien",
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * RSVP_DEADLINE as a guest reads a date, in UTC so an ISO date stays that date.
 * A value that is not a date leaves the line out: rsvp.ts already refuses
 * replies over it, and an email is no place to argue about it.
 */
export function replyByDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const at = new Date(Date.parse(raw));
  if (Number.isNaN(at.getTime())) return undefined;
  return `${DAYS[at.getUTCDay()]} ${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}`;
}

export function siteUrl(): string {
  return (process.env.SITE_URL ?? "https://www.lauralucien.com").replace(/\/+$/, "");
}

type InvitedParty = Pick<
  Doc<"parties">,
  "displayName" | "token" | "invitedToPreWedding" | "invitedToWedding" | "invitedToBrunch"
>;
type InvitationLink = { sendId?: Id<"sends">; test?: boolean };

// Both channels use the approved WhatsApp path. Only invitations start at the film.
function linkQuery(kind: CampaignKind, link: InvitationLink) {
  const query = link.sendId ? `?s=${link.sendId}` : link.test ? "?test=1" : "";
  if (kind === "reminder") return query;
  return query ? `${query}&home=1` : "?home=1";
}

/**
 * What one party's email says. Built from fields listed one by one, like the
 * guest-facing projection in rsvp.ts: who, wave, notes and the rest are the
 * couple's private notes, and nothing here may carry them into an inbox.
 *
 * `link.sendId` joins the visit the link produces back to this email. A test
 * copy carries `test=1` instead, so the couple opening it on a phone where they
 * are not signed in does not count as the party having seen it.
 */
export function invitationMessage(
  kind: CampaignKind,
  party: InvitedParty,
  guests: readonly { invitedTo?: EventFlags }[],
  link: InvitationLink = {},
  options: { siteUrl?: string; deadline?: string } = {},
): InvitationMessage {
  const invited = partyInvitedTo(party, guests);
  const query = linkQuery(kind, link);
  const replyBy = replyByDate(options.deadline ?? process.env.RSVP_DEADLINE);

  return {
    subject: kind === "invite" && invited.wedding ? `${SUBJECTS.invite}, 17 July 2027` : SUBJECTS[kind],
    template: kind,
    props: {
      displayName: party.displayName,
      events: RSVP_EVENTS.filter((event) => invited[event.key]).map((event) => ({
        label: event.label,
        date: EVENT_DATES[event.key],
      })),
      rsvpUrl: `${options.siteUrl ?? siteUrl()}/rsvp/${party.token}${query}`,
      ...(replyBy ? { replyBy } : {}),
    },
  };
}

export type WhatsAppInviteParams = { displayName: string; eventsKey: string; replyBy: string; button: string };

const EVENT_LETTERS: Record<RsvpEventKey, string> = { preWedding: "p", wedding: "w", brunch: "b" };

function partyEvents(party: InvitedParty, guests: readonly { invitedTo?: EventFlags }[]) {
  const invited = partyInvitedTo(party, guests);
  return RSVP_EVENTS.filter((event) => invited[event.key]);
}

/** The bullet lines the party's WhatsApp template holds, for the admin preview. */
export function invitedEventLines(party: InvitedParty, guests: readonly { invitedTo?: EventFlags }[]): string[] {
  return partyEvents(party, guests).map((event) => `the ${event.label} on ${EVENT_DATES[event.key]}`);
}

/** The display name as the WhatsApp invite and its card show it: one line, single spaces. */
export const inviteName = (displayName: string) => displayName.replace(/\s+/g, " ").trim();

/**
 * The named parameters of the WhatsApp invite template, from the same picked
 * fields as the email. Meta refuses new lines in parameters, so the events
 * live in the template text: one template per mix of events, and `eventsKey`
 * picks it ("w", "pwb"). The name is flattened and a missing deadline still
 * gets a sentence. `button` completes the template's `/rsvp/{{1}}` link.
 */
export function whatsAppInviteParams(
  kind: CampaignKind,
  party: InvitedParty,
  guests: readonly { invitedTo?: EventFlags }[],
  link: InvitationLink = {},
  options: { deadline?: string } = {},
): WhatsAppInviteParams {
  const replyBy = replyByDate(options.deadline ?? process.env.RSVP_DEADLINE);
  return {
    displayName: inviteName(party.displayName),
    eventsKey: partyEvents(party, guests)
      .map((event) => EVENT_LETTERS[event.key])
      .join(""),
    replyBy: replyBy ? `Please reply by ${replyBy}.` : "Please reply when you can.",
    button: `${party.token}${linkQuery(kind, link)}`,
  };
}

export const WHATSAPP_SPACING_MS = 2000;
/** Room kept under Meta's limit for test sends and anything sent by hand. */
const WHATSAPP_SPARE = 10;
/** Meta's limit for a new number, used when the real one cannot be read. */
export const WHATSAPP_DEFAULT_LIMIT = 250;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A number leaves Meta's rolling 24-hour count a day after it was messaged; five minutes covers clock drift. */
const DAY_AND_MARGIN_MS = DAY_MS + 5 * 60 * 1000;

/** Never 0, so a full window always has a message whose day runs out. */
export const whatsAppCap = (limit = WHATSAPP_DEFAULT_LIMIT) => Math.max(1, limit - WHATSAPP_SPARE);

/**
 * When each of `count` messages may go, given Meta's `limit` on unique numbers
 * a day and `recent`, the last send time of each number reached in the past 24
 * hours. Messages go 2 s apart while there is room; each one past the cap waits
 * until the slot it takes frees, 24 h 5 min after that slot was used.
 */
export function planSlots({
  now,
  limit,
  recent,
  count,
}: {
  now: number;
  limit?: number;
  recent: readonly number[];
  count: number;
}): number[] {
  const cap = whatsAppCap(limit);
  const occupants = [...recent].sort((a, b) => a - b);
  const slots: number[] = [];
  for (let i = 0; i < count; i++) {
    const next = i === 0 ? now : slots[i - 1] + WHATSAPP_SPACING_MS;
    const at = occupants.length < cap ? next : Math.max(next, occupants[occupants.length - cap] + DAY_AND_MARGIN_MS);
    slots.push(at);
    occupants.push(at);
  }
  return slots;
}

/**
 * The numbers Meta counts against today's limit, each with when it was last
 * messaged. Rows still waiting for their slot are not counted; rows handed to
 * the send action are, since Meta has them within seconds.
 */
export async function whatsAppReached(
  ctx: QueryCtx,
  now: number,
  excludeId?: Id<"sends">,
): Promise<Map<string, number>> {
  const rows = await ctx.db
    .query("sends")
    .withIndex("by_channel", (q) =>
      q
        .eq("channel", "whatsapp")
        .gt("sentAt", now - DAY_MS)
        .lte("sentAt", now),
    )
    .collect();
  const reached = new Map<string, number>();
  for (const row of rows) {
    if (!row.to || row._id === excludeId || row.scheduledId !== undefined) continue;
    if (row.status === "failed" || row.status === "cancelled") continue;
    reached.set(row.to, Math.max(reached.get(row.to) ?? 0, row.sentAt));
  }
  return reached;
}

export async function guestsOf(ctx: QueryCtx, partyId: Id<"parties">) {
  return await ctx.db
    .query("guests")
    .withIndex("by_party", (q) => q.eq("partyId", partyId))
    .collect();
}

export async function sendsOf(ctx: QueryCtx, partyId: Id<"parties">) {
  return await ctx.db
    .query("sends")
    .withIndex("by_party", (q) => q.eq("partyId", partyId))
    .collect();
}

/** One party's email for the composer's preview, with the plain link a test copy has. */
export const composePreview = internalQuery({
  args: { kind: campaignKind, partyId: v.id("parties") },
  returns: v.union(v.null(), v.object({ subject: v.string(), template: campaignKind, props: v.any() })),
  handler: async (ctx, { kind, partyId }) => {
    await requireAdmin(ctx);
    const party = await ctx.db.get(partyId);
    if (!party) return null;
    return invitationMessage(kind, party, await guestsOf(ctx, partyId), { test: true });
  },
});

export const STOPPED = "Stopped before it was sent.";

/**
 * Stops a run: every message not yet handed to Resend or Meta is cancelled and
 * marked so, WhatsApp messages waiting for a later day included. A call in
 * progress still counts as reached until Meta refuses it.
 * Count calls still with Meta separately from messages we could recall.
 */
export async function stopCampaign(
  ctx: MutationCtx,
  campaign: Doc<"campaigns">,
  stopReason?: "spam" | "quality",
): Promise<{ stopped: number; inFlight: number }> {
  const rows = await ctx.db
    .query("sends")
    .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
    .collect();

  let stopped = 0;
  let inFlight = 0;
  for (const row of rows) {
    if (row.status !== "queued") continue;
    if (row.whatsAppAttempt) {
      await ctx.db.patch(row._id, { whatsAppAttempt: "stopping" });
      inFlight++;
      continue;
    }
    if (row.scheduledId !== undefined) await ctx.scheduler.cancel(row.scheduledId);
    else if (row.channel !== "whatsapp") continue;
    await ctx.db.patch(row._id, { status: "cancelled", cancelKind: "stopped", scheduledId: undefined, error: STOPPED });
    stopped++;
  }

  // A run that had already gone out in full is finished, not stopped.
  if (stopped > 0 || inFlight > 0) {
    await ctx.db.patch(campaign._id, {
      status: "cancelled",
      cancelledAt: Date.now(),
      ...(stopReason ? { stopReason } : {}),
    });
  }
  return { stopped, inFlight };
}

/** Meta holding a message back: 131048 for spam, 131049 so people do not get too many business messages. */
const BRAKE_CODES: ReadonlySet<number> = new Set([131048, 131049]);
const BRAKE_RUN = 3;

const BRAKE_ALERTS = {
  spam: {
    subject: "WhatsApp invitations stopped: Meta held some back",
    body: "Meta held back 3 messages in a row, so every WhatsApp run still going was stopped. Wait a day before sending more.",
  },
  quality: {
    subject: "WhatsApp invitations stopped: the number's quality dropped",
    body: "Meta marked the WhatsApp number's quality as low, so every WhatsApp run still going was stopped. Wait for the rating to recover in WhatsApp Manager before sending more.",
  },
} as const;

/**
 * Stops every open WhatsApp run the same way Stop does, marks why, and emails
 * the couple. The run that tripped the spam brake is marked even when all of it
 * had already gone. One email per incident: the spam brake trips once per run,
 * and a repeated quality alert finds nothing left to stop.
 */
export async function brakeWhatsApp(
  ctx: MutationCtx,
  reason: "spam" | "quality",
  trippedBy?: Id<"campaigns">,
): Promise<void> {
  const open = (await ctx.db.query("campaigns").collect()).filter(
    (campaign) => campaign.status === "sending" && campaign.channel === "whatsapp",
  );
  let affected = 0;
  for (const campaign of open) {
    const { stopped, inFlight } = await stopCampaign(ctx, campaign, reason);
    affected += stopped + inFlight;
  }
  if (trippedBy) {
    await ctx.db.patch(trippedBy, { status: "cancelled", cancelledAt: Date.now(), stopReason: reason });
  } else if (affected === 0) {
    return;
  }

  const to = process.env.SUPPORT_EMAIL;
  if (!to) return;
  const alert = BRAKE_ALERTS[reason];
  await ctx.scheduler.runAfter(0, internal.email.send.sendEmail, {
    to,
    subject: alert.subject,
    template: "whatsappAlert",
    props: { title: alert.subject, body: alert.body, actionLabel: "Open /admin", actionUrl: `${siteUrl()}/admin` },
  });
}

/**
 * The spam brake: three messages in a row in the run, by when they were sent and
 * with a known outcome, were all held back by Meta. A delivered or read one in
 * between resets it. Accepted-only rows are no outcome yet, since Meta reports
 * 131049 later on a message it took. Outcomes arrive out of order, so the whole
 * run is walked, not just its last three.
 */
export async function checkSpamBrake(ctx: MutationCtx, campaignId: Id<"campaigns">): Promise<void> {
  if ((await ctx.db.get(campaignId))?.stopReason) return;
  const rows = await ctx.db
    .query("sends")
    .withIndex("by_campaign", (q) => q.eq("campaignId", campaignId))
    .collect();
  const outcomes = rows
    .filter((row) => row.status === "failed" || row.status === "delivered" || row.status === "read")
    .sort((a, b) => a.sentAt - b.sentAt);
  const spam = (row: Doc<"sends">) =>
    row.status === "failed" && row.errorCode !== undefined && BRAKE_CODES.has(row.errorCode);
  let streak = 0;
  for (const row of outcomes) {
    streak = spam(row) ? streak + 1 : 0;
    if (streak === BRAKE_RUN) return await brakeWhatsApp(ctx, "spam", campaignId);
  }
}

async function skipAtSend(ctx: MutationCtx, send: Doc<"sends">, reason: SkipReason): Promise<void> {
  await ctx.db.patch(send._id, {
    status: "cancelled",
    cancelKind: "skipped",
    skipReason: reason,
    scheduledId: undefined,
    error: `Skipped at send time: ${SKIPPED_AT_SEND[reason]}.`,
  });
}

/** A reply can land after dispatch, including while a WhatsApp retry is waiting. */
export async function reminderStillNeeded(ctx: MutationCtx, send: Doc<"sends">): Promise<boolean> {
  const party = await ctx.db.get(send.partyId);
  const reason = party ? replySkipReason(party) : "notInvited";
  if (!reason) return true;
  await skipAtSend(ctx, send, reason);
  return false;
}

export const checkEmailReminder = internalMutation({
  args: { sendId: v.id("sends") },
  returns: v.boolean(),
  handler: async (ctx, { sendId }) => {
    const send = await ctx.db.get(sendId);
    if (send?.status !== "queued" || send.kind !== "reminder" || send.channel !== "email") return false;
    return await reminderStillNeeded(ctx, send);
  },
});

/**
 * One WhatsApp message's turn: the party and number rules again, then the
 * daily cap. A full window moves the message to when the oldest number in it
 * drops out, so a run that overflows the limit finishes on later days by itself.
 */
async function dispatchWhatsApp(
  ctx: MutationCtx,
  kind: CampaignKind,
  send: Doc<"sends">,
  party: Doc<"parties">,
  guests: Doc<"guests">[],
  sends: Doc<"sends">[],
  options: { includeAlreadySent: boolean; limit?: number },
): Promise<void> {
  const to = send.to ?? "";
  const number = partyPhones(party, guests).numbers.find((parsed) => parsed.e164 === to);
  const others = (await whatsAppSendsTo(ctx, to)).filter((row) => row._id !== send._id);
  const reason =
    skipReasonFor(kind, party, guests, sends, { channel: "whatsapp", ...options }) ??
    (number ? numberSkipReason(kind, number, party._id, others, options) : "noPhone");
  if (reason) return await skipAtSend(ctx, send, reason);

  const now = Date.now();
  const reached = await whatsAppReached(ctx, now, send._id);
  if (!reached.has(to) && reached.size >= whatsAppCap(options.limit)) {
    let oldest = now;
    for (const at of reached.values()) oldest = Math.min(oldest, at);
    const at = oldest + DAY_AND_MARGIN_MS;
    const scheduledId = await ctx.scheduler.runAt(at, internal.campaigns.dispatch, {
      sendId: send._id,
      limit: options.limit,
    });
    await ctx.db.patch(send._id, { scheduledId, sentAt: at });
    return;
  }

  await ctx.scheduler.runAfter(0, internal.whatsapp.send.sendInvite, {
    sendId: send._id,
    to,
    params: whatsAppInviteParams(kind, party, guests, { sendId: send._id }),
    kind,
  });
  await ctx.db.patch(send._id, { scheduledId: undefined, sentAt: now });
}

/**
 * Hands one message of a run to Resend or Meta. Scheduled by `admin.startCampaign`,
 * one every SEND_SPACING_MS for email, at its planned slot for WhatsApp. `limit`
 * is Meta's daily limit as read when the WhatsApp run started.
 *
 * The message is built here, not when the run started: a party that fixed its
 * address or got a new event in the minutes since gets the current version,
 * and one that no longer qualifies is skipped, its row cancelled with the reason.
 * A row that is no longer waiting (stopped, or already gone) is left alone.
 */
export const dispatch = internalMutation({
  args: { sendId: v.id("sends"), limit: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { sendId, limit }): Promise<null> => {
    const send = await ctx.db.get(sendId);
    if (!send || send.status !== "queued" || send.scheduledId === undefined) return null;

    const campaign = send.campaignId ? await ctx.db.get(send.campaignId) : null;
    if (campaign?.status === "cancelled") {
      await ctx.db.patch(sendId, {
        status: "cancelled",
        cancelKind: "stopped",
        scheduledId: undefined,
        error: STOPPED,
      });
      return null;
    }

    const party = await ctx.db.get(send.partyId);
    if (!party) {
      await ctx.db.patch(sendId, {
        status: "cancelled",
        cancelKind: "skipped",
        scheduledId: undefined,
        error: "The party was deleted.",
      });
      return null;
    }

    // The same rules the run started with, asked again now: minutes have passed,
    // and a party may have replied or an address bounced in the meantime. This
    // row is left out, or it would count as the invitation already sent. So are
    // the run's other rows: a party with two numbers has a reminder row for
    // each, and the first must not make the second "recent".
    const kind = send.kind === "reminder" ? "reminder" : "invite";
    const [guests, partySends] = await Promise.all([guestsOf(ctx, party._id), sendsOf(ctx, party._id)]);
    const sends = partySends.filter(
      (row) => row._id !== sendId && (send.campaignId === undefined || row.campaignId !== send.campaignId),
    );
    const includeAlreadySent = campaign?.includeAlreadySent === true;
    if (send.channel === "whatsapp") {
      await dispatchWhatsApp(ctx, kind, send, party, guests, sends, { includeAlreadySent, limit });
      return null;
    }

    const reason = skipReasonFor(kind, party, guests, sends, {
      includeAlreadySent,
      suppression: await loadSuppression(ctx),
    });
    if (reason) {
      await skipAtSend(ctx, send, reason);
      return null;
    }

    const to = (party.contactEmail ?? "").trim();
    const message = invitationMessage(kind, party, guests, { sendId });
    await ctx.scheduler.runAfter(0, internal.email.send.sendEmail, { to, ...message, sendId });
    await ctx.db.patch(sendId, { scheduledId: undefined, sentAt: Date.now(), to });
    return null;
  },
});
