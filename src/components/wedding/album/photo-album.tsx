import { useRef, useState, type CSSProperties, type KeyboardEvent, type Touch, type TouchEvent } from "react";

import { collage, collageHeight, photos, type Photo } from "./album-data";

function Icon({ kind }: { kind: "left" | "right" | "close" }) {
  const paths = {
    left: "M20 12H4m7-7-7 7 7 7",
    right: "M4 12h16m-7-7 7 7-7 7",
    close: "M5 5l14 14m0-14L5 19",
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[kind]} />
    </svg>
  );
}

function useNavigation(move: (delta: number) => void) {
  const start = useRef<Touch | null>(null);
  return {
    onKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        move(event.key === "ArrowLeft" ? -1 : 1);
      }
    },
    onTouchStart(event: TouchEvent) {
      start.current = event.touches.length === 1 ? event.touches[0] : null;
    },
    onTouchEnd(event: TouchEvent) {
      if (!start.current) return;
      const dx = event.changedTouches[0].clientX - start.current.clientX;
      const dy = event.changedTouches[0].clientY - start.current.clientY;
      start.current = null;
      if (Math.abs(dx) > Math.max(40, Math.abs(dy) * 1.5)) move(dx > 0 ? -1 : 1);
    },
  };
}

function counter(index: number, total: number) {
  return String(index + 1).padStart(2, "0") + " / " + String(total).padStart(2, "0");
}

// Animate from the clicked print only. Other photos can be well outside the viewport.
function animatePrint(frame: HTMLElement, source: HTMLElement | null, closing = false) {
  if (!frame.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const opening = frame.getAnimations()[0];
  if (closing && opening) {
    opening.reverse();
    return opening;
  }

  let from = "scale(0.94)";
  if (source) {
    const start = source.getBoundingClientRect();
    const end = frame.getBoundingClientRect();
    const x = start.x + start.width / 2 - end.x - end.width / 2;
    const y = start.y + start.height / 2 - end.y - end.height / 2;
    from = `translate(${x}px, ${y}px) scale(${start.width / end.width})`;
  }
  return frame.animate(
    [
      { transform: from, opacity: source ? 0.6 : 0 },
      { transform: "none", opacity: 1 },
    ],
    {
      duration: closing ? 190 : 280,
      direction: closing ? "reverse" : "normal",
      easing: closing ? "ease-out" : "cubic-bezier(.18,.75,.22,1)",
    },
  );
}

export function PhotoAlbum() {
  const viewer = useRef<HTMLDialogElement>(null);
  const source = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState<number | null>(null);
  const current = index === null ? null : photos[index];

  function sizePhoto(image: HTMLImageElement) {
    const print = frame.current;
    if (!print || viewer.current?.dataset.closing || print.style.getPropertyValue("--ratio")) return;
    // The preview and full-size photo share a frame, so loading the original doesn't shift it.
    print.style.setProperty("--ratio", String(image.naturalWidth / image.naturalHeight));
    animatePrint(print, source.current);
  }

  function dismiss() {
    const dialog = viewer.current;
    if (!dialog || dialog.dataset.closing) return;
    const print = frame.current;
    const animation = print?.offsetWidth && animatePrint(print, source.current, true);
    if (!animation) return dialog.close();
    dialog.dataset.closing = "true";
    animation.onfinish = () => dialog.close();
  }

  function movePhoto(delta: number) {
    if (viewer.current?.dataset.closing) return;
    source.current = null;
    setIndex((i) => (i === null ? null : (i + delta + photos.length) % photos.length));
  }
  const zoom = useNavigation(movePhoto);

  function thumbnail({ id, alt, position }: Photo, style?: CSSProperties) {
    return (
      <button
        key={id}
        type="button"
        data-photo={id}
        className={style ? "album-print" : undefined}
        style={style}
        aria-haspopup="dialog"
        onClick={(event) => {
          source.current = event.currentTarget;
          setIndex(photos.findIndex((photo) => photo.id === id));
          viewer.current?.showModal();
        }}
      >
        <img
          src={"/api/media/album/prints/" + id + ".webp"}
          alt={alt}
          style={{ objectPosition: position }}
          loading="lazy"
          decoding="async"
          fetchPriority="low"
        />
      </button>
    );
  }

  return (
    <section
      className="album scroll-mt-(--jump-h) pt-14 text-center font-display text-ink outline-none lg:pt-24"
      id="album"
      tabIndex={-1}
      aria-labelledby="album-heading"
    >
      <header className="flex flex-col gap-1 lg:gap-1.5">
        <p className="text-xs leading-4 font-semibold tracking-caps text-faded uppercase lg:text-[13px]">Photos</p>
        <h2 className="font-script text-[44px] leading-[52px] lg:text-[64px] lg:leading-[72px]" id="album-heading">
          A little bit of us
        </h2>
      </header>
      <div className="album-book">
        <div
          className="album-spread"
          style={
            {
              "--height": collageHeight("frame") + "cqw",
              "--wide-height": collageHeight("wide") + "cqw",
            } as CSSProperties
          }
        >
          {collage.map((item) => {
            const [left, top, width, height, rotation] = item.frame;
            const [wideLeft, wideTop, wideWidth, wideHeight, wideRotation] = item.wide;
            const style = {
              "--left": left + "cqw",
              "--top": top + "cqw",
              "--width": width + "cqw",
              "--height": height + "cqw",
              "--rotation": rotation + "deg",
              "--wide-left": wideLeft + "cqw",
              "--wide-top": wideTop + "cqw",
              "--wide-width": wideWidth + "cqw",
              "--wide-height": wideHeight + "cqw",
              "--wide-rotation": wideRotation + "deg",
            } as CSSProperties;
            if ("film" in item)
              return (
                <div className="album-film" key={item.film[0].id} style={style}>
                  {item.film.map((photo) => thumbnail(photo))}
                </div>
              );
            return thumbnail(item, style);
          })}
        </div>
      </div>
      <dialog
        className="photo-viewer"
        aria-label="Enlarged photo"
        ref={viewer}
        {...zoom}
        onClick={(event) => {
          if (event.target === event.currentTarget) dismiss();
        }}
        onCancel={(event) => {
          event.preventDefault();
          dismiss();
        }}
        onClose={(event) => {
          delete event.currentTarget.dataset.closing;
          setIndex(null);
        }}
      >
        <button type="button" className="viewer-close" aria-label="Close photo" onClick={dismiss}>
          <Icon kind="close" />
        </button>
        {current && index !== null && (
          <>
            <div className="viewer-image" key={current.id} ref={frame}>
              <img
                src={"/api/media/album/prints/" + current.id + ".webp"}
                alt=""
                onLoad={(event) => sizePhoto(event.currentTarget)}
              />
              <img
                src={"/api/media/album/full/" + current.id + ".webp"}
                alt={current.alt}
                onLoad={(event) => sizePhoto(event.currentTarget)}
                onError={(event) => {
                  event.currentTarget.hidden = true;
                }}
              />
            </div>
            <span className="viewer-counter" aria-live="polite">
              {counter(index, photos.length)}
              <span className="sr-only"> {current.alt}</span>
            </span>
            <div className="album-controls">
              <button type="button" aria-label="Previous photo" onClick={() => movePhoto(-1)}>
                <Icon kind="left" />
              </button>
              <button type="button" aria-label="Next photo" onClick={() => movePhoto(1)}>
                <Icon kind="right" />
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
