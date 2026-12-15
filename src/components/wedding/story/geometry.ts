import { BufferAttribute, BufferGeometry, DataTexture, FloatType, RGBAFormat } from "three";

import type { SceneKey } from "./acts";

type Direction = [number, number, number];
export type Book = {
  palette: number[][];
  camera: number[][];
  phone?: number[][];
  path?: number[][];
  daylight?: boolean;
  step: number;
  chapter: number;
  sun: Direction;
  radius: number;
  center: Direction | null;
};

async function download(part: string, signal: AbortSignal) {
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    try {
      const response = await fetch("/scenes/" + part + ".bin", { signal });
      if (response.ok) return await response.arrayBuffer();
      if (response.status < 500) throw new Error("Missing scene");
    } catch (error) {
      if (attempt || !(error instanceof TypeError)) throw error;
    }
  }
  throw new Error("Scene unavailable");
}

export async function loadScene({ part, key }: SceneKey, signal: AbortSignal) {
  const bytes = new Uint8Array(await download(part, signal));
  const raw = Uint8Array.from(atob(key), (c) => c.charCodeAt(0));
  const aes = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const compressed = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.subarray(0, 12) },
    aes,
    bytes.subarray(12),
  );
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
  const buffer = await new Response(stream).arrayBuffer();
  signal.throwIfAborted();
  const asset = decode(buffer);
  asset.book.daylight = part === "aisle";
  return asset;
}

// Each scene is one indexed mesh. The four byte planes of each delta stream
// are stored separately, keeping repeated high bytes together for compression.
export function decode(buffer: ArrayBuffer) {
  const [vertices, indices, frames, bones, length] = new Uint32Array(buffer, 0, 5);
  let offset = 20;
  function take(n: number) {
    const bytes = new Uint8Array(buffer, offset, n);
    offset += n;
    return bytes;
  }
  const book: Book = JSON.parse(new TextDecoder().decode(take(length)));
  function read(out: Float32Array | Uint32Array, stride: number, start: number, scale: number) {
    const n = out.length / stride;
    const a = take(n * 4);
    let current = 0;
    for (let i = 0; i < n; i++) {
      current += a[i] | (a[n + i] << 8) | (a[n * 2 + i] << 16) | (a[n * 3 + i] << 24);
      out[start + i * stride] = current * scale;
    }
  }
  const positions = new Float32Array(vertices * 3);
  const index = new Uint32Array(indices);
  for (let i = 0; i < 3; i++) read(positions, 3, i, 1 / 1400);
  read(index, 1, 0, 1);
  const materials = take(vertices);
  const joints = take(vertices * 2);
  const normals = new Int8Array(take(vertices * 3).slice().buffer);
  const baked = take(vertices * 2);
  const pigment = new Uint8Array(vertices * 4);
  const meta = new Uint16Array(vertices * 4);
  const colors = book.palette.map(([r, g, b, shine, kind]) => [
    Math.round(Math.sqrt(r) * 255),
    Math.round(Math.sqrt(g) * 255),
    Math.round(Math.sqrt(b) * 255),
    kind,
    Math.round(shine * 1024),
  ]);
  for (let i = 0; i < vertices; i++) {
    const m = colors[materials[i]];
    for (let j = 0; j < 4; j++) pigment[4 * i + j] = m[j];
    meta[4 * i] = joints[2 * i] + 256 * joints[2 * i + 1];
    meta[4 * i + 1] = baked[2 * i];
    meta[4 * i + 2] = baked[2 * i + 1];
    meta[4 * i + 3] = m[4];
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  geometry.setAttribute("pigment", new BufferAttribute(pigment, 4));
  geometry.setAttribute("meta", new BufferAttribute(meta, 4));
  // Draw tulle after the opaque shapes so its folds let light through.
  let solid = indices;
  for (let i = 0; i < solid;) {
    if (pigment[4 * index[i] + 3] !== 11) {
      i += 3;
      continue;
    }
    solid -= 3;
    for (let j = 0; j < 3; j++) {
      const tmp = index[i + j];
      index[i + j] = index[solid + j];
      index[solid + j] = tmp;
    }
  }
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.addGroup(0, solid, 0);
  if (solid < indices) geometry.addGroup(solid, indices - solid, 1);

  const dots = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) dots.setAttribute(name, attribute);
  const countInk = Math.min(vertices, 42000);
  const samples = new Uint32Array(countInk);
  for (let i = 0; i < countInk; i++) samples[i] = Math.floor((i * vertices) / countInk);
  dots.setIndex(new BufferAttribute(samples, 1));

  // Three RGBA texels per joint hold an affine transform, one row per pose.
  const count = frames * bones * 12;
  const data = take(count * 4);
  const matrices = new Float32Array(count);
  const row = bones * 12;
  for (let i = 0; i < count; i++) {
    const delta = data[i] | (data[count + i] << 8) | (data[count * 2 + i] << 16) | (data[count * 3 + i] << 24);
    matrices[i] = (i < row ? 0 : matrices[i - row]) + delta / 32768;
  }
  const poses = new DataTexture(matrices, bones * 3, frames, RGBAFormat, FloatType);
  poses.needsUpdate = true;
  return {
    geometry,
    dots,
    poses,
    frames,
    book,
    dispose() {
      dots.dispose();
      geometry.dispose();
      poses.dispose();
    },
  };
}

export type Model = ReturnType<typeof decode>;
