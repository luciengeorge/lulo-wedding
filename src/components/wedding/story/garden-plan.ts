/**
 * The lie of the garden behind the house, as numbers: where the alley, the
 * steps, the plaza and the drive are, and the way the car takes out. garden.ts
 * draws it and timeline.ts flies the camera through it, and both go by this.
 *
 * The same ground as the terrace (terrace.ts), in the same units: metres, y up,
 * the terrace floor at 0. The house stands between the two. x runs from the
 * round balcony's end (-) to the pergola's (+); the valley is to +z and the road
 * the gate opens on is far to -z.
 */
import type { Vec3 } from "./cloud";

/** The plaza is a flight of steps above the terrace and the alley. */
export const PLAZA_Y = 2.5;
/** The covered alley along the house's flank, from the room behind the pergola to the foot of the steps. */
export const ALLEY = { x0: 5, x1: 8.2, from: -10.5, to: -27, top: 3.4 };
/** The lit steps up from it, and the gate at their top. */
export const STEPS = { from: -27, to: -33.5 };
/**
 * The door in the back wall of the pergola. Behind it is a bare room as wide
 * as the alley, which the alley opens from: the way from the terrace to the
 * garden is straight through.
 */
export const DOORWAY = { x0: 6.6, x1: 8, z: -6.5, top: 2.4 };
/** The arches down the alley's open side, one to a bay, and the lamps that hang down its middle. */
export const BAYS = 6;
export const LAMPS = [0, 1, 2, 3, 4].map((i) => ALLEY.from - 1.6 - i * 3.5);
/** The steps: four, a landing, then eleven more. Where each one's edge is, and how high. */
export const TREADS: { z: number; y: number }[] = [
  ...Array.from({ length: 4 }, (_, i) => ({ z: STEPS.from - 0.2 - i * 0.33, y: (i + 1) * 0.1667 })),
  ...Array.from({ length: 11 }, (_, i) => ({ z: STEPS.from - 2.9 - i * 0.33, y: 0.667 + (i + 1) * 0.1667 })),
];
/** The tiled plaza: the house on its z0 side, the fountain's wall on z1, the open rail along x1. */
export const PLAZA = { x0: -1.5, x1: 22, z0: -33.5, z1: -60.5 };
/** The tiled path from the front steps out to the drive. */
export const PATH = { x0: -5, x1: -1.5, z0: -36.5, z1: -60.5 };
/** The aisle runs across the plaza to the rail, along this z. The couple stand at its end. */
export const AISLE = -44.5;
export const COUPLE: Vec3 = [20.3, PLAZA_Y, AISLE];
/** The turning circle, with its island of trees. */
export const CIRCLE = { x: 6.5, z: -72, island: 5.5, out: 10.5 };
/** The drive to the gate, and the planted island down its middle. */
export const DRIVE = {
  x0: -10,
  x1: -2.2,
  from: -60.5,
  gate: -140,
  island: { x0: -7.05, x1: -5.15, from: -66.5, to: -128 },
};
export const GATE = { x: -6.1, half: 2.6, top: 4.3 };
/** The road outside, which climbs away to -x. */
export const ROAD = { z0: -144.5, z1: -151.5 };

/** The drive rises a little to the gate. */
export function driveY(z: number): number {
  const t = Math.min(1, Math.max(0, (DRIVE.from - z) / (DRIVE.from - DRIVE.gate)));
  return PLAZA_Y + (GATE.top - PLAZA_Y) * t;
}
/** The road is level past the gate, and climbs from there. */
export const roadY = (x: number) => GATE.top + 0.075 * Math.max(0, -12 - x);

/**
 * The way the car goes: from the end of the tiled path, round the turning
 * circle, down the right hand lane to the gate, left onto the road and up it.
 * In x and z; the line runs smoothly through these.
 */
const WAY: [number, number][] = [
  [-3.3, -62.3],
  [0.5, -62.6],
  [5.1, -63.9],
  [10.6, -64.9],
  [13.6, -67.9],
  [14.7, -72],
  [13.6, -76.1],
  [10.6, -79.1],
  [6.5, -80.2],
  [3, -81.2],
  [-0.6, -83.6],
  [-2.9, -87.6],
  [-3.7, -93],
  [-3.7, -110],
  [-3.7, -124],
  [-4.6, -130],
  [-6.1, -135.5],
  [-6.1, -140],
  [-6.1, -143.2],
  [-7.4, -146.6],
  [-10.6, -148.8],
  [-15, -149.6],
  [-30, -149.8],
  [-50, -150.2],
  [-66, -152.5],
  [-80, -158],
  [-90, -167],
  [-96, -180],
  [-99, -195],
];

const point = (i: number) => WAY[Math.min(WAY.length - 1, Math.max(0, i))] as [number, number];
/** A point on the curve through the way's points: `at` counts them, and may fall between two. */
function onWay(at: number): [number, number] {
  const i = Math.min(WAY.length - 2, Math.floor(at));
  const t = at - i;
  const [a, b, c, d] = [point(i - 1), point(i), point(i + 1), point(i + 2)];
  const run = (k: 0 | 1) =>
    0.5 *
    (2 * b[k] +
      (c[k] - a[k]) * t +
      (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t +
      (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
  return [run(0), run(1)];
}

/** The way measured out: how far along it each of a run of points is. */
const STEP = 1 / 24;
const MARKS = (() => {
  const marks = [0];
  let last = onWay(0);
  for (let at = STEP; at <= WAY.length - 1 + 1e-9; at += STEP) {
    const next = onWay(Math.min(at, WAY.length - 1));
    marks.push((marks[marks.length - 1] as number) + Math.hypot(next[0] - last[0], next[1] - last[1]));
    last = next;
  }
  return marks;
})();
export const WAY_LENGTH = MARKS[MARKS.length - 1] as number;
/** How far along the way the gate is. */
export const TO_GATE = MARKS[Math.round(17 / STEP)] as number;

function along(metres: number): [number, number] {
  const s = Math.min(WAY_LENGTH, Math.max(0, metres));
  let lo = 0;
  let hi = MARKS.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((MARKS[mid] as number) <= s) lo = mid;
    else hi = mid;
  }
  const from = MARKS[lo] as number;
  const to = MARKS[hi] as number;
  return onWay(Math.min(WAY.length - 1, (lo + (to > from ? (s - from) / (to - from) : 0)) * STEP));
}

/** Where the car is `metres` along its way, and which way it points: 0 is towards +z. */
export function carAt(metres: number): { at: Vec3; yaw: number } {
  const s = Math.min(WAY_LENGTH - 0.6, Math.max(0, metres));
  const [x, z] = along(s);
  const [ax, az] = along(s + 0.6);
  const y = z > ROAD.z0 ? driveY(z) : roadY(x);
  return { at: [x, y, z], yaw: Math.atan2(ax - x, az - z) };
}
