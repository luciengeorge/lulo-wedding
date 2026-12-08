import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useAction } from "convex/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Id } from "@/../convex/_generated/dataModel";

import {
  AccountLine,
  displayPhone,
  numberCount,
  slotText,
  splitText,
  WHATSAPP_BODY,
  WHATSAPP_REMINDER_BODY,
  WhatsAppPreview,
  WhatsAppTest,
} from "./whatsapp-composer";

vi.mock("convex/react", () => ({ useAction: vi.fn(), useQuery: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const partyId = "p1" as Id<"parties">;
const KEY = "admin.whatsappTestNumber";
const NUMBER = "+14165550123";

const NOW = new Date(2026, 11, 4, 18, 0).getTime();
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

describe("splitText", () => {
  it("says everyone goes now when nothing waits", () => {
    expect(splitText({ now: 3, later: 0 }, NOW)).toBe("All 3 go now.");
  });

  it("says it for one message", () => {
    expect(splitText({ now: 1, later: 0 }, NOW)).toBe("It goes now.");
  });

  it("treats a later count with no slot time as all going now", () => {
    expect(splitText({ now: 2, later: 1 }, NOW)).toBe("All 2 go now.");
  });

  it("splits into now and tomorrow, with the first slot's clock time", () => {
    expect(splitText({ now: 2, later: 1, firstLaterAt: at(5, 21, 30) }, NOW)).toBe(
      "2 go now. 1 goes tomorrow from 21:30.",
    );
  });

  it("says the later day alone when nothing goes now", () => {
    expect(splitText({ now: 0, later: 3, firstLaterAt: at(5, 9, 5) }, NOW)).toBe("3 go tomorrow from 09:05.");
  });

  it("names the weekday once the slot is past tomorrow", () => {
    expect(splitText({ now: 1, later: 4, firstLaterAt: at(7, 10) }, NOW)).toBe(
      "1 goes now. 4 go on Monday from 10:00.",
    );
  });

  it("calls a slot later the same day today", () => {
    expect(splitText({ now: 0, later: 2, firstLaterAt: at(4, 23, 15) }, NOW)).toBe("2 go today from 23:15.");
  });

  it("names the last day when the later sends spread over more than one", () => {
    expect(splitText({ now: 40, later: 50, firstLaterAt: at(5, 21, 30), lastAt: at(7, 10) }, NOW)).toBe(
      "40 go now. 50 go tomorrow from 21:30, the last on Monday.",
    );
    expect(splitText({ now: 0, later: 3, firstLaterAt: at(4, 22, 5), lastAt: at(5, 9) }, NOW)).toBe(
      "3 go today from 22:05, the last tomorrow.",
    );
    expect(splitText({ now: 0, later: 3, firstLaterAt: at(5, 9), lastAt: at(5, 21) }, NOW)).toBe(
      "3 go tomorrow from 09:00.",
    );
  });

  it("gives the date once a day is a week or more out, so the last day is never mistaken for the first", () => {
    expect(splitText({ now: 0, later: 90, firstLaterAt: at(6, 9), lastAt: at(13, 9) }, NOW)).toBe(
      "90 go on Sunday from 09:00, the last on Sunday 13 December.",
    );
  });

  it("counts days by the calendar, not by 24 hours", () => {
    const lateNow = at(4, 23, 50);
    expect(splitText({ now: 0, later: 1, firstLaterAt: at(5, 0, 10) }, lateNow)).toBe("1 goes tomorrow from 00:10.");
  });
});

describe("slotText", () => {
  it("reads the day and the clock", () => {
    expect(slotText(at(5, 21, 30), NOW)).toBe("tomorrow at 21:30");
    expect(slotText(at(4, 19), NOW)).toBe("today at 19:00");
    expect(slotText(at(8, 8, 5), NOW)).toBe("on Tuesday at 08:05");
  });
});

describe("numberCount and displayPhone", () => {
  it("is singular for one", () => {
    expect(numberCount(0)).toBe("0 numbers");
    expect(numberCount(1)).toBe("1 number");
    expect(numberCount(2)).toBe("2 numbers");
  });

  it("formats a readable number and leaves the rest as typed", () => {
    expect(displayPhone(NUMBER)).toBe("+1 416 555 0123");
    expect(displayPhone("not a number")).toBe("not a number");
  });
});

describe("WHATSAPP_BODY", () => {
  it("is the approved template, word for word", () => {
    expect(WHATSAPP_BODY).toBe(
      "Dear {{display_name}},\n\nWe are getting married in Lebanon, and we would love you to be there.\n\nYou are invited to:\n{{events}}\n\nEverything is on our site, lauralucien.com. To open it, enter your first and last name and the password {{password}}\n\n{{reply_by}}\n\nWith love, Laura & Lucien",
    );
  });
});

describe("WHATSAPP_REMINDER_BODY", () => {
  it("is the reminder template as sent to Meta, word for word", () => {
    expect(WHATSAPP_REMINDER_BODY).toBe(
      "Hi {{display_name}}, a gentle nudge from Laura & Lucien. We'd love to know if you can make it. {{reply_by}} The password for the site is {{password}}.",
    );
  });
});

describe("WhatsAppPreview", () => {
  const message = {
    displayName: "Rae & Cherif",
    events: ["the Pre-wedding on Thursday 15 July 2027", "the Wedding on Saturday 17 July 2027"],
    replyBy: "Please reply by 1 March 2027.",
    imageUrl: "https://example.com/invite.png",
    standIn: false,
  };

  it("draws the card, the filled words and the reply button", () => {
    render(<WhatsAppPreview message={message} />);

    const figure = screen.getByRole("figure", { name: "WhatsApp message" });
    expect(screen.getByRole("img", { name: "The invitation card" })).toHaveAttribute("src", message.imageUrl);
    expect(figure).not.toHaveTextContent("Stand-in card");
    expect(figure).toHaveTextContent("Dear Rae & Cherif,");
    expect(figure).toHaveTextContent(
      "You are invited to: • the Pre-wedding on Thursday 15 July 2027 • the Wedding on Saturday 17 July 2027",
    );
    expect(figure).toHaveTextContent(
      "enter your first and last name and the password •••••• Please reply by 1 March 2027.",
    );
    expect(figure).toHaveTextContent("With love, Laura & Lucien");
    expect(figure).not.toHaveTextContent("{{");
    expect(figure).toHaveTextContent("Reply to our invitation");
  });

  it("keeps a dollar sign in a name as typed", () => {
    render(<WhatsAppPreview message={{ ...message, displayName: "Rae $& Cherif $1" }} />);
    expect(screen.getByRole("figure", { name: "WhatsApp message" })).toHaveTextContent("Dear Rae $& Cherif $1,");
  });

  it("labels the stand-in card and says when no card is drawn", () => {
    const { rerender } = render(<WhatsAppPreview message={{ ...message, standIn: true }} />);
    expect(screen.getByText("Stand-in card")).toBeInTheDocument();

    rerender(<WhatsAppPreview message={{ ...message, imageUrl: null }} />);
    expect(screen.queryByRole("img", { name: "The invitation card" })).not.toBeInTheDocument();
    expect(screen.getByText("Card not drawn yet")).toBeInTheDocument();
  });
});

describe("AccountLine", () => {
  it("shows the quality and the daily limit", () => {
    render(<AccountLine account={{ limit: 1000, quality: "green" }} />);
    expect(screen.getByText(/Number quality:/)).toHaveTextContent("Number quality: Green · up to 1,000 people a day");
  });

  it("flags a low quality in red", () => {
    render(<AccountLine account={{ limit: 250, quality: "red" }} />);
    expect(screen.getByText("Red").className).toContain("#9F1239");
  });

  it("says when the quality is not known", () => {
    render(<AccountLine account={{ limit: 250, quality: "unknown" }} />);
    expect(screen.getByText(/Number quality not known yet/)).toHaveTextContent("up to 250 people a day");
  });
});

describe("WhatsAppTest", () => {
  const sendTest = vi.fn();
  const input = () => screen.getByLabelText("Test number");
  const button = () => screen.getByRole("button", { name: "Send test" });

  beforeEach(() => {
    sendTest.mockReset();
    vi.mocked(toast.success).mockReset();
    vi.mocked(toast.error).mockReset();
    vi.mocked(useAction).mockReturnValue(sendTest as unknown as ReturnType<typeof useAction>);
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("starts empty with the button off, and turns it on once a number is typed", () => {
    render(<WhatsAppTest partyId={partyId} />);
    expect(input()).toHaveValue("");
    expect(button()).toBeDisabled();

    fireEvent.change(input(), { target: { value: NUMBER } });
    expect(button()).toBeEnabled();
  });

  it("keeps the button off with no party to preview", () => {
    localStorage.setItem(KEY, NUMBER);
    render(<WhatsAppTest partyId={undefined} />);
    expect(button()).toBeDisabled();
  });

  it("remembers the number it sent to, and fills it in next time", async () => {
    sendTest.mockResolvedValue({ ok: true });
    const { unmount } = render(<WhatsAppTest partyId={partyId} />);

    fireEvent.change(input(), { target: { value: `  ${NUMBER} ` } });
    fireEvent.click(button());

    await waitFor(() => expect(sendTest).toHaveBeenCalledWith({ partyId, to: NUMBER, kind: "invite" }));
    expect(localStorage.getItem(KEY)).toBe(NUMBER);

    unmount();
    render(<WhatsAppTest partyId={partyId} />);
    expect(input()).toHaveValue(NUMBER);
  });

  it("toasts only the last four digits on success", async () => {
    sendTest.mockResolvedValue({ ok: true });
    render(<WhatsAppTest partyId={partyId} />);

    fireEvent.change(input(), { target: { value: "+1 (416) 555-0123" } });
    fireEvent.click(button());

    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    const [title] = vi.mocked(toast.success).mock.calls[0];
    expect(title).toBe("Test sent to the number ending 0123");
    expect(title).not.toContain("416");
    expect(title).not.toContain("555");
  });

  it("toasts the reason when the send is refused", async () => {
    sendTest.mockResolvedValue({ ok: false, reason: "This number is not on WhatsApp, or cannot get messages." });
    render(<WhatsAppTest partyId={partyId} />);

    fireEvent.change(input(), { target: { value: NUMBER } });
    fireEvent.click(button());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Could not send the test", {
        description: "This number is not on WhatsApp, or cannot get messages.",
      }),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("toasts the error when the action throws, and lets the couple try again", async () => {
    sendTest.mockRejectedValueOnce(new Error("offline"));
    render(<WhatsAppTest partyId={partyId} />);

    fireEvent.change(input(), { target: { value: NUMBER } });
    fireEvent.click(button());

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(toast.error).toHaveBeenCalledWith("Could not send the test", expect.anything());
    await waitFor(() => expect(button()).toBeEnabled());
  });

  it("still renders and sends when storage refuses reads and writes", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("denied");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied");
    });
    sendTest.mockResolvedValue({ ok: true });

    render(<WhatsAppTest partyId={partyId} />);
    expect(input()).toHaveValue("");

    fireEvent.change(input(), { target: { value: NUMBER } });
    fireEvent.click(button());

    await waitFor(() => expect(sendTest).toHaveBeenCalledWith({ partyId, to: NUMBER, kind: "invite" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
  });
});
