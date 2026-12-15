/**
 * STORY_FILM_KEY set, pnpm exec tsx scripts/pack-film.ts <private directory>
 * Inputs are matching silent H.264 chapters, e.g. mountain-wide.mp4 and mountain-phone.mp4.
 * Optional companion files: <chapter>-<layout>.depth.gz, one packed 128 × 72 map per frame.
 * Keep the original renders outside the checkout.
 */
import { execFileSync } from "node:child_process";
import { createCipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type Act, inOrder, timeline } from "../src/components/wedding/story/acts";
import { chapters, partKey } from "../src/lib/story-film.server";

const source = process.argv[2];
const secret = process.env.STORY_FILM_KEY?.trim();
if (!source || !secret) throw new Error("Missing render directory or STORY_FILM_KEY");
const folder = "public/film/v1";
mkdirSync(folder, { recursive: true });

function split(file: Buffer) {
  const start = file.indexOf("mdat") + 4;
  if (start < 8 || file.readUInt32BE(start - 8) !== file.length - start + 8) throw new Error("Expected one final mdat");
  return { header: file.subarray(0, start), samples: file.subarray(start) };
}

function seal(secret: string, part: string, name: string, bytes: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", partKey(secret, part), iv);
  if (name.endsWith(".depth")) cipher.setAAD(Buffer.from(name));
  const sealed = Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
  writeFileSync(join(folder, name + ".bin"), sealed);
}

const scratch = mkdtempSync(join(tmpdir(), "film-"));
const cut = join(scratch, "cut.mp4");
try {
  for (const layout of ["wide", "phone"]) {
    const saved = new Set<string>();
    for (let mask = 0; mask < 8; mask++) {
      const optional: Act[] = ["terrace", "garden", "brunch"];
      const acts = inOrder(optional.filter((_, bit) => mask & (1 << bit)));
      const parts = chapters(acts);
      const files = parts.map((part) => `${part}-${layout}.mp4`);
      const args = [
        "-loglevel",
        "error",
        "-f",
        "concat",
        "-safe",
        "0",
        "-auto_convert",
        "0",
        "-protocol_whitelist",
        "file,pipe",
        "-i",
        "pipe:0",
        "-c",
        "copy",
        "-movflags",
        "+faststart",
        "-y",
        cut,
      ];
      execFileSync("ffmpeg", args, { cwd: source, input: files.map((name) => "file 'file:" + name + "'\n").join("") });
      const duration = execFileSync(
        "ffprobe",
        ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", cut],
        { cwd: source },
      );
      const { header, samples } = split(readFileSync(cut));
      const chunks = files.map((file) => split(readFileSync(join(source, file))).samples);
      if (!Buffer.concat(chunks).equals(samples) || Math.abs(Number(duration) - timeline(acts).seconds) > 0.001) {
        throw new Error("Chapter samples or timing do not match the assembled film");
      }
      const names = [`header-${parts.join("-")}`, ...parts];
      for (const [index, bytes] of [header, ...chunks].entries()) {
        const part = names[index];
        if (saved.has(part)) continue;
        const name = `${part}-${layout}`;
        seal(secret, part, name, bytes);
        if (index !== 0 && existsSync(join(source, name + ".depth.gz"))) {
          seal(secret, part, name + ".depth", readFileSync(join(source, name + ".depth.gz")));
        }
        saved.add(part);
      }
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
