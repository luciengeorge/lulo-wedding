import { ConvexError, type Infer, v, type ObjectType } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

import { buildDashboard } from "../src/lib/dashboard";
import { MAX_CAMPAIGN, SEND_SPACING_MS, senderName } from "../src/lib/email-campaign";
import { buildImportKey } from "../src/lib/guest-csv";
import { MAX_BULK } from "../src/lib/party-bulk";
import { deriveRsvp, type LatestInvite, type LatestReminder, type RsvpState, tabOf } from "../src/lib/party-filters";
import { partyPhones } from "../src/lib/phones";
import { replyOutcome } from "../src/lib/pipeline";
import { effectiveInvite, type EventFlags, partyFlags, partyInvitedTo } from "../src/lib/rsvp-rules";
import { GiftAccountSchema } from "../src/lib/schemas/gift-account";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import {
  type CampaignKind,
  campaignKind,
  guestsOf,
  isHandMarked,
  loadSuppression,
  invitationMessage,
  numberSkipReason,
  planSlots,
  reachedThem,
  sendsOf,
  skipReason,
  type SkipReason,
  skipReasonFor,
  stopCampaign,
  WHATSAPP_SPACING_MS,
  whatsAppInviteParams,
  whatsAppReached,
  whatsAppSendsTo,
} from "./campaigns";
import { deleteCardFile, isCardCurrent, scheduleCard } from "./cards/store";
import { canEditGifts, requireAdmin } from "./lib/adminAuth";
import { generateToken } from "./parties";
import { giftDetails, giftSlot } from "./schema";

const partyLink = v.union(v.literal("family"), v.literal("friends"));
const partyWho = v.union(
  v.literal("lucien"),
  v.literal("laura"),
  v.literal("mutual"),
  v.literal("zeina"),
  v.literal("nayla"),
);
const partyWave = v.union(v.literal("tier1"), v.literal("tier2"));

/**
 * The fields /admin owns. `token` and `importKey` are
 * absent: the first two must survive an edit, and the last two are the sheet's to
 * set — the importer would overwrite anything typed here on the next run.
 */
const partyEditableFields = {
  displayName: v.string(),
  surname: v.string(),
  headCount: v.number(),
  plusOneAllowed: v.boolean(),
  under50: v.optional(v.boolean()),
  earlyDecline: v.boolean(),
  link: partyLink,
  whereFrom: v.optional(v.string()),
  who: partyWho,
  wave: partyWave,
  invitedToPreWedding: v.boolean(),
  invitedToWedding: v.boolean(),
  invitedToBrunch: v.boolean(),
  saveTheDateSent: v.boolean(),
  note: v.optional(v.string()),
  contactEmail: v.optional(v.string()),
  contactPhone: v.optional(v.string()),
};

/** The subset of party fields that are meaningful to set on many rows at once. */
const partyBulkFields = {
  invitedToPreWedding: v.optional(v.boolean()),
  invitedToWedding: v.optional(v.boolean()),
  invitedToBrunch: v.optional(v.boolean()),
  saveTheDateSent: v.optional(v.boolean()),
  wave: v.optional(partyWave),
  who: v.optional(partyWho),
  link: v.optional(partyLink),
  plusOneAllowed: v.optional(v.boolean()),
  earlyDecline: v.optional(v.boolean()),
};

export type PartyBulkFields = ObjectType<typeof partyBulkFields>;

function validateBulkIds(partyIds: Doc<"parties">["_id"][]) {
  if (partyIds.length === 0) throw new ConvexError("Select at least one party");
  if (partyIds.length > MAX_BULK) throw new ConvexError(`Choose no more than ${MAX_BULK} parties per batch`);
}

const eventFlags = v.object({ preWedding: v.boolean(), wedding: v.boolean(), brunch: v.boolean() });
const invitedVia = v.union(v.literal("email"), v.literal("whatsapp"), v.literal("both"));
const sendStatus = v.union(
  v.literal("queued"),
  v.literal("sent"),
  v.literal("delivered"),
  v.literal("delivery_delayed"),
  v.literal("read"),
  v.literal("bounced"),
  v.literal("complained"),
  v.literal("failed"),
  v.literal("cancelled"),
);

const channel = v.union(v.literal("email"), v.literal("whatsapp"));
const latestInvite = v.object({
  channel,
  status: v.union(
    v.literal("queued"),
    v.literal("sent"),
    v.literal("delivered"),
    v.literal("delivery_delayed"),
    v.literal("read"),
    v.literal("bounced"),
    v.literal("complained"),
    v.literal("failed"),
  ),
  at: v.number(),
  opened: v.optional(v.boolean()),
  handMarked: v.optional(v.boolean()),
  error: v.optional(v.string()),
  sentBy: v.optional(v.string()),
  otherFailed: v.optional(v.boolean()),
});

const rsvpSummary = v.object({
  state: v.union(v.literal("attending"), v.literal("declined"), v.literal("awaiting"), v.literal("notInvited")),
  attending: v.number(),
  seatsNamed: v.number(),
  guestCount: v.number(),
});

const partyRow = v.object({
  _id: v.id("parties"),
  importKey: v.string(),
  displayName: v.string(),
  surname: v.string(),
  token: v.string(),
  headCount: v.number(),
  plusOneAllowed: v.boolean(),
  link: partyLink,
  whereFrom: v.optional(v.string()),
  who: partyWho,
  wave: partyWave,
  under50: v.optional(v.boolean()),
  invitedToPreWedding: v.boolean(),
  invitedToWedding: v.boolean(),
  invitedToBrunch: v.boolean(),
  saveTheDateSent: v.boolean(),
  earlyDecline: v.boolean(),
  note: v.optional(v.string()),
  contactEmail: v.optional(v.string()),
  contactPhone: v.optional(v.string()),
  respondedAt: v.optional(v.number()),
  firstRespondedAt: v.optional(v.number()),
  declined: v.optional(v.boolean()),
  guestNote: v.optional(v.string()),
  rsvp: rsvpSummary,
  editedInAdminAt: v.optional(v.number()),
  card: v.optional(v.object({ storageId: v.id("_storage"), name: v.string(), art: v.string() })),
  /** The flags above OR any couple-named guest's own invite. What "invited to" filters on. */
  invitedTo: eventFlags,
  lastVisitAt: v.optional(v.number()),
  visitCount: v.number(),
  invitedVia: v.optional(invitedVia),
  invitationArrived: v.boolean(),
  inviteFailed: v.boolean(),
  latestInvite: v.optional(latestInvite),
  latestReminder: v.optional(v.object({ channel, at: v.number(), sentBy: v.optional(v.string()) })),
  /** Guests with a phone of their own, for the agency's export. */
  guestPhones: v.array(v.object({ name: v.string(), phone: v.string() })),
});

export type PartyRow = {
  _id: Doc<"parties">["_id"];
  rsvp: { state: RsvpState; attending: number; guestCount: number; seatsNamed: number };
  invitedTo: EventFlags;
  lastVisitAt?: number;
  visitCount: number;
  invitedVia?: "email" | "whatsapp" | "both";
  invitationArrived: boolean;
  inviteFailed: boolean;
  latestInvite?: LatestInvite;
  latestReminder?: LatestReminder;
  guestPhones: { name: string; phone: string }[];
} & Omit<Doc<"parties">, "_id" | "_creationTime">;

function bucketByParty<T extends { partyId: Id<"parties"> }>(rows: readonly T[]): Map<Id<"parties">, T[]> {
  const buckets = new Map<Id<"parties">, T[]>();
  for (const row of rows) {
    const bucket = buckets.get(row.partyId);
    if (bucket) bucket.push(row);
    else buckets.set(row.partyId, [row]);
  }
  return buckets;
}

/**
 * Everything the admin views read, each table scanned once and bucketed by party.
 *
 * `parties` and `guests` are sized by the venue. `sends` and `visits` do grow, but
 * with a throttle on visits and a handful of messages per party they stay in the
 * low thousands for one wedding — scanning them beats 400 index reads per table.
 */
export async function loadAll(ctx: QueryCtx, legacyVisitsOnly = false) {
  const [parties, guests, sends, visits] = await Promise.all([
    ctx.db.query("parties").collect(),
    ctx.db.query("guests").collect(),
    ctx.db.query("sends").collect(),
    legacyVisitsOnly
      ? ctx.db
          .query("visits")
          .withIndex("by_summarized", (q) => q.eq("summarized", undefined))
          .collect()
      : ctx.db.query("visits").collect(),
  ]);
  return {
    parties,
    guestsByParty: bucketByParty(guests),
    sendsByParty: bucketByParty(sends.filter(reachedParty)),
    allSendsByParty: bucketByParty(sends),
    visitsByParty: bucketByParty(visits),
  };
}

/**
 * The rows that count as sent. A message stopped before it went out never
 * reached the party, nor did a WhatsApp one waiting for a later slot or refused
 * by Meta: a WhatsApp row counts once Meta has it. Each still shows on the
 * party's timeline.
 */
export const reachedParty = (send: Doc<"sends">) =>
  send.channel === "whatsapp"
    ? send.status === "sent" || send.status === "delivered" || send.status === "read"
    : send.status !== "cancelled";

/** The emails the funnel and the board count. Not receipts: those go to people who already replied. */
const isFunnelEmail = (send: Doc<"sends">) =>
  send.channel === "email" && (send.kind === "invite" || send.kind === "update" || send.kind === "reminder");

function engagementOf(sends: readonly Doc<"sends">[], visits: readonly Doc<"visits">[]) {
  const invites = sends.filter((send) => send.kind === "invite");
  const viaEmail = invites.some((send) => send.channel === "email");
  const viaWhatsApp = invites.some((send) => send.channel === "whatsapp");

  return {
    lastVisitAt: visits.length > 0 ? Math.max(...visits.map((visit) => visit.at)) : undefined,
    visitCount: visits.length,
    invitedVia:
      viaEmail && viaWhatsApp
        ? ("both" as const)
        : viaEmail
          ? ("email" as const)
          : viaWhatsApp
            ? ("whatsapp" as const)
            : undefined,
  };
}

/** How far an invitation got, for picking the one a row talks about. */
function progress(send: Doc<"sends">): number {
  if (send.status === "read" || send.openCount > 0 || send.clickCount > 0) return 3;
  if (send.status === "delivered" || isHandMarked(send)) return 2;
  return send.status === "queued" ? 0 : 1;
}

const newest = (sends: readonly Doc<"sends">[]) =>
  sends.reduce<Doc<"sends"> | undefined>((best, send) => (!best || send.sentAt > best.sentAt ? send : best), undefined);

/**
 * What the guest list's tabs and status column read, from every send the party
 * has, failed and queued ones included. Uses the composer's own `reachedThem`,
 * so a tab never offers a reminder the composer would skip as never invited.
 */
function invitationOf(sends: readonly Doc<"sends">[], sentBy: (send: Doc<"sends">) => string | undefined) {
  const invites = sends.filter((send) => send.kind === "invite" && send.status !== "cancelled");
  const arrived = invites.filter(reachedThem);
  const failed = invites.filter((send) => !reachedThem(send));
  const reminder = newest(sends.filter((send) => send.kind === "reminder" && reachedThem(send)));

  const best = arrived.reduce<Doc<"sends"> | undefined>(
    (top, send) =>
      !top || progress(send) > progress(top) || (progress(send) === progress(top) && send.sentAt > top.sentAt)
        ? send
        : top,
    undefined,
  );
  const shown =
    best ??
    newest(failed.filter((send) => send.channel === "email")) ??
    newest(failed.filter((send) => send.channel === "whatsapp"));
  const other = shown && (shown.channel === "email" ? "whatsapp" : "email");
  const otherFailed =
    other !== undefined &&
    failed.some((send) => send.channel === other) &&
    !arrived.some((send) => send.channel === other);

  return {
    invitationArrived: best !== undefined,
    inviteFailed: best === undefined && failed.length > 0,
    latestInvite:
      shown && shown.status !== "cancelled"
        ? {
            channel: shown.channel,
            status: shown.status,
            at: shown.sentAt,
            ...(shown.channel === "email" && (shown.openCount > 0 || shown.clickCount > 0) ? { opened: true } : {}),
            ...(isHandMarked(shown) ? { handMarked: true } : {}),
            ...(shown.error || shown.bounceReason ? { error: shown.error ?? shown.bounceReason } : {}),
            ...(sentBy(shown) ? { sentBy: sentBy(shown) } : {}),
            ...(otherFailed ? { otherFailed: true } : {}),
          }
        : undefined,
    latestReminder: reminder
      ? { channel: reminder.channel, at: reminder.sentAt, ...(sentBy(reminder) ? { sentBy: sentBy(reminder) } : {}) }
      : undefined,
  };
}

const stillDeclinedEarly = (party: PartyRow) => party.earlyDecline && party.respondedAt === undefined;

/** Loads every party with its RSVP summary and engagement attached. */
async function loadParties(ctx: QueryCtx): Promise<PartyRow[]> {
  const [{ parties, guestsByParty, sendsByParty, allSendsByParty, visitsByParty }, campaigns, summaries] =
    await Promise.all([
      loadAll(ctx, true),
      ctx.db.query("campaigns").collect(),
      ctx.db.query("visitSummaries").collect(),
    ]);
  const visits = new Map(summaries.map((summary) => [summary.partyId, summary]));
  const senders = new Map(
    campaigns.map((campaign) => [campaign._id, senderName(campaign.createdByName, campaign.createdBy)]),
  );
  const sentBy = (send: Doc<"sends">) => (send.campaignId ? senders.get(send.campaignId) : undefined);

  return parties.map(({ _creationTime: _ignored, confirmationPending: _pending, ...party }) => {
    const guests = guestsByParty.get(party._id) ?? [];
    const engagement = engagementOf(sendsByParty.get(party._id) ?? [], visitsByParty.get(party._id) ?? []);
    const summary = visits.get(party._id);
    if (summary) {
      engagement.visitCount += summary.count;
      engagement.lastVisitAt = Math.max(engagement.lastVisitAt ?? summary.lastAt, summary.lastAt);
    }
    const invitation = invitationOf(allSendsByParty.get(party._id) ?? [], sentBy);
    return {
      ...party,
      rsvp: deriveRsvp(party, guests),
      invitedTo: partyInvitedTo(party, guests),
      ...engagement,
      ...invitation,
      guestPhones: guests.flatMap((guest) =>
        guest.phone ? [{ name: `${guest.firstName} ${guest.lastName}`.trim(), phone: guest.phone }] : [],
      ),
    };
  });
}

/** Read after submission so a guest never waits for the full list and concurrent replies do not conflict. */
export const rsvpOverview = internalQuery({
  args: {},
  returns: v.object({
    total: v.number(),
    replied: v.number(),
    declined: v.number(),
    waiting: v.number(),
    problems: v.number(),
    needInviting: v.number(),
  }),
  handler: async (ctx) => {
    const rows = await loadParties(ctx);
    const counts = { total: rows.length, replied: 0, declined: 0, waiting: 0, problems: 0, needInviting: 0 };
    for (const row of rows) {
      const tab = tabOf(row);
      counts[tab]++;
      if (tab === "replied" && row.rsvp.state === "declined") counts.declined++;
    }
    return counts;
  },
});

/**
 * The whole guest list for an allowlisted admin, in one query.
 *
 * Searching, filtering, sorting and paging all happen in the browser inside
 * TanStack Table: at ~400 rows the entire set is a small payload, it is fetched
 * once, and every interaction after that is instant with no round trip. Pushing
 * the filters back to the server would cost a request per keystroke to save
 * nothing. This is a private admin tool behind `requireAdmin`, so the set is not
 * sensitive to over-fetch beyond that gate.
 *
 * Stats are computed here rather than in the browser so the table and the header
 * cannot disagree, and they cover the whole list — the stat row sits above the
 * toolbar and answers "how big is this wedding", which should not move when
 * someone narrows the table.
 */
export const listParties = query({
  args: {},
  returns: v.object({
    rows: v.array(partyRow),
    stats: v.object({
      parties: v.number(),
      maximumGuests: v.number(),
      saveTheDateSent: v.number(),
      saveTheDateSentGuests: v.number(),
      responded: v.number(),
      declinedEarly: v.number(),
      declinedEarlyGuests: v.number(),
    }),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const rows = await loadParties(ctx);

    return {
      rows,
      stats: {
        parties: rows.length,
        maximumGuests: rows.reduce((sum, party) => sum + party.headCount + (party.plusOneAllowed ? 1 : 0), 0),
        saveTheDateSent: rows.filter((party) => party.saveTheDateSent).length,
        // Guest-equivalents, so the row can state its unit rather than leaving
        // the reader to guess which stats count parties and which count people.
        saveTheDateSentGuests: rows
          .filter((party) => party.saveTheDateSent)
          .reduce((sum, party) => sum + party.headCount + (party.plusOneAllowed ? 1 : 0), 0),
        responded: rows.filter((party) => party.rsvp.guestCount > 0).length,
        // An early "No" the party has since replaced online no longer counts.
        declinedEarly: rows.filter(stillDeclinedEarly).length,
        declinedEarlyGuests: rows
          .filter(stillDeclinedEarly)
          .reduce((sum, party) => sum + party.headCount + (party.plusOneAllowed ? 1 : 0), 0),
      },
    };
  },
});

/**
 * Removes a party's dependent rows. Guest rows are meaningless without their
 * party, and sends and visits left behind would silently inflate every count that
 * scans those tables. Returns how many guest rows went, which is what the couple
 * are warned about.
 */
async function deleteDependents(ctx: MutationCtx, partyId: Id<"parties">): Promise<number> {
  const guests = await ctx.db
    .query("guests")
    .withIndex("by_party", (q) => q.eq("partyId", partyId))
    .collect();
  const sends = await ctx.db
    .query("sends")
    .withIndex("by_party", (q) => q.eq("partyId", partyId))
    .collect();
  const visits = await ctx.db
    .query("visits")
    .withIndex("by_party", (q) => q.eq("partyId", partyId))
    .collect();

  const summaries = await ctx.db
    .query("visitSummaries")
    .withIndex("by_party", (q) => q.eq("partyId", partyId))
    .collect();
  for (const row of [...guests, ...sends, ...visits, ...summaries]) await ctx.db.delete(row._id);

  // A run whose only recipients were deleted would linger in Recent sends as an
  // empty "0 sent". One that still reaches other parties stays, with true counts.
  const campaignIds = new Set(sends.flatMap((send) => (send.campaignId ? [send.campaignId] : [])));
  for (const campaignId of campaignIds) {
    const left = await ctx.db
      .query("sends")
      .withIndex("by_campaign", (q) => q.eq("campaignId", campaignId))
      .first();
    if (!left) await ctx.db.delete(campaignId);
  }

  return guests.length;
}

/** Mints a token that no existing party is already using. */
async function mintToken(ctx: MutationCtx): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = generateToken();
    const clash = await ctx.db
      .query("parties")
      .withIndex("by_token", (q) => q.eq("token", token))
      .unique();
    if (!clash) return token;
  }
  // 132 bits of entropy: five collisions in a row is a broken RNG, not bad luck.
  throw new Error("Could not mint a unique magic-link token");
}

export const createParty = mutation({
  args: partyEditableFields,
  returns: v.id("parties"),
  handler: async (ctx, fields) => {
    await requireAdmin(ctx);

    const importKey = buildImportKey(fields.displayName, fields.surname);
    const clash = await ctx.db
      .query("parties")
      .withIndex("by_import_key", (q) => q.eq("importKey", importKey))
      .unique();

    if (clash) {
      // ConvexError, not Error: a plain Error's message is redacted to "Server
      // Error" on a production deployment, and this one is the whole point.
      throw new ConvexError(
        `"${`${clash.displayName} ${clash.surname}`.trim()}" already exists. Edit that party instead — two ` +
          `parties sharing a name would collide on the next CSV import.`,
      );
    }

    const partyId = await ctx.db.insert("parties", {
      ...fields,
      importKey,
      token: await mintToken(ctx),
      earlyDecline: fields.earlyDecline,
    });
    await scheduleCard(ctx, partyId);
    return partyId;
  },
});

export const updateParty = mutation({
  args: { partyId: v.id("parties"), fields: v.object(partyEditableFields) },
  returns: v.null(),
  handler: async (ctx, { partyId, fields }) => {
    await requireAdmin(ctx);

    const party = await ctx.db.get(partyId);
    if (!party) throw new ConvexError("That party no longer exists");

    // `fields` cannot carry token or importKey — the validator has no such keys —
    // so a rename keeps both. The next CSV import still matches this row, and the
    // magic link already sent to the family keeps working.
    // Marks this party as admin-owned so importParties stops overwriting it.
    await ctx.db.patch(partyId, { ...fields, editedInAdminAt: Date.now() });
    if (fields.displayName !== party.displayName) await scheduleCard(ctx, partyId);
    return null;
  },
});

export const deleteParty = mutation({
  args: { partyId: v.id("parties") },
  returns: v.object({ deletedGuests: v.number() }),
  handler: async (ctx, { partyId }) => {
    await requireAdmin(ctx);

    const party = await ctx.db.get(partyId);
    if (!party) throw new ConvexError("That party no longer exists");

    const deletedGuests = await deleteDependents(ctx, partyId);
    await deleteCardFile(ctx, party);
    await ctx.db.delete(partyId);
    return { deletedGuests };
  },
});

export const bulkUpdateParties = mutation({
  args: { partyIds: v.array(v.id("parties")), fields: v.object(partyBulkFields) },
  returns: v.object({ updated: v.number(), unchanged: v.number(), missing: v.number() }),
  handler: async (ctx, { partyIds, fields }) => {
    await requireAdmin(ctx);
    validateBulkIds(partyIds);

    const patch = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    if (Object.keys(patch).length === 0) throw new ConvexError("Choose at least one field to update");

    let updated = 0;
    let unchanged = 0;
    let missing = 0;
    const editedInAdminAt = Date.now();
    for (const partyId of new Set(partyIds)) {
      const party = await ctx.db.get(partyId);
      if (!party) {
        missing++;
        continue;
      }

      // A row that already holds these values is left alone, the way the importer's
      // own diff does. Stamping it would mark it admin-edited, and parties.ts then
      // ignores the sheet for it forever and warns about it on every future import.
      // One "mark all 400 as sent" over a list that is mostly already sent would
      // otherwise detach the whole guest list from the spreadsheet.
      if (Object.entries(patch).every(([field, value]) => party[field as keyof typeof party] === value)) {
        unchanged++;
        continue;
      }

      await ctx.db.patch(partyId, { ...patch, editedInAdminAt });
      updated++;
    }
    return { updated, unchanged, missing };
  },
});

export const bulkDeleteParties = mutation({
  args: { partyIds: v.array(v.id("parties")) },
  returns: v.object({ deletedParties: v.number(), deletedGuests: v.number(), missing: v.number() }),
  handler: async (ctx, { partyIds }) => {
    await requireAdmin(ctx);
    validateBulkIds(partyIds);

    let deletedParties = 0;
    let deletedGuests = 0;
    let missing = 0;
    for (const partyId of new Set(partyIds)) {
      const party = await ctx.db.get(partyId);
      if (!party) {
        missing++;
        continue;
      }
      deletedGuests += await deleteDependents(ctx, partyId);
      await deleteCardFile(ctx, party);
      await ctx.db.delete(partyId);
      deletedParties++;
    }
    return { deletedParties, deletedGuests, missing };
  },
});

/** Trimmed, and refused when empty: a place card needs a first name. */
function guestName(firstName: string, lastName: string) {
  const first = firstName.trim();
  if (first === "") throw new ConvexError("A first name, so we can write a place card.");
  return { firstName: first, lastName: lastName.trim() };
}

const MAX_PHONE = 100;

/** Trimmed free text. Empty means no phone. */
function guestPhone(phone: string): string | undefined {
  const trimmed = phone.trim();
  if (trimmed.length > MAX_PHONE) throw new ConvexError("That is too long for a phone number");
  return trimmed === "" ? undefined : trimmed;
}

function hasAnswers(guest: Doc<"guests">): boolean {
  return guest.preWedding !== "pending" || guest.wedding !== "pending" || guest.brunch !== "pending";
}

/**
 * Names someone in a party ahead of the reply, usually to invite them to a
 * different set of events from the rest of it. `invitedTo` absent means the
 * party's flags, the same as any seat the couple did not single out.
 *
 * Refused once the party's named seats are full. The reply form will not accept
 * more names than the head count, and a party that could not reply because of a
 * guest the couple added would have no way out.
 *
 * `isPlusOne` names the party's plus one instead, which takes no seat but needs
 * the party to be allowed one and to have none yet.
 */
export const addNamedGuest = mutation({
  args: {
    partyId: v.id("parties"),
    firstName: v.string(),
    lastName: v.string(),
    phone: v.optional(v.string()),
    invitedTo: v.optional(eventFlags),
    isPlusOne: v.optional(v.boolean()),
  },
  returns: v.id("guests"),
  handler: async (ctx, { partyId, firstName, lastName, phone, invitedTo, isPlusOne = false }) => {
    await requireAdmin(ctx);

    const party = await ctx.db.get(partyId);
    if (!party) throw new ConvexError("That party no longer exists");

    const guests = await ctx.db
      .query("guests")
      .withIndex("by_party", (q) => q.eq("partyId", partyId))
      .collect();
    if (isPlusOne) {
      if (!party.plusOneAllowed) throw new ConvexError(`${party.displayName} is not allowed a plus one.`);
      if (guests.some((guest) => guest.isPlusOne)) {
        throw new ConvexError(`${party.displayName} already has a plus one.`);
      }
    } else if (guests.filter((guest) => !guest.isPlusOne).length >= party.headCount) {
      throw new ConvexError(
        `${party.displayName} already has ${party.headCount} named seat(s). Raise the head count first.`,
      );
    }

    const trimmedPhone = phone === undefined ? undefined : guestPhone(phone);
    return await ctx.db.insert("guests", {
      partyId,
      ...guestName(firstName, lastName),
      ...(trimmedPhone ? { phone: trimmedPhone } : {}),
      isPlusOne,
      preWedding: "pending",
      wedding: "pending",
      brunch: "pending",
      addedByCouple: true,
      ...(invitedTo ? { invitedTo } : {}),
    });
  },
});

/**
 * `invitedTo: null` clears the person's own invite, so the party's flags apply
 * again. An empty `phone` clears theirs.
 */
export const updateNamedGuest = mutation({
  args: {
    guestId: v.id("guests"),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    phone: v.optional(v.string()),
    invitedTo: v.optional(v.union(eventFlags, v.null())),
  },
  returns: v.null(),
  handler: async (ctx, { guestId, firstName, lastName, phone, invitedTo }) => {
    await requireAdmin(ctx);

    const guest = await ctx.db.get(guestId);
    if (!guest) throw new ConvexError("That guest no longer exists");

    const name = guestName(firstName ?? guest.firstName, lastName ?? guest.lastName);
    await ctx.db.patch(guestId, {
      ...name,
      ...(phone === undefined ? {} : { phone: guestPhone(phone) }),
      ...(invitedTo === undefined ? {} : { invitedTo: invitedTo ?? undefined }),
    });
    return null;
  },
});

/**
 * Only for someone the couple added and who has not answered. Anyone else is the
 * party's own reply, and deleting it from here would silently drop a person the
 * party told us about.
 */
export const removeNamedGuest = mutation({
  args: { guestId: v.id("guests") },
  returns: v.null(),
  handler: async (ctx, { guestId }) => {
    await requireAdmin(ctx);

    const guest = await ctx.db.get(guestId);
    if (!guest) throw new ConvexError("That guest no longer exists");
    if (!guest.addedByCouple) throw new ConvexError("Only people you added yourselves can be removed here.");
    if (hasAnswers(guest)) {
      throw new ConvexError(`${guest.firstName} has already replied. Their answer stays on the list.`);
    }

    await ctx.db.delete(guestId);
    return null;
  },
});

/** The couple-named guests of one party, for the party form's "People" section. */
export const namedGuests = query({
  args: { partyId: v.id("parties") },
  returns: v.array(
    v.object({
      _id: v.id("guests"),
      firstName: v.string(),
      lastName: v.string(),
      phone: v.optional(v.string()),
      /** Absent when this person follows the party's flags. */
      invitedTo: v.optional(eventFlags),
      isPlusOne: v.boolean(),
      hasAnswers: v.boolean(),
    }),
  ),
  handler: async (ctx, { partyId }) => {
    await requireAdmin(ctx);

    const guests = await ctx.db
      .query("guests")
      .withIndex("by_party", (q) => q.eq("partyId", partyId))
      .collect();

    return guests
      .filter((guest) => guest.addedByCouple)
      .map((guest) => ({
        _id: guest._id,
        firstName: guest.firstName,
        lastName: guest.lastName,
        phone: guest.phone,
        invitedTo: guest.invitedTo,
        isPlusOne: guest.isPlusOne,
        hasAnswers: hasAnswers(guest),
      }));
  },
});

/**
 * What the home page needs to show one party its own schedule, for the couple's
 * "Preview" link. The same facts `rsvp.getByToken` gives a guest, without the
 * token, so previewing a party never puts its link in a URL or a log.
 *
 * Takes a plain string: it arrives off a URL, and a junk id is "no such party",
 * not a validation error.
 */
export const previewInvitation = query({
  args: { partyId: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      displayName: v.string(),
      headCount: v.number(),
      invitedTo: eventFlags,
      defaultInvitedTo: eventFlags,
      guests: v.array(v.object({ firstName: v.string(), isPlusOne: v.boolean(), invitedTo: eventFlags })),
    }),
  ),
  handler: async (ctx, { partyId }) => {
    await requireAdmin(ctx);

    const id = ctx.db.normalizeId("parties", partyId);
    const party = id ? await ctx.db.get(id) : null;
    if (!party) return null;

    const guests = await guestsOf(ctx, party._id);
    return {
      displayName: party.displayName,
      headCount: party.headCount,
      invitedTo: partyInvitedTo(party, guests),
      defaultInvitedTo: partyFlags(party),
      guests: guests.map((guest) => ({
        firstName: guest.firstName,
        isPlusOne: guest.isPlusOne,
        invitedTo: effectiveInvite(party, guest),
      })),
    };
  },
});

async function whatsAppInvites(ctx: QueryCtx, partyId: Id<"parties">): Promise<Doc<"sends">[]> {
  const sends = await ctx.db
    .query("sends")
    .withIndex("by_party", (q) => q.eq("partyId", partyId))
    .collect();
  return sends.filter(isHandMarked);
}

/**
 * Records that the couple sent these parties their invitation on WhatsApp, by
 * hand. Idempotent: a party already stamped is skipped, so selecting the whole
 * list after a second evening of sending does not count anyone twice.
 */
export const markInvitedOnWhatsApp = mutation({
  args: { partyIds: v.array(v.id("parties")) },
  returns: v.object({ marked: v.number(), alreadyMarked: v.number(), missing: v.number() }),
  handler: async (ctx, { partyIds }) => {
    await requireAdmin(ctx);
    validateBulkIds(partyIds);

    let marked = 0;
    let alreadyMarked = 0;
    let missing = 0;
    const sentAt = Date.now();
    for (const partyId of new Set(partyIds)) {
      if (!(await ctx.db.get(partyId))) {
        missing++;
        continue;
      }
      if ((await whatsAppInvites(ctx, partyId)).length > 0) {
        alreadyMarked++;
        continue;
      }
      await ctx.db.insert("sends", {
        partyId,
        channel: "whatsapp",
        kind: "invite",
        status: "sent",
        sentAt,
        openCount: 0,
        clickCount: 0,
      });
      marked++;
    }
    return { marked, alreadyMarked, missing };
  },
});

/** The undo for `markInvitedOnWhatsApp`. */
export const unmarkInvitedOnWhatsApp = mutation({
  args: { partyIds: v.array(v.id("parties")) },
  returns: v.object({ unmarked: v.number() }),
  handler: async (ctx, { partyIds }) => {
    await requireAdmin(ctx);
    validateBulkIds(partyIds);

    let unmarked = 0;
    for (const partyId of new Set(partyIds)) {
      const invites = await whatsAppInvites(ctx, partyId);
      for (const send of invites) await ctx.db.delete(send._id);
      if (invites.length > 0) unmarked++;
    }
    return { unmarked };
  },
});

const channelConversion = v.object({ parties: v.number(), visited: v.number(), replied: v.number() });

/**
 * The invitation funnel, counted in parties throughout.
 *
 * Email engagement counts invitations, updates and reminders: a receipt is opened by people
 * who have already replied, and would flatter the numbers.
 *
 * `byFirstChannel` splits parties by whichever invite reached them first, so a
 * party emailed after a WhatsApp is credited to WhatsApp.
 */
export const funnel = query({
  args: {},
  returns: v.object({
    parties: v.number(),
    invited: v.object({ email: v.number(), whatsapp: v.number(), any: v.number() }),
    email: v.object({
      /** Parties with any invitation, update or reminder email. */
      sent: v.number(),
      delivered: v.number(),
      opened: v.number(),
      clicked: v.number(),
      bounced: v.number(),
      complained: v.number(),
    }),
    visited: v.number(),
    replied: v.number(),
    byFirstChannel: v.object({ email: channelConversion, whatsapp: channelConversion }),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const { parties, sendsByParty, visitsByParty } = await loadAll(ctx);

    const counts = {
      parties: parties.length,
      invited: { email: 0, whatsapp: 0, any: 0 },
      email: { sent: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, complained: 0 },
      visited: 0,
      replied: 0,
      byFirstChannel: {
        email: { parties: 0, visited: 0, replied: 0 },
        whatsapp: { parties: 0, visited: 0, replied: 0 },
      },
    };

    for (const party of parties) {
      const sends = sendsByParty.get(party._id) ?? [];
      const invites = sends.filter((send) => send.kind === "invite").sort((a, b) => a.sentAt - b.sentAt);
      const emails = sends.filter(isFunnelEmail);
      const visited = (visitsByParty.get(party._id)?.length ?? 0) > 0;
      const replied = party.respondedAt !== undefined || party.earlyDecline;

      if (invites.some((send) => send.channel === "email")) counts.invited.email++;
      if (invites.some((send) => send.channel === "whatsapp")) counts.invited.whatsapp++;
      if (invites.length > 0) counts.invited.any++;

      if (emails.length > 0) counts.email.sent++;
      // An open or a click proves delivery even when the delivered event was lost.
      if (emails.some((send) => send.deliveredAt !== undefined || send.firstOpenedAt !== undefined)) {
        counts.email.delivered++;
      }
      if (emails.some((send) => send.openCount > 0)) counts.email.opened++;
      if (emails.some((send) => send.clickCount > 0)) counts.email.clicked++;
      if (emails.some((send) => send.status === "bounced")) counts.email.bounced++;
      if (emails.some((send) => send.status === "complained")) counts.email.complained++;

      if (visited) counts.visited++;
      if (replied) counts.replied++;

      const first = invites[0];
      if (first) {
        const bucket = counts.byFirstChannel[first.channel];
        bucket.parties++;
        if (visited) bucket.visited++;
        if (replied) bucket.replied++;
      }
    }

    return counts;
  },
});

const sendFields = {
  sendId: v.id("sends"),
  channel: v.union(v.literal("email"), v.literal("whatsapp")),
  kind: v.union(v.literal("invite"), v.literal("update"), v.literal("receipt"), v.literal("reminder")),
  to: v.optional(v.string()),
  status: sendStatus,
  deliveredAt: v.optional(v.number()),
  readAt: v.optional(v.number()),
  firstOpenedAt: v.optional(v.number()),
  lastOpenedAt: v.optional(v.number()),
  openCount: v.number(),
  firstClickedAt: v.optional(v.number()),
  lastClickedAt: v.optional(v.number()),
  clickCount: v.number(),
  bouncedAt: v.optional(v.number()),
  bounceReason: v.optional(v.string()),
  complainedAt: v.optional(v.number()),
  failedAt: v.optional(v.number()),
  error: v.optional(v.string()),
  uncertain: v.optional(v.boolean()),
};

/**
 * One party's messages and visits as a single timeline, newest first.
 *
 * Listed field by field, like the guest-facing projections in rsvp.ts: the
 * timeline is for reading, and nothing on it should be a link into the party.
 */
export const partyActivity = query({
  args: { partyId: v.id("parties") },
  returns: v.array(
    v.union(
      v.object({ type: v.literal("send"), at: v.number(), ...sendFields }),
      v.object({
        type: v.literal("visit"),
        at: v.number(),
        source: v.union(
          v.literal("link"),
          v.literal("email"),
          v.literal("lookup"),
          v.literal("remembered"),
          v.literal("whatsapp"),
        ),
        sendId: v.optional(v.id("sends")),
      }),
    ),
  ),
  handler: async (ctx, { partyId }) => {
    await requireAdmin(ctx);

    const sends = await ctx.db
      .query("sends")
      .withIndex("by_party", (q) => q.eq("partyId", partyId))
      .collect();
    const visits = await ctx.db
      .query("visits")
      .withIndex("by_party", (q) => q.eq("partyId", partyId))
      .collect();

    return [
      ...sends.map((send) => ({
        type: "send" as const,
        at: send.sentAt,
        sendId: send._id,
        channel: send.channel,
        kind: send.kind,
        to: send.to,
        status: send.status,
        deliveredAt: send.deliveredAt,
        readAt: send.readAt,
        firstOpenedAt: send.firstOpenedAt,
        lastOpenedAt: send.lastOpenedAt,
        openCount: send.openCount,
        firstClickedAt: send.firstClickedAt,
        lastClickedAt: send.lastClickedAt,
        clickCount: send.clickCount,
        bouncedAt: send.bouncedAt,
        bounceReason: send.bounceReason,
        complainedAt: send.complainedAt,
        failedAt: send.failedAt,
        error: send.error,
        uncertain: send.uncertain,
      })),
      ...visits.map((visit) => ({ type: "visit" as const, at: visit.at, source: visit.source, sendId: visit.sendId })),
    ].sort((a, b) => b.at - a.at);
  },
});

const emailProgress = v.object({
  kind: v.union(v.literal("invite"), v.literal("update"), v.literal("reminder")),
  status: sendStatus,
  delivered: v.boolean(),
  opened: v.boolean(),
  clicked: v.boolean(),
});

/** The latest moment anything happened to a party: a message, an email event, a visit or a reply. */
function lastActivityOf(party: Doc<"parties">, sends: readonly Doc<"sends">[], visits: readonly Doc<"visits">[]) {
  const moments = [
    party.respondedAt,
    ...visits.map((visit) => visit.at),
    ...sends.flatMap((send) => [
      send.sentAt,
      send.deliveredAt,
      send.lastOpenedAt,
      send.lastClickedAt,
      send.bouncedAt,
      send.complainedAt,
      send.failedAt,
    ]),
  ].filter((at): at is number => at !== undefined);
  return moments.length > 0 ? Math.max(...moments) : undefined;
}

/**
 * One card per party for the pipeline board on /admin/insights, with only what a
 * card shows. The stage itself is placed in the browser by `derivePipeline`, as
 * two of its flags are about elapsed time and a query result does not age.
 *
 * `reply` is derived here, where the guest rows are, so the board never ships them.
 */
export const pipeline = query({
  args: {},
  returns: v.array(
    v.object({
      partyId: v.id("parties"),
      displayName: v.string(),
      surname: v.string(),
      headCount: v.number(),
      plusOneAllowed: v.boolean(),
      who: partyWho,
      wave: partyWave,
      invitedTo: eventFlags,
      invitedVia: v.optional(invitedVia),
      firstInvitedAt: v.optional(v.number()),
      lastVisitAt: v.optional(v.number()),
      lastActivityAt: v.optional(v.number()),
      reply: v.optional(v.union(v.literal("coming"), v.literal("partly"), v.literal("declined"))),
      emailTrouble: v.optional(v.union(v.literal("bounced"), v.literal("complained"), v.literal("failed"))),
      /** The latest invitation, update or reminder email. Receipts go to people who already replied. */
      latestEmail: v.optional(emailProgress),
    }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const { parties, guestsByParty, sendsByParty, visitsByParty } = await loadAll(ctx);

    return parties.map((party) => {
      const guests = guestsByParty.get(party._id) ?? [];
      const sends = sendsByParty.get(party._id) ?? [];
      const visits = visitsByParty.get(party._id) ?? [];
      const { invitedVia: via } = engagementOf(sends, visits);
      const invites = sends.filter((send) => send.kind === "invite");
      const emails = sends.filter((send) => send.channel === "email").sort((a, b) => b.sentAt - a.sentAt);
      const latest = emails.find(isFunnelEmail);
      const trouble = emails[0]?.status;

      return {
        partyId: party._id,
        displayName: party.displayName,
        surname: party.surname,
        headCount: party.headCount,
        plusOneAllowed: party.plusOneAllowed,
        who: party.who,
        wave: party.wave,
        invitedTo: partyInvitedTo(party, guests),
        invitedVia: via,
        firstInvitedAt: invites.length > 0 ? Math.min(...invites.map((send) => send.sentAt)) : undefined,
        lastVisitAt: visits.length > 0 ? Math.max(...visits.map((visit) => visit.at)) : undefined,
        lastActivityAt: lastActivityOf(party, sends, visits),
        reply: replyOutcome(party, guests),
        emailTrouble: trouble === "bounced" || trouble === "complained" || trouble === "failed" ? trouble : undefined,
        latestEmail:
          latest && (latest.kind === "invite" || latest.kind === "update" || latest.kind === "reminder")
            ? {
                kind: latest.kind,
                status: latest.status,
                // An open or a click proves delivery even when the delivered event was lost.
                delivered: latest.deliveredAt !== undefined || latest.openCount > 0 || latest.clickCount > 0,
                opened: latest.openCount > 0,
                clicked: latest.clickCount > 0,
              }
            : undefined,
      };
    });
  },
});

const eventKey = v.union(v.literal("preWedding"), v.literal("wedding"), v.literal("brunch"));
const groupRate = v.object({ group: v.string(), base: v.number(), replied: v.number(), coming: v.number() });
const channelFunnel = v.object({ parties: v.number(), visited: v.number(), replied: v.number() });

/**
 * Every number on /admin/dashboard, in one pass over the tables `loadAll` reads.
 *
 * Aggregated here rather than in the browser so nothing per-party leaves the
 * server: no tokens, no addresses, no notes. The one list is the dietary notes
 * of guests who are coming, which is what the caterer needs.
 */
export const dashboard = query({
  args: {},
  returns: v.object({
    parties: v.number(),
    replies: v.number(),
    seats: v.array(
      v.object({
        event: eventKey,
        seats: v.number(),
        coming: v.number(),
        notComing: v.number(),
        noAnswer: v.number(),
        plusOnesComing: v.number(),
      }),
    ),
    projection: v.object({
      minReplies: v.number(),
      shown: v.boolean(),
      events: v.array(
        v.object({
          event: eventKey,
          confirmed: v.number(),
          pending: v.number(),
          answered: v.number(),
          projected: v.optional(v.number()),
          yesRate: v.optional(v.number()),
        }),
      ),
    }),
    plusOnes: v.object({ allowed: v.number(), named: v.number(), coming: v.number() }),
    dietary: v.array(v.object({ name: v.string(), note: v.string() })),
    repliesOverTime: v.object({
      days: v.array(v.object({ day: v.string(), coming: v.number(), declined: v.number() })),
      campaigns: v.array(v.object({ day: v.string(), kind: campaignKind })),
      undatedDeclines: v.number(),
    }),
    groups: v.object({
      who: v.array(groupRate),
      link: v.array(groupRate),
      wave: v.array(groupRate),
      whereFrom: v.array(groupRate),
    }),
    timeToReply: v.object({
      bins: v.array(v.object({ label: v.string(), parties: v.number() })),
      medianDays: v.optional(v.number()),
      unprompted: v.number(),
    }),
    channels: v.object({ email: channelFunnel, whatsapp: channelFunnel }),
    visits: v.object({
      days: v.array(
        v.object({
          day: v.string(),
          link: v.number(),
          email: v.number(),
          lookup: v.number(),
          remembered: v.number(),
          whatsapp: v.number(),
        }),
      ),
      total: v.number(),
      earlierDays: v.number(),
    }),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const [{ parties, guestsByParty, sendsByParty, visitsByParty }, campaigns] = await Promise.all([
      loadAll(ctx),
      ctx.db.query("campaigns").collect(),
    ]);

    return buildDashboard(
      parties.map((party) => ({
        party,
        guests: guestsByParty.get(party._id) ?? [],
        sends: sendsByParty.get(party._id) ?? [],
        visits: visitsByParty.get(party._id) ?? [],
      })),
      campaigns.map((campaign) => ({ id: campaign._id, kind: campaign.kind, createdAt: campaign.createdAt })),
    );
  },
});

function validateCampaignIds(partyIds: readonly Id<"parties">[]) {
  if (partyIds.length === 0) throw new ConvexError("Select at least one party");
  if (partyIds.length > MAX_CAMPAIGN) throw new ConvexError(`Choose no more than ${MAX_CAMPAIGN} parties per send`);
}

type Channel = "email" | "whatsapp";
const channelArg = v.union(v.literal("email"), v.literal("whatsapp"));

/**
 * Splits a selection into who gets the message and who is left out, and why.
 * On WhatsApp a party is first checked as a whole, then each of its numbers.
 */
async function sortRecipients(
  ctx: QueryCtx,
  kind: CampaignKind,
  partyIds: readonly Id<"parties">[],
  includeAlreadySent: boolean,
  channel: Channel = "email",
) {
  const recipients: { party: Doc<"parties">; number?: string }[] = [];
  const skipped: { party: Doc<"parties">; reason: SkipReason; number?: string }[] = [];
  let missing = 0;
  const suppression = channel === "email" ? await loadSuppression(ctx) : undefined;
  for (const partyId of new Set(partyIds)) {
    const party = await ctx.db.get(partyId);
    if (!party) {
      missing++;
      continue;
    }
    const [guests, sends] = await Promise.all([guestsOf(ctx, partyId), sendsOf(ctx, partyId)]);
    const reason = skipReasonFor(kind, party, guests, sends, {
      channel,
      includeAlreadySent,
      suppression,
    });
    if (reason) skipped.push({ party, reason });
    else if (channel === "email") recipients.push({ party });
    else {
      const { numbers, unreadable } = partyPhones(party, guests);
      if (numbers.length === 0 && unreadable.length === 0) skipped.push({ party, reason: "noPhone" });
      for (const raw of unreadable) skipped.push({ party, reason: "unreadablePhone", number: raw });
      for (const number of numbers) {
        const sent = await whatsAppSendsTo(ctx, number.e164);
        const why = numberSkipReason(kind, number, party._id, sent, { includeAlreadySent });
        if (why) skipped.push({ party, reason: why, number: number.e164 });
        else recipients.push({ party, number: number.e164 });
      }
    }
  }
  return { recipients, skipped, missing };
}

const namedFields = { partyId: v.id("parties"), displayName: v.string(), surname: v.string() };

const campaignArgs = {
  kind: campaignKind,
  partyIds: v.array(v.id("parties")),
  /** Send to parties that already had this invitation, or a reminder in the last 7 days. */
  includeAlreadySent: v.optional(v.boolean()),
};

/** How many parties in a WhatsApp run have no current invitation card. */
const cardsNotReady = (recipients: { party: Doc<"parties"> }[]) =>
  new Set(recipients.filter(({ party }) => !isCardCurrent(party)).map(({ party }) => party._id)).size;

/** Why a WhatsApp run to these numbers cannot start, or undefined when it can. */
function whatsAppRefusal(kind: CampaignKind, recipients: { party: Doc<"parties"> }[]): string | undefined {
  if (kind === "reminder" && !process.env.WHATSAPP_REMINDER_TEMPLATE) {
    return "Reminders on WhatsApp are not set up yet: Meta has to approve the reminder message first.";
  }
  if (recipients.length > MAX_CAMPAIGN) {
    return `That is ${recipients.length} numbers, and one run sends to ${MAX_CAMPAIGN} at most. Choose fewer parties.`;
  }
  const notReady = kind === "invite" ? cardsNotReady(recipients) : 0;
  if (notReady > 0) {
    return `${notReady} ${notReady === 1 ? "card" : "cards"} not ready. Press Draw cards, then try again in a minute. Test sends still work.`;
  }
  return undefined;
}

/**
 * Which channel each party in a selection gets, and who is left out and why.
 * WhatsApp when at least one of its numbers can be messaged, else email; one
 * question asked once, so the composer's summary and the runs it starts agree.
 *
 * An invitation already emailed is not sent again on WhatsApp, and one already
 * on WhatsApp is not sent again by email: the numbers that had it are left out,
 * and a party left with none skips email too. `emailOnly` is "Try email instead".
 */
async function pickChannels(
  ctx: QueryCtx,
  kind: CampaignKind,
  partyIds: readonly Id<"parties">[],
  { includeAlreadySent, emailOnly }: { includeAlreadySent: boolean; emailOnly: boolean },
) {
  const whatsApp: { party: Doc<"parties">; numbers: string[] }[] = [];
  const email: { party: Doc<"parties"> }[] = [];
  const leftOut: { party: Doc<"parties">; reason: SkipReason; number: string }[] = [];
  const skipped: { party: Doc<"parties">; reason: SkipReason; whatsAppReason?: SkipReason }[] = [];
  let missing = 0;
  const suppression = await loadSuppression(ctx);

  for (const partyId of new Set(partyIds)) {
    const party = await ctx.db.get(partyId);
    if (!party) {
      missing++;
      continue;
    }
    const [guests, sends] = await Promise.all([guestsOf(ctx, partyId), sendsOf(ctx, partyId)]);
    // The party rules both channels share, asked the way WhatsApp asks them: no address needed.
    const reason = skipReasonFor(kind, party, guests, sends, { channel: "whatsapp", includeAlreadySent });
    if (reason) {
      skipped.push({ party, reason });
      continue;
    }

    let whatsAppReason: SkipReason | undefined;
    if (!emailOnly) {
      const { numbers, unreadable } = partyPhones(party, guests);
      const good: string[] = [];
      const bad: { reason: SkipReason; number: string }[] = unreadable.map((raw) => ({
        reason: "unreadablePhone",
        number: raw,
      }));
      for (const number of numbers) {
        const sent = await whatsAppSendsTo(ctx, number.e164);
        const why = numberSkipReason(kind, number, party._id, sent, { includeAlreadySent });
        if (why) bad.push({ reason: why, number: number.e164 });
        else good.push(number.e164);
      }
      if (good.length > 0) {
        whatsApp.push({ party, numbers: good });
        leftOut.push(...bad.map((entry) => ({ party, ...entry })));
        continue;
      }
      whatsAppReason = bad[0]?.reason ?? "noPhone";
    }
    const emailReason = skipReasonFor(kind, party, guests, sends, { includeAlreadySent, suppression });
    if (emailReason) skipped.push({ party, reason: emailReason, ...(whatsAppReason ? { whatsAppReason } : {}) });
    else email.push({ party });
  }
  return { whatsApp, email, leftOut, skipped, missing };
}

const named = (party: Doc<"parties">) => ({
  partyId: party._id,
  displayName: party.displayName,
  surname: party.surname,
});

/**
 * Who a send would reach and on which channel, without sending anything. The
 * composer shows this before anyone presses Send, and starts one run per
 * channel from it; each run applies its own channel's rules again.
 *
 * `limit` is the WhatsApp daily limit the composer last read, used only to
 * show how many go now and how many on later days; the run reads it again.
 */
const sendPlan = v.object({
  whatsApp: v.array(v.object({ ...namedFields, numbers: v.array(v.string()) })),
  email: v.array(v.object({ ...namedFields, email: v.string() })),
  /** Numbers left out of a party that still gets WhatsApp on another. */
  leftOut: v.array(v.object({ ...namedFields, reason: skipReason, number: v.string() })),
  skipped: v.array(v.object({ ...namedFields, reason: skipReason, whatsAppReason: v.optional(skipReason) })),
  missing: v.number(),
  /** Why the WhatsApp run could not start, which keeps the whole send off. */
  refusal: v.optional(v.string()),
  /** Why parties with a number go by email this time; the send still goes. */
  notice: v.optional(v.string()),
  cardsNotReady: v.optional(v.number()),
  split: v.optional(
    v.object({
      now: v.number(),
      later: v.number(),
      firstLaterAt: v.optional(v.number()),
      lastAt: v.optional(v.number()),
    }),
  ),
});

export const prepareSend = query({
  args: { ...campaignArgs, emailOnly: v.optional(v.boolean()), limit: v.optional(v.number()) },
  returns: sendPlan,
  handler: async (ctx, { kind, partyIds, includeAlreadySent, emailOnly, limit }): Promise<Infer<typeof sendPlan>> => {
    await requireAdmin(ctx);
    validateCampaignIds(partyIds);

    // Until Meta approves the reminder message, reminders go by email rather than not at all.
    const remindersOff = kind === "reminder" && !process.env.WHATSAPP_REMINDER_TEMPLATE;
    const picked = await pickChannels(ctx, kind, partyIds, {
      includeAlreadySent: includeAlreadySent === true,
      emailOnly: emailOnly === true || remindersOff,
    });
    const result = {
      ...(remindersOff && emailOnly !== true
        ? {
            notice: "Reminders on WhatsApp are not set up yet (Meta has to approve the message), so these go by email.",
          }
        : {}),
      whatsApp: picked.whatsApp.map(({ party, numbers }) => ({ ...named(party), numbers })),
      email: picked.email.map(({ party }) => ({ ...named(party), email: party.contactEmail?.trim() ?? "" })),
      leftOut: picked.leftOut.map(({ party, reason, number }) => ({ ...named(party), reason, number })),
      skipped: picked.skipped.map(({ party, reason, whatsAppReason }) => ({
        ...named(party),
        reason,
        ...(whatsAppReason ? { whatsAppReason } : {}),
      })),
      missing: picked.missing,
    };
    const messages = picked.whatsApp.flatMap(({ party, numbers }) => numbers.map(() => ({ party })));
    if (messages.length === 0) return result;

    const now = Date.now();
    const slots = planSlots({
      now,
      limit,
      recent: [...(await whatsAppReached(ctx, now)).values()],
      count: messages.length,
    });
    const goNow = slots.findIndex((at, index) => at !== now + index * WHATSAPP_SPACING_MS);
    const split =
      goNow === -1
        ? { now: slots.length, later: 0 }
        : {
            now: goNow,
            later: slots.length - goNow,
            firstLaterAt: slots[goNow],
            lastAt: slots[slots.length - 1],
          };
    const refusal = whatsAppRefusal(kind, messages);
    const notReady = kind === "invite" ? cardsNotReady(messages) : 0;
    return { ...result, split, ...(refusal ? { refusal } : {}), ...(notReady > 0 ? { cardsNotReady: notReady } : {}) };
  },
});

export const startArgs = { ...campaignArgs, clientRequestId: v.string() };

/**
 * The start of a run, either channel. Writes one queued `sends` row per message
 * up front and schedules each one's `dispatch`. The scheduled ids are kept on
 * the rows, which is what lets Stop call the rest back.
 *
 * Email goes SEND_SPACING_MS apart, so a run of 400 takes about four minutes
 * and stays under Resend's rate limit. WhatsApp writes a row per number, each
 * at its slot under Meta's daily `limit` (see `planSlots`).
 *
 * Idempotent on `clientRequestId`: a second call with the same id, from a
 * double click or a retried request, returns the first run and sends nothing.
 */
async function startRun(
  ctx: MutationCtx,
  createdBy: { email: string; name?: string },
  { kind, partyIds, includeAlreadySent, clientRequestId }: ObjectType<typeof startArgs>,
  channel: Channel,
  limit?: number,
) {
  validateCampaignIds(partyIds);
  if (clientRequestId.length === 0 || clientRequestId.length > 100) throw new ConvexError("Bad request id");

  const existing = await ctx.db
    .query("campaigns")
    .withIndex("by_client_request", (q) => q.eq("clientRequestId", clientRequestId))
    .unique();
  if (existing) return { campaignId: existing._id, total: existing.total, duplicate: true };

  const { recipients } = await sortRecipients(ctx, kind, partyIds, includeAlreadySent === true, channel);
  const refusal = channel === "whatsapp" ? whatsAppRefusal(kind, recipients) : undefined;
  if (refusal) throw new ConvexError(refusal);
  if (recipients.length === 0) {
    throw new ConvexError(
      channel === "email"
        ? "Nobody in this selection can be sent this email."
        : `Nobody in this selection can be sent this ${kind === "reminder" ? "reminder" : "invitation"} on WhatsApp.`,
    );
  }

  const now = Date.now();
  const campaignId = await ctx.db.insert("campaigns", {
    kind,
    createdAt: now,
    createdBy: createdBy.email,
    ...(createdBy.name?.trim() ? { createdByName: createdBy.name.trim() } : {}),
    total: recipients.length,
    status: "sending",
    clientRequestId,
    ...(includeAlreadySent ? { includeAlreadySent: true } : {}),
    ...(channel === "whatsapp" ? { channel } : {}),
  });

  const slots =
    channel === "whatsapp"
      ? planSlots({ now, limit, recent: [...(await whatsAppReached(ctx, now)).values()], count: recipients.length })
      : recipients.map((_, index) => now + index * SEND_SPACING_MS);
  for (const [index, { party, number }] of recipients.entries()) {
    const sendId = await ctx.db.insert("sends", {
      partyId: party._id,
      channel,
      kind,
      to: number ?? party.contactEmail?.trim(),
      status: "queued",
      sentAt: channel === "whatsapp" ? slots[index] : now,
      openCount: 0,
      clickCount: 0,
      campaignId,
    });
    const scheduledId = await ctx.scheduler.runAt(slots[index], internal.campaigns.dispatch, {
      sendId,
      ...(channel === "whatsapp" ? { limit } : {}),
    });
    await ctx.db.patch(sendId, { scheduledId });
  }

  return { campaignId, total: recipients.length, duplicate: false };
}

export const startResult = v.object({ campaignId: v.id("campaigns"), total: v.number(), duplicate: v.boolean() });

/**
 * Emails an invitation or a reminder to every eligible party in the selection.
 * WhatsApp runs start from `whatsapp/send.startWhatsAppCampaign` instead, which
 * reads Meta's daily limit first.
 */
export const startCampaign = mutation({
  args: { ...startArgs, channel: v.optional(channelArg) },
  returns: startResult,
  handler: async (ctx, { channel, ...args }) => {
    const admin = await requireAdmin(ctx);
    if (channel === "whatsapp") throw new ConvexError("WhatsApp runs start from the WhatsApp send.");
    return await startRun(ctx, admin, args, "email");
  },
});

/** A WhatsApp invitation run, with the daily limit its action just read from Meta. */
export const startWhatsAppRun = internalMutation({
  args: { ...startArgs, limit: v.number() },
  returns: startResult,
  handler: async (ctx, { limit, ...args }) => {
    const admin = await requireAdmin(ctx);
    return await startRun(ctx, admin, args, "whatsapp", limit);
  },
});

/**
 * Stops a run: every message not yet handed to Resend or Meta is cancelled and
 * marked so, today's and later days'. Ones already on their way cannot be
 * called back and are left to finish.
 */
export const cancelCampaign = mutation({
  args: { campaignId: v.id("campaigns") },
  returns: v.object({ stopped: v.number(), inFlight: v.number() }),
  handler: async (ctx, { campaignId }) => {
    await requireAdmin(ctx);

    const campaign = await ctx.db.get(campaignId);
    if (!campaign) throw new ConvexError("That send no longer exists");
    if (campaign.status === "cancelled") return { stopped: 0, inFlight: 0 };
    return await stopCampaign(ctx, campaign);
  },
});

/**
 * Sends one WhatsApp message again, to the number it went to, when the first
 * try may not have gone. Same row, so a late status for the first try still
 * lands on it and nothing counts twice.
 */
export const resendWhatsApp = mutation({
  args: { sendId: v.id("sends") },
  returns: v.null(),
  handler: async (ctx, { sendId }) => {
    await requireAdmin(ctx);

    const send = await ctx.db.get(sendId);
    if (!send?.to || send.channel !== "whatsapp" || !send.uncertain) {
      throw new ConvexError("Only a WhatsApp message that may not have gone can be sent again.");
    }
    const party = await ctx.db.get(send.partyId);
    if (!party) throw new ConvexError("That party no longer exists");
    const guests = await guestsOf(ctx, party._id);
    if (!partyPhones(party, guests).numbers.some((number) => number.e164 === send.to)) {
      throw new ConvexError("That number is no longer on this party.");
    }

    const kind = send.kind === "reminder" ? "reminder" : "invite";
    await ctx.db.patch(sendId, { status: "queued", uncertain: undefined, sentAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.whatsapp.send.sendInvite, {
      sendId,
      to: send.to,
      params: whatsAppInviteParams(kind, party, guests, { sendId }),
      kind,
    });
    return null;
  },
});

const campaignSummary = v.object({
  campaignId: v.id("campaigns"),
  kind: campaignKind,
  /** Missing on email runs, including every run from before WhatsApp. */
  channel: v.optional(channelArg),
  /** Why the app stopped a WhatsApp run by itself. */
  stopReason: v.optional(v.union(v.literal("spam"), v.literal("quality"))),
  createdAt: v.number(),
  createdBy: v.string(),
  total: v.number(),
  status: v.union(v.literal("sending"), v.literal("done"), v.literal("cancelled")),
  /** Handed to Resend or Meta (or captured), whatever happened after. */
  sent: v.number(),
  /** WhatsApp only, both counted in `sent` too: Meta says it reached the phone, or was read. */
  delivered: v.optional(v.number()),
  read: v.optional(v.number()),
  /** WhatsApp rows Meta did not answer for: not in `sent`. */
  uncertain: v.number(),
  failed: v.number(),
  /** Cancelled because the couple pressed Stop. */
  stopped: v.number(),
  /** Cancelled at their turn because the party no longer qualified, with who and why. */
  skipped: v.array(v.object({ displayName: v.string(), surname: v.string(), reason: v.optional(skipReason) })),
  /** Not handed over yet: waiting their turn, or going out right now. */
  remaining: v.number(),
});

/** How many recent runs the composer and the panel on /admin read. */
const RECENT_CAMPAIGNS = 10;

/** The latest runs with their progress, read off their `sends` rows. */
export const campaigns = query({
  args: {},
  returns: v.array(campaignSummary),
  handler: async (ctx) => {
    await requireAdmin(ctx);

    const recent = await ctx.db.query("campaigns").withIndex("by_created").order("desc").take(RECENT_CAMPAIGNS);
    return await Promise.all(
      recent.map(async (campaign) => {
        const rows = await ctx.db
          .query("sends")
          .withIndex("by_campaign", (q) => q.eq("campaignId", campaign._id))
          .collect();
        const counts = { sent: 0, uncertain: 0, failed: 0, stopped: 0, remaining: 0 };
        const seen = { delivered: 0, read: 0 };
        const skipped: { displayName: string; surname: string; reason?: SkipReason }[] = [];
        for (const row of rows) {
          if (row.status === "cancelled" && row.cancelKind === "skipped") {
            const party = await ctx.db.get(row.partyId);
            skipped.push({
              displayName: party?.displayName ?? "A deleted party",
              surname: party?.surname ?? "",
              ...(row.skipReason ? { reason: row.skipReason } : {}),
            });
          } else if (row.status === "cancelled") counts.stopped++;
          else if (row.status === "failed" || row.status === "bounced" || row.status === "complained") counts.failed++;
          else if (row.status === "queued" && row.emailId === undefined) counts.remaining++;
          else if (row.uncertain) counts.uncertain++;
          else {
            counts.sent++;
            if (row.status === "read") seen.read++;
            if (row.status === "read" || row.status === "delivered") seen.delivered++;
          }
        }
        return {
          campaignId: campaign._id,
          kind: campaign.kind,
          ...(campaign.channel ? { channel: campaign.channel } : {}),
          ...(campaign.stopReason ? { stopReason: campaign.stopReason } : {}),
          createdAt: campaign.createdAt,
          createdBy: campaign.createdBy,
          total: campaign.total,
          status:
            campaign.status === "cancelled"
              ? ("cancelled" as const)
              : counts.remaining > 0
                ? ("sending" as const)
                : ("done" as const),
          ...counts,
          ...(campaign.channel === "whatsapp" ? seen : {}),
          skipped,
        };
      }),
    );
  },
});

/**
 * Sends one party's email to the signed-in admin instead of the party, marked
 * "[Test]". Not a send to the party: no `sends` row, nothing on the pipeline.
 * The link opens the party's real form, tagged so opening it is not counted.
 */
export const sendTestEmail = mutation({
  args: { kind: campaignKind, partyId: v.id("parties") },
  returns: v.object({ to: v.string() }),
  handler: async (ctx, { kind, partyId }) => {
    const admin = await requireAdmin(ctx);

    const party = await ctx.db.get(partyId);
    if (!party) throw new ConvexError("That party no longer exists");

    const message = invitationMessage(kind, party, await guestsOf(ctx, partyId), { test: true });
    await ctx.scheduler.runAfter(0, internal.email.send.sendEmail, {
      to: admin.email,
      subject: `[Test] ${message.subject}`,
      template: message.template,
      props: message.props,
    });
    return { to: admin.email };
  },
});

export const giftEditor = query({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => {
    const user = await requireAdmin(ctx);
    return await canEditGifts(ctx, user._id);
  },
});

export const giftAccounts = query({
  args: {},
  returns: v.array(v.object({ id: v.id("giftAccounts"), slot: giftSlot, details: giftDetails })),
  handler: async (ctx) => {
    const user = await requireAdmin(ctx);
    if (!(await canEditGifts(ctx, user._id))) throw new Error("Not authorised");
    const accounts = await ctx.db.query("giftAccounts").collect();
    return accounts.map(({ _id, slot, details }) => ({ id: _id, slot, details }));
  },
});

export const saveGiftAccount = mutation({
  args: { slot: giftSlot, previous: v.union(v.null(), v.id("giftAccounts")), details: v.union(v.null(), giftDetails) },
  returns: v.null(),
  handler: async (ctx, { slot, previous, details }) => {
    const user = await requireAdmin(ctx);
    if (!(await canEditGifts(ctx, user._id))) throw new Error("Not authorised");
    const current = await ctx.db
      .query("giftAccounts")
      .withIndex("by_slot", (q) => q.eq("slot", slot))
      .unique();
    if ((current?._id ?? null) !== previous) throw new ConvexError("This account changed. Reopen the editor.");

    // A replacement gets a fresh ID so an old invitation page cannot mix two sets of details.
    if (current) await ctx.db.delete(current._id);
    if (details) {
      const result = GiftAccountSchema.safeParse(details);
      if (!result.success) throw new ConvexError("Check the bank details.");
      const { iban, currency, sortCode, accountNumber } = result.data;
      const duplicate = await ctx.db
        .query("giftAccounts")
        .withIndex("by_iban_currency", (q) => q.eq("details.iban", iban).eq("details.currency", currency))
        .first();
      if (duplicate) throw new ConvexError("That IBAN is already listed for this currency.");
      if (sortCode && accountNumber) {
        const local = await ctx.db
          .query("giftAccounts")
          .withIndex("by_uk_account", (q) =>
            q.eq("details.sortCode", sortCode).eq("details.accountNumber", accountNumber),
          )
          .first();
        if (local) throw new ConvexError("That UK account is already listed.");
      }
      await ctx.db.insert("giftAccounts", { slot, details: result.data });
    }
    return null;
  },
});

// Published accounts are available to verified admins and anyone with a live invitation.
// A guest's token comes from the sealed cookie, never a form field.
async function requireInvitationOrAdmin(ctx: QueryCtx, token?: string) {
  if (token === undefined) {
    await requireAdmin(ctx);
    return;
  }
  const party = await ctx.db
    .query("parties")
    .withIndex("by_token", (q) => q.eq("token", token))
    .unique();
  if (!token || !party) throw new Error("Invitation unavailable");
}

export const giftLabels = query({
  args: { token: v.optional(v.string()) },
  returns: v.array(v.object({ id: v.id("giftAccounts"), bank: v.string(), currency: v.string() })),
  handler: async (ctx, { token }) => {
    await requireInvitationOrAdmin(ctx, token);
    const accounts = await ctx.db.query("giftAccounts").collect();
    return accounts
      .sort((a, b) => Number(b.slot === "revolut") - Number(a.slot === "revolut"))
      .map(({ _id, details }) => ({ id: _id, bank: details.bank, currency: details.currency }));
  },
});

export const publishedGift = query({
  args: { token: v.optional(v.string()), id: v.id("giftAccounts") },
  returns: v.union(v.null(), giftDetails),
  handler: async (ctx, { token, id }) => {
    await requireInvitationOrAdmin(ctx, token);
    return (await ctx.db.get(id))?.details ?? null;
  },
});
