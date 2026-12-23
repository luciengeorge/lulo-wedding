import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import z from "zod";

import { AdminBar } from "@/components/wedding/admin-bar";
import { PhotoAlbum } from "@/components/wedding/album/photo-album";
import { InfoSections } from "@/components/wedding/info/info-sections";
import { JumpBar } from "@/components/wedding/info/jump-bar";
import { Monogram } from "@/components/wedding/monogram";
import { Story, WatchStory } from "@/components/wedding/story/story";
import { VenueSketch } from "@/components/wedding/venue-sketch";
import { FEATURES } from "@/lib/flags";
import { forgetGuest, guestRedirect } from "@/lib/functions/guest-gate";
import { getHomeContent } from "@/lib/functions/home-content";
import { canonical, seo } from "@/lib/seo";

// `as` is the couple's "view as this party" preview. Junk is dropped, not an error page.
// Same cap as getHomeContent, so a long value is dropped here instead of failing the loader.
const HomeSearchSchema = z.object({ as: z.string().max(64).optional().catch(undefined) });

export const Route = createFileRoute("/")({
  validateSearch: HomeSearchSchema,
  loaderDeps: ({ search }) => ({ as: search.as }),
  // The hero's story is set up once for the acts the page arrives with, so another party's page is a new page.
  remountDeps: ({ loaderDeps }) => loaderDeps,
  loader: {
    // On a shared device, Back must wait for access before showing a cached invitation.
    staleReloadMode: "blocking",
    handler: async ({ deps, location }) => {
      const content = await getHomeContent({ data: { as: deps.as } });
      if (!content) throw guestRedirect(location.href);
      return content;
    },
  },
  head: () => ({
    meta: seo({
      description: "17 July 2027, Faraya, Lebanon. The schedule, travel, where to stay and how to reply.",
      path: "/",
    }),
    links: [canonical("/")],
  }),
  component: Home,
});

function Home() {
  const { isAdmin, preview, guest, story, showAlbum, ...content } = Route.useLoaderData();

  return (
    <div id="top" className="lulo-paper flex min-h-svh w-full flex-col">
      <div className="lulo-invitation flex flex-col">
        {preview ? <PreviewBar name={preview} /> : null}
        <Story {...story}>
          <Hero guest={guest} isAdmin={isAdmin} />
        </Story>
      </div>
      <JumpBar showAlbum={showAlbum} />
      <InfoSections {...content} />
      {showAlbum ? <PhotoAlbum /> : null}
      <Closing />
    </div>
  );
}

/** Says whose page the couple are looking at, so a preview is never mistaken for their own. */
function PreviewBar({ name }: { name: string }) {
  return (
    <div className="flex items-center justify-center gap-4 bg-ink px-4 py-2.5 font-display text-[13px] text-paper compact:py-1">
      <p>
        Viewing as <span className="font-semibold">{name}</span>
      </p>
      <Link to="/" className="font-semibold tracking-caps underline decoration-amber underline-offset-4">
        EXIT
      </Link>
    </div>
  );
}

function Hero({ guest, isAdmin }: { guest: string | null; isAdmin: boolean }) {
  return (
    <div className="lulo-hero relative flex w-full flex-col overflow-hidden text-ink">
      <VenueSketch />
      <OliveBranch />

      {isAdmin ? <AdminBar /> : null}

      {/* Kept clear of the party drawn along the bottom; see `.lulo-hero`. Phones:
          centred, but the bottom spacer never shrinks below the fairy lights, so
          on a short screen the content moves up instead, and below about 660px
          tall the type and gaps shrink with the height (the svh sizes) so the
          whole save-the-date fits. Wide screens: sized off --hero-u. */}
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center before:flex-1 after:min-h-[calc(var(--scene-party)*0.147+12px)] after:flex-1 lg:pb-[calc(var(--scene-party)*0.17)] lg:after:min-h-0">
        {guest ? <Welcome name={guest} /> : null}
        <Monogram className="z-1 w-[min(56px,8svh)] lg:w-[calc(var(--hero-u)*8.6)] short:w-[7svh]" />

        <h1
          className="lulo-names lulo-rise font-title tracking-[-0.05em]"
          style={{ "--rise-delay": "1500ms" } as React.CSSProperties}
        >
          <span>Laura</span>{" "}
          <span>
            <span className="font-script tracking-normal">and </span>Lucien
          </span>
        </h1>

        <p
          className="lulo-rise mt-[min(38px,4.5svh)] flex items-center gap-[0.48em] font-display text-[length:min(29px,4.3svh)] leading-[1.18] tracking-[0.02em] lg:text-[length:calc(var(--hero-u)*3.95)] short:mt-1"
          style={{ "--rise-delay": "1800ms" } as React.CSSProperties}
        >
          <span>17</span>
          <Dot />
          <span>07</span>
          <Dot />
          <span>27</span>
        </p>

        <p
          className="lulo-rise mt-[min(13px,1.8svh)] pl-[0.25em] font-label text-xs font-medium tracking-[0.25em] lg:text-sm short:mt-1"
          style={{ "--rise-delay": "2000ms" } as React.CSSProperties}
        >
          FARAYA · LEBANON
        </p>

        <WatchStory />
      </div>
    </div>
  );
}

/** Whose page this is, and a way out for a shared phone or a wrong pick in the search. */
function Welcome({ name }: { name: string }) {
  const router = useRouter();

  async function notMe() {
    await forgetGuest();
    await router.navigate({ to: "/enter" });
  }

  return (
    <div
      className="lulo-welcome lulo-rise mb-[min(27px,3.8svh)] flex flex-wrap items-baseline justify-center gap-x-3 gap-y-1 lg:mb-[calc(var(--hero-u)*2.8)] compact:mb-2"
      style={{ "--rise-delay": "1300ms" } as React.CSSProperties}
    >
      <p className="max-w-[72vw] font-display text-base leading-6 text-balance wrap-anywhere text-bark">
        Welcome, <span className="font-medium">{name}</span>
      </p>
      <button
        type="button"
        onClick={() => void notMe()}
        className="font-display text-[14px] text-faded italic underline decoration-amber underline-offset-4 hover:text-ink"
      >
        Not you?
      </button>
    </div>
  );
}

function Dot() {
  return <span aria-hidden className="block size-1 rounded-full bg-current" />;
}

function OliveBranch() {
  return (
    <div
      aria-hidden
      className="lulo-sway pointer-events-none absolute -top-9 -left-12 w-[min(144px,32vw,20svh)] lg:-top-13 lg:-left-16 lg:w-[min(242px,24svh)]"
      style={{ "--sway-duration": "13s" } as React.CSSProperties}
    >
      <img
        alt=""
        src="/art/olive-branch.webp"
        srcSet="/art/olive-branch-240.webp 240w, /art/olive-branch-320.webp 320w, /art/olive-branch.webp 435w"
        sizes="(min-width: 64rem) min(242px, 24svh), min(144px, 32vw, 20svh)"
        className="lulo-grow block w-full"
      />
    </div>
  );
}

/** One last way to reply before the album. */
function Closing() {
  return (
    <div className="flex flex-col items-center gap-5 px-6 py-16 lg:py-24">
      <span aria-hidden className="block h-px w-[52px] bg-amber" />
      <p className="text-center font-title text-[34px] leading-10 tracking-tight text-ink lg:text-[44px] lg:leading-[52px]">
        We cannot wait to see you
      </p>
      {FEATURES.rsvp ? (
        <Link
          to="/rsvp"
          className="flex h-[52px] w-full max-w-[342px] items-center justify-center rounded-[3px] bg-ink font-label text-sm font-medium tracking-[0.16em] text-paper transition-opacity hover:opacity-90"
        >
          RSVP
        </Link>
      ) : null}
    </div>
  );
}
