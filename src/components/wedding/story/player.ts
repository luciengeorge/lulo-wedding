import type { openStory } from "./controller";

import { type Act, type SceneKey, smooth, timeline } from "./acts";

const SEEN = "lulo-story-seen";
const HERO_HOLD = 5000;

export type Film = "rest" | "loading" | "playing" | "paused" | "failed";

function firstVisit() {
  try {
    if (window.localStorage.getItem(SEEN)) return false;
    window.localStorage.setItem(SEEN, "1");
    return true;
  } catch {
    // Without storage we cannot tell whether this guest has seen the invitation.
    return false;
  }
}

export function createPlayer(
  canvas: HTMLCanvasElement,
  acts: readonly Act[],
  keys: readonly SceneKey[],
  change: (next: Film) => void,
  position: (time: number) => void,
) {
  const { seconds: duration, shots } = timeline(acts);
  const stage = canvas.parentElement!;
  const stop = new AbortController();
  const { signal } = stop;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  let opening = 0;
  let frame = 0;
  let source: AbortController | undefined;
  let draw: Awaited<ReturnType<typeof openStory>> | undefined;
  let time = 0,
    clock = 0,
    last = 0;
  let x = 0,
    y = 0,
    aimX = 0,
    aimY = 0;
  let state: Film = "rest";
  let startingAutomatically = false;
  let drag: { id: number; x: number; y: number; time: number; moved: boolean; looking: boolean } | undefined;

  function show(next: Film) {
    state = next;
    change(next);
  }

  function cancelOpening() {
    window.clearTimeout(opening);
  }

  function close(failed = false) {
    drag = undefined;
    cancelOpening();
    cancelAnimationFrame(frame);
    frame = 0;
    source?.abort();
    draw = undefined;
    stage.style.removeProperty("--leave");
    stage.removeAttribute("data-world");
    if (state !== "rest" && state !== "failed") show(failed ? "failed" : "rest");
  }

  function invalidate() {
    if (!frame && draw && !document.hidden) frame = requestAnimationFrame(tick);
  }

  function tick(now: number) {
    frame = 0;
    if (!draw || document.hidden) return;
    const dt = last ? Math.max(0, Math.min(0.1, (now - last) / 1000)) : 0;
    last = now;
    const ease = 1 - Math.exp(-dt * 7.5);
    x += (aimX - x) * ease;
    y += (aimY - y) * ease;
    const next = state === "playing" ? time + dt : time;
    if (next >= duration) return schedule();
    try {
      if (!draw(next, clock, x, y, dt)) return invalidate();
    } catch {
      close(true);
      return;
    }
    time = next;
    if (state === "playing") clock += dt;
    const colour = Math.min(smooth(time / 2.05), smooth((duration - time) / 1.22));
    stage.style.setProperty("--bloom", String(smooth(colour * 1.7)));
    stage.style.setProperty("--ink", String(smooth(colour * 4.6)));
    stage.style.setProperty("--words", String(smooth((colour - 0.45) * 3)));
    stage.style.setProperty("--progress", String(time / duration));
    position(time);
    if (state === "playing" || Math.abs(x - aimX) + Math.abs(y - aimY) > 0.002) invalidate();
  }

  function schedule() {
    close();
    const target = document.getElementById("schedule");
    target?.scrollIntoView({ behavior: reduced.matches ? "instant" : "smooth" });
    target?.focus({ preventScroll: true });
  }

  async function play(automatic = false) {
    cancelOpening();
    startingAutomatically = automatic;
    source?.abort();
    const current = new AbortController();
    source = current;
    if (!automatic) window.scrollTo({ top: 0, behavior: "instant" });
    show("loading");
    try {
      const { openStory } = await import("./controller");
      current.signal.throwIfAborted();
      const render = await openStory(canvas, shots, keys, current.signal);
      if (current.signal.aborted) return;
      if (window.scrollY > 4 || document.hidden) return close();
      draw = render;
      time = clock = last = x = y = aimX = aimY = 0;
      show("playing");
      tick(performance.now());
      if (state === "playing") stage.dataset.world = "";
    } catch {
      if (!current.signal.aborted) close(true);
    }
  }

  function pause() {
    if (state === "playing") show("paused");
  }

  function toggle() {
    if (state === "paused") {
      last = aimX = aimY = 0;
      show("playing");
      invalidate();
    } else pause();
  }

  function seek(seconds: number) {
    if (!draw || !Number.isFinite(seconds)) return;
    pause();
    time = Math.max(0, Math.min(seconds, duration - 1 / 25));
    stage.style.setProperty("--progress", String(time / duration));
    position(time);
    invalidate();
  }

  function takeOver() {
    if (state === "loading" && startingAutomatically) close();
    else cancelOpening();
  }

  function leave() {
    if (window.scrollY <= 4) {
      stage.style.removeProperty("--leave");
      return;
    }
    if (!draw) return close();
    const rect = stage.getBoundingClientRect();
    if (rect.bottom <= 0 || window.scrollY >= rect.height - 1) return close();
    pause();
    stage.style.setProperty("--leave", String(smooth(window.scrollY / rect.height)));
  }

  // Only horizontal drags scrub. Vertical swipes stay with the page.
  stage.addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary || event.button !== 0 || (state !== "playing" && state !== "paused")) return;
      if ((event.target as Element).closest("button, label, input")) return;
      // On touch screens a paused picture doubles as a viewfinder.
      const looking = state === "paused" && event.pointerType === "touch";
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        time,
        moved: false,
        looking,
      };
      stage.setPointerCapture(event.pointerId);
    },
    { signal },
  );
  stage.addEventListener(
    "pointermove",
    (event) => {
      if (draw && !drag?.moved && (event.target as Element).closest("button, label, input")) return;
      if (draw && ((!drag && event.pointerType === "mouse") || drag?.looking)) {
        const rect = stage.getBoundingClientRect();
        const lean = Math.max(-1, Math.min(1, (2 * (event.clientX - rect.left)) / rect.width - 1));
        aimX = lean * (state === "paused" ? 2.25 : 0.55);
        aimY = Math.max(-1, Math.min(1, 1 - (2 * (event.clientY - rect.top)) / rect.height));
        invalidate();
      }
      if (drag?.id !== event.pointerId) return;
      const dx = drag.x - event.clientX;
      if (!drag.moved && Math.abs(dx) < Math.max(7, Math.abs(event.clientY - drag.y))) return;
      drag.moved = true;
      if (!drag.looking) seek(drag.time + (dx / stage.clientWidth) * Math.min(duration, 12));
    },
    { signal },
  );
  stage.addEventListener(
    "pointerup",
    (event) => {
      if (drag?.id !== event.pointerId) return;
      if (!drag.moved && Math.abs(event.clientY - drag.y) < 7) toggle();
      drag = undefined;
    },
    { signal },
  );
  stage.addEventListener(
    "lostpointercapture",
    () => {
      drag = undefined;
    },
    { signal },
  );

  window.addEventListener("scroll", leave, { signal, passive: true });
  for (const event of ["pointerdown", "keydown", "wheel", "touchstart", "focusin"]) {
    window.addEventListener(event, takeOver, { signal, passive: true, capture: true });
  }
  document.addEventListener(
    "visibilitychange",
    () => {
      if (!document.hidden) return invalidate();
      cancelOpening();
      if (state === "loading") close();
      else pause();
    },
    { signal },
  );
  stage.addEventListener(
    "pointerleave",
    () => {
      if (state === "paused") return;
      aimX = aimY = 0;
      invalidate();
    },
    { signal },
  );
  window.addEventListener("resize", invalidate, { signal });
  canvas.addEventListener("webglcontextlost", () => close(true), { signal });
  queueMicrotask(() => {
    if (
      !signal.aborted &&
      firstVisit() &&
      !reduced.matches &&
      !connection?.saveData &&
      window.scrollY <= 4 &&
      !location.hash
    ) {
      opening = window.setTimeout(() => {
        if (!document.hidden && window.scrollY <= 4 && !reduced.matches) void play(true);
      }, HERO_HOLD);
    }
  });

  return {
    play,
    toggle,
    seek,
    dismiss: () => close(),
    time: () => time,
    dispose() {
      stop.abort();
      cancelAnimationFrame(frame);
      cancelOpening();
      source?.abort();
      stage.removeAttribute("data-world");
    },
  };
}
