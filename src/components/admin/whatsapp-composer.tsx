import { LinkSquare02Icon, Tick02Icon, TickDouble02Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery as useTanStackQuery } from "@tanstack/react-query";
import { useAction, useQuery } from "convex/react";
import { parsePhoneNumberFromString } from "libphonenumber-js/min";
import { type ComponentProps, useState } from "react";
import { toast } from "sonner";

import type { Id } from "@/../convex/_generated/dataModel";

import { api } from "@/../convex/_generated/api";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { convexErrorMessage } from "@/lib/convex-error";
import { cn } from "@/lib/utils";

type PartyId = Id<"parties">;
type Kind = "invite" | "reminder";
export type WhatsAppMessage = {
  displayName: string;
  events: string[];
  replyBy: string;
  imageUrl: string | null;
  standIn: boolean;
};

/**
 * The approved templates' body, as Meta holds them. Each template writes its own bullets where
 * {{events}} stands. A test pins it, so a change here is a change there.
 */
export const WHATSAPP_BODY =
  "Dear {{display_name}},\n\nWe are getting married in Lebanon, and we would love you to be there.\n\nYou are invited to:\n{{events}}\n\nEverything is on our site, lauralucien.com. To open it, enter your first and last name and the password {{password}}\n\n{{reply_by}}\n\nWith love, Laura & Lucien";
/** The reminder template's body. {{reply_by}} is a whole sentence ("Please reply by …"). */
export const WHATSAPP_REMINDER_BODY =
  "Hi {{display_name}}, a gentle nudge from Laura & Lucien. We'd love to know if you can make it. {{reply_by}} The password for the site is {{password}}.";
/** The preview never holds the real password. */
const PASSWORD_MASK = "••••••";
const WHATSAPP_BUTTON = "Reply to our invitation";

const TEST_NUMBER_KEY = "admin.whatsappTestNumber";
const QUALITY_LABEL = { green: "Green", yellow: "Yellow", red: "Red" } as const;
const CONTROL_CLASS =
  "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-3 text-[12.5px] text-[#18181B] outline-none hover:bg-[#F4F4F5] focus-visible:ring-2 focus-visible:ring-[#A1A1AA] disabled:pointer-events-none disabled:opacity-50";

export function numberCount(count: number) {
  return `${count} ${count === 1 ? "number" : "numbers"}`;
}

export function displayPhone(number: string) {
  return parsePhoneNumberFromString(number)?.formatInternational() ?? number;
}

const clock = (at: number) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

function dayWord(at: number, now: number) {
  const midnight = (time: number) => new Date(time).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(at) - midnight(now)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  const format: Intl.DateTimeFormatOptions =
    days >= 7 ? { weekday: "long", day: "numeric", month: "long" } : { weekday: "long" };
  return `on ${new Date(at).toLocaleDateString("en-GB", format)}`;
}

export function slotText(at: number, now = Date.now()) {
  return `${dayWord(at, now)} at ${clock(at)}`;
}

export function splitText(
  split: { now: number; later: number; firstLaterAt?: number; lastAt?: number },
  now = Date.now(),
) {
  const go = (count: number) => `${count} ${count === 1 ? "goes" : "go"}`;
  if (split.later === 0 || split.firstLaterAt === undefined) {
    return split.now === 1 ? "It goes now." : `All ${split.now} go now.`;
  }
  const firstDay = dayWord(split.firstLaterAt, now);
  const lastDay = split.lastAt === undefined ? firstDay : dayWord(split.lastAt, now);
  const lastNote = lastDay === firstDay ? "" : `, the last ${lastDay}`;
  const later = `${go(split.later)} ${firstDay} from ${clock(split.firstLaterAt)}${lastNote}.`;
  return split.now === 0 ? later : `${go(split.now)} now. ${later}`;
}

function fillBody({ displayName, events, replyBy }: WhatsAppMessage, kind: Kind) {
  return (kind === "reminder" ? WHATSAPP_REMINDER_BODY : WHATSAPP_BODY)
    .replace("{{display_name}}", () => displayName)
    .replace("{{events}}", () => events.map((line) => `• ${line}`).join("\n"))
    .replace("{{password}}", () => PASSWORD_MASK)
    .replace("{{reply_by}}", () => replyBy);
}

export function WhatsAppBubble({ mine, className, ...props }: ComponentProps<"figure"> & { mine?: boolean }) {
  return (
    <figure
      className={cn(
        "flex flex-col overflow-hidden rounded-lg text-foreground shadow-[0_1px_0.5px_rgba(11,20,26,0.13)]",
        mine ? "self-end rounded-tr-none bg-whatsapp-mine" : "self-start rounded-tl-none bg-whatsapp-bubble",
        className,
      )}
      {...props}
    />
  );
}

export function WhatsAppTick({ status }: { status: "sent" | "delivered" | "read" }) {
  return (
    <HugeiconsIcon
      icon={status === "sent" ? Tick02Icon : TickDouble02Icon}
      size={14}
      strokeWidth={1.75}
      aria-hidden
      className={cn("mr-1 inline-block align-[-3px]", status === "read" && "text-whatsapp-read")}
    />
  );
}

export function WhatsAppPreview({ message, kind = "invite" }: { message: WhatsAppMessage; kind?: Kind }) {
  return (
    <div className="flex justify-center rounded-md bg-whatsapp-chat px-3 py-5 sm:px-6 sm:py-8">
      <WhatsAppBubble aria-label="WhatsApp message" className="w-full max-w-[340px]">
        {kind === "invite" ? <CardHeader message={message} /> : null}
        <p className="px-2.5 pt-1.5 pb-2.5 text-[14px] leading-[19px] whitespace-pre-line">{fillBody(message, kind)}</p>
        <div className="flex h-10 items-center justify-center gap-1.5 border-t border-border text-[14px] font-medium text-whatsapp-link">
          <HugeiconsIcon icon={LinkSquare02Icon} size={15} strokeWidth={1.75} aria-hidden />
          {WHATSAPP_BUTTON}
        </div>
      </WhatsAppBubble>
    </div>
  );
}

function CardHeader({ message }: { message: WhatsAppMessage }) {
  return (
    <div className="relative p-1 pb-0">
      {message.imageUrl ? (
        <img src={message.imageUrl} alt="The invitation card" className="aspect-[4/5] w-full rounded-md object-cover" />
      ) : (
        <div className="flex aspect-[4/5] w-full items-center justify-center rounded-md bg-muted text-[13px] text-muted-foreground">
          Card not drawn yet
        </div>
      )}
      {message.standIn ? (
        <span className="absolute top-3 left-3 rounded bg-background/90 px-1.5 py-0.5 text-[11px] text-muted-foreground">
          Stand-in card
        </span>
      ) : null}
    </div>
  );
}

export function WhatsAppPartyPreview({ partyId, kind = "invite" }: { partyId: PartyId | undefined; kind?: Kind }) {
  const message = useQuery(api.whatsapp.send.preview, partyId ? { partyId } : "skip");
  if (!message) return <Skeleton className="h-[720px] w-full" />;
  return <WhatsAppPreview message={message} kind={kind} />;
}

export function useWhatsAppAccount(enabled: boolean) {
  const read = useAction(api.whatsapp.send.whatsAppAccount);
  return useTanStackQuery({
    queryKey: ["whatsapp-account"],
    queryFn: () => read({}),
    enabled,
    staleTime: 60_000,
  });
}

export function AccountLine({
  account,
}: {
  account: { limit: number; quality: "green" | "yellow" | "red" | "unknown" } | undefined;
}) {
  if (!account) return <Skeleton className="h-4 w-56" />;
  return (
    <p className="text-[12px] text-pretty text-[#71717A]">
      {account.quality === "unknown" ? (
        "Number quality not known yet"
      ) : (
        <>
          Number quality:{" "}
          <span className={cn(account.quality === "green" ? "text-[#3F3F46]" : "font-medium text-[#9F1239]")}>
            {QUALITY_LABEL[account.quality]}
          </span>
        </>
      )}{" "}
      · up to {account.limit.toLocaleString("en-GB")} people a day
    </p>
  );
}

function readTestNumber() {
  try {
    return localStorage.getItem(TEST_NUMBER_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveTestNumber(number: string) {
  try {
    localStorage.setItem(TEST_NUMBER_KEY, number);
  } catch {
    // Private windows can refuse storage; the number is then typed again next time.
  }
}

export function WhatsAppTest({ partyId, kind = "invite" }: { partyId: PartyId | undefined; kind?: Kind }) {
  const sendTest = useAction(api.whatsapp.send.sendTestWhatsApp);
  const [to, setTo] = useState(readTestNumber);
  const [sending, setSending] = useState(false);

  async function send() {
    if (!partyId) return;
    const number = to.trim();
    saveTestNumber(number);
    setSending(true);
    try {
      const result = await sendTest({ partyId, to: number, kind });
      if (result.ok) {
        toast.success(`Test sent to the number ending ${number.replace(/\D/g, "").slice(-4)}`, {
          description: "Only that number gets it. The party does not.",
        });
      } else {
        toast.error("Could not send the test", { description: result.reason });
      }
    } catch (error) {
      toast.error("Could not send the test", { description: convexErrorMessage(error) });
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      aria-label="Send a test"
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <label htmlFor="whatsapp-test-number" className="text-[12px] text-[#71717A]">
        Test number
      </label>
      <div className="flex gap-2">
        <Input
          id="whatsapp-test-number"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={to}
          onChange={(event) => setTo(event.target.value)}
          aria-describedby="whatsapp-test-hint"
          className="h-8 bg-[#FFFFFF] text-[12.5px] md:text-[12.5px]"
        />
        <button type="submit" className={CONTROL_CLASS} disabled={!partyId || to.trim() === "" || sending}>
          {sending ? <Spinner /> : null}
          Send test
        </button>
      </div>
      <p id="whatsapp-test-hint" className="text-[11.5px] text-[#71717A]">
        With the country code, like +44. Only this number gets it.
      </p>
    </form>
  );
}
