/**
 * The tent the brunch is in, pitched on the mountain for the guests whose story
 * has the brunch: a big cream tent on wooden poles, left of the teleski and a
 * little way up the slope, with long tables and red striped benches under it.
 * Lit from inside on the night of the party; full the morning after.
 *
 * In the mountain's own frame (world.ts): the slope rises towards -z, and the
 * tent's open side faces down it.
 */
import {
  BLACK,
  type Cloud,
  CREAM,
  DOWN,
  FX,
  GROUP,
  HAIR,
  type Mat,
  NAVY,
  paint,
  pencil,
  RED,
  type RGB,
  SKIN,
  WHITE,
  WOOD,
} from "./cloud";
import { createKit } from "./draw";
import { TENT } from "./timeline";
import { ground, type Pitch } from "./world";

const TAU = Math.PI * 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const CANVAS: RGB = [222, 200, 158];
const EAVE = 2.5;
const PEAK = 4.4;
/** The poles down its middle, which the canvas rises to. */
const POLES = [-5, 0, 5];

function draw(cloud: Cloud) {
  const { rnd, share, put, tube, guest, person, pick } = cloud;
  const kit = createKit(cloud, () => GROUP.left);
  const { dots, dot, ink, soft, faint, bulb, seg, patch, disc, lamp } = kit;
  const { x: X, front, back, half, y: Y } = TENT;
  const mid = (front + back) / 2;
  const deep = (front - back) / 2;

  /** How high the canvas is over a spot on the floor: up to each pole, and down between them and to the sides. */
  const roof = (x: number, z: number) => {
    const out = Math.abs(z - mid) / deep;
    const near = Math.min(...POLES.map((p) => Math.abs(x - X - p)));
    const pole = 0.62 + 0.38 * Math.cos(Math.min(1, near / 2.5) * Math.PI) ** 2;
    const end = Math.min(1, (half - Math.abs(x - X)) / 2.2);
    return Y + EAVE + (PEAK - EAVE) * pole * (1 - out) ** 1.25 * end ** 0.7;
  };
  const canvas: Mat = { day: CANVAS, dayA: 0.62, night: [250, 222, 170], nightA: 0.62, size: 1.15, fx: FX.none };
  for (let i = 0; i < dots(2400); i++) {
    const x = X + (rnd() * 2 - 1) * half;
    const z = lerp(back, front, rnd());
    dot(x, roof(x, z), z, canvas);
  }
  // Its seams, from the eaves up over the top, and the edge all round.
  for (let i = 0; i < dots(650); i++) {
    const x = X + ((Math.floor(rnd() * 13) / 12) * 2 - 1) * half;
    const z = lerp(back, front, rnd());
    dot(x, roof(x, z) + 0.01, z, soft);
  }
  // The line of its top against the sky, pole to pole.
  for (let i = 0; i < dots(420); i++) {
    const x = X + (rnd() * 2 - 1) * half;
    dot(x, roof(x, mid) + 0.02, mid, ink);
  }
  for (let i = 0; i < dots(760); i++) {
    const t = rnd();
    const along = rnd() < 0.72;
    const x = along ? X + (t * 2 - 1) * half : X + (rnd() < 0.5 ? -half : half);
    const z = along ? (rnd() < 0.62 ? front : back) : lerp(back, front, t);
    // The valance hangs in scallops, with a red tassel at each point.
    const scallop = Math.abs(Math.sin((along ? x : z) * 2.6));
    const tassel = scallop < 0.12 && rnd() < 0.5;
    dot(x, Y + EAVE - (tassel ? 0.3 + rnd() * 0.16 : scallop * 0.26 * rnd()), z, tassel ? paint(RED, 0.9, 1.15) : ink);
  }
  // Poles of rough wood: three tall ones down the middle, shorter ones round the edge, and ropes out to their pegs.
  const pole = paint(WOOD, 0.85, 1.1);
  for (const p of POLES) tube([X + p, Y, mid], [X + p, roof(X + p, mid), mid], 0.09, 0.07, dots(110), pole, GROUP.left);
  for (const [x, z] of [-1, -0.5, 0, 0.5, 1].flatMap((s) => [
    [X + s * half, front],
    [X + s * half, back],
  ]) as [number, number][]) {
    tube([x, Y, z], [x, Y + EAVE, z], 0.06, 0.05, dots(46), pole, GROUP.left);
    const out = z === front ? 1.7 : -1.2;
    seg([x, Y + EAVE, z], [x, ground(x, z + out) + 0.05, z + out], faint, 14);
  }
  // The ground it stands on: a level floor of gravel, a bank cut into the slope behind it, a step down in front.
  patch([X - half, Y, back], [2 * half, 0, 0], [0, 0, front - back], 3, pencil(0.24, 0.14, 0.9));
  seg([X - half - 0.5, Y, front + 0.4], [X + half + 0.5, Y, front + 0.4], soft, 14);
  for (let i = 0; i < dots(450); i++) {
    const x = X + (rnd() * 2 - 1) * (half + 0.6);
    const top = ground(x, back - 0.7);
    if (top < Y) continue;
    const row = Math.floor(rnd() * Math.max(1, (top - Y) / 0.34));
    dot(x, Math.min(top, Y + row * 0.34 + (rnd() < 0.3 ? rnd() * 0.34 : 0)), back - 0.6, pencil(0.4, 0.24, 0.9));
  }

  // Long tables, with a bench either side in red and white stripes.
  const tables: [number, number][] = [-5, 0, 5].flatMap((p) =>
    [-2.6, 0.1, 2.8].map((dz): [number, number] => [X + p, mid + dz]),
  );
  const table = paint(WOOD, 0.85, 1.05);
  for (const [x, z] of tables) {
    // The middle one of the middle row is the fire, under its black hood.
    if (x === X && z === mid + 0.1) continue;
    patch([x - 1.5, Y + 0.76, z - 0.4], [3, 0, 0], [0, 0, 0.8], 40, table);
    for (const dz of [-0.4, 0.4]) seg([x - 1.5, Y + 0.76, z + dz], [x + 1.5, Y + 0.76, z + dz], ink, 15);
    for (const s of [-1.25, 1.25]) seg([x + s, Y, z], [x + s, Y + 0.7, z], soft, 20);
    for (const side of [-1, 1]) {
      const bz = z + side * 0.72;
      for (let i = 0; i < dots(64); i++) {
        const bx = x + (rnd() * 2 - 1) * 1.5;
        const back_ = rnd() < 0.5;
        const stripe = Math.floor(bx / 0.16) % 2 ? paint(RED, 0.9, 1.05) : paint(WHITE, 0.8, 1.05);
        dot(bx, Y + (back_ ? 0.5 + rnd() * 0.42 : 0.46), bz + side * (back_ ? 0.2 : (rnd() - 0.5) * 0.3), stripe);
      }
      seg([x - 1.5, Y + 0.92, bz + side * 0.2], [x + 1.5, Y + 0.92, bz + side * 0.2], soft, 14);
    }
  }
  // The fire: a black cone of a hood over it, and its flue up through the canvas.
  const iron = paint(BLACK, 0.85, 1.1);
  for (let i = 0; i < dots(300); i++) {
    const t = rnd();
    const a = rnd() * TAU;
    const r = lerp(1.05, 0.24, t);
    dot(X + Math.cos(a) * r, Y + 1.35 + t * 1.25, mid + 0.1 + Math.sin(a) * r, iron);
  }
  tube([X, Y + 2.6, mid + 0.1], [X, roof(X, mid + 0.1) + 0.5, mid + 0.1], 0.22, 0.22, dots(110), iron, GROUP.left);
  disc(X, Y + 0.35, mid + 0.1, 0.8, dots(50), soft);
  for (let i = 0; i < dots(26); i++)
    dot(X + (rnd() - 0.5) * 0.8, Y + 0.4 + rnd() * 0.3, mid + 0.1 + (rnd() - 0.5) * 0.8, kit.flame);
  // Lanterns on their cords.
  for (const p of [-6.5, -2.5, 2.5, 6.5])
    for (const dz of [-2, 2.2]) {
      const x = X + p;
      const z = mid + dz;
      seg([x, roof(x, z), z], [x, Y + 2.3, z], faint, 16);
      lamp(x, Y + 2.2, z, bulb);
    }

  // And the morning after, the tables are full: there from the place's cue on.
  const fx = FX.after;
  const SHIRTS: RGB[] = [[236, 232, 222], [172, 192, 216], CREAM, NAVY];
  const EATING: [number, number, number] = [30, 82, 0.95];
  for (const [x, z] of tables) {
    if (x === X && z === mid + 0.1) continue;
    for (const side of [-1, 1])
      for (const s of [-0.95, -0.3, 0.35, 1]) {
        if (rnd() < 0.4) continue;
        const man = rnd() < 0.5;
        guest(x + s + (rnd() - 0.5) * 0.1, z + side * 0.72, side > 0 ? Math.PI : 0, share(0.00058), {
          y: Y,
          seat: 0.47,
          arms: [EATING, rnd() < 0.5 ? EATING : DOWN],
          fx,
          ...(man ? { dress: false, longHair: false, top: pick(SHIRTS), bottom: pick([NAVY, BLACK] as RGB[]) } : {}),
        });
      }
  }
  // The two of them at the front table, in ordinary clothes at last.
  const [tx, tz] = [X, mid + 2.8];
  person({
    x: tx - 0.32,
    z: tz + 0.72,
    yaw: Math.PI,
    y: Y,
    seat: 0.47,
    height: 1.68,
    top: WHITE,
    bottom: WHITE,
    skin: SKIN[1] as RGB,
    hair: HAIR[1] as RGB,
    arms: [EATING, EATING],
    n: share(0.0015),
    dress: true,
    longHair: true,
    fx,
  });
  person({
    x: tx + 0.34,
    z: tz + 0.72,
    yaw: Math.PI,
    y: Y,
    seat: 0.47,
    height: 1.84,
    top: SHIRTS[1] as RGB,
    bottom: NAVY,
    skin: SKIN[1] as RGB,
    hair: HAIR[0] as RGB,
    arms: [EATING, DOWN],
    n: share(0.0015),
    fx,
  });
  // What is on the tables: plates, and something to drink.
  for (const [x, z] of tables) {
    if (x === X && z === mid + 0.1) continue;
    for (let i = 0; i < dots(22); i++) {
      const plate = rnd() < 0.7;
      put(
        x + (rnd() * 2 - 1) * 1.3,
        Y + 0.78 + (plate ? 0 : rnd() * 0.14),
        z + (rnd() - 0.5) * 0.5,
        { ...(plate ? paint(WHITE, 0.9, 1.2) : paint([228, 132, 62], 0.9, 1.05)), fx },
        GROUP.left,
        Y,
      );
    }
  }
}

/** The tent, for world.ts to pitch: the slope is cleared where it stands. */
export const pitchTent: Pitch = {
  clear: { x0: TENT.x - TENT.half - 1.2, x1: TENT.x + TENT.half + 1.2, z0: TENT.back - 1.4, z1: TENT.front + 1 },
  draw,
};
