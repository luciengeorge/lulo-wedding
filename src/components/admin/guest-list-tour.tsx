import { Dialog } from "@base-ui/react/dialog";
import { ArrowRight02Icon, Cancel01Icon, Compass01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { AnalyticsEvent, useAnalytics } from "@/lib/analytics";
import { reviewLabel } from "@/lib/party-labels";
import { cn } from "@/lib/utils";

const STEPS = [
  {
    target: "add",
    title: "Welcome to your guest list",
    body: (
      <>
        A party is one person, a couple or a family sharing an invitation. Choose <strong>Add party</strong> to enter
        their details or use the three-dot menu to <strong>Import CSV</strong>.
      </>
    ),
  },
  {
    target: "tabs",
    title: "See who needs an invitation",
    body: (
      <>
        Start with <strong>Need inviting</strong> to see who hasn’t been invited yet. Switch to{" "}
        <strong>Waiting for a reply</strong> to see who might need a reminder.
      </>
    ),
  },
  {
    target: "search",
    title: "Find a guest",
    body: (
      <>
        Type a first name or surname to search the current tab. If someone’s missing, switch to{" "}
        <strong>Everyone</strong> and clear any filters.
      </>
    ),
  },
  {
    target: "action",
    title: "Invite one party",
    body: (
      <>
        Look here for the next step, like adding a phone number. Choose <strong>{reviewLabel("invite")}</strong> to see
        who’ll get the message and how. Nothing goes out yet.
      </>
    ),
    needsRow: true,
  },
  {
    target: "progress",
    title: "Follow an invitation",
    body: (
      <>
        The dots update automatically from <strong>Sent</strong> to <strong>Arrived</strong>, <strong>Seen</strong> and{" "}
        <strong>Replied</strong>. A red cross means delivery failed. Check <strong>Problems</strong> to see what to fix.
      </>
    ),
    needsRow: true,
  },
  {
    target: "select",
    title: "Invite several parties at once",
    body: (
      <>
        Tick the box beside each party. Use the bar at the bottom to review invitations or reminders. Check the
        recipients, then hold the send button for two seconds.
      </>
    ),
    needsRow: true,
  },
  {
    target: "colours",
    title: "Track replies as they come in",
    body: (
      <>
        Once you’ve sent an invitation, its status updates automatically. Open{" "}
        <strong>What do these colours mean?</strong> for an example of each status and what to do next.
      </>
    ),
    emptyOnly: true,
  },
  {
    target: "navigation",
    title: "Check replies and messages",
    body: (
      <>
        Open <strong>Dashboard</strong> for headcounts by event and <strong>Messages</strong> for WhatsApp
        conversations. To see this guide again, choose <strong>Take a tour</strong> on the guest list.
      </>
    ),
  },
];

const MARGIN = 16;
const GAP = 20;

function targetFor(name: string) {
  return document.querySelector<HTMLElement>(`[data-tour="${name}"]`);
}

/** Keep the highlight and card together, including when the table scrolls sideways. */
function useSpotlight(target: string) {
  const [rect, setRect] = useState<DOMRect | null>(null);

  useLayoutEffect(() => {
    const table = targetFor("table");
    const scrollLeft = table?.scrollLeft;
    return () => {
      if (table && scrollLeft !== undefined) table.scrollLeft = scrollLeft;
    };
  }, []);

  useLayoutEffect(() => {
    function measure() {
      setRect(targetFor(target)?.getBoundingClientRect() ?? null);
    }

    function reveal() {
      const element = targetFor(target);
      element?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "instant" });
      measure();
    }

    reveal();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    const element = targetFor(target);
    if (element) observer.observe(element);
    window.addEventListener("resize", reveal);
    window.addEventListener("scroll", measure, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", reveal);
      window.removeEventListener("scroll", measure, true);
    };
  }, [target]);

  if (!rect || !rect.width) return null;
  const { innerHeight: height, innerWidth: width } = window;
  const center = rect.left + rect.width / 2;
  const cardWidth = Math.min(352, width - MARGIN * 2);
  const left = Math.max(MARGIN, Math.min(center - cardWidth / 2, width - MARGIN - cardWidth));
  const above = height - rect.bottom < 280 && rect.top > height - rect.bottom;
  const edge = (above ? height - rect.top : rect.bottom) + GAP;

  return {
    highlight: { left: rect.left - 5, top: rect.top - 5, width: rect.width + 10, height: rect.height + 10 },
    card: { left, width: cardWidth, [above ? "bottom" : "top"]: edge },
    arrow: { left: Math.max(20, Math.min(center - left, cardWidth - 20)), [above ? "bottom" : "top"]: -6 },
    maxHeight: height - edge - MARGIN,
  };
}

function TourCard({ hasRows, onFinish }: { hasRows: boolean; onFinish: () => void }) {
  const [index, setIndex] = useState(0);
  const steps = STEPS.filter((step) => (hasRows ? !step.emptyOnly : !step.needsRow));
  const current = Math.min(index, steps.length - 1);
  const step = steps[current];
  const last = current === steps.length - 1;
  const next = useRef<HTMLButtonElement>(null);
  const position = useSpotlight(step.target);

  return (
    <>
      <Dialog.Backdrop className={cn("fixed inset-0 z-50 overflow-hidden", !position && "bg-foreground/40")}>
        {position && (
          <div
            aria-hidden
            style={position.highlight}
            className="pointer-events-none absolute rounded-xl shadow-[0_0_0_100vmax] ring-2 shadow-foreground/45 ring-background"
          />
        )}
      </Dialog.Backdrop>
      <Dialog.Popup
        initialFocus={next}
        style={position?.card}
        className={cn(
          "fixed z-50 rounded-2xl bg-popover text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none",
          !position && "top-1/2 left-1/2 w-[min(22rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2",
        )}
      >
        {position && (
          <span aria-hidden style={position.arrow} className="absolute size-3 -translate-x-1/2 rotate-45 bg-popover" />
        )}
        <div
          style={{ maxHeight: position?.maxHeight }}
          className="relative max-h-[90dvh] overflow-y-auto rounded-2xl p-5"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span aria-hidden className="flex gap-1">
                {steps.map(({ target }, i) => (
                  <span key={target} className={cn("h-1 w-3 rounded-full", i <= current ? "bg-primary" : "bg-muted")} />
                ))}
              </span>
              {current + 1} of {steps.length}
            </div>
            <Dialog.Close
              aria-label="Close tour"
              render={<Button size="icon-sm" variant="ghost" className="-my-2 -mr-2 text-muted-foreground" />}
            >
              <HugeiconsIcon icon={Cancel01Icon} aria-hidden />
            </Dialog.Close>
          </div>
          <div aria-live="polite" aria-atomic="true">
            <Dialog.Title className="text-base font-semibold tracking-tight">
              <span className="sr-only">
                Step {current + 1} of {steps.length}.{" "}
              </span>
              {step.title}
            </Dialog.Title>
            <Dialog.Description
              key={step.target}
              className="mt-1.5 text-sm leading-relaxed text-foreground/75 motion-safe:animate-in motion-safe:fade-in [&_strong]:font-semibold [&_strong]:text-foreground"
            >
              {step.body}
            </Dialog.Description>
          </div>
          <div className="mt-5 flex items-center gap-2">
            <Dialog.Close render={<Button variant="link" className="mr-auto px-0 text-muted-foreground" />}>
              Skip tour
            </Dialog.Close>
            {current > 0 && (
              <Button variant="ghost" onClick={() => setIndex(current - 1)}>
                Back
              </Button>
            )}
            <Button ref={next} onClick={() => (last ? onFinish() : setIndex(current + 1))}>
              {last ? "Finish" : "Next"}
              {!last && <HugeiconsIcon icon={ArrowRight02Icon} data-icon="inline-end" aria-hidden />}
            </Button>
          </div>
        </div>
      </Dialog.Popup>
    </>
  );
}

export function GuestListTour({
  userId,
  hasRows,
  autoStart = true,
}: {
  userId: string;
  hasRows: boolean;
  autoStart?: boolean;
}) {
  const key = `admin.guestListTour.${userId}`;
  const { capture } = useAnalytics();
  // Mounted once the guest list has loaded, keyed by the signed-in admin.
  const [open, setOpen] = useState(() => {
    if (!autoStart || typeof window === "undefined") return false;
    try {
      return localStorage.getItem(key) !== "1";
    } catch {
      return true;
    }
  });

  function close(completed: boolean) {
    setOpen(false);
    try {
      localStorage.setItem(key, "1");
    } catch {
      // The tour still closes if browser storage is blocked.
    }
    capture(AnalyticsEvent.guestListTourClosed, { completed });
  }

  return (
    <Dialog.Root open={open} onOpenChange={(value) => (value ? setOpen(true) : close(false))}>
      <Dialog.Trigger className="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-medium whitespace-nowrap text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
        <HugeiconsIcon icon={Compass01Icon} size={15} strokeWidth={1.6} aria-hidden />
        Take a tour
      </Dialog.Trigger>
      <Dialog.Portal>
        <TourCard hasRows={hasRows} onFinish={() => close(true)} />
      </Dialog.Portal>
    </Dialog.Root>
  );
}
