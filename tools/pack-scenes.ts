import { createCipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { timeline } from "../src/components/wedding/story/acts";
import { sceneKey } from "../src/lib/story-scenes.server";

const source = process.argv[2];
const secret = process.env.STORY_SCENE_KEY?.trim();
if (!source || !secret) throw new Error("Set STORY_SCENE_KEY and pass the private scene directory");
const parts = new Set(
  [...timeline(["terrace", "garden", "brunch"]).shots, ...timeline(["garden"]).shots].map((s) => s.part),
);
mkdirSync("public/scenes", { recursive: true });
for (const part of parts) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sceneKey(secret, part), iv);
  const data = readFileSync(join(source, part + ".gz"));
  writeFileSync(
    "public/scenes/" + part + ".bin",
    Buffer.concat([iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]),
  );
}
