import { useEffect, useRef, useState } from "react";
import { preload } from "react-dom";

/**
 * Loaded as `#still`, a drawing holds still. The page has to ask: a browser
 * does not reliably pass its reduced motion setting on to an image. The query
 * string keeps the still copy apart from the moving one in the browser's cache.
 */
const STILL = "?still#still";
const WIDE = "(min-width: 40rem)";
const REDUCED = "(prefers-reduced-motion: reduce)";
const LANDSCAPE = "/art/hotel/hotel.svg";
const CLOSE_UP = "/art/hotel/hotel-narrow.svg";

/**
 * The InterContinental Mzaar in pencil, seen from up the slope: the main
 * block, its tower, the terrace, and the village and mountain round it.
 * Decoration only.
 *
 * The drawings are SVG files that draw themselves in, written by
 * tools/hotel-sketch: a wide one, and a narrow one closer in on the hotel for
 * phones. Give the download a short head start as the frame approaches.
 */
export function HotelSketch() {
  const frame = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const box = frame.current;
    if (!box) return;
    // Fetch the right crop early, but don't let the SVG draw itself offscreen.
    const nearby = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        const src = window.matchMedia(WIDE).matches ? LANDSCAPE : CLOSE_UP;
        preload(window.matchMedia(REDUCED).matches ? src + STILL : src, { as: "image" });
        nearby.disconnect();
      },
      { rootMargin: "120px 0px" },
    );
    const visible = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.intersectionRatio >= 0.01)) return;
        setShown(true);
        visible.disconnect();
      },
      { threshold: 0.01 },
    );
    nearby.observe(box);
    visible.observe(box);
    return () => {
      nearby.disconnect();
      visible.disconnect();
    };
  }, []);

  return (
    <div
      ref={frame}
      aria-hidden
      className="lulo-hotel mx-auto mt-6 mb-2 aspect-[4/3] w-full max-w-[110svh] overflow-hidden sm:aspect-[900/636]"
    >
      {shown ? (
        <picture>
          <source media={`${REDUCED} and ${WIDE}`} srcSet={LANDSCAPE + STILL} />
          <source media={REDUCED} srcSet={CLOSE_UP + STILL} />
          <source media={WIDE} srcSet={LANDSCAPE} />
          <img src={CLOSE_UP} alt="" decoding="async" className="block size-full" />
        </picture>
      ) : null}
    </div>
  );
}
