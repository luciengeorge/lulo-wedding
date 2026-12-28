import { Cancel01Icon, HelpCircleIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useSyncExternalStore } from "react";

import type { StatusKey, StatusTone } from "@/lib/party-filters";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { STATUS_LABEL, STATUS_TONE } from "@/lib/party-filters";
import { reviewLabel } from "@/lib/party-labels";
import { cn } from "@/lib/utils";

import { Dot, LabelledDots, StatusPill } from "./party-status";

const GUIDE_KEY = "admin.guideDismissed";
const guideListeners = new Set<() => void>();

function readDismissed() {
  try {
    return localStorage.getItem(GUIDE_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeGuide(listener: () => void) {
  guideListeners.add(listener);
  return () => guideListeners.delete(listener);
}

function dismissGuide() {
  try {
    localStorage.setItem(GUIDE_KEY, "1");
  } catch {
    // Private windows can refuse storage; the guide then just comes back next visit.
  }
  for (const notify of guideListeners) notify();
}

const STEPS = [
  ["Pick a tab.", "Each one shows the guests who need the same thing from you."],
  ["Press the button on a row.", "Or tick several guests and use the bar at the bottom."],
  ["Watch the status.", "It changes by itself when the message arrives, is read, and when they reply."],
] as const;

/**
 * Three steps for someone opening the page for the first time. Hidden on the
 * server, so a returning admin never sees it flash before storage is read.
 */
export function NewHereGuide() {
  const dismissed = useSyncExternalStore(subscribeGuide, readDismissed, () => true);
  if (dismissed) return null;

  return (
    <section
      aria-labelledby="new-here-title"
      className="flex items-start justify-between gap-6 rounded-[10px] border border-[#E4E4E7] bg-[#FAFAFA] px-4 py-4 sm:px-[18px]"
    >
      <div className="flex min-w-0 flex-col gap-2.5">
        <h2 id="new-here-title" className="text-[14px] font-semibold">
          New here? How this page works
        </h2>
        <ol className="flex flex-col gap-2.5 lg:flex-row lg:gap-7">
          {STEPS.map(([lead, rest], index) => (
            <li key={lead} className="flex items-start gap-2.5 lg:w-[300px] lg:shrink-0">
              <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-[#18181B] text-[11.5px] font-semibold text-[#FFFFFF]">
                {index + 1}
              </span>
              <p className="text-[13px] leading-[19px] text-[#3F3F46]">
                <span className="font-semibold text-[#18181B]">{lead}</span> {rest}
              </p>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={dismissGuide}
          className="hidden h-8 items-center rounded-[7px] bg-[#18181B] px-3.5 text-[13px] font-medium text-[#FFFFFF] hover:bg-[#18181B]/90 sm:flex"
        >
          Got it
        </button>
        <button
          type="button"
          onClick={dismissGuide}
          aria-label="Hide this guide"
          className="flex size-8 items-center justify-center rounded-[7px] text-[#71717A] hover:bg-[#F4F4F5]"
        >
          <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.8} aria-hidden />
        </button>
      </div>
    </section>
  );
}

const GROUPS: { tone: StatusTone; title: string; rows: StatusKey[] }[] = [
  { tone: "green", title: "Green · Done", rows: ["replied"] },
  { tone: "amber", title: "Amber · Waiting on the guest", rows: ["read", "visited", "arrived", "reminded"] },
  { tone: "grey", title: "Grey · Not sent, or on its way", rows: ["notSent", "sending", "notArrived"] },
  { tone: "red", title: "Red · Needs a fix", rows: ["emailBounced", "whatsAppFailed"] },
];

const GROUP_TITLE: Record<StatusTone, string> = {
  green: "text-[#15803D]",
  amber: "text-[#B45309]",
  grey: "text-[#3F3F46]",
  red: "text-[#BE123C]",
};

const MEANING: Record<StatusKey, string> = {
  replied: "They said yes or no, on the website or on the sheet.",
  read: "They opened the message but haven't answered.",
  visited: "They looked at the site but didn't say yes or no.",
  arrived: "It reached their phone or inbox. Give it a few days.",
  reminded: "We sent a nudge. You can nudge again after 7 days.",
  notSent: "Nobody has invited them yet. With no phone or email, the button says Add a phone or email.",
  sending: "It's going out. You can close the page.",
  notArrived: "A day on, their phone or inbox hasn't confirmed it.",
  emailBounced: "The email address is wrong or the inbox is full.",
  whatsAppFailed: "The number is wrong or isn't on WhatsApp.",
};

/** What the row's button says for each status, or a quiet note when there is none. */
const WHAT_TO_DO: Record<StatusKey, { label: string; button?: "dark" | "light" }> = {
  replied: { label: "Nothing to do" },
  read: { label: reviewLabel("reminder"), button: "light" },
  visited: { label: reviewLabel("reminder"), button: "light" },
  arrived: { label: reviewLabel("reminder"), button: "light" },
  reminded: { label: "Wait 7 days" },
  notSent: { label: reviewLabel("invite"), button: "dark" },
  sending: { label: "Nothing to do" },
  notArrived: { label: "Check the number", button: "light" },
  emailBounced: { label: "Fix the email", button: "light" },
  whatsAppFailed: { label: "Try email instead", button: "light" },
};

const LEGEND = [
  ["done", "Green tick: this step happened."],
  ["waiting", "Amber ring: we're waiting here."],
  ["notYet", "Grey ring: not yet."],
  ["failed", "Red cross: it failed here. The row says how to fix it."],
] as const;

/** Every status, what it means and what its button does, then the dots. Same as the Status key board. */
function StatusKeyContent() {
  return (
    <div className="flex flex-col gap-4 text-[#18181B]">
      <div className="flex flex-col gap-1">
        <h2 className="text-[18px] font-semibold">What each status means</h2>
        <p className="text-[13px] text-[#71717A]">
          Every guest shows one of these. The button on their row tells you what to do next.
        </p>
      </div>
      {GROUPS.map((group) => (
        <section key={group.tone} className="overflow-hidden rounded-[10px] border border-[#E4E4E7]">
          <h3 className="flex items-center justify-between border-b border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2 text-[12px]">
            <span className={cn("font-semibold tracking-[0.04em] uppercase", GROUP_TITLE[group.tone])}>
              {group.title}
            </span>
            <span className="text-[#71717A]">What to do</span>
          </h3>
          <ul>
            {group.rows.map((key) => (
              <li
                key={key}
                className="flex flex-col items-start gap-2 border-b border-[#F4F4F5] px-3.5 py-2.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
              >
                <div className="flex min-w-0 flex-col items-start gap-1">
                  <StatusPill status={{ key, tone: STATUS_TONE[key], label: STATUS_LABEL[key] }} />
                  <p className="text-[12.5px] text-[#71717A]">{MEANING[key]}</p>
                </div>
                <span
                  className={cn(
                    "shrink-0 text-[12.5px] whitespace-nowrap",
                    WHAT_TO_DO[key].button === "dark" &&
                      "rounded-md bg-[#18181B] px-2.5 py-1 font-medium text-[#FFFFFF]",
                    WHAT_TO_DO[key].button === "light" &&
                      "rounded-md border border-[#E4E4E7] px-2.5 py-1 font-medium text-[#18181B]",
                    !WHAT_TO_DO[key].button && "font-medium text-[#71717A]",
                  )}
                >
                  {WHAT_TO_DO[key].label}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="overflow-hidden rounded-[10px] border border-[#E4E4E7]">
        <h3 className="border-b border-[#E4E4E7] bg-[#FAFAFA] px-3.5 py-2 text-[12px] font-semibold tracking-[0.04em] uppercase">
          The 4 dots on each row
        </h3>
        <div className="flex flex-col gap-2 border-b border-[#F4F4F5] px-3.5 py-3">
          <LabelledDots dots={["done", "done", "waiting", "notYet"]} />
          <p className="text-[12.5px] text-[#3F3F46]">
            This guest got the message and it reached them. We're waiting for them to open it.
          </p>
        </div>
        <ul className="flex flex-col gap-2 px-3.5 py-3">
          {LEGEND.map(([state, text]) => (
            <li key={state} className="flex items-center gap-2 text-[12.5px] text-[#3F3F46]">
              <Dot state={state} />
              {text}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function ColourKey() {
  return (
    <Popover>
      <PopoverTrigger className="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-medium text-[#18181B] underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-[#A1A1AA]">
        <HugeiconsIcon icon={HelpCircleIcon} size={14} strokeWidth={1.6} aria-hidden />
        What do these colours mean?
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label="What each status means"
        className="w-[520px] max-w-[calc(100vw-32px)] bg-[#FFFFFF] p-4 text-[13px] ring-[#E4E4E7] sm:p-5"
      >
        <StatusKeyContent />
      </PopoverContent>
    </Popover>
  );
}
