import type { FunctionReturnType } from "convex/server";

import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { z } from "zod";

import { api } from "@/../convex/_generated/api";
import { Conversation, messageText } from "@/components/admin/conversation";
import { TourLauncher } from "@/components/admin/guest-list-tour";
import { RelativeTime } from "@/components/admin/relative-time";
import { displayPhone } from "@/components/admin/whatsapp-composer";
import { Skeleton } from "@/components/ui/skeleton";
import { seo } from "@/lib/seo";
import { cn } from "@/lib/utils";

/** `c` is a conversation's key, not its number, so no phone number sits in a URL. */
export const Route = createFileRoute("/admin/messages")({
  head: () => ({
    meta: seo({
      title: "Messages",
      description: "WhatsApp messages from guests.",
      path: "/admin/messages",
      noPreview: true,
    }),
  }),
  validateSearch: z.object({ c: z.string().optional().catch(undefined) }),
  component: MessagesPage,
});

type Item = FunctionReturnType<typeof api.whatsapp.inbox.conversations>[number];

const who = (item: Item) => item.parties.map((party) => party.displayName).join(" and ") || displayPhone(item.phone);

function MessagesPage() {
  const { c } = Route.useSearch();
  const list = useQuery(api.whatsapp.inbox.conversations, {});
  const open = list?.find((item) => item.key === c);

  return (
    <main className="flex h-[calc(100dvh-60px)] min-h-0">
      <nav
        aria-label="Conversations"
        className={cn(
          "w-full shrink-0 flex-col overflow-y-auto border-[#E4E4E7] md:flex md:w-80 md:border-r",
          open ? "hidden" : "flex",
        )}
      >
        <div data-tour="inbox" className="flex items-center justify-between gap-2 px-4 pt-4 pb-2 sm:px-6">
          <h1 className="text-[15px] font-semibold">Messages</h1>
          {!open && <TourLauncher section="messages" />}
        </div>
        {list === undefined ? (
          <div className="flex flex-col gap-3 px-4 sm:px-6" aria-busy>
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-2/3" />
          </div>
        ) : list.length === 0 ? (
          <p className="px-4 text-[13px] text-[#71717A] sm:px-6">
            No messages yet. When a guest writes to the WhatsApp number, it shows up here.
          </p>
        ) : (
          list.map((item) => (
            <Link
              data-tour="thread"
              key={item.key}
              to="/admin/messages"
              search={{ c: item.key }}
              aria-current={item.key === c ? "page" : undefined}
              className="flex flex-col gap-0.5 border-b border-[#F4F4F5] px-4 py-2.5 outline-none hover:bg-[#FAFAFA] focus-visible:bg-[#F4F4F5] aria-[current=page]:bg-[#F4F4F5] sm:px-6"
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className={cn("truncate text-[13.5px]", item.unseen > 0 && "font-semibold")}>{who(item)}</span>
                <RelativeTime at={item.last.at} className="shrink-0 text-[12px] text-[#71717A]" />
              </span>
              <span className="flex items-center justify-between gap-3">
                <span className={cn("truncate text-[12.5px] text-[#71717A]", item.unseen > 0 && "text-[#18181B]")}>
                  {item.last.direction === "out" ? "You: " : ""}
                  {messageText(item.last)}
                </span>
                {item.unseen > 0 ? (
                  <span className="size-2 shrink-0 rounded-full bg-primary" role="img" aria-label="Not seen yet" />
                ) : null}
              </span>
            </Link>
          ))
        )}
      </nav>

      <section
        aria-label="Conversation"
        className={cn("min-w-0 flex-1 flex-col gap-3 p-4 sm:px-6 md:flex", open ? "flex" : "hidden")}
      >
        {open ? (
          <>
            <header data-tour="contact" className="flex flex-col gap-0.5">
              <Link
                to="/admin/messages"
                className="text-[12.5px] text-[#52525B] underline-offset-4 hover:underline md:hidden"
              >
                All messages
              </Link>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold">{who(open)}</h2>
                <TourLauncher section="conversation" />
              </div>
              {open.parties.length > 0 ? (
                <p className="text-[12.5px] text-[#71717A]">{displayPhone(open.phone)}</p>
              ) : null}
            </header>
            <Conversation key={open.phone} phone={open.phone} className="flex-1" />
          </>
        ) : list && list.length > 0 ? (
          <p className="m-auto text-[13px] text-[#71717A]">Choose a conversation to read it.</p>
        ) : null}
      </section>
    </main>
  );
}
