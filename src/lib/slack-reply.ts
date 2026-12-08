/**
 * The Slack message the couple get when a party replies: who, what they said,
 * and two charts of where the whole guest list stands.
 *
 * Pure and free of Convex imports, like dashboard.ts: `slack.notifyReply` feeds
 * it what it read, and the tests feed it plain objects.
 */

import type { DashboardEntry, EventSeats } from "./dashboard";
import type { EventFlags, RsvpEventKey, RsvpStatus } from "./rsvp-rules";

import { replyOutcome } from "./pipeline";
import { effectiveInvite, RSVP_EVENTS } from "./rsvp-rules";

export type SlackGuest = {
  firstName: string;
  lastName: string;
  isPlusOne: boolean;
  dietaryNotes?: string;
  events: { label: string; answer: RsvpStatus }[];
};

export type ReplySummary = {
  displayName: string;
  /** False when the party had replied before and changed it. */
  first: boolean;
  declined: boolean;
  guests: readonly SlackGuest[];
  guestNote?: string;
  headCount: number;
  plusOneAllowed: boolean;
  adminUrl: string;
};

/** Parties at each step, the first chart. */
export type Progress = {
  parties: number;
  invited: number;
  received: number;
  opened: number;
  replied: number;
  accepted: number;
  declined: number;
  reminded: number;
};

type ProgressSend = DashboardEntry["sends"][number] & { readAt?: number; to?: string };

/**
 * Whether a message got to the party. Email: delivered, or opened, which proves
 * it. WhatsApp: delivered or read, or a hand-sent invite the couple marked.
 */
function landed(send: ProgressSend): boolean {
  if (send.channel === "email") return send.deliveredAt !== undefined || send.openCount > 0;
  return send.to === undefined || send.status === "delivered" || send.status === "read";
}

export function progressOf(entries: readonly (DashboardEntry & { sends: readonly ProgressSend[] })[]): Progress {
  const progress: Progress = {
    parties: entries.length,
    invited: 0,
    received: 0,
    opened: 0,
    replied: 0,
    accepted: 0,
    declined: 0,
    reminded: 0,
  };
  for (const { party, guests, sends, visits } of entries) {
    const asked = sends.filter((send) => send.kind !== "receipt");
    if (asked.some((send) => send.kind === "invite")) progress.invited++;
    if (asked.some(landed)) progress.received++;
    if (visits.length > 0) progress.opened++;
    if (sends.some((send) => send.kind === "reminder")) progress.reminded++;
    const outcome = replyOutcome(party, guests);
    if (outcome) progress.replied++;
    if (outcome === "declined") progress.declined++;
    else if (outcome) progress.accepted++;
  }
  return progress;
}

/** The guests as the message lists them: one line each, the events they were asked to. */
type StoredGuest = Omit<SlackGuest, "events"> & Record<RsvpEventKey, RsvpStatus> & { invitedTo?: EventFlags };

export function replyGuests(
  party: Parameters<typeof effectiveInvite>[0],
  guests: readonly StoredGuest[],
): SlackGuest[] {
  return [...guests]
    .sort((a, b) => Number(a.isPlusOne) - Number(b.isPlusOne))
    .map((guest) => {
      const invite = effectiveInvite(party, guest);
      return {
        firstName: guest.firstName,
        lastName: guest.lastName,
        isPlusOne: guest.isPlusOne,
        dietaryNotes: guest.dietaryNotes,
        events: RSVP_EVENTS.filter((event) => invite[event.key]).map((event) => ({
          label: event.label,
          answer: guest[event.key],
        })),
      };
    });
}

const ANSWER_MARK: Record<RsvpStatus, string> = { yes: "✅", no: "❌", pending: "…" };

/** Slack mrkdwn treats these three as markup; everything else a guest types is shown as is. */
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Slack refuses the whole message when one section passes 3000 characters, so
 * a long note is cut, with the rest in /admin. Cut after escaping, never inside an entity.
 */
const SECTION_LIMIT = 3000;
const fit = (text: string) =>
  text.length > SECTION_LIMIT ? `${text.slice(0, SECTION_LIMIT - 1).replace(/&[a-z]*$/, "")}…` : text;

function guestLine(guest: SlackGuest): string {
  const name = escape(`${guest.firstName} ${guest.lastName}`.trim());
  const events = guest.events.map((event) => `${event.label} ${ANSWER_MARK[event.answer]}`).join("   ");
  const lines = [`*${name}*${guest.isPlusOne ? " _(plus one)_" : ""}`, events];
  if (guest.dietaryNotes?.trim()) lines.push(`🍽 ${escape(guest.dietaryNotes.trim())}`);
  return fit(lines.join("\n"));
}

function headline(summary: ReplySummary): string {
  if (summary.declined) return `${summary.displayName} can't make it`;
  return summary.first ? `${summary.displayName} replied` : `${summary.displayName} changed their reply`;
}

function seatsLine(summary: ReplySummary): string {
  const named = summary.guests.filter((guest) => !guest.isPlusOne).length;
  const plusOne = summary.guests.some((guest) => guest.isPlusOne)
    ? "bringing a plus one"
    : summary.plusOneAllowed
      ? "no plus one"
      : undefined;
  return [`${named} of ${summary.headCount} named`, plusOne].filter(Boolean).join(" · ");
}

const bar = (title: string, categories: string[], series: { name: string; values: number[] }[], yLabel: string) => ({
  type: "data_visualization",
  title,
  chart: {
    type: "bar",
    series: series.map(({ name, values }) => ({
      name,
      data: values.map((value, index) => ({ label: categories[index], value })),
    })),
    axis_config: { categories, y_label: yLabel },
  },
});

export function buildReplyMessage(summary: ReplySummary, progress: Progress, seats: readonly EventSeats[]) {
  const title = headline(summary);
  const icon = summary.declined ? "💌" : summary.first ? "🎉" : "✏️";

  const funnel: [string, number][] = [
    ["Invited", progress.invited],
    ["Received", progress.received],
    ["Opened link", progress.opened],
    ["Replied", progress.replied],
    ["Accepted", progress.accepted],
    ["Declined", progress.declined],
    ["Reminded", progress.reminded],
  ];
  const events = seats.filter((event) => event.seats > 0);
  const label = (key: EventSeats["event"]) => RSVP_EVENTS.find((event) => event.key === key)?.label ?? key;

  const blocks: unknown[] = [
    { type: "header", text: { type: "plain_text", text: `${icon} ${title}`.slice(0, 150), emoji: true } },
  ];
  for (const guest of summary.guests) {
    blocks.push({ type: "section", text: { type: "mrkdwn", text: guestLine(guest) } });
  }
  if (summary.guestNote?.trim()) {
    const quoted = escape(summary.guestNote.trim())
      .split("\n")
      .map((line) => `> ${line}`)
      .join("\n");
    blocks.push({ type: "section", text: { type: "mrkdwn", text: fit(`*Their note*\n${quoted}`) } });
  }
  blocks.push(
    {
      type: "context",
      elements: [{ type: "mrkdwn", text: `${seatsLine(summary)} · <${summary.adminUrl}|Open the guest list>` }],
    },
    { type: "divider" },
    bar(
      `All ${progress.parties} parties so far`,
      funnel.map(([name]) => name),
      [{ name: "Parties", values: funnel.map(([, count]) => count) }],
      "Parties",
    ),
  );
  if (events.length > 0) {
    blocks.push(
      bar(
        "Seats by event",
        events.map((event) => label(event.event)),
        [
          { name: "Coming", values: events.map((event) => event.coming + event.plusOnesComing) },
          { name: "Not coming", values: events.map((event) => event.notComing) },
          { name: "No answer", values: events.map((event) => event.noAnswer) },
        ],
        "Guests",
      ),
    );
  }
  // The same numbers as words: the notification preview, screen readers, and any client that cannot draw the charts.
  blocks.push({
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: [
          funnel.map(([name, count]) => `${name} ${count}`).join(" · "),
          events
            .map(
              (event) =>
                `${label(event.event)}: ${event.coming + event.plusOnesComing} coming, ${event.notComing} not, ${event.noAnswer} to hear from`,
            )
            .join(" · "),
        ]
          .filter(Boolean)
          .join("\n"),
      },
    ],
  });

  return { text: `${title} · ${progress.replied} of ${progress.parties} parties have replied`, blocks };
}
