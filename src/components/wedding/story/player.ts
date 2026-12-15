import { type FilmPart, loadFilm } from "./controller";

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

export function createPlayer(video: HTMLVideoElement, film: readonly FilmPart[], change: (state: Film) => void) {
  const stop = new AbortController();
  const { signal } = stop;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  let opening = 0;
  let request = 0;
  let source = new AbortController();
  let loaded: Promise<void> | undefined;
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

  function close() {
    drag = undefined;
    cancelOpening();
    request++;
    if (state === "rest" || state === "failed") return;
    if (state === "loading" && !video.readyState) {
      source.abort();
      source = new AbortController();
      loaded = undefined;
    }
    video.pause();
    show("rest");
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
    const id = ++request;
    if (!automatic) window.scrollTo({ top: 0, behavior: "instant" });
    show("loading");
    try {
      loaded ??= loadFilm(video, film, source.signal);
      await loaded;
    } catch {
      if (id === request) {
        source.abort();
        show("failed");
      }
      return;
    }
    if (signal.aborted || id !== request) return;
    if (window.scrollY > 4 || document.hidden) return close();
    video.currentTime = 0;
    await resume(id);
  }

  async function resume(id: number) {
    try {
      await video.play();
      if (id === request) show("playing");
    } catch {
      // A browser may refuse autoplay. Leave the invitation ready for a tap.
      if (id === request) show("rest");
    }
  }

  function pause() {
    if (state !== "playing") return;
    video.pause();
    show("paused");
  }

  function toggle() {
    if (state === "paused") void resume(++request);
    else pause();
  }

  function seek(seconds: number) {
    if ((state !== "playing" && state !== "paused") || !Number.isFinite(video.duration)) return;
    request++;
    pause();
    video.currentTime = Math.max(0, Math.min(seconds, video.duration - 1 / 25));
  }

  function takeOver() {
    if (state === "loading" && startingAutomatically) close();
    else cancelOpening();
  }

  function leave() {
    if (window.scrollY > 4) close();
  }

  // Only horizontal drags scrub. Vertical swipes stay with the page.
  const stage = video.parentElement!;
  stage.addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary || event.button !== 0 || (state !== "playing" && state !== "paused")) return;
      if ((event.target as Element).closest("button, label, input")) return;
      // On touch screens a paused picture doubles as a viewfinder.
      const looking = state === "paused" && event.pointerType === "touch" && stage.hasAttribute("data-world");
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        time: video.currentTime,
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
      if (drag?.id !== event.pointerId) return;
      const dx = drag.x - event.clientX;
      if (!drag.moved && Math.abs(dx) < Math.max(7, Math.abs(event.clientY - drag.y))) return;
      drag.moved = true;
      if (!drag.looking) seek(drag.time + (dx / stage.clientWidth) * Math.min(video.duration, 12));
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
      if (!document.hidden) return;
      cancelOpening();
      if (state === "loading") close();
      else pause();
    },
    { signal },
  );
  video.addEventListener(
    "ended",
    () => {
      if (state === "playing") schedule();
    },
    { signal },
  );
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
    dismiss: close,
    progress: () => (video.duration > 0 ? video.currentTime / video.duration : 0),
    dispose() {
      request++;
      cancelOpening();
      video.pause();
      stop.abort();
      source.abort();
    },
  };
}
