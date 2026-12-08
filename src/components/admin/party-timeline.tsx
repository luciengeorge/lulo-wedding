import type { FunctionReturnType } from "convex/server";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

import type { Id } from "@/../convex/_generated/dataModel";

import { api } from "@/../convex/_generated/api";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { convexErrorMessage } from "@/lib/convex-error";
import { SEND_STATUS_LABEL, SEND_STATUS_PROBLEM } from "@/lib/party-labels";
import { cn } from "@/lib/utils";

import { Conversation } from "./conversation";
import { RelativeTime } from "./relative-time";
import { displayPhone, slotText, WhatsAppTick } from "./whatsapp-composer";

export type ActivityItem = FunctionReturnType<typeof api.admin.partyActivity>[number];
type SendItem = Extract<ActivityItem, { type: "send" }>;
type VisitItem = Extract<ActivityItem, { type: "visit" }>;
type Detail = { text: string; at?: number; problem?: boolean; tick?: "sent" | "delivered" | "read" };

const KIND_LABEL: Record<SendItem["kind"], string> = {
  invite: "Invitation",
  update: "Update",
  receipt: "Reply receipt",
  reminder: "Reminder",
};

const VISIT_SOURCE: Record<VisitItem["source"], string> = {
  link: "from their link",
  email: "from an email",
  whatsapp: "from a WhatsApp message",
  lookup: "after finding their name",
  remembered: "on a device that remembered them",
};

function sendTitle(send: SendItem): string {
  const kind = KIND_LABEL[send.kind];
  if (send.channel === "whatsapp") {
    return send.to ? `${kind} on WhatsApp to ${displayPhone(send.to)}` : `${kind} sent on WhatsApp`;
  }
  if (send.status === "cancelled") return send.to ? `${kind} to ${send.to} not sent` : `${kind} not sent`;
  return send.to ? `${kind} emailed to ${send.to}` : `${kind} emailed`;
}

function times(count: number) {
  return count === 1 ? "once" : `${count} times`;
}

/** Opens are a hint, not proof: some mail apps fetch every image the moment a message lands. */
function sendDetails(send: SendItem): Detail[] {
  if (send.channel === "whatsapp") return send.to ? whatsAppDetails(send) : [];
  const details: Detail[] = [];
  if (send.deliveredAt !== undefined) details.push({ text: "Delivered", at: send.deliveredAt });
  if (send.openCount > 0) details.push({ text: `Opened ${times(send.openCount)}, last`, at: send.lastOpenedAt });
  if (send.clickCount > 0)
    details.push({ text: `Link clicked ${times(send.clickCount)}, last`, at: send.lastClickedAt });
  if (send.bouncedAt !== undefined) {
    details.push({
      text: `Bounced${send.bounceReason ? `: ${send.bounceReason}` : ""}`,
      at: send.bouncedAt,
      problem: true,
    });
  }
  if (send.complainedAt !== undefined) details.push({ text: "Marked as spam", at: send.complainedAt, problem: true });
  if (send.failedAt !== undefined) {
    details.push({ text: `Failed${send.error ? `: ${send.error}` : ""}`, at: send.failedAt, problem: true });
  }
  if (details.length === 0) {
    details.push({ text: SEND_STATUS_LABEL[send.status], problem: SEND_STATUS_PROBLEM.has(send.status) });
  }
  return details;
}

/** Uncertain comes first: those rows also say "sent". */
function whatsAppDetails(send: SendItem): Detail[] {
  if (send.uncertain) return [{ text: "May not have gone", problem: true }];
  if (send.status === "queued") {
    return [{ text: send.at > Date.now() ? `Waiting, goes ${slotText(send.at)}` : SEND_STATUS_LABEL.queued }];
  }
  if (send.status === "failed") {
    return [{ text: `Failed${send.error ? `: ${send.error}` : ""}`, at: send.failedAt, problem: true }];
  }
  if (send.status === "cancelled") return [{ text: send.error ?? SEND_STATUS_LABEL.cancelled }];
  const ticks: Detail[] = [{ text: "Sent", tick: "sent" }];
  if (send.deliveredAt !== undefined) ticks.push({ text: "Delivered", at: send.deliveredAt, tick: "delivered" });
  if (send.readAt !== undefined) ticks.push({ text: "Read", at: send.readAt, tick: "read" });
  return ticks;
}

/** The row's own time is when it went, so a WhatsApp message that has not gone shows none. */
function showsTime(item: ActivityItem) {
  return !(
    item.type === "send" &&
    item.channel === "whatsapp" &&
    (item.status === "queued" || item.status === "cancelled")
  );
}

function SendAgain({ sendId }: { sendId: SendItem["sendId"] }) {
  const resend = useMutation(api.admin.resendWhatsApp);
  const [sending, setSending] = useState(false);
  return (
    <button
      type="button"
      className="inline-flex h-7 w-fit items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 text-[12px] text-[#18181B] outline-none hover:bg-[#F4F4F5] focus-visible:ring-2 focus-visible:ring-[#A1A1AA] disabled:pointer-events-none disabled:opacity-50"
      disabled={sending}
      onClick={async () => {
        setSending(true);
        try {
          await resend({ sendId });
        } catch (error) {
          toast.error("Could not send it again", { description: convexErrorMessage(error) });
        } finally {
          setSending(false);
        }
      }}
    >
      {sending ? <Spinner /> : null}
      Send again
    </button>
  );
}

export function PartyTimeline({ items }: { items: ActivityItem[] }) {
  if (items.length === 0) {
    return <p className="text-[13px] text-[#71717A]">Nothing yet. No messages recorded and no visits to their link.</p>;
  }

  return (
    <ol className="flex flex-col">
      {items.map((item) => (
        <li
          key={item.type === "send" ? `send-${item.sendId}` : `visit-${item.at}-${item.source}`}
          className="relative flex gap-3 pb-5 last:pb-0"
        >
          {/* The rail: a dot per event, joined by a hairline down to the next. */}
          <span aria-hidden className="relative flex w-3 shrink-0 justify-center">
            <span
              className={cn(
                "mt-[5px] size-2 rounded-full",
                item.type === "visit" ? "bg-[#18181B]" : "border border-[#A1A1AA] bg-[#FFFFFF]",
              )}
            />
            <span className="absolute top-4 bottom-[-4px] w-px bg-[#E4E4E7] in-[li:last-child]:hidden" />
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-[13px] text-[#18181B]">
              {item.type === "send" ? sendTitle(item) : `Opened their invitation ${VISIT_SOURCE[item.source]}`}
            </p>
            {showsTime(item) ? <RelativeTime at={item.at} className="text-[12px] text-[#71717A]" /> : null}
            {item.type === "send"
              ? sendDetails(item).map((detail) => (
                  <p
                    key={detail.text}
                    className={cn("text-[12px]", detail.problem ? "text-[#9F1239]" : "text-[#52525B]")}
                  >
                    {detail.tick ? <WhatsAppTick status={detail.tick} /> : null}
                    {detail.text}
                    {detail.at !== undefined ? (
                      <>
                        {" "}
                        <RelativeTime at={detail.at} />
                      </>
                    ) : null}
                  </p>
                ))
              : null}
            {item.type === "send" && item.uncertain ? <SendAgain sendId={item.sendId} /> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** One party's messages and visits, in a drawer over the engagement table. */
export function PartyTimelineSheet({
  party,
  onClose,
}: {
  party: { partyId: Id<"parties">; displayName: string } | null;
  onClose: () => void;
}) {
  return (
    <Sheet open={party !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent className="w-full overflow-y-auto bg-[#FFFFFF] text-[#18181B] sm:max-w-md">
        {party ? <TimelineBody partyId={party.partyId} displayName={party.displayName} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function TimelineBody({ partyId, displayName }: { partyId: Id<"parties">; displayName: string }) {
  const items = useQuery(api.admin.partyActivity, { partyId });
  const phones = useQuery(api.whatsapp.inbox.partyWhatsAppNumbers, { partyId });
  const card = useQuery(api.whatsapp.send.preview, { partyId });

  return (
    <>
      <SheetHeader className="border-b border-[#E4E4E7] pr-12">
        <SheetTitle className="text-[15px] font-semibold">{displayName}</SheetTitle>
        <SheetDescription className="text-[12.5px] text-[#71717A]">
          Messages and visits to their link, newest first. Hover a time for the exact date.
        </SheetDescription>
      </SheetHeader>
      <div className="px-4 pb-6">
        {items === undefined ? (
          <div className="flex flex-col gap-4" aria-busy>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-2/3" />
          </div>
        ) : (
          <PartyTimeline items={items} />
        )}
        {phones?.map((phone) => (
          <section key={phone} className="mt-6 flex flex-col gap-2 border-t border-[#E4E4E7] pt-4">
            <h3 className="text-[13px] font-medium">WhatsApp with {displayPhone(phone)}</h3>
            <Conversation phone={phone} className="max-h-[28rem]" />
          </section>
        ))}
        {card ? (
          <section className="mt-6 flex flex-col gap-2 border-t border-[#E4E4E7] pt-4">
            <h3 className="text-[13px] font-medium">
              {card.standIn ? "Invitation card (stand-in)" : "Invitation card"}
            </h3>
            {card.imageUrl ? (
              <img
                src={card.imageUrl}
                alt="The invitation card"
                className="aspect-[4/5] w-48 rounded-md border border-[#E4E4E7]"
              />
            ) : (
              <p className="text-[12.5px] text-[#71717A]">Not drawn yet. Press Draw cards in the WhatsApp composer.</p>
            )}
          </section>
        ) : null}
      </div>
    </>
  );
}
