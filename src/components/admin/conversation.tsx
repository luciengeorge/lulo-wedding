import type { FunctionReturnType } from "convex/server";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { api } from "@/../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { convexErrorMessage } from "@/lib/convex-error";
import { SEND_STATUS_LABEL } from "@/lib/party-labels";
import { WHATSAPP_MAX_REPLY, WHATSAPP_REPLY_WINDOW_MS } from "@/lib/phones";
import { formatRelative } from "@/lib/relative-time";
import { cn } from "@/lib/utils";

import { RelativeTime, useNow } from "./relative-time";
import { WhatsAppBubble, WhatsAppTick } from "./whatsapp-composer";

type Message = FunctionReturnType<typeof api.whatsapp.inbox.conversation>[number];

/** Meta's download takes a moment after the message lands; past this, a file with no copy was not saved. */
const SAVING_MS = 2 * 60 * 1000;
const FILE_LABEL = { image: "Photo", sticker: "Sticker", audio: "Voice message", video: "Video", document: "Document" };

export function messageText({ kind, body }: Pick<Message, "kind" | "body">) {
  if (kind === "text" || kind === "button") return body ?? "";
  if (kind === "reaction") return `Reacted ${body ?? ""}`.trim();
  return kind === "other" ? "A message type we cannot show" : FILE_LABEL[kind];
}

function Content({ message }: { message: Message }) {
  const now = useNow();
  const { kind, body, mediaUrl } = message;
  if (kind === "text" || kind === "button") return <p className="whitespace-pre-line">{body}</p>;
  if (kind === "reaction" || kind === "other") return <p className="text-muted-foreground">{messageText(message)}</p>;
  if (!mediaUrl) {
    const saving = now - message._creationTime < SAVING_MS;
    return (
      <p className="text-muted-foreground">
        {FILE_LABEL[kind]}
        {saving ? ", saving it" : ", could not be saved"}
        {body ? `: ${body}` : ""}
      </p>
    );
  }
  return (
    <>
      {kind === "image" || kind === "sticker" ? (
        <img src={mediaUrl} alt={FILE_LABEL[kind]} className="h-56 rounded-md object-contain" />
      ) : kind === "video" ? (
        <video src={mediaUrl} controls className="h-56 rounded-md" />
      ) : kind === "audio" ? (
        <audio src={mediaUrl} controls className="max-w-full" />
      ) : (
        <a href={mediaUrl} target="_blank" rel="noreferrer" className="text-whatsapp-link underline underline-offset-2">
          {body ?? FILE_LABEL[kind]}
        </a>
      )}
      {body && kind !== "document" ? <p className="whitespace-pre-line">{body}</p> : null}
    </>
  );
}

/** Uncertain comes first: those rows also say "sent". */
function Status({ message }: { message: Message }) {
  if (message.uncertain) return <span className="text-destructive">May not have gone</span>;
  if (message.status === "failed") return <span className="text-destructive">Not sent: {message.error}</span>;
  if (!message.status || message.status === "queued") return <span>Sending</span>;
  return (
    <span>
      <WhatsAppTick status={message.status} />
      {SEND_STATUS_LABEL[message.status]}
    </span>
  );
}

function scrollToEnd(end: HTMLLIElement | null) {
  const list = end?.parentElement;
  if (list) list.scrollTop = list.scrollHeight;
}

function ReplyBox({ phone, lastInboundAt }: { phone: string; lastInboundAt: number | undefined }) {
  const reply = useMutation(api.whatsapp.inbox.replyWhatsApp);
  const now = useNow();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);

  if (lastInboundAt === undefined || now - lastInboundAt >= WHATSAPP_REPLY_WINDOW_MS) {
    return (
      <p className="text-[12.5px] text-muted-foreground">
        {lastInboundAt === undefined
          ? "They haven't written yet. WhatsApp only lets us reply after they write to us."
          : `They last wrote ${formatRelative(lastInboundAt, now)}. WhatsApp only lets us reply within 24 hours of their last message.`}
      </p>
    );
  }

  async function send() {
    setSending(true);
    try {
      await reply({ phone, text });
      setText("");
    } catch (error) {
      toast.error("Could not send your reply", { description: convexErrorMessage(error) });
    } finally {
      setSending(false);
    }
  }

  const canSend = text.trim() !== "" && !sending;

  return (
    <form
      aria-label="Reply on WhatsApp"
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <Textarea
        aria-label="Your reply"
        placeholder="Write a reply"
        maxLength={WHATSAPP_MAX_REPLY}
        readOnly={sending}
        value={text}
        onChange={(event) => setText(event.target.value)}
        enterKeyHint="send"
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          const box = event.currentTarget;
          if (event.metaKey || event.ctrlKey) {
            box.setRangeText("\n", box.selectionStart, box.selectionEnd, "end");
            setText(box.value);
          } else if (canSend) {
            box.form?.requestSubmit();
          }
        }}
        className="max-h-40 min-h-9 resize-none bg-background py-1.5 md:text-[13px]"
      />
      <Button type="submit" size="sm" disabled={!canSend}>
        {sending ? <Spinner /> : null}
        Send
      </Button>
    </form>
  );
}

function watchVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

const isVisible = () => document.visibilityState === "visible";

/** One number's WhatsApp messages and the reply box. Showing it marks what they wrote as seen. */
export function Conversation({ phone, className }: { phone: string; className?: string }) {
  const messages = useQuery(api.whatsapp.inbox.conversation, { phone });
  const markSeen = useMutation(api.whatsapp.inbox.markConversationSeen);
  const inbound = messages?.filter((message) => message.direction === "in") ?? [];
  // Keyed on the newest unseen message, so one that lands as an earlier mark settles is marked too.
  const unseen = inbound.filter((message) => message.seenAt === undefined).pop()?._id;
  const visible = useSyncExternalStore(watchVisibility, isVisible, () => false);

  useEffect(() => {
    if (unseen && visible) void markSeen({ phone });
  }, [unseen, visible, phone, markSeen]);

  if (messages === undefined) return <Skeleton className="h-24 w-full" aria-busy />;

  return (
    <div className={cn("flex min-h-0 flex-col gap-3", className)}>
      {messages.length > 0 ? (
        <ol className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto rounded-md bg-whatsapp-chat p-3">
          {messages.map((message) => (
            <li key={message._id} className="contents">
              <WhatsAppBubble
                mine={message.direction === "out"}
                className="max-w-[85%] shrink-0 gap-1 px-2.5 py-1.5 text-[14px] leading-[19px]"
              >
                <Content message={message} />
                <figcaption className="flex flex-wrap items-center justify-end gap-x-1.5 text-[11px] text-muted-foreground">
                  <RelativeTime at={message.at} />
                  {message.direction === "out" ? <Status message={message} /> : null}
                </figcaption>
              </WhatsAppBubble>
            </li>
          ))}
          {/* Mounts anew with each message, which is what scrolls the list to its end. */}
          <li key={messages.length} ref={scrollToEnd} aria-hidden />
        </ol>
      ) : (
        <p className="text-[12.5px] text-muted-foreground">No messages yet.</p>
      )}
      <ReplyBox
        phone={phone}
        lastInboundAt={inbound.length > 0 ? Math.max(...inbound.map((message) => message.at)) : undefined}
      />
    </div>
  );
}
