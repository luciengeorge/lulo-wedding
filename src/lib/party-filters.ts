/**
 * Search folding, the invite predicate, and RSVP derivation for the admin guest list.
 *
 * Deliberately free of Convex imports — `deriveRsvp` runs inside the
 * `admin.listParties` query while the rest drives TanStack Table's global filter
 * and column filters in the browser, and keeping it all pure means it can be
 * unit-tested without a deployment. Same reasoning as src/lib/guest-csv.ts.
 */

import type { PartyLink, PartyWave, PartyWho } from "./guest-csv";
import type { EventFlags } from "./rsvp-rules";

import { effectiveInvite, RSVP_EVENTS } from "./rsvp-rules";

/**
 * Toolbar dropdown values. Each dropdown holds a *set*: an empty set is "no
 * filter", so there is no `"all"` sentinel to keep in sync any more.
 */
export type WaveFilter = PartyWave;
export type WhoFilter = PartyWho;
export type LinkFilter = PartyLink;
export type InvitedToFilter = "preWedding" | "wedding" | "brunch" | "none";

/** The subset of a party row the filters read. */
export type FilterableParty = {
  displayName: string;
  surname: string;
  invitedToPreWedding: boolean;
  invitedToWedding: boolean;
  invitedToBrunch: boolean;
  /**
   * The party's flags OR any couple-named guest's own invite. Present on rows from
   * `admin.listParties`; absent means the flags are the whole story.
   */
  invitedTo?: EventFlags;
};

/**
 * Folds a name for the search box: NFD, combining marks dropped, whitespace
 * collapsed, lowercased.
 *
 * Unlike `normaliseKeyPart` in guest-csv.ts this *does* strip accents. The two
 * want opposite things: a search that cannot find "Abou Jaoudé" when you type
 * "jaoude" is broken, whereas an import key that folded accents away could
 * collide two genuinely different families.
 */
export function foldForSearch(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * What the global filter matches against. Name and surname are searched as one
 * string so "rae cherif" and "cherif" both hit, without needing the couple to
 * know which column a word lives in.
 */
export function partySearchText(party: Pick<FilterableParty, "displayName" | "surname">): string {
  return foldForSearch(`${party.displayName} ${party.surname}`);
}

/**
 * OR within one dropdown. An empty selection means the dropdown is not
 * filtering at all — it must never be read as "match nothing", or clearing a
 * filter would empty the table.
 *
 * AND across dropdowns falls out of TanStack running each column filter in turn.
 */
export function matchesAny<T>(value: T, selected: readonly T[]): boolean {
  return selected.length === 0 || selected.includes(value);
}

function isInvitedTo(party: FilterableParty, invitedTo: InvitedToFilter): boolean {
  const flags = party.invitedTo ?? {
    preWedding: party.invitedToPreWedding,
    wedding: party.invitedToWedding,
    brunch: party.invitedToBrunch,
  };
  if (invitedTo === "none") return !flags.preWedding && !flags.wedding && !flags.brunch;
  return flags[invitedTo];
}

/**
 * Backs the INVITED TO column's filter. `"none"` means invited to nothing yet,
 * so picking it alongside "Wedding" reads as "either invited to the wedding, or
 * not invited to anything".
 */
export function matchesInvitedTo(party: FilterableParty, selected: readonly InvitedToFilter[]): boolean {
  return selected.length === 0 || selected.some((option) => isInvitedTo(party, option));
}

export type InvitedViaFilter = "email" | "whatsapp" | "none";

export type Channel = "email" | "whatsapp";

/**
 * The invitation the row talks about: the one that got furthest, or when none
 * went out, the failed attempt to fix (an email first, since "Try email
 * instead" is no help once the email bounced). Built by `admin.listParties`.
 */
export type LatestInvite = {
  channel: Channel;
  status: "queued" | "sent" | "delivered" | "delivery_delayed" | "read" | "bounced" | "complained" | "failed";
  /** When it went, or when it will go while it waits for a later slot. */
  at: number;
  /** Email only: opened or clicked. */
  opened?: boolean;
  handMarked?: boolean;
  error?: string;
  /** Who started the run, as the row names them. Absent on one marked by hand. */
  sentBy?: string;
  /** The other channel failed and never got through, so the row can say so. */
  otherFailed?: boolean;
};

/** The newest reminder that went out, queued ones included, as the 7-day rule counts them. */
export type LatestReminder = { channel: Channel; at: number; sentBy?: string };

export type TrackedParty = {
  lastVisitAt?: number;
  respondedAt?: number;
  earlyDecline: boolean;
  invitedVia?: "email" | "whatsapp" | "both";
  /** An invitation went out on either channel: the composer's `reachedThem`, so a queued or hand-marked one counts. */
  invitationArrived: boolean;
  /** None went out, and at least one bounced, was reported as spam or failed. */
  inviteFailed: boolean;
  latestInvite?: LatestInvite;
  latestReminder?: LatestReminder;
};

/** The sheet's early "No" is an answer too, the same as `admin.funnel` counts it. */
export function hasReplied(party: Pick<TrackedParty, "respondedAt" | "earlyDecline">): boolean {
  return party.respondedAt !== undefined || party.earlyDecline;
}

/** "both" counts as email and as WhatsApp, so either option finds it. */
function isInvitedVia(party: TrackedParty, option: InvitedViaFilter): boolean {
  switch (option) {
    case "email":
      return party.invitedVia === "email" || party.invitedVia === "both";
    case "whatsapp":
      return party.invitedVia === "whatsapp" || party.invitedVia === "both";
    case "none":
      return party.invitedVia === undefined;
  }
}

export function matchesInvitedVia(party: TrackedParty, selected: readonly InvitedViaFilter[]): boolean {
  return selected.length === 0 || selected.some((option) => isInvitedVia(party, option));
}

/**
 * The guest list's tabs. Every party sits in exactly one, so the four counts
 * add up to Everyone. A party can visit the site without an invitation (the
 * password and a name lookup), so a visit alone never moves them on.
 */
export type GuestTab = "needInviting" | "waiting" | "problems" | "replied";

export function tabOf(party: TrackedParty): GuestTab {
  if (hasReplied(party)) return "replied";
  if (party.invitationArrived) return "waiting";
  return party.inviteFailed ? "problems" : "needInviting";
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** The composer's `remindedRecently` rule: one reminder a week, on either channel. */
export const REMIND_EVERY_MS = 7 * DAY_MS;

export type StatusKey =
  | "replied"
  | "emailBounced"
  | "whatsAppFailed"
  | "notSent"
  | "reminded"
  | "visited"
  | "read"
  | "arrived"
  | "notArrived"
  | "sending";

export type StatusTone = "green" | "amber" | "grey" | "red";

/** What the row's button does for that one party. */
export type NextStep =
  | { kind: "none" }
  | { kind: "remindFrom"; at: number }
  | { kind: "sendInvitation" }
  | { kind: "sendReminder" }
  | { kind: "checkContact"; channel: Channel }
  | { kind: "fixEmail" }
  | { kind: "tryEmail" }
  | { kind: "addContact" };

/** Sent, Arrived, Seen, Replied. "pending" is a step on its way that needs nothing from anyone. */
export type DotState = "done" | "waiting" | "pending" | "notYet" | "failed";
export type Dots = [DotState, DotState, DotState, DotState];

export type PartyStatus = { key: StatusKey; tone: StatusTone; label: string; next: NextStep; dots: Dots };

export const STATUS_LABEL: Record<StatusKey, string> = {
  replied: "Replied",
  emailBounced: "Didn't arrive (email bounced)",
  whatsAppFailed: "Couldn't send on WhatsApp",
  notSent: "Not sent yet",
  reminded: "Reminded, no reply yet",
  visited: "Opened the website, no reply yet",
  read: "Read it, no reply yet",
  arrived: "Arrived, not read yet",
  notArrived: "Sent, not arrived yet",
  sending: "Sending now",
};

export const STATUS_TONE: Record<StatusKey, StatusTone> = {
  replied: "green",
  emailBounced: "red",
  whatsAppFailed: "red",
  notSent: "grey",
  reminded: "amber",
  visited: "amber",
  read: "amber",
  arrived: "amber",
  notArrived: "grey",
  sending: "grey",
};

function status(key: StatusKey, next: NextStep, dots: Dots): PartyStatus {
  return { key, tone: STATUS_TONE[key], label: STATUS_LABEL[key], next, dots };
}

/** Done up to where it got, amber on the first step still to come, grey after it. */
function progressDots(arrived: boolean, seen: boolean): Dots {
  const steps = [true, arrived, seen, false];
  const waiting = steps.indexOf(false);
  return steps.map((done, index) => (done ? "done" : index === waiting ? "waiting" : "notYet")) as Dots;
}

/** The fields that say whether a party can be reached at all. */
export type ContactParty = { contactEmail?: string; contactPhone?: string; guestPhones?: readonly unknown[] };

export function hasContact(party: ContactParty): boolean {
  return Boolean(party.contactEmail?.trim() || party.contactPhone?.trim() || party.guestPhones?.length);
}

/**
 * The one status a row shows, first match wins, with its button and dots.
 * `now` comes in so "Sending now" turns into "Sent, not arrived yet" a day on,
 * and the tests need no clock.
 */
export function statusOf(party: TrackedParty & ContactParty, now: number): PartyStatus {
  if (hasReplied(party)) return status("replied", { kind: "none" }, ["done", "done", "done", "done"]);

  const invite = party.latestInvite;
  if (!party.invitationArrived || !invite) {
    if (party.inviteFailed && invite?.channel === "email") {
      return status("emailBounced", { kind: "fixEmail" }, ["done", "failed", "notYet", "notYet"]);
    }
    if (party.inviteFailed && invite?.channel === "whatsapp") {
      return status("whatsAppFailed", { kind: "tryEmail" }, ["done", "failed", "notYet", "notYet"]);
    }
    // With nothing to send it to, the composer could only skip them.
    const next: NextStep = hasContact(party) ? { kind: "sendInvitation" } : { kind: "addContact" };
    return status("notSent", next, ["notYet", "notYet", "notYet", "notYet"]);
  }

  const visited = party.lastVisitAt !== undefined;
  const seen = visited || invite.status === "read" || invite.opened === true;
  const arrived = seen || invite.status === "delivered" || invite.handMarked === true;
  const dots = progressDots(arrived, seen);

  const reminder = party.latestReminder;
  if (reminder && reminder.at > now - REMIND_EVERY_MS) {
    return status("reminded", { kind: "remindFrom", at: reminder.at + REMIND_EVERY_MS }, dots);
  }
  if (visited) return status("visited", { kind: "sendReminder" }, dots);
  if (seen) return status("read", { kind: "sendReminder" }, dots);
  if (arrived) return status("arrived", { kind: "sendReminder" }, dots);
  if (invite.status !== "queued" && now - invite.at >= DAY_MS) {
    return status("notArrived", { kind: "checkContact", channel: invite.channel }, dots);
  }
  return status("sending", { kind: "none" }, ["pending", "notYet", "notYet", "notYet"]);
}

export type RsvpState = "attending" | "declined" | "awaiting" | "notInvited";

export const RSVP_LABEL: Record<RsvpState, string> = {
  attending: "Attending",
  declined: "Declined",
  awaiting: "Awaiting reply",
  notInvited: "Not yet invited",
};

export type RsvpSummary = {
  state: RsvpState;
  /** Guests who said yes to at least one event they are invited to. */
  attending: number;
  /** Guest rows holding an answer. A couple-named guest who has not replied is not one. */
  guestCount: number;
  /**
   * Named seats the party has actually spoken for, excluding any plus one.
   *
   * A party may reply for some seats now and the rest later, so "2 of 4 coming"
   * has to be distinguishable from "2 coming and 2 we have not heard about". Both
   * would otherwise render the same, and the couple cater against them
   * differently.
   */
  seatsNamed: number;
};

type RsvpStatus = "pending" | "yes" | "no";

export type RsvpParty = {
  earlyDecline: boolean;
  respondedAt?: number;
  /** Set by the online form; a decline there leaves no guest rows to read it from. */
  declined?: boolean;
  invitedToPreWedding: boolean;
  invitedToWedding: boolean;
  invitedToBrunch: boolean;
};

export type RsvpGuest = {
  preWedding: RsvpStatus;
  wedding: RsvpStatus;
  brunch: RsvpStatus;
  /** A plus one occupies no seat of the party's own, so they are counted separately. */
  isPlusOne: boolean;
  /** The couple's per-person invite; absent means the party's flags. */
  invitedTo?: EventFlags;
};

/**
 * Collapses a party plus its guest rows into the one state the table shows.
 *
 * Only events a guest is actually invited to are consulted: a `yes` on the
 * brunch from someone who was never invited to it is stale data, not an RSVP.
 * `earlyDecline` stands until the party replies online — the sheet already
 * recorded a "No", and that is a real answer even though no guest row exists to
 * carry it. Once they reply online, that reply wins, as it does on their own page.
 *
 * Rows still all `pending` are left out. The couple can name a guest before the
 * party replies, and that row is an invitation, not an answer.
 */
export function deriveRsvp(party: RsvpParty, guests: readonly RsvpGuest[]): RsvpSummary {
  const answered = guests.filter((guest) => RSVP_EVENTS.some((event) => guest[event.key] !== "pending"));
  const guestCount = answered.length;
  const seatsNamed = answered.filter((guest) => !guest.isPlusOne).length;

  const declined = party.respondedAt === undefined ? party.earlyDecline : party.declined === true;
  if (declined) {
    return { state: "declined", attending: 0, guestCount, seatsNamed };
  }

  const attending = answered.filter((guest) => {
    const invite = effectiveInvite(party, guest);
    return RSVP_EVENTS.some((event) => invite[event.key] && guest[event.key] === "yes");
  }).length;

  if (attending > 0) return { state: "attending", attending, guestCount, seatsNamed };

  // Answers with nobody attending mean the whole party declined.
  if (guestCount > 0) return { state: "declined", attending: 0, guestCount, seatsNamed };

  const invitedToAnything =
    party.invitedToPreWedding ||
    party.invitedToWedding ||
    party.invitedToBrunch ||
    guests.some((guest) => guest.invitedTo && RSVP_EVENTS.some((event) => guest.invitedTo?.[event.key]));

  if (!invitedToAnything) return { state: "notInvited", attending: 0, guestCount, seatsNamed };

  return { state: "awaiting", attending: 0, guestCount, seatsNamed };
}
