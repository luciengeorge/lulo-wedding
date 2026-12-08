import {
  ArrowDown01Icon,
  Cancel01Icon,
  MoreHorizontalIcon,
  Notification01Icon,
  SentIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useForm } from "@tanstack/react-form";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import type { PartyBulkFields } from "@/../convex/admin";
import type { GuestListTableInstance } from "@/components/admin/guest-list-table";
import type { PartyRow } from "@/components/admin/party-row";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { convexErrorMessage } from "@/lib/convex-error";
import { runBulkChunks } from "@/lib/party-bulk";
import { INVITE_EVENTS, LINK_LABEL, WAVE_LABEL, WHO_LONG_LABEL } from "@/lib/party-labels";
import { cn } from "@/lib/utils";

type PartyId = PartyRow["_id"];
type BulkActionsBarProps = {
  table: GuestListTableInstance;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  updateParties: (args: {
    partyIds: PartyId[];
    fields: PartyBulkFields;
  }) => Promise<{ updated: number; unchanged: number; missing: number }>;
  deleteParties: (args: {
    partyIds: PartyId[];
  }) => Promise<{ deletedParties: number; deletedGuests: number; missing: number }>;
  markWhatsApp: (args: { partyIds: PartyId[] }) => Promise<{ marked: number; alreadyMarked: number; missing: number }>;
  unmarkWhatsApp: (args: { partyIds: PartyId[] }) => Promise<{ unmarked: number }>;
  /** What the bar's send button offers: a reminder on the Waiting tab, else the invitation. */
  sendKind: "invite" | "reminder";
  /** Opens the composer for the selection. */
  onSend: (parties: PartyRow[]) => void;
};

const CONTROL_CLASS =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-[12.5px] text-[#52525B] outline-none hover:bg-[#F4F4F5] focus-visible:ring-2 focus-visible:ring-[#A1A1AA] disabled:pointer-events-none disabled:opacity-50";
const DELETE_CLASS = "border-[#FECDD3] text-[#9F1239] hover:bg-[#FFF1F2]";
const BAR_BUTTON_CLASS =
  "inline-flex h-[34px] shrink-0 items-center justify-center gap-1.5 rounded-[9px] px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-[#A1A1AA] disabled:pointer-events-none disabled:opacity-50";
const MENU_CLASS =
  "w-auto min-w-40 bg-[#FFFFFF] text-[#18181B] ring-[#E4E4E7] **:data-[slot$=-item]:focus:bg-[#F4F4F5] **:data-[slot$=-item]:data-highlighted:bg-[#F4F4F5] **:data-[slot$=-trigger]:focus:bg-[#F4F4F5] **:data-[slot$=-trigger]:aria-expanded:bg-[#F4F4F5]!";
const ITEM_CLASS =
  "h-8 text-[12.5px] focus:bg-[#F4F4F5] focus:text-[#18181B] data-open:bg-[#F4F4F5] data-open:text-[#18181B] data-popup-open:bg-[#F4F4F5] data-popup-open:text-[#18181B]";

type SetOption = { label: string; fields: PartyBulkFields };
const SET_GROUPS: { label: string; options: SetOption[] }[] = [
  {
    label: "Save-the-date",
    options: [
      { label: "Sent", fields: { saveTheDateSent: true } },
      { label: "Not sent", fields: { saveTheDateSent: false } },
    ],
  },
  {
    label: "Wave",
    options: (Object.keys(WAVE_LABEL) as (keyof typeof WAVE_LABEL)[]).map((wave) => ({
      label: WAVE_LABEL[wave],
      fields: { wave },
    })),
  },
  {
    label: "Whose",
    options: (Object.keys(WHO_LONG_LABEL) as (keyof typeof WHO_LONG_LABEL)[]).map((who) => ({
      label: WHO_LONG_LABEL[who],
      fields: { who },
    })),
  },
  {
    label: "Link",
    options: (Object.keys(LINK_LABEL) as (keyof typeof LINK_LABEL)[]).map((link) => ({
      label: LINK_LABEL[link],
      fields: { link },
    })),
  },
  {
    label: "Plus-one",
    options: [
      { label: "Allowed", fields: { plusOneAllowed: true } },
      { label: "Not allowed", fields: { plusOneAllowed: false } },
    ],
  },
  {
    label: "Early decline",
    options: [
      { label: "Yes", fields: { earlyDecline: true } },
      { label: "No", fields: { earlyDecline: false } },
    ],
  },
];

function partyCount(count: number) {
  return `${count} ${count === 1 ? "party" : "parties"}`;
}

export function BulkActionsBar({
  table,
  busy,
  onBusyChange,
  updateParties,
  deleteParties,
  markWhatsApp,
  unmarkWhatsApp,
  sendKind,
  onSend,
}: BulkActionsBarProps) {
  const running = useRef(false);
  const [deleteTarget, setDeleteTarget] = useState<PartyRow[] | null>(null);
  const [unmarkTarget, setUnmarkTarget] = useState<PartyRow[] | null>(null);
  const selected = table.getSelectedRowModel().rows.map((row) => row.original);
  const hidden = selected.length - table.getFilteredSelectedRowModel().rows.length;

  async function applyUpdate(fields: PartyBulkFields, message: (count: number) => string) {
    if (running.current || selected.length === 0) return;
    running.current = true;
    onBusyChange(true);
    try {
      const result = await runBulkChunks(
        selected.map((party) => party._id),
        (partyIds) => updateParties({ partyIds, fields }),
      );
      const updated = result.results.reduce((sum, chunk) => sum + chunk.updated, 0);
      const unchanged = result.results.reduce((sum, chunk) => sum + chunk.unchanged, 0);
      const missing = result.results.reduce((sum, chunk) => sum + chunk.missing, 0);
      const skipped = [
        // A row already holding the value is left untouched rather than restamped,
        // so say so: "Updated 10" after selecting 400 is otherwise alarming.
        unchanged > 0 ? `${partyCount(unchanged)} already had it.` : "",
        missing > 0 ? `${partyCount(missing)} no longer exist and were skipped.` : "",
      ]
        .filter(Boolean)
        .join(" ");
      if (result.status === "failed") {
        toast.error(`${updated === 0 ? "Nothing was changed" : message(updated)} before the batch failed`, {
          description: [skipped, convexErrorMessage(result.error)].filter(Boolean).join(" "),
        });
      } else {
        toast.success(message(updated), { description: skipped || undefined });
      }
    } finally {
      running.current = false;
      onBusyChange(false);
    }
  }

  async function applyMarkWhatsApp() {
    if (running.current || selected.length === 0) return;
    // Undo must only take back the stamps this click added. A party stamped on an
    // earlier evening stays stamped, or undoing one mistake would erase real sends.
    const fresh = selected
      .filter((party) => party.invitedVia !== "whatsapp" && party.invitedVia !== "both")
      .map((party) => party._id);
    running.current = true;
    onBusyChange(true);
    try {
      const result = await runBulkChunks(
        selected.map((party) => party._id),
        (partyIds) => markWhatsApp({ partyIds }),
      );
      const marked = result.results.reduce((sum, chunk) => sum + chunk.marked, 0);
      const already = result.results.reduce((sum, chunk) => sum + chunk.alreadyMarked, 0);
      const missing = result.results.reduce((sum, chunk) => sum + chunk.missing, 0);
      const message = `Marked ${partyCount(marked)} as invited on WhatsApp`;
      const skipped = [
        already > 0 ? `${partyCount(already)} already ${already === 1 ? "was" : "were"}.` : "",
        missing > 0 ? `${partyCount(missing)} no longer exist and were skipped.` : "",
      ]
        .filter(Boolean)
        .join(" ");
      const undo =
        marked > 0 && fresh.length > 0 ? { label: "Undo", onClick: () => void applyUnmarkWhatsApp(fresh) } : undefined;
      if (result.status === "failed") {
        toast.error(`${marked === 0 ? "Nothing was marked" : message} before the batch failed`, {
          description: [skipped, convexErrorMessage(result.error)].filter(Boolean).join(" "),
          action: undo,
        });
      } else {
        toast.success(message, { description: skipped || undefined, action: undo });
      }
    } finally {
      running.current = false;
      onBusyChange(false);
    }
  }

  async function applyUnmarkWhatsApp(partyIds: PartyId[]) {
    if (running.current) return;
    running.current = true;
    onBusyChange(true);
    try {
      const result = await runBulkChunks(partyIds, (chunk) => unmarkWhatsApp({ partyIds: chunk }));
      const unmarked = result.results.reduce((sum, chunk) => sum + chunk.unmarked, 0);
      if (result.status === "failed") {
        toast.error(`Undid ${partyCount(unmarked)} before the batch failed`, {
          description: convexErrorMessage(result.error),
        });
      } else {
        toast.success(`Undone: ${partyCount(unmarked)} no longer marked as invited on WhatsApp`);
      }
    } finally {
      running.current = false;
      onBusyChange(false);
    }
  }

  async function applyDelete(parties: PartyRow[]) {
    if (running.current) return;
    running.current = true;
    onBusyChange(true);
    try {
      const result = await runBulkChunks(
        parties.map((party) => party._id),
        (partyIds) => deleteParties({ partyIds }),
      );
      const deleted = result.results.reduce((sum, chunk) => sum + chunk.deletedParties, 0);
      const guests = result.results.reduce((sum, chunk) => sum + chunk.deletedGuests, 0);
      const missing = result.results.reduce((sum, chunk) => sum + chunk.missing, 0);
      const message = `Deleted ${partyCount(deleted)} and ${guests} guest ${guests === 1 ? "row" : "rows"}`;
      // The dialog said "Delete 240" and the toast may say 237. Without a reason
      // that gap reads as data loss rather than as rows someone else already removed.
      const skipped = missing > 0 ? `${partyCount(missing)} had already been deleted.` : "";
      if (result.status === "failed") {
        toast.error(`${message} before the batch failed`, {
          description: [skipped, convexErrorMessage(result.error)].filter(Boolean).join(" "),
        });
      } else {
        toast.success(message, { description: skipped || undefined });
        table.resetRowSelection(true);
      }
      setDeleteTarget(null);
    } finally {
      running.current = false;
      onBusyChange(false);
    }
  }

  return (
    <>
      {/* Only while something is ticked, floating over the bottom of the page so
          it is in reach however far down the list the ticking went. */}
      {selected.length === 0 ? null : (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-4 md:pb-6">
          <div
            role="group"
            aria-label="Selection"
            aria-busy={busy}
            className="pointer-events-auto flex w-full max-w-full items-center gap-2 rounded-[14px] bg-[#18181B] py-2 pr-2 pl-4 text-[13px] text-[#FFFFFF] shadow-[0_12px_32px_rgba(24,24,27,0.28),0_2px_6px_rgba(24,24,27,0.18)] md:w-auto md:gap-3 md:pl-[18px]"
          >
            <p className="mr-auto min-w-0 truncate font-medium md:mr-0" aria-live="polite">
              {busy ? (
                <span className="flex items-center gap-1.5" role="status">
                  <Spinner /> Applying changes
                </span>
              ) : (
                <>
                  {selected.length} selected
                  {hidden > 0 ? <span className="text-[#A1A1AA]"> · {hidden} hidden by filters</span> : null}
                </>
              )}
            </p>
            <span aria-hidden className="hidden h-5 w-px shrink-0 bg-[#3F3F46] md:block" />
            <button
              type="button"
              className={cn(BAR_BUTTON_CLASS, "bg-[#FFFFFF] px-3.5 text-[#18181B] hover:bg-[#F4F4F5]")}
              disabled={busy}
              onClick={() => onSend(selected)}
            >
              <HugeiconsIcon
                icon={sendKind === "reminder" ? Notification01Icon : SentIcon}
                size={14}
                strokeWidth={1.6}
                aria-hidden
              />
              {sendKind === "reminder" ? "Send reminder" : "Send invitation"} to {selected.length}
            </button>

            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="More actions"
                className={cn(BAR_BUTTON_CLASS, "text-[#D4D4D8] hover:bg-[#27272A] max-md:w-[34px] max-md:px-0")}
                disabled={busy}
              >
                <span className="hidden md:inline">More</span>
                <HugeiconsIcon
                  icon={ArrowDown01Icon}
                  size={12}
                  strokeWidth={2}
                  aria-hidden
                  className="hidden md:block"
                />
                <HugeiconsIcon icon={MoreHorizontalIcon} size={16} strokeWidth={2} aria-hidden className="md:hidden" />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="end" className={MENU_CLASS}>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className={ITEM_CLASS}>Invite to events</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className={MENU_CLASS}>
                    {[true, false].map((invited, index) => (
                      <DropdownMenuGroup key={String(invited)}>
                        {index > 0 ? <DropdownMenuSeparator className="bg-[#E4E4E7]" /> : null}
                        <DropdownMenuLabel className="text-[12px] text-[#71717A]">
                          {invited ? "Add" : "Remove"}
                        </DropdownMenuLabel>
                        {INVITE_EVENTS.map((event) => (
                          <DropdownMenuItem
                            key={event.flag}
                            className={ITEM_CLASS}
                            onClick={() =>
                              void applyUpdate({ [event.flag]: invited }, (count) =>
                                invited
                                  ? `Invited ${partyCount(count)} to the ${event.label.toLowerCase()}`
                                  : `Removed ${partyCount(count)} from the ${event.label.toLowerCase()} invitation list`,
                              )
                            }
                          >
                            {event.label}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuGroup>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className={ITEM_CLASS}>Change details</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className={MENU_CLASS}>
                    {SET_GROUPS.map((group) => (
                      <DropdownMenuSub key={group.label}>
                        <DropdownMenuSubTrigger className={ITEM_CLASS}>{group.label}</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className={MENU_CLASS}>
                          {group.options.map((option) => (
                            <DropdownMenuItem
                              key={option.label}
                              className={ITEM_CLASS}
                              onClick={() =>
                                void applyUpdate(
                                  option.fields,
                                  (count) => `Updated ${partyCount(count)}: ${group.label} set to ${option.label}`,
                                )
                              }
                            >
                              {option.label}
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator className="bg-[#E4E4E7]" />
                <DropdownMenuItem className={ITEM_CLASS} onClick={() => void applyMarkWhatsApp()}>
                  Mark sent on WhatsApp
                </DropdownMenuItem>
                <DropdownMenuItem className={ITEM_CLASS} onClick={() => setUnmarkTarget(selected)}>
                  Undo marked sent…
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-[#E4E4E7]" />
                <DropdownMenuItem
                  className={cn(ITEM_CLASS, "text-[#9F1239] focus:text-[#9F1239]")}
                  onClick={() => setDeleteTarget(selected)}
                >
                  Delete…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <button
              type="button"
              aria-label="Clear selection"
              className={cn(BAR_BUTTON_CLASS, "w-[34px] px-0 text-[#A1A1AA] hover:bg-[#27272A]")}
              disabled={busy}
              onClick={() => table.resetRowSelection(true)}
            >
              <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.8} aria-hidden />
            </button>
          </div>
        </div>
      )}

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !running.current) setDeleteTarget(null);
        }}
      >
        <DialogContent className="bg-[#FFFFFF] text-[13px] text-[#18181B] ring-[#E4E4E7]" showCloseButton={!busy}>
          {deleteTarget ? (
            <ConfirmBulkDelete
              parties={deleteTarget}
              busy={busy}
              onCancel={() => setDeleteTarget(null)}
              onDelete={applyDelete}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* It takes back hand marks from any evening, not just this one, so it asks first. */}
      <Dialog
        open={unmarkTarget !== null}
        onOpenChange={(open) => {
          if (!open && !running.current) setUnmarkTarget(null);
        }}
      >
        <DialogContent className="bg-[#FFFFFF] text-[13px] text-[#18181B] ring-[#E4E4E7]" showCloseButton={!busy}>
          {unmarkTarget ? (
            <>
              <DialogHeader>
                <DialogTitle className="font-sans text-[15px]">
                  Undo marked sent for {partyCount(unmarkTarget.length)}?
                </DialogTitle>
                <DialogDescription className="text-[13px] text-[#71717A]">
                  Every time they were marked as sent on WhatsApp goes, from any day. Those with no other invitation go
                  back to Need inviting. Messages the site sent itself stay.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <button type="button" className={CONTROL_CLASS} disabled={busy} onClick={() => setUnmarkTarget(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className={cn(CONTROL_CLASS, DELETE_CLASS)}
                  disabled={busy}
                  onClick={() =>
                    void applyUnmarkWhatsApp(unmarkTarget.map((party) => party._id)).then(() => setUnmarkTarget(null))
                  }
                >
                  Undo for {partyCount(unmarkTarget.length)}
                </button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ConfirmBulkDelete({
  parties,
  busy,
  onCancel,
  onDelete,
}: {
  parties: PartyRow[];
  busy: boolean;
  onCancel: () => void;
  onDelete: (parties: PartyRow[]) => Promise<void>;
}) {
  const count = parties.length;
  const replied = parties.filter((party) => party.rsvp.guestCount > 0).length;
  const guests = parties.reduce((sum, party) => sum + party.rsvp.guestCount, 0);
  const form = useForm({
    defaultValues: { confirmation: "" },
    validators: { onSubmit: z.object({ confirmation: z.literal(String(count)) }) },
    onSubmit: async () => {
      await onDelete(parties);
    },
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-sans text-[15px]">Delete {partyCount(count)}?</DialogTitle>
        <DialogDescription className="text-[13px] text-[#71717A]">
          This will delete {partyCount(count)} and invalidate their magic links. It cannot be undone. {replied} of these
          parties have already replied. {guests} guest {guests === 1 ? "row" : "rows"} and their RSVPs will be deleted
          too.
        </DialogDescription>
      </DialogHeader>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
        className="flex flex-col gap-5"
      >
        <FieldGroup>
          <form.Field name="confirmation">
            {(field) => (
              <Field>
                <FieldLabel htmlFor="bulk-delete-count" className="text-[12.5px] text-[#52525B]">
                  Type {count} to confirm
                </FieldLabel>
                <Input
                  id="bulk-delete-count"
                  inputMode="numeric"
                  autoComplete="off"
                  value={field.state.value}
                  onChange={(event) => field.handleChange(event.target.value)}
                  onBlur={field.handleBlur}
                  disabled={busy}
                  className="h-8 border-[#E4E4E7] bg-[#FFFFFF] text-[13px] text-[#18181B] focus-visible:border-[#A1A1AA] focus-visible:ring-[#A1A1AA]/50"
                />
              </Field>
            )}
          </form.Field>
        </FieldGroup>
        <DialogFooter>
          <button type="button" className={CONTROL_CLASS} disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <form.Subscribe
            selector={(state) => ({ confirmation: state.values.confirmation, isSubmitting: state.isSubmitting })}
          >
            {({ confirmation, isSubmitting }) => (
              <button
                type="submit"
                className={cn(CONTROL_CLASS, DELETE_CLASS)}
                disabled={busy || isSubmitting || confirmation !== String(count)}
              >
                Delete {partyCount(count)}
              </button>
            )}
          </form.Subscribe>
        </DialogFooter>
      </form>
    </>
  );
}
