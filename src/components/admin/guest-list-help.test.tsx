import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { STATUS_LABEL } from "@/lib/party-filters";

import { ColourKey } from "./guest-list-help";
import { GuestListTour } from "./guest-list-tour";

vi.mock("@/lib/analytics", () => ({
  AnalyticsEvent: { guestListTourClosed: "guest_list_tour_closed" },
  useAnalytics: () => ({ capture: vi.fn() }),
}));

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("GuestListTour", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

  it("explains one control at a time, goes back and finishes without changing the list", async () => {
    const onPress = vi.fn();
    const { unmount } = render(
      <>
        <button data-tour="action" onClick={onPress}>
          Review invitation
        </button>
        <GuestListTour userId="admin" hasRows />
      </>,
    );
    expect(await screen.findByRole("dialog", { name: /Welcome to your guest list/ })).toHaveTextContent("1 of 7");
    click("Next");
    expect(screen.getByRole("dialog")).toHaveTextContent("Need inviting");
    click("Back");
    expect(screen.getByRole("dialog")).toHaveTextContent("Welcome to your guest list");
    for (const title of [
      "See who needs an invitation",
      "Find a guest",
      "Invite one party",
      "Follow an invitation",
      "Invite several parties at once",
      "Check replies and messages",
    ]) {
      click("Next");
      expect(screen.getByRole("heading")).toHaveTextContent(title);
      if (title === "Invite one party") expect(screen.getByRole("dialog")).toHaveTextContent("Review invitation");
      if (title === "Invite several parties at once") {
        expect(screen.getByRole("dialog")).toHaveTextContent("hold the send button for two seconds");
      }
    }
    click("Finish");
    await closed();
    expect(onPress).not.toHaveBeenCalled();
    unmount();
    render(<GuestListTour userId="admin" hasRows />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    click("Take a tour");
    expect(await screen.findByRole("dialog")).toHaveTextContent("1 of 7");
  });

  it("remembers a dismissal per admin and allows replay and Escape", async () => {
    const { unmount } = render(<GuestListTour userId="first" hasRows />);
    await screen.findByRole("dialog");
    click("Next");
    click("Skip tour");
    await closed();
    unmount();

    const returning = render(<GuestListTour userId="first" hasRows />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    click("Take a tour");
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Welcome to your guest list");
    fireEvent.keyDown(dialog, { key: "Escape" });
    await closed();
    returning.unmount();

    render(<GuestListTour userId="second" hasRows />);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Welcome to your guest list");
  });

  it("keeps the card on screen and switches sides when its target moves", async () => {
    const target = document.createElement("button");
    target.dataset.tour = "add";
    document.body.append(target);
    const bounds = vi.spyOn(target, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 40, 100, 30));
    try {
      render(<GuestListTour userId="admin" hasRows />);
      const dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveStyle({ left: "16px", top: "90px" });
      bounds.mockReturnValue(new DOMRect(window.innerWidth - 110, window.innerHeight - 80, 100, 30));
      fireEvent.resize(window);
      expect(dialog).toHaveStyle({ left: `${window.innerWidth - 368}px`, bottom: "100px" });
    } finally {
      target.remove();
    }
  });

  it("leaves a direct link from an RSVP alert unobstructed while still offering the tour", async () => {
    render(<GuestListTour userId="admin" hasRows autoStart={false} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    click("Take a tour");
    expect(await screen.findByRole("dialog")).toHaveTextContent("Welcome to your guest list");
  });

  it("uses the colour key instead of missing guest controls on an empty list", async () => {
    render(<GuestListTour userId="admin" hasRows={false} />);
    expect(await screen.findByRole("dialog")).toHaveTextContent("1 of 5");
    click("Next");
    click("Next");
    click("Next");
    expect(screen.getByRole("dialog")).toHaveTextContent("What do these colours mean?");
    click("Next");
    click("Finish");
    await closed();
  });

  it("can close and reopen even if browser storage is blocked", async () => {
    const blocked = () => {
      throw new Error("Private window");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    render(<GuestListTour userId="admin" hasRows />);
    await screen.findByRole("dialog");
    click("Close tour");
    await closed();
    click("Take a tour");
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});

describe("ColourKey", () => {
  it("names every status, what to do about it, and the four dots", async () => {
    render(<ColourKey />);
    fireEvent.click(screen.getByRole("button", { name: "What do these colours mean?" }));

    const key = await screen.findByRole("dialog", { name: "What each status means" });
    for (const label of Object.values(STATUS_LABEL)) {
      expect(key).toHaveTextContent(label);
    }
    expect(key).toHaveTextContent("Try email instead");
    expect(key).toHaveTextContent("Red cross: it failed here. The row says how to fix it.");
  });
});
