import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ActivityItem } from "./party-timeline";

import { PartyTimeline } from "./party-timeline";

vi.mock("convex/react", () => ({ useQuery: vi.fn(), useMutation: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const day = 24 * 60 * 60 * 1000;
const now = Date.now();

type SendItem = Extract<ActivityItem, { type: "send" }>;

const email: SendItem = {
  type: "send",
  at: now - 3 * day,
  sendId: "s1" as SendItem["sendId"],
  channel: "email",
  kind: "invite",
  to: "rae@example.com",
  status: "delivered",
  deliveredAt: now - 3 * day,
  firstOpenedAt: now - 3 * day,
  openCount: 2,
  lastOpenedAt: now - 2 * day,
  clickCount: 0,
  firstClickedAt: undefined,
  lastClickedAt: undefined,
  bouncedAt: undefined,
  bounceReason: undefined,
  complainedAt: undefined,
  failedAt: undefined,
  error: undefined,
  readAt: undefined,
  uncertain: undefined,
};

describe("PartyTimeline", () => {
  it("tells the story of an email: sent, delivered, opened", () => {
    render(<PartyTimeline items={[email]} />);
    expect(screen.getByText("Invitation emailed to rae@example.com")).toBeInTheDocument();
    expect(screen.getByText(/^Delivered/)).toBeInTheDocument();
    expect(screen.getByText(/Opened 2 times, last/)).toHaveTextContent("2 days ago");
  });

  it("names a WhatsApp send and how a visit arrived", () => {
    render(
      <PartyTimeline
        items={[
          { type: "visit", at: now - day, source: "lookup", sendId: undefined },
          { ...email, sendId: "s2" as SendItem["sendId"], channel: "whatsapp", to: undefined },
        ]}
      />,
    );
    expect(screen.getByText("Opened their invitation after finding their name")).toBeInTheDocument();
    expect(screen.getByText("Invitation sent on WhatsApp")).toBeInTheDocument();
    expect(screen.queryByText(/^Delivered/)).not.toBeInTheDocument();
  });

  it("puts a bounce in red with its reason", () => {
    render(
      <PartyTimeline
        items={[{ ...email, status: "bounced", openCount: 0, bouncedAt: now - day, bounceReason: "Mailbox full" }]}
      />,
    );
    expect(screen.getByText(/Bounced: Mailbox full/).className).toContain("#9F1239");
  });

  it("says so when nothing has happened yet", () => {
    render(<PartyTimeline items={[]} />);
    expect(screen.getByText(/Nothing yet/)).toBeInTheDocument();
  });
});

describe("PartyTimeline on WhatsApp", () => {
  const resend = vi.fn();
  const whatsApp: SendItem = {
    ...email,
    sendId: "w1" as SendItem["sendId"],
    channel: "whatsapp",
    to: "+14165550123",
    status: "sent",
    at: now - day,
    deliveredAt: undefined,
    openCount: 0,
    firstOpenedAt: undefined,
    lastOpenedAt: undefined,
  };
  const times = (container: HTMLElement) => container.querySelectorAll("time");

  beforeEach(() => {
    resend.mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(useMutation).mockReturnValue(resend as unknown as ReturnType<typeof useMutation>);
  });

  it("names the number and shows one tick for sent", () => {
    const { container } = render(<PartyTimeline items={[whatsApp]} />);
    expect(screen.getByText("Invitation on WhatsApp to +1 416 555 0123")).toBeInTheDocument();
    expect(screen.getByText("Sent")).toBeInTheDocument();
    expect(screen.queryByText(/^Delivered/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Read/)).not.toBeInTheDocument();
    expect(times(container)).toHaveLength(1);
  });

  it("adds Delivered and Read, in that order, each with its time", () => {
    const { container } = render(
      <PartyTimeline
        items={[{ ...whatsApp, status: "read", deliveredAt: now - day, readAt: now - 2 * 60 * 60 * 1000 }]}
      />,
    );
    const lines = screen.getAllByText(/^(Sent|Delivered|Read)/).map((line) => line.textContent);
    expect(lines).toEqual([
      expect.stringMatching(/^Sent$/),
      expect.stringMatching(/^Delivered/),
      expect.stringMatching(/^Read/),
    ]);
    expect(screen.getByText(/^Read/)).toHaveTextContent("2 hours ago");
    expect(times(container)).toHaveLength(3);
  });

  it("says a message may not have gone, and that outranks Sent", () => {
    render(<PartyTimeline items={[{ ...whatsApp, uncertain: true, deliveredAt: now - day }]} />);
    const note = screen.getByText("May not have gone");
    expect(note.className).toContain("#9F1239");
    expect(screen.queryByText("Sent")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Delivered/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send again" })).toBeInTheDocument();
  });

  it("sends an uncertain message again by its row", async () => {
    resend.mockResolvedValue(null);
    render(<PartyTimeline items={[{ ...whatsApp, uncertain: true }]} />);

    fireEvent.click(screen.getByRole("button", { name: "Send again" }));

    await waitFor(() => expect(resend).toHaveBeenCalledWith({ sendId: "w1" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Send again" })).toBeEnabled());
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("toasts when sending again fails, and leaves the button usable", async () => {
    resend.mockRejectedValue(new Error("offline"));
    render(<PartyTimeline items={[{ ...whatsApp, uncertain: true }]} />);

    fireEvent.click(screen.getByRole("button", { name: "Send again" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not send it again", expect.anything()));
    await waitFor(() => expect(screen.getByRole("button", { name: "Send again" })).toBeEnabled());
  });

  it("offers no Send again on a normal row", () => {
    render(<PartyTimeline items={[whatsApp, { ...whatsApp, sendId: "w2" as SendItem["sendId"], status: "failed" }]} />);
    expect(screen.queryByRole("button", { name: "Send again" })).not.toBeInTheDocument();
  });

  it("puts a failure in red with Meta's reason", () => {
    render(
      <PartyTimeline
        items={[{ ...whatsApp, status: "failed", failedAt: now - day, error: "Not on WhatsApp (131026)" }]}
      />,
    );
    expect(screen.getByText(/^Failed: Not on WhatsApp \(131026\)/).className).toContain("#9F1239");
  });

  it("says Failed alone when there is no reason", () => {
    render(<PartyTimeline items={[{ ...whatsApp, status: "failed", failedAt: undefined }]} />);
    expect(screen.getByText("Failed")).toBeInTheDocument();
  });

  it("tells a queued message with a future slot when it goes, and hides the row time", () => {
    const slot = new Date();
    slot.setDate(slot.getDate() + 1);
    slot.setHours(21, 30, 0, 0);
    const { container } = render(<PartyTimeline items={[{ ...whatsApp, status: "queued", at: slot.getTime() }]} />);
    expect(screen.getByText("Waiting, goes tomorrow at 21:30")).toBeInTheDocument();
    expect(times(container)).toHaveLength(0);
  });

  it("says Queued for a queued message whose slot has come", () => {
    const { container } = render(<PartyTimeline items={[{ ...whatsApp, status: "queued", at: now - 60_000 }]} />);
    expect(screen.getByText("Queued")).toBeInTheDocument();
    expect(times(container)).toHaveLength(0);
  });

  it("shows why a cancelled message was left out, and hides the row time", () => {
    const { container } = render(
      <PartyTimeline items={[{ ...whatsApp, status: "cancelled", error: "Stopped by the couple." }]} />,
    );
    expect(screen.getByText("Stopped by the couple.")).toBeInTheDocument();
    expect(times(container)).toHaveLength(0);
  });

  it("falls back to the stopped label when a cancelled message has no reason", () => {
    render(<PartyTimeline items={[{ ...whatsApp, status: "cancelled", error: undefined }]} />);
    expect(screen.getByText("Stopped before it was sent")).toBeInTheDocument();
  });

  it("leaves a hand-marked WhatsApp row as it was", () => {
    const { container } = render(<PartyTimeline items={[{ ...whatsApp, to: undefined }]} />);
    expect(screen.getByText("Invitation sent on WhatsApp")).toBeInTheDocument();
    expect(screen.queryByText("Sent")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send again" })).not.toBeInTheDocument();
    expect(times(container)).toHaveLength(1);
  });
});
