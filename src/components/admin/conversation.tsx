import type { OptimisticLocalStore } from "convex/browser";
import type { FunctionReturnType } from "convex/server";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import type { Id } from "@/../convex/_generated/dataModel";

import { api } from "@/../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { convexErrorMessage } from "@/lib/convex-error";
import { SEND_STATUS_LABEL } from "@/lib/party-labels";
import { WHATSAPP_MAX_REPLY, WHATSAPP_REPLY_WINDOW_MS } from "@/lib/phones";
import { formatRelative } from "@/lib/relative-time";
import { cn } from "@/lib/utils";

import { RelativeTime, useNow } from "./relative-time";
import { WhatsAppBubble, WhatsAppTick } from "./whatsapp-composer";

type Message = FunctionReturnType<typeof api.whatsapp.inbox.conversation>[number];
/** A reply the server refused, kept here so it can be sent again. */
type Unsent = { id: string; text: string; error: string };

/** Meta's download takes a moment after the message lands; past this, a file with no copy was not saved. */
const SAVING_MS = 2 * 60 * 1000;
const BUBBLE = "max-w-[85%] shrink-0 gap-1 px-2.5 py-1.5 text-[14px] leading-[19px]";
const CAPTION = "flex flex-wrap items-center justify-end gap-x-1.5 text-[11px] text-muted-foreground";
const FILE_LABEL = { image: "Photo", sticker: "Sticker", audio: "Voice message", video: "Video", document: "Document" };

export function messageText({ kind, body }: Pick<Message, "kind" | "body">) {
  if (kind === "text" || kind === "button") return body ?? "";
  if (kind === "reaction") return `Reacted ${body ?? ""}`.trim();
  if (kind === "location") return body ? `Location: ${body}` : "Location";
  if (kind === "contact") return body ? `Contact: ${body}` : "Contact";
  if (kind === "unsupported") return "A message WhatsApp does not pass on, like a poll or a view-once photo";
  return kind === "other" ? "A message type we cannot show" : FILE_LABEL[kind];
}

function Content({ message }: { message: Message }) {
  const now = useNow();
  const { kind, body, mediaUrl } = message;
  if (kind === "text" || kind === "button") return <p className="whitespace-pre-line">{body}</p>;
  if (kind === "location" && (body || message.latitude !== undefined)) {
    const query =
      message.latitude !== undefined && message.longitude !== undefined
        ? `${message.latitude},${message.longitude}`
        : (body ?? "");
    return (
      <a
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`}
        target="_blank"
        rel="noreferrer"
        className="text-whatsapp-link underline underline-offset-2"
      >
        {messageText(message)}
      </a>
    );
  }
  if (kind === "reaction" || kind === "location" || kind === "contact" || kind === "unsupported" || kind === "other") {
    return <p className="text-muted-foreground">{messageText(message)}</p>;
  }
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
  if (message.status === "failed") return <span className="text-destructive">Not sent</span>;
  if (!message.status || message.status === "queued") return <span>Sending</span>;
  return (
    <span>
      <WhatsAppTick status={message.status} />
      {SEND_STATUS_LABEL[message.status]}
    </span>
  );
}

function NotSent({ error, onRetry }: { error: string | undefined; onRetry?: () => void }) {
  return (
    <p className="flex items-center gap-1.5 self-end text-[12px] text-destructive">
      {error}
      {onRetry ? (
        <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </p>
  );
}

/** Puts a reply in the thread as sending before the server has it. */
function showReply(store: OptimisticLocalStore, { phone, text }: { phone: string; text: string }) {
  const current = store.getQuery(api.whatsapp.inbox.conversation, { phone });
  if (current === undefined) return;
  const now = Date.now();
  store.setQuery(api.whatsapp.inbox.conversation, { phone }, [
    ...current,
    {
      _id: crypto.randomUUID() as Id<"whatsappMessages">,
      _creationTime: now,
      phone,
      direction: "out",
      kind: "text",
      body: text,
      at: now,
      status: "queued",
      mediaUrl: null,
    },
  ]);
}

/** Moves a failed reply to the end of the thread as sending again. */
function showRetry(store: OptimisticLocalStore, phone: string, messageId: Id<"whatsappMessages">) {
  const current = store.getQuery(api.whatsapp.inbox.conversation, { phone });
  const failed = current?.find((message) => message._id === messageId);
  if (current === undefined || failed === undefined) return;
  store.setQuery(api.whatsapp.inbox.conversation, { phone }, [
    ...current.filter((message) => message._id !== messageId),
    { ...failed, status: "queued", at: Date.now(), error: undefined, errorCode: undefined, failedAt: undefined },
  ]);
}

function scrollToEnd(end: HTMLLIElement | null) {
  const list = end?.parentElement;
  if (list) list.scrollTop = list.scrollHeight;
}

const COARSE = "(pointer: coarse)";

function watchPointer(onChange: () => void) {
  const query = window.matchMedia(COARSE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const isTouch = () => window.matchMedia(COARSE).matches;

function ReplyBox({ lastInboundAt, onSend }: { lastInboundAt: number | undefined; onSend: (text: string) => void }) {
  const now = useNow();
  const [text, setText] = useState("");
  // On phones Return adds a line, as in WhatsApp, and the Send button sends.
  const touch = useSyncExternalStore(watchPointer, isTouch, () => false);

  if (lastInboundAt === undefined || now - lastInboundAt >= WHATSAPP_REPLY_WINDOW_MS) {
    return (
      <p data-tour="reply-unavailable" className="text-[12.5px] text-muted-foreground">
        {lastInboundAt === undefined
          ? "They haven't written yet. WhatsApp only lets us reply after they write to us."
          : `They last wrote ${formatRelative(lastInboundAt, now)}. WhatsApp only lets us reply within 24 hours of their last message.`}
      </p>
    );
  }

  const canSend = text.trim() !== "";

  return (
    <form
      data-tour="reply"
      aria-label="Reply on WhatsApp"
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSend(text.trim());
        setText("");
      }}
    >
      <Textarea
        aria-label="Your reply"
        placeholder="Write a reply"
        maxLength={WHATSAPP_MAX_REPLY}
        value={text}
        onChange={(event) => setText(event.target.value)}
        enterKeyHint={touch ? "enter" : "send"}
        onKeyDown={(event) => {
          if (touch || event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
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
  const [unsent, setUnsent] = useState<Unsent[]>([]);
  const reply = useMutation(api.whatsapp.inbox.replyWhatsApp).withOptimisticUpdate(showReply);
  const retry = useMutation(api.whatsapp.inbox.retryReply).withOptimisticUpdate((store, { messageId }) =>
    showRetry(store, phone, messageId),
  );
  const inbound = messages?.filter((message) => message.direction === "in") ?? [];
  // Keyed on the newest unseen message, so one that lands as an earlier mark settles is marked too.
  const unseen = inbound.filter((message) => message.seenAt === undefined).pop()?._id;
  const visible = useSyncExternalStore(watchVisibility, isVisible, () => false);

  useEffect(() => {
    if (unseen && visible) void markSeen({ phone });
  }, [unseen, visible, phone, markSeen]);

  if (messages === undefined) return <Skeleton className="h-24 w-full" aria-busy />;

  async function send(text: string) {
    try {
      await reply({ phone, text });
    } catch (error) {
      setUnsent((list) => [...list, { id: crypto.randomUUID(), text, error: convexErrorMessage(error) }]);
    }
  }

  function sendAgain({ id, text }: Unsent) {
    setUnsent((list) => list.filter((item) => item.id !== id));
    void send(text);
  }

  async function resend(messageId: Id<"whatsappMessages">) {
    try {
      await retry({ messageId });
    } catch (error) {
      toast.error("Could not send it again", { description: convexErrorMessage(error) });
    }
  }

  return (
    <div className={cn("flex min-h-0 flex-col gap-3", className)}>
      {messages.length > 0 || unsent.length > 0 ? (
        <ol className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto rounded-md bg-whatsapp-chat p-3">
          {messages.map((message) => (
            <li key={message._id} className="contents">
              <WhatsAppBubble mine={message.direction === "out"} className={BUBBLE}>
                <Content message={message} />
                <figcaption className={CAPTION}>
                  <RelativeTime at={message.at} />
                  {message.direction === "out" ? <Status message={message} /> : null}
                </figcaption>
              </WhatsAppBubble>
              {message.direction === "out" && message.status === "failed" ? (
                <NotSent
                  error={message.error}
                  onRetry={message.uncertain ? undefined : () => void resend(message._id)}
                />
              ) : null}
            </li>
          ))}
          {unsent.map((item) => (
            <li key={item.id} className="contents">
              <WhatsAppBubble mine className={BUBBLE}>
                <p className="whitespace-pre-line">{item.text}</p>
                <figcaption className={CAPTION}>
                  <span className="text-destructive">Not sent</span>
                </figcaption>
              </WhatsAppBubble>
              <NotSent error={item.error} onRetry={() => sendAgain(item)} />
            </li>
          ))}
          {/* Mounts anew with each message, which is what scrolls the list to its end. */}
          <li key={messages.length + unsent.length} ref={scrollToEnd} aria-hidden />
        </ol>
      ) : (
        <p className="text-[12.5px] text-muted-foreground">No messages yet.</p>
      )}
      <ReplyBox
        lastInboundAt={inbound.length > 0 ? Math.max(...inbound.map((message) => message.at)) : undefined}
        onSend={(text) => void send(text)}
      />
    </div>
  );
}
