import { useId, useState } from "react";

import type { EventFlags } from "@/lib/rsvp-rules";

import { RSVP_EVENTS } from "@/lib/rsvp-rules";
import { cn } from "@/lib/utils";

import { EventChips, TICK_CLASS } from "./event-chips";
import { FieldError, LINE_FIELD_CLASS, TextField } from "./fields";
import { CardLabel } from "./rsvp-shell";

export type GuestDraft = {
  guestId?: string;
  firstName: string;
  lastName: string;
  dietaryNotes: string;
  isPlusOne: boolean;
  attending: Partial<Record<keyof EventFlags, boolean>>;
  /** Which events this one person is asked about. A card never shows any other. */
  invitedTo: EventFlags;
  /** Named by the couple: the card stays, and can only be marked not coming. */
  addedByCouple: boolean;
  /** Set by the "cannot make it" tick on a card that already has a name. */
  notComing: boolean;
};

/** A seat the couple did not name, asked about the party's own events. */
export function emptyGuest(invitedTo: EventFlags, isPlusOne = false): GuestDraft {
  return {
    firstName: "",
    lastName: "",
    dietaryNotes: "",
    isPlusOne,
    attending: {},
    invitedTo,
    addedByCouple: false,
    notComing: false,
  };
}

/**
 * One seat on the invitation: a section of the reply card, divided from the next
 * by a hairline.
 *
 * The same section serves an adult, a child and a plus one, so a family of five is
 * five identical decisions rather than five different forms. Someone already on
 * the list shows as their name, not as fields to type it into again.
 *
 * `heading` puts a title above the seat, named or not ("YOUR PLUS ONE"); without
 * one, a named seat is titled by its name and an unnamed one by `label`.
 */
export function GuestCard({
  guest,
  index,
  label,
  heading,
  errors,
  disabled,
  onChange,
  onRemove,
}: {
  guest: GuestDraft;
  index: number;
  label: string;
  heading?: string;
  errors: Record<string, string>;
  disabled?: boolean;
  onChange: (next: GuestDraft) => void;
  onRemove?: () => void;
}) {
  const id = useId();
  const [showNote, setShowNote] = useState(guest.dietaryNotes !== "");

  const set = <K extends keyof GuestDraft>(key: K, value: GuestDraft[K]) => onChange({ ...guest, [key]: value });
  const events = RSVP_EVENTS.filter((event) => guest.invitedTo[event.key]).map((event) => event.key);
  const name = guest.firstName.trim() || `Guest ${index + 1}`;
  const named = Boolean(guest.guestId) && guest.firstName.trim() !== "";

  const fullName = (
    <p className={cn("font-display text-[22px] leading-7", guest.notComing ? "text-[#8A7461]" : "text-bark")}>
      {guest.firstName} {guest.lastName}
      {guest.isPlusOne ? <span className="text-[16px] text-faded italic">, plus one</span> : null}
    </p>
  );

  const remove = onRemove ? (
    <button
      type="button"
      onClick={onRemove}
      disabled={disabled}
      className="shrink-0 font-display text-[15px] text-faded italic underline decoration-faded/40 underline-offset-4 hover:text-ink"
    >
      Remove
    </button>
  ) : null;

  const cantMakeIt = named ? (
    <label
      className={cn(
        "flex shrink-0 cursor-pointer items-center gap-2 font-display text-[15px] italic",
        guest.notComing ? "text-ink" : "text-faded",
      )}
    >
      Can't make it
      <input
        type="checkbox"
        aria-label={`${name} can't make it`}
        checked={guest.notComing}
        disabled={disabled}
        onChange={(event) => set("notComing", event.target.checked)}
        className={cn(TICK_CLASS, "size-4")}
      />
    </label>
  ) : null;

  return (
    <fieldset className="flex min-w-0 flex-col gap-[18px] py-7 first:pt-0 last:pb-0">
      <legend className="sr-only">{named ? name : label}</legend>

      <div className="flex min-h-7 items-center justify-between gap-3">
        {heading || !named ? <CardLabel>{heading ?? label}</CardLabel> : fullName}
        {/* One action fits beside the title: Remove when there is one, otherwise "can't make it". */}
        {remove ?? cantMakeIt}
      </div>
      {heading && named ? fullName : null}
      {remove && cantMakeIt ? <div className="-mt-2 self-end">{cantMakeIt}</div> : null}

      {named ? null : (
        <div className="flex gap-4">
          <TextField
            id={`${id}-first`}
            label={`First name, guest ${index + 1}`}
            placeholder="First name"
            autoComplete="off"
            value={guest.firstName}
            disabled={disabled}
            invalid={Boolean(errors.firstName)}
            onChange={(value) => set("firstName", value)}
          />
          <TextField
            id={`${id}-last`}
            label={`Last name, guest ${index + 1}`}
            placeholder="Last name"
            autoComplete="off"
            value={guest.lastName}
            disabled={disabled}
            onChange={(value) => set("lastName", value)}
          />
        </div>
      )}
      {errors.firstName ? <FieldError>{errors.firstName}</FieldError> : null}

      {guest.notComing ? null : (
        <GuestDetails
          id={id}
          guest={guest}
          index={index}
          events={events}
          errors={errors}
          disabled={disabled}
          showNote={showNote}
          onShowNote={() => setShowNote(true)}
          onChange={onChange}
        />
      )}
    </fieldset>
  );
}

/** Everything below the name, which a guest marked not coming does not need. */
function GuestDetails({
  id,
  guest,
  index,
  events,
  errors,
  disabled,
  showNote,
  onShowNote,
  onChange,
}: {
  id: string;
  guest: GuestDraft;
  index: number;
  events: readonly (keyof EventFlags)[];
  errors: Record<string, string>;
  disabled?: boolean;
  showNote: boolean;
  onShowNote: () => void;
  onChange: (next: GuestDraft) => void;
}) {
  const set = <K extends keyof GuestDraft>(key: K, value: GuestDraft[K]) => onChange({ ...guest, [key]: value });

  return (
    <>
      <EventChips
        events={events}
        value={guest.attending}
        disabled={disabled}
        invalid={Boolean(errors.attending)}
        legend={`Which days ${guest.firstName.trim() || `guest ${index + 1}`} is coming to`}
        onChange={(event, next) => set("attending", { ...guest.attending, [event]: next })}
      />
      {errors.attending ? <FieldError>{errors.attending}</FieldError> : null}

      {showNote ? (
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={`${id}-diet`}
            className="font-display text-[12px] leading-4 font-semibold tracking-[0.22em] text-faded uppercase"
          >
            Anything we should know
          </label>
          <textarea
            id={`${id}-diet`}
            rows={2}
            value={guest.dietaryNotes}
            disabled={disabled}
            placeholder="Allergies, access, anything at all."
            onChange={(event) => set("dietaryNotes", event.target.value)}
            className={cn(LINE_FIELD_CLASS, "field-sizing-content min-h-10 resize-none py-2 leading-6")}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={onShowNote}
          disabled={disabled}
          className="self-start font-display text-[15px] text-ink italic underline decoration-ink/0 underline-offset-4 transition-colors hover:decoration-ink/60"
        >
          + Add a dietary note
        </button>
      )}
    </>
  );
}
