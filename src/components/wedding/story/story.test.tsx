import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { loadFilm } from "./controller";
import { Story, WatchStory } from "./story";

vi.mock("./controller", () => ({ loadFilm: vi.fn() }));

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("scrollTo", vi.fn());
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.mocked(loadFilm).mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps the invitation visible without a film key", () => {
  render(
    <Story acts={["mountain"]} film={null} lines={[]}>
      <h1>Invitation</h1>
      <WatchStory />
    </Story>,
  );
  expect(screen.getByText("Invitation")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
  expect(loadFilm).not.toHaveBeenCalled();
});

it("returns focus to the invitation when Escape closes the full film", async () => {
  render(
    <Story acts={["mountain"]} film={[{ part: "mountain", key: "sample" }]} lines={[]}>
      <WatchStory />
    </Story>,
  );
  const watch = screen.getByRole("button", { name: "Watch our story" });
  fireEvent.click(watch);
  await waitFor(() => expect(screen.getByRole("button", { name: "Pause story" })).toHaveFocus());
  fireEvent.keyDown(window, { key: "Escape" });
  expect(watch).toHaveFocus();
});

it("does not preload the movie when the guest has data saver on", () => {
  vi.stubGlobal("navigator", { connection: { saveData: true } });
  render(
    <Story acts={["mountain"]} film={[{ part: "mountain", key: "sample" }]} lines={[]}>
      <WatchStory />
    </Story>,
  );
  expect(loadFilm).not.toHaveBeenCalled();
});

it("allows keyboard and slider travel within the invited cut", async () => {
  const { container } = render(
    <Story acts={["mountain"]} film={[{ part: "mountain", key: "sample" }]} lines={[]}>
      <WatchStory />
    </Story>,
  );
  const video = container.querySelector("video")!;
  vi.spyOn(video, "duration", "get").mockReturnValue(11);
  fireEvent.click(screen.getByRole("button", { name: "Watch our story" }));
  const toggle = await screen.findByRole("button", { name: "Pause story" });
  const route = screen.getByRole("slider", { name: "Story position" });
  expect(route).toHaveAttribute("max", "11");
  fireEvent.keyDown(toggle, { key: "ArrowRight" });
  expect(video.currentTime).toBe(1);
  expect(toggle).toHaveAccessibleName("Resume story");
  fireEvent.input(route, { target: { value: "4.4" } });
  expect(video.currentTime).toBeCloseTo(4.4);
  fireEvent.keyDown(route, { key: "Escape" });
  expect(screen.queryByRole("slider")).toBeNull();
});
