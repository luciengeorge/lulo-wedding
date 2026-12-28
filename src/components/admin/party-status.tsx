import type { IconSvgElement } from "@hugeicons/react";
import type { ReactNode } from "react";

import {
  Call02Icon,
  Cancel01Icon,
  Clock01Icon,
  DashedLineCircleIcon,
  Globe02Icon,
  Mail01Icon,
  Notification01Icon,
  SentIcon,
  Tick02Icon,
  TickDouble02Icon,
  ViewIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

import type { DotState, Dots, NextStep, PartyStatus, StatusKey, StatusTone } from "@/lib/party-filters";

import { RSVP_LABEL } from "@/lib/party-filters";
import { reviewLabel } from "@/lib/party-labels";
import { cn } from "@/lib/utils";

import type { PartyRow } from "./party-row";

import { RelativeTime } from "./relative-time";
import { slotText } from "./whatsapp-composer";

/**
 * How one party's status reads on the guest list: the pill, the line under it,
 * the four dots and the next-step button. The rules live in `statusOf`; this
 * file only draws them, so the table, the phone cards and the colour key match.
 */

const ICON: Record<StatusKey, IconSvgElement> = {
  replied: Tick02Icon,
  emailBounced: Cancel01Icon,
  whatsAppFailed: Cancel01Icon,
  notSent: DashedLineCircleIcon,
  reminded: Notification01Icon,
  visited: Globe02Icon,
  read: ViewIcon,
  arrived: TickDouble02Icon,
  notArrived: SentIcon,
  sending: Clock01Icon,
};

const PILL_TONE: Record<StatusTone, string> = {
  green: "bg-[#F0FDF4] text-[#15803D]",
  amber: "bg-[#FFFBEB] text-[#B45309]",
  grey: "bg-[#F4F4F5] text-[#52525B]",
  red: "bg-[#FFF1F2] text-[#BE123C]",
};

export function StatusPill({
  status,
  large = false,
}: {
  status: Pick<PartyStatus, "key" | "tone" | "label">;
  large?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-full font-medium",
        large ? "h-[26px] pr-[11px] pl-[9px] text-[14px]" : "h-6 pr-2.5 pl-2 text-[13px]",
        PILL_TONE[status.tone],
      )}
    >
      <HugeiconsIcon
        icon={ICON[status.key]}
        size={large ? 14 : 13}
        strokeWidth={1.8}
        aria-hidden
        className="shrink-0"
      />
      <span className="truncate">{status.label}</span>
    </span>
  );
}

/**
 * What a party has actually told us.
 *
 * A reply can be partial: a household of four may name two people now and the
 * rest later. "2 of 4 attending" reads as finished and hides that, so a party
 * with seats still unspoken for says so outright. Two coming and two declined is
 * a different fact from two coming and two unheard of, and the couple cater
 * against them differently.
 */
export function rsvpText(party: PartyRow): string {
  const { state, attending, seatsNamed } = party.rsvp;
  if (state !== "attending") return RSVP_LABEL[state];

  const unanswered = party.headCount - seatsNamed;
  const coming = `${attending} coming`;
  return unanswered > 0 ? `${coming}, ${unanswered} not yet said` : `${coming} of ${seatsNamed}`;
}

const CHANNEL: Record<"email" | "whatsapp", string> = { email: "Email", whatsapp: "WhatsApp" };

/** "WhatsApp · sent by Sam · 4 days ago", or what stands in for it. */
export function StatusLine({
  party,
  status,
  now,
  className,
}: {
  party: PartyRow;
  status: PartyStatus;
  now: number;
  className?: string;
}) {
  const invite = party.latestInvite;
  const reminder = party.latestReminder;
  let line: ReactNode;

  if (status.key === "replied") {
    line =
      party.respondedAt === undefined ? (
        "Said no on the sheet"
      ) : (
        <>
          {party.rsvp.state === "attending" || party.rsvp.state === "declined" ? rsvpText(party) : "Replied"} ·{" "}
          <RelativeTime at={party.respondedAt} />
        </>
      );
  } else if (status.key === "notSent") {
    line = status.next.kind === "addContact" ? "No phone or email yet" : "Nobody has invited them yet";
  } else if (status.key === "reminded" && reminder) {
    line = (
      <>
        {CHANNEL[reminder.channel]} · {reminder.sentBy ? `reminded by ${reminder.sentBy}` : "reminded"} ·{" "}
        <RelativeTime at={reminder.at} />
      </>
    );
  } else if (invite) {
    const who = invite.handMarked ? "marked as sent" : invite.sentBy ? `sent by ${invite.sentBy}` : "sent";
    line = (
      <>
        {CHANNEL[invite.channel]} · {who} ·{" "}
        {invite.at > now ? `goes ${slotText(invite.at, now)}` : <RelativeTime at={invite.at} />}
      </>
    );
  }

  // The other channel failing still needs a fix, even when this one got through.
  const other = invite?.channel === "email" ? "WhatsApp failed" : "Email bounced";
  const warning = invite?.otherFailed ? (status.tone === "red" ? `${other} too` : other) : undefined;

  return (
    <span
      className={cn("block text-[12.5px] text-[#71717A]", className)}
      title={status.tone === "red" && invite?.error ? invite.error : undefined}
    >
      <span className="block truncate">{line}</span>
      {warning ? <span className="block truncate text-[#BE123C]">{warning}</span> : null}
    </span>
  );
}

export const DOT_LABELS = ["Sent", "Arrived", "Seen", "Replied"] as const;

const DOT_WORD: Record<DotState, string> = {
  done: "done",
  waiting: "waiting",
  pending: "on its way",
  notYet: "not yet",
  failed: "failed",
};

export function Dot({ state }: { state: DotState }) {
  if (state === "done" || state === "failed") {
    return (
      <span
        className={cn(
          "flex size-3.5 shrink-0 items-center justify-center rounded-full text-[#FFFFFF]",
          state === "done" ? "bg-[#16A34A]" : "bg-[#E11D48]",
        )}
      >
        <HugeiconsIcon icon={state === "done" ? Tick02Icon : Cancel01Icon} size={9} strokeWidth={3} aria-hidden />
      </span>
    );
  }
  return (
    <span
      className={cn(
        "size-3.5 shrink-0 rounded-full border-2",
        state === "waiting" && "border-[#D97706] bg-[#FFFBEB]",
        state === "pending" && "border-[#A1A1AA] bg-[#F4F4F5]",
        state === "notYet" && "border-[#D4D4D8] bg-[#FFFFFF]",
      )}
    />
  );
}

/** The line between two dots turns green once the step it leads to happened. */
const linkClass = (next: DotState | undefined) => (next === "done" ? "bg-[#16A34A]" : "bg-[#E4E4E7]");

const dotsLabel = (dots: Dots) => dots.map((state, index) => `${DOT_LABELS[index]}: ${DOT_WORD[state]}`).join(", ");

/** Four dots in the table's lane, under its Sent / Arrived / Seen / Replied header. */
export function StatusDots({ dots }: { dots: Dots }) {
  return (
    <span data-tour="progress" role="img" aria-label={dotsLabel(dots)} className="flex w-[224px]">
      {dots.map((state, index) => (
        <span key={DOT_LABELS[index]} className="flex w-14 shrink-0 items-center">
          <span className={cn("h-0.5 flex-1", index === 0 ? "" : linkClass(state))} />
          <Dot state={state} />
          <span className={cn("h-0.5 flex-1", index === 3 ? "" : linkClass(dots[index + 1]))} />
        </span>
      ))}
    </span>
  );
}

export function StatusDotsHeader() {
  return (
    <span className="flex w-[224px]">
      {DOT_LABELS.map((label) => (
        <span key={label} className="w-14 shrink-0 text-center">
          {label}
        </span>
      ))}
    </span>
  );
}

const LABEL_TONE: Record<DotState, string> = {
  done: "text-[#3F3F46]",
  waiting: "font-semibold text-[#B45309]",
  pending: "text-[#52525B]",
  notYet: "text-[#A1A1AA]",
  failed: "font-semibold text-[#BE123C]",
};

/** The dots with their names beside them, for phones and the colour key. */
export function LabelledDots({ dots }: { dots: Dots }) {
  return (
    <span role="img" aria-label={dotsLabel(dots)} className="flex flex-wrap items-center gap-1.5">
      {dots.map((state, index) => (
        <span key={DOT_LABELS[index]} className="flex items-center gap-1.5">
          {index > 0 ? <span className={cn("h-0.5 w-2.5 shrink-0", linkClass(state))} /> : null}
          <Dot state={state} />
          <span className={cn("text-[12.5px]", LABEL_TONE[state])}>{DOT_LABELS[index]}</span>
        </span>
      ))}
    </span>
  );
}

/** "13 Dec", kept on one line when the note wraps. */
const shortDate = (at: number) =>
  new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }).replace(" ", "\u00a0");

type StepLook = { label: string; icon?: IconSvgElement; dark?: boolean };

/** What the next-step button says, or null when there is nothing to press. */
export function stepLook(next: NextStep): StepLook | null {
  switch (next.kind) {
    case "sendInvitation":
      return { label: reviewLabel("invite"), icon: ViewIcon, dark: true };
    case "sendReminder":
      return { label: reviewLabel("reminder"), icon: ViewIcon };
    case "checkContact":
      return next.channel === "email"
        ? { label: "Check the email", icon: Mail01Icon }
        : { label: "Check the number", icon: Call02Icon };
    case "fixEmail":
      return { label: "Fix the email" };
    case "tryEmail":
      return { label: "Try email instead" };
    case "addContact":
      return { label: "Add a phone or email" };
    default:
      return null;
  }
}

export function stepNote(next: NextStep): string {
  return next.kind === "remindFrom" ? `Can remind again on ${shortDate(next.at)}` : "Nothing to do";
}

/** The row's one button, or a quiet note when the next move is nobody's. */
export function NextStepButton({
  next,
  name,
  onPress,
  wide = false,
}: {
  next: NextStep;
  /** The party's name, so a screen reader hears whose button it is. */
  name: string;
  onPress: () => void;
  wide?: boolean;
}) {
  const look = stepLook(next);
  if (!look) {
    return wide ? (
      <span
        data-tour="action"
        className="flex h-[42px] items-center justify-center gap-2 rounded-[10px] bg-[#F4F4F5] text-[14px] text-[#52525B]"
      >
        {next.kind === "remindFrom" ? (
          <HugeiconsIcon icon={Clock01Icon} size={15} strokeWidth={1.6} aria-hidden />
        ) : null}
        {stepNote(next)}
      </span>
    ) : (
      <span data-tour="action" className="text-[13px] text-[#71717A]">
        {stepNote(next)}
      </span>
    );
  }
  return (
    <button
      type="button"
      data-tour="action"
      onClick={onPress}
      aria-haspopup="dialog"
      aria-label={`${look.label}: ${name}`}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-[7px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-[#A1A1AA] focus-visible:ring-offset-1",
        wide ? "h-[42px] w-full rounded-[10px] text-[15px]" : "h-8 rounded-lg px-3 text-[13px]",
        look.dark
          ? "bg-[#18181B] text-[#FFFFFF] hover:bg-[#18181B]/90"
          : cn("border bg-[#FFFFFF] text-[#18181B] hover:bg-[#F4F4F5]", wide ? "border-[#D4D4D8]" : "border-[#E4E4E7]"),
      )}
    >
      {look.icon ? <HugeiconsIcon icon={look.icon} size={wide ? 15 : 14} strokeWidth={1.6} aria-hidden /> : null}
      {look.label}
    </button>
  );
}
