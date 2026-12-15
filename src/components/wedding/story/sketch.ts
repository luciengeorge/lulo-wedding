import { DataTexture, FloatType, RGBAFormat } from "three";

// Take the ink from the visible strip of the invitation, before the party starts to move.
export function sampleParty(canvas: HTMLCanvasElement) {
  const party = canvas.parentElement?.querySelector<HTMLImageElement>(".lulo-scene-party");
  if (!party?.naturalWidth) return null;
  const frame = canvas.getBoundingClientRect();
  const box = party.getBoundingClientRect();
  const width = Math.min(frame.width, box.width);
  if (!width || !frame.height) return null;
  const strip = document.createElement("canvas");
  const ctx = strip.getContext("2d");
  if (!ctx) return null;
  const scale = Math.min(1.5, 768 / width);
  strip.width = Math.ceil(width * scale);
  strip.height = Math.ceil(Math.min(box.height, frame.height * 0.25) * scale);
  const left = Math.max(frame.left, box.left);
  const top = frame.bottom - strip.height / scale;
  let pixels;
  try {
    ctx.setTransform(scale, 0, 0, scale, (box.left - left) * scale, (box.top - top) * scale);
    ctx.drawImage(party, 0, 0, box.width, box.height);
    pixels = ctx.getImageData(0, 0, strip.width, strip.height).data;
  } catch {
    return null;
  }

  const marks: number[] = [];
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 40) continue;
    const x = left + (((i / 4) % strip.width) + 0.5) / scale;
    const y = top + (Math.floor(i / 4 / strip.width) + 0.5) / scale;
    marks.push(
      (x - frame.left) / frame.width,
      (frame.bottom - y) / frame.height,
      pixels[i + 1] / 255,
      pixels[i + 3] / 255,
    );
  }
  const count = marks.length / 4;
  if (!count) return null;
  const rows = Math.ceil(count / 256);
  const data = new Float32Array(256 * rows * 4);
  data.set(marks);
  const texture = new DataTexture(data, 256, rows, RGBAFormat, FloatType);
  texture.needsUpdate = true;
  return { texture, count };
}
