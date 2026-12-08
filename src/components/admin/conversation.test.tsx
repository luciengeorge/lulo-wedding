import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useQuery } from "convex/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Id } from "@/../convex/_generated/dataModel";

import { Conversation, messageText } from "./conversation";

const mocks = vi.hoisted(() => ({ reply: vi.fn(), markSeen: vi.fn() }));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: vi.fn(),
    useMutation: (ref: Parameters<typeof getFunctionName>[0]) =>
      getFunctionName(ref) === "whatsapp/inbox:markConversationSeen" ? mocks.markSeen : mocks.reply,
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

beforeEach(() => {
  counter = 0;
  vi.mocked(toast.error).mockClear();
  mocks.reply.mockReset().mockResolvedValue(null);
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
    ).toBeInTheDocument();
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

  it("shows an error and keeps the text when the send is refused", async () => {
    mocks.reply.mockRejectedValueOnce(new Error("Window closed"));
    show([row()]);
    const box = screen.getByRole("textbox", { name: "Your reply" });
    fireEvent.change(box, { target: { value: "Lovely" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Could not send your reply", expect.objectContaining({})),
    );
    expect(box).toHaveValue("Lovely");
  });

  it("says when they last wrote, and has no box, once 24 hours have passed", () => {
    show([row({ at: Date.now() - 2 * DAY })]);
    expect(
      screen.getByText(
        "They last wrote 2 days ago. WhatsApp only lets us reply within 24 hours of their last message.",
      ),
    ).toBeInTheDocument();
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

  it("gives the reason a send failed", () => {
    show([out({ status: "failed", error: "Number not on WhatsApp" })]);
    expect(screen.getByText("Not sent: Number not on WhatsApp")).toBeInTheDocument();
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

  it("says so for a type we cannot show", () => {
    expect(messageText({ kind: "other", body: undefined })).toBe("A message type we cannot show");
  });
});
