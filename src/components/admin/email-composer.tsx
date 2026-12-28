import type { FunctionReturnType } from "convex/server";

import { ArrowDown01Icon, ArrowRight02Icon, Tick02Icon, ViewIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery as useTanStackQuery } from "@tanstack/react-query";
import { useAction, useMutation, useQuery } from "convex/react";
import { type ReactNode, useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { Id } from "@/../convex/_generated/dataModel";

import { api } from "@/../convex/_generated/api";
import { AdminSelect } from "@/components/admin/admin-select";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { convexErrorMessage } from "@/lib/convex-error";
import { FREE_PLAN_DAILY_LIMIT, MAX_CAMPAIGN, senderName } from "@/lib/email-campaign";
import { reviewLabel } from "@/lib/party-labels";
import { cn } from "@/lib/utils";

import {
  AccountLine,
  displayPhone,
  numberCount,
  splitText,
  useWhatsAppAccount,
  WhatsAppPartyPreview,
  WhatsAppTest,
} from "./whatsapp-composer";

export type EmailKind = "invite" | "reminder";
type PartyId = Id<"parties">;
type Prepared = FunctionReturnType<typeof api.admin.prepareSend>;
type SkipReason = Prepared["skipped"][number]["reason"];
export type CampaignSummary = FunctionReturnType<typeof api.admin.campaigns>[number];
type Channel = "email" | "whatsapp";

const KIND_LABEL: Record<EmailKind, string> = { invite: "Invitation", reminder: "Reminder" };
const CHANNEL_LABEL: Record<Channel, string> = { whatsapp: "WhatsApp", email: "Email" };

/** "3 invitations", "1 reminder". */
function messageCount(kind: EmailKind, count: number) {
  return `${count} ${kind === "invite" ? "invitation" : "reminder"}${count === 1 ? "" : "s"}`;
}

const REASON_LABEL: Record<SkipReason, string> = {
  noEmail: "No email address",
  noEvents: "Invited to no events",
  alreadySent: "Invitation already queued or sent",
  replied: "Already replied",
  declinedEarly: "Declined on the sheet",
  notInvited: "Not invited yet",
  bounced: "Email bounced before",
  complained: "Marked our email as spam",
  noPhone: "No phone number",
  usNumber: "US number (WhatsApp invitations cannot reach these)",
  unreadablePhone: "Phone number could not be read",
  notOnWhatsApp: "Not on WhatsApp",
  remindedRecently: "Reminded in the last 7 days",
};

/** Why a guest is skipped, as the summary says it after "Skipped:". */
const SKIP_LABEL: Record<SkipReason, string> = {
  noEmail: "no email",
  noEvents: "invited to no events",
  alreadySent: "they already have it",
  replied: "already replied",
  declinedEarly: "declined on the sheet",
  notInvited: "not invited yet",
  bounced: "their email bounced before",
  complained: "they marked our email as spam",
  noPhone: "no phone",
  usNumber: "a US number",
  unreadablePhone: "the number can't be read",
  notOnWhatsApp: "not on WhatsApp",
  remindedRecently: "reminded in the last 7 days",
};

/** What to do about a skip, after the names. */
const SKIP_FIX: Partial<Record<SkipReason, string>> = {
  noEmail: "Add a contact on their row, then send.",
  bounced: "Fix the email on their row, then send.",
  complained: "They asked us to stop emailing.",
  noEvents: "Invite them to an event first.",
  notInvited: "Send them the invitation first.",
  alreadySent: "Tick the box below to send it again.",
  remindedRecently: "They can have another after 7 days, or tick the box below.",
  unreadablePhone: "Fix the number on their row.",
};

function skipLabel(reason: SkipReason, whatsAppReason?: SkipReason) {
  if (reason === "noEmail" && whatsAppReason === "noPhone") return "no phone or email";
  return whatsAppReason ? `${SKIP_LABEL[whatsAppReason]}, and ${SKIP_LABEL[reason]}` : SKIP_LABEL[reason];
}

/** "Amal Khalil, Rae & Cherif Haddad and 3 more". */
function namesOf(parties: { displayName: string; surname: string }[], shown = 4) {
  const names = parties.slice(0, shown).map(partyName);
  const rest = parties.length - names.length;
  return rest > 0 ? `${names.join(", ")} and ${rest} more` : names.join(", ");
}

const STOP_REASON = {
  spam: "Stopped by itself: Meta held back several messages in a row.",
  quality: "Stopped by itself: Meta marked the number's quality low.",
} as const;

const CONTROL_CLASS =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-3 text-[12.5px] text-[#18181B] outline-none hover:bg-[#F4F4F5] focus-visible:ring-2 focus-visible:ring-[#A1A1AA] disabled:pointer-events-none disabled:opacity-50";

export function partyCount(count: number) {
  return `${count} ${count === 1 ? "party" : "parties"}`;
}

function partyName(party: { displayName: string; surname: string }) {
  return `${party.displayName} ${party.surname}`.trim();
}

/**
 * One line of progress, the same in the composer and the recent sends panel.
 * "Skipped" is the send-time check leaving a party out; "not sent" is Stop.
 */
export function progressText(campaign: CampaignSummary): string {
  const parts =
    campaign.status === "cancelled"
      ? [`Stopped: ${campaign.sent} sent`, `${campaign.stopped} not sent`]
      : [campaign.status === "done" ? `${campaign.sent} sent` : `${campaign.sent} of ${campaign.total} sent`];
  if (campaign.status === "cancelled" && campaign.remaining > 0) parts.push(`${campaign.remaining} may still go out`);
  if (campaign.skipped.length > 0) parts.push(`${campaign.skipped.length} skipped at send time`);
  if (campaign.failed > 0) parts.push(`${campaign.failed} failed`);
  if (campaign.uncertain > 0) parts.push(`${campaign.uncertain} may not have gone`);
  return parts.join(" · ");
}

/** Who the send-time check left out and why, one per line, for a hover or a list. */
export function skippedLines(campaign: CampaignSummary): string[] {
  return campaign.skipped.map(
    (party) => `${partyName(party)}: ${party.reason ? REASON_LABEL[party.reason] : "No longer on the list"}`,
  );
}

export function EmailComposerDialog({
  partyIds,
  initialKind = "invite",
  emailOnly = false,
  sender,
  open,
  onOpenChange,
  onWatchWaiting,
}: {
  partyIds: readonly PartyId[];
  initialKind?: EmailKind;
  /** "Try email instead": skip WhatsApp for these guests. */
  emailOnly?: boolean;
  /** The signed-in admin, named under the Send button. */
  sender?: { name: string; email: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Shown after a send: takes the reader to the guests now waiting for a reply. */
  onWatchWaiting?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] gap-0 overflow-y-auto rounded-2xl bg-[#FFFFFF] p-0 text-[13px] text-[#18181B] ring-[#E4E4E7] sm:max-w-[560px]">
        {/* Mounted only while open, so every opening starts from a clean slate. */}
        {!open ? null : partyIds.length > MAX_CAMPAIGN ? (
          <DialogHeader className="px-6 py-5 pr-12">
            <DialogTitle className="font-sans text-[18px]">Too many for one send</DialogTitle>
            <DialogDescription className="text-[13px] text-[#71717A]">
              Choose no more than {MAX_CAMPAIGN} parties at a time. You chose {partyIds.length}.
            </DialogDescription>
          </DialogHeader>
        ) : (
          <Composer
            partyIds={partyIds}
            initialKind={initialKind}
            emailOnly={emailOnly}
            sender={sender}
            onClose={() => onOpenChange(false)}
            onWatchWaiting={onWatchWaiting}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

const HOLD_MS = 2_000;

function HoldToSend({
  prepared,
  kind,
  messages,
  starting,
  onSend,
  sentBy,
}: {
  prepared: Prepared | undefined;
  kind: EmailKind;
  messages: number;
  starting: boolean;
  onSend: () => Promise<void>;
  sentBy?: string;
}) {
  const holdHint = useId();
  const fill = useRef<HTMLSpanElement>(null);
  const frame = useRef<number | null>(null);
  const pointer = useRef<number | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [confirming, setConfirming] = useState(false);
  const disabled = !prepared || messages === 0 || prepared.refusal !== undefined || starting;
  const label = `Hold to send ${messageCount(kind, messages)}`;

  const resetHold = useCallback(() => {
    if (frame.current === null) return;
    cancelAnimationFrame(frame.current);
    frame.current = null;
    pointer.current = null;
    if (fill.current) {
      fill.current.style.transition = "";
      fill.current.style.clipPath = "";
    }
  }, []);

  // Both ways of confirming apply only to the plan the admin reviewed.
  useLayoutEffect(() => {
    window.addEventListener("blur", resetHold);
    document.addEventListener("visibilitychange", resetHold);
    return () => {
      resetHold();
      setConfirming(false);
      window.removeEventListener("blur", resetHold);
      document.removeEventListener("visibilitychange", resetHold);
    };
  }, [resetHold, prepared, kind, disabled]);

  function begin(pointerId: number | null = null) {
    const overlay = fill.current;
    if (!overlay || disabled || confirming || frame.current !== null || document.hidden) return;
    pointer.current = pointerId;
    const started = performance.now();
    overlay.style.transition = "none";
    const advance = () => {
      const progress = Math.min(1, (performance.now() - started) / HOLD_MS);
      overlay.style.clipPath = `inset(0 ${100 * (1 - progress)}% 0 0)`;
      if (progress < 1) {
        frame.current = requestAnimationFrame(advance);
      } else {
        resetHold();
        void onSend();
      }
    };
    advance();
  }

  function endPointer({ pointerId }: { pointerId: number }) {
    if (pointer.current === pointerId) resetHold();
  }

  function openConfirmation(opener: HTMLButtonElement) {
    if (disabled) return;
    resetHold();
    trigger.current = opener;
    setConfirming(true);
  }

  const button = (
    <button
      type="button"
      disabled={disabled}
      aria-busy={starting}
      aria-describedby={holdHint}
      className={cn(
        "relative inline-flex h-[50px] w-full touch-manipulation items-center justify-center gap-2 overflow-hidden rounded-[11px] border border-input text-[16px] font-semibold outline-none select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        starting ? "bg-foreground text-background" : "bg-background text-foreground disabled:opacity-40",
      )}
      onClick={(event) => {
        // Assistive tools can activate the button without any pointer or key events.
        if (event.detail === 0) openConfirmation(event.currentTarget);
      }}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        begin(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (pointer.current !== event.pointerId) return;
        // Releasing the primary button while another stays down fires pointermove.
        if ((event.buttons & 1) === 0) return resetHold();
        // Touch captures the pointer, so leaving the button may not fire pointerleave.
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) resetHold();
      }}
      onPointerUp={endPointer}
      onPointerLeave={endPointer}
      onPointerCancel={endPointer}
      onLostPointerCapture={endPointer}
      onContextMenu={(event) => event.preventDefault()}
      onBlur={resetHold}
      onKeyDown={(event) => {
        if (event.key === "Escape") resetHold();
        if (event.key !== " " && event.key !== "Enter") return;
        event.preventDefault();
        if (!event.repeat) begin();
      }}
      onKeyUp={(event) => {
        if (pointer.current === null && (event.key === " " || event.key === "Enter")) resetHold();
      }}
    >
      {starting ? (
        <>
          <Spinner /> Starting…
        </>
      ) : (
        <>
          {label}
          <span
            ref={fill}
            aria-hidden
            className="pointer-events-none absolute inset-0 flex items-center justify-center bg-foreground text-background transition-[clip-path] duration-150 ease-out [clip-path:inset(0_100%_0_0)] motion-reduce:transition-none"
          >
            {label}
          </span>
        </>
      )}
    </button>
  );

  return (
    <Dialog open={confirming} onOpenChange={setConfirming}>
      {button}
      <p id={holdHint} className="text-center text-[13px] text-muted-foreground">
        {starting ? "Sending will start shortly." : `Hold for ${HOLD_MS / 1000} seconds. Release early to cancel. `}
        {!starting && <span className="sr-only">With a screen reader, activate to open a confirmation dialog.</span>}
        {sentBy ? ` Sent by ${sentBy}.` : ""}
      </p>
      {!disabled && (
        <button
          type="button"
          aria-haspopup="dialog"
          className="min-h-6 self-center rounded-sm text-[13px] underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring"
          onClick={(event) => openConfirmation(event.currentTarget)}
        >
          Can’t hold? Open confirmation
        </button>
      )}
      <DialogContent initialFocus={cancel} finalFocus={trigger} showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Send {messageCount(kind, messages)}?</DialogTitle>
          <DialogDescription>Sending will start as soon as you confirm.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button ref={cancel} variant="outline" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
          <Button
            disabled={!confirming || disabled}
            onClick={() => {
              setConfirming(false);
              void onSend();
            }}
          >
            Confirm and send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The composer opens on what will happen, not a form: who gets it on WhatsApp,
 * who by email, who is skipped and why. One hold starts a run per channel.
 */
function Composer({
  partyIds,
  initialKind,
  emailOnly,
  sender,
  onClose,
  onWatchWaiting,
}: {
  partyIds: readonly PartyId[];
  initialKind: EmailKind;
  emailOnly: boolean;
  sender?: { name: string; email: string };
  onClose: () => void;
  onWatchWaiting?: () => void;
}) {
  const [kind, setKind] = useState<EmailKind>(initialKind);
  const [includeAlreadySent, setIncludeAlreadySent] = useState(false);
  const [runs, setRuns] = useState<Id<"campaigns">[]>([]);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);

  const account = useWhatsAppAccount(!emailOnly);
  const prepared = useQuery(
    api.admin.prepareSend,
    !emailOnly && account.isPending
      ? "skip"
      : {
          kind,
          partyIds: [...partyIds],
          includeAlreadySent,
          ...(emailOnly ? { emailOnly } : {}),
          ...(account.data ? { limit: account.data.limit } : {}),
        },
  );
  const startCampaign = useMutation(api.admin.startCampaign);
  const startWhatsAppCampaign = useAction(api.whatsapp.send.startWhatsAppCampaign);

  const whatsAppParties = prepared?.whatsApp ?? [];
  const emailParties = prepared?.email ?? [];
  const numbers = whatsAppParties.reduce((sum, party) => sum + party.numbers.length, 0);
  const messages = numbers + emailParties.length;

  async function start() {
    if (startingRef.current || !prepared) return;
    startingRef.current = true;
    setStarting(true);
    // One request id per run, minted per hold: the server starts each run once
    // however often the same request arrives.
    const base = { kind, includeAlreadySent };
    try {
      const results = await Promise.allSettled([
        whatsAppParties.length > 0
          ? startWhatsAppCampaign({
              ...base,
              partyIds: whatsAppParties.map((party) => party.partyId),
              clientRequestId: crypto.randomUUID(),
            })
          : null,
        emailParties.length > 0
          ? startCampaign({
              ...base,
              partyIds: emailParties.map((party) => party.partyId),
              clientRequestId: crypto.randomUUID(),
            })
          : null,
      ]);
      const started = results.flatMap((result) =>
        result.status === "fulfilled" && result.value ? [result.value.campaignId] : [],
      );
      const failure = results.find((result) => result.status === "rejected");
      if (failure) {
        toast.error(started.length > 0 ? "Only part of it started" : "Could not start sending", {
          description: convexErrorMessage(failure.reason),
        });
      }
      if (started.length > 0) setRuns(started);
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }

  if (runs.length > 0) {
    return <Progress campaignIds={runs} kind={kind} onClose={onClose} onWatchWaiting={onWatchWaiting} />;
  }

  return (
    <>
      <DialogHeader className="gap-1 border-b border-[#F4F4F5] px-6 pt-[22px] pr-14 pb-[18px]">
        <DialogTitle className="font-sans text-[20px] leading-[26px] font-semibold tracking-[-0.01em]">
          {reviewLabel(kind, partyIds.length)} for {partyCount(partyIds.length)}
        </DialogTitle>
        <DialogDescription className="text-[14px] leading-5 text-[#71717A]">
          {emailOnly ? "By email, as you asked." : "We pick WhatsApp when we have their number, email when we don't."}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col gap-2.5 px-6 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[12px] font-semibold tracking-[0.04em] text-[#71717A] uppercase">What will happen</h3>
          <Segmented
            label="Message"
            options={KIND_LABEL}
            value={kind}
            disabled={starting}
            onChange={(next) => {
              setKind(next);
              setIncludeAlreadySent(false);
            }}
          />
        </div>
        {prepared === undefined ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
          </div>
        ) : (
          <Summary
            prepared={prepared}
            kind={kind}
            emailOnly={emailOnly}
            account={whatsAppParties.length > 0 ? account : undefined}
            includeAlreadySent={includeAlreadySent}
            onIncludeAlreadySent={setIncludeAlreadySent}
            disabled={starting}
          />
        )}
        {emailParties.length > FREE_PLAN_DAILY_LIMIT ? (
          <p
            role="note"
            className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[12.5px] text-[#92400E]"
          >
            Resend's free plan sends at most {FREE_PLAN_DAILY_LIMIT} emails a day. If you are on it, the rest of these
            will fail.
          </p>
        ) : null}
        {prepared?.notice ? (
          <p role="note" className="text-[13px] text-[#71717A]">
            {prepared.notice}
          </p>
        ) : null}
        {prepared?.refusal ? (
          <p role="note" className="text-[13px] text-[#9F1239]">
            {prepared.refusal}
          </p>
        ) : null}
        {prepared?.cardsNotReady ? <DrawCardsButton /> : null}
      </div>

      {prepared ? <Previews prepared={prepared} kind={kind} /> : null}

      <div className="flex flex-col gap-2.5 px-6 pt-5 pb-[22px]">
        <HoldToSend
          key={String(includeAlreadySent)}
          prepared={prepared}
          kind={kind}
          messages={messages}
          starting={starting}
          onSend={start}
          sentBy={sender && senderName(sender.name, sender.email)}
        />
      </div>
    </>
  );
}

function Segmented<T extends string>({
  label,
  options,
  value,
  disabled,
  onChange,
}: {
  label: string;
  options: Record<T, string>;
  value: T;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex w-fit rounded-lg bg-[#F4F4F5] p-[3px]">
      {(Object.keys(options) as T[]).map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          disabled={disabled}
          onClick={() => onChange(option)}
          className={cn(
            "h-7 rounded-md px-3 text-[12.5px] text-[#52525B] outline-none focus-visible:ring-2 focus-visible:ring-[#A1A1AA] disabled:opacity-60",
            value === option && "bg-[#FFFFFF] font-medium text-[#18181B] shadow-[0_1px_2px_rgba(0,0,0,0.06)]",
          )}
        >
          {options[option]}
        </button>
      ))}
    </div>
  );
}

/** One line of the summary: a big count, what happens, and the names behind it. */
function SummaryRow({
  count,
  title,
  body,
  muted = false,
  children,
}: {
  count: number;
  title: string;
  body: ReactNode;
  muted?: boolean;
  children?: ReactNode;
}) {
  const content = (
    <>
      <span
        className={cn("w-9 shrink-0 text-[24px] leading-7 font-semibold", muted ? "text-[#A1A1AA]" : "text-[#18181B]")}
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {count}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn("text-[14.5px] leading-5 font-semibold", muted ? "text-[#52525B]" : "text-[#18181B]")}>
          {title}
        </span>
        <span className="text-[13px] leading-[18px] text-[#71717A]">{body}</span>
      </span>
    </>
  );
  const row = cn(
    "flex items-center gap-3.5 border-b border-[#F4F4F5] px-3.5 py-3 last:border-b-0",
    muted && "bg-[#FAFAFA]",
  );
  if (!children) return <li className={row}>{content}</li>;
  return (
    <li className="border-b border-[#F4F4F5] last:border-b-0">
      <details className="group">
        <summary className={cn(row, "cursor-pointer list-none border-b-0 [&::-webkit-details-marker]:hidden")}>
          {content}
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            size={15}
            strokeWidth={1.6}
            aria-label="Who"
            className="shrink-0 text-[#71717A] transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="flex flex-col gap-1 px-3.5 pb-3 pl-[64px] text-[12.5px] text-[#52525B]">{children}</div>
      </details>
    </li>
  );
}

function Summary({
  prepared,
  kind,
  emailOnly,
  account,
  includeAlreadySent,
  onIncludeAlreadySent,
  disabled,
}: {
  prepared: Prepared;
  kind: EmailKind;
  emailOnly: boolean;
  account?: ReturnType<typeof useWhatsAppAccount>;
  includeAlreadySent: boolean;
  onIncludeAlreadySent: (include: boolean) => void;
  disabled: boolean;
}) {
  const numbers = prepared.whatsApp.reduce((sum, party) => sum + party.numbers.length, 0);
  const groups = new Map<string, Prepared["skipped"]>();
  for (const party of prepared.skipped) {
    const key = `${party.reason}:${party.whatsAppReason ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), party]);
  }
  const alreadySent = prepared.skipped.filter((party) => party.reason === "alreadySent").length;
  const remindedRecently = prepared.skipped.filter((party) => party.reason === "remindedRecently").length;
  const nothing = prepared.whatsApp.length === 0 && prepared.email.length === 0 && prepared.skipped.length === 0;

  return (
    <section aria-label="What will happen" className="flex flex-col gap-2.5">
      {nothing ? null : (
        <ul className="flex flex-col overflow-hidden rounded-xl border border-[#E4E4E7]">
          {prepared.whatsApp.length > 0 ? (
            <SummaryRow
              count={prepared.whatsApp.length}
              title="By WhatsApp"
              body={
                <>
                  {kind === "invite"
                    ? "Each gets their own card with their name on it."
                    : "A short nudge, with their link to reply."}
                  {numbers === prepared.whatsApp.length ? "" : ` ${numbers} numbers in all.`}{" "}
                  {prepared.split ? splitText(prepared.split) : null}
                </>
              }
            >
              {account && (account.data || !account.isError) ? <AccountLine account={account.data} /> : null}
              <ul className="flex max-h-40 flex-col gap-0.5 overflow-y-auto">
                {prepared.whatsApp.map((party) => (
                  <li key={party.partyId} className="flex flex-wrap justify-between gap-x-3">
                    <span>{partyName(party)}</span>
                    <span className="text-[#71717A]" style={{ fontVariantNumeric: "tabular-nums" }}>
                      {party.numbers.map(displayPhone).join(", ")}
                    </span>
                  </li>
                ))}
                {prepared.leftOut.map((row) => (
                  <li
                    key={`${row.partyId}:${row.number}`}
                    className="flex flex-wrap justify-between gap-x-3 text-[#71717A]"
                  >
                    <span>Left out: {row.reason === "unreadablePhone" ? row.number : displayPhone(row.number)}</span>
                    <span>{REASON_LABEL[row.reason]}</span>
                  </li>
                ))}
              </ul>
            </SummaryRow>
          ) : null}
          {prepared.email.length > 0 ? (
            <SummaryRow
              count={prepared.email.length}
              title="By email"
              body={
                emailOnly ? "Their own email, with their link to reply." : "No WhatsApp number, so we use their email."
              }
            >
              <ul className="flex max-h-40 flex-col gap-0.5 overflow-y-auto">
                {prepared.email.map((party) => (
                  <li key={party.partyId} className="flex flex-wrap justify-between gap-x-3">
                    <span>{partyName(party)}</span>
                    <span className="text-[#71717A]">{party.email}</span>
                  </li>
                ))}
              </ul>
            </SummaryRow>
          ) : null}
          {[...groups.values()].map((parties) => (
            <SummaryRow
              key={`${parties[0].reason}:${parties[0].whatsAppReason ?? ""}`}
              count={parties.length}
              title={`Skipped: ${skipLabel(parties[0].reason, parties[0].whatsAppReason)}`}
              body={`${namesOf(parties)}.${SKIP_FIX[parties[0].reason] ? ` ${SKIP_FIX[parties[0].reason]}` : ""}`}
              muted
            />
          ))}
        </ul>
      )}

      {kind === "invite" && (alreadySent > 0 || includeAlreadySent) ? (
        <label className="flex items-center gap-2 text-[13px] text-[#3F3F46]">
          <input
            type="checkbox"
            checked={includeAlreadySent}
            disabled={disabled}
            onChange={(event) => onIncludeAlreadySent(event.target.checked)}
            className="size-3.5 accent-[#18181B]"
          />
          Send again to the {alreadySent === 1 ? "one who already has" : `${alreadySent} who already have`} it
        </label>
      ) : null}
      {kind === "reminder" && (remindedRecently > 0 || includeAlreadySent) ? (
        <label className="flex items-center gap-2 text-[13px] text-[#3F3F46]">
          <input
            type="checkbox"
            checked={includeAlreadySent}
            disabled={disabled}
            onChange={(event) => onIncludeAlreadySent(event.target.checked)}
            className="size-3.5 accent-[#18181B]"
          />
          Also remind the {partyCount(remindedRecently)} reminded in the last 7 days
        </label>
      ) : null}

      {prepared.missing > 0 ? (
        <p className="text-[12px] text-[#71717A]">{partyCount(prepared.missing)} no longer exist.</p>
      ) : null}
    </section>
  );
}

/** "See exactly what they'll get": today's previews, both channels, and the test sends. */
function Previews({ prepared, kind }: { prepared: Prepared; kind: EmailKind }) {
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<Channel>(prepared.whatsApp.length > 0 ? "whatsapp" : "email");
  const [previewId, setPreviewId] = useState<PartyId | null>(null);
  const everyone = [...prepared.whatsApp, ...prepared.email, ...prepared.skipped];
  const party = everyone.find((entry) => entry.partyId === previewId) ?? everyone[0];

  return (
    // min-w-0: the dialog is a grid, and the preview's one-line subject would
    // otherwise widen it past a phone's screen.
    <div className="flex min-w-0 flex-col gap-3 px-6 pt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-11 items-center justify-between rounded-[10px] border border-[#E4E4E7] px-3.5 text-[14.5px] font-medium outline-none hover:bg-[#FAFAFA] focus-visible:ring-2 focus-visible:ring-[#A1A1AA]"
      >
        <span className="flex items-center gap-2">
          <HugeiconsIcon icon={ViewIcon} size={15} strokeWidth={1.6} aria-hidden />
          See exactly what they'll get
        </span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={15}
          strokeWidth={1.6}
          aria-hidden
          className={cn("text-[#71717A] transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div className="flex flex-col gap-3">
          <Segmented
            label="Preview on"
            options={CHANNEL_LABEL}
            value={channel}
            disabled={false}
            onChange={setChannel}
          />
          <Preview
            kind={kind}
            channel={channel}
            parties={everyone}
            party={party}
            onPick={setPreviewId}
            loading={false}
          />
          {channel === "email" ? (
            <TestButton kind={kind} partyId={party?.partyId} />
          ) : (
            <WhatsAppTest kind={kind} partyId={party?.partyId} />
          )}
        </div>
      ) : null}
    </div>
  );
}

function TestButton({ kind, partyId }: { kind: EmailKind; partyId: PartyId | undefined }) {
  const sendTest = useMutation(api.admin.sendTestEmail);
  const [sending, setSending] = useState(false);

  return (
    <button
      type="button"
      className={CONTROL_CLASS}
      disabled={!partyId || sending}
      onClick={async () => {
        if (!partyId) return;
        setSending(true);
        try {
          const { to } = await sendTest({ kind, partyId });
          toast.success(`Test sent to ${to}`, { description: "Only you get it. The party does not." });
        } catch (error) {
          toast.error("Could not send the test", { description: convexErrorMessage(error) });
        } finally {
          setSending(false);
        }
      }}
    >
      {sending ? <Spinner /> : null}
      Send me a test
    </button>
  );
}

function DrawCardsButton() {
  const redrawCards = useMutation(api.cards.store.redrawCards);
  const [state, setState] = useState<"idle" | "asking" | "drawing">("idle");

  return (
    <button
      type="button"
      className={cn(CONTROL_CLASS, "self-start")}
      disabled={state !== "idle"}
      onClick={async () => {
        setState("asking");
        try {
          const count = await redrawCards({});
          // Stays off: a second press would queue every card again.
          setState("drawing");
          toast.success(`Drawing ${count} ${count === 1 ? "card" : "cards"}`, {
            description: "This takes a few seconds per card. The send button wakes up when they are done.",
          });
        } catch (error) {
          setState("idle");
          toast.error("Could not draw the cards", { description: convexErrorMessage(error) });
        }
      }}
    >
      {state === "idle" ? null : <Spinner />}
      {state === "drawing" ? "Drawing cards…" : "Draw cards"}
    </button>
  );
}

/**
 * Both runs of one hold, counted together: how many are out, and that the
 * page can be closed. The rows on the guest list update by themselves.
 */
function Progress({
  campaignIds,
  kind,
  onClose,
  onWatchWaiting,
}: {
  campaignIds: Id<"campaigns">[];
  kind: EmailKind;
  onClose: () => void;
  onWatchWaiting?: () => void;
}) {
  const campaigns = useQuery(api.admin.campaigns, {});
  const runs = campaigns?.filter((entry) => campaignIds.includes(entry.campaignId)) ?? [];

  if (runs.length < campaignIds.length) {
    return (
      <div className="flex flex-col gap-3 px-6 py-6">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-1.5 w-full" />
      </div>
    );
  }

  const sum = (pick: (run: CampaignSummary) => number) => runs.reduce((total, run) => total + pick(run), 0);
  const total = sum((run) => run.total);
  const settled = sum((run) => run.sent + run.uncertain + run.failed + run.stopped + run.skipped.length);
  const sending = runs.some((run) => run.status === "sending");
  const title = sending
    ? `Sending ${messageCount(kind, total)}`
    : runs.every((run) => run.status === "cancelled")
      ? "Stopped"
      : runs.some((run) => run.failed > 0 || run.skipped.length > 0 || run.uncertain > 0 || run.status === "cancelled")
        ? "Finished"
        : "All sent";
  const skipped = runs.flatMap(skippedLines);
  const stopReason = runs.find((run) => run.stopReason)?.stopReason;

  return (
    <section aria-label="Progress" className="flex flex-col">
      <div className="flex flex-col gap-3 px-6 pt-[22px] pr-14 pb-[18px]">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="text-[20px] leading-[26px] font-semibold tracking-[-0.01em]">{title}</h3>
          <span className="text-[14px] font-medium text-[#3F3F46]" style={{ fontVariantNumeric: "tabular-nums" }}>
            {settled} of {total} out
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Sent so far"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={settled}
          className="h-1.5 overflow-hidden rounded-full bg-[#F4F4F5]"
        >
          <div
            className="h-full rounded-full bg-[#16A34A] transition-[width] duration-300"
            style={{ width: `${total === 0 ? 100 : (settled / total) * 100}%` }}
          />
        </div>
        <ul
          className="flex flex-col gap-0.5 text-[12.5px] text-[#52525B]"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {runs.map((run) => (
            <li key={run.campaignId} className={cn(run.failed > 0 && "text-[#9F1239]")}>
              {runs.length > 1 ? `${CHANNEL_LABEL[run.channel ?? "email"]}: ` : ""}
              {progressText(run)}
            </li>
          ))}
        </ul>
        {stopReason ? (
          <p role="note" className="text-[12.5px] font-medium text-[#9F1239]">
            {STOP_REASON[stopReason]}
          </p>
        ) : null}
        {skipped.length > 0 ? (
          <details className="group rounded-md border border-[#E4E4E7] px-2.5 py-1.5 text-[12.5px]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[#3F3F46] [&::-webkit-details-marker]:hidden">
              {skipped.length} skipped at send time
              <span aria-hidden className="text-[#71717A] transition-transform group-open:rotate-180">
                ▾
              </span>
            </summary>
            <ul className="mt-1.5 flex max-h-40 flex-col gap-0.5 overflow-y-auto text-[12px] text-[#52525B]">
              {skipped.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          </details>
        ) : null}
        {sending ? <StopRuns campaignIds={campaignIds} /> : null}
      </div>

      <div className="px-6">
        <div className="flex items-start gap-3 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5">
          <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-[#16A34A] text-[#FFFFFF]">
            <HugeiconsIcon icon={Tick02Icon} size={12} strokeWidth={2.5} aria-hidden />
          </span>
          <div className="flex flex-col gap-[3px]">
            <p className="text-[14.5px] leading-5 font-semibold text-[#14532D]">You can close this now.</p>
            <p className="text-[13.5px] leading-[19px] text-[#166534]">
              Sending carries on without you. Each guest's row updates by itself when the message arrives, is read, and
              when they reply.
            </p>
          </div>
        </div>
      </div>

      <div className="flex gap-2.5 px-6 pt-[18px] pb-[22px]">
        <button
          type="button"
          onClick={onClose}
          className="h-11 flex-1 rounded-[10px] border border-[#D4D4D8] bg-[#FFFFFF] text-[14.5px] font-medium outline-none hover:bg-[#F4F4F5] focus-visible:ring-2 focus-visible:ring-[#A1A1AA]"
        >
          Close
        </button>
        {onWatchWaiting ? (
          <button
            type="button"
            onClick={onWatchWaiting}
            className="inline-flex h-11 flex-1 items-center justify-center gap-[7px] rounded-[10px] bg-[#18181B] text-[14.5px] font-semibold text-[#FFFFFF] outline-none hover:bg-[#18181B]/90 focus-visible:ring-2 focus-visible:ring-[#A1A1AA] focus-visible:ring-offset-1"
          >
            Watch them in Waiting
            <HugeiconsIcon icon={ArrowRight02Icon} size={14} strokeWidth={1.8} aria-hidden />
          </button>
        ) : null}
      </div>
    </section>
  );
}

function stopMessage(stopped: number, inFlight: number, channel?: Channel) {
  const pending = inFlight > 0 ? `${inFlight} ${inFlight === 1 ? "message" : "messages"} may still go out.` : "";
  if (stopped === 0) return pending || "Nothing left to stop.";
  const result =
    channel === "whatsapp"
      ? `${numberCount(stopped)} will not get it on WhatsApp.`
      : channel === "email"
        ? `${partyCount(stopped)} will not be emailed.`
        : `${stopped} will not go out.`;
  return [`Stopped. ${result}`, pending].filter(Boolean).join(" ");
}

/** Stops every run of one hold, the same as Stop on each. */
function StopRuns({ campaignIds }: { campaignIds: Id<"campaigns">[] }) {
  const cancel = useMutation(api.admin.cancelCampaign);
  const [stopping, setStopping] = useState(false);
  return (
    <button
      type="button"
      className={cn(CONTROL_CLASS, "w-fit border-[#FECDD3] text-[#9F1239] hover:bg-[#FFF1F2]")}
      disabled={stopping}
      onClick={async () => {
        setStopping(true);
        try {
          const results = await Promise.all(campaignIds.map((campaignId) => cancel({ campaignId })));
          const stopped = results.reduce((total, result) => total + result.stopped, 0);
          const inFlight = results.reduce((total, result) => total + result.inFlight, 0);
          toast.success(stopMessage(stopped, inFlight));
        } catch (error) {
          toast.error("Could not stop sending", { description: convexErrorMessage(error) });
        } finally {
          setStopping(false);
        }
      }}
    >
      {stopping ? <Spinner /> : null}
      Stop sending
    </button>
  );
}

export function StopButton({
  campaignId,
  channel,
  className,
}: {
  campaignId: Id<"campaigns">;
  channel?: Channel;
  className?: string;
}) {
  const cancel = useMutation(api.admin.cancelCampaign);
  const [stopping, setStopping] = useState(false);
  return (
    <button
      type="button"
      className={cn(CONTROL_CLASS, "w-fit border-[#FECDD3] text-[#9F1239] hover:bg-[#FFF1F2]", className)}
      disabled={stopping}
      onClick={async () => {
        setStopping(true);
        try {
          const { stopped, inFlight } = await cancel({ campaignId });
          toast.success(stopMessage(stopped, inFlight, channel ?? "email"));
        } catch (error) {
          toast.error("Could not stop sending", { description: convexErrorMessage(error) });
        } finally {
          setStopping(false);
        }
      }}
    >
      {stopping ? <Spinner /> : null}
      Stop sending
    </button>
  );
}

function Preview({
  kind,
  channel,
  parties,
  party,
  onPick,
  loading,
}: {
  kind: EmailKind;
  channel: Channel;
  parties: { partyId: PartyId; displayName: string; surname: string }[];
  party: { partyId: PartyId } | undefined;
  onPick: (partyId: PartyId) => void;
  loading: boolean;
}) {
  const render = useAction(api.email.preview.previewEmail);
  const partyId = party?.partyId;
  const email = channel === "email";
  const preview = useTanStackQuery({
    queryKey: ["email-preview", kind, partyId],
    queryFn: () => render({ kind, partyId: partyId as PartyId }),
    enabled: email && partyId !== undefined,
    staleTime: 30_000,
  });
  const options = [...new Map(parties.map((option) => [option.partyId, partyName(option)]))].map(([value, label]) => ({
    value,
    label,
  }));

  return (
    <section aria-label="Preview" className="flex min-w-0 flex-1 flex-col gap-3 bg-[#FAFAFA] p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[12px] text-[#71717A]">Preview for</span>
        {parties.length > 0 && partyId ? (
          <AdminSelect
            aria-label="Preview for"
            value={partyId}
            onChange={(value) => onPick(value)}
            options={options}
            className="h-8 max-w-full min-w-0 bg-[#FFFFFF] sm:max-w-[280px]"
          />
        ) : loading ? (
          <Skeleton className="h-8 w-48" />
        ) : null}
      </div>
      {!email ? (
        partyId || loading ? (
          <WhatsAppPartyPreview kind={kind} partyId={partyId} />
        ) : null
      ) : (
        <>
          {preview.data ? (
            <p className="truncate text-[12.5px]">
              <span className="text-[#71717A]">Subject </span>
              {preview.data.subject}
            </p>
          ) : (
            <Skeleton className="h-4 w-72 max-w-full" />
          )}
          {preview.error ? (
            <p className="text-[12.5px] text-[#9F1239]">
              Could not render the preview. {convexErrorMessage(preview.error)}
            </p>
          ) : preview.data ? (
            <iframe
              title="Email preview"
              srcDoc={preview.data.html}
              // No scripts. Links open in a new tab, where the party's form opens as a test.
              sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              className="h-[460px] w-full rounded-md border border-[#E4E4E7] bg-[#F3E9DA] md:h-[580px]"
            />
          ) : (
            <Skeleton className="h-[460px] w-full md:h-[580px]" />
          )}
        </>
      )}
    </section>
  );
}
