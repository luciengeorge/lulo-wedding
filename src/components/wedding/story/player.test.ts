import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openStory } from "./controller";
import { createPlayer, type Film } from "./player";

vi.mock("./controller", () => ({ openStory: vi.fn() }));

let canvas: HTMLCanvasElement;
let schedule: HTMLElement;
let player: ReturnType<typeof createPlayer>;
let state: Film;
let hidden = false;
let reduced = false;

function mount() {
  state = "rest";
  player = createPlayer(
    canvas,
    ["mountain"],
    [],
    (next) => {
      state = next;
    },
    vi.fn(),
  );
}

async function wait() {
  await vi.advanceTimersByTimeAsync(5500);
}

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  reduced = false;
  localStorage.clear();
  document.body.innerHTML = '<div><canvas></canvas></div><section id="schedule" tabindex="-1"></section>';
  canvas = document.querySelector("canvas")!;
  schedule = document.querySelector("#schedule")!;
  schedule.scrollIntoView = vi.fn();
  vi.stubGlobal("scrollY", 0);
  vi.stubGlobal(
    "scrollTo",
    vi.fn(() => vi.stubGlobal("scrollY", 0)),
  );
  vi.stubGlobal("matchMedia", () => ({ matches: reduced }));
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.mocked(openStory)
    .mockReset()
    .mockResolvedValue(() => true);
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
    expect(openStory).not.toHaveBeenCalled();
    await wait();
    expect(state).toBe("playing");
    expect(window.scrollTo).not.toHaveBeenCalled();
    player.dispose();
    mount();
    await wait();
    expect(openStory).toHaveBeenCalledTimes(1);
    expect(state).toBe("rest");
  });

  it("survives a development Strict Mode cleanup before the first showing", async () => {
    mount();
    player.dispose();
    mount();
    await wait();
    expect(openStory).toHaveBeenCalledOnce();
  });

  it.each(["wheel", "pointerdown", "keydown", "touchstart", "focusin"])("waits for a tap after %s", async (event) => {
    mount();
    await vi.advanceTimersByTimeAsync(100);
    document.body.dispatchEvent(new Event(event, { bubbles: true }));
    await wait();
    expect(openStory).not.toHaveBeenCalled();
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
    expect(openStory).not.toHaveBeenCalled();
  });

  it.each(["reduced motion", "data saver", "hidden tab", "returning"])("waits for a tap with %s", async (reason) => {
    if (reason === "reduced motion") reduced = true;
    if (reason === "data saver") vi.stubGlobal("navigator", { connection: { saveData: true } });
    if (reason === "hidden tab") hidden = true;
    if (reason === "returning") localStorage.setItem("lulo-story-seen", "1");
    mount();
    await wait();
    expect(openStory).not.toHaveBeenCalled();
    hidden = false;
    await player.play();
    expect(openStory).toHaveBeenCalledOnce();
  });
});

describe("leaving the scene", () => {
  it("cancels a late load on scroll and leaves the schedule alone", async () => {
    let finish!: () => void;
    vi.mocked(openStory).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(() => true);
        }),
    );
    mount();
    await wait();
    expect(state).toBe("loading");
    vi.stubGlobal("scrollY", 220);
    window.dispatchEvent(new Event("scroll"));
    expect(vi.mocked(openStory).mock.calls[0][3].aborted).toBe(true);
    finish();
    await wait();
    expect(state).toBe("rest");
    expect(schedule.scrollIntoView).not.toHaveBeenCalled();
  });

  it("lets the scene drift up with the page until the schedule takes over", async () => {
    mount();
    await player.play();
    const stage = canvas.parentElement!;
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 600));
    vi.stubGlobal("scrollY", 300);
    window.dispatchEvent(new Event("scroll"));
    expect(state).toBe("paused");
    expect(stage.style.getPropertyValue("--leave")).toBe("0.5");
    expect(schedule.scrollIntoView).not.toHaveBeenCalled();
    vi.stubGlobal("scrollY", 600);
    window.dispatchEvent(new Event("scroll"));
    expect(state).toBe("rest");
    expect(stage).not.toHaveAttribute("data-world");
  });

  it("stops rendering when paused, and keeps a hidden tab paused", async () => {
    const draw = vi.fn(() => true);
    vi.mocked(openStory).mockResolvedValue(draw);
    mount();
    await player.play();
    await vi.advanceTimersByTimeAsync(250);
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(state).toBe("paused");
    const t = player.time();
    draw.mockClear();
    await wait();
    expect(draw).not.toHaveBeenCalled();
    hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await wait();
    expect(player.time()).toBe(t);
    expect(state).toBe("paused");
  });

  it("returns to the schedule at the end of the invited route", async () => {
    mount();
    await player.play();
    player.seek(10.8);
    player.toggle();
    await vi.advanceTimersByTimeAsync(600);
    expect(schedule.scrollIntoView).toHaveBeenCalledOnce();
    expect(schedule).toHaveFocus();
    expect(state).toBe("rest");
  });

  it("keeps the drawing when WebGL is unavailable or a scene fails", async () => {
    vi.mocked(openStory).mockRejectedValueOnce(new Error("Unsupported"));
    mount();
    await player.play();
    expect(state).toBe("failed");
    expect(canvas.parentElement).not.toHaveAttribute("data-world");
    expect(schedule.scrollIntoView).not.toHaveBeenCalled();
  });
});
