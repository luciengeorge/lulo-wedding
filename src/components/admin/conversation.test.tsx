import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useQuery } from "convex/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Id } from "@/../convex/_generated/dataModel";

import { Conversation, messageText } from "./conversation";

type Updater = (store: unknown, args: unknown) => void;

const mocks = vi.hoisted(() => ({
  reply: vi.fn(),
  retry: vi.fn(),
  markSeen: vi.fn(),
  updates: {} as Record<string, Updater>,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: vi.fn(),
    useMutation: (ref: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(ref);
      const fn =
        name === "whatsapp/inbox:markConversationSeen"
          ? mocks.markSeen
          : name === "whatsapp/inbox:retryReply"
            ? mocks.retry
            : mocks.reply;
      return Object.assign(fn, {
        withOptimisticUpdate: (update: Updater) => {
          mocks.updates[name] = update;
          return fn;
        },
      });
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const PHONE = "+14165550123";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

type Row = Record<string, unknown>;

let counter = 0;
function row(overrides: Record<string, unknown> = {}): Row {
  counter += 1;
  return {
    _id: `m${counter}` as Id<"whatsappMessages">,
    _creationTime: Date.now(),
    phone: PHONE,
    direction: "in",
    kind: "text",
    body: "Hello",
    at: Date.now() - HOUR,
    seenAt: Date.now(),
    mediaUrl: null,
    ...overrides,
  };
}

function show(rows: Row[] | undefined) {
  vi.mocked(useQuery).mockReturnValue(rows as never);
  return render(<Conversation phone={PHONE} />);
}

let coarse = false;

beforeEach(() => {
  coarse = false;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)" && coarse,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  counter = 0;
  vi.mocked(toast.error).mockClear();
  mocks.reply.mockReset().mockResolvedValue(null);
  mocks.retry.mockReset().mockResolvedValue(null);
  mocks.markSeen.mockReset().mockResolvedValue(null);
});

describe("Conversation: states", () => {
  it("shows a placeholder while loading", () => {
    const { container } = show(undefined);
    expect(container.querySelector("[aria-busy]")).toBeInTheDocument();
    expect(screen.queryByText("No messages yet.")).not.toBeInTheDocument();
  });

  it("says no messages and no reply box for an empty thread", () => {
    show([]);
    expect(screen.getByText("No messages yet.")).toBeInTheDocument();
    expect(
      screen.getByText("They haven't written yet. WhatsApp only lets us reply after they write to us."),
    ).toHaveAttribute("data-tour", "reply-unavailable");
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
  });

  it("says they have not written when the thread holds only our messages", () => {
    show([row({ direction: "out", status: "sent", body: "Invite" })]);
    expect(
      screen.getByText("They haven't written yet. WhatsApp only lets us reply after they write to us."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
  });
});

describe("Conversation: replying", () => {
  it("keeps Send off while the box is empty", () => {
    show([row()]);
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Your reply" }), { target: { value: "   " } });
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
  });

  it("sends the text for the phone and clears the box", async () => {
    show([row()]);
    const box = screen.getByRole("textbox", { name: "Your reply" });
    fireEvent.change(box, { target: { value: "Lovely, thank you" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(mocks.reply).toHaveBeenCalledWith({ phone: PHONE, text: "Lovely, thank you" }));
    await waitFor(() => expect(box).toHaveValue(""));
  });

  it("sends on Enter, and does nothing on Enter while the box is empty", async () => {
    show([row()]);
    const box = screen.getByRole("textbox", { name: "Your reply" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(mocks.reply).not.toHaveBeenCalled();

    fireEvent.change(box, { target: { value: "Lovely" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(mocks.reply).toHaveBeenCalledWith({ phone: PHONE, text: "Lovely" }));
  });

  it.each(["metaKey", "ctrlKey"])("adds a new line at the caret on %s+Enter, without sending", (modifier) => {
    show([row()]);
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Your reply" });
    fireEvent.change(box, { target: { value: "Hi there" } });
    box.setSelectionRange(2, 2);
    fireEvent.keyDown(box, { key: "Enter", [modifier]: true });

    expect(box).toHaveValue("Hi\n there");
    expect(box.selectionStart).toBe(3);
    expect(mocks.reply).not.toHaveBeenCalled();
  });

  it("leaves Return to add a line on phones, so only the Send button sends", () => {
    coarse = true;
    show([row()]);
    const box = screen.getByRole("textbox", { name: "Your reply" });
    expect(box).toHaveAttribute("enterkeyhint", "enter");
    fireEvent.change(box, { target: { value: "Lovely" } });

    expect(fireEvent.keyDown(box, { key: "Enter" })).toBe(true);
    expect(mocks.reply).not.toHaveBeenCalled();
  });

  it("keeps a refused reply in the thread, with the reason and a way to send it again", async () => {
    mocks.reply.mockRejectedValueOnce(new Error("Window closed"));
    show([row()]);
    const box = screen.getByRole("textbox", { name: "Your reply" });
    fireEvent.change(box, { target: { value: "Lovely" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Window closed")).toBeInTheDocument();
    expect(box).toHaveValue("");
    expect(screen.getByText("Lovely")).toBeInTheDocument();
    expect(screen.getByText("Not sent")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocks.reply).toHaveBeenCalledTimes(2));
    expect(mocks.reply).toHaveBeenLastCalledWith({ phone: PHONE, text: "Lovely" });
    await waitFor(() => expect(screen.queryByText("Window closed")).not.toBeInTheDocument());
  });

  it("adds the reply to the thread as Sending before the server answers", () => {
    show([row()]);
    let value: Row[] | undefined = [row()];
    const store = {
      getQuery: (_: unknown, args: { phone: string }) => (args.phone === PHONE ? value : undefined),
      setQuery: (_: unknown, __: unknown, next: Row[]) => {
        value = next;
      },
    };
    mocks.updates["whatsapp/inbox:replyWhatsApp"](store, { phone: PHONE, text: "Hi" });
    expect(value).toHaveLength(2);
    expect(value?.at(-1)).toMatchObject({ direction: "out", kind: "text", body: "Hi", status: "queued" });
  });

  it("says when they last wrote, and has no box, once 24 hours have passed", () => {
    show([row({ at: Date.now() - 2 * DAY })]);
    expect(
      screen.getByText(
        "They last wrote 2 days ago. WhatsApp only lets us reply within 24 hours of their last message.",
      ),
    ).toHaveAttribute("data-tour", "reply-unavailable");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send" })).not.toBeInTheDocument();
  });
});

describe("Conversation: marking seen", () => {
  it("marks the thread seen once when a message from them is unseen", async () => {
    const { rerender } = show([row({ seenAt: undefined })]);
    await waitFor(() => expect(mocks.markSeen).toHaveBeenCalledWith({ phone: PHONE }));
    rerender(<Conversation phone={PHONE} />);
    expect(mocks.markSeen).toHaveBeenCalledTimes(1);
  });

  it("waits while the tab is hidden, and marks when it becomes visible", async () => {
    const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    try {
      show([row({ seenAt: undefined })]);
      expect(mocks.markSeen).not.toHaveBeenCalled();

      state.mockReturnValue("visible");
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await waitFor(() => expect(mocks.markSeen).toHaveBeenCalledWith({ phone: PHONE }));
      expect(mocks.markSeen).toHaveBeenCalledTimes(1);
    } finally {
      state.mockRestore();
    }
  });

  it("does not mark anything when every message is seen", () => {
    show([row(), row({ direction: "out", status: "sent", seenAt: undefined })]);
    expect(mocks.markSeen).not.toHaveBeenCalled();
  });
});

describe("Conversation: bubbles", () => {
  it("shows text", () => {
    show([row({ body: "See you there!" })]);
    expect(screen.getByText("See you there!")).toBeInTheDocument();
  });

  it("shows an image from its url", () => {
    show([row({ kind: "image", body: "Us", mediaUrl: "https://files.test/a.png" })]);
    expect(screen.getByRole("img", { name: "Photo" })).toHaveAttribute("src", "https://files.test/a.png");
    expect(screen.getByText("Us")).toBeInTheDocument();
  });

  it("links a document by its file name", () => {
    show([row({ kind: "document", body: "menu.pdf", mediaUrl: "https://files.test/menu.pdf" })]);
    expect(screen.getByRole("link", { name: "menu.pdf" })).toHaveAttribute("href", "https://files.test/menu.pdf");
  });

  it("says a file could not be saved once it is old and has no copy", () => {
    show([row({ kind: "image", _creationTime: Date.now() - HOUR })]);
    expect(screen.getByText(/Photo, could not be saved/)).toBeInTheDocument();
  });

  it("says a fresh file with no copy is still being saved", () => {
    show([row({ kind: "image", _creationTime: Date.now() })]);
    expect(screen.getByText(/Photo, saving it/)).toBeInTheDocument();
  });

  it("links a shared location to its exact point, under its name", () => {
    show([row({ kind: "location", body: "Mzaar", latitude: 34, longitude: 35.8 })]);
    expect(screen.getByRole("link", { name: "Location: Mzaar" })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=34%2C35.8",
    );
  });

  it("names a reaction and an unknown message type", () => {
    show([row({ kind: "reaction", body: "👍" }), row({ kind: "other", body: undefined })]);
    expect(screen.getByText("Reacted 👍")).toBeInTheDocument();
    expect(screen.getByText("A message type we cannot show")).toBeInTheDocument();
  });
});

describe("Conversation: our messages", () => {
  const out = (overrides: Record<string, unknown>) => row({ direction: "out", body: "Reply", ...overrides });

  it("reads Sending for a queued reply and for one with no status yet", () => {
    show([out({ status: "queued" }), out({ status: undefined })]);
    expect(screen.getAllByText("Sending")).toHaveLength(2);
  });

  it.each([
    ["sent", "Sent"],
    ["delivered", "Delivered"],
    ["read", "Read"],
  ])("reads %s as %s", (status, label) => {
    show([out({ status })]);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("gives the reason a send failed, and sends it again on Try again", async () => {
    const failed = out({ status: "failed", error: "Number not on WhatsApp" });
    show([failed]);
    expect(screen.getByText("Not sent")).toBeInTheDocument();
    expect(screen.getByText("Number not on WhatsApp")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocks.retry).toHaveBeenCalledWith({ messageId: failed._id }));
  });

  it("says so when sending again is refused", async () => {
    mocks.retry.mockRejectedValueOnce(new Error("Window closed"));
    show([out({ status: "failed", error: "Number not on WhatsApp" })]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Could not send it again", { description: "Window closed" }),
    );
  });

  it("offers no Try again on a reply that may have gone", () => {
    show([out({ status: "failed", uncertain: true, error: "Timed out" })]);
    expect(screen.getByText("Timed out")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("moves a retried reply to the end as Sending, with its error cleared", () => {
    const failed = out({ status: "failed", error: "Number not on WhatsApp", failedAt: Date.now() });
    show([failed]);
    let value: Row[] | undefined = [failed, row()];
    const store = {
      getQuery: () => value,
      setQuery: (_: unknown, __: unknown, next: Row[]) => {
        value = next;
      },
    };
    mocks.updates["whatsapp/inbox:retryReply"](store, { messageId: failed._id });
    expect(value).toHaveLength(2);
    expect(value?.at(-1)).toMatchObject({ _id: failed._id, status: "queued", error: undefined, failedAt: undefined });
  });

  it("says a reply may not have gone, ahead of its sent status", () => {
    show([out({ status: "sent", uncertain: true })]);
    expect(screen.getByText("May not have gone")).toBeInTheDocument();
    expect(screen.queryByText("Sent")).not.toBeInTheDocument();
  });
});

describe("messageText", () => {
  it("returns the body for text and buttons", () => {
    expect(messageText({ kind: "text", body: "Hi" })).toBe("Hi");
    expect(messageText({ kind: "button", body: "Yes" })).toBe("Yes");
    expect(messageText({ kind: "text", body: undefined })).toBe("");
  });

  it("names a reaction, with or without its emoji", () => {
    expect(messageText({ kind: "reaction", body: "👍" })).toBe("Reacted 👍");
    expect(messageText({ kind: "reaction", body: undefined })).toBe("Reacted");
  });

  it("names each kind of file", () => {
    expect(messageText({ kind: "image", body: "Us" })).toBe("Photo");
    expect(messageText({ kind: "sticker", body: undefined })).toBe("Sticker");
    expect(messageText({ kind: "audio", body: undefined })).toBe("Voice message");
    expect(messageText({ kind: "video", body: undefined })).toBe("Video");
    expect(messageText({ kind: "document", body: "menu.pdf" })).toBe("Document");
  });

  it("names a place and a contact card, with or without what they hold", () => {
    expect(messageText({ kind: "location", body: "Mzaar, Faraya" })).toBe("Location: Mzaar, Faraya");
    expect(messageText({ kind: "location", body: undefined })).toBe("Location");
    expect(messageText({ kind: "contact", body: "Rae Haddad" })).toBe("Contact: Rae Haddad");
    expect(messageText({ kind: "contact", body: undefined })).toBe("Contact");
  });

  it("says what WhatsApp would not pass on", () => {
    expect(messageText({ kind: "unsupported", body: undefined })).toBe(
      "A message WhatsApp does not pass on, like a poll or a view-once photo",
    );
  });

  it("says so for a type we cannot show", () => {
    expect(messageText({ kind: "other", body: undefined })).toBe("A message type we cannot show");
  });
});
