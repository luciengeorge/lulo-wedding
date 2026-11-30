/**
 * Ways of drawing with a cloud that the places share: pencil lines, patches of
 * dots, boxes, discs, arches and lamps. Counts are given for a full cloud of
 * 250,000 points and thin out with a smaller one.
 */
import { AMBER, BULB, type Cloud, FOLIAGE, FX, GLOW, type Mat, paint, pencil, type RGB, type Vec3 } from "./cloud";

const TAU = Math.PI * 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const LEAF: RGB = [84, 112, 62];

export type Kit = ReturnType<typeof createKit>;

/** `where` says which part of the hero's sketch a point at x, y, z starts on, unless it is told. */
export function createKit(cloud: Cloud, where: (x: number, y: number, z: number) => number) {
  const { world, rnd, still } = cloud;
  const D = world.count / 250_000;
  const dots = (n: number) => Math.round(n * D);
  const dot = (x: number, y: number, z: number, mat: Mat, group = where(x, y, z)) => still(x, y, z, mat, group);

  const ink = pencil(0.9, 0.7);
  const soft = pencil(0.5, 0.34, 0.92);
  const faint = pencil(0.26, 0.15, 0.88);
  const leaf = paint(LEAF, 0.7);
  const green = paint(FOLIAGE, 0.75);
  const bulb: Mat = { day: AMBER, dayA: 0.9, night: BULB, nightA: 1, size: 2.2, fx: FX.bulb };
  const halo: Mat = { day: GLOW, dayA: 0.4, night: GLOW, nightA: 0.6, size: 1.2, fx: FX.none };
  const flame: Mat = { day: AMBER, dayA: 0.9, night: BULB, nightA: 1, size: 1.6, fx: FX.flame };

  /** A pencil line, `per` dots to the metre. */
  function seg(a: Vec3, b: Vec3, mat: Mat = ink, per = 30, group?: number) {
    const n = dots(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * per);
    for (let i = 0; i < n; i++) {
      const t = rnd();
      dot(
        lerp(a[0], b[0], t) + (rnd() - 0.5) * 0.012,
        lerp(a[1], b[1], t) + (rnd() - 0.5) * 0.012,
        lerp(a[2], b[2], t) + (rnd() - 0.5) * 0.012,
        mat,
        group,
      );
    }
  }
  const path = (points: Vec3[], mat: Mat = ink, per = 30, group?: number) => {
    for (let i = 0; i + 1 < points.length; i++) seg(points[i] as Vec3, points[i + 1] as Vec3, mat, per, group);
  };
  /** The four sides of an upright rectangle that faces along z. */
  const frame = (x0: number, x1: number, y0: number, y1: number, z: number, mat: Mat = ink, per = 30) =>
    path(
      [
        [x0, y0, z],
        [x0, y1, z],
        [x1, y1, z],
        [x1, y0, z],
        [x0, y0, z],
      ],
      mat,
      per,
    );

  type Patch = { rows?: number; keep?: (x: number, y: number, z: number) => boolean; group?: number };
  /**
   * Dots over a flat patch: from `o`, `u` one way and `v` the other, `per` to
   * the square metre. With `rows` they fall in that many lines along `u`, as
   * boards or courses of stone do.
   */
  function patch(o: Vec3, u: Vec3, v: Vec3, per: number, mat: Mat, { rows = 0, keep, group }: Patch = {}) {
    const n = dots(Math.hypot(u[0], u[1], u[2]) * Math.hypot(v[0], v[1], v[2]) * per);
    for (let i = 0; i < n; i++) {
      const s = rnd();
      const t = rows ? (Math.floor(rnd() * rows) + 0.5) / rows : rnd();
      const x = o[0] + u[0] * s + v[0] * t;
      const y = o[1] + u[1] * s + v[1] * t;
      const z = o[2] + u[2] * s + v[2] * t;
      if (keep && !keep(x, y, z)) continue;
      dot(x, y, z, mat, group);
    }
  }
  /** Dots over a triangle. */
  function tri(a: Vec3, b: Vec3, c: Vec3, n: number, mat: Mat, sag = 0, group?: number) {
    for (let i = 0; i < n; i++) {
      let s = rnd();
      let t = rnd();
      if (s + t > 1) {
        s = 1 - s;
        t = 1 - t;
      }
      const w = 1 - s - t;
      // A sail hangs lowest in its middle.
      const dip = sag * 27 * s * t * w;
      dot(
        a[0] * w + b[0] * s + c[0] * t,
        a[1] * w + b[1] * s + c[1] * t - dip,
        a[2] * w + b[2] * s + c[2] * t,
        mat,
        group,
      );
    }
  }
  /** A level disc, or only its rim. */
  function disc(x: number, y: number, z: number, r: number, n: number, mat: Mat, filled = false, group?: number) {
    for (let i = 0; i < n; i++) {
      const ang = rnd() * TAU;
      const q = filled ? Math.sqrt(rnd()) * r : r + (rnd() - 0.5) * 0.015;
      dot(x + Math.cos(ang) * q, y, z + Math.sin(ang) * q, mat, group);
    }
  }
  /** A ball of leaves, or a cushion: dots on and just inside a squashed sphere. */
  function ball(x: number, y: number, z: number, r: Vec3, n: number, mat: Mat, group?: number) {
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1;
      const ang = rnd() * TAU;
      const q = Math.sqrt(1 - u * u);
      const d = 0.72 + 0.28 * rnd();
      dot(x + Math.cos(ang) * q * r[0] * d, y + u * r[1] * d, z + Math.sin(ang) * q * r[2] * d, mat, group);
    }
  }
  /** The edges of a box standing on `y0`, and a scatter over its sides and top. */
  function crate(
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    line: Mat,
    fill: Mat | null,
    per = 22,
    cover = 50,
  ) {
    for (const [x, z] of [
      [x0, z0],
      [x1, z0],
      [x0, z1],
      [x1, z1],
    ] as const)
      seg([x, y0, z], [x, y1, z], line, per);
    for (const y of [y0, y1]) {
      seg([x0, y, z0], [x1, y, z0], line, per);
      seg([x0, y, z1], [x1, y, z1], line, per);
      seg([x0, y, z0], [x0, y, z1], line, per);
      seg([x1, y, z0], [x1, y, z1], line, per);
    }
    if (!fill) return;
    patch([x0, y0, z0], [x1 - x0, 0, 0], [0, y1 - y0, 0], cover, fill);
    patch([x0, y0, z1], [x1 - x0, 0, 0], [0, y1 - y0, 0], cover, fill);
    patch([x0, y0, z0], [0, 0, z1 - z0], [0, y1 - y0, 0], cover, fill);
    patch([x1, y0, z0], [0, 0, z1 - z0], [0, y1 - y0, 0], cover, fill);
    patch([x0, y1, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], cover, fill);
  }
  /** A lamp: one bright dot and a little glow about it. */
  function lamp(x: number, y: number, z: number, mat: Mat = bulb, group?: number) {
    dot(x, y, z, mat, group);
    for (let i = 0; i < dots(3); i++)
      dot(x + (rnd() - 0.5) * 0.08, y + (rnd() - 0.5) * 0.08, z + (rnd() - 0.5) * 0.08, halo, group);
  }

  /**
   * A pointed arch, by its half width and its rise: how far out from its middle
   * it is at height `dy` above where it springs. Two arcs that meet at the top.
   */
  function archWidth(a: number, h: number, dy: number, k = 1.3) {
    const R = k * a;
    const top = Math.sqrt(R * R - (R - a) * (R - a));
    const yy = (Math.min(Math.max(dy, 0), h) / h) * top;
    return a - R + Math.sqrt(Math.max(R * R - yy * yy, 0));
  }
  function arch(cx: number, y: number, z: number, a: number, h: number, mat: Mat = ink, per = 26, k = 1.3) {
    const n = dots(2.3 * Math.hypot(a, h) * per);
    for (let i = 0; i < n; i++) {
      // Even along the curve, near enough: more of it is steep than flat.
      const dy = h * (1 - (1 - rnd()) ** 1.5);
      const s = rnd() < 0.5 ? -1 : 1;
      dot(cx + s * archWidth(a, h, dy, k) + (rnd() - 0.5) * 0.012, y + dy + (rnd() - 0.5) * 0.012, z, mat);
    }
  }

  return {
    dots,
    dot,
    ink,
    soft,
    faint,
    leaf,
    green,
    bulb,
    halo,
    flame,
    seg,
    path,
    frame,
    patch,
    tri,
    disc,
    ball,
    crate,
    lamp,
    archWidth,
    arch,
  };
}
