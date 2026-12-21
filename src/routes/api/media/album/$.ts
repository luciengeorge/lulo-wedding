import { createFileRoute } from "@tanstack/react-router";

import { albumPhoto } from "@/lib/album.server";

export const Route = createFileRoute("/api/media/album/$")({
  server: {
    handlers: {
      GET: ({ params }) => albumPhoto(params._splat ?? ""),
    },
  },
});
