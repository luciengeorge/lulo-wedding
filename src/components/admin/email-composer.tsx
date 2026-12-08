import type { FunctionReturnType } from "convex/server";

import { useQuery as useTanStackQuery } from "@tanstack/react-query";
import { useAction, useMutation, useQuery } from "convex/react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import type { Id } from "@/../convex/_generated/dataModel";

import { api } from "@/../convex/_generated/api";
import { AdminSelect } from "@/components/admin/admin-select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { convexErrorMessage } from "@/lib/convex-error";
import { FREE_PLAN_DAILY_LIMIT, MAX_CAMPAIGN, SEND_SPACING_MS } from "@/lib/email-campaign";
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
type Prepared = FunctionReturnType<typeof api.admin.prepareCampaign>;
type SkipReason = Prepared["skipped"][number]["reason"];
export type CampaignSummary = FunctionReturnType<typeof api.admin.campaigns>[number];
type Channel = "email" | "whatsapp";

const KIND_LABEL: Record<EmailKind, string> = { invite: "Invitation", reminder: "Reminder" };
const KIND_NOUN: Record<EmailKind, string> = { invite: "the invitation", reminder: "the reminder" };
const CHANNEL_LABEL: Record<Channel, string> = { email: "Email", whatsapp: "WhatsApp" };

const REASON_LABEL: Record<SkipReason, string> = {
  noEmail: "No email address",
  noEvents: "Invited to no events",
  alreadySent: "Already emailed this invitation",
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

function reasonLabel(reason: SkipReason, channel: Channel = "email") {
  return channel === "whatsapp" && reason === "alreadySent" ? "Already has this invitation" : REASON_LABEL[reason];
}

const STOP_REASON = {
  spam: "Stopped by itself: Meta held back several messages in a row.",
  quality: "Stopped by itself: Meta marked the number's quality low.",
} as const;

const CONTROL_CLASS =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-3 text-[12.5px] text-[#18181B] outline-none hover:bg-[#F4F4F5] focus-visible:ring-2 focus-visible:ring-[#A1A1AA] disabled:pointer-events-none disabled:opacity-50";
const PRIMARY_CLASS =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-ink px-3 text-[12.5px] font-medium text-[#FFFFFF] outline-none hover:bg-ink/90 focus-visible:ring-2 focus-visible:ring-[#A1A1AA] focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50";

export function partyCount(count: number) {
  return `${count} ${count === 1 ? "party" : "parties"}`;
}

function partyName(party: { displayName: string; surname: string }) {
  return `${party.displayName} ${party.surname}`.trim();
}

function duration(count: number) {
  const seconds = Math.max(1, Math.ceil((count * SEND_SPACING_MS) / 1000));
  if (seconds < 90) return `about ${seconds} ${seconds === 1 ? "second" : "seconds"}`;
  return `about ${Math.round(seconds / 60)} minutes`;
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
  if (campaign.skipped.length > 0) parts.push(`${campaign.skipped.length} skipped at send time`);
  if (campaign.failed > 0) parts.push(`${campaign.failed} failed`);
  if (campaign.uncertain > 0) parts.push(`${campaign.uncertain} may not have gone`);
  return parts.join(" · ");
}

/** Who the send-time check left out and why, one per line, for a hover or a list. */
export function skippedLines(campaign: CampaignSummary): string[] {
  return campaign.skipped.map(
    (party) =>
      `${partyName(party)}: ${party.reason ? reasonLabel(party.reason, campaign.channel) : "No longer on the list"}`,
  );
}

/** The heading for a run's progress. "All sent" only when every party got it. */
export function progressTitle(campaign: CampaignSummary, kind: EmailKind): string {
  if (campaign.status === "sending") {
    return `Sending ${KIND_NOUN[kind]}${campaign.channel === "whatsapp" ? " on WhatsApp" : ""}`;
  }
  if (campaign.status === "cancelled") return "Stopped";
  return campaign.failed > 0 || campaign.skipped.length > 0 || campaign.uncertain > 0 ? "Finished" : "All sent";
}

export function EmailComposerDialog({
  partyIds,
  initialKind = "invite",
  open,
  onOpenChange,
}: {
  partyIds: readonly PartyId[];
  initialKind?: EmailKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] gap-0 overflow-y-auto bg-[#FFFFFF] p-0 text-[13px] text-[#18181B] ring-[#E4E4E7] sm:max-w-[980px]">
        {/* Mounted only while open, so every opening starts from a clean slate. */}
        {!open ? null : partyIds.length > MAX_CAMPAIGN ? (
          <DialogHeader className="px-5 py-4 pr-12">
            <DialogTitle className="font-sans text-[15px]">Too many for one send</DialogTitle>
            <DialogDescription className="text-[12.5px] text-[#71717A]">
              Choose no more than {MAX_CAMPAIGN} parties at a time. You chose {partyIds.length}.
            </DialogDescription>
          </DialogHeader>
        ) : (
          <Composer partyIds={partyIds} initialKind={initialKind} onClose={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function Composer({
  partyIds,
  initialKind,
  onClose,
}: {
  partyIds: readonly PartyId[];
  initialKind: EmailKind;
  onClose: () => void;
}) {
  const [channel, setChannel] = useState<Channel>("email");
  const [emailKind, setKind] = useState<EmailKind>(initialKind);
  const [includeAlreadySent, setIncludeAlreadySent] = useState(false);
  const [previewId, setPreviewId] = useState<PartyId | null>(null);
  /** Minted when the couple reach the confirm step; the server sends once per id. */
  const [requestId, setRequestId] = useState<string | null>(null);
  const [campaignId, setCampaignId] = useState<Id<"campaigns"> | null>(null);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);

  const whatsApp = channel === "whatsapp";
  const kind = emailKind;
  const account = useWhatsAppAccount(whatsApp);
  const prepared = useQuery(
    api.admin.prepareCampaign,
    !whatsApp
      ? { kind, partyIds: [...partyIds], includeAlreadySent }
      : account.isPending
        ? "skip"
        : { kind, partyIds: [...partyIds], includeAlreadySent, channel, limit: account.data?.limit },
  );
  const startCampaign = useMutation(api.admin.startCampaign);
  const startWhatsAppCampaign = useAction(api.whatsapp.send.startWhatsAppCampaign);

  const everyone = prepared ? [...prepared.recipients, ...prepared.skipped] : [];
  const previewParty = everyone.find((party) => party.partyId === previewId) ?? everyone[0];
  const recipients = prepared?.recipients.length ?? 0;
  const count = whatsApp ? numberCount(recipients) : partyCount(recipients);
  const refusal = prepared && "refusal" in prepared ? prepared.refusal : undefined;
  const split = prepared && "split" in prepared && recipients > 0 ? prepared.split : undefined;
  const cardsNotReady = prepared && "cardsNotReady" in prepared ? prepared.cardsNotReady : undefined;

  async function start() {
    if (startingRef.current || !requestId) return;
    startingRef.current = true;
    setStarting(true);
    try {
      const args = { kind, partyIds: [...partyIds], includeAlreadySent, clientRequestId: requestId };
      const result = await (whatsApp ? startWhatsAppCampaign(args) : startCampaign(args));
      setCampaignId(result.campaignId);
    } catch (error) {
      toast.error("Could not start sending", { description: convexErrorMessage(error) });
      setRequestId(null);
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }

  return (
    <>
      <DialogHeader className="border-b border-[#E4E4E7] px-5 py-4 pr-12">
        <DialogTitle className="font-sans text-[15px]">
          {CHANNEL_LABEL[channel]} {partyCount(partyIds.length)}
        </DialogTitle>
        <DialogDescription className="text-[12.5px] text-[#71717A]">
          {whatsApp
            ? "Each number gets its own message, with the party's link to reply."
            : "Each party gets its own email, with its own link to reply."}
        </DialogDescription>
      </DialogHeader>

      <div className="flex flex-col md:flex-row">
        <div className="flex flex-col gap-5 border-b border-[#E4E4E7] p-5 md:w-[340px] md:shrink-0 md:border-r md:border-b-0">
          {campaignId ? (
            <Progress campaignId={campaignId} kind={kind} onClose={onClose} />
          ) : (
            <>
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Segmented
                    label="Channel"
                    options={CHANNEL_LABEL}
                    value={channel}
                    disabled={requestId !== null}
                    onChange={(next) => {
                      setChannel(next);
                      setIncludeAlreadySent(false);
                    }}
                  />
                  <Segmented
                    label="Message"
                    options={KIND_LABEL}
                    value={kind}
                    disabled={requestId !== null}
                    onChange={(next) => {
                      setKind(next);
                      setIncludeAlreadySent(false);
                    }}
                  />
                </div>
                {whatsApp && (account.data || !account.isError) ? <AccountLine account={account.data} /> : null}
              </div>
              {prepared === undefined ? (
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-4 w-56" />
                </div>
              ) : (
                <Breakdown
                  prepared={prepared}
                  kind={kind}
                  channel={channel}
                  includeAlreadySent={includeAlreadySent}
                  onIncludeAlreadySent={setIncludeAlreadySent}
                  disabled={requestId !== null}
                />
              )}
              {!whatsApp && recipients > FREE_PLAN_DAILY_LIMIT ? (
                <p
                  role="note"
                  className="rounded-md border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[12px] text-[#92400E]"
                >
                  Resend's free plan sends at most {FREE_PLAN_DAILY_LIMIT} emails a day. If you are on it, the rest of
                  these will fail.
                </p>
              ) : null}
              {split ? <p className="text-[12.5px] text-[#3F3F46]">{splitText(split)}</p> : null}
              {refusal ? (
                <p role="note" className="text-[12.5px] text-[#9F1239]">
                  {refusal}
                </p>
              ) : null}
              {whatsApp && cardsNotReady ? <DrawCardsButton /> : null}

              {requestId ? (
                <Confirm
                  kind={kind}
                  count={count}
                  when={split ? splitText(split) : `It starts right away and takes ${duration(recipients)}.`}
                  whatsApp={whatsApp}
                  starting={starting}
                  onBack={() => setRequestId(null)}
                  onSend={() => void start()}
                />
              ) : (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={PRIMARY_CLASS}
                      disabled={recipients === 0 || refusal !== undefined}
                      onClick={() => setRequestId(crypto.randomUUID())}
                    >
                      Send to {count}
                    </button>
                    {whatsApp ? null : <TestButton kind={kind} partyId={previewParty?.partyId} />}
                  </div>
                  {whatsApp ? <WhatsAppTest kind={kind} partyId={previewParty?.partyId} /> : null}
                </div>
              )}
            </>
          )}
        </div>

        <Preview
          kind={kind}
          channel={channel}
          parties={everyone}
          party={previewParty}
          onPick={setPreviewId}
          loading={prepared === undefined}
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

function Breakdown({
  prepared,
  kind,
  channel,
  includeAlreadySent,
  onIncludeAlreadySent,
  disabled,
}: {
  prepared: Prepared;
  kind: EmailKind;
  channel: Channel;
  includeAlreadySent: boolean;
  onIncludeAlreadySent: (include: boolean) => void;
  disabled: boolean;
}) {
  const whatsApp = channel === "whatsapp";
  const groups = new Map<SkipReason, Prepared["skipped"]>();
  for (const party of prepared.skipped) groups.set(party.reason, [...(groups.get(party.reason) ?? []), party]);
  const alreadySent = groups.get("alreadySent")?.length ?? 0;
  const remindedRecently = new Set(groups.get("remindedRecently")?.map((skip) => skip.partyId)).size;
  const numbers = new Map<PartyId, Prepared["recipients"]>();
  for (const row of prepared.recipients) numbers.set(row.partyId, [...(numbers.get(row.partyId) ?? []), row]);
  const recipients = prepared.recipients.length;

  return (
    <section aria-label="Recipients" className="flex flex-col gap-3">
      <p className="text-[13px]">
        <span className="text-[22px] leading-none font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
          {recipients}
        </span>{" "}
        {whatsApp
          ? `${recipients === 1 ? "number" : "numbers"} in ${partyCount(numbers.size)}`
          : recipients === 1
            ? "party"
            : "parties"}{" "}
        will get {KIND_NOUN[kind]}
      </p>

      {whatsApp && recipients > 0 ? (
        <details className="group rounded-md border border-[#E4E4E7] px-2.5 py-1.5">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[12.5px] text-[#3F3F46] [&::-webkit-details-marker]:hidden">
            <span>Who gets it</span>
            <span aria-hidden className="text-[#71717A] transition-transform group-open:rotate-180">
              ▾
            </span>
          </summary>
          <ul className="mt-1.5 flex max-h-40 flex-col gap-0.5 overflow-y-auto text-[12px] text-[#52525B]">
            {[...numbers].map(([partyId, rows]) => (
              <li key={partyId} className="flex flex-wrap justify-between gap-x-3">
                <span>{partyName(rows[0])}</span>
                <span className="text-[#71717A]" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rows.map((row) => displayPhone(row.number ?? "")).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {prepared.skipped.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-[12px] text-[#71717A]">
            {prepared.skipped.length} {whatsApp ? "left out" : "skipped"}
          </p>
          <ul className="flex flex-col gap-1">
            {[...groups].map(([reason, parties]) => (
              <li key={reason}>
                <details className="group rounded-md border border-[#E4E4E7] px-2.5 py-1.5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[12.5px] text-[#3F3F46] [&::-webkit-details-marker]:hidden">
                    <span>{reasonLabel(reason, channel)}</span>
                    <span
                      className="flex items-center gap-1.5 text-[#71717A]"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {parties.length}
                      <span aria-hidden className="transition-transform group-open:rotate-180">
                        ▾
                      </span>
                    </span>
                  </summary>
                  <ul className="mt-1.5 flex max-h-40 flex-col gap-0.5 overflow-y-auto text-[12px] text-[#52525B]">
                    {parties.map((party) => (
                      <li
                        key={`${party.partyId}:${party.number ?? ""}`}
                        className="flex flex-wrap justify-between gap-x-3"
                      >
                        <span>{partyName(party)}</span>
                        {party.number ? (
                          <span className="text-[#71717A]">
                            {reason === "unreadablePhone" ? party.number : displayPhone(party.number)}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {kind === "invite" && (alreadySent > 0 || includeAlreadySent) ? (
        <label className="flex items-center gap-2 text-[12.5px] text-[#3F3F46]">
          <input
            type="checkbox"
            checked={includeAlreadySent}
            disabled={disabled}
            onChange={(event) => onIncludeAlreadySent(event.target.checked)}
            className="size-3.5 accent-[#18181B]"
          />
          {whatsApp ? "Send again to numbers already sent it" : "Send again to parties already emailed it"}
        </label>
      ) : null}
      {kind === "reminder" && (remindedRecently > 0 || includeAlreadySent) ? (
        <label className="flex items-center gap-2 text-[12.5px] text-[#3F3F46]">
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

function Confirm({
  kind,
  count,
  when,
  whatsApp,
  starting,
  onBack,
  onSend,
}: {
  kind: EmailKind;
  count: string;
  when: string;
  whatsApp: boolean;
  starting: boolean;
  onBack: () => void;
  onSend: () => void;
}) {
  return (
    <div
      role="group"
      aria-label="Confirm"
      className="flex flex-col gap-3 rounded-lg border border-[#E4E4E7] bg-[#FAFAFA] p-3"
    >
      <p className="text-[13px] font-medium">
        Send {KIND_NOUN[kind]}
        {whatsApp ? " on WhatsApp" : ""} to {count}?
      </p>
      <p className="text-[12.5px] text-[#52525B]">{when} You can stop it while it runs.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY_CLASS} disabled={starting} onClick={onSend}>
          {starting ? <Spinner /> : null}
          Yes, send to {count}
        </button>
        <button type="button" className={CONTROL_CLASS} disabled={starting} onClick={onBack}>
          Back
        </button>
      </div>
    </div>
  );
}

function Progress({
  campaignId,
  kind,
  onClose,
}: {
  campaignId: Id<"campaigns">;
  kind: EmailKind;
  onClose: () => void;
}) {
  const campaigns = useQuery(api.admin.campaigns, {});
  const campaign = campaigns?.find((entry) => entry.campaignId === campaignId);

  if (!campaign) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-2 w-full" />
      </div>
    );
  }

  const whatsApp = campaign.channel === "whatsapp";
  const settled = campaign.sent + campaign.uncertain + campaign.failed + campaign.stopped + campaign.skipped.length;

  return (
    <section aria-label="Progress" className="flex flex-col gap-3">
      <h3 className="text-[15px] font-semibold">{progressTitle(campaign, kind)}</h3>
      <div
        role="progressbar"
        aria-label="Sent so far"
        aria-valuemin={0}
        aria-valuemax={campaign.total}
        aria-valuenow={settled}
        className="h-1.5 overflow-hidden rounded-full bg-[#F4F4F5]"
      >
        <div
          className="h-full rounded-full bg-[#18181B] transition-[width] duration-300"
          style={{ width: `${campaign.total === 0 ? 100 : (settled / campaign.total) * 100}%` }}
        />
      </div>
      <dl
        className={cn("grid gap-1.5 text-[12px]", whatsApp ? "grid-cols-3" : "grid-cols-4")}
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <Count label="Sent" value={campaign.sent} />
        {whatsApp ? (
          <>
            <Count label="Delivered" value={campaign.delivered ?? 0} />
            <Count label="Read" value={campaign.read ?? 0} />
          </>
        ) : null}
        <Count label="Skipped" value={campaign.skipped.length} />
        <Count label="Failed" value={campaign.failed} alarm />
        {campaign.status === "cancelled" ? (
          <Count label="Stopped" value={campaign.stopped} />
        ) : (
          <Count label={whatsApp ? "Waiting" : "Left"} value={campaign.remaining} />
        )}
      </dl>
      {whatsApp ? <p className="text-[12px] text-[#71717A]">Delivered and Read are part of Sent.</p> : null}
      {campaign.stopReason ? (
        <p role="note" className="text-[12.5px] font-medium text-[#9F1239]">
          {STOP_REASON[campaign.stopReason]}
        </p>
      ) : null}
      {campaign.skipped.length > 0 ? (
        <details className="group rounded-md border border-[#E4E4E7] px-2.5 py-1.5 text-[12.5px]">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[#3F3F46] [&::-webkit-details-marker]:hidden">
            {campaign.skipped.length} skipped at send time
            <span aria-hidden className="text-[#71717A] transition-transform group-open:rotate-180">
              ▾
            </span>
          </summary>
          <ul className="mt-1.5 flex max-h-40 flex-col gap-0.5 overflow-y-auto text-[12px] text-[#52525B]">
            {skippedLines(campaign).map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {campaign.status === "sending" ? (
        <StopButton campaignId={campaignId} channel={campaign.channel} />
      ) : (
        <p className="text-[12.5px] text-[#52525B]">
          {progressText(campaign)}.{" "}
          {whatsApp
            ? "Ticks show in each party's drawer as they come in."
            : "Opens and replies show on the pipeline as they come in."}
        </p>
      )}
      {campaign.status === "sending" ? (
        <p className="text-[12px] text-[#71717A]">You can close this. Sending carries on, and Recent sends shows it.</p>
      ) : (
        <button type="button" className={cn(CONTROL_CLASS, "w-fit")} onClick={onClose}>
          Close
        </button>
      )}
    </section>
  );
}

function Count({ label, value, alarm = false }: { label: string; value: number; alarm?: boolean }) {
  return (
    <div className="flex flex-col rounded-md border border-[#E4E4E7] px-2.5 py-1.5">
      <dt className="text-[#71717A]">{label}</dt>
      <dd
        className={cn(
          "text-[17px] font-semibold",
          alarm && value > 0 && "text-[#BE123C]",
          value === 0 && "text-[#A1A1AA]",
        )}
      >
        {value}
      </dd>
    </div>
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
          const { stopped } = await cancel({ campaignId });
          toast.success(
            stopped === 0
              ? "Everything had already gone out."
              : channel === "whatsapp"
                ? `Stopped. ${numberCount(stopped)} will not get it on WhatsApp.`
                : `Stopped. ${partyCount(stopped)} will not be emailed.`,
          );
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
