import posthog from "posthog-js";
import { useEffect } from "react";

import { authClient, resetAnalyticsIdentity } from "@/lib/auth-client";
import { createLogger } from "@/lib/logger";

const logger = createLogger("posthog.provider");

export function PostHogSessionSync() {
  return import.meta.env.PROD && import.meta.env.VITE_POSTHOG_KEY ? <SessionSync /> : null;
}

function SessionSync() {
  const { data: session, isPending } = authClient.useSession();

  useEffect(() => {
    if (isPending) return;
    if (!session?.user) {
      resetAnalyticsIdentity();
      return;
    }

    posthog.identify(session.user.id, {
      email: session.user.email,
      name: session.user.name,
    });
    logger.info("posthog identify", { userId: session.user.id });
  }, [isPending, session?.user]);

  return null;
}
