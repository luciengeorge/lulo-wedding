export type FilmPart = { part: string; key: string };

async function openPart({ key }: FilmPart, file: string, signal: AbortSignal) {
  const response = await fetch(`/film/v1/${file}.bin`, { signal });
  if (!response.ok) throw new Error("Film unavailable");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const raw = Uint8Array.from(atob(key), (char) => char.charCodeAt(0));
  const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, aes, bytes.subarray(12));
}

/** Only decrypt the invitation's cut, and only when a showing is due. */
export async function loadFilm(video: HTMLVideoElement, film: readonly FilmPart[], signal: AbortSignal) {
  if (!video.canPlayType("video/mp4")) throw new Error("Film unsupported");
  const layout = video.clientHeight > video.clientWidth ? "phone" : "wide";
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
