import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { adminClient, magicLinkClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import posthog from "posthog-js";

// Same-origin: the app proxies /api/auth/* to the Convex auth handler (see
// src/routes/api/auth.$.ts), so no baseURL is needed and there's no cross-origin CORS.
export const authClient = createAuthClient({
  plugins: [convexClient(), magicLinkClient(), adminClient()],
});

/** An explicit sign-out and the session listener can both see the same logout. */
export function resetAnalyticsIdentity() {
  if (import.meta.env.PROD && import.meta.env.VITE_POSTHOG_KEY && posthog.get_property("$user_id")) {
    posthog.reset();
  }
}

/** The admin can also sign out from the invitation, outside the account layouts. */
export async function signOut() {
  const result = await authClient.signOut();
  if (result.error) throw new Error("Sign out failed");
  resetAnalyticsIdentity();
}
