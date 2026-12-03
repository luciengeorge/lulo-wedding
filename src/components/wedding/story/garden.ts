/**
 * The garden behind the house as a cloud of points, for the ceremony: the
 * covered alley along the house's flank, the lit steps up from it, the tiled
 * plaza under the big trees where the chairs are set out, the front door above
 * it, and the drive out through the white gate to the road.
 *
 * Laid out from photographs of the place, on the lines in garden-plan.ts. Units
 * are metres and y is up. This is the same ground as the terrace (terrace.ts),
 * with the house between them: the valley is to +z, the road to -z.
 */
import {
  type Arm,
  BLACK,
  createCloud,
  DOWN,
  FOLIAGE,
  FX,
  GROUP,
  HAIR,
  HIGH,
  type Mat,
  MODE,
  NAVY,
  paint,
  pencil,
  RED,
  type RGB,
  ROSE,
  SKIN,
  type Tally,
  type Vec3,
  WHITE,
  type World,
} from "./cloud";
import { createKit, LEAF } from "./draw";
import {
  AISLE,
  ALLEY,
  BAYS,
  CIRCLE,
  COUPLE,
  DOORWAY,
  DRIVE,
  driveY,
  GATE,
  LAMPS,
  PATH,
  PLAZA,
  PLAZA_Y,
  ROAD,
  roadY,
  STEPS,
  TREADS,
} from "./garden-plan";

const TAU = Math.PI * 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
type XZ = [number, number];

const STONE: RGB = [214, 190, 140];
const TERRACOTTA: RGB = [196, 118, 88];
const CONCRETE: RGB = [176, 160, 144];
const CONIFER: RGB = [58, 86, 66];
const BLUE_GREEN: RGB = [92, 124, 108];
const SHUTTER: RGB = [112, 70, 48];
const MAROON: RGB = [122, 38, 48];
const WATER: RGB = [128, 176, 196];
const ROOF: RGB = [178, 86, 60];
const LEATHER: RGB = [150, 44, 38];
const PINK: RGB = [214, 96, 130];

const LAP: Arm = [22, 74, 0.9];
const WHEEL: Arm = [52, 86, 1];
/** Everyone on the plaza faces the rail. */
const TO_RAIL = Math.PI / 2;

/** The alley's ceiling, which hides the sky and the garden above from anyone in it: x0, z0, x1, z1, and its height. */
export const GARDEN_CEILINGS = [[ALLEY.x0, ALLEY.to, ALLEY.x1, DOORWAY.z, ALLEY.top]] as const;
/**
 * What cannot be seen through: the house's wall along the alley and the room
 * it starts from, the tall hedge between the plaza and the side lawn, the wall
 * either side of the gate, and the room's other wall. Each from one point on
 * the ground to another, and from one height to another.
 */
export const GARDEN_WALLS = [
  [ALLEY.x0, ALLEY.to, ALLEY.x0, DOORWAY.z, 0, 9],
  [ALLEY.x1, PLAZA.z0 + 0.1, PLAZA.x1, PLAZA.z0 + 0.1, 0, PLAZA_Y + 5.6],
  [GATE.x - GATE.half - 22.4, DRIVE.gate, GATE.x - GATE.half - 0.4, DRIVE.gate, 0, GATE.top + 3.2],
  [GATE.x + GATE.half + 0.4, DRIVE.gate, GATE.x + GATE.half + 22.4, DRIVE.gate, 0, GATE.top + 3.2],
  [ALLEY.x1, ALLEY.from, ALLEY.x1, DOORWAY.z, 0, ALLEY.top],
] as const;

/** The way out: the white gate. What is within this far of it is the last of the garden to go. */
export const GARDEN_WAY_OUT = [GATE.x, DRIVE.gate, 80] as const;

/** The rows of chairs: how many, how far apart, how many seats each side of the aisle. */
const ROWS = { first: 17.6, pitch: 0.95, count: 20, side: 7, seat: 0.52, aisle: 1.1, lawn: [-6.2, -7.15] };

export function buildGarden(count: number, seed = 17_072_028, tally?: Tally): World {
  const cloud = createCloud(count, seed);
  const { world, rnd, used, put, tube, person, guest, pick } = cloud;
  const share = (fraction: number) => Math.round(count * fraction);
  const Y = PLAZA_Y;

  /** Which part of the hero's sketch a point starts on: one side of the drive or the other, or the plaza and the house. */
  const where = (x: number, _y: number, z: number): number =>
    z > DRIVE.from - 1.5 ? GROUP.party : x < GATE.x ? GROUP.left : GROUP.right;
  const kit = createKit(cloud, where);
  const { dots, dot, ink, soft, faint, bulb, halo, seg, path, patch, disc, ball, crate, lamp, archWidth } = kit;

  /**
   * Leaves, grass and petals as a brush lays them: round dabs that keep their
   * size on the ground. A crown or a lawn made of pencil marks is a dusting
   * from across the garden; the same number of dabs is green.
   */
  const dab = (c: RGB, a: number, size: number): Mat => ({ ...paint(c, a), size, solid: true });
  const leaf = dab(LEAF, 0.7, 6);
  const green = dab(FOLIAGE, 0.72, 6);
  /** For what grows in a pot, where a full dab would be bigger than the plant. */
  const sprig = dab(LEAF, 0.72, 3);
  const CROWN = [dab(LEAF, 0.64, 10), dab(FOLIAGE, 0.6, 9), dab([150, 170, 88], 0.5, 11)];
  const GRASS = [dab([122, 152, 78], 0.42, 16), dab(LEAF, 0.3, 13)];
  /** The beds as the house plants them in summer: red, pink, white and purple, a colour at a time. */
  const PETALS = [dab([196, 36, 48], 0.9, 5), dab(PINK, 0.9, 5), dab(WHITE, 0.92, 5), dab([128, 84, 164], 0.9, 5)];
  const petal = (along: number) => PETALS[Math.floor(Math.abs(along)) % PETALS.length] as Mat;

  const mortar = pencil(0.36, 0.2, 0.9);
  const stoneWash = paint(STONE, 0.5);
  const tile = paint(TERRACOTTA, 0.5);
  const concrete = paint(CONCRETE, 0.34);
  const plaster: Mat = { ...paint(WHITE, 0.42), night: [255, 236, 204], nightA: 0.5 };
  const conifer = dab(CONIFER, 0.74, 7);
  const cedar = dab(BLUE_GREEN, 0.68, 8);
  const bark = pencil(0.78, 0.52, 1.6);
  const shutter = paint(SHUTTER, 0.82);
  const water = paint(WATER, 0.6);
  const strip: Mat = { day: [222, 190, 120], dayA: 0.75, night: [255, 226, 150], nightA: 1, size: 1.25, fx: FX.flame };

  // ---------- ways of drawing ----------
  tally?.("ways of drawing", cloud.asked());

  /** Stone in courses on an upright wall that runs from `a` to `b` on the ground. `keep` leaves the openings clear: how far along, how high. */
  function stone(
    a: XZ,
    b: XZ,
    y0: number,
    y1: number,
    keep?: (s: number, y: number) => boolean,
    per = 30,
    joint = mortar,
  ) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const course = 0.34;
    const rows = Math.max(1, Math.round((y1 - y0) / course));
    for (let i = 0; i < dots(len * (y1 - y0) * per); i++) {
      const row = Math.floor(rnd() * rows);
      let s = rnd() * len;
      let y = y0 + row * course;
      if (rnd() < 0.3) {
        s = (Math.floor(rnd() * (len / 0.62)) + (row % 2) * 0.5) * 0.62;
        y += rnd() * course;
        if (s > len) continue;
      }
      if (keep && !keep(s, y)) continue;
      dot(lerp(a[0], b[0], s / len), y, lerp(a[1], b[1], s / len), joint);
    }
    for (let i = 0; i < dots(len * (y1 - y0) * per * 0.6); i++) {
      const s = rnd() * len;
      const y = lerp(y0, y1, rnd());
      if (keep && !keep(s, y)) continue;
      dot(lerp(a[0], b[0], s / len), y, lerp(a[1], b[1], s / len), stoneWash);
    }
  }

  /** A pointed arch standing on the ground line through `c` along `dir`: half width `a`, rise `h`, springing at `y`. */
  function arch(c: XZ, dir: XZ, y: number, a: number, h: number, mat: Mat = ink, per = 26, k = 1.3) {
    for (let i = 0; i < dots(2.3 * Math.hypot(a, h) * per); i++) {
      const dy = h * (1 - (1 - rnd()) ** 1.5);
      const w = (rnd() < 0.5 ? -1 : 1) * archWidth(a, h, dy, k);
      dot(c[0] + dir[0] * w, y + dy, c[1] + dir[1] * w, mat);
    }
  }

  /** The white rail the house has everywhere: posts, a rail top and bottom, and a row of little pointed arches between. */
  function fence(a: Vec3, b: Vec3, h = 0.95) {
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const at = (s: number, up: number): Vec3 => [
      lerp(a[0], b[0], s / len),
      lerp(a[1], b[1], s / len) + up,
      lerp(a[2], b[2], s / len),
    ];
    seg(at(0, h), at(len, h), ink, 24);
    seg(at(0, 0.1), at(len, 0.1), soft, 16);
    const bays = Math.max(1, Math.round(len / 0.5));
    const bay = len / bays;
    for (let i = 0; i < dots(len * 34); i++) {
      const c = (Math.floor(rnd() * bays) + 0.5) * bay;
      const side = rnd() < 0.5 ? -1 : 1;
      if (rnd() < 0.5) {
        const p = at(c + side * bay * 0.5, lerp(0.1, h, rnd()));
        dot(p[0], p[1], p[2], soft);
      } else {
        // The arch's head: in from its side to a point.
        const u = rnd();
        const p = at(
          c + side * bay * 0.42 * Math.cos((u * Math.PI) / 2) ** 0.8,
          h * (0.5 + 0.36 * Math.sin((u * Math.PI) / 2)),
        );
        dot(p[0], p[1], p[2], soft);
      }
    }
  }

  /** Square tiles on a level floor: their joints, both ways. */
  function tiles(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    y: number,
    per: number,
    keep?: (x: number, z: number) => boolean,
  ) {
    const only = keep ? (x: number, _y: number, z: number) => keep(x, z) : undefined;
    patch([x0, y, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], per / 2, tile, {
      rows: Math.round(Math.abs(z1 - z0) / 0.42),
      keep: only,
    });
    patch([x0, y, z0], [0, 0, z1 - z0], [x1 - x0, 0, 0], per / 2, tile, {
      rows: Math.round(Math.abs(x1 - x0) / 0.42),
      keep: only,
    });
  }

  /** A clipped hedge from `a` to `b`. */
  function hedge(a: XZ, b: XZ, y0: number, h: number, thick: number, per = 150, mat: Mat = leaf) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = -(b[1] - a[1]) / len;
    const nz = (b[0] - a[0]) / len;
    for (let i = 0; i < dots(len * h * per * 0.5); i++) {
      const s = rnd();
      const across = (rnd() < 0.7 ? (rnd() < 0.5 ? -0.5 : 0.5) : rnd() - 0.5) * thick;
      const y = y0 + h * (rnd() < 0.3 ? 1 - rnd() * 0.06 : rnd());
      dot(lerp(a[0], b[0], s) + nx * across, y, lerp(a[1], b[1], s) + nz * across, rnd() < 0.5 ? mat : green);
    }
  }

  /** A conifer clipped to a cone. */
  function cone(x: number, y: number, z: number, r: number, h: number, n: number, mat: Mat = conifer) {
    for (let i = 0; i < n; i++) {
      const t = rnd() ** 1.3;
      const ang = rnd() * TAU;
      const q = r * (1 - t) ** 0.75 * (0.82 + 0.18 * rnd());
      dot(x + Math.cos(ang) * q, y + 0.15 + t * h, z + Math.sin(ang) * q, rnd() < 0.7 ? mat : leaf);
    }
  }

  type Tree = { h: number; r: number; clear: number; n: number; crown: "cedar" | "round"; lean?: XZ; girth?: number };
  /** A big tree: a trunk, clear of branches to `clear`, and its crown. */
  function tree(x: number, y: number, z: number, { h, r, clear, n, crown, lean = [0, 0], girth = 0.3 }: Tree) {
    const top: Vec3 = [x + lean[0], y + clear + (h - clear) * 0.55, z + lean[1]];
    // The trunk, as the few strokes a pencil would give it: one down each side of it, whichever side it is seen from.
    for (let i = 0; i < Math.max(n * 0.16, dots(400)); i++) {
      const t = rnd();
      const side = (Math.floor(rnd() * 3) / 3) * TAU + x;
      const r = lerp(girth, girth * 0.45, t);
      dot(lerp(x, top[0], t) + Math.cos(side) * r, lerp(y, top[1], t), lerp(z, top[2], t) + Math.sin(side) * r, bark);
    }
    if (crown === "cedar") {
      // Branches in flat tiers, wide at the foot of the crown and narrow at its top.
      const tiers = 6;
      for (let i = 0; i < n * 0.86; i++) {
        const tier = Math.floor(rnd() * tiers);
        const t = tier / (tiers - 1);
        const ang = rnd() * TAU;
        const q = r * (1 - 0.72 * t) * Math.sqrt(rnd());
        dot(
          top[0] * t + x * (1 - t) + Math.cos(ang) * q,
          y + lerp(clear, h, t) + (rnd() - 0.5) * 0.9 - q * 0.12,
          top[2] * t + z * (1 - t) + Math.sin(ang) * q,
          rnd() < 0.6 ? cedar : conifer,
        );
      }
    } else {
      for (let i = 0; i < n * 0.86; i++) {
        const u = rnd() * 2 - 1;
        const ang = rnd() * TAU;
        const q = Math.sqrt(1 - u * u) * (0.6 + 0.4 * rnd());
        dot(
          top[0] + Math.cos(ang) * q * r,
          y + (clear + h) / 2 + (u * (h - clear)) / 2,
          top[2] + Math.sin(ang) * q * r,
          pick(CROWN),
        );
      }
    }
  }

  /** A lamp post with two lanterns. */
  function lanterns(x: number, y: number, z: number) {
    tube([x, y, z], [x, y + 2.7, z], 0.05, 0.035, dots(130), ink, where(x, y, z));
    seg([x - 0.3, y + 2.75, z], [x + 0.3, y + 2.75, z], soft, 20);
    for (const s of [-0.3, 0.3]) {
      crate(x + s - 0.1, x + s + 0.1, y + 2.8, y + 3.1, z - 0.1, z + 0.1, soft, null, 30);
      lamp(x + s, y + 2.95, z);
    }
  }

  /** Something drawn in its own frame at x, z: to its side, up, and in front. */
  const turned = (x: number, z: number, yaw: number) => {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    return (lx: number, ly: number, lz: number): Vec3 => [x + fz * lx + fx * lz, ly, z - fx * lx + fz * lz];
  };

  /** A white chair, as pencil on paper: seat, back, legs. */
  function chair(x: number, z: number, y: number, yaw: number) {
    const at = turned(x, z, yaw);
    const line = (a: Vec3, b: Vec3, n: number, mat: Mat) => {
      for (let i = 0; i < n; i++) {
        const t = rnd();
        dot(lerp(a[0], b[0], t), y + lerp(a[1], b[1], t), lerp(a[2], b[2], t), mat);
      }
    };
    const w = 0.2;
    for (const s of [-w, w]) {
      line(at(s, 0, -0.2), at(s, 0.92, -0.24), dots(5), ink);
      line(at(s, 0, 0.2), at(s, 0.46, 0.2), dots(2), soft);
      line(at(s, 0.46, -0.2), at(s, 0.46, 0.2), dots(2), soft);
    }
    line(at(-w, 0.92, -0.24), at(w, 0.92, -0.24), dots(4), ink);
    line(at(-w, 0.7, -0.23), at(w, 0.7, -0.23), dots(2), soft);
    line(at(-w, 0.46, 0.2), at(w, 0.46, 0.2), dots(3), ink);
    for (let i = 0; i < dots(5); i++) {
      const p = at((rnd() - 0.5) * 2 * w, 0.46, (rnd() - 0.5) * 0.4);
      dot(p[0], y + p[1], p[2], plaster);
    }
  }

  // ---------- the couple, here and then gone ----------
  tally?.("the couple, here and then gone", cloud.asked());

  const [cx, , cz] = COUPLE;
  // At the rail, side by side, looking out. They are there until they leave for the car.
  person({
    x: cx,
    z: cz + 0.36,
    yaw: TO_RAIL,
    y: Y,
    height: 1.68,
    top: WHITE,
    bottom: WHITE,
    skin: SKIN[1] as RGB,
    hair: HAIR[1] as RGB,
    arms: [DOWN, LAP],
    n: share(0.012),
    gown: true,
    longHair: true,
    fx: FX.until,
  });
  person({
    x: cx,
    z: cz - 0.36,
    yaw: TO_RAIL,
    y: Y,
    height: 1.84,
    top: NAVY,
    bottom: NAVY,
    skin: SKIN[1] as RGB,
    hair: HAIR[0] as RGB,
    arms: [LAP, DOWN],
    n: share(0.009),
    fx: FX.until,
  });
  // Her flowers.
  const posy: Mat = { ...paint(ROSE, 0.95, 1.2), fx: FX.until };
  for (let i = 0; i < dots(90); i++)
    put(
      cx + 0.24 + (rnd() - 0.5) * 0.2,
      Y + 1.0 + (rnd() - 0.5) * 0.2,
      cz + 0.3 + (rnd() - 0.5) * 0.2,
      rnd() < 0.3 ? { ...paint(WHITE, 0.9, 1.2), fx: FX.until } : posy,
      GROUP.party,
      cx,
    );

  // ---------- the car ----------
  tally?.("the car", cloud.asked());

  // Everything about the car is given in its own frame: x to its left, y up from the road, z ahead.
  const ride = (x: number, y: number, z: number, mat: Mat) => put(x, y, z, mat, GROUP.party, x, MODE.car);
  const paintwork = paint(WHITE, 0.92, 1.12);
  const chrome = pencil(0.85, 0.7, 1);
  const tyre = paint(BLACK, 0.9, 1.1);
  const smooth = (t: number) => {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  };
  /** Half its width at `z`, and how high the body stands there: long and low, round at both ends. */
  const beam = (z: number) => 0.8 * (1 - Math.abs(z / 2) ** 3.4) ** (1 / 2.6);
  const deck = (z: number) =>
    z > 0.45
      ? lerp(0.74, 0.55, smooth((z - 0.45) / 1.5))
      : z < -0.95
        ? lerp(0.76, 0.5, smooth((-0.95 - z) / 1.05))
        : 0.74;
  const open = (x: number, y: number, z: number) => z > -0.95 && z < 0.42 && Math.abs(x) < beam(z) - 0.13 && y > 0.5;
  for (let i = 0; i < dots(4300); i++) {
    const z = (rnd() * 2 - 1) * 1.98;
    const a = rnd() * Math.PI;
    const x = beam(z) * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.55;
    const y = 0.2 + (deck(z) - 0.2) * Math.sin(a) ** 0.7;
    if (open(x, y, z)) continue;
    ride(x, y, z, paintwork);
  }
  // The line of its waist, the rim of the cockpit, the doors.
  for (let i = 0; i < dots(700); i++) {
    const z = (rnd() * 2 - 1) * 1.98;
    // Along its side at the waist, and along the top of each wing.
    if (rnd() < 0.6) ride((rnd() < 0.5 ? -1 : 1) * beam(z), 0.56 + (deck(z) - 0.56) * 0.35, z, chrome);
    else ride((rnd() < 0.5 ? -1 : 1) * beam(z) * 0.86, deck(z) + 0.005, z, pencil(0.55, 0.4, 1));
  }
  for (let i = 0; i < dots(300); i++) {
    const t = rnd();
    const s = rnd() < 0.5 ? -1 : 1;
    if (rnd() < 0.7) {
      const z = lerp(-0.95, 0.42, t);
      ride(s * (beam(z) - 0.13), 0.75, z, chrome);
    } else ride(s * (0.67 * (rnd() * 2 - 1)), 0.75, rnd() < 0.5 ? -0.95 : 0.42, chrome);
  }
  for (const z of [-0.72, 0.34])
    for (let i = 0; i < dots(40); i++)
      for (const s of [-1, 1]) ride(s * beam(z), lerp(0.26, 0.72, rnd()), z, pencil(0.5));
  // The low screen, raked back.
  for (let i = 0; i < dots(260); i++) {
    const a = rnd() * Math.PI;
    const edge = rnd() < 0.55;
    const up = edge ? Math.sin(a) ** 0.45 : rnd() * Math.sin(a) ** 0.45;
    ride(
      0.66 * Math.cos(a),
      0.75 + 0.33 * up,
      0.56 - 0.13 * up,
      edge ? chrome : { ...paint([150, 180, 190], 0.3), size: 1 },
    );
  }
  // Two seats in red leather, and the wheel.
  const leather = paint(LEATHER, 0.9, 1.1);
  for (const s of [-0.36, 0.36]) {
    for (let i = 0; i < dots(190); i++)
      ride(s + (rnd() - 0.5) * 0.46, lerp(0.34, 0.9, rnd() ** 0.8), -0.6 - rnd() * 0.1, leather);
    for (let i = 0; i < dots(70); i++) ride(s + (rnd() - 0.5) * 0.46, 0.34, lerp(-0.6, -0.14, rnd()), leather);
  }
  for (let i = 0; i < dots(60); i++) {
    const a = rnd() * TAU;
    ride(0.36 + Math.cos(a) * 0.17, 0.76 + Math.sin(a) * 0.15, 0.2 - Math.sin(a) * 0.05, pencil(0.9));
  }
  // Wheels: a tyre, a bright hub, and the arch over it.
  for (const z of [-1.22, 1.22])
    for (const s of [-1, 1]) {
      for (let i = 0; i < dots(230); i++) {
        const a = rnd() * TAU;
        const r = rnd() < 0.75 ? 0.3 + rnd() * 0.02 : 0.17 * Math.sqrt(rnd());
        ride(s * (0.74 + rnd() * 0.1), 0.32 + Math.sin(a) * r, z + Math.cos(a) * r, r > 0.25 ? tyre : chrome);
      }
      for (let i = 0; i < dots(46); i++) {
        const a = rnd() * Math.PI;
        ride(s * (beam(z) + 0.005), 0.32 + Math.sin(a) * 0.4, z + Math.cos(a) * 0.4, pencil(0.6));
      }
    }
  // Lamps and bumpers.
  for (const s of [-0.5, 0.5]) {
    for (let i = 0; i < dots(34); i++) {
      const a = rnd() * TAU;
      ride(s + Math.cos(a) * 0.1, 0.56 + Math.sin(a) * 0.1, 1.8 + (0.1 - Math.abs(Math.cos(a)) * 0.04), chrome);
    }
    ride(s, 0.56, 1.86, bulb);
    for (let i = 0; i < dots(8); i++) ride(s + (rnd() - 0.5) * 0.08, 0.5 + rnd() * 0.06, -1.9, paint(RED, 0.95, 1.2));
  }
  for (const z of [-2.02, 2.0])
    for (let i = 0; i < dots(90); i++) {
      const x = (rnd() * 2 - 1) * 0.72;
      ride(x, 0.3, z - Math.sign(z) * 0.3 * (x / 0.8) ** 2, chrome);
    }
  // Its shadow on the ground, to sit it down.
  for (let i = 0; i < dots(220); i++) {
    const a = rnd() * TAU;
    const q = Math.sqrt(rnd());
    ride(Math.cos(a) * q * 0.8, 0.02, Math.sin(a) * q * 1.95, pencil(0.28, 0.2, 1));
  }

  // The two of them in it, once they have left the rail: he drives, she has an arm in the air.
  person({
    x: 0.36,
    z: -0.32,
    yaw: 0,
    y: 0.02,
    seat: 0.34,
    height: 1.84,
    top: NAVY,
    bottom: NAVY,
    skin: SKIN[1] as RGB,
    hair: HAIR[0] as RGB,
    arms: [WHEEL, WHEEL],
    n: share(0.0075),
    mode: MODE.car,
    fx: FX.after,
  });
  person({
    x: -0.36,
    z: -0.32,
    yaw: 0,
    y: 0.02,
    seat: 0.34,
    height: 1.68,
    top: WHITE,
    bottom: WHITE,
    skin: SKIN[1] as RGB,
    hair: HAIR[1] as RGB,
    arms: [HIGH, LAP],
    n: share(0.0085),
    dress: true,
    longHair: true,
    mode: MODE.car,
    fx: FX.after,
  });

  // ---------- the guests, in their rows ----------
  tally?.("the guests, in their rows", cloud.asked());

  const SUITS: RGB[] = [BLACK, NAVY, [74, 82, 92], [92, 78, 66]];
  /**
   * The seats of one row, as their places along the aisle's line. The camera
   * comes down the aisle just over their heads, so those beside it are drawn
   * the finest, and those at the ends of a row with the fewest dots.
   */
  const FINER = [2.1, 1.45, 0.95, 0.75, 0.62, 0.58, 0.55];
  const seats = [...Array(ROWS.side).keys()].flatMap((k) => {
    const out = ROWS.aisle + (k + 0.5) * ROWS.seat;
    return [
      { z: AISLE + out, finer: FINER[k] ?? 0.55 },
      { z: AISLE - out, finer: FINER[k] ?? 0.55 },
    ];
  });
  const rows = [
    ...[...Array(ROWS.count).keys()].map((r) => ({
      x: ROWS.first - r * ROWS.pitch,
      y: Y,
      n: r < 8 ? 0.00074 : 0.00043,
    })),
    // A couple of rows more over the path, on the lawn.
    ...ROWS.lawn.map((x) => ({ x, y: Y, n: 0.00036 })),
  ];
  for (const row of rows)
    for (const { z, finer } of seats) {
      // A few seats are empty, more of them at the back.
      if (rnd() < (row.x > 8 ? 0.03 : 0.1)) continue;
      const x = row.x + (rnd() - 0.5) * 0.06;
      const man = rnd() < 0.5;
      guest(x, z + (rnd() - 0.5) * 0.05, TO_RAIL + (rnd() - 0.5) * 0.2, share(row.n * finer), {
        y: row.y,
        seat: 0.47,
        arms: [LAP, LAP],
        ...(man ? { dress: false, longHair: false, top: pick(SUITS), bottom: pick(SUITS) } : {}),
      });
    }
  for (const row of rows) for (const { z } of seats) chair(row.x, z, row.y, TO_RAIL);
  // The aisle: a runner of petals down it.
  for (let i = 0; i < dots(700); i++) {
    const x = lerp(ROWS.first - ROWS.count * ROWS.pitch, cx - 1.2, rnd());
    const side = rnd() < 0.5 ? -1 : 1;
    dot(
      x,
      Y + 0.02,
      AISLE + side * (ROWS.aisle - 0.22 + (rnd() - 0.5) * 0.24),
      paint(rnd() < 0.6 ? ROSE : WHITE, 0.85, 1.05),
    );
  }

  // ---------- the alley ----------
  tally?.("the alley", cloud.asked());

  const A = ALLEY;
  const mid = (A.x0 + A.x1) / 2;
  // The house's wall down its left, with three windows behind brown shutters and a low stone shelf of pots.
  const windows = [-14.4, -19.2, -24];
  const inShutters = (z: number, y: number) => y > 0.95 && y < 2.85 && windows.some((w) => Math.abs(z - w) < 0.62);
  stone([A.x0, A.from], [A.x0, A.to], 0, A.top, (s, y) => !inShutters(A.from - s, y), 58, pencil(0.52, 0.4, 1.05));
  for (const y of [0, A.top]) seg([A.x0, y, A.from], [A.x0, y, A.to], ink, 30);
  for (const w of windows) {
    for (const s of [-0.33, 0.33]) {
      patch([A.x0 + 0.04, 0.95, w + s - 0.27], [0, 0, 0.54], [0, 1.9, 0], 420, shutter, { rows: 15 });
      for (const z of [w + s - 0.27, w + s + 0.27]) seg([A.x0 + 0.04, 0.95, z], [A.x0 + 0.04, 2.85, z], soft, 26);
    }
    seg([A.x0 + 0.04, 2.85, w - 0.6], [A.x0 + 0.04, 2.85, w + 0.6], soft, 26);
  }
  crate(A.x0, A.x0 + 0.42, 0, 0.78, A.to + 1.6, A.from - 4.2, soft, stoneWash, 14, 36);
  for (let z = A.from - 4.8; z > A.to + 2; z -= 1.15) {
    const pot = rnd() < 0.5;
    disc(A.x0 + 0.21, 0.8, z, 0.11, dots(16), soft);
    ball(A.x0 + 0.21, pot ? 1.02 : 1.1, z, [0.17, pot ? 0.2 : 0.3, 0.17], dots(pot ? 60 : 90), sprig);
  }
  // Its floor: a runner of grey boards between pale borders.
  patch([mid - 0.8, 0, A.to], [1.6, 0, 0], [0, 0, A.from - A.to], 46, pencil(0.34, 0.2, 0.95), {
    rows: Math.round((A.from - A.to) / 0.3),
  });
  for (const x of [mid - 0.8, mid + 0.8]) seg([x, 0, A.to], [x, 0, A.from], soft, 22);
  for (const x of [A.x0, A.x1]) seg([x, 0, A.to], [x, 0, A.from], ink, 20);
  // Down its right, white pointed arches on square piers, open to the side lawn, with a low rail between.
  const bay = (A.from - A.to) / BAYS;
  for (let i = 0; i <= BAYS; i++) {
    const z = A.from - i * bay;
    crate(A.x1 - 0.2, A.x1 + 0.2, 0, 2.05, z - 0.22, z + 0.22, ink, plaster, 22, 30);
  }
  for (let i = 0; i < BAYS; i++) {
    const z = A.from - (i + 0.5) * bay;
    const half = bay / 2 - 0.22;
    arch([A.x1 - 0.2, z], [0, 1], 2.05, half, 0.95, ink, 44);
    arch([A.x1 + 0.2, z], [0, 1], 2.05, half, 0.95, soft, 22);
    // The wall over the arch, up to the ceiling.
    patch([A.x1, 2.05, z - half - 0.22], [0, 0, bay], [0, A.top - 2.05, 0], 60, plaster, {
      keep: (_x, y, zz) => Math.abs(zz - z) > archWidth(half, 0.95, y - 2.05),
    });
    fence([A.x1, 0, z - half], [A.x1, 0, z + half], 0.9);
    // A strip of light along the foot of it.
    for (let k = 0; k < dots(26); k++) dot(A.x1 - 0.24, 0.05, z + (rnd() - 0.5) * 2 * half, strip);
  }
  // The ceiling, and the lamps that hang from it.
  patch([A.x0, A.top, A.to], [A.x1 - A.x0, 0, 0], [0, 0, A.from - A.to], 12, plaster);
  seg([A.x1, A.top, A.to], [A.x1, A.top, A.from], ink, 30);
  for (const z of LAMPS) {
    seg([mid, A.top, z], [mid, 2.72, z], soft, 26);
    for (let k = 0; k < dots(14); k++) {
      const a = rnd() * TAU;
      dot(mid + Math.cos(a) * 0.1, 2.62 + rnd() * 0.12, z + Math.sin(a) * 0.1, halo);
    }
    lamp(mid, 2.6, z);
  }
  // The ends: the door it is come in by, and the square of daylight it leads to.
  for (const z of [A.from, A.to]) {
    seg([A.x0, 0, z], [A.x0, A.top, z], ink, 22);
    seg([A.x1, 0, z], [A.x1, A.top, z], ink, 22);
    seg([A.x0, z === A.to ? 3.05 : A.top, z], [A.x1, z === A.to ? 3.05 : A.top, z], ink, 22);
  }
  patch([A.x0, 3.05, A.to], [A.x1 - A.x0, 0, 0], [0, A.top - 3.05, 0], 40, plaster);

  // The bare room it starts from, behind the door in the back of the pergola: plain walls, the runner
  // of boards on through it, a lamp, and the door's leaf standing open against the wall.
  const ROOM = { from: DOORWAY.z - 0.1, to: A.from };
  for (const x of [A.x0, A.x1]) {
    patch([x, 0, ROOM.to], [0, 0, ROOM.from - ROOM.to], [0, A.top, 0], 38, plaster);
    for (const y of [0, A.top]) seg([x, y, ROOM.from], [x, y, ROOM.to], y ? soft : ink, 22);
  }
  patch([mid - 0.8, 0, ROOM.to], [1.6, 0, 0], [0, 0, ROOM.from - ROOM.to], 46, pencil(0.34, 0.2, 0.95), {
    rows: Math.round((ROOM.from - ROOM.to) / 0.3),
  });
  for (const x of [mid - 0.8, mid + 0.8]) seg([x, 0, ROOM.to], [x, 0, ROOM.from], soft, 22);
  patch([A.x0, A.top, ROOM.to], [A.x1 - A.x0, 0, 0], [0, 0, ROOM.from - ROOM.to], 12, plaster);
  patch(
    [DOORWAY.x1 - 0.04, 0, ROOM.from + 0.02],
    [0, 0, -1.3],
    [0, DOORWAY.top - 0.08, 0],
    150,
    paint([184, 110, 62], 0.85),
    {
      rows: 14,
    },
  );
  seg([mid, A.top, ROOM.from - 1.9], [mid, 2.72, ROOM.from - 1.9], soft, 26);
  lamp(mid, 2.6, ROOM.from - 1.9);

  // The lawn beside it, shut in by a hedge.
  const SIDE = { x1: 17, z0: A.from + 1.5, z1: A.to };
  patch(
    [A.x1 + 0.3, 0, SIDE.z1],
    [SIDE.x1 - A.x1 - 0.3, 0, 0],
    [0, 0, SIDE.z0 - SIDE.z1],
    5,
    dab([122, 152, 78], 0.42, 8),
  );
  hedge([SIDE.x1, SIDE.z1 - 3], [SIDE.x1, SIDE.z0], 0, 2.6, 0.8, 60);
  hedge([A.x1 + 0.4, SIDE.z0], [SIDE.x1, SIDE.z0], 0, 2.6, 0.8, 60);
  for (const [x, z] of [
    [13.2, -22.5],
    [14.5, -22.9],
  ] as const) {
    crate(x - 0.3, x + 0.3, 0.12, 0.34, z - 0.95, z + 0.95, soft, paint(RED, 0.8), 16, 60);
  }

  // ---------- the lit steps, and the gate at their top ----------
  tally?.("the lit steps, and the gate at their top", cloud.asked());

  const S = STEPS;
  const edges = TREADS;
  let below = 0;
  for (const edge of edges) {
    seg([A.x0, edge.y, edge.z], [A.x1, edge.y, edge.z], soft, 22);
    seg([A.x0, below, edge.z], [A.x0, edge.y, edge.z], soft, 14);
    // A line of light under each one's lip.
    for (let k = 0; k < dots(56); k++) dot(lerp(A.x0 + 0.1, A.x1 - 0.1, rnd()), edge.y - 0.035, edge.z + 0.02, strip);
    patch([A.x0, edge.y, edge.z], [A.x1 - A.x0, 0, 0], [0, 0, -0.33], 20, pencil(0.2, 0.12, 0.95));
    below = edge.y;
  }
  patch([A.x0, 0.667, S.from - 1.2], [A.x1 - A.x0, 0, 0], [0, 0, -1.7], 20, pencil(0.2, 0.12, 0.95));
  for (const x of [A.x0, A.x1]) {
    fence([x, 0, S.from - 0.1], [x, 0.667, S.from - 1.2], 0.95);
    fence([x, 0.667, S.from - 1.2], [x, 0.667, S.from - 2.9], 0.95);
    fence([x, 0.667, S.from - 2.9], [x, Y, S.to], 0.95);
  }
  // The gate, both leaves swung back onto the plaza.
  for (const [x, s] of [
    [A.x0, -1],
    [A.x1, 1],
  ] as const) {
    crate(x - 0.09, x + 0.09, Y, Y + 1.2, S.to - 0.09, S.to + 0.09, ink, plaster, 26, 60);
    fence([x, Y, S.to], [x + s * 0.5, Y, S.to - 1.5], 1.05);
  }
  lanterns(A.x1 + 1.3, Y, S.to - 0.6);

  // ---------- the sunken court, between the plaza and the house ----------
  tally?.("the sunken court, between the plaza and the house", cloud.asked());

  const COURT = { x0: PLAZA.x0, x1: A.x0, z0: S.from, z1: PLAZA.z0 + 0.4 };
  stone([COURT.x0, COURT.z1], [COURT.x1, COURT.z1], 0, Y, undefined, 16);
  hedge([COURT.x0 + 0.2, COURT.z1 - 0.25], [COURT.x1 - 0.2, COURT.z1 - 0.25], Y, 1.25, 0.7, 110);
  fence([COURT.x0, Y, COURT.z1 + 0.25], [COURT.x1, Y, COURT.z1 + 0.25], 1.05);
  patch([COURT.x0, 0, COURT.z0], [COURT.x1 - COURT.x0, 0, 0], [0, 0, COURT.z1 - COURT.z0], 6, pencil(0.2, 0.12, 0.95));

  // ---------- the plaza ----------
  tally?.("the plaza", cloud.asked());

  const P = PLAZA;
  // Its corner by the drive is cut off.
  const onPlaza = (x: number, z: number) =>
    !(x < P.x0 + 4.5 && z < P.z1 + 3.5 && x - P.x0 < (P.z1 + 3.5 - z) * (4.5 / 3.5));
  tiles(P.x0, P.x1, P.z1, P.z0, Y, 12, onPlaza);
  tiles(PATH.x0, PATH.x1, PATH.z1, PATH.z0, Y, 12);
  // The mosaic bands down each side of the path.
  for (const x of [PATH.x0 + 0.18, PATH.x1 - 0.18])
    for (let i = 0; i < dots(800); i++) {
      const z = lerp(PATH.z1, PATH.z0, rnd());
      dot(x + (rnd() - 0.5) * 0.12, Y + 0.01, z, Math.floor(z / 0.21) % 2 ? plaster : pencil(0.7, 0.5, 1));
    }

  // The big trees it stands under, each in a square of kerb.
  const TREES: [number, number, Tree][] = [
    [4.9, -36.5, { h: 17, r: 4.6, clear: 6.2, n: dots(3000), crown: "cedar", girth: 0.36 }],
    [11.5, -51.6, { h: 19, r: 6.2, clear: 6.6, n: dots(3800), crown: "cedar", girth: 0.42 }],
    [7.6, -55.2, { h: 14, r: 5.2, clear: 5.8, n: dots(2600), crown: "round", lean: [0.6, 0.4] }],
    [0.9, -57.2, { h: 13.5, r: 5, clear: 5.6, n: dots(2500), crown: "round", lean: [-0.5, 0.3] }],
    [19.3, -38.4, { h: 16, r: 4.4, clear: 6, n: dots(2500), crown: "cedar", girth: 0.34 }],
  ];
  for (const [x, z, shape] of TREES) {
    tree(x, Y, z, shape);
    crate(x - 0.75, x + 0.75, Y, Y + 0.08, z - 0.75, z + 0.75, soft, null, 20);
  }

  // The fountain against its wall, and the ivy behind it.
  const F = { x: 13, z: P.z1 + 2.6 };
  for (let i = 0; i < dots(900); i++) {
    // Its basin, lobed like a clover.
    const a = rnd() * TAU;
    const r = 2.3 * (0.84 + 0.16 * Math.cos(4 * a));
    const rim = rnd() < 0.6;
    dot(F.x + Math.cos(a) * r, Y + (rim ? 0.52 : rnd() * 0.52), F.z + Math.sin(a) * r * 0.86, rim ? ink : stoneWash);
  }
  for (let i = 0; i < dots(700); i++) {
    const a = rnd() * TAU;
    const q = Math.sqrt(rnd()) * 2.05;
    dot(F.x + Math.cos(a) * q, Y + 0.4, F.z + Math.sin(a) * q * 0.86, water);
  }
  tube([F.x, Y + 0.3, F.z], [F.x, Y + 1.15, F.z], 0.55, 0.55, dots(420), paint([170, 150, 120], 0.7), GROUP.party);
  disc(F.x, Y + 1.15, F.z, 0.56, dots(70), ink);
  for (let i = 0; i < dots(160); i++) {
    // Jets, each a little arc of water.
    const a = (Math.floor(rnd() * 8) / 8) * TAU;
    const t = rnd();
    dot(
      F.x + Math.cos(a) * (1.3 + 0.3 * t),
      Y + 0.4 + 1.1 * Math.sin(t * Math.PI),
      F.z + Math.sin(a) * (1.1 + 0.26 * t),
      water,
    );
  }
  stone([F.x - 3.2, P.z1 + 0.25], [F.x + 3.2, P.z1 + 0.25], Y, Y + 2.3, undefined, 26);
  for (const s of [-1, 1]) {
    crate(F.x + s * 3.2 - 0.3, F.x + s * 3.2 + 0.3, Y, Y + 2.7, P.z1 + 0.05, P.z1 + 0.6, ink, stoneWash, 18, 40);
    ball(F.x + s * 3.2, Y + 3.05, P.z1 + 0.32, [0.34, 0.36, 0.34], dots(160), sprig);
    // A carved cross on the wall each side.
    for (let i = 0; i < dots(70); i++) {
      const a = rnd() * TAU;
      const q = 0.34 * (0.55 + 0.45 * Math.abs(Math.cos(2 * a)));
      dot(F.x + s * 1.9 + Math.cos(a) * q, Y + 1.5 + Math.sin(a) * q, P.z1 + 0.27, soft);
    }
  }
  hedge([P.x0 + 6, P.z1 - 0.1], [P.x1, P.z1 - 0.1], Y, 4.2, 0.6, 30, dab([62, 92, 58], 0.72, 6));

  // The open side: a low wall and the white rail, two benches, a little iron arbour, and the view.
  const R = P.x1;
  crate(R - 0.1, R + 0.15, Y, Y + 0.45, P.z1, P.z0 - 0.3, soft, stoneWash, 14, 26);
  fence([R, Y + 0.45, P.z1], [R, Y + 0.45, P.z0 - 0.3], 0.6);
  for (const z of [-37.2, -53.2]) {
    crate(R - 0.95, R - 0.4, Y + 0.42, Y + 0.48, z - 1.1, z + 1.1, ink, plaster, 22, 50);
    for (const dz of [-1, 1]) seg([R - 0.7, Y, z + dz], [R - 0.7, Y + 0.45, z + dz], soft, 20);
  }
  crate(R - 3.2, R - 0.6, Y, Y + 2.5, P.z1 + 0.6, P.z1 + 3, soft, null, 14);

  // Along the house's side of it: a tall clipped hedge of conifers from the gate to the rail.
  for (let x = A.x1 + 2.4; x < R; x += 1.75) cone(x, Y, P.z0 + 0.2, 1.05, 5.4 + rnd() * 1.2, dots(380));

  // The awning's frame, with its roll of cloth and its dark red edge.
  const AW = { x0: 0, x1: 4.6, z0: -37.1, z1: -33.9, top: Y + 2.7 };
  for (const [x, z] of [
    [AW.x0, AW.z0],
    [AW.x1, AW.z0],
    [AW.x0, AW.z1],
    [AW.x1, AW.z1],
  ] as const)
    seg([x, Y, z], [x, AW.top, z], ink, 24);
  path(
    [
      [AW.x0, AW.top, AW.z0],
      [AW.x1, AW.top, AW.z0],
      [AW.x1, AW.top, AW.z1],
      [AW.x0, AW.top, AW.z1],
      [AW.x0, AW.top, AW.z0],
    ],
    ink,
    22,
  );
  patch([AW.x0, AW.top - 0.34, AW.z0], [AW.x1 - AW.x0, 0, 0], [0, 0.28, 0], 220, paint(MAROON, 0.85));
  patch([AW.x0, AW.top + 0.05, AW.z1], [AW.x1 - AW.x0, 0, 0], [0, 0.2, 0.3], 120, plaster);

  // ---------- the house, from the plaza ----------
  tally?.("the house, from the plaza", cloud.asked());

  const WALL = -27;
  const DOORS = { x0: PATH.x0, x1: PATH.x1, y: 4.8, front: -29.6, top: -31.5, foot: PATH.z0 };
  // The steps up to the front door, in the same tile.
  for (let i = 0; i < 14; i++) {
    const z = lerp(DOORS.foot, DOORS.top, i / 14);
    const y = Y + ((i + 1) * (DOORS.y - Y)) / 14;
    seg([DOORS.x0, y, z], [DOORS.x1, y, z], soft, 22);
    patch([DOORS.x0, y, z], [DOORS.x1 - DOORS.x0, 0, 0], [0, 0, (DOORS.top - DOORS.foot) / 14], 40, tile);
  }
  fence([DOORS.x1, Y, DOORS.foot], [DOORS.x1, DOORS.y, DOORS.top], 0.95);
  fence([DOORS.x1, DOORS.y, DOORS.top], [DOORS.x1, DOORS.y, WALL], 0.95);
  patch([DOORS.x0, DOORS.y, DOORS.top], [DOORS.x1 - DOORS.x0, 0, 0], [0, 0, WALL - DOORS.top], 30, tile);
  // Three white pointed arches in front of the door, and the door behind them.
  const each = (DOORS.x1 - DOORS.x0) / 3;
  for (let i = 0; i <= 3; i++) {
    const x = DOORS.x0 + i * each;
    crate(x - 0.11, x + 0.11, DOORS.y, DOORS.y + 2.05, DOORS.front - 0.11, DOORS.front + 0.11, ink, plaster, 26, 40);
  }
  for (let i = 0; i < 3; i++) {
    const x = DOORS.x0 + (i + 0.5) * each;
    arch([x, DOORS.front], [1, 0], DOORS.y + 2.05, each / 2 - 0.11, 0.7, ink, 34, 1.5);
    patch([x - each / 2, DOORS.y + 2.05, DOORS.front], [each, 0, 0], [0, 1.05, 0], 60, plaster, {
      keep: (xx, y) => Math.abs(xx - x) > archWidth(each / 2 - 0.11, 0.7, y - DOORS.y - 2.05, 1.5),
    });
  }
  patch([DOORS.x1 - 1.5, DOORS.y, WALL + 0.02], [1.1, 0, 0], [0, 2.2, 0], 200, shutter, { rows: 6 });
  // The slab over the porch, the balcony on it, and the gable above, boarded in wood round a shuttered window.
  const SLAB = { x0: DOORS.x0 - 0.6, x1: DOORS.x1 + 0.9, y: DOORS.y + 3.15, z: DOORS.front - 0.7 };
  crate(SLAB.x0, SLAB.x1, SLAB.y, SLAB.y + 0.3, SLAB.z, WALL, ink, plaster, 22, 26);
  fence([SLAB.x0, SLAB.y + 0.3, SLAB.z + 0.1], [SLAB.x1, SLAB.y + 0.3, SLAB.z + 0.1], 0.85);
  const RIDGE: Vec3 = [(SLAB.x0 + SLAB.x1) / 2, 12.6, WALL];
  const timber: Mat = { day: [150, 96, 62], dayA: 0.8, night: [220, 160, 110], nightA: 0.85, size: 1.05, fx: FX.none };
  patch([SLAB.x0 - 1.2, SLAB.y + 0.3, WALL], [SLAB.x1 - SLAB.x0 + 2.4, 0, 0], [0, 4.1, 0], 46, timber, {
    rows: 26,
    keep: (x, y) =>
      y < 12.5 - (Math.abs(x - RIDGE[0]) * 4.2) / 4 &&
      !(y > SLAB.y + 0.9 && y < SLAB.y + 2.5 && Math.abs(x - RIDGE[0]) < 1.3),
  });
  patch([RIDGE[0] - 1.3, SLAB.y + 0.9, WALL - 0.02], [2.6, 0, 0], [0, 1.6, 0], 120, shutter, { rows: 12 });
  for (const s of [-1, 1]) {
    seg(RIDGE, [RIDGE[0] + s * 4.6, 7.9, WALL], ink, 28);
    seg([RIDGE[0], RIDGE[1] - 0.3, WALL], [RIDGE[0] + s * 4.4, 7.75, WALL], soft, 20);
    // The slope of tile running back from it.
    patch([RIDGE[0] + s * 4.6, 7.9, WALL], [-s * 4.6, RIDGE[1] - 7.9, 0], [0, 0, 9], 9, paint(ROOF, 0.7), { rows: 18 });
  }
  // The stone wall to its left, over the sunken court, with one shuttered window.
  const inWindow = (s: number, y: number) => y > 5 && y < 6.7 && s > 2.2 && s < 4.4;
  stone([DOORS.x1 + 0.9, WALL], [A.x0, WALL], 0.4, 8, (s, y) => !inWindow(s, y) && !(y < Y - 0.2 && s < 2));
  patch([DOORS.x1 + 3.1, 5, WALL - 0.02], [2.2, 0, 0], [0, 1.7, 0], 110, shutter, { rows: 12 });
  seg([DOORS.x1 + 0.9, 8, WALL], [A.x0 + 0.4, 8, WALL], ink, 24);
  patch([DOORS.x1 + 0.9, 8, WALL], [A.x0 - DOORS.x1 - 0.5, 0, 0], [0, 2.2, 4.2], 9, paint(ROOF, 0.7), { rows: 9 });
  // The wing to its right: lower, its gable to the garden, a big round-headed window behind an iron grille, an awning over it.
  const WING = { x0: -14, x1: DOORS.x0 - 0.6, z: -33, eave: 7.3, ridge: 9.4 };
  const wide = WING.x1 - WING.x0;
  const light = { cx: wide / 2, a: 1.45, sill: Y + 1.1, jamb: Y + 2.3 };
  const inLight = (s: number, y: number) =>
    y > light.sill &&
    Math.abs(s - light.cx) < (y < light.jamb ? light.a : Math.sqrt(Math.max(0, light.a ** 2 - (y - light.jamb) ** 2)));
  stone([WING.x1, WING.z], [WING.x0, WING.z], Y, WING.eave, (s, y) => !inLight(s, y));
  for (let i = 0; i < dots(520); i++) {
    // The grille: upright bars, and the hoop of the arch.
    const hoop = rnd() < 0.35;
    const a = rnd() * Math.PI;
    const s = hoop
      ? light.cx + Math.cos(a) * light.a
      : light.cx + ((Math.floor(rnd() * 12) + 0.5) / 12 - 0.5) * 2 * light.a;
    const y = hoop ? light.jamb + Math.sin(a) * light.a : lerp(light.sill, light.jamb + light.a, rnd());
    if (!hoop && !inLight(s, y)) continue;
    dot(WING.x1 - s, y, WING.z - 0.03, pencil(0.8, 0.6, 0.95));
  }
  for (const s of [-1, 1])
    seg([WING.x1 - wide / 2, WING.ridge, WING.z], [WING.x1 - wide / 2 + (s * wide) / 2, WING.eave, WING.z], ink, 26);
  patch([WING.x1 - light.cx - 1.9, light.jamb + light.a + 0.25, WING.z], [3.8, 0, 0], [0, -0.3, -1.3], 90, plaster);
  stone([WING.x1, WING.z], [WING.x1, WALL], Y, WING.eave - 0.4, undefined, 18);
  // The chimney behind it, stepped at the top.
  for (let i = 0; i < 4; i++)
    crate(
      -12.6 + i * 0.12,
      -11.6 - i * 0.12,
      8.2 + i * 0.75,
      8.95 + i * 0.75,
      -30.6 + i * 0.1,
      -29.8 - i * 0.1,
      soft,
      stoneWash,
      16,
      30,
    );
  // The garden wall that runs out from it along the path, with shrubs at its foot, a lamp, and a tree in a pot.
  const GARDEN_WALL = { x: PATH.x0 - 0.3, to: -41.5 };
  stone([GARDEN_WALL.x, WING.z], [GARDEN_WALL.x, GARDEN_WALL.to], Y, Y + 3, undefined, 22);
  seg([GARDEN_WALL.x, Y + 3, WING.z], [GARDEN_WALL.x, Y + 3, GARDEN_WALL.to], ink, 22);
  for (let z = WING.z - 1; z > GARDEN_WALL.to; z -= 1.5)
    ball(
      GARDEN_WALL.x + 0.5,
      Y + 0.6 + rnd() * 0.5,
      z,
      [0.5, 0.7 + rnd() * 0.5, 0.6],
      dots(190),
      rnd() < 0.5 ? leaf : conifer,
    );
  lanterns(PATH.x0 + 0.1, Y, -42.6);
  crate(PATH.x0 - 0.1, PATH.x0 + 0.5, Y, Y + 0.55, -44.3, -43.7, soft, paint(TERRACOTTA, 0.8), 20, 80);
  ball(PATH.x0 + 0.2, Y + 2.1, -44, [0.7, 0.9, 0.7], dots(200), green);
  seg([PATH.x0 + 0.2, Y + 0.55, -44], [PATH.x0 + 0.2, Y + 1.5, -44], soft, 20);

  // ---------- the lawn ----------
  tally?.("the lawn", cloud.asked());

  const LAWN = { x0: -30, x1: PATH.x0 - 0.3, z0: -24, z1: -88 };
  for (let i = 0; i < dots(2600); i++) {
    const x = lerp(LAWN.x0, LAWN.x1, rnd());
    const z = lerp(LAWN.z1, LAWN.z0, rnd());
    // Not where the house and the drive are.
    if ((z > WING.z && x > WING.x0) || (z < DRIVE.from && x > DRIVE.x0 - 0.3)) continue;
    dot(x, Y + rnd() * 0.07, z, pick(GRASS));
  }
  // A border of flowers along its edge, where the path runs beside it.
  for (let i = 0; i < dots((GARDEN_WALL.to - DRIVE.from) * 14); i++) {
    const z = lerp(DRIVE.from, GARDEN_WALL.to, rnd());
    dot(LAWN.x1 - rnd() * 0.55, Y + 0.08 + rnd() * 0.22, z, rnd() < 0.3 ? leaf : petal(z / 2.4));
  }
  // Stepping stones across it, two lines of them.
  for (const [a, b] of [
    [
      [-6.5, -47],
      [-16.5, -37],
    ],
    [
      [-6.5, -55],
      [-25, -43],
    ],
  ] as [XZ, XZ][])
    for (let k = 0; k < 14; k++) {
      const t = k / 13;
      const x = lerp(a[0], b[0], t);
      const z = lerp(a[1], b[1], t) + Math.sin(t * 3) * 1.2;
      crate(x - 0.22, x + 0.22, Y + 0.02, Y + 0.03, z - 0.22, z + 0.22, faint, plaster, 14, 60);
    }
  // A tree clipped to a ball, a few shrubs, lamps, and the hedge along its far side with the valley beyond.
  tube([-22.5, Y, -50.5], [-22.2, Y + 2, -50.4], 0.14, 0.1, dots(90), bark, GROUP.party);
  ball(-22.2, Y + 3.4, -50.4, [1.9, 1.7, 1.9], dots(1000), conifer);
  for (const [x, z, r] of [
    [-17.5, -57, 1.1],
    [-26, -40, 1.2],
    [-12, -72, 0.9],
    [-24, -66, 1.3],
  ] as const)
    ball(x, Y + r * 0.8, z, [r, r * 0.9, r], dots(360), rnd() < 0.5 ? leaf : green);
  lanterns(-9.5, Y, -56.5);
  hedge([LAWN.x0, LAWN.z0], [LAWN.x0, LAWN.z1], Y, 1.6, 1, 34);

  // ---------- the drive ----------
  tally?.("the drive", cloud.asked());

  const D = DRIVE;
  const I = D.island;
  // Concrete, scored across every few metres, between stone kerbs.
  for (let i = 0; i < dots(1900); i++) {
    const z = lerp(D.gate, D.from, rnd());
    const x = lerp(D.x0, D.x1, rnd());
    if (x > I.x0 && x < I.x1 && z > I.to && z < I.from) continue;
    dot(x, driveY(z) + 0.01, z, concrete);
  }
  for (let z = D.from - 4; z > D.gate; z -= 5.6) seg([D.x0, driveY(z), z], [D.x1, driveY(z), z], faint, 12);
  for (const x of [D.x0, D.x1]) {
    const from = x === D.x1 ? -84 : D.from;
    seg([x, driveY(from) + 0.12, from], [x, driveY(D.gate) + 0.12, D.gate], ink, 18);
    seg([x, driveY(from), from], [x, driveY(D.gate), D.gate], soft, 12);
  }
  // The island down its middle: a kerb round it, flowers at its nose, shrubs and leaning trees along it.
  const nose = (z: number) => {
    const half = (I.x1 - I.x0) / 2;
    const end = Math.min(z - I.to, I.from - z);
    return end > half ? half : Math.sqrt(Math.max(0, half * half - (half - end) ** 2));
  };
  const islandX = (I.x0 + I.x1) / 2;
  for (let i = 0; i < dots(1600); i++) {
    const z = lerp(I.to, I.from, rnd());
    const w = nose(z);
    const s = rnd() < 0.5 ? -1 : 1;
    dot(islandX + s * w, driveY(z) + (rnd() < 0.5 ? 0.14 : rnd() * 0.14), z, rnd() < 0.6 ? ink : soft);
  }
  for (let i = 0; i < dots(3200); i++) {
    const z = lerp(I.to, I.from, rnd());
    const x = islandX + (rnd() * 2 - 1) * nose(z) * 0.9;
    const front = z < I.to + 7;
    const bloom = rnd() < (front ? 0.75 : 0.45);
    dot(
      x,
      driveY(z) + 0.16 + rnd() ** 1.6 * (bloom ? 0.3 : 0.9),
      z,
      bloom ? petal(z / 3.1) : rnd() < 0.5 ? leaf : green,
    );
  }
  for (const [z, lean] of [
    [-72, 0.8],
    [-86, -1.1],
    [-99, 0.9],
    [-112, -0.7],
    [-124.5, 1.2],
  ] as const)
    tree(islandX, driveY(z), z, {
      h: 11.5,
      r: 4.2,
      clear: 5.4,
      n: dots(1300),
      crown: "round",
      lean: [lean, lean * 0.6],
      girth: 0.2,
    });
  // Lawn and clipped cones along one side, with a tall hedge behind; big trees and lamps along the other.
  for (let i = 0; i < dots(900); i++) {
    const z = lerp(D.gate + 6, LAWN.z1, rnd());
    // A bed along the kerb, and grass behind it.
    if (rnd() < 0.3) dot(D.x0 - 0.3 - rnd() * 0.6, driveY(z) + 0.08 + rnd() * 0.22, z, petal(z / 2.7 + 1));
    else dot(lerp(-18, D.x0 - 0.9, rnd()), driveY(z) + rnd() * 0.07, z, pick(GRASS));
  }
  hedge([-18.5, D.gate + 4], [-18.5, LAWN.z1], 3.4, 3.6, 1.2, 14, conifer);
  for (const z of [-92, -103, -114.5, -126]) cone(-13.2, driveY(z), z, 1.2, 3.6, dots(450));
  for (const [x, z, lean] of [
    [-14.5, -97, 0.8],
    [-15, -121, -0.6],
    [1.2, -92, -0.9],
    [2.2, -106, 0.7],
    [1, -119, -0.5],
    [-15.5, -134, 0.5],
  ] as const)
    tree(x, driveY(z), z, { h: 15, r: 5.6, clear: 6, n: dots(1500), crown: "round", lean: [lean, 0.5], girth: 0.26 });
  for (const z of [-88, -110, -131]) lanterns(D.x1 + 0.8, driveY(z), z);
  for (let z = D.from - 6; z > D.gate + 4; z -= 7.5)
    for (const x of [D.x0 - 0.35, D.x1 + 0.35]) {
      if (x > 0 && z > -84) continue;
      tube([x, driveY(z), z], [x, driveY(z) + 0.75, z], 0.07, 0.07, dots(36), pencil(0.7, 0.5, 1), where(x, 0, z));
    }
  for (let i = 0; i < dots(800); i++) {
    // Beds under the trees, on the circle's side.
    const z = lerp(D.gate + 5, -85, rnd());
    // A bed along the kerb here too, and green behind it.
    if (rnd() < 0.4) dot(D.x1 + 0.3 + rnd() * 0.6, driveY(z) + 0.08 + rnd() * 0.22, z, petal(z / 2.7 + 2));
    else dot(lerp(D.x1 + 0.9, 6, rnd()), driveY(z) + rnd() * 0.5, z, rnd() < 0.5 ? leaf : green);
  }

  // The turning circle: paving round an island of tall trees, an iron fence beyond it.
  const C = CIRCLE;
  for (let i = 0; i < dots(1500); i++) {
    const a = rnd() * TAU;
    const q = Math.sqrt(lerp(C.island ** 2, C.out ** 2, rnd()));
    dot(C.x + Math.cos(a) * q, Y + 0.01, C.z + Math.sin(a) * q, concrete);
  }
  // Where the path, the circle and the drive meet.
  for (let i = 0; i < dots(600); i++) {
    const x = lerp(D.x0, 4, rnd());
    const z = lerp(-66, D.from, rnd());
    dot(x, Y + 0.01, z, concrete);
  }
  for (let i = 0; i < dots(300); i++) dot(lerp(D.x1, 3.5, rnd()), Y + 0.01, lerp(-91, -81, rnd()), concrete);
  for (const [r, mat, per] of [
    [C.island, ink, 26],
    [C.out, soft, 16],
  ] as const)
    for (let i = 0; i < dots(TAU * r * per); i++) {
      const a = rnd() * TAU;
      const x = C.x + Math.cos(a) * r;
      const z = C.z + Math.sin(a) * r;
      // Open where it joins the drive.
      if (r === C.out && x < D.x1 + 2.5) continue;
      dot(x, Y + (rnd() < 0.5 ? 0.13 : rnd() * 0.13), z, mat);
    }
  for (let i = 0; i < dots(1200); i++) {
    const a = rnd() * TAU;
    const q = Math.sqrt(rnd()) * (C.island - 0.3);
    const edge = q > C.island - 1.6;
    dot(
      C.x + Math.cos(a) * q,
      Y + 0.14 + (edge ? rnd() * 0.2 : rnd() ** 1.5 * 1.1),
      C.z + Math.sin(a) * q,
      // Round its rim, a bed of flowers, in a run of each colour.
      edge && rnd() < 0.8 ? petal((a / TAU) * 12) : rnd() < 0.5 ? green : leaf,
    );
  }
  for (const [dx, dz, lean] of [
    [-1.2, 0.6, -0.6],
    [0.5, -0.9, 0.5],
    [1.6, 1.1, 0.9],
    [-0.4, 1.8, -0.3],
  ] as const)
    tree(C.x + dx, Y, C.z + dz, {
      h: 16,
      r: 4.4,
      clear: 6.5,
      n: dots(1300),
      crown: "round",
      lean: [lean, dz * 0.4],
      girth: 0.2,
    });
  for (let i = 0; i < dots(600); i++) {
    const a = lerp(-0.2, Math.PI * 0.9, rnd()) - Math.PI / 2;
    const post = rnd() < 0.6;
    const ang = post ? Math.round(a * 26) / 26 : a;
    dot(
      C.x + Math.cos(ang) * 11.6,
      Y + (post ? rnd() * 1.1 : rnd() < 0.5 ? 1.1 : 0.15),
      C.z + Math.sin(ang) * 11.6,
      pencil(0.7, 0.5, 0.95),
    );
  }

  // ---------- the gate, and the road outside ----------
  tally?.("the gate, and the road outside", cloud.asked());

  const G = GATE;
  const gz = D.gate;
  // Two tall white leaves, swung in, between stone posts; a wall of rock and ivy either side.
  for (const s of [-1, 1]) {
    const x = G.x + s * G.half;
    crate(x - 0.4 + s * 0.4, x + 0.4 + s * 0.4, G.top, G.top + 2.7, gz - 0.4, gz + 0.4, ink, stoneWash, 18, 40);
    // Each leaf stands part open, turned in from its post, so that its white face is seen from the road.
    const swing: XZ = [-s * G.half * 0.5, G.half * 0.866];
    const on = (t: number, y: number): Vec3 => [x + swing[0] * t, G.top + y, gz + swing[1] * t];
    patch(on(0, 0.15), [swing[0], 0, swing[1]], [0, 2.1, 0], 150, { ...plaster, dayA: 0.6 }, { rows: 16 });
    for (let k = 1; k < 6; k++) seg(on(k / 6, 0.15), on(k / 6, 2.25), faint, 16);
    path([on(0, 0.15), on(0, 2.25), on(1, 2.25), on(1, 0.15), on(0, 0.15)], ink, 24);
    // The spikes along its top.
    for (let i = 0; i < dots(120); i++) {
      const p = on((Math.floor(rnd() * 16) + 0.5) / 16, 2.25 + rnd() * 0.42);
      dot(p[0], p[1], p[2], soft);
    }
    const near = x + s * 9;
    const end = x + s * 22;
    stone([x + s * 0.8, gz], [near, gz], G.top, G.top + 2.6, undefined, 44, pencil(0.5, 0.36, 1.05));
    stone([near, gz], [end, gz], G.top, G.top + 2.6, undefined, 16);
    seg([x + s * 0.8, G.top + 2.6, gz], [end, G.top + 2.6, gz], ink, 20);
    hedge([x + s * 0.8, gz - 0.3], [near, gz - 0.3], G.top + 1.3, 2, 0.7, 120, dab([62, 92, 58], 0.76, 6));
    hedge([near, gz - 0.3], [end, gz - 0.3], G.top + 1.3, 2, 0.7, 40, dab([62, 92, 58], 0.72, 6));
  }
  // The frame the cars stand under, just inside.
  crate(D.x1 + 1, D.x1 + 6, driveY(-131), driveY(-131) + 2.4, -134, -128, soft, null, 14);
  // Tall conifers either side of the way in.
  for (const [x, z, h] of [
    [1.5, -137, 11],
    [-13.5, -138, 13],
    [5.5, -141.5, 14],
    [-17, -142.6, 12],
  ] as const)
    cone(x, G.top, z, 2.2, h, dots(800));
  // The road: its edges, a broken line down its middle, and what stands on its far side.
  const RD = ROAD;
  for (let i = 0; i < dots(1800); i++) {
    const x = lerp(-100, 30, rnd());
    const bend = x < -52 ? ((-52 - x) / 48) ** 2 * 44 : 0;
    const across = rnd();
    const line = across < 0.34 ? 0 : across < 0.68 ? 1 : 0.5;
    if (line === 0.5 && Math.floor(x / 2.4) % 2) continue;
    dot(x, roadY(x) + 0.01, lerp(RD.z0, RD.z1, line) - bend, line === 0.5 ? plaster : ink);
  }
  // A low stone wall along its far side, the hill rising behind it.
  for (let i = 0; i < dots(1500); i++) {
    const x = lerp(-100, 30, rnd());
    const bend = x < -52 ? ((-52 - x) / 48) ** 2 * 44 : 0;
    const top = rnd() < 0.35;
    dot(
      x,
      roadY(x) + (top ? 1.1 : Math.floor(rnd() * 3) * 0.36 + (rnd() < 0.3 ? rnd() * 0.36 : 0)),
      RD.z1 - 0.9 - bend,
      top ? ink : mortar,
    );
  }
  for (let i = 0; i < dots(900); i++) {
    const x = lerp(-100, 30, rnd());
    const bend = x < -52 ? ((-52 - x) / 48) ** 2 * 44 : 0;
    dot(x, roadY(x) + 0.01, lerp(RD.z0, RD.z1, rnd()) - bend, paint([120, 116, 112], 0.3));
  }
  for (let x = -96; x < 28; x += 6.5) {
    const bend = x < -52 ? ((-52 - x) / 48) ** 2 * 44 : 0;
    cone(x + rnd() * 2, roadY(x), RD.z1 - 3.4 - bend - rnd() * 2, 1.7, 8 + rnd() * 5, dots(150));
  }

  // ---------- a few guests still on their way in, until it starts ----------
  tally?.("a few guests still on their way in, until it starts", cloud.asked());

  for (const [x, z] of [
    [-8.3, -132],
    [-9.1, -131.4],
    [-8.5, -112],
    [-8, -96.5],
    [-8.9, -96],
    [-8.4, -76],
  ] as const)
    guest(x, z, (rnd() - 0.5) * 0.3, share(0.0016), { y: driveY(z), arms: [DOWN, DOWN], fx: FX.until });

  // ---------- the view from the rail ----------
  tally?.("the view from the rail", cloud.asked());

  // The tops of the trees below it, and the far side of the valley.
  for (let i = 0; i < dots(1500); i++) {
    const x = R + 3 + rnd() ** 1.4 * 60;
    const z = lerp(-110, 10, rnd());
    const top = Y - 1.5 - (x - R) * 0.32 + 5 * Math.sin(z * 0.21 + x * 0.13) * Math.sin(z * 0.07);
    put(x, top - rnd() * 3, z, rnd() < 0.5 ? conifer : leaf, GROUP.sky, 0);
  }
  const far: Mat = { ...pencil(0.34, 0.2, 1.5) };
  for (let i = 0; i < dots(2500); i++) {
    const z = lerp(-520, 420, rnd());
    const crest = 26 + 34 * Math.sin(z * 0.006 + 1.2) + 12 * Math.sin(z * 0.019) + 5 * Math.sin(z * 0.05);
    const edge = rnd() < 0.4;
    put(
      430 + 60 * Math.sin(z * 0.004),
      edge ? crest : crest - rnd() ** 0.6 * 70,
      z,
      edge ? far : { ...pencil(0.14, 0.1, 1.4) },
      GROUP.sky,
      0,
    );
  }
  const near = (z: number) =>
    6 + 16 * Math.sin(z * 0.011 + 0.4) + 6 * Math.sin(z * 0.031 + 2) + 2.5 * Math.sin(z * 0.09);
  for (let i = 0; i < dots(1650); i++) {
    const z = lerp(-330, 240, rnd());
    const edge = rnd() < 0.3;
    put(
      210,
      edge ? near(z) : near(z) - rnd() ** 0.7 * 34,
      z,
      edge ? pencil(0.46, 0.3, 1.4) : rnd() < 0.6 ? dab([112, 138, 104], 0.24, 260) : paint([112, 138, 104], 0.3, 1.5),
      GROUP.sky,
      0,
    );
  }
  for (let i = 0; i < dots(260); i++) {
    // Houses on it: a pale wall under a red roof, no bigger than a dot or two from here.
    const z = lerp(-260, 200, rnd());
    const y = near(z) - 4 - rnd() ** 1.4 * 24;
    put(208, y, z, paint([226, 214, 196], 0.8, 1.7), GROUP.sky, 0);
    put(208, y + 1.4, z, paint(ROOF, 0.85, 1.7), GROUP.sky, 0);
  }
  const town: Mat = { day: [160, 140, 120], dayA: 0.5, night: [243, 184, 63], nightA: 0.95, size: 1.3, fx: FX.flame };
  for (let i = 0; i < dots(500); i++) {
    const z = lerp(-380, 320, rnd());
    const crest = 26 + 34 * Math.sin(z * 0.006 + 1.2) + 12 * Math.sin(z * 0.019) + 5 * Math.sin(z * 0.05);
    put(428 + 60 * Math.sin(z * 0.004), crest - 6 - rnd() ** 1.5 * 44, z, town, GROUP.sky, 0);
  }

  tally?.("left over", cloud.asked());
  // What is left over goes to the sky: stars, for the moment the day turns.
  const star: Mat = { day: [255, 255, 255], dayA: 0, night: [255, 250, 236], nightA: 0.85, size: 1.2, fx: FX.star };
  while (used() < count) {
    const a = rnd() * TAU;
    const up = 0.12 + rnd() * 0.85;
    const r = 560;
    put(Math.cos(a) * r * Math.cos(up), 60 + Math.sin(up) * r, Math.sin(a) * r * Math.cos(up), star, GROUP.sky, 0);
  }
  return world;
}
