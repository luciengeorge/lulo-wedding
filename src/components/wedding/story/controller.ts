import { type Act, timeline } from "./acts";
import { atTop, grow, isTall } from "./height";
import { createPlayer } from "./player";

export type FilmPart = { part: string; key: string };

async function openPart({ part, key }: FilmPart, layout: string, signal: AbortSignal) {
  const response = await fetch(`/film/v1/${part}-${layout}.bin`, { signal });
  if (!response.ok) throw new Error("Film unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const raw = Uint8Array.from(atob(key), (char) => char.charCodeAt(0));
  const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, aes, bytes.subarray(12));
}

/** The browser gets one continuous movie, so a cut never waits on the next scene's decoder. */
export async function mountStory(
  section: HTMLElement,
  signal: AbortSignal,
  since: number,
  acts: readonly Act[],
  film: readonly FilmPart[],
) {
  const stage = section.querySelector<HTMLElement>('[data-story="stage"]');
  const video = section.querySelector<HTMLVideoElement>('[data-story="film"]');
  const hero = section.querySelector<HTMLElement>('[data-story="hero"]');
  if (!stage || !video || !hero || !video.canPlayType("video/mp4")) throw new Error("Film unsupported");
  const layout = stage.clientHeight > stage.clientWidth ? "phone" : "wide";
  const parts = await Promise.all(film.map((part) => openPart(part, layout, signal)));
  if (signal.aborted) return;

  const url = URL.createObjectURL(new Blob(parts, { type: "video/mp4" }));
  const release = () => {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  };
  signal.addEventListener("abort", release, { once: true });
  await new Promise<void>((resolve, reject) => {
    video.addEventListener("canplay", () => resolve(), { signal, once: true });
    video.addEventListener("error", () => reject(new Error("Cannot decode film")), { signal, once: true });
    video.muted = true;
    signal.addEventListener("abort", () => resolve(), { once: true });
    video.src = url;
  });
  if (!isTall(section)) await atTop(signal);
  if (signal.aborted) return;
  grow(section);
  const player = createPlayer(section, stage, since, video);
  const { captions } = timeline(acts);
  const lines = stage.querySelectorAll('[data-story="caption"]');
  let last = -1;
  let frame = 0;
  const draw = () => {
    frame = 0;
    const time = player.tick();
    const fade = Math.min(1, time / 0.55);
    video.style.opacity = String(fade);
    hero.style.visibility = fade >= 1 ? "hidden" : "";
    stage.toggleAttribute("data-night", fade > 0.5);
    const next = captions.findIndex(([start, end]) => time >= start && time <= end);
    if (next !== last) {
      lines.forEach((line, index) => line.toggleAttribute("data-on", index === next));
      last = next;
    }
    if (stage.dataset.film === "playing") schedule();
  };
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  window.addEventListener("scroll", schedule, { signal });
  window.addEventListener("resize", schedule, { signal });
  video.addEventListener("play", schedule, { signal });
  signal.addEventListener(
    "abort",
    () => {
      cancelAnimationFrame(frame);
      player.dispose();
      hero.style.visibility = "";
      video.style.opacity = "";
      delete stage.dataset.night;
      lines.forEach((line) => line.removeAttribute("data-on"));
    },
    { once: true },
  );
  draw();
  player.premiere();
}
