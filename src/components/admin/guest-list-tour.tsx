import { Dialog } from "@base-ui/react/dialog";
import { ArrowRight02Icon, Cancel01Icon, Compass01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useNavigate } from "@tanstack/react-router";
import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { GuestListSnapshot } from "@/components/admin/guest-list-table";
import type { TourName, TourSection, TourStep } from "@/components/admin/tour-steps";

import { SECTION_NAMES, TOURS } from "@/components/admin/tour-steps";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AnalyticsEvent, useAnalytics } from "@/lib/analytics";
import { cn } from "@/lib/utils";

const MARGIN = 16;
const GAP = 20;

function targetFor(name: string) {
  return document.querySelector<HTMLElement>(`[data-tour="${name}"]`);
}

/** Keep the highlight and card together, including when the table scrolls sideways. */
function useSpotlight(step: TourStep) {
  const [anchor, setAnchor] = useState<{ rect?: DOMRect; count?: number; empty: boolean }>({ empty: false });

  useLayoutEffect(() => {
    const table = targetFor("table");
    const scrollLeft = table?.scrollLeft;
    return () => {
      if (table && scrollLeft !== undefined) table.scrollLeft = scrollLeft;
    };
  }, []);

  useLayoutEffect(() => {
    let element: HTMLElement | null = null;
    const measure = () => {
      setAnchor({
        rect: element?.getBoundingClientRect(),
        count: Number(element?.dataset.tourCount) || undefined,
        empty: element !== null && element.dataset.tour !== step.target,
      });
    };
    const observer = new ResizeObserver(measure);
    function reveal() {
      element?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "instant" });
      measure();
    }

    // The guest rows, charts and messages can arrive after the route has changed.
    function locate() {
      const match = targetFor(step.target) ?? (step.empty ? targetFor(step.emptyTarget ?? "hint") : null);
      if (match === element) return;
      if (element) observer.unobserve(element);
      element = match;
      if (element) observer.observe(element);
      reveal();
    }

    targetFor(`tab-${step.section}`)?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "instant" });
    locate();
    if (!element) measure();
    const changes = new MutationObserver((records) => {
      locate();
      if (records.some((record) => record.target === element)) measure();
    });
    changes.observe(document.body, { childList: true, subtree: true, attributeFilter: ["data-tour-count"] });
    observer.observe(document.body);
    window.addEventListener("resize", reveal);
    window.addEventListener("scroll", measure, true);
    return () => {
      changes.disconnect();
      observer.disconnect();
      window.removeEventListener("resize", reveal);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step]);

  const { rect } = anchor;
  if (!rect || !rect.width) return null;
  const { innerHeight: height, innerWidth: width } = window;
  const center = rect.left + rect.width / 2;
  const cardWidth = Math.min(352, width - MARGIN * 2);
  const left = Math.max(MARGIN, Math.min(center - cardWidth / 2, width - MARGIN - cardWidth));
  const above = height - rect.bottom < 280 && rect.top > height - rect.bottom;
  const edge = (above ? height - rect.top : rect.bottom) + GAP;

  return {
    empty: anchor.empty,
    count: anchor.count,
    highlight: { left: rect.left - 5, top: rect.top - 5, width: rect.width + 10, height: rect.height + 10 },
    card: { left, width: cardWidth, [above ? "bottom" : "top"]: edge },
    arrow: { left: Math.max(20, Math.min(center - left, cardWidth - 20)), [above ? "bottom" : "top"]: -6 },
    maxHeight: height - edge - MARGIN,
  };
}

type Session = {
  origin: TourSection;
  name: TourName;
  index: number;
  table?: GuestListSnapshot;
};

function TourCard({ session, busy, onStep }: { session: Session; busy: boolean; onStep: (index: number) => void }) {
  const steps = TOURS[session.name];
  const current = session.index;
  const step = steps[current];
  const last = current === steps.length - 1;
  const next = useRef<HTMLButtonElement>(null);
  const position = useSpotlight(step);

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
        finalFocus={() => targetFor("launcher")}
        aria-busy={busy}
        data-tour-step={step.target}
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
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span className="text-primary">{SECTION_NAMES[step.section]}</span>
              <span aria-hidden>·</span>
              {current + 1} of {steps.length}
            </div>
            <Dialog.Close
              aria-label="Close tour"
              render={<Button size="icon-sm" variant="ghost" className="-my-2 -mr-2 text-muted-foreground" />}
            >
              <HugeiconsIcon icon={Cancel01Icon} aria-hidden />
            </Dialog.Close>
          </div>
          <div aria-hidden className="mb-4 flex gap-1">
            {steps.map((item, i) => (
              <span
                key={item.title}
                className={cn("h-1 flex-1 rounded-full", i <= current ? "bg-primary" : "bg-muted")}
              />
            ))}
          </div>
          <div aria-live="polite" aria-atomic="true">
            <Dialog.Title className="text-base font-semibold tracking-tight">
              <span className="sr-only">
                {SECTION_NAMES[step.section]}. Step {current + 1} of {steps.length}.{" "}
              </span>
              {step.title}
            </Dialog.Title>
            <Dialog.Description
              key={step.target}
              className="mt-1.5 text-sm leading-relaxed text-foreground/75 motion-safe:animate-in motion-safe:fade-in [&_strong]:font-semibold [&_strong]:text-foreground"
            >
              {position?.empty ? step.empty : typeof step.body === "function" ? step.body(position?.count) : step.body}
            </Dialog.Description>
          </div>
          <div className="mt-5 flex items-center gap-2">
            <Dialog.Close render={<Button variant="link" className="mr-auto px-0 text-muted-foreground" />}>
              {current === 0 ? "Skip tour" : "Pause"}
            </Dialog.Close>
            {current > 0 && (
              <Button variant="ghost" disabled={busy} onClick={() => onStep(current - 1)}>
                Back
              </Button>
            )}
            <Button ref={next} disabled={busy} onClick={() => onStep(current + 1)}>
              {last ? "Finish" : "Next"}
              {!last && <HugeiconsIcon icon={ArrowRight02Icon} data-icon="inline-end" aria-hidden />}
            </Button>
          </div>
        </div>
      </Dialog.Popup>
    </>
  );
}

type TourControls = {
  table?: GuestListSnapshot;
  restored?: () => void;
  resume: (name: TourName) => number;
  start: (session: Session, automatic?: boolean) => void;
};

const TourContext = createContext<TourControls | null>(null);

export function useTourTable() {
  const controls = useContext(TourContext);
  // The table initializes even while rows are loading or the launcher is hidden.
  // Release the snapshot before a tab change can inherit the tour's selection state.
  useLayoutEffect(() => {
    controls?.restored?.();
  }, [controls]);
  return controls?.table;
}

function readStep(key: string, name: TourName) {
  try {
    const index = Number(localStorage.getItem(`${key}.${name}`));
    return Number.isInteger(index) && index > 0 && index < TOURS[name].length ? index : 0;
  } catch {
    return 0;
  }
}

/** Lives above the router outlet so the same dialog stays open between pages. */
export function AdminTourProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const key = `admin.guestListTour.${userId}`;
  const navigate = useNavigate();
  const { capture } = useAnalytics();
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  // Router navigation can resolve before React mounts the returning guest list.
  const [restoring, setRestoring] = useState<GuestListSnapshot>();
  const offered = useRef(false);
  const progress = useRef(new Map<TourName, number>());
  const transitionId = useRef(0);

  useEffect(() => {
    // The tour uses replaceState. Browser Back or Forward leaves the tour for
    // a page the user chose, even if a step is still waiting for navigation.
    const leaveTour = () => {
      transitionId.current++;
      setSession(null);
      setRestoring(undefined);
      setBusy(false);
    };
    window.addEventListener("popstate", leaveTour);
    return () => window.removeEventListener("popstate", leaveTour);
  }, []);

  function remember(name: TourName, index: number) {
    progress.current.set(name, index);
    try {
      localStorage.setItem(key, "1");
      localStorage.setItem(`${key}.${name}`, String(index));
    } catch {
      // The in-memory bookmark still works when browser storage is disabled.
    }
  }

  function go(section: TourSection) {
    const options = { replace: true, resetScroll: false };
    if (section === "dashboard") return navigate({ ...options, to: "/admin/dashboard" });
    if (section === "messages") return navigate({ ...options, to: "/admin/messages", search: {} });
    if (section === "conversation") return;
    return navigate({ ...options, to: "/admin", search: { tab: section === "all" ? undefined : section } });
  }

  async function changeSection(section: TourSection) {
    const id = ++transitionId.current;
    setBusy(true);
    try {
      await go(section);
      return id === transitionId.current;
    } catch {
      if (id === transitionId.current) {
        toast.error("Couldn’t open that page. You can resume the tour later.");
        setSession(null);
        setRestoring(undefined);
      }
      return false;
    } finally {
      if (id === transitionId.current) setBusy(false);
    }
  }

  async function move(next: Session) {
    if (busy) return;
    const from = session ? TOURS[session.name][session.index].section : next.origin;
    const to = TOURS[next.name][next.index].section;
    if (!session) setSession(next);
    if (from !== to && !(await changeSection(to))) return;
    setSession(next);
    remember(next.name, next.index);
  }

  function closeTour(completed = false) {
    if (!session) return;
    // Close immediately. A return trip supersedes any navigation still in flight,
    // even when the last visible card was on the original tab.
    setSession(null);
    if (session.name === "full") setRestoring(session.table);
    if (busy || TOURS[session.name][session.index].section !== session.origin) {
      void changeSection(session.origin);
    }
    remember(session.name, completed ? 0 : session.index);
    capture(AnalyticsEvent.guestListTourClosed, { completed, tour: session.name, step: session.index + 1 });
  }

  function start(next: Session, automatic = false) {
    if (session || busy) return;
    if (automatic) {
      if (offered.current) return;
      offered.current = true;
      try {
        if (localStorage.getItem(key) === "1") return;
      } catch {
        // Offer once per visit.
      }
    }
    offered.current = true;
    void move(next);
  }

  return (
    <TourContext.Provider
      value={{
        table: session?.name === "full" ? session.table : restoring,
        restored: restoring && !busy ? () => setRestoring(undefined) : undefined,
        resume: (name) => progress.current.get(name) ?? readStep(key, name),
        start,
      }}
    >
      {children}
      <Dialog.Root
        open={session !== null}
        onOpenChange={(open) => {
          if (!open) closeTour();
        }}
      >
        <Dialog.Portal>
          {session && (
            <TourCard
              session={session}
              busy={busy}
              onStep={(index) => {
                if (index === TOURS[session.name].length) closeTour(true);
                else void move({ ...session, index });
              }}
            />
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </TourContext.Provider>
  );
}

export function TourLauncher({ section, table }: { section: TourSection; table?: GuestListSnapshot }) {
  const controls = useContext(TourContext);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (section === "all") controls?.start({ origin: section, name: "full", index: 0, table }, true);
  }, [controls, section, table]);

  if (!controls) return null;
  // Stay inside an open thread. Navigating away would discard an unsent draft.
  const options: TourName[] = section === "conversation" ? [section] : [section, "full"];
  return (
    <DropdownMenu open={menu} onOpenChange={setMenu}>
      <DropdownMenuTrigger
        data-tour="launcher"
        className="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-medium whitespace-nowrap text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
      >
        <HugeiconsIcon icon={Compass01Icon} size={15} strokeWidth={1.6} aria-hidden />
        Take a tour
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64 bg-popover">
        {menu &&
          options.map((name) => {
            const index = controls.resume(name);
            const title = name === "full" ? "Full tour" : SECTION_NAMES[name];
            const start = (at: number) => controls.start({ origin: section, name, index: at, table });
            return (
              <div key={name} className="border-b border-border p-1 last:border-none">
                <DropdownMenuItem className="flex items-center justify-between gap-2" onClick={() => start(index)}>
                  <span>{index ? `Resume · ${title}` : title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {index ? `${index + 1} of ${TOURS[name].length}` : `${TOURS[name].length} steps`}
                  </span>
                </DropdownMenuItem>
                {index > 0 && (
                  <DropdownMenuItem className="text-xs text-muted-foreground" onClick={() => start(0)}>
                    Restart {title}
                  </DropdownMenuItem>
                )}
              </div>
            );
          })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
