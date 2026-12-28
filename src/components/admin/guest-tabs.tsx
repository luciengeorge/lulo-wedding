import type { ReactNode } from "react";

import { Tabs } from "@base-ui/react/tabs";
import { Alert02Icon, Clock01Icon, SentIcon, Tick02Icon, ViewIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

import type { AdminTab } from "@/lib/schemas/admin-search";

import { reviewLabel } from "@/lib/party-labels";
import { cn } from "@/lib/utils";

/**
 * The guest list's stages as tabs, the table below as their one panel. Base UI
 * Tabs, so a screen reader hears "Waiting for a reply, 27, tab 2 of 5" and the
 * arrow keys move between them. Cards on a wide screen, chips that scroll
 * sideways on a phone.
 */

export const TAB_ORDER: readonly AdminTab[] = ["needInviting", "waiting", "problems", "replied", "all"];

const TAB: Record<
  AdminTab,
  { label: string; hint: string; dot: string; selected: string; hintTone?: string; alarm?: boolean }
> = {
  needInviting: { label: "Need inviting", hint: "Nothing sent yet", dot: "bg-[#A1A1AA]", selected: "bg-[#FAFAFA]" },
  waiting: {
    label: "Waiting for a reply",
    hint: "Invited, no answer yet",
    dot: "bg-[#D97706]",
    selected: "bg-[#FFFBEB]",
    hintTone: "text-[#B45309]",
  },
  problems: {
    label: "Problems",
    hint: "Didn't arrive, needs a fix",
    dot: "bg-[#E11D48]",
    selected: "bg-[#FFF1F2]",
    alarm: true,
  },
  replied: { label: "Replied", hint: "Done, nothing to do", dot: "bg-[#16A34A]", selected: "bg-[#F0FDF4]" },
  all: { label: "Everyone", hint: "The whole list", dot: "border-[1.5px] border-[#A1A1AA]", selected: "bg-[#FAFAFA]" },
};

export function GuestTabs({
  value,
  counts,
  onChange,
  children,
}: {
  value: AdminTab;
  counts: Record<AdminTab, number> | undefined;
  onChange: (tab: AdminTab) => void;
  children: ReactNode;
}) {
  return (
    <Tabs.Root value={value} onValueChange={(next) => onChange(next as AdminTab)} className="flex flex-col gap-3">
      <Tabs.List
        data-tour="tabs"
        aria-label="Guests by stage"
        className="-mx-4 flex [scrollbar-width:none] gap-2 overflow-x-auto px-4 md:mx-0 md:grid md:grid-cols-5 md:gap-2.5 md:overflow-visible md:px-0"
      >
        {TAB_ORDER.map((tab) => {
          const info = TAB[tab];
          const count = counts?.[tab];
          const selected = tab === value;
          const alarm = info.alarm && (count ?? 0) > 0;
          return (
            <Tabs.Tab
              data-tour={`tab-${tab}`}
              key={tab}
              value={tab}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-full border px-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#A1A1AA] focus-visible:ring-offset-1",
                "h-[34px] md:h-auto md:flex-col md:items-start md:rounded-[10px] md:px-4 md:py-3.5",
                selected
                  ? cn("border-[1.5px] border-[#18181B] md:border-2", info.selected)
                  : cn("bg-[#FFFFFF] hover:bg-[#FAFAFA]", alarm ? "border-[#FECDD3]" : "border-[#E4E4E7]"),
              )}
            >
              <span className="flex items-center gap-2">
                <span
                  aria-hidden
                  className={cn("size-[7px] shrink-0 rounded-full md:size-2 md:rounded-sm", info.dot)}
                />
                <span
                  className={cn(
                    "text-[13.5px] whitespace-nowrap text-[#18181B] md:text-[13px] md:leading-[18px]",
                    selected ? "font-semibold" : "font-medium md:text-[#3F3F46]",
                  )}
                >
                  {info.label}
                </span>
              </span>
              <span
                className={cn(
                  "text-[13.5px] md:text-[26px] md:leading-[30px] md:font-semibold md:text-[#18181B]",
                  alarm ? "font-semibold text-[#BE123C] md:text-[#BE123C]" : "text-[#71717A]",
                  selected && !alarm && info.hintTone && "font-semibold text-[#B45309]",
                )}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {count ?? "–"}
              </span>
              <span
                className={cn(
                  "hidden text-[12px] md:block",
                  selected && info.hintTone ? info.hintTone : "text-[#71717A]",
                )}
              >
                {info.hint}
              </span>
            </Tabs.Tab>
          );
        })}
      </Tabs.List>
      {/* One panel for every tab: the same table, filtered to the tab. */}
      <Tabs.Panel value={value} className="flex flex-col gap-3 outline-none">
        {children}
      </Tabs.Panel>
    </Tabs.Root>
  );
}

const these = (count: number) => (count === 1 ? "This one" : `These ${count}`);

type Hint = { title: string; body: string; action?: "invite" | "reminder" };

function hintFor(tab: AdminTab, count: number): Hint | null {
  switch (tab) {
    case "needInviting":
      return count === 0
        ? { title: "Everyone here has an invitation.", body: "Nothing to send." }
        : {
            title: `${these(count)} ${count === 1 ? "hasn't" : "haven't"} had an invitation yet.`,
            body: "See who gets an invitation by WhatsApp or email. Hold the send button to confirm.",
            action: "invite",
          };
    case "waiting":
      return count === 0
        ? { title: "Nobody here is waiting on a reply.", body: "Everyone invited has answered." }
        : {
            title: `${these(count)} got the invitation but ${count === 1 ? "hasn't" : "haven't"} said yes or no.`,
            body: "Review the list before sending. We skip anyone reminded in the last 7 days by default.",
            action: "reminder",
          };
    case "problems":
      return count === 0
        ? { title: "No problems.", body: "Every invitation sent so far got through." }
        : {
            title: `${count === 1 ? "This invitation" : `These ${count} invitations`} didn't arrive.`,
            body: "Each row says what to fix. Check the number or the email, then send again.",
          };
    case "replied":
      return count === 0
        ? { title: "Nobody here has replied yet.", body: "Replies show up here by themselves." }
        : { title: `${count} replied. Nothing to do here.`, body: "Who's coming is on the Dashboard." };
    default:
      return null;
  }
}

const HINT_TONE: Record<Exclude<AdminTab, "all">, { box: string; body: string; icon: string }> = {
  needInviting: { box: "border-[#E4E4E7] bg-[#FAFAFA]", body: "text-[#52525B]", icon: "text-[#52525B]" },
  waiting: { box: "border-[#FDE68A] bg-[#FFFBEB]", body: "text-[#78350F]", icon: "text-[#B45309]" },
  problems: { box: "border-[#FECDD3] bg-[#FFF1F2]", body: "text-[#9F1239]", icon: "text-[#BE123C]" },
  replied: { box: "border-[#BBF7D0] bg-[#F0FDF4]", body: "text-[#166534]", icon: "text-[#15803D]" },
};

const HINT_ICON = { needInviting: SentIcon, waiting: Clock01Icon, problems: Alert02Icon, replied: Tick02Icon };

/** What the picked tab holds and what to do about it, with the tab's one primary button. */
export function TabHint({
  tab,
  count,
  onSend,
}: {
  tab: AdminTab;
  count: number;
  onSend: (kind: "invite" | "reminder") => void;
}) {
  const hint = hintFor(tab, count);
  if (tab === "all" || !hint) return null;
  const tone = HINT_TONE[tab];

  return (
    <div
      data-tour="hint"
      role="note"
      className={cn(
        "flex flex-col gap-3 rounded-[10px] border px-4 py-3.5 md:flex-row md:items-center md:justify-between md:gap-6",
        tone.box,
      )}
    >
      <div className="flex items-start gap-2.5">
        <HugeiconsIcon
          icon={HINT_ICON[tab]}
          size={18}
          strokeWidth={1.5}
          aria-hidden
          className={cn("mt-px hidden shrink-0 md:block", tone.icon)}
        />
        <div className="flex flex-col gap-0.5">
          <p className="text-[13.5px] leading-[19px] font-semibold text-[#18181B]">{hint.title}</p>
          <p className={cn("text-[13px] leading-[18px]", tone.body)}>{hint.body}</p>
        </div>
      </div>
      {hint.action ? (
        <button
          type="button"
          aria-haspopup="dialog"
          data-tour={`review-${hint.action}`}
          data-tour-count={count}
          onClick={() => onSend(hint.action === "reminder" ? "reminder" : "invite")}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#18181B] px-4 text-[15px] font-medium text-[#FFFFFF] outline-none hover:bg-[#18181B]/90 focus-visible:ring-2 focus-visible:ring-[#A1A1AA] focus-visible:ring-offset-1 md:h-[38px] md:text-[13.5px]"
        >
          <HugeiconsIcon icon={ViewIcon} size={15} strokeWidth={1.6} aria-hidden />
          {reviewLabel(hint.action, count)} for {count}
        </button>
      ) : null}
    </div>
  );
}
