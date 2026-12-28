import * as Sentry from "@sentry/tanstackstart-react";
import { createServerFn } from "@tanstack/react-start";
import z from "zod";

import type { Id } from "@/../convex/_generated/dataModel";

import { api } from "@/../convex/_generated/api";
import { fetchAuthQuery, guestClient } from "@/lib/auth-server";
import { getAdminSession } from "@/lib/functions/admin-session";
import { useGuestSession as readGuestSession } from "@/lib/guest-session.server";

async function guestToken() {
  if ((await getAdminSession()).status === "ok") return null;
  const { token } = (await readGuestSession()).data;
  if (!token) throw new Error("Invitation unavailable");
  return token;
}

export const getGiftLabels = createServerFn({ method: "POST" }).handler(async () =>
  Sentry.startSpan({ name: "getGiftLabels" }, async () => {
    const token = await guestToken();
    return token ? guestClient().query(api.admin.giftLabels, { token }) : fetchAuthQuery(api.admin.giftLabels, {});
  }),
);

export const getGiftAccount = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1).max(64) }))
  .handler(async ({ data }) =>
    Sentry.startSpan({ name: "getGiftAccount" }, async () => {
      const token = await guestToken();
      const id = data.id as Id<"giftAccounts">;
      return token
        ? guestClient().query(api.admin.publishedGift, { token, id })
        : fetchAuthQuery(api.admin.publishedGift, { id });
    }),
  );
