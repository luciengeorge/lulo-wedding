export type FilmPart = { part: string; key: string };

async function openPart({ key }: FilmPart, file: string, signal: AbortSignal) {
  const response = await fetch(`/film/v1/${file}.bin`, { signal });
  if (!response.ok) throw new Error("Film unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const raw = Uint8Array.from(atob(key), (char) => char.charCodeAt(0));
  const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const additionalData = file.endsWith(".depth") ? new TextEncoder().encode(file) : new Uint8Array();
  return crypto.subtle.decrypt({ name: "AES-GCM", additionalData, iv: bytes.subarray(0, 12) }, aes, bytes.subarray(12));
}

async function enhance(video: HTMLVideoElement, film: readonly FilmPart[], layout: string, signal: AbortSignal) {
  const canvas = video.parentElement?.querySelector("canvas");
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (!canvas || connection?.saveData || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const context = canvas.getContext("webgl2", { alpha: false, antialias: false });
  if (!context) return;

  const { mount } = await import("./world");
  if (signal.aborted) return;
  const world = mount(video, context, signal, layout === "phone");
  if (!("DecompressionStream" in window)) return;
  const maps = await Promise.all(
    film.slice(1).map(async (part) => {
      const data = await openPart(part, `${part.part}-${layout}.depth`, signal);
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
      return { name: part.part, data: new Uint8Array(await new Response(stream).arrayBuffer()) };
    }),
  );
  if (!signal.aborted) world.setMaps(maps);
}

/** Only decrypt the invitation's cut, and only when a showing is due. */
export async function loadFilm(video: HTMLVideoElement, film: readonly FilmPart[], signal: AbortSignal) {
  if (!video.canPlayType("video/mp4")) throw new Error("Film unsupported");
  const layout = video.clientHeight > video.clientWidth ? "phone" : "wide";
  // The movie remains playable on its own, including when the depth pass is missing.
  void enhance(video, film, layout, signal).catch(() => {});
  const parts = await Promise.all(film.map((part) => openPart(part, `${part.part}-${layout}`, signal)));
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
}
