import { createFileRoute } from "@tanstack/react-router";
import z from "zod";

import { Home } from "@/components/wedding/home";
import { guestRedirect } from "@/lib/functions/guest-gate";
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
  component: HomePage,
});

function HomePage() {
  return <Home data={Route.useLoaderData()} />;
}
