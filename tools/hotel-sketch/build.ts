/**
 * Draws the pencil sketch of the InterContinental Mzaar for Stay and writes it
 * to public/art/hotel, seen from up the slope to the south-south-west.
 *
 *   pnpm tsx tools/hotel-sketch/build.ts
 *
 * Two drawings: a wide one with the village and the mountain, and a narrow one
 * for phones, closer in on the hotel. Faces are painted back to front, each
 * with a paper ground that hides what is behind it, a wash of its colour and
 * its pencil lines on top. The files draw themselves in, the hotel first; they
 * are shown by src/components/wedding/hotel-sketch.tsx.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

import { type Stroke, draw } from "../venue-sketch/hand.ts";
import { type Part, type Tone, type Tree, type V, VIEW, centre, hotel } from "./model.ts";

type Variant = "wide" | "narrow";

const OUT = new URL("../../public/art/hotel/", import.meta.url);
/** Start on the hotel itself, regardless of how many foreground trees fit the crop. */
const HOTEL = new Map([
  ["main", 0],
  ["west", 0.12],
  ["terrace", 0.24],
]);

const WASH: Record<Tone, [string, number]> = {
  hill: ["#dfcdb4", 0.45],
  canvas: ["#fffdf8", 0.95],
  stone: ["#e6d8c2", 0.95],
  wood: ["#8b5a3c", 0.5],
  roof: ["#8f4f45", 0.68],
  glass: ["#c6d6d5", 0.7],
  lawn: ["#809b47", 0.32],
  path: ["#dfcdb4", 0.9],
};
const LEAF = "#5d7340";
const BUSH = "#809b47";

// The camera.
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V): V => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const f = unit(sub(VIEW.target, VIEW.eye));
const r = unit(cross(f, [0, 1, 0]));
const u = cross(r, f);
const F = 1 / Math.tan((VIEW.fov * Math.PI) / 360);
const depth = (p: V) => dot(sub(p, VIEW.eye), f);
const project = (p: V): [number, number] => {
  const d = sub(p, VIEW.eye);
  const z = Math.max(dot(d, f), 0.5);
  return [(dot(d, r) / z) * F, (-dot(d, u) / z) * F];
};
const partPoints = (part: Part) => part.faces.flatMap((x) => x.pts).concat(part.lines?.flat() ?? []);

type Box = [minX: number, minY: number, maxX: number, maxY: number];
function bounds(points: V[]): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of points) {
    const [x, y] = project(p);
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
}

const CSS =
  "svg{color:rgb(62 47 38/.85);fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round}" +
  ".near{stroke-width:1.5}.mid{stroke-width:1.15}.far{stroke-width:.85}.hair{stroke-width:.5;color:rgb(62 47 38/.6)}" +
  ".body{fill:#f9f1e5;stroke:none}.f{stroke:none}" +
  // Drawn in: the pencil first, then the washes.
  // Hidden until its turn: an undrawn path still shows its round caps as specks.
  ".d{visibility:hidden;stroke-dasharray:1 1;stroke-dashoffset:1;animation:draw 1.4s ease-out var(--t) forwards}" +
  ".f{opacity:0;animation:wash .8s ease-out calc(var(--t) + .6s) forwards}" +
  "@keyframes draw{from{visibility:visible}to{stroke-dashoffset:0;visibility:visible}}@keyframes wash{to{opacity:1}}" +
  // The page asks for a still drawing by loading the file as `#still`: a
  // browser does not reliably pass its reduced motion setting on to an image.
  ":target .d,:target .f{animation:none!important;stroke-dashoffset:0;opacity:1;visibility:visible}" +
  "@media (prefers-reduced-motion:reduce){.d,.f{animation:none!important;stroke-dashoffset:0;opacity:1;visibility:visible}}";

function build(variant: Variant) {
  const parts = hotel();

  // Wide: fit the buildings, not the lawn, and the mountains above them. Narrow: the hotel, at 4:3.
  let box: Box;
  let width: number;
  if (variant === "wide") {
    width = 900;
    box = bounds(parts.filter((p) => !p.ground && p.fit !== false).flatMap(partPoints));
    const peaks = parts
      .filter((part) => part.name === "mountains")
      .flatMap((part) => part.faces[0].lines[0])
      .map(project)
      .filter(([x]) => x > box[0] && x < box[2])
      .map(([, y]) => y);
    const pad = 0.04 * (box[2] - box[0]);
    box = [box[0] - pad, Math.min(box[1], ...peaks) - pad, box[2] + pad, box[3] + pad * 0.6];
  } else {
    width = 600;
    const [x0, y0, x1, y1] = bounds(parts.filter((p) => HOTEL.has(p.name)).flatMap(partPoints));
    const pad = 0.08 * (x1 - x0);
    let [w, h] = [x1 - x0 + pad * 2, y1 - y0 + pad * 2];
    if (w / h > 4 / 3) h = (w * 3) / 4;
    else w = (h * 4) / 3;
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    box = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2];
  }
  const scale = width / (box[2] - box[0]);
  const height = Math.round((box[3] - box[1]) * scale);
  const screen = (p: V): [number, number] => {
    const [x, y] = project(p);
    return [(x - box[0]) * scale, (y - box[1]) * scale];
  };
  const flat = (pts: V[]) => pts.flatMap(screen);
  const inFrame = (part: Part) => {
    const [x0, y0, x1, y1] = bounds(partPoints(part));
    return x1 > box[0] && x0 < box[2] && y1 > box[1] && y0 < box[3];
  };

  /** A closed shape; whole pixels for the background, where nobody sees the difference. */
  function area(pts: number[], coarse: boolean) {
    const fix = (n: number) => (coarse ? Math.round(n) : n.toFixed(1));
    let d = "";
    for (let i = 0; i < pts.length; i += 2) d += `${i ? "L" : "M"}${fix(pts[i])} ${fix(pts[i + 1])}`;
    return `${d}Z`;
  }

  type Kind = "near" | "mid" | "far" | "hair";
  const weight = (distance: number): Kind => (distance < 150 ? "near" : distance < 200 ? "mid" : "far");

  let seed = 11;
  /** Pencil strokes of one kind, as one path that draws itself in. */
  function pencil(marks: number[][], kind: Kind) {
    if (!marks.length) return "";
    const strokes: Stroke[] = marks.map((m) => ({ kind: "line", lines: [pairs(m)], w: "mid" }));
    const d = draw(strokes, (seed += 7)).join("");
    return `<path class="d ${kind}" pathLength="1" d="${d}"/>`;
  }
  /** The village's lines, plain and in whole pixels: too small for the pencil's wobble to show. */
  function plain(marks: number[][]) {
    if (!marks.length) return "";
    let d = "";
    for (const m of marks) {
      let [x, y] = [Math.round(m[0]), Math.round(m[1])];
      d += `M${x} ${y}`;
      for (let i = 2; i < m.length; i += 2) {
        const [nx, ny] = [Math.round(m[i]), Math.round(m[i + 1])];
        d += `l${nx - x} ${ny - y}`;
        [x, y] = [nx, ny];
      }
    }
    return `<path class="d far" pathLength="1" d="${d}"/>`;
  }
  function pairs(m: number[]): [number, number][] {
    const out: [number, number][] = [];
    for (let i = 0; i < m.length; i += 2) out.push([m[i], m[i + 1]]);
    return out;
  }

  function tree(t: Tree, at: number) {
    const dist = depth(t.at);
    const [bx, by] = screen(t.at);
    const [, ty] = screen([t.at[0], t.at[1] + t.h, t.at[2]]);
    const w = (t.r / Math.max(dist, 1)) * F * scale;
    const pts: number[] = [];
    const steps = 14;
    for (let i = 0; i <= steps * 2; i++) {
      const k = i <= steps ? i / steps : 2 - i / steps;
      const side = i <= steps ? -1 : 1;
      // A pine narrows in tiers to the top; a bush is round.
      const spread = t.round
        ? Math.sin(Math.PI * k)
        : t.pine
          ? (1 - k) * (0.75 + 0.25 * Math.abs(Math.sin(k * Math.PI * 3.5)))
          : k < 0.25
            ? 0.75 + k
            : (1 - k) / 0.75;
      pts.push(bx + side * w * Math.max(spread, 0.02), by + (ty - by) * k);
    }
    const strokes: Stroke[] = [{ kind: "blob", lines: [pairs(pts)], w: "mid", amp: 0.6 }];
    const d = draw(strokes, (seed += 7)).join("");
    return (
      `<g style="--t:${at.toFixed(2)}s">` +
      `<path class="f" fill="${t.round ? BUSH : LEAF}" style="fill-opacity:.7" d="${d}Z"/>` +
      `<path class="d ${weight(dist)}" pathLength="1" d="${d}"/></g>`
    );
  }

  function render(part: Part, at: number) {
    const dist = Math.hypot(...sub(centre(partPoints(part)), VIEW.eye));
    const far = !!part.far;
    const kind = far ? "far" : weight(dist);
    let out = `<g style="--t:${at.toFixed(2)}s">`;
    for (const face of part.faces) {
      if (!part.ground && dot(face.n, sub(VIEW.eye, centre(face.pts))) <= 0) continue;
      const shape = area(flat(face.pts), far || !!part.ground);
      if (face.tone) {
        const [colour, alpha] = WASH[face.tone];
        if (!part.ground) out += `<path class="f body" d="${shape}"/>`;
        out += `<path class="f" fill="${colour}" style="fill-opacity:${far ? +(alpha * 0.55).toFixed(2) : alpha}" d="${shape}"/>`;
      }
      const lines = face.lines.map(flat);
      if (face.outline) lines.unshift(flat([...face.pts, face.pts[0]]));
      if (far) {
        out += plain(lines);
        continue;
      }
      out += pencil(lines, kind);
      out += pencil(face.fine.map(flat), "hair");
    }
    if (part.lines) out += far ? plain(part.lines.map(flat)) : pencil(part.lines.map(flat), kind);
    return `${out}</g>`;
  }

  // Keep the paint order independent of the timing so near walls hide what is behind them.
  type Item = { depth: number; draw: (t: number) => string; stage: 0 | 1 | 2; ground?: boolean };
  const items: Item[] = [];
  const start = new Map<Item, number>();
  for (const part of parts) {
    if ((part.faces.length || part.lines) && inFrame(part)) {
      const item: Item = {
        depth: depth(centre(partPoints(part))),
        draw: (t) => render(part, t),
        stage: part.ground ? 2 : part.far ? 1 : 0,
        ground: part.ground,
      };
      items.push(item);
      const at = HOTEL.get(part.name);
      if (at !== undefined) start.set(item, at);
    }
    for (const t of part.trees ?? [])
      if (inFrame({ name: "tree", faces: [], lines: [[t.at, [t.at[0], t.at[1] + t.h, t.at[2]]]] }))
        items.push({ depth: depth(t.at), draw: (time) => tree(t, time), stage: 0 });
  }
  const STAGES: [from: number, to: number][] = [
    [0.35, 1.3], // Trees and rear wings
    [1, 2.4], // Village
    [2, 2.6], // Ground and mountain
  ];
  for (const stage of [0, 1, 2] as const) {
    const group = items.filter((i) => i.stage === stage && !start.has(i)).sort((a, b) => a.depth - b.depth);
    const [from, to] = STAGES[stage];
    group.forEach((item, i) => start.set(item, from + ((to - from) * i) / Math.max(1, group.length - 1)));
  }
  items.sort((a, b) => Number(!!b.ground) - Number(!!a.ground) || b.depth - a.depth);
  const inner = items.map((item) => item.draw(start.get(item) ?? 0)).join("");
  const end = Math.max(...start.values()) + 1.4;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" id="still" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><style>${CSS}</style>${inner}</svg>\n`;
  const name = variant === "wide" ? "hotel.svg" : "hotel-narrow.svg";
  writeFileSync(new URL(name, OUT), svg);
  const kb = (n: number) => `${(n / 1024).toFixed(0)} KB`;
  console.log(
    `${name}: ${width}x${height}, ${kb(svg.length)} (${kb(gzipSync(svg).length)} gzipped), ${end.toFixed(1)}s to draw`,
  );
}

mkdirSync(OUT, { recursive: true });
build("wide");
build("narrow");
