/**
 * Limits for emailing invitations and reminders from /admin. Shared by
 * convex/campaigns.ts, which enforces them, and the composer, which explains them.
 */

/**
 * Resend allows two requests a second unless asked for more. One every 600 ms
 * stays under that with room for a reply receipt going out at the same moment.
 */
export const SEND_SPACING_MS = 600;

/**
 * Parties per send, and numbers per WhatsApp run: the whole guest list with room
 * to spare, and one scheduled job each, well inside a mutation's 1,000.
 */
export const MAX_CAMPAIGN = 500;

/**
 * Why a party, or one of its WhatsApp numbers, is left out of a run, at the
 * start or at the moment its message would go.
 */
export const SKIP_REASONS = [
  "replied",
  "declinedEarly",
  "noEvents",
  "noEmail",
  "complained",
  "bounced",
  "alreadySent",
  "notInvited",
  "noPhone",
  "usNumber",
  "unreadablePhone",
  "notOnWhatsApp",
  "remindedRecently",
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

/** Resend's free plan. A bigger run is warned about, not refused: the couple may be on a paid plan. */
export const FREE_PLAN_DAILY_LIMIT = 100;
