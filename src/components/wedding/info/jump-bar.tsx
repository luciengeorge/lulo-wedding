import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { FEATURES } from "@/lib/flags";
import { cn } from "@/lib/utils";

export const INFO_SECTIONS = [
  { id: "schedule", label: "Schedule" },
  { id: "travel", label: "Travel" },
  { id: "stay", label: "Stay" },
  { id: "faq", label: "FAQ" },
  { id: "discover", label: "Discover" },
  { id: "registry", label: "Registry" },
] as const;

const WITH_ALBUM = [...INFO_SECTIONS, { id: "album", label: "Photos" }];

export type RsvpTarget = { token: string; test: boolean } | null;

export function rsvpLink(rsvp: RsvpTarget) {
  if (!rsvp) return { to: "/rsvp" } as const;
  return {
    to: "/rsvp/$token",
    params: { token: rsvp.token },
    search: rsvp.test ? { test: 1 } : { via: "remembered" },
    // Hovering must not switch the remembered party or log a visit.
    preload: false,
  } as const;
}

const WITHOUT_REGISTRY = INFO_SECTIONS.filter((section) => section.id !== "registry");

export function JumpBar({
  showAlbum,
  showRegistry = true,
  rsvp,
}: {
  showAlbum: boolean;
  showRegistry?: boolean;
  rsvp: RsvpTarget;
}) {
  const sections = showAlbum ? WITH_ALBUM : showRegistry ? INFO_SECTIONS : WITHOUT_REGISTRY;
  const active = useActiveSection(sections);
  const linksRef = useRef<HTMLDivElement>(null);

  // On a phone the links scroll sideways; keep the current one in view. Scrolls
  // the strip itself, not scrollIntoView, which would also move the page.
  useEffect(() => {
    const strip = linksRef.current;
    const link = strip?.querySelector<HTMLElement>(`[data-section="${active ?? "schedule"}"]`);
    if (!strip || !link || strip.scrollWidth <= strip.clientWidth) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    strip.scrollTo({
      left: link.offsetLeft - strip.clientWidth / 2 + link.offsetWidth / 2,
      behavior: reduce ? "auto" : "smooth",
    });
  }, [active]);

  return (
    <nav
      aria-label="On this page"
      className="sticky top-0 z-30 flex h-(--jump-h) shrink-0 items-center border-b border-rule bg-paper md:px-8 lg:px-12"
    >
      {/* Equal side columns keep the links centred when they fit in one row. */}
      <a
        href="#top"
        onClick={(event) => jumpTo(event, "top")}
        aria-label="Laura &amp; Lucien"
        className="hidden w-22 shrink-0 items-center gap-3.5 md:flex lg:w-[140px] xl:w-[220px]"
      >
        <img src="/art/monogram-ink.svg" alt="" className="h-[31px] w-[30px]" />
        <span aria-hidden className="hidden font-script text-2xl leading-7 text-ink xl:inline">
          Laura <span className="lulo-ampersand">&amp;</span> Lucien
        </span>
      </a>

      <div
        ref={linksRef}
        className="relative flex min-w-0 flex-1 [scrollbar-width:none] items-center gap-5 overflow-x-auto [mask-image:linear-gradient(to_right,black_calc(100%_-_4rem),transparent)] pl-5 has-focus-visible:[mask-image:none] md:justify-center-safe md:gap-4 md:[mask-image:none] md:pl-0 lg:gap-5 xl:gap-6 [&::-webkit-scrollbar]:hidden"
      >
        {sections.map((section) => (
          <a
            key={section.id}
            href={`#${section.id}`}
            data-section={section.id}
            aria-current={active === section.id ? "location" : undefined}
            onClick={(event) => jumpTo(event, section.id)}
            className={cn(
              "flex h-11 shrink-0 items-center border-b pb-0.5 font-display text-xs font-semibold tracking-[0.18em] whitespace-nowrap uppercase transition-colors lg:text-[13px]",
              "focus-visible:-mx-1 focus-visible:px-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink",
              active === section.id ? "border-ink text-ink" : "border-transparent text-faded hover:text-ink",
            )}
          >
            {section.label}
          </a>
        ))}
        {/* As wide as the fade, so the last link can scroll fully clear of it. */}
        <span aria-hidden className="w-16 shrink-0 md:hidden" />
      </div>

      {FEATURES.rsvp ? (
        <div className="flex shrink-0 justify-end md:w-22 lg:w-[140px] xl:w-[220px]">
          <Link
            {...rsvpLink(rsvp)}
            className="relative mr-4 flex h-9 items-center rounded-[3px] border border-ink/60 px-4 font-display text-xs font-semibold tracking-[0.18em] text-ink transition-colors before:absolute before:inset-x-0 before:-inset-y-1 hover:bg-ink hover:text-paper md:mr-0 lg:h-10 lg:px-6 lg:text-[13px]"
          >
            RSVP
          </Link>
        </div>
      ) : (
        <span aria-hidden className="hidden w-22 md:block lg:w-[140px] xl:w-[220px]" />
      )}
    </nav>
  );
}

/**
 * Glides to the section rather than cutting to it, so the guest can see they
 * moved down the same page. Done here, not with `scroll-behavior: smooth` on
 * <html>, which would also animate the router's scroll on every page change.
 *
 * The address bar is left alone: the router patches `history.replaceState`, so
 * writing the hash re-runs the route and cuts the glide short. Each link keeps
 * its `#id` href, so "copy link" still gives a link to the section.
 */
function jumpTo(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
  const target = document.getElementById(id);
  const newTab = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  if (!target || newTab) return;
  event.preventDefault();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
  target.focus({ preventScroll: true });
}

/** The section being read: the last one whose top has passed a line a third of the way down. */
function useActiveSection(sections: readonly { id: string }[]) {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const elements = sections
      .map((section) => document.getElementById(section.id))
      .filter((element): element is HTMLElement => element !== null);
    const visible = new Set<string>();

    const update = () => {
      // The last section is too short to reach the band, so the foot of the page counts as it.
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      const current = atEnd ? elements.at(-1) : elements.find((element) => visible.has(element.id));
      setActive(current?.id ?? null);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        update();
      },
      // A thin band near the top: whichever section crosses it is the one being read.
      { rootMargin: "-30% 0px -69% 0px" },
    );

    for (const element of elements) observer.observe(element);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
    };
  }, [sections]);

  return active;
}
