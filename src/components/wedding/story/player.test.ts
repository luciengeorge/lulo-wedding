import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadFilm } from "./controller";
import { createPlayer, type Film } from "./player";

vi.mock("./controller", () => ({ loadFilm: vi.fn() }));

let video: HTMLVideoElement;
let schedule: HTMLElement;
let player: ReturnType<typeof createPlayer>;
let state: Film;
let hidden = false;
let reduced = false;

function mount() {
  state = "rest";
  player = createPlayer(video, [], (next) => {
    state = next;
  });
}

async function wait() {
  await vi.advanceTimersByTimeAsync(5500);
}

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  reduced = false;
  localStorage.clear();
  document.body.innerHTML = '<div><video></video></div><section id="schedule" tabindex="-1"></section>';
  video = document.querySelector("video")!;
  schedule = document.querySelector("#schedule")!;
  video.play = vi.fn().mockResolvedValue(undefined);
  video.pause = vi.fn();
  schedule.scrollIntoView = vi.fn();
  vi.stubGlobal("scrollY", 0);
  vi.stubGlobal(
    "scrollTo",
    vi.fn(() => vi.stubGlobal("scrollY", 0)),
  );
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.mocked(loadFilm).mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  player.dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the first visit", () => {
  it("waits for the invitation, then plays once without moving the page", async () => {
    mount();
    await vi.advanceTimersByTimeAsync(4500);
    expect(loadFilm).not.toHaveBeenCalled();
    await wait();
    expect(state).toBe("playing");
    expect(window.scrollTo).not.toHaveBeenCalled();
    player.dispose();
    mount();
    await wait();
    expect(loadFilm).toHaveBeenCalledTimes(1);
    expect(state).toBe("rest");
  });

  it("survives a development Strict Mode cleanup before the first showing", async () => {
    mount();
    player.dispose();
    mount();
    await wait();
    expect(video.play).toHaveBeenCalledOnce();
  });

  it.each(["wheel", "pointerdown", "keydown", "touchstart", "focusin"])("waits for a tap after %s", async (event) => {
    mount();
    await vi.advanceTimersByTimeAsync(100);
    document.body.dispatchEvent(new Event(event, { bubbles: true }));
    await wait();
    expect(loadFilm).not.toHaveBeenCalled();
    await player.play();
    expect(state).toBe("playing");
  });

  it("does not start while the guest is reading details or after scrolling back", async () => {
    mount();
    await vi.advanceTimersByTimeAsync(100);
    vi.stubGlobal("scrollY", 320);
    window.dispatchEvent(new Event("scroll"));
    vi.stubGlobal("scrollY", 0);
    await wait();
    expect(loadFilm).not.toHaveBeenCalled();
  });

  it.each(["reduced motion", "data saver", "hidden tab", "returning"])("waits for a tap with %s", async (reason) => {
    if (reason === "reduced motion") reduced = true;
    if (reason === "data saver") vi.stubGlobal("navigator", { connection: { saveData: true } });
    if (reason === "hidden tab") hidden = true;
    if (reason === "returning") localStorage.setItem("lulo-story-seen", "1");
    mount();
    await wait();
    expect(loadFilm).not.toHaveBeenCalled();
    hidden = false;
    await player.play();
    expect(video.play).toHaveBeenCalledOnce();
  });

  it("keeps manual play available when autoplay is blocked", async () => {
    vi.mocked(video.play).mockRejectedValueOnce(new Error("Blocked"));
    mount();
    await wait();
    expect(state).toBe("rest");
    await player.play();
    expect(state).toBe("playing");
    expect(loadFilm).toHaveBeenCalledOnce();
  });
});

describe("the invitation and schedule", () => {
  it("leaves scroll position alone through playback and dismisses on a swipe", async () => {
    mount();
    await wait();
    video.currentTime = 6;
    video.dispatchEvent(new Event("timeupdate"));
    vi.stubGlobal("scrollY", 130);
    window.dispatchEvent(new Event("scroll"));
    expect(state).toBe("rest");
    expect(video.pause).toHaveBeenCalled();
    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(schedule.scrollIntoView).not.toHaveBeenCalled();
  });

  it.each(["scroll", "keydown", "pointerdown"])("cancels a slow automatic start on %s", async (event) => {
    let ready!: () => void;
    vi.mocked(loadFilm).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        ready = resolve;
      }),
    );
    mount();
    await wait();
    expect(state).toBe("loading");
    if (event === "scroll") vi.stubGlobal("scrollY", 300);
    window.dispatchEvent(new Event(event));
    vi.stubGlobal("scrollY", 0);
    expect(vi.mocked(loadFilm).mock.calls[0][2].aborted).toBe(true);
    ready();
    await wait();
    expect(video.play).not.toHaveBeenCalled();
    expect(state).toBe("rest");
    await player.play();
    expect(state).toBe("playing");
    expect(loadFilm).toHaveBeenCalledTimes(2);
  });

  it("finishes on the schedule and replays from the beginning without downloading again", async () => {
    mount();
    await player.play();
    vi.spyOn(video, "duration", "get").mockReturnValue(36.08);
    video.currentTime = 18.04;
    expect(player.progress()).toBeCloseTo(0.5);
    video.dispatchEvent(new Event("ended"));
    expect(state).toBe("rest");
    expect(schedule.scrollIntoView).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(schedule);
    await player.play();
    expect(video.currentTime).toBe(0);
    expect(loadFilm).toHaveBeenCalledOnce();
  });

  it("closes on the invitation without moving to the schedule", async () => {
    mount();
    await player.play();
    player.dismiss();
    expect(state).toBe("rest");
    expect(schedule.scrollIntoView).not.toHaveBeenCalled();
  });

  it("pauses on a hidden tab and resumes from the same point", async () => {
    mount();
    await player.play();
    video.currentTime = 12;
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(state).toBe("paused");
    hidden = false;
    player.toggle();
    await vi.advanceTimersByTimeAsync(1);
    expect(state).toBe("playing");
    expect(video.currentTime).toBe(12);
    player.toggle();
    expect(state).toBe("paused");
  });

  it("scrubs in both directions and resumes from the chosen frame", async () => {
    mount();
    vi.spyOn(video, "duration", "get").mockReturnValue(11);
    player.seek(3);
    expect(video.currentTime).toBe(0);
    await player.play();
    player.seek(13);
    expect(state).toBe("paused");
    expect(video.currentTime).toBeCloseTo(10.96);
    video.dispatchEvent(new Event("ended"));
    expect(schedule.scrollIntoView).not.toHaveBeenCalled();
    player.seek(-1);
    expect(video.currentTime).toBe(0);
    player.seek(5);
    player.toggle();
    await vi.advanceTimersByTimeAsync(1);
    expect(state).toBe("playing");
    expect(video.currentTime).toBe(5);
    expect(loadFilm).toHaveBeenCalledOnce();
  });

  it("shows a plain invitation if a chapter cannot be loaded", async () => {
    vi.mocked(loadFilm).mockRejectedValueOnce(new Error("Unavailable"));
    mount();
    await wait();
    expect(state).toBe("failed");
    expect(schedule.scrollIntoView).not.toHaveBeenCalled();
    expect(video.play).not.toHaveBeenCalled();
  });
});
