import { createHmac } from "node:crypto";

import { type Act, timeline } from "@/components/wedding/story/acts";

export function sceneKey(secret: string, part: string) {
  return createHmac("sha256", secret)
    .update("story-scene/v1/" + part)
    .digest();
}

/** Only the scenes in the server's invitation get a decryption key. */
export function scenesFor(acts: readonly Act[]) {
  const secret = process.env.STORY_SCENE_KEY?.trim();
  if (!secret) return null;
  return timeline(acts).shots.map(({ part }) => ({
    part,
    key: sceneKey(secret, part).toString("base64"),
  }));
}
