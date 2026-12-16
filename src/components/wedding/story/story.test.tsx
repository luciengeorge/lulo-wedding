import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { openStory } from "./controller";
import { Story, WatchStory } from "./story";

vi.mock("./controller", () => ({ openStory: vi.fn() }));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("scrollTo", vi.fn());
  vi.mocked(openStory)
    .mockReset()
    .mockResolvedValue(() => true);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps the invitation visible without a scene key", () => {
  render(
    <Story acts={["mountain"]} scenes={null} lines={[]}>
      <h1>Invitation</h1>
      <WatchStory />
    </Story>,
  );
  expect(screen.getByText("Invitation")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
  expect(openStory).not.toHaveBeenCalled();
});

it.each(["Escape", "Back"])("returns focus to the invitation when %s closes the story", async (action) => {
  render(
    <Story acts={["mountain"]} scenes={[{ part: "mountain", key: "sample" }]} lines={[]}>
      <WatchStory />
    </Story>,
  );
  const watch = screen.getByRole("button", { name: "Experience the weekend" });
  fireEvent.click(watch);
  await waitFor(() => expect(screen.getByRole("button", { name: "Pause story" })).toHaveFocus());
  if (action === "Escape") fireEvent.keyDown(window, { key: "Escape" });
  else fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(watch).toHaveFocus();
});

it("does not preload the story when the guest has data saver on", () => {
  vi.stubGlobal("navigator", { connection: { saveData: true } });
  render(
    <Story acts={["mountain"]} scenes={[{ part: "mountain", key: "sample" }]} lines={[]}>
      <WatchStory />
    </Story>,
  );
  expect(openStory).not.toHaveBeenCalled();
});

it("allows keyboard and slider travel within the invited cut", async () => {
  render(
    <Story acts={["mountain"]} scenes={[{ part: "mountain", key: "sample" }]} lines={[]}>
      <WatchStory />
    </Story>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Experience the weekend" }));
  const toggle = await screen.findByRole("button", { name: "Pause story" });
  const route = screen.getByRole("slider", { name: "Story position" });
  expect(route).toHaveAttribute("max", "11");
  fireEvent.keyDown(toggle, { key: "ArrowRight" });
  expect((route as HTMLInputElement).valueAsNumber).toBe(1);
  expect(toggle).toHaveAccessibleName("Resume story");
  fireEvent.input(route, { target: { value: "4.4" } });
  expect((route as HTMLInputElement).valueAsNumber).toBeCloseTo(4.4);
  fireEvent.keyDown(route, { key: "Escape" });
  expect(screen.queryByRole("slider")).toBeNull();
});
