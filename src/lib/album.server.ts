import { AwsClient } from "aws4fetch";

import { photos } from "@/components/wedding/album/album-data";
import { getAdminSession } from "@/lib/functions/admin-session";
import { isGuestUnlocked } from "@/lib/functions/guest-gate";

const prints = new Set(photos.map(({ id }) => id + ".webp"));

function albumConfig() {
  const url = process.env.ALBUM_R2_BUCKET_URL?.trim().replace(/\/$/, "");
  const accessKeyId = process.env.ALBUM_R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.ALBUM_R2_SECRET_ACCESS_KEY?.trim();
  return url && accessKeyId && secretAccessKey ? { url, accessKeyId, secretAccessKey } : null;
}

export function albumConfigured() {
  return albumConfig() !== null;
}

export async function albumPhoto(path: string) {
  const config = albumConfig();
  const [size, filename, extra] = path.split("/");
  if (!config || (size !== "prints" && size !== "full") || !prints.has(filename) || extra !== undefined) {
    return new Response(null, { status: 404 });
  }
  if (!(await isGuestUnlocked()) && (await getAdminSession()).status !== "ok") {
    return new Response(null, { status: 401 });
  }

  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: "auto",
    retries: 2,
  });
  // Stream the image through the guest gate. A signed R2 link could be shared outside the site.
  const photo = await client.fetch(config.url + "/" + path, { redirect: "error" });
  if (!photo.ok) return new Response(null, { status: photo.status === 404 ? 404 : 502 });
  return new Response(photo.body, {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, noarchive",
    },
  });
}
