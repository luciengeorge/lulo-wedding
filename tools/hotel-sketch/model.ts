/**
 * SPIKE, throwaway. The InterContinental Mzaar and the village round it, as
 * plain geometry. Metres, y up. The pencil sketch (tools/hotel-sketch) and the
 * dot cloud (cloud.ts here) are both drawn from it.
 */
export type V = [number, number, number];
export type Tone = "canvas" | "hill" | "stone" | "wood" | "roof" | "glass" | "lawn" | "bed" | "rose" | "water" | "path";
/** A flat face: its corners, which way it faces, its colour, and the lines drawn on it. */
export type Face = { pts: V[]; n: V; tone: Tone | null; lines: V[][]; fine: V[][]; outline: boolean };
export type Tree = { at: V; h: number; r: number; round?: boolean; pine?: boolean };
export type Part = {
  name: string;
  faces: Face[];
  lines?: V[][];
  trees?: Tree[];
  water?: V[][];
  ground?: boolean;
  /** Not one of the things the sketch is framed on. */
  fit?: false;
  /** Background, in a lighter hand. */
  far?: boolean;
};

const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
export const centre = (pts: V[]): V => mul(pts.reduce(add, [0, 0, 0]), 1 / pts.length);

function face(pts: V[], inside: V, tone: Tone | null, lines: V[][] = [], fine: V[][] = [], outline = true): Face {
  let n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
  if (dot(n, sub(centre(pts), inside)) < 0) n = mul(n, -1);
  return { pts, n, tone, lines, fine, outline };
}

/** A wall: from `o`, along `u` for `len`, facing `n`. */
type Wall = { o: V; u: V; n: V; len: number };
const at = (w: Wall, s: number, y: number, off = 0.04): V => add(add(add(w.o, mul(w.u, s)), mul(w.n, off)), [0, y, 0]);

/** The four walls of a block from x0 to x1 and z0 to z1, front first. */
function sides(x0: number, x1: number, z0: number, z1: number): Wall[] {
  return [
    { o: [x0, 0, z1], u: [1, 0, 0], n: [0, 0, 1], len: x1 - x0 },
    { o: [x1, 0, z1], u: [0, 0, -1], n: [1, 0, 0], len: z1 - z0 },
    { o: [x0, 0, z0], u: [0, 0, 1], n: [-1, 0, 0], len: z1 - z0 },
    { o: [x1, 0, z0], u: [-1, 0, 0], n: [0, 0, -1], len: x1 - x0 },
  ];
}

function arc(cx: number, cy: number, r: number, from: number, to: number, steps = 8): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps;
    out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
}

/** A round-headed window or doorway, from sill to the top of its arch. */
function archway(w: Wall, s: number, y0: number, h: number, width: number): V[] {
  const r = width / 2;
  const spring = y0 + h - r;
  return [
    at(w, s - r, y0),
    ...arc(s, spring, r, Math.PI, 0).map(([x, y]) => at(w, x, y)),
    at(w, s + r, y0),
    at(w, s - r, y0),
  ];
}

const rect = (w: Wall, s0: number, s1: number, y0: number, y1: number, off = 0.04): V[] => [
  at(w, s0, y0, off),
  at(w, s1, y0, off),
  at(w, s1, y1, off),
  at(w, s0, y1, off),
  at(w, s0, y0, off),
];

type Storeys = {
  /** Top of the stone, and of the whole wall. */
  stone: number;
  top: number;
  /** The floors of the timber storeys above the stone, each with a balcony. */
  floors: number[];
  /** Rows of arched windows in the stone: sill and height. */
  arches: [number, number][];
  bay: number;
  deep: number;
};

/** One wall dressed as the hotel's are: arched windows in pale stone, timber storeys with balconies the full width above. */
function storeys(w: Wall, s: Storeys, inside: V): Face[] {
  const bays = Math.max(1, Math.round(w.len / s.bay));
  const step = w.len / bays;
  const stoneLines: V[][] = [];
  for (const [sill, h] of s.arches)
    for (let i = 0; i < bays; i++) stoneLines.push(archway(w, (i + 0.5) * step, sill, h, Math.min(1.5, step * 0.42)));
  const coursing: V[][] = [];
  for (let y = 0.9; y < s.stone - 0.3; y += 1.6) coursing.push([at(w, 0, y), at(w, w.len, y)]);

  const lines: V[][] = [];
  const fine: V[][] = [];
  const end = s.top;
  for (const f of s.floors) {
    const a = 0.4;
    const b = w.len - 0.4;
    // The balcony: its deck, the rail, and its two ends back to the wall.
    lines.push([at(w, a, f, s.deep), at(w, b, f, s.deep)]);
    lines.push([at(w, a, f - 0.28, s.deep), at(w, b, f - 0.28, s.deep)]);
    lines.push([at(w, a, f + 1.05, s.deep), at(w, b, f + 1.05, s.deep)]);
    lines.push([at(w, a, f + 1.05, 0), at(w, a, f + 1.05, s.deep), at(w, a, f - 0.28, s.deep)]);
    lines.push([at(w, b, f + 1.05, 0), at(w, b, f + 1.05, s.deep), at(w, b, f - 0.28, s.deep)]);
    for (let x = a + 0.45; x < b; x += 0.45) fine.push([at(w, x, f, s.deep), at(w, x, f + 1.05, s.deep)]);
    // A pair of glazed doors in each bay.
    for (let i = 0; i < bays; i++) {
      const c = (i + 0.5) * step;
      const half = Math.min(0.95, step * 0.22);
      lines.push(rect(w, c - half, c + half, f, f + 2.3));
      fine.push([at(w, c, f), at(w, c, f + 2.3)]);
    }
  }
  // Posts the height of the timber, between the bays.
  if (s.floors.length)
    for (let i = 0; i <= bays; i++) {
      const x = Math.min(Math.max(i * step, 0.4), w.len - 0.4);
      lines.push([at(w, x, s.stone, s.deep), at(w, x, end, s.deep)]);
    }

  const faces = [face(rect(w, 0, w.len, 0, s.stone, 0).slice(0, 4), inside, "stone", stoneLines, coursing)];
  if (end > s.stone) faces.push(face(rect(w, 0, w.len, s.stone, end, 0).slice(0, 4), inside, "wood", lines, fine));
  return faces;
}

/** A hipped roof over a block, with deep eaves: front and back slopes, and the two ends. */
function hipRoof(x0: number, x1: number, z0: number, z1: number, y: number, rise: number, over: number): Face[] {
  // The ridge runs the long way.
  const alongZ = z1 - z0 > x1 - x0;
  const half = Math.min(z1 - z0, x1 - x0) / 2;
  const drop = (over * rise) / half;
  const e = y - drop;
  const ridge = y + rise;
  const c: V = [(x0 + x1) / 2, y - 3, (z0 + z1) / 2];
  const A: V = [x0 - over, e, z1 + over];
  const B: V = [x1 + over, e, z1 + over];
  const C: V = [x1 + over, e, z0 - over];
  const D: V = [x0 - over, e, z0 - over];
  if (alongZ) {
    const mid = (x0 + x1) / 2;
    const r0: V = [mid, ridge, z0 + half];
    const r1: V = [mid, ridge, z1 - half];
    const fascia = (a: V, b: V): V[] => [add(a, [0, -0.45, 0]), add(b, [0, -0.45, 0])];
    const courses = (a: V, b: V, from: V, to: V) =>
      [0.3, 0.6].map((t): V[] => [add(a, mul(sub(from, a), t)), add(b, mul(sub(to, b), t))]);
    return [
      face([A, B, r1], c, "roof", [fascia(A, B)]),
      face([B, C, r0, r1], c, "roof", [fascia(B, C)], courses(B, C, r1, r0)),
      face([C, D, r0], c, "roof", [fascia(C, D)]),
      face([D, A, r1, r0], c, "roof", [fascia(D, A)], courses(D, A, r0, r1)),
    ];
  }
  const r0: V = [x0 + half, ridge, (z0 + z1) / 2];
  const r1: V = [x1 - half, ridge, (z0 + z1) / 2];
  const courses = (p: V[], from: V, to: V) => {
    const out: V[][] = [];
    for (const t of [0.3, 0.6]) {
      const a = add(p[0], mul(sub(from, p[0]), t));
      const b = add(p[1], mul(sub(to, p[1]), t));
      out.push([a, b]);
    }
    return out;
  };
  const fascia = (a: V, b: V): V[] => [add(a, [0, -0.45, 0]), add(b, [0, -0.45, 0])];
  return [
    face([A, B, r1, r0], c, "roof", [fascia(A, B)], courses([A, B], r0, r1)),
    face([B, C, r1], c, "roof", [fascia(B, C)]),
    face([D, A, r0], c, "roof", [fascia(D, A)]),
    face([C, D, r0, r1], c, "roof", [fascia(C, D)], courses([C, D], r1, r0)),
  ];
}

/**
 * A gabled roof with its ridge along x or z, eaves `over` past the walls and
 * the gable ends `ends` past them. Returns the two slopes; the gable walls are
 * the caller's.
 */
function gableRoof(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y: number,
  rise: number,
  over: number,
  ends: number,
  along: "x" | "z",
): Face[] {
  const c: V = [(x0 + x1) / 2, y - 3, (z0 + z1) / 2];
  const half = along === "z" ? (x1 - x0) / 2 : (z1 - z0) / 2;
  const e = y - (over * rise) / half;
  const ridge = y + rise;
  const fascia = (a: V, b: V): V[] => [add(a, [0, -0.5, 0]), add(b, [0, -0.5, 0])];
  const barge = (a: V, b: V): V[] => [add(a, [0, -0.55, 0]), add(b, [0, -0.55, 0])];
  // The deep boards along each gable's edge, which the chalets are known by.
  const rake = (a: V, b: V) => face([a, b, add(b, [0, -0.8, 0]), add(a, [0, -0.8, 0])], c, "wood");
  if (along === "z") {
    const mid = (x0 + x1) / 2;
    const f0 = z0 - ends;
    const f1 = z1 + ends;
    const L: V[] = [
      [x0 - over, e, f1],
      [mid, ridge, f1],
      [mid, ridge, f0],
      [x0 - over, e, f0],
    ];
    const R: V[] = [
      [mid, ridge, f1],
      [x1 + over, e, f1],
      [x1 + over, e, f0],
      [mid, ridge, f0],
    ];
    return [
      face(L, c, "roof", [fascia(L[0], L[3]), barge(L[0], L[1]), barge(L[3], L[2])], tiles(L, 5)),
      face(R, c, "roof", [fascia(R[1], R[2]), barge(R[0], R[1]), barge(R[3], R[2])], tiles(R, 5)),
      rake(L[0], L[1]),
      rake(R[0], R[1]),
      rake(L[3], L[2]),
      rake(R[3], R[2]),
    ];
  }
  const mid = (z0 + z1) / 2;
  const f0 = x0 - ends;
  const f1 = x1 + ends;
  const F: V[] = [
    [f0, e, z1 + over],
    [f1, e, z1 + over],
    [f1, ridge, mid],
    [f0, ridge, mid],
  ];
  const K: V[] = [
    [f1, e, z0 - over],
    [f0, e, z0 - over],
    [f0, ridge, mid],
    [f1, ridge, mid],
  ];
  return [
    face(F, c, "roof", [fascia(F[0], F[1]), barge(F[0], F[3]), barge(F[1], F[2])], tiles(F, 4)),
    face(K, c, "roof", [fascia(K[0], K[1])], tiles(K, 4)),
    rake(F[0], F[3]),
    rake(K[1], K[2]),
    rake(F[1], F[2]),
    rake(K[0], K[3]),
  ];
}

/** Courses of tiles across a four-cornered slope, parallel to its eaves (the first two corners). */
function tiles(p: V[], n: number): V[][] {
  const out: V[][] = [];
  for (let i = 1; i < n; i++) {
    const t = i / n;
    out.push([add(p[0], mul(sub(p[3], p[0]), t)), add(p[1], mul(sub(p[2], p[1]), t))]);
  }
  return out;
}

/** A gable wall's triangle, with the carved timber of the big chalets: king post, struts and an arched brace. */
function gable(w: Wall, y: number, rise: number, inside: V, carved: boolean): Face {
  const mid = w.len / 2;
  const tri: V[] = [at(w, 0, y, 0), at(w, w.len, y, 0), at(w, mid, y + rise, 0)];
  const lines: V[][] = [];
  const fine: V[][] = [];
  if (carved) {
    lines.push([at(w, mid, y), at(w, mid, y + rise - 0.3)]);
    lines.push([at(w, mid, y + rise * 0.5), at(w, mid - w.len * 0.3, y)]);
    lines.push([at(w, mid, y + rise * 0.5), at(w, mid + w.len * 0.3, y)]);
    const brace: V[] = [];
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI * (1 - i / 16);
      brace.push(at(w, mid + Math.cos(a) * w.len * 0.3, y + Math.sin(a) * rise * 0.55));
    }
    lines.push(brace);
    // A little window high in the gable.
    lines.push(rect(w, mid - 0.6, mid + 0.6, y + rise * 0.62, y + rise * 0.8));
  }
  for (let x = 1.2; x < w.len - 0.6; x += 1.2) {
    const top = y + rise * (1 - Math.abs(x - mid) / mid);
    fine.push([at(w, x, y), at(w, x, top - 0.2)]);
  }
  return face(tri, inside, "wood", lines, fine);
}

/** A stone chimney stack with a little hipped cap. */
function chimney(x: number, z: number, base: number, top: number, s: number): Face[] {
  const h = s / 2;
  const inside: V = [x, (base + top) / 2, z];
  const faces = sides(x - h, x + h, z - h, z + h).map((w) =>
    face(
      rect(w, 0, w.len, base, top, 0).slice(0, 4),
      inside,
      "stone",
      [],
      [[at(w, 0, top - 0.4), at(w, w.len, top - 0.4)]],
    ),
  );
  return [...faces, ...hipRoof(x - h + 0.01, x + h, z - h, z + h, top + 0.4, 0.7, 0.35)];
}

function block(x0: number, x1: number, z0: number, z1: number, plan: Storeys): Face[] {
  const inside: V = [(x0 + x1) / 2, plan.top / 2, (z0 + z1) / 2];
  return sides(x0, x1, z0, z1).flatMap((w) => storeys(w, plan, inside));
}

const groundFace = (pts: V[], tone: Tone, outline = false, fine: V[][] = []): Face => ({
  pts,
  n: [0, 1, 0],
  tone,
  lines: [],
  fine,
  outline,
});

/** A dormer window standing out of a roof slope that faces +z: its face, cheeks and a little gabled roof. */
function dormer(x: number, z: number, y: number): Face[] {
  const [w, d, h, rise] = [2.4, 3, 2, 1.3];
  const inside: V = [x, y + h / 2, z - d / 2];
  const walls = sides(x - w / 2, x + w / 2, z - d, z);
  const front = walls[0];
  const fronts = [
    face(rect(front, 0, w, y, y + h, 0).slice(0, 4), inside, "wood", [rect(front, 0.5, w - 0.5, y + 0.3, y + h - 0.2)]),
    gable(front, y + h, rise, inside, false),
  ];
  const cheeks = [walls[1], walls[2]].map((wall) => face(rect(wall, 0, d, y, y + h, 0).slice(0, 4), inside, "wood"));
  return [...cheeks, ...fronts, ...gableRoof(x - w / 2, x + w / 2, z - d, z, y + h, rise, 0.3, 0.3, "z")];
}

/** One of the chalets of the village round the hotel: a block of stone and timber under a gabled roof. */
function chalet(
  name: string,
  x: number,
  z: number,
  w: number,
  d: number,
  top: number,
  along: "x" | "z",
  fit = true,
): Part {
  const [x0, x1, z0, z1] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2];
  const inside: V = [x, top / 2, z];
  const walls = sides(x0, x1, z0, z1);
  const plan: Storeys = { stone: 3.2, top, floors: top > 7 ? [3.4] : [], arches: [[0.7, 2]], bay: 3.6, deep: 0.9 };
  const half = (along === "z" ? w : d) / 2;
  const rise = half * 0.75;
  const ends = along === "z" ? [walls[0], walls[3]] : [walls[1], walls[2]];
  return {
    name,
    far: true,
    ...(fit ? {} : { fit: false as const }),
    faces: [
      ...walls.flatMap((wall) => storeys(wall, plan, inside)),
      ...ends.map((wall) => gable(wall, top, rise, inside, false)),
      ...gableRoof(x0, x1, z0, z1, top, rise, 0.8, 0.8, along),
    ],
  };
}

/** Turns a part about the upright through (cx, cz), by `a` from +x towards +z. */
function turn(part: Part, a: number, cx: number, cz: number): Part {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const p = ([x, y, z]: V): V => [cx + (x - cx) * c - (z - cz) * s, y, cz + (x - cx) * s + (z - cz) * c];
  const n = ([x, y, z]: V): V => [x * c - z * s, y, x * s + z * c];
  return {
    ...part,
    faces: part.faces.map((f) => ({
      ...f,
      pts: f.pts.map(p),
      n: n(f.n),
      lines: f.lines.map((l) => l.map(p)),
      fine: f.fine.map((l) => l.map(p)),
    })),
  };
}

/**
 * The buildings round the hotel, from OpenStreetMap: centre x and z, width
 * and depth, and how far each is turned. Metres from the main block's centre.
 */
const VILLAGE: [number, number, number, number, number][] = [
  [51, 16, 10, 25, 0.38],
  [-55, -7, 24, 12, 0.52],
  [-51, -23, 23, 11, 0.5],
  [60, -9, 12, 13, 0.38],
  [83, 15, 13, 12, 0.23],
  [-83, 16, 8, 13, 0.51],
  [-69, -58, 22, 24, 0.49],
  [90, -12, 11, 18, 0.4],
  [-85, -34, 29, 22, 0.51],
  [-99, -3, 9, 12, 0.55],
  [23, -97, 15, 19, -0.71],
  [-28, -98, 29, 17, 0.49],
  [54, -98, 15, 18, 0.24],
  [-109, 33, 7, 10, 0.56],
  [10, -115, 10, 18, 0.61],
  [-111, 47, 30, 10, 0.54],
  [-111, -48, 11, 17, 0.55],
  [-121, -13, 20, 19, 0.54],
  [-14, -125, 14, 10, 0.5],
  [50, -118, 9, 7, -0.1],
  [-106, -77, 22, 24, 0.49],
  [-61, -118, 28, 19, 0.53],
  [-125, -58, 11, 19, 0.52],
  [-142, 32, 20, 10, 0.54],
  [102, -105, 10, 11, 0.41],
  [-45, -140, 8, 12, 0.65],
  [63, -133, 30, 15, 0.16],
  [-145, -27, 17, 19, 0.58],
  [-55, -146, 7, 11, 0.6],
  [146, -62, 15, 19, 0.14],
  [-60, -152, 7, 9, 0.56],
  [-164, -7, 16, 9, 0.58],
  [108, -124, 15, 10, 0.34],
  [-135, -95, 26, 19, 0.51],
  [-151, -69, 20, 21, 0.5],
  [-166, 17, 20, 11, 0.59],
  [69, -154, 30, 15, 0.16],
  [-96, -139, 22, 24, 0.49],
  [-167, -42, 13, 15, 0.54],
  [-75, -159, 8, 11, 0.55],
  [-82, -166, 9, 11, 0.52],
  [71, -172, 27, 13, 0.18],
  [156, -104, 19, 46, 0.31],
  [-188, 3, 17, 11, 0.52],
  [-19, -189, 31, 38, -0.2],
  [186, 46, 11, 10, -0.02],
  [184, 61, 11, 11, 0.01],
  [-175, -84, 20, 21, 0.5],
  [-152, 122, 13, 20, -0.08],
  [182, 76, 12, 11, 0.07],
  [-178, 90, 12, 19, -0.07],
  [-165, -113, 22, 19, 0.51],
  [76, -186, 27, 13, 0.18],
  [-127, -156, 22, 24, 0.49],
  [180, 90, 12, 10, -0.01],
  [-202, 27, 12, 11, 0.52],
  [-104, -182, 24, 16, 0.58],
  [-209, -33, 18, 12, 0.48],
  [-204, -63, 13, 18, 0.51],
  [205, 60, 11, 12, 0.05],
  [-209, 47, 17, 8, 0.47],
  [202, 74, 11, 10, 0.06],
  [-197, 91, 12, 17, -0.05],
  [200, 89, 11, 10, 0.0],
  [-219, 17, 13, 12, 0.51],
  [193, -105, 34, 63, 0.27],
  [-191, 119, 11, 18, -0.08],
  [-204, -101, 21, 22, 0.5],
  [-219, 65, 23, 12, -0.02],
  [-228, -21, 23, 13, 0.49],
  [-148, -175, 11, 19, 0.6],
  [31, -228, 6, 16, -0.25],
  [181, -143, 32, 14, -0.56],
  [-228, -43, 15, 11, 0.53],
  [-7, -233, 12, 7, -0.24],
  [-236, 7, 12, 12, 0.54],
  [-236, 30, 19, 8, 0.54],
  [-131, -199, 12, 15, 0.61],
  [227, 76, 9, 6, -0.03],
  [-182, -156, 22, 24, 0.49],
  [-224, 94, 19, 14, 0.0],
  [-246, -53, 17, 17, 0.34],
  [-254, -3, 11, 13, 0.52],
  [-253, -36, 11, 10, 0.22],
  [-145, -212, 16, 16, 0.69],
  [177, -187, 13, 15, 0.22],
  [-258, 17, 17, 7, 0.54],
  [103, -239, 16, 29, 0.52],
  [220, -146, 32, 14, 0.18],
  [-28, -264, 45, 40, -0.26],
  [-265, 44, 11, 11, 0.52],
  [-184, -197, 15, 16, 0.56],
  [-266, -61, 12, 10, 0.24],
  [-269, -47, 14, 9, 0.28],
  [201, -186, 19, 12, 0.28],
  [-167, -219, 13, 16, 0.59],
  [250, -116, 19, 14, 0.3],
  [217, -178, 6, 13, 0.27],
  [119, -260, 13, 17, -0.61],
  [-246, 146, 23, 19, -0.09],
  [254, -135, 11, 16, 0.26],
  [-255, -136, 28, 14, 0.31],
  [225, -186, 19, 8, 0.26],
  [-203, -211, 15, 17, 0.41],
  [-294, 0, 9, 9, 0.34],
  [-287, -64, 13, 23, 0.24],
  [240, -172, 12, 17, 0.24],
  [-296, 24, 18, 11, 0.27],
  [-229, -193, 18, 12, 0.22],
  [285, -100, 11, 19, 0.38],
  [222, 205, 13, 11, 0.48],
  [135, -273, 16, 24, -0.06],
  [-84, -293, 66, 35, -0.3],
  [-109, 286, 25, 18, -0.08],
  [-256, -170, 22, 15, 0.26],
  [-255, 172, 14, 21, -0.77],
  [-149, -270, 12, 9, 0.52],
  [-123, -283, 16, 68, 0.49],
  [-232, 207, 17, 17, 0.22],
  [-281, 141, 21, 14, 0.77],
  [-229, -216, 9, 18, 0.35],
  [-130, 288, 10, 10, 0.04],
  [-223, 226, 18, 12, -0.59],
  [-184, 263, 15, 16, -0.05],
  [-253, -199, 16, 14, 0.3],
  [-220, -237, 9, 18, 0.35],
  [204, -253, 24, 8, 0.48],
  [-198, 259, 12, 14, -0.06],
  [-87, 316, 15, 17, -0.02],
  [-112, 311, 16, 13, 0.04],
  [-331, -50, 21, 15, 0.21],
  [-281, 188, 15, 24, -0.63],
  [250, -229, 18, 10, 0.38],
  [-136, 314, 17, 11, 0.01],
  [-329, -96, 16, 8, 0.68],
  [-273, 209, 17, 11, -0.5],
  [-312, -156, 25, 28, 0.25],
  [-350, 29, 6, 11, 0.29],
  [-340, -88, 34, 10, 0.65],
  [-332, -115, 11, 7, 0.66],
  [-292, 203, 26, 13, 0.53],
  [-81, 349, 19, 20, 0.74],
];

/** A road on the ground, as its two edges. */
function road(mid: [number, number][], width: number): V[][] {
  const edge = (side: number): V[] =>
    mid.map(([x, z], i) => {
      const [ax, az] = mid[Math.max(i - 1, 0)];
      const [bx, bz] = mid[Math.min(i + 1, mid.length - 1)];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      return [x + ((bz - az) / l) * side * (width / 2), 0.1, z - ((bx - ax) / l) * side * (width / 2)];
    });
  return [edge(1), edge(-1)];
}

/**
 * The InterContinental Mzaar as it stands, laid out from the satellite view
 * and OpenStreetMap and dressed from photographs: the square main block, two
 * storeys of stone with a great arched door and four of timber balconies under
 * a broad hipped roof; the stone tower and its lower wing to the west; the
 * terrace on the slope side; the glass hall and two wings
 * behind; the chalets of the village all round; the Mzaar with its bands of
 * cliff beyond.
 *
 * x runs east, z south towards the slope, from the middle of the main block.
 */
export function hotel(): Part[] {
  const parts: Part[] = [];

  // The mountain: a broad summit behind, its face banded with cliffs, and lower ridges either side.
  {
    const Z = -560;
    const height = (x: number) =>
      30 + 12 * Math.sin(x / 110 + 1) * Math.sin(x / 47) + 95 * Math.exp(-(((x - 90) / 210) ** 2));
    const ridge: V[] = [];
    for (let x = -1100; x <= 1100; x += 25) ridge.push([x, height(x), Z]);
    const bands: V[][] = [];
    for (const [h, wave] of [
      [46, 1],
      [62, 2],
      [77, 3],
      [91, 4],
      [104, 5],
    ] as const) {
      let run: V[] = [];
      for (let x = -1100; x <= 1100; x += 20) {
        if (height(x) > h + 7) run.push([x, h + 3 * Math.sin(x / 35 + wave), Z + 10]);
        else if (run.length) {
          if (run.length > 2) bands.push(run);
          run = [];
        }
      }
      if (run.length > 2) bands.push(run);
    }
    parts.push({
      name: "mountains",
      ground: true,
      fit: false,
      faces: [
        {
          pts: [[-1100, -30, Z], ...ridge, [1100, -30, Z]],
          n: [0, 0, 1],
          tone: "hill",
          lines: [ridge, ...bands],
          fine: [],
          outline: false,
        },
      ],
    });
  }
  // The ground: the bare hillside, the hotel's lawns to the north, and the road round its east side.
  parts.push({
    name: "ground",
    ground: true,
    fit: false,
    faces: [
      groundFace(
        [
          [-1300, 0, -560],
          [1300, 0, -560],
          [400, 0, 160],
          [-400, 0, 160],
        ],
        "path",
      ),
      groundFace(
        [
          [-95, 0.05, -100],
          [-10, 0.05, -95],
          [8, 0.05, -52],
          [-14, 0.05, -22],
          [-40, 0.05, -20],
          [-100, 0.05, -40],
        ],
        "lawn",
      ),
    ],
  });
  parts.push({
    name: "road",
    ground: true,
    fit: false,
    faces: [],
    lines: road(
      [
        [38, -110],
        [43, -44],
        [38, -9],
        [26, 23],
        [13, 48],
        [10, 67],
        [18, 80],
        [38, 85],
        [53, 65],
        [68, 28],
        [88, -9],
        [107, -44],
        [127, -101],
      ],
      7,
    ),
  });

  // The village: chalets of stone and timber under gabled roofs, the bigger the taller.
  // Only what is in front of the camera: the houses down the slope behind it would fill the picture.
  VILLAGE.forEach(([x, z, w, d, a], i) => {
    if (z > 90) return;
    const area = w * d;
    const top = area > 900 ? 14 : area > 400 ? 12 : area > 220 ? 10 : area > 110 ? 8.5 : 6.5;
    const near = Math.hypot(x, z) < 75;
    parts.push(turn(chalet(`village${i}`, x, z, w, d, top, w >= d ? "x" : "z", near), a, x, z));
  });

  // Behind the main block: the glass hall, and the two wings to the north-east.
  const wing: Storeys = { stone: 4, top: 13, floors: [4.3, 7.3, 10.3], arches: [[0.8, 2.4]], bay: 4, deep: 1.1 };
  {
    const [x0, x1, z0, z1] = [-11, 8, -49, -25];
    const inside: V = [(x0 + x1) / 2, 4, (z0 + z1) / 2];
    const walls = sides(x0, x1, z0, z1);
    parts.push({
      name: "glasshall",
      faces: [
        ...walls.map((w) => {
          const n = Math.round(w.len / 4);
          const arches = Array.from({ length: n }, (_, i) => archway(w, ((i + 0.5) * w.len) / n, 0.4, 6.6, 3));
          return face(rect(w, 0, w.len, 0, 8, 0).slice(0, 4), inside, "glass", arches);
        }),
        groundFace(
          [
            [x0, 8, z1],
            [x1, 8, z1],
            [x1, 8, z0],
            [x0, 8, z0],
          ],
          "glass",
          true,
        ),
      ],
    });
  }
  for (const [name, x0, x1, z0, z1, top] of [
    ["northeast", 14, 33, -77, -55, 12],
    ["east", 10, 28, -47, -19, 13],
  ] as const) {
    const floors = top > 12 ? [4.3, 7.3, 10.3] : [4.3, 7.3];
    parts.push({
      name,
      faces: [
        ...block(x0, x1, z0, z1, { ...wing, top, floors }),
        ...hipRoof(x0, x1, z0, z1, top, 5, 1.6),
        ...chimney((x0 + x1) / 2, (z0 + z1) / 2 - 4, top + 2, top + 6.5, 1.6),
      ],
    });
  }

  // The main block: an arcade and a storey of stone, four of timber, and the big hipped roof.
  {
    const main: Storeys = {
      stone: 7,
      top: 20.5,
      floors: [7.3, 10.6, 13.9, 17.2],
      arches: [
        [0.5, 3.6],
        [4.6, 1.8],
      ],
      bay: 4.8,
      deep: 1.4,
    };
    const [x0, x1, z0, z1] = [-17, 17, -19, 19];
    const inside: V = [0, 10, 0];
    const walls = sides(x0, x1, z0, z1);
    // The great arched door on the slope side, two storeys high, where the small arches would be.
    const door = 8;
    const faces = walls.flatMap((w, i) => {
      const f = storeys(w, main, inside);
      if (i === 0)
        f[0] = {
          ...f[0],
          lines: [...f[0].lines.filter((l) => Math.abs(centre(l)[0] - door) > 3.4), archway(w, door - x0, 0, 6.4, 5.4)],
        };
      return f;
    });
    // The roof's height over a point of its slope facing the slope, for setting dormers on it.
    const eave = 20.5 - (2.2 * 8) / 17;
    const onRoof = (z: number) => eave + ((z1 + 2.2 - z) / (17 + 2.2)) * (28.5 - eave);
    parts.push({
      name: "main",
      faces: [
        ...faces,
        ...hipRoof(x0, x1, z0, z1, 20.5, 8, 2.2),
        ...[-6, 6].flatMap((x) => dormer(x, 13, onRoof(13) - 0.3)),
        ...chimney(-9, -12, 24, 30.5, 1.8),
        ...chimney(-11, 1, 25, 31, 1.8),
        ...chimney(8, 0, 24.5, 31, 1.8),
      ],
    });
  }

  // West of it, the stone tower and the lower wing in front of it, with a terrace on its flat roof.
  {
    const [tx0, tx1, tz0, tz1, top] = [-27, -19, -18, -11, 30];
    const tin: V = [(tx0 + tx1) / 2, top / 2, (tz0 + tz1) / 2];
    const tower = sides(tx0, tx1, tz0, tz1).map((w) => {
      const windows: V[][] = [];
      for (let y = 9; y < top - 3; y += 4) windows.push(rect(w, w.len / 2 - 0.5, w.len / 2 + 0.5, y, y + 1.8));
      const coursing: V[][] = [];
      for (let y = 1.2; y < top; y += 2.4) coursing.push([at(w, 0, y), at(w, w.len, y)]);
      coursing.push([at(w, 0, top - 1), at(w, w.len, top - 1)]);
      return face(rect(w, 0, w.len, 0, top, 0).slice(0, 4), tin, "stone", windows, coursing);
    });
    const [x0, x1, z0, z1, h] = [-31, -17, -11, 16, 11];
    const low: Storeys = {
      stone: h,
      top: h,
      floors: [],
      arches: [
        [0.8, 2.4],
        [4.4, 2],
        [7.8, 1.8],
      ],
      bay: 4,
      deep: 1,
    };
    parts.push({
      name: "west",
      faces: [
        ...tower,
        ...hipRoof(tx0, tx1, tz0, tz1, top, 2.6, 0.6),
        ...block(x0, x1, z0, z1, low),
        groundFace(
          [
            [x0, h, z1],
            [x1, h, z1],
            [x1, h, z0],
            [x0, h, z0],
          ],
          "stone",
          true,
        ),
      ],
      lines: [
        // The rail round the roof terrace.
        [
          [x0, h + 1, z1],
          [x1, h + 1, z1],
        ],
        [
          [x0, h + 1, z0],
          [x0, h + 1, z1],
        ],
      ],
    });
  }

  // On the slope side: the terrace where the skiers sit out, a timber deck on a stone base with a rail round it.
  {
    const [x0, x1, z0, z1, h] = [-31, 17, 19, 35, 1.2];
    const inside: V = [(x0 + x1) / 2, h / 2, (z0 + z1) / 2];
    const spots: [number, number][] = [];
    for (let x = x0 + 5; x < x1 - 2; x += 7) for (const z of [24, 30.5]) spots.push([x + (z > 25 ? 3 : 0), z]);
    const planks: V[][] = [];
    for (let x = x0 + 2; x < x1; x += 2)
      planks.push([
        [x, h + 0.02, z0],
        [x, h + 0.02, z1],
      ]);
    const lines: V[][] = spots.flatMap(([x, z]) => [
      [
        [x, h, z],
        [x, h + 2.4, z],
      ],
      [
        [x - 0.8, h + 0.75, z],
        [x + 0.8, h + 0.75, z],
      ],
    ]);
    // The rail: posts every three metres along the open sides, and a top rail.
    const edge: V[] = [
      [x0, h, z0],
      [x0, h, z1],
      [x1, h, z1],
      [x1, h, z0],
    ];
    for (let i = 0; i + 1 < edge.length; i++) {
      const [p, q] = [edge[i], edge[i + 1]];
      const n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[2] - p[2]) / 3));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        const x = p[0] + (q[0] - p[0]) * t;
        const z = p[2] + (q[2] - p[2]) * t;
        lines.push([
          [x, h, z],
          [x, h + 1, z],
        ]);
      }
    }
    lines.push(edge.map(([x, , z]) => [x, h + 1, z] as V));
    parts.push({
      name: "terrace",
      faces: [
        face(
          [
            [x0, h, z0],
            [x1, h, z0],
            [x1, h, z1],
            [x0, h, z1],
          ],
          [inside[0], 0, inside[2]],
          "wood",
          [],
          planks,
        ),
        face(
          [
            [x0, 0, z1],
            [x1, 0, z1],
            [x1, h, z1],
            [x0, h, z1],
          ],
          inside,
          "stone",
          [
            [
              [x0, h / 2, z1 + 0.04],
              [x1, h / 2, z1 + 0.04],
            ],
          ],
        ),
        face(
          [
            [x0, 0, z0],
            [x0, 0, z1],
            [x0, h, z1],
            [x0, h, z0],
          ],
          inside,
          "stone",
        ),
        face(
          [
            [x1, 0, z0],
            [x1, 0, z1],
            [x1, h, z1],
            [x1, h, z0],
          ],
          inside,
          "stone",
        ),
        ...spots.flatMap(([x, z]) =>
          hipRoof(x - 1.5, x + 1.5, z - 1.5, z + 1.5, h + 2.4, 0.9, 0.2).map((f) => ({ ...f, tone: "canvas" as Tone })),
        ),
      ],
      lines,
    });
  }

  // Pines between the hotel and the chalets, and by the road; bare trees down the slope.
  parts.push({
    name: "trees",
    faces: [],
    trees: [
      { at: [-40, 0, 26], h: 14, r: 3, pine: true },
      { at: [-46, 0, 18], h: 16, r: 3.4, pine: true },
      { at: [-58, 0, 32], h: 12, r: 2.8, pine: true },
      { at: [-38, 0, 40], h: 13, r: 3, pine: true },
      { at: [-44, 0, 4], h: 15, r: 3.2, pine: true },
      { at: [30, 0, 30], h: 15, r: 3.4, pine: true },
      { at: [33, 0, 14], h: 13, r: 3, pine: true },
      { at: [27, 0, -2], h: 14, r: 3, pine: true },
      { at: [-12, 0, 62], h: 8, r: 4, round: true },
      { at: [16, 0, 58], h: 8, r: 4, round: true },
      { at: [-42, 0, 62], h: 9, r: 4.4, round: true },
    ],
  });

  return parts;
}

/** Where the pencil sketch looks from, and where the cloud's camera turns about: up the slope to the south-south-west. */
export const VIEW = { eye: [-55, 58, 205] as V, target: [-5, 30, -5] as V, fov: 26 };
