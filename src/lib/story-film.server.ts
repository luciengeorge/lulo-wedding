import { createHmac } from "node:crypto";

import type { Act } from "@/components/wedding/story/acts";

/** A cut has its own MP4 header. Its video samples are shared with other cuts, once per chapter. */
export function chapters(acts: readonly Act[]) {
  const terrace = acts.includes("terrace");
  const wedding = acts.includes("garden");
  const parts: string[] = [];
  if (terrace) parts.push(wedding ? "opening" : "terrace");
  else if (wedding) parts.push("arrival");
  if (wedding) parts.push("road");
  parts.push("mountain");
  if (acts.includes("brunch")) parts.push("brunch");
  return parts;
}

export function partKey(secret: string, part: string) {
  return createHmac("sha256", secret)
    .update("film-v1/" + part)
    .digest();
}

/** Only issue keys for this invitation. The master never leaves the server. */
export function filmFor(acts: readonly Act[]) {
  const secret = process.env.STORY_FILM_KEY?.trim();
  if (!secret) return null;
  const parts = chapters(acts);
  return [`header-${parts.join("-")}`, ...parts].map((part) => ({
    part,
    key: partKey(secret, part).toString("base64"),
  }));
}
