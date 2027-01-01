import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

import { SKIP_REASONS } from "../src/lib/email-campaign";

// App-level schema. Auth tables live in the betterAuth component
// (see convex/betterAuth/schema.ts) and are not declared here.
//
// Add your application tables below as your product grows.
/** Per-event RSVP state. `pending` is the pre-reply default, not a "maybe". */
const rsvpStatus = v.union(v.literal("pending"), v.literal("yes"), v.literal("no"));

/** Which of the three events a seat is asked about. */
const eventFlags = v.object({ preWedding: v.boolean(), wedding: v.boolean(), brunch: v.boolean() });

// Existing accounts keep their original keys. New ones use a UUID that survives edits.
export const giftSlot = v.string();
export const giftDetails = v.object({
  bank: v.string(),
  currency: v.string(),
  holder: v.string(),
  iban: v.string(),
  bic: v.string(),
  sortCode: v.optional(v.string()),
  accountNumber: v.optional(v.string()),
});

export default defineSchema({
  giftAccounts: defineTable({ slot: giftSlot, details: giftDetails })
    .index("by_slot", ["slot"])
    .index("by_iban_currency", ["details.iban", "details.currency"])
    .index("by_uk_account", ["details.sortCode", "details.accountNumber"]),

  /**
   * One row per invitation. The invite unit is a party, not a person: the couple's
   * sheet is party-shaped ("Rae & Cherif et famille", head count 4), and `token` is
   * what a party's magic link carries.
   *
   * Imported from the guest-list CSV — see convex/parties.ts and src/lib/guest-csv.ts.
   */
  parties: defineTable({
    /** Normalised `${name}|${surname}`, the sheet's natural key. */
    importKey: v.string(),
    displayName: v.string(),
    /** May be empty: a couple of parties in the sheet have no surname. */
    surname: v.string(),
    token: v.string(),
    /** Named seats from the sheet, excluding any plus-one. */
    headCount: v.number(),
    plusOneAllowed: v.boolean(),
    link: v.union(v.literal("family"), v.literal("friends")),
    whereFrom: v.optional(v.string()),
    who: v.union(v.literal("lucien"), v.literal("laura"), v.literal("mutual"), v.literal("zeina"), v.literal("nayla")),
    wave: v.union(v.literal("tier1"), v.literal("tier2")),
    under50: v.optional(v.boolean()),
    invitedToPreWedding: v.boolean(),
    invitedToWedding: v.boolean(),
    invitedToBrunch: v.boolean(),
    saveTheDateSent: v.boolean(),
    /** The sheet's RSVP column already says "No" — they declined before being asked. */
    earlyDecline: v.boolean(),
    /**
     * Set when the couple edit a party in /admin. The importer then leaves that
     * party alone: a hand correction is deliberate and the sheet is the stale
     * copy, so re-importing must not quietly revert it.
     */
    editedInAdminAt: v.optional(v.number()),
    note: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    /** Free text as typed; WhatsApp sends read numbers out of it with src/lib/phones.ts. */
    contactPhone: v.optional(v.string()),
    /**
     * When the party last submitted the RSVP form. `earlyDecline` is the sheet
     * recording a no before anyone was asked; this is the form being used.
     */
    respondedAt: v.optional(v.number()),
    confirmationPending: v.optional(v.boolean()),
    /**
     * When the party first submitted the form. `respondedAt` moves on every edit,
     * so a dietary fix a month later would look like a late reply on the dashboard.
     */
    firstRespondedAt: v.optional(v.number()),
    /**
     * Stored rather than derived. A party that accepts and then ticks nothing is
     * also a decline, and "no guest row says yes" cannot tell that apart from
     * "has not replied yet".
     */
    declined: v.optional(v.boolean()),
    /** What the guest typed on the decline screen. `note` is the couple's own. */
    guestNote: v.optional(v.string()),
    /**
     * The WhatsApp invite card drawn for this party (convex/cards). Current only
     * while `name` matches the display name and `art` the deployed art, so a
     * rename or new art never sends a card with the old name on it.
     */
    card: v.optional(v.object({ storageId: v.id("_storage"), name: v.string(), art: v.string() })),
  })
    .index("by_import_key", ["importKey"])
    .index("by_token", ["token"])
    .index("by_wave", ["wave"])
    .index("by_who", ["who"]),

  /**
   * Individual attendees. Not created by the import — the sheet mostly does not name
   * people, only parties. A guest row appears when a party RSVPs and says who is coming,
   * or when the couple name someone in /admin to invite them to different events from
   * the rest of their party.
   */
  guests: defineTable({
    partyId: v.id("parties"),
    firstName: v.string(),
    lastName: v.string(),
    email: v.optional(v.string()),
    /** Free text, like the party's `contactPhone`. */
    phone: v.optional(v.string()),
    isPlusOne: v.boolean(),
    dietaryNotes: v.optional(v.string()),
    preWedding: rsvpStatus,
    preWeddingAt: v.optional(v.number()),
    wedding: rsvpStatus,
    weddingAt: v.optional(v.number()),
    brunch: rsvpStatus,
    brunchAt: v.optional(v.number()),
    /**
     * This person's own invite, set only by the couple. Absent means the party's
     * flags apply, which is every seat the couple did not single out.
     */
    invitedTo: v.optional(eventFlags),
    /**
     * Named by the couple rather than by the party. Such a row is never deleted by
     * a reply: clearing the card marks the person as not coming instead.
     */
    addedByCouple: v.optional(v.boolean()),
  }).index("by_party", ["partyId"]),

  /**
   * One row per message sent to a party, on any channel. Email rows are queued
   * through the Resend component and updated by its webhook. WhatsApp rows are
   * either one message to one number, sent through Meta and updated by its
   * webhook, or the couple stamping a hand-sent invite in /admin (no `to`).
   */
  sends: defineTable({
    partyId: v.id("parties"),
    channel: v.union(v.literal("email"), v.literal("whatsapp")),
    kind: v.union(v.literal("invite"), v.literal("update"), v.literal("receipt"), v.literal("reminder")),
    /** The address mailed, or the WhatsApp number in E.164. Absent on a hand-marked WhatsApp row. */
    to: v.optional(v.string()),
    /** The Resend component's EmailId, which is how webhook events find this row. */
    emailId: v.optional(v.string()),
    /** Meta's id for a WhatsApp message, the fallback way its status events find this row. */
    waMessageId: v.optional(v.string()),
    status: v.union(
      v.literal("queued"),
      v.literal("sent"),
      v.literal("delivered"),
      v.literal("delivery_delayed"),
      v.literal("read"),
      v.literal("bounced"),
      v.literal("complained"),
      v.literal("failed"),
      /** Part of a send run the couple stopped before this one went out. Never reached Resend or Meta. */
      v.literal("cancelled"),
    ),
    /**
     * When it was handed to Resend or Meta. A campaign row is written early and
     * restamped when it goes; a WhatsApp row waiting for room under the daily
     * cap holds its planned time until then.
     */
    sentAt: v.number(),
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
    /** Meta's error code on a failed WhatsApp message: 131026 marks a number not on WhatsApp. */
    errorCode: v.optional(v.number()),
    /**
     * A WhatsApp message Meta may or may not have taken: the call timed out, or
     * no status ever came. Counted as reached, so nothing sends it twice unasked.
     */
    uncertain: v.optional(v.boolean()),
    /** Stop can suppress a retry, but cannot recall a request already with Meta. */
    whatsAppAttempt: v.optional(v.union(v.literal("posting"), v.literal("stopping"))),
    /** The send run this message belongs to, for one sent from the /admin composer. */
    campaignId: v.optional(v.id("campaigns")),
    /**
     * The pending job that will send it. Present only until that job runs, which
     * is how stopping a run tells "not sent yet" from "already on its way".
     */
    scheduledId: v.optional(v.id("_scheduled_functions")),
    /**
     * Why a "cancelled" row did not go: the couple pressed Stop, or the party no
     * longer qualified when its turn came (`skipReason` says how).
     */
    cancelKind: v.optional(v.union(v.literal("stopped"), v.literal("skipped"))),
    skipReason: v.optional(v.union(...SKIP_REASONS.map((reason) => v.literal(reason)))),
  })
    .index("by_party", ["partyId", "sentAt"])
    .index("by_email_id", ["emailId"])
    .index("by_wa_message_id", ["waMessageId"])
    .index("by_channel", ["channel", "sentAt"])
    .index("by_channel_to", ["channel", "to"])
    .index("by_status", ["status", "sentAt"])
    .index("by_campaign", ["campaignId"]),

  /**
   * One run of invitations or reminders from the /admin composer. Its progress is
   * read off its `sends` rows rather than kept here, so the two cannot disagree.
   */
  campaigns: defineTable({
    kind: v.union(v.literal("invite"), v.literal("reminder")),
    /** Absent on runs from before WhatsApp, which were all email. */
    channel: v.optional(v.union(v.literal("email"), v.literal("whatsapp"))),
    createdAt: v.number(),
    /** The admin who started it, by email address. */
    createdBy: v.string(),
    /** Their account's name when the run started, so the guest list can say who sent it. */
    createdByName: v.optional(v.string()),
    /** Messages in the run after the skipped ones were left out: one per party by email, one per number on WhatsApp. */
    total: v.number(),
    /** "Done" is not stored: it is a run with nothing left to send. */
    status: v.union(v.literal("sending"), v.literal("cancelled")),
    cancelledAt: v.optional(v.number()),
    /** Set when the app stopped a WhatsApp run itself: Meta holding messages back, or the number's quality dropping. */
    stopReason: v.optional(v.union(v.literal("spam"), v.literal("quality"))),
    /** Invitations only: the couple chose to send again to parties already emailed one. */
    includeAlreadySent: v.optional(v.boolean()),
    /** Minted by the composer per confirm, so a double click starts one run, not two. */
    clientRequestId: v.string(),
  })
    .index("by_client_request", ["clientRequestId"])
    .index("by_created", ["createdAt"]),

  /** A party's link being opened. The receiving end of every channel, WhatsApp included. */
  visits: defineTable({
    summarized: v.optional(v.literal(true)),
    partyId: v.id("parties"),
    at: v.number(),
    source: v.union(
      v.literal("link"),
      v.literal("email"),
      v.literal("whatsapp"),
      v.literal("lookup"),
      v.literal("remembered"),
    ),
    /** The message the visit came from, when the link carried one. */
    sendId: v.optional(v.id("sends")),
  })
    .index("by_party", ["partyId", "at"])
    .index("by_summarized", ["summarized"]),

  visitSummaries: defineTable({
    partyId: v.id("parties"),
    count: v.number(),
    lastAt: v.number(),
  }).index("by_party", ["partyId"]),

  /**
   * Outbound email, captured instead of sent.
   *
   * Only ever written when E2E_CAPTURE_EMAILS is set on the deployment, which is
   * true for the throwaway backend the browser tests run against and false
   * everywhere else. It exists so the tests can sign in through the real
   * magic-link flow rather than through a back door that mints a session: a
   * capture table that leaks costs an undelivered email, whereas a session-minting
   * mutation living in the production bundle is a way in.
   */
  capturedEmails: defineTable({
    to: v.string(),
    subject: v.string(),
    template: v.string(),
    /** The rendered HTML, so a test can pull a link or assert on the copy. */
    html: v.string(),
  }).index("by_to", ["to"]),

  /** WhatsApp invites captured instead of sent, under the same E2E_CAPTURE_EMAILS switch. */
  capturedWhatsApp: defineTable({
    to: v.string(),
    params: v.object({ displayName: v.string(), eventsKey: v.string(), replyBy: v.string(), button: v.string() }),
  }).index("by_to", ["to"]),

  /**
   * WhatsApp messages guests send us, and the couple's replies. A conversation is
   * keyed by phone; its key in /admin is the `_id` of the phone's first row.
   */
  whatsappMessages: defineTable({
    phone: v.string(),
    direction: v.union(v.literal("in"), v.literal("out")),
    kind: v.union(
      v.literal("text"),
      v.literal("image"),
      v.literal("audio"),
      v.literal("video"),
      v.literal("document"),
      v.literal("sticker"),
      v.literal("reaction"),
      v.literal("button"),
      v.literal("location"),
      v.literal("contact"),
      v.literal("unsupported"),
      v.literal("other"),
    ),
    /** Text, caption, file name, reaction emoji, button text, place or contact names. Guest content: never logged. */
    body: v.optional(v.string()),
    mediaStorageId: v.optional(v.id("_storage")),
    /** Where a shared location is. The body holds its name, which alone can find the wrong place on a map. */
    latitude: v.optional(v.number()),
    longitude: v.optional(v.number()),
    /** Meta's id. A reply has none until Meta's answer or a status brings it. */
    waMessageId: v.optional(v.string()),
    at: v.number(),
    status: v.optional(
      v.union(v.literal("queued"), v.literal("sent"), v.literal("delivered"), v.literal("read"), v.literal("failed")),
    ),
    sentBy: v.optional(v.string()),
    deliveredAt: v.optional(v.number()),
    readAt: v.optional(v.number()),
    failedAt: v.optional(v.number()),
    error: v.optional(v.string()),
    errorCode: v.optional(v.number()),
    uncertain: v.optional(v.boolean()),
    seenAt: v.optional(v.number()),
    /** Set on the inbound row that sent the hourly email alert. */
    alertedAt: v.optional(v.number()),
  })
    .index("by_phone", ["phone"])
    .index("by_wa_message_id", ["waMessageId"])
    .index("by_unseen", ["direction", "seenAt"])
    .index("by_phone_alerted", ["phone", "alertedAt"])
    .index("by_status", ["status", "at"]),
});
