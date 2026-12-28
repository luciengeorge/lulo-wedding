import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GuestListSnapshot } from "@/components/admin/guest-list-table";

import { STATUS_LABEL } from "@/lib/party-filters";

import { ColourKey } from "./guest-list-help";
import { AdminTourProvider, TourLauncher, useTourTable } from "./guest-list-tour";
import { TOURS, type TourSection } from "./tour-steps";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));

vi.mock("@/lib/analytics", () => ({
  AnalyticsEvent: { guestListTourClosed: "guest_list_tour_closed" },
  useAnalytics: () => ({ capture: vi.fn() }),
}));

beforeEach(() => {
  localStorage.clear();
  navigate.mockReset();
  vi.restoreAllMocks();
});

function Guide({ user = "admin", section = "all" }: { user?: string; section?: TourSection }) {
  return (
    <AdminTourProvider userId={user}>
      <TourLauncher section={section} />
    </AdminTourProvider>
  );
}

describe("Admin tour", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const choose = async (name: RegExp) => {
    click("Take a tour");
    fireEvent.click(await screen.findByRole("menuitem", { name }));
    return screen.findByRole("dialog");
  };

  it("shows all 15 steps, visits each section, and returns without opening a thread", async () => {
    const { unmount } = render(<Guide />);
    const dialog = await screen.findByRole("dialog", { name: /Welcome to your guest list/ });
    expect(dialog).toHaveTextContent("1 of 15");
    for (const step of TOURS.full.slice(1)) {
      click("Next");
      await waitFor(() => expect(dialog).toHaveTextContent(step.title));
      if (step.target === "action" && step.section === "needInviting")
        expect(dialog).toHaveTextContent("Review invitation");
      if (step.target === "review-invite") expect(dialog).toHaveTextContent("hold the send button for two seconds");
    }
    click("Finish");
    await closed();
    expect(navigate.mock.calls.map(([options]) => options)).toEqual([
      ...["needInviting", "waiting", "problems", "replied"].map((tab) =>
        expect.objectContaining({ to: "/admin", search: { tab }, replace: true }),
      ),
      expect.objectContaining({ to: "/admin/dashboard" }),
      expect.objectContaining({ to: "/admin/messages", search: {} }),
      expect.objectContaining({ to: "/admin", search: { tab: undefined } }),
    ]);
    unmount();
    render(<Guide />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await choose(/^Full tour/)).toHaveTextContent("1 of 15");
  });

  it("remembers a paused tour per admin and returns to the tab it was resumed from", async () => {
    const first = render(<Guide />);
    await screen.findByRole("dialog");
    click("Next");
    click("Next");
    click("Next");
    await screen.findByRole("heading", { name: /Who still needs/ });
    click("Pause");
    await closed();
    first.unmount();

    const returning = render(<Guide section="replied" />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await choose(/Resume · Full tour/)).toHaveTextContent("4 of 15");
    await waitFor(() =>
      expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({ search: { tab: "needInviting" } })),
    );
    click("Back");
    await screen.findByRole("heading", { name: /Find the right guests/ });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await closed();
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({ search: { tab: "replied" } }));
    returning.unmount();

    render(<Guide user="second" />);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Welcome to your guest list");
  });

  it.each(["Escape", "Close tour", "Pause"])("dismisses with %s while a step is loading", async (action) => {
    let finishStep!: () => void;
    let finishReturn!: () => void;
    navigate
      .mockReturnValueOnce(new Promise<void>((resolve) => (finishStep = resolve)))
      .mockReturnValueOnce(new Promise<void>((resolve) => (finishReturn = resolve)));
    render(<Guide />);
    const dialog = await screen.findByRole("dialog");
    click("Next");
    click("Next");
    click("Next");
    expect(dialog).toHaveAttribute("aria-busy", "true");
    if (action === "Escape") fireEvent.keyDown(dialog, { key: "Escape" });
    else click(action);
    await closed();
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({ search: { tab: undefined } }));
    await act(async () => finishReturn());
    await act(async () => finishStep());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await choose(/Resume · Full tour/)).toHaveTextContent("3 of 15");
  });

  it("releases the returning table snapshot before guest data and the launcher load", async () => {
    const snapshot: GuestListSnapshot = {
      tab: "waiting",
      filters: [],
      selection: { chadi: true },
      sorting: [],
      search: "Chadi",
    };
    const read = vi.fn();
    function LoadingTable() {
      read(useTourTable());
      return null;
    }
    localStorage.setItem("admin.guestListTour.admin.full", "14");
    const { rerender } = render(
      <AdminTourProvider userId="admin">
        <TourLauncher section="waiting" table={snapshot} />
      </AdminTourProvider>,
    );
    const dialog = await choose(/Resume · Full tour/);
    await waitFor(() => expect(dialog).toHaveAttribute("aria-busy", "false"));
    rerender(<AdminTourProvider userId="admin">Messages</AdminTourProvider>);
    click("Finish");
    await closed();
    rerender(
      <AdminTourProvider userId="admin">
        <LoadingTable />
      </AdminTourProvider>,
    );
    expect(read).toHaveBeenCalledWith(snapshot);
    expect(read).toHaveBeenLastCalledWith(undefined);
  });

  it("keeps a short tour on its page and doesn't overwrite a full tour bookmark", async () => {
    const first = render(<Guide />);
    await screen.findByRole("dialog");
    click("Next");
    click("Close tour");
    await closed();
    first.unmount();
    render(<Guide section="needInviting" />);
    expect(await choose(/^Need inviting/)).toHaveTextContent("1 of 5");
    click("Next");
    click("Next");
    expect(screen.getByRole("dialog")).toHaveTextContent("every party matching your filters");
    click("Pause");
    await closed();
    expect(await choose(/Resume · Need inviting/)).toHaveTextContent("3 of 5");
    click("Pause");
    await closed();
    expect(navigate).not.toHaveBeenCalled();
    expect(await choose(/Resume · Full tour/)).toHaveTextContent("2 of 15");
  });

  it("uses the empty hint until the matching action loads and follows the target on resize", async () => {
    const { rerender } = render(
      <>
        <Guide section="problems" />
        <div data-tour="hint" />
      </>,
    );
    const hint = document.querySelector<HTMLElement>('[data-tour="hint"]')!;
    vi.spyOn(hint, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 40, 100, 30));
    const dialog = await choose(/^Problems/);
    click("Next");
    expect(dialog).toHaveTextContent("No failed invitations");
    expect(dialog).toHaveStyle({ left: "16px", top: "90px" });
    const onPress = vi.fn();
    rerender(
      <>
        <Guide section="problems" />
        <button data-tour="action" onClick={onPress}>
          Fix the email
        </button>
      </>,
    );
    const button = document.querySelector<HTMLElement>('[data-tour="action"]')!;
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(
      new DOMRect(window.innerWidth - 110, window.innerHeight - 80, 100, 30),
    );
    await waitFor(() => expect(dialog).toHaveTextContent("Correct a bounced email"));
    fireEvent.resize(window);
    expect(dialog).toHaveStyle({ left: `${window.innerWidth - 368}px`, bottom: "100px" });
    expect(onPress).not.toHaveBeenCalled();
  });

  it("respects earlier dismissals and leaves direct links unobstructed", async () => {
    const deepLink = render(<Guide section="replied" />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await choose(/^Replied/)).toHaveTextContent("Read a party’s answer");
    deepLink.unmount();
    localStorage.setItem("admin.guestListTour.admin", "1");
    render(<Guide />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not navigate away from an open conversation", async () => {
    render(<Guide section="conversation" />);
    click("Take a tour");
    fireEvent.click(await screen.findByRole("menuitem", { name: /WhatsApp replies/ }));
    await screen.findByRole("dialog");
    click("Next");
    expect(screen.getByRole("dialog")).toHaveTextContent("24 hours");
    click("Finish");
    await closed();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("explains how to unlock replies until the guest writes", async () => {
    const { rerender } = render(
      <>
        <Guide section="conversation" />
        <p data-tour="reply-unavailable">Waiting for a message</p>
      </>,
    );
    vi.spyOn(screen.getByText("Waiting for a message"), "getBoundingClientRect").mockReturnValue(
      new DOMRect(10, 40, 100, 30),
    );
    const dialog = await choose(/WhatsApp replies/);
    click("Next");
    expect(dialog).toHaveTextContent("Wait for the guest to message you");
    expect(dialog).not.toHaveTextContent("Send");
    rerender(
      <>
        <Guide section="conversation" />
        <form data-tour="reply" />
      </>,
    );
    await waitFor(() => expect(dialog).toHaveTextContent("Type your reply"));
  });

  it("can close and resume even if browser storage is blocked", async () => {
    const blocked = () => {
      throw new Error("Private window");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    render(<Guide />);
    await screen.findByRole("dialog");
    click("Next");
    click("Pause");
    await closed();
    expect(await choose(/Resume · Full tour/)).toHaveTextContent("2 of 15");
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
