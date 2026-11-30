/**
 * What a place in the story is drawn with: a cloud of points, and the ways of
 * laying them down as lines, tubes, boxes and people. world.ts draws the
 * mountain with it, terrace.ts the terrace.
 *
 * Units are metres, and y is up. Everything comes from one seeded generator,
 * so the same count always gives the same cloud.
 */

export type Vec3 = [number, number, number];
export type RGB = [number, number, number];

/** Which part of the flat sketch a point starts from. */
export const GROUP = { left: 0, right: 1, party: 2, sky: 3 } as const;
/** How a point moves once it is in place. See the vertex shader. */
export const MODE = { still: 0, rider: 1, dancer: 2, couple: 3, mingler: 4, car: 5 } as const;
/** What a point's light does. The last two are for who is where: there until the story's cue, or only from it on. */
export const FX = { none: 0, star: 1, bulb: 2, flame: 3, until: 4, after: 5, late: 6 } as const;

export type World = {
  count: number;
  /** Where a point rests. For a lift's chairs and tows, an offset from its grip on the cable. */
  position: Float32Array;
  /** Colour and opacity by day and by night, 0 to 255. */
  day: Uint8Array;
  night: Uint8Array;
  /**
   * size, fx, a random number, mode. A size below zero is that of a dot that
   * covers what it stands for, as a person's do: it is a round dot of that many
   * centimetres however near the camera comes, where a mark stays a mark.
   */
  look: Float32Array;
  /**
   * Rider: lift, place on the loop. Dancer: pivot x, pivot z, phase, how much of an arm it is.
   * A point of the car, or of whoever is in it, has its position in the car's own frame: x to its right, z ahead.
   */
  move: Float32Array;
  group: Uint8Array;
  /** Orders the points of a group, to pair them with the sketch. */
  key: Float32Array;
};

// The sketch's own colours (tools/venue-sketch/party.ts).
export const BARK: RGB = [62, 47, 38];
export const CREAM: RGB = [246, 236, 220];
export const RED: RGB = [155, 13, 23];
export const ROSE: RGB = [217, 140, 147];
export const WHITE: RGB = [255, 253, 248];
export const BLACK: RGB = [44, 38, 34];
export const SLATE: RGB = [85, 96, 107];
export const NAVY: RGB = [47, 58, 79];
export const TAUPE: RGB = [107, 84, 69];
export const OLIVE: RGB = [79, 90, 56];
export const TEAL: RGB = [111, 154, 163];
export const MUSTARD: RGB = [227, 189, 91];
export const FOLIAGE: RGB = [128, 155, 71];
export const MAUVE: RGB = [168, 106, 146];
export const AMBER: RGB = [216, 147, 83];
export const WOOD: RGB = [196, 155, 103];
export const BULB: RGB = [251, 224, 138];
export const GLOW: RGB = [243, 184, 63];
export const SKIN: RGB[] = [
  [240, 210, 180],
  [226, 180, 141],
  [207, 154, 112],
  [176, 122, 82],
];
export const HAIR: RGB[] = [
  [44, 33, 27],
  [75, 50, 35],
  [123, 77, 44],
  [199, 154, 86],
  [154, 149, 144],
];
export const DRESSES = [ROSE, TEAL, MUSTARD, FOLIAGE, MAUVE, AMBER];
export const SUITS = [BLACK, SLATE, NAVY, TAUPE, OLIVE];

export type Mat = {
  day: RGB;
  dayA: number;
  night: RGB;
  nightA: number;
  size: number;
  fx: number;
  /** A dot that covers what it stands for: see `World.look`. */
  solid?: boolean;
};

export const lighten = (c: RGB, t: number): RGB => [
  c[0] + (255 - c[0]) * t,
  c[1] + (248 - c[1]) * t,
  c[2] + (236 - c[2]) * t,
];
export const darken = (c: RGB, t: number): RGB => [c[0] * (1 - t), c[1] * (1 - t), c[2] * (1 - t)];

/** Pencil: bark on paper by day, cream on the night sky. */
export const pencil = (dayA: number, nightA = dayA * 0.75, size = 1): Mat => ({
  day: BARK,
  dayA,
  night: CREAM,
  nightA,
  size,
  fx: FX.none,
});
/** A colour from the sketch. Pale ones are deepened by day so they hold on paper, and all lift a little at night. */
export const paint = (c: RGB, a = 0.9, size = 1): Mat => {
  const pale = (c[0] + c[1] + c[2]) / 3 > 190;
  return { day: pale ? darken(c, 0.22) : c, dayA: a, night: lighten(c, 0.3), nightA: a, size, fx: FX.none };
};

/** A dot of size 1 is this many metres across (scene.ts). */
export const DOT = 0.027;
/**
 * A person's dots are sized to their number, so that they cover the body with a
 * little to spare where they overlap, and nothing behind shows through: a guest
 * in a crowd is a few big dots, the bride and groom many fine ones.
 */
const COVER = 1.9;
/** How fine and how coarse they may be, and the share of the dots asked for that a person is drawn with. */
const FIGURE = { finest: 0.6, coarsest: 4.2, share: 0.94 };
/** Where the light on a person comes from: above, and a little to one side. */
const LIGHT: Vec3 = [-0.42, 0.74, 0.52];
/** A person in a dark top is in a jacket, with a shirt showing at the chest. */
const SHIRT: RGB = [244, 240, 230];

const TAU = Math.PI * 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Upper arm and forearm, each as degrees up from hanging (180 is straight up), and how far forward they reach. */
export type Arm = [upper: number, fore: number, forward: number];
export type Person = {
  x: number;
  z: number;
  /** Which way they face: 0 is towards +z. */
  yaw: number;
  height: number;
  top: RGB;
  bottom: RGB;
  skin: RGB;
  hair: RGB;
  arms: [Arm, Arm];
  n: number;
  dress?: boolean;
  gown?: boolean;
  longHair?: boolean;
  /** Height of the chair seat, for a guest at a table. */
  seat?: number;
  y?: number;
  mode?: number;
  phase?: number;
  pivot?: [number, number];
  /** A drink in the second hand, in this colour. */
  glass?: RGB;
  /** What their dots' light does, when it is not nothing: there until the cue, say. */
  fx?: number;
};

export const UP: Arm = [158, 172, 0.05];
export const HIGH: Arm = [128, 168, 0.1];
export const BENT: Arm = [78, 150, 0.15];
export const DOWN: Arm = [14, 10, 0.05];
export const CLAP: Arm = [34, 96, 0.9];
export const REACH: Arm = [62, 84, 1];
const DANCE_ARMS: [Arm, Arm][] = [
  [UP, UP],
  [UP, BENT],
  [HIGH, DOWN],
  [BENT, UP],
  [CLAP, CLAP],
  [HIGH, HIGH],
  [DOWN, UP],
  [BENT, BENT],
];

export type Cloud = ReturnType<typeof createCloud>;
/** What each part of a place asks for: its name, and how many points had been asked for when it started. */
export type Tally = (part: string, asked: number) => void;

/** An empty cloud of `count` points, and what to fill it with. */
export function createCloud(count: number, seed: number) {
  const rnd = mulberry32(seed);
  const world: World = {
    count,
    position: new Float32Array(count * 3),
    day: new Uint8Array(count * 4),
    night: new Uint8Array(count * 4),
    look: new Float32Array(count * 4),
    move: new Float32Array(count * 4),
    group: new Uint8Array(count),
    key: new Float32Array(count),
  };
  let used = 0;
  let asked = 0;
  const share = (fraction: number) => Math.round(count * fraction);

  /** One point. Dropped without a word once the cloud is full: the order below is by importance. */
  function put(
    x: number,
    y: number,
    z: number,
    mat: Mat,
    group: number,
    key: number,
    mode: number = MODE.still,
    m0 = 0,
    m1 = 0,
    m2 = 0,
    m3 = 0,
  ) {
    asked++;
    if (used >= count) return;
    const i = used++;
    world.position.set([x, y, z], i * 3);
    world.day.set([mat.day[0], mat.day[1], mat.day[2], mat.dayA * 255], i * 4);
    world.night.set([mat.night[0], mat.night[1], mat.night[2], mat.nightA * 255], i * 4);
    world.look.set([mat.solid ? -mat.size : mat.size, mat.fx, rnd(), mode], i * 4);
    world.move.set([m0, m1, m2, m3], i * 4);
    world.group[i] = group;
    world.key[i] = key;
  }

  /** Still things at the party are ordered left to right; on the slope, by height. */
  const still = (x: number, y: number, z: number, mat: Mat, group: number) =>
    put(x, y, z, mat, group, group === GROUP.party ? x : y);

  function line(a: Vec3, b: Vec3, n: number, mat: Mat, group: number, jitter = 0.015) {
    for (let i = 0; i < n; i++) {
      const t = rnd();
      still(
        lerp(a[0], b[0], t) + (rnd() - 0.5) * jitter,
        lerp(a[1], b[1], t) + (rnd() - 0.5) * jitter,
        lerp(a[2], b[2], t) + (rnd() - 0.5) * jitter,
        mat,
        group,
      );
    }
  }

  /** Points on the skin of a tube from a to b. */
  function tubePoint(a: Vec3, b: Vec3, ra: number, rb: number, t = rnd()): Vec3 {
    const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    const w: Vec3 = [d[0] / len, d[1] / len, d[2] / len];
    // Any vector not along the tube gives a first side; the cross product the second.
    const ref: Vec3 = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u: Vec3 = [w[1] * ref[2] - w[2] * ref[1], w[2] * ref[0] - w[0] * ref[2], w[0] * ref[1] - w[1] * ref[0]];
    const ul = Math.hypot(u[0], u[1], u[2]);
    u[0] /= ul;
    u[1] /= ul;
    u[2] /= ul;
    const v: Vec3 = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    const r = lerp(ra, rb, t);
    const ang = rnd() * TAU;
    const c = Math.cos(ang) * r;
    const s = Math.sin(ang) * r;
    return [
      a[0] + d[0] * t + u[0] * c + v[0] * s,
      a[1] + d[1] * t + u[1] * c + v[1] * s,
      a[2] + d[2] * t + u[2] * c + v[2] * s,
    ];
  }

  function tube(a: Vec3, b: Vec3, ra: number, rb: number, n: number, mat: Mat, group: number) {
    for (let i = 0; i < n; i++) {
      const p = tubePoint(a, b, ra, rb);
      still(p[0], p[1], p[2], mat, group);
    }
  }

  /** A flat ring or disc, lying level. */
  function round(c: Vec3, r: number, n: number, mat: Mat, group: number, filled = false) {
    for (let i = 0; i < n; i++) {
      const ang = rnd() * TAU;
      const q = filled ? Math.sqrt(rnd()) * r : r + (rnd() - 0.5) * 0.02;
      still(c[0] + Math.cos(ang) * q, c[1], c[2] + Math.sin(ang) * q, mat, group);
    }
  }

  /** The twelve edges of a box, and a scatter over its faces. */
  function box(
    c: Vec3,
    w: number,
    h: number,
    d: number,
    edges: number,
    faces: number,
    mat: Mat,
    fill: Mat,
    group: number,
  ) {
    const x0 = c[0] - w / 2;
    const y0 = c[1] - h / 2;
    const z0 = c[2] - d / 2;
    for (let i = 0; i < edges; i++) {
      const axis = Math.floor(rnd() * 3);
      const t = rnd();
      const p = rnd() < 0.5 ? 0 : 1;
      const q = rnd() < 0.5 ? 0 : 1;
      if (axis === 0) still(x0 + w * t, y0 + h * p, z0 + d * q, mat, group);
      else if (axis === 1) still(x0 + w * p, y0 + h * t, z0 + d * q, mat, group);
      else still(x0 + w * p, y0 + h * q, z0 + d * t, mat, group);
    }
    for (let i = 0; i < faces; i++) {
      const axis = Math.floor(rnd() * 3);
      const s = rnd();
      const t = rnd();
      const p = rnd() < 0.5 ? 0 : 1;
      if (axis === 0) still(x0 + w * p, y0 + h * s, z0 + d * t, fill, group);
      else if (axis === 1) still(x0 + w * s, y0 + h * p, z0 + d * t, fill, group);
      else still(x0 + w * s, y0 + h * t, z0 + d * p, fill, group);
    }
  }

  // ---------- people ----------

  /** Two sides at right angles to the line from a to b, and the line's own length. */
  function sides(a: Vec3, b: Vec3): { u: Vec3; v: Vec3; length: number } {
    const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const length = Math.hypot(d[0], d[1], d[2]) || 1;
    const w: Vec3 = [d[0] / length, d[1] / length, d[2] / length];
    const ref: Vec3 = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u: Vec3 = [w[1] * ref[2] - w[2] * ref[1], w[2] * ref[0] - w[0] * ref[2], w[0] * ref[1] - w[1] * ref[0]];
    const ul = Math.hypot(u[0], u[1], u[2]);
    u[0] /= ul;
    u[1] /= ul;
    u[2] /= ul;
    const v: Vec3 = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    return { u, v, length };
  }

  /**
   * `n` pairs of numbers from 0 to 1, spread evenly over the square and nudged
   * so they do not fall in rows: dots laid by these cover a surface with far
   * fewer gaps than dots thrown at it.
   */
  function spread(n: number, each: (u: number, v: number) => void) {
    const count = Math.floor(n) + (rnd() < n - Math.floor(n) ? 1 : 0);
    const [u0, v0] = [rnd(), rnd()];
    const nudge = 0.3 / Math.sqrt(Math.max(count, 1));
    for (let i = 0; i < count; i++) {
      const u = u0 + (i + 0.5) * 0.7548776662466927 + (rnd() - 0.5) * nudge;
      const v = v0 + (i + 0.5) * 0.5698402909980532 + (rnd() - 0.5) * nudge;
      each(u - Math.floor(u), v - Math.floor(v));
    }
  }

  /** One dot of a person: where, which way its surface faces, and what it is made of. All in the person's own frame. */
  type Dot = { at: Vec3; out: Vec3; mat: Mat; arm?: number };
  /** A part of a person: how much surface it has, how much its dots matter, and the dot at a place on it. */
  type Part = { area: number; weight: number; dot(u: number, v: number): Dot };

  function person(p: Person) {
    const H = p.height;
    const y0 = p.y ?? 0;
    const mode = p.mode ?? MODE.still;
    const phase = p.phase ?? 0;
    const [pivotX, pivotZ] = p.pivot ?? [p.x, p.z];
    const fx = Math.sin(p.yaw);
    const fz = Math.cos(p.yaw);
    const parts: Part[] = [];
    const cloth = p.dress || p.gown;

    const figure = (c: RGB): Mat => ({ ...paint(c, 1), fx: p.fx ?? FX.none, solid: true });
    const skin = figure(p.skin);
    const hair = figure(p.hair);
    const top = figure(p.top);
    const bottom = figure(p.bottom);
    const shoe = figure(BLACK);
    const shirt = figure(SHIRT);
    const jacket = !cloth && p.top[0] + p.top[1] + p.top[2] < 330;

    const hipY = p.seat ?? 0.53 * H;
    const shoulderY = hipY + 0.285 * H;
    const headY = shoulderY + 0.115 * H;
    const headR = 0.078 * H;
    const shoulder = (cloth ? 0.1 : 0.118) * H;

    /** A limb, or anything else round and long: wider at one end than the other, perhaps. */
    const tube = (a: Vec3, b: Vec3, ra: number, rb: number, mat: Mat, w0 = 0, w1 = 0, weight = 1) => {
      const { u, v, length } = sides(a, b);
      parts.push({
        area: Math.PI * (ra + rb) * length,
        weight,
        dot(s, turn) {
          // Evenly over its skin, which there is more of at the wider end.
          const t = Math.abs(rb - ra) < 1e-6 ? s : (Math.sqrt(ra * ra + s * (rb * rb - ra * ra)) - ra) / (rb - ra);
          const ang = turn * TAU;
          const out: Vec3 = [0, 1, 2].map(
            (k) => (u[k] as number) * Math.cos(ang) + (v[k] as number) * Math.sin(ang),
          ) as Vec3;
          const r = lerp(ra, rb, t);
          return {
            at: [0, 1, 2].map((k) => lerp(a[k] as number, b[k] as number, t) + (out[k] as number) * r) as Vec3,
            out,
            mat,
            arm: lerp(w0, w1, t),
          };
        },
      });
    };
    /** A head, a hand, a shoe: a ball, squashed as need be. */
    const ball = (c: Vec3, r: Vec3, mat: Mat | ((out: Vec3) => Mat), arm = 0, weight = 1) => {
      const mean = ((r[0] * r[1]) ** 1.6 + (r[0] * r[2]) ** 1.6 + (r[1] * r[2]) ** 1.6) / 3;
      parts.push({
        area: 4 * Math.PI * mean ** (1 / 1.6),
        weight,
        dot(s, turn) {
          const up = 1 - 2 * s;
          const q = Math.sqrt(1 - up * up);
          const out: Vec3 = [Math.cos(turn * TAU) * q, up, Math.sin(turn * TAU) * q];
          return {
            at: [c[0] + out[0] * r[0], c[1] + out[1] * r[1], c[2] + out[2] * r[2]],
            out,
            mat: typeof mat === "function" ? mat(out) : mat,
            arm,
          };
        },
      });
    };
    /** A skirt: round, and as wide at each height as `radius` says, from `y1` at its top down to `y2`. */
    const bell = (radius: (t: number) => number, y1: number, y2: number, back: number, mat: Mat) => {
      // How far down it each share of its cloth is: there is more cloth where it is wider.
      const steps = 16;
      const sums = [0];
      for (let i = 0; i < steps; i++) sums.push((sums[i] as number) + radius((i + 0.5) / steps));
      const whole = sums[steps] as number;
      const drop = Math.hypot(y1 - y2, radius(1) - radius(0));
      parts.push({
        area: ((TAU * whole) / steps) * drop,
        weight: 1,
        dot(s, turn) {
          let i = 0;
          while (i < steps - 1 && (sums[i + 1] as number) < s * whole) i++;
          const t = (i + (s * whole - (sums[i] as number)) / ((sums[i + 1] as number) - (sums[i] as number))) / steps;
          const r = radius(t);
          const ang = turn * TAU;
          return {
            at: [Math.cos(ang) * r, lerp(y1, y2, t), Math.sin(ang) * r - back * t],
            out: [Math.cos(ang) * 0.94, 0.34, Math.sin(ang) * 0.94],
            mat,
          };
        },
      });
    };

    // Head: face to the front, hair over the top and back, and lower down the sides when it is long.
    ball(
      [0, headY, 0],
      [headR * 0.9, headR, headR * 0.95],
      (out) => (out[1] > 0.35 || out[2] < (p.longHair ? 0.12 : -0.25) ? hair : skin),
      0,
      1.7,
    );
    if (p.longHair) {
      // And down the back, to the shoulder blades.
      const drop = 0.2 * H;
      parts.push({
        area: headR * 1.7 * drop * 1.3,
        weight: 1,
        dot: (s, t) => ({
          at: [(s - 0.5) * headR * (1.7 - 0.3 * t), headY - t * drop, -headR * (0.78 + 0.3 * t)],
          out: [(s - 0.5) * 0.8, 0.2, -1],
          mat: hair,
        }),
      });
    }
    tube([0, shoulderY, 0], [0, headY - headR * 0.8, 0], 0.03 * H, 0.03 * H, skin);

    // Torso: a little narrower at the waist in a dress. Bare at the neck in one; a shirt at the chest of a jacket.
    const half = (t: number) =>
      (lerp(0.092, shoulder / H + 0.012, t) - (cloth ? 0.03 * Math.sin(Math.PI * Math.min(1, t * 1.6)) : 0)) * H;
    const deep = 0.06 * H;
    parts.push({
      area: TAU * Math.sqrt((half(0.5) ** 2 + deep ** 2) / 2) * (shoulderY - hipY),
      weight: 1,
      dot(t, turn) {
        const ang = turn * TAU;
        const [c, sn] = [Math.cos(ang), Math.sin(ang)];
        const rx = half(t);
        const front = sn > 0.2;
        const opening = jacket && front && Math.abs(c) < (t - 0.4) * 0.72;
        const neckline = cloth && t > (front ? 0.8 : 0.9) && Math.abs(c) < 0.75;
        return {
          at: [c * rx, lerp(hipY, shoulderY, t), sn * deep],
          out: [c * deep, 0, sn * rx],
          mat: opening ? shirt : neckline ? skin : top,
        };
      },
    });
    // The top of the shoulders, which is what shows of someone seen from above.
    parts.push({
      area: Math.PI * half(1) * deep,
      weight: 1,
      dot(s, turn) {
        const r = Math.sqrt(s);
        return {
          at: [Math.cos(turn * TAU) * r * half(1), shoulderY, Math.sin(turn * TAU) * r * deep],
          out: [0, 1, 0],
          mat: cloth ? skin : top,
        };
      },
    });

    // Arms. Sleeves on a suit, bare on a dress.
    const sleeve = cloth ? skin : top;
    p.arms.forEach(([upper, fore, forward], index) => {
      const s = index === 0 ? -1 : 1;
      const dir = (deg: number, reach: number): Vec3 => {
        const a = (deg * Math.PI) / 180;
        const d: Vec3 = [s * Math.sin(a) * (1 - reach * 0.5), -Math.cos(a), reach];
        const l = Math.hypot(d[0], d[1], d[2]);
        return [d[0] / l, d[1] / l, d[2] / l];
      };
      const from: Vec3 = [s * shoulder, shoulderY - 0.01 * H, 0];
      const u = dir(upper, forward * 0.7);
      const elbow: Vec3 = [from[0] + u[0] * 0.165 * H, from[1] + u[1] * 0.165 * H, from[2] + u[2] * 0.165 * H];
      const v = dir(fore, forward);
      const hand: Vec3 = [elbow[0] + v[0] * 0.16 * H, elbow[1] + v[1] * 0.16 * H, elbow[2] + v[2] * 0.16 * H];
      tube(from, elbow, 0.04 * H, 0.034 * H, sleeve, 0, 0.45);
      tube(elbow, hand, 0.032 * H, 0.026 * H, sleeve, 0.45, 1);
      ball(hand, [0.027 * H, 0.032 * H, 0.027 * H], skin, 1, 1.6);
      if (p.glass && index === 1) {
        const drink: Mat = { ...paint(p.glass, 1), fx: p.fx ?? FX.none, solid: true };
        const foot: Vec3 = [hand[0], hand[1] + 0.02 * H, hand[2]];
        const rim: Vec3 = [hand[0], hand[1] + 0.095 * H, hand[2]];
        tube(foot, rim, 0.012 * H, 0.024 * H, drink, 1, 1, 1.4);
      }
    });

    // Below the waist.
    const shoes = (x: number, z: number) => ball([x, 0.035, z], [0.045, 0.035, 0.1], shoe);
    if (p.seat !== undefined) {
      for (const s of [-1, 1]) {
        const hip: Vec3 = [s * 0.055 * H, hipY, 0];
        const knee: Vec3 = [s * 0.06 * H, hipY, 0.25 * H];
        tube(hip, knee, 0.055 * H, 0.045 * H, bottom);
        tube(knee, [s * 0.06 * H, 0.03, 0.27 * H], 0.04 * H, 0.03 * H, p.dress ? skin : bottom);
      }
    } else if (p.gown) {
      // A bell to the floor.
      bell((t) => (0.08 + 0.27 * t ** 1.4) * H, 0.6 * H, 0.012 * H, 0.05 * H, bottom);
    } else if (p.dress) {
      bell((t) => lerp(0.08, 0.165, t ** 0.8) * H, 0.6 * H, 0.3 * H, 0, bottom);
      for (const s of [-1, 1]) {
        tube([s * 0.045 * H, 0.3 * H, 0], [s * 0.05 * H, 0.03, 0], 0.03 * H, 0.022 * H, skin);
        shoes(s * 0.05 * H, 0.04);
      }
    } else {
      for (const s of [-1, 1]) {
        tube([s * 0.055 * H, hipY, 0], [s * 0.075 * H, 0.04, 0.01], 0.052 * H, 0.034 * H, bottom);
        shoes(s * 0.075 * H, 0.05);
      }
    }

    // As many dots to each part as it has surface, each big enough that together they cover it.
    const dots = p.n * FIGURE.share;
    const surface = parts.reduce((sum, part) => sum + part.area, 0);
    const weighed = parts.reduce((sum, part) => sum + part.area * part.weight, 0);
    const size = Math.min(FIGURE.coarsest, Math.max(FIGURE.finest, Math.sqrt((COVER * surface) / dots) / DOT));
    // Lit from above and to one side, so that an arm stands out from the body behind it.
    const lit = new Map<Mat, Mat[]>();
    const shade = (mat: Mat, out: Vec3): Mat => {
      const wx = fz * out[0] + fx * out[2];
      const wz = -fx * out[0] + fz * out[2];
      const long = Math.hypot(out[0], out[1], out[2]) || 1;
      const facing = (wx * LIGHT[0] + out[1] * LIGHT[1] + wz * LIGHT[2]) / long;
      const level = Math.round((facing * 0.5 + 0.5) * 5);
      let tones = lit.get(mat);
      if (!tones) {
        tones = [0, 1, 2, 3, 4, 5].map((k) => {
          const by = 0.76 + 0.048 * k;
          return { ...mat, size, day: darken(mat.day, 1 - by), night: darken(mat.night, 1 - by) };
        });
        lit.set(mat, tones);
      }
      return tones[level] as Mat;
    };
    for (const part of parts) {
      spread((dots * part.area * part.weight) / weighed, (u, v) => {
        const { at, out, mat, arm = 0 } = part.dot(u, v);
        const x = p.x + fz * at[0] + fx * at[2];
        const z = p.z - fx * at[0] + fz * at[2];
        put(x, y0 + at[1], z, shade(mat, out), GROUP.party, x, mode, pivotX, pivotZ, phase, arm);
      });
    }
    if (p.gown) {
      // A veil down the back: sheer, so it stays a scatter of fine marks.
      const veil: Mat = { ...paint(WHITE, 0.5), size: 0.9, fx: p.fx ?? FX.none };
      for (let i = 0; i < p.n * 0.06; i++) {
        const t = rnd();
        const lx = (rnd() - 0.5) * (0.16 + 0.2 * t) * H;
        const lz = -(0.07 + 0.16 * t) * H;
        const x = p.x + fz * lx + fx * lz;
        put(
          x,
          y0 + headY + headR * 0.6 - t * 0.5 * H,
          p.z - fx * lx + fz * lz,
          veil,
          GROUP.party,
          x,
          mode,
          pivotX,
          pivotZ,
          phase,
          0,
        );
      }
    }
  }

  const pick = <T>(list: readonly T[]) => list[Math.floor(rnd() * list.length)] as T;
  function guest(x: number, z: number, yaw: number, n: number, extra: Partial<Person> = {}) {
    const dress = rnd() < 0.5;
    const colour = dress ? pick(DRESSES) : pick(SUITS);
    person({
      x,
      z,
      yaw,
      height: dress ? lerp(1.58, 1.72, rnd()) : lerp(1.72, 1.88, rnd()),
      top: colour,
      bottom: colour,
      skin: pick(SKIN),
      hair: pick(HAIR),
      arms: pick(DANCE_ARMS),
      n,
      dress,
      longHair: dress && rnd() < 0.7,
      ...extra,
    });
  }

  return {
    world,
    rnd,
    share,
    /** How many points are spoken for. */
    used: () => used,
    /** How many have been asked for, the ones there was no room for included. */
    asked: () => asked,
    put,
    still,
    line,
    tubePoint,
    tube,
    round,
    box,
    person,
    guest,
    pick,
  };
}
