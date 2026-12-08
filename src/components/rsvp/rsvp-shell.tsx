import type { ReactNode } from "react";

import { Link } from "@tanstack/react-router";

import type { RsvpEventKey } from "@/lib/rsvp-rules";

import { Monogram } from "@/components/wedding/monogram";
import { RSVP_EVENTS } from "@/lib/rsvp-rules";
import { cn } from "@/lib/utils";

import { EVENT_DATE } from "./event-chips";

/**
 * The paper every RSVP screen is printed on.
 *
 * The invitation feeling has to survive the form, so this carries the same tile
 * and monogram as the save-the-date rather than dropping the guest into a plain
 * white page the moment they are asked to do something.
 */
export function RsvpShell({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="relative flex min-h-svh w-full flex-col items-center overflow-clip bg-paper [background-image:url('/art/paper-tile.webp')] bg-[length:560px_428px] bg-repeat pt-10 pb-16 text-bark lg:pt-24 lg:pb-28">
      <OliveBranches />
      {aside ? (
        // On a laptop the invitation sits beside the form instead of above it, so the
        // page is not a thin strip down the middle of an empty sheet.
        <div className="relative w-full max-w-[430px] px-5 lg:grid lg:max-w-[1088px] lg:grid-cols-[minmax(0,368px)_560px] lg:justify-between lg:gap-16 lg:px-6">
          <div className="lg:sticky lg:top-24 lg:self-start">{aside}</div>
          <div className="mt-7 lg:mt-0">{children}</div>
        </div>
      ) : (
        <div className="relative w-full max-w-[430px] px-5">{children}</div>
      )}
    </div>
  );
}

/** The password page's branches, at the corners. Only where the margin can hold them, or they sit on the monogram. */
function OliveBranches() {
  return (
    <>
      <div
        aria-hidden
        className="lulo-sway pointer-events-none absolute -top-12 -left-14 hidden w-[150px] xl:block 2xl:w-[236px]"
        style={{ "--sway-duration": "13s" } as React.CSSProperties}
      >
        <img alt="" src="/art/olive-branch.webp" className="block w-full" />
      </div>
      <div
        aria-hidden
        className="lulo-sway pointer-events-none absolute -right-14 -bottom-12 hidden w-[150px] xl:block 2xl:w-[236px]"
        style={
          { "--sway-duration": "16s", "--sway-delay": "-4s", "--sway-origin": "bottom right" } as React.CSSProperties
        }
      >
        <img alt="" src="/art/olive-branch-flipped.webp" className="block w-full" />
      </div>
    </>
  );
}

/**
 * The invitation beside the form: who it is for, what to do, and the days they
 * are asked to. On a phone it is just the header; the day list only shows where
 * there is a second column to hold it.
 */
export function RsvpIntro({
  title,
  subtitle,
  events,
}: {
  title: string;
  subtitle: string;
  events: readonly RsvpEventKey[];
}) {
  return (
    <header className="flex flex-col items-center text-center lg:items-start lg:pt-6 lg:text-left">
      <Monogram className="w-[46px] text-ink lg:w-[58px]" />
      <p className="mt-3.5 font-script text-[30px] leading-9 text-ink lg:mt-6 lg:text-[60px] lg:leading-[68px]">
        {title}
      </p>
      <span aria-hidden className="mt-6 hidden h-px w-11 bg-amber lg:block" />
      <p className="mt-2 font-display text-[15px] leading-[22px] text-faded lg:mt-6 lg:text-[20px] lg:leading-[30px] lg:text-bark">
        {subtitle}
      </p>

      <div className="mt-10 hidden w-full flex-col gap-3.5 lg:flex">
        <p className="font-display text-[12px] leading-4 font-semibold tracking-[0.22em] text-faded">
          YOU ARE INVITED TO
        </p>
        <ul className="flex flex-col border-t border-rule">
          {RSVP_EVENTS.filter((event) => events.includes(event.key)).map((event) => (
            <li key={event.key} className="flex items-baseline justify-between border-b border-rule py-3">
              <span
                className={cn(
                  "font-script text-[28px] leading-[34px]",
                  event.key === "wedding" ? "text-ink" : "text-bark",
                )}
              >
                {event.label}
              </span>
              <span className="font-display text-[12px] leading-4 font-semibold tracking-[0.16em] text-faded uppercase">
                {EVENT_DATE[event.key]}
              </span>
            </li>
          ))}
        </ul>
        <p className="font-display text-[16px] leading-6 text-faded italic">
          Times, places and travel are on{" "}
          <Link to="/" hash="schedule" className="text-ink not-italic underline decoration-amber underline-offset-4">
            our home page
          </Link>
          .
        </p>
      </div>
    </header>
  );
}

/** Monogram, party name, and a line saying what this screen is for. */
export function RsvpHeader({ title, subtitle, script }: { title: string; subtitle?: string; script?: boolean }) {
  return (
    <header className="flex flex-col items-center text-center">
      <Monogram className="w-[46px] text-ink" />
      {script ? (
        <p className="mt-3.5 font-script text-[30px] leading-9 text-ink">{title}</p>
      ) : (
        <h1 className="mt-3.5 font-script text-[38px] leading-[44px] text-ink">{title}</h1>
      )}
      {subtitle ? <p className="mt-2 font-display text-[15px] leading-[22px] text-faded">{subtitle}</p> : null}
    </header>
  );
}

/** The framed reply card, drawn like the printed invitation: amber edge, a hairline inset. */
export function RsvpCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "mt-7 flex flex-col gap-3.5 border border-amber bg-[#FFFCF7] px-[26px] py-7 outline outline-1 -outline-offset-[6px] outline-rule",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Small caps label, the card's own title. */
export function CardLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn("font-display text-[12px] leading-4 font-semibold tracking-[0.22em] text-ink", className)}>
      {children}
    </p>
  );
}
