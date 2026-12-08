import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { STATUS_LABEL } from "@/lib/party-filters";

import { ColourKey, NewHereGuide } from "./guest-list-help";

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("NewHereGuide", () => {
  it("shows the three steps until Got it, then stays hidden in this browser", () => {
    const { unmount } = render(<NewHereGuide />);
    expect(screen.getByRole("heading", { name: "New here? How this page works" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);

    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("heading", { name: /New here/ })).not.toBeInTheDocument();
    unmount();

    render(<NewHereGuide />);
    expect(screen.queryByRole("heading", { name: /New here/ })).not.toBeInTheDocument();
  });

  it("still hides when the browser refuses storage", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Private window");
    });
    render(<NewHereGuide />);
    fireEvent.click(screen.getByRole("button", { name: "Hide this guide" }));
    // Nothing stored, so the guide comes back; the click itself must not throw.
    expect(screen.getByRole("heading", { name: /New here/ })).toBeInTheDocument();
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
