import * as Sentry from "@sentry/tanstackstart-react";
import { redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import z from "zod";

import { api } from "@/../convex/_generated/api";
import { getAppServerSecret } from "@/lib/app-server-secret.server";
import { fetchAuthMutation, fetchAuthQuery } from "@/lib/auth-server";
import { getClientKey } from "@/lib/client-key.server";
import { useGuestSession } from "@/lib/guest-session.server";
import { createLogger } from "@/lib/logger";
import { safeRedirect } from "@/lib/safe-redirect";

const logger = createLogger("guest-gate");

/** Where a guest this device does not know yet gets sent. The route is owned by the UI side. */
const GATE_ROUTE = "/enter";

const TokenSchema = z.object({ token: z.string().trim().min(1).max(64) });

/**
 * The shared password, asked once per device before the name search. The result
 * tells a wrong password from too many tries, so the page can say which.
 */
export const enterGate = createServerFn({ method: "POST" })
  .validator(z.object({ password: z.string().min(1).max(200) }))
  .handler(async ({ data }) => {
    return Sentry.startSpan({ name: "enterGate" }, async () => {
      const result = await fetchAuthMutation(api.rsvp.verifyGuestPassword, {
        password: data.password,
        clientKey: getClientKey(),
        serverSecret: getAppServerSecret(),
      });
      if (result.ok) {
        const session = await useGuestSession();
        await session.update({ unlocked: true });
      }
      return result;
    });
  });

/** True when this device has typed the password, or once held a party's link. */
export const hasPassedGate = createServerFn({ method: "GET" }).handler(async () => {
  return Sentry.startSpan({ name: "hasPassedGate" }, async () => {
    const session = await useGuestSession();
    return session.data.unlocked === true;
  });
});

/**
 * Lets a guest in as the party they picked from the name search, and counts it
 * as that party seeing their invitation. `choice` is the party's place in the
 * list that `search` returned; the token itself was kept in the cookie and never
 * sent out. A pick from an older search, say in another tab, finds nothing.
 */
export const enterAs = createServerFn({ method: "POST" })
  .validator(z.object({ search: z.string().max(64), choice: z.number().int().min(0).max(9) }))
  .handler(async ({ data }) => {
    return Sentry.startSpan({ name: "enterAs" }, async () => {
      const session = await useGuestSession();
      const matches = session.data.matches;
      const token = matches?.search === data.search ? matches.tokens[data.choice] : undefined;
      if (!token || !(await fetchAuthQuery(api.rsvp.tokenIsValid, { token }))) return false;

      await session.update({ token, at: Date.now(), matches: undefined, unlocked: true });

      // Stats, not the page: a visit that could not be counted must not keep anyone out.
      try {
        await fetchAuthMutation(api.rsvp.recordVisit, { token, source: "lookup" });
      } catch (error) {
        logger.warn("could not record visit", { error });
      }
      return true;
    });
  });

/**
 * A valid party link is its own way in: whoever holds it is that party, and is
 * never asked for the password, which every guest knows anyway. With
 * `remember: false` (a test copy the couple sent themselves) the link opens but
 * this device is not made that party, so its later visits are not counted as theirs.
 */
export const unlockWithToken = createServerFn({ method: "POST" })
  .validator(TokenSchema.extend({ remember: z.boolean().default(true) }))
  .handler(async ({ data }) => {
    return Sentry.startSpan({ name: "unlockWithToken" }, async () => {
      if (!(await fetchAuthQuery(api.rsvp.tokenIsValid, { token: data.token }))) return false;
      if (!data.remember) return true;

      const session = await useGuestSession();
      await session.update({ token: data.token, at: Date.now(), unlocked: true });
      return true;
    });
  });

/** No party any more, but past the password: a device that held a party's token got in properly once. */
const STRANGER_LET_IN = { token: undefined, at: undefined, matches: undefined, unlocked: true } as const;

/**
 * True when this device belongs to a party that still exists.
 *
 * Checked against Convex every time, not just read off the cookie: a party the
 * couple deleted or re-imported leaves a dead token behind, and a guest holding
 * one must be asked for their name again, not stranded on "we could not find
 * that invitation".
 */
export const isGuestUnlocked = createServerFn({ method: "GET" }).handler(async () => {
  return Sentry.startSpan({ name: "isGuestUnlocked" }, async () => {
    const session = await useGuestSession();
    const { token } = session.data;
    if (!token) return false;
    if (await fetchAuthQuery(api.rsvp.tokenIsValid, { token })) return true;

    await session.update(STRANGER_LET_IN);
    return false;
  });
});

/**
 * "Not you?": forgets the party on this device, for a shared phone or a wrong
 * pick. The device stays let in, so they get the name search, not the password.
 */
export const forgetGuest = createServerFn({ method: "POST" }).handler(async () => {
  return Sentry.startSpan({ name: "forgetGuest" }, async () => {
    const session = await useGuestSession();
    // Only a device that was a party has anything to forget. Without this check a
    // stranger could call this and be let in.
    if (!session.data.token) return;
    await session.update(STRANGER_LET_IN);
  });
});

/**
 * Call from a route's `beforeLoad` to require a known guest. Throws a redirect to
 * the name search when this device has not picked a party yet.
 *
 * Pass the route's `location.href` so the search can send them back afterwards.
 */
export async function requireGuestUnlocked(returnTo?: string): Promise<void> {
  const unlocked = await isGuestUnlocked();
  if (!unlocked) {
    // Only carried when it is worth carrying: "/" is where the search goes anyway,
    // and a redirect param pointing at the home page is just noise in the URL.
    const target = safeRedirect(returnTo);
    throw redirect({ to: GATE_ROUTE, search: target === "/" ? {} : { redirect: target } });
  }
}
