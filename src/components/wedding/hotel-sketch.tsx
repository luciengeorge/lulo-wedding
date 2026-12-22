import { useEffect, useRef, useState } from "react";

/**
 * Loaded as `#still`, a drawing holds still. The page has to ask: a browser
 * does not reliably pass its reduced motion setting on to an image. The query
 * string keeps the still copy apart from the moving one in the browser's cache.
 */
const STILL = "?still#still";
const WIDE = "(min-width: 40rem)";
const REDUCED = "(prefers-reduced-motion: reduce)";

/**
 * The InterContinental Mzaar in pencil, seen from up the slope: the main
 * block, its tower, the terrace, and the village and mountain round it.
 * Decoration only.
 *
 * The drawings are SVG files that draw themselves in, written by
 * tools/hotel-sketch: a wide one, and a narrow one closer in on the hotel for
 * phones. The image is only added once the frame is in sight, so the drawing
 * starts where it can be seen.
 */
export function HotelSketch() {
  const frame = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const box = frame.current;
    if (!box) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setShown(true);
        observer.disconnect();
      },
      { threshold: 0.3 },
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={frame}
      aria-hidden
      className="mx-auto mt-6 mb-2 aspect-[4/3] w-full max-w-[110svh] overflow-hidden sm:aspect-[900/636]"
    >
      {shown ? (
        <picture>
          <source media={`${REDUCED} and ${WIDE}`} srcSet={`/art/hotel/hotel.svg${STILL}`} />
          <source media={REDUCED} srcSet={`/art/hotel/hotel-narrow.svg${STILL}`} />
          <source media={WIDE} srcSet="/art/hotel/hotel.svg" />
          <img src="/art/hotel/hotel-narrow.svg" alt="" decoding="async" className="block size-full" />
        </picture>
      ) : null}
    </div>
  );
}
