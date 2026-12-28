import type { RsvpEventKey } from "@/lib/rsvp-rules";

import { RSVP_EVENTS } from "@/lib/rsvp-rules";
import { cn } from "@/lib/utils";

/** Fixed even though the venues and times are not settled yet. */
export const EVENT_DATE: Record<RsvpEventKey, string> = {
  preWedding: "Thu 15 July",
  wedding: "Sat 17 July",
  brunch: "Sun 18 July",
};

/** A square to tick, as on a printed reply card. Ticked fills with ink (see `.lulo-tick`). */
export const TICK_CLASS =
  "lulo-tick size-5 shrink-0 cursor-pointer appearance-none rounded-[2px] border border-[#BFA888] bg-white transition-colors checked:border-ink checked:bg-ink focus-visible:ring-2 focus-visible:ring-ink/25 focus-visible:ring-offset-2 focus-visible:ring-offset-[#FFFCF7] focus-visible:outline-none aria-invalid:border-ink disabled:cursor-not-allowed";

/**
 * Which days this guest is coming to, one line per day with its date.
 *
 * Only the events the party was actually invited to are rendered. A party never
 * sees a line for an event they are not asked to, so nobody has to wonder whether
 * a greyed-out "Pre-wedding" means they were left off it.
 *
 * Real checkboxes: this is a multi-select, screen readers should say so, and the
 * whole thing has to work before JavaScript has hydrated. The date is hidden from
 * the accessible name, so each box is still just "Wedding".
 */
export function EventChips({
  events,
  value,
  onChange,
  legend,
  disabled,
  invalid,
}: {
  events: readonly RsvpEventKey[];
  value: Partial<Record<RsvpEventKey, boolean>>;
  onChange: (event: RsvpEventKey, next: boolean) => void;
  legend: string;
  disabled?: boolean;
  invalid?: boolean;
}) {
  return (
    <fieldset disabled={disabled}>
      <legend className="sr-only">{legend}</legend>

      <div className="flex flex-col divide-y divide-[#EFE4D3] border-y border-[#EFE4D3]">
        {RSVP_EVENTS.filter((event) => events.includes(event.key)).map((event) => {
          const checked = value[event.key] === true;
          return (
            <label key={event.key} className="flex h-[46px] cursor-pointer items-center gap-3.5">
              <input
                type="checkbox"
                className={TICK_CLASS}
                checked={checked}
                aria-invalid={invalid || undefined}
                onChange={(e) => onChange(event.key, e.target.checked)}
              />
              <span className={cn("grow font-display text-[18px] leading-6", checked ? "text-ink" : "text-bark")}>
                {event.label}
              </span>
              <span
                aria-hidden
                className="font-display text-[12px] leading-4 font-semibold tracking-[0.16em] text-faded uppercase"
              >
                {EVENT_DATE[event.key]}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
