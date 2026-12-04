/**
 * The terrace as a cloud of points, for the pre-wedding: the long terrace in
 * front of the house, the round balcony at one end of it and the wooden pergola
 * at the other, set for drinks as the sun goes down over the sea.
 *
 * Laid out from photographs of the place. Units are metres and y is up; the
 * terrace floor is at 0. The house stands along -z and the valley falls away to
 * +z. x runs along the terrace, from the round balcony (-) to the pergola (+).
 */
import {
  type Arm,
  BARK,
  BLACK,
  createCloud,
  CREAM,
  DOWN,
  DRESSES,
  FOLIAGE,
  FX,
  GLOW,
  GROUP,
  HAIR,
  type Mat,
  MODE,
  MUSTARD,
  NAVY,
  paint,
  pencil,
  RED,
  type RGB,
  ROSE,
  SKIN,
  SLATE,
  type Tally,
  TAUPE,
  TEAL,
  type Vec3,
  WHITE,
  type World,
} from "./cloud";
import { createKit, LEAF } from "./draw";
import { ALLEY, BAYS, DOORWAY, LAMPS, STEPS, TREADS } from "./garden-plan";

const TAU = Math.PI * 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The house's face, and the front edge of the terrace. */
const FACE = -3;
const EDGE = 3.2;
/** The round balcony: a half circle on the end of the terrace. */
const ROUND = { x: -10, z: -1.3, r: 4.5 };
/** The pergola stands over a square set further back than the rest. */
const PERGOLA = { x0: 6.3, x1: 14.5, back: DOORWAY.z, front: 3.5, under: 3.1, top: 4.1 };
/** The garden below the terrace. */
const GARDEN = -3.3;
/** The terrace's floors, which hide the garden below from anyone standing on them: x0, z0, x1, z1, and their height. */
export const TERRACE_FLOORS = [
  [ROUND.x, FACE, PERGOLA.x0, EDGE + 0.1, 0],
  [PERGOLA.x0, PERGOLA.back, PERGOLA.x1, PERGOLA.front, 0],
  [ROUND.x - ROUND.r, FACE, ROUND.x, EDGE, 0],
] as const;
/** The door in the wall at the back of the pergola, which is the way through to the alley. */
const DOOR = DOORWAY;
/**
 * What cannot be seen through, from under the pergola: the wall at its back,
 * either side of the door and over it, and the house's side wall. Each from one
 * point on the ground to another, and from one height to another.
 */
export const TERRACE_WALLS = [
  [PERGOLA.x0, PERGOLA.back, DOOR.x0, PERGOLA.back, 0, PERGOLA.top + 0.5],
  [DOOR.x1, PERGOLA.back, PERGOLA.x1, PERGOLA.back, 0, PERGOLA.top + 0.5],
  [DOOR.x0, PERGOLA.back, DOOR.x1, PERGOLA.back, DOOR.top, PERGOLA.top + 0.5],
  [PERGOLA.x0, PERGOLA.back, PERGOLA.x0, FACE - 0.6, 0, 4.3],
] as const;
/** Where the sun goes down, as a direction on the ground. */
const SUNSET: [number, number] = [0.16, 0.987];

const CEDAR: RGB = [184, 110, 62];
const STONE: RGB = [214, 190, 140];
const TILE: RGB = [178, 86, 60];
const CANVAS: RGB = [238, 228, 205];
const RATTAN: RGB = [74, 62, 54];
const CUSHION: RGB = [150, 148, 146];
const PINK: RGB = [214, 96, 130];
const SHIRTS: RGB[] = [
  [236, 232, 222],
  [172, 192, 216],
  [226, 214, 190],
];
const TROUSERS: RGB[] = [NAVY, TAUPE, [196, 176, 140], SLATE, BLACK];
const DRINKS: RGB[] = [
  [236, 204, 128],
  [228, 132, 62],
  [222, 150, 150],
];

const GLASS: Arm = [28, 118, 0.8];
const TALK: Arm = [38, 92, 0.9];
const REST: Arm = [34, 78, 0.95];

export function buildTerrace(count: number, seed = 15_072_027, tally?: Tally): World {
  const cloud = createCloud(count, seed);
  const { world, rnd, used, put, tube, person, guest, pick } = cloud;
  const share = (fraction: number) => Math.round(count * fraction);

  /** Which part of the hero's sketch a point starts on: the balcony end, the pergola end, or between. */
  const where = (x: number): number => (x < -4.5 ? GROUP.left : x > 4.5 ? GROUP.right : GROUP.party);
  const kit = createKit(cloud, where);
  const { dots, dot, ink, soft, faint, flame } = kit;
  /** Leaves, grass and petals as a brush lays them: round dabs that keep their size on the ground (see garden.ts). */
  const dab = (c: RGB, a: number, size: number): Mat => ({ ...paint(c, a), size, solid: true });
  const leaf = dab(LEAF, 0.7, 4);
  const green = dab(FOLIAGE, 0.72, 4);
  const { seg, path, frame, patch, tri, disc, ball, crate, lamp, archWidth, arch } = kit;

  const white = paint(WHITE, 0.6);
  /** Plaster: nothing by day, when the paper is the wall; a wash of light once the lamps are on. */
  const wash: Mat = { day: CREAM, dayA: 0, night: [255, 240, 214], nightA: 0.2, size: 1.3, fx: FX.none };
  const wood: Mat = { day: CEDAR, dayA: 0.85, night: [238, 170, 104], nightA: 0.9, size: 1.05, fx: FX.none };
  const pane: Mat = { day: [128, 150, 160], dayA: 0.3, night: [252, 208, 122], nightA: 0.95, size: 1.45, fx: FX.none };
  const glass: Mat = { day: [120, 160, 168], dayA: 0.2, night: [196, 214, 224], nightA: 0.13, size: 1, fx: FX.none };

  // ---------- the guests ----------
  tally?.("the guests", cloud.asked());

  type Stand = { n: number; seat?: number; arms?: [Arm, Arm]; glass?: boolean; y?: number };
  /** A guest: a dress, or a shirt and trousers, and most with a drink in hand. */
  function mingler(x: number, z: number, yaw: number, { n, seat, arms, glass = rnd() < 0.7, y }: Stand) {
    const woman = rnd() < 0.5;
    const colour = pick(DRESSES);
    const pose: [Arm, Arm] =
      arms ?? (glass ? [rnd() < 0.5 ? DOWN : TALK, GLASS] : rnd() < 0.5 ? [TALK, TALK] : [DOWN, REST]);
    person({
      x,
      z,
      yaw,
      height: woman ? lerp(1.58, 1.72, rnd()) : lerp(1.72, 1.88, rnd()),
      top: woman ? colour : pick(SHIRTS),
      bottom: woman ? colour : pick(TROUSERS),
      skin: pick(SKIN),
      hair: pick(HAIR),
      arms: pose,
      n,
      dress: woman,
      longHair: woman && rnd() < 0.75,
      seat,
      y,
      mode: MODE.mingler,
      phase: rnd() * TAU,
      glass: glass ? pick(DRINKS) : undefined,
    });
  }
  /** Guests standing round a spot, turned in to each other. */
  function circle(cx: number, cz: number, r: number, k: number, n: number, turn = rnd() * TAU) {
    for (let i = 0; i < k; i++) {
      const ang = turn + (i / k) * TAU + (rnd() - 0.5) * 0.5;
      const q = r + (rnd() - 0.5) * 0.16;
      const x = cx + Math.sin(ang) * q;
      const z = cz + Math.cos(ang) * q;
      mingler(x, z, Math.atan2(cx - x, cz - z) + (rnd() - 0.5) * 0.35, { n });
    }
  }

  // The couple, side by side at the glass under the pergola, looking out at the sunset.
  person({
    x: 9.74,
    z: 2.3,
    yaw: 0.22,
    height: 1.68,
    top: WHITE,
    bottom: WHITE,
    skin: SKIN[1] as RGB,
    hair: HAIR[1] as RGB,
    arms: [GLASS, DOWN],
    n: share(0.024),
    dress: true,
    longHair: true,
    mode: MODE.mingler,
    phase: 0.6,
  });
  person({
    x: 10.2,
    z: 2.3,
    yaw: -0.2,
    height: 1.84,
    top: SHIRTS[0] as RGB,
    bottom: NAVY,
    skin: SKIN[1] as RGB,
    hair: HAIR[0] as RGB,
    arms: [DOWN, GLASS],
    n: share(0.018),
    mode: MODE.mingler,
    phase: 2.1,
    glass: DRINKS[0],
  });

  // Where the high tables stand: along the valley side of the terrace, and one under the pergola.
  const TABLES: [number, number][] = [
    [7.9, 1.6],
    [3.5, 1.95],
    [1.1, 1.75],
    [-1.4, 2.0],
    [-3.9, 1.7],
    [-6.2, 2.0],
    [-8.6, 1.75],
  ];
  // Under the pergola: three at the table, four on the sofa.
  circle((TABLES[0] as [number, number])[0], (TABLES[0] as [number, number])[1], 0.8, 3, share(0.0105), 0.5);
  const SOFA = { x0: 11, x1: 13.95, z0: -0.9, z1: 2.6, deep: 0.85 };
  for (const [x, z, yaw] of [
    [11.6, 2.12, Math.PI + 0.25],
    [12.45, 2.12, Math.PI - 0.3],
    [13.47, 1.05, -Math.PI / 2 - 0.2],
    [13.47, 0.1, -Math.PI / 2 + 0.25],
  ] as const)
    mingler(x, z, yaw, { n: share(0.008), seat: 0.46, arms: rnd() < 0.5 ? [REST, GLASS] : [TALK, REST] });
  // Along the terrace, the nearer tables first.
  for (const [i, k, n] of [
    [1, 3, 0.0076],
    [2, 4, 0.0076],
    [3, 3, 0.0076],
    [4, 3, 0.0056],
    [5, 3, 0.0056],
    [6, 3, 0.0056],
  ] as const) {
    const [x, z] = TABLES[i] as [number, number];
    circle(x, z, 0.76, k, share(n));
  }
  mingler(-7.4, 2.6, 0.2, { n: share(0.0056), arms: [REST, GLASS], glass: true });
  mingler(-6.9, 2.58, -0.4, { n: share(0.0056), arms: [REST, REST], glass: false });
  // More of them, in twos and threes: by the house, by the way in under the pergola, and standing by the sofa.
  circle(3.1, -1.7, 0.62, 3, share(0.0052));
  circle(-9.6, 0.2, 0.55, 2, share(0.0048));
  circle(13.4, -2.9, 0.45, 2, share(0.0056));

  // And in the middle of the terrace, in front of the white arches, the dancing.
  for (let row = 0; row < 2; row++)
    for (let k = 0; k < 7; k++) {
      const x = -6.4 + k * 1.05 + (rnd() - 0.5) * 0.5 + row * 0.4;
      const z = (row ? -0.25 : -1.5) + (rnd() - 0.5) * 0.5;
      const woman = rnd() < 0.5;
      const colour = pick(DRESSES);
      guest(x, z, rnd() * TAU, share(0.004), {
        mode: MODE.dancer,
        phase: rnd() * TAU,
        dress: woman,
        longHair: woman && rnd() < 0.75,
        top: woman ? colour : pick(SHIRTS),
        bottom: woman ? colour : pick(TROUSERS),
      });
    }

  // ---------- the pergola ----------
  tally?.("the pergola", cloud.asked());

  const P = PERGOLA;
  const BEAM = 1.2;
  /** Cedar boards over a patch, in rows. */
  const boards = (o: Vec3, u: Vec3, v: Vec3, per = 100) =>
    patch(o, u, v, per, wood, { rows: Math.max(2, Math.round(Math.hypot(v[0], v[1], v[2]) / 0.13)) });
  const rise = P.top - P.under;
  // The ring of beams: its faces outside and in, and its underside.
  boards([P.x0, P.under, P.front], [P.x1 - P.x0, 0, 0], [0, rise, 0]);
  boards([P.x0, P.under, P.front - BEAM], [P.x1 - P.x0, 0, 0], [0, rise, 0], 60);
  boards([P.x0, P.under, P.front - BEAM], [P.x1 - P.x0, 0, 0], [0, 0, BEAM], 100);
  for (const [x, inner] of [
    [P.x0, P.x0 + BEAM],
    [P.x1, P.x1 - BEAM],
  ] as const) {
    boards([x, P.under, P.back], [0, 0, P.front - P.back], [0, rise, 0]);
    boards([inner, P.under, P.back], [0, 0, P.front - BEAM - P.back], [0, rise, 0], 60);
    boards([Math.min(x, inner), P.under, P.back], [0, 0, P.front - P.back], [BEAM, 0, 0], 100);
  }
  boards([P.x0, P.under, P.back + BEAM], [P.x1 - P.x0, 0, 0], [0, rise, 0], 50);
  for (const y of [P.under, P.top]) {
    frame(P.x0, P.x1, y, y, P.front, ink, 30);
    seg([P.x0, y, P.back], [P.x0, y, P.front], ink, 30);
    seg([P.x1, y, P.back], [P.x1, y, P.front], ink, 30);
  }
  seg([P.x0 + BEAM, P.under, P.front - BEAM], [P.x1 - BEAM, P.under, P.front - BEAM], soft);
  seg([P.x0 + BEAM, P.under, P.back + BEAM], [P.x0 + BEAM, P.under, P.front - BEAM], soft);
  seg([P.x1 - BEAM, P.under, P.back + BEAM], [P.x1 - BEAM, P.under, P.front - BEAM], soft);
  // Its two front legs, which stand in the garden below.
  for (const x0 of [P.x0, P.x1 - 0.9]) {
    const x1 = x0 + 0.9;
    const z0 = P.front - 0.6;
    for (const [o, u] of [
      [
        [x0, GARDEN, P.front],
        [0.9, 0, 0],
      ],
      [
        [x0, GARDEN, z0],
        [0.9, 0, 0],
      ],
      [
        [x0, GARDEN, z0],
        [0, 0, 0.6],
      ],
      [
        [x1, GARDEN, z0],
        [0, 0, 0.6],
      ],
    ] as [Vec3, Vec3][])
      boards(o, u, [0, P.under - GARDEN, 0], 90);
    for (const [x, z] of [
      [x0, P.front],
      [x1, P.front],
      [x0, z0],
      [x1, z0],
    ] as const)
      seg([x, GARDEN, z], [x, P.under, z], ink, 24);
  }
  // The wall at its back: pale boards, with the door to the alley and the shutter of the store. Round the door
  // they are lit by the lamp either side of it.
  const cladding: Mat = {
    day: [206, 182, 146],
    dayA: 0.26,
    night: [250, 214, 158],
    nightA: 0.5,
    size: 1.2,
    fx: FX.none,
  };
  const lamplit: Mat = {
    day: [206, 182, 146],
    dayA: 0.2,
    night: [255, 222, 164],
    nightA: 0.78,
    size: 1.15,
    fx: FX.none,
  };
  const doorway = (x: number, y: number) => x > DOOR.x0 && x < DOOR.x1 && y < DOOR.top;
  const doorX = (DOOR.x0 + DOOR.x1) / 2;
  frame(P.x0, P.x1, 0, P.top + 0.5, P.back, ink, 22);
  patch([P.x0, 0, P.back], [P.x1 - P.x0, 0, 0], [0, P.top + 0.5, 0], 72, cladding, {
    rows: 23,
    keep: (x, y) => !doorway(x, y),
  });
  patch([P.x0, 0, P.back], [DOOR.x1 + 2.2 - P.x0, 0, 0], [0, P.top + 0.5, 0], 160, lamplit, {
    rows: 23,
    keep: (x, y) => !doorway(x, y) && rnd() < 1.15 - Math.hypot((x - doorX) * 0.75, y - 1.9) / 2.6,
  });
  // The door stands open: its frame and its step, the leaf swung in against the wall of the room, a lamp either side.
  for (const inset of [0, 0.09]) {
    path(
      [
        [DOOR.x0 - inset, 0, P.back + 0.02],
        [DOOR.x0 - inset, DOOR.top + inset, P.back + 0.02],
        [DOOR.x1 + inset, DOOR.top + inset, P.back + 0.02],
        [DOOR.x1 + inset, 0, P.back + 0.02],
      ],
      ink,
      inset ? 40 : 70,
    );
  }
  patch(
    [DOOR.x1 - 0.04, 0, P.back - 0.08],
    [0, 0, -1.3],
    [0, DOOR.top - 0.08, 0],
    100,
    { ...wood, fx: FX.after },
    {
      rows: 14,
    },
  );
  seg([DOOR.x0, 0.02, P.back], [DOOR.x1, 0.02, P.back], ink, 40);
  crate(DOOR.x1 + 0.42, DOOR.x1 + 0.58, 1.84, 2.18, P.back + 0.02, P.back + 0.16, soft, null, 40);
  crate(P.x0 + 0.02, P.x0 + 0.16, 1.84, 2.18, P.back + 0.62, P.back + 0.78, soft, null, 40);
  for (const dy of [-0.07, 0, 0.07]) {
    lamp(DOOR.x1 + 0.5, 2.01 + dy, P.back + 0.1);
    lamp(P.x0 + 0.1, 2.01 + dy, P.back + 0.7);
  }
  // Its light on the boards of the floor in front of it.
  const spill: Mat = { day: CREAM, dayA: 0, night: [255, 214, 140], nightA: 0.6, size: 0.95, fx: FX.none };
  patch([doorX - 1.5, 0.02, P.back + 0.05], [3, 0, 0], [0, 0, 2.6], 150, spill, {
    rows: 9,
    keep: (x, _y, z) => Math.abs(x - doorX) < 0.7 + (z - P.back) * 0.3 && rnd() < 1.1 - (z - P.back) / 2.6,
  });
  frame(11.3, 13.7, 0, 2.6, P.back + 0.02, soft);
  patch([11.3, 0, P.back + 0.02], [2.4, 0, 0], [0, 2.6, 0], 60, faint, { rows: 16 });
  // The house's own side wall closes the square on the terrace's side.
  path(
    [
      [P.x0, 0, P.back],
      [P.x0, 4.3, P.back],
      [P.x0, 4.3, FACE - 0.6],
    ],
    ink,
    22,
  );
  seg([P.x0, 0, P.back], [P.x0, 0, FACE - 0.6], soft, 22);
  patch([P.x0, 0, P.back], [0, 0, FACE - 0.6 - P.back], [0, 4.3, 0], 64, cladding, { rows: 21 });

  // The way through the door: the bare room behind it, and the alley beyond with its lamps, to the lit steps at
  // its end. The same as the garden has them (garden.ts), drawn lightly, and only there once the camera turns to it.
  {
    const A = ALLEY;
    const later = (mat: Mat): Mat => ({ ...mat, fx: FX.after });
    const line = later(ink);
    const hint = later(soft);
    const lit: Mat = { ...kit.bulb, fx: FX.late };
    const glow: Mat = { day: [222, 190, 120], dayA: 0.75, night: [255, 226, 150], nightA: 1, size: 1.25, fx: FX.late };
    const plaster = later({ ...paint(WHITE, 0.42), night: [255, 236, 204], nightA: 0.5 });
    const centre = (A.x0 + A.x1) / 2;
    // The room: where its walls meet the floor and the ceiling, and the opening the alley starts at.
    for (const x of [A.x0, A.x1]) for (const y of [0, A.top]) seg([x, y, P.back - 0.1], [x, y, A.from], hint, 16);
    for (const x of [A.x0, A.x1]) {
      seg([x, 0, A.from], [x, A.top, A.from], line, 18);
      patch([x, 0, A.from], [0, 0, P.back - 0.1 - A.from], [0, A.top, 0], 22, plaster);
    }
    seg([A.x0, A.top, A.from], [A.x1, A.top, A.from], line, 18);
    // The floor: the runner of boards down its middle, from the door to the steps.
    for (const x of [centre - 0.8, centre + 0.8]) seg([x, 0, P.back - 0.1], [x, 0, A.to], hint, 13);
    patch([centre - 0.8, 0, A.to], [1.6, 0, 0], [0, 0, P.back - 0.1 - A.to], 11, later(pencil(0.34, 0.2, 0.95)), {
      rows: Math.round((P.back - A.to) / 0.3),
    });
    // The house's wall down the left, with its shutters; and the ceiling.
    for (const y of [0, A.top]) seg([A.x0, y, A.from], [A.x0, y, A.to], line, 13);
    patch([A.x0, 0, A.to], [0, 0, A.from - A.to], [0, A.top, 0], 6, later(pencil(0.52, 0.4, 1.05)), { rows: 11 });
    for (const w of [-14.4, -19.2, -24])
      patch([A.x0 + 0.04, 0.95, w - 0.6], [0, 0, 1.2], [0, 1.9, 0], 58, later(paint([112, 70, 48], 0.82)), {
        rows: 15,
      });
    seg([A.x1, A.top, A.from], [A.x1, A.top, A.to], line, 13);
    // The white arches down the right, on their piers.
    const bay = (A.from - A.to) / BAYS;
    for (let i = 0; i <= BAYS; i++) {
      const z = A.from - i * bay;
      for (const dz of [-0.22, 0.22]) seg([A.x1 - 0.2, 0, z + dz], [A.x1 - 0.2, 2.05, z + dz], line, 15);
      patch([A.x1 - 0.2, 0, z - 0.22], [0, 0, 0.44], [0, 2.05, 0], 46, plaster);
    }
    for (let i = 0; i < BAYS; i++) {
      const z = A.from - (i + 0.5) * bay;
      const half = bay / 2 - 0.22;
      for (let k = 0; k < dots(52); k++) {
        const dy = 0.95 * (1 - (1 - rnd()) ** 1.5);
        dot(A.x1 - 0.2, 2.05 + dy, z + (rnd() < 0.5 ? -1 : 1) * archWidth(half, 0.95, dy), line);
      }
      patch([A.x1, 2.05, z - half - 0.22], [0, 0, bay], [0, A.top - 2.05, 0], 24, plaster, {
        keep: (_x, y, zz) => Math.abs(zz - z) > archWidth(half, 0.95, y - 2.05),
      });
      for (let k = 0; k < dots(9); k++) dot(A.x1 - 0.24, 0.05, z + (rnd() - 0.5) * 2 * half, glow);
    }
    // The lamps that hang down its middle, one in the room too.
    for (const z of [P.back - 2, ...LAMPS]) {
      seg([centre, A.top, z], [centre, 2.72, z], hint, 22);
      for (const dy of [-0.05, 0.05]) dot(centre, 2.6 + dy, z, lit);
      for (let k = 0; k < dots(4); k++)
        dot(centre + (rnd() - 0.5) * 0.08, 2.6 + (rnd() - 0.5) * 0.08, z + (rnd() - 0.5) * 0.08, later(kit.halo));
    }
    // The steps at its end, a line of light under the lip of each, and the daylight over them.
    for (const edge of TREADS) {
      seg([A.x0, edge.y, edge.z], [A.x1, edge.y, edge.z], hint, 9);
      for (let k = 0; k < dots(30); k++) dot(lerp(A.x0 + 0.1, A.x1 - 0.1, rnd()), edge.y - 0.035, edge.z + 0.02, glow);
    }
    for (const x of [A.x0, A.x1]) seg([x, 0, A.to], [x, 3.05, A.to], line, 18);
    seg([A.x0, 3.05, A.to], [A.x1, 3.05, A.to], line, 18);
    seg([A.x0, 2.5, STEPS.to], [A.x1, 2.5, STEPS.to], hint, 14);
  }

  // Two sails across the open middle.
  const sail: Mat = { ...paint(CANVAS, 0.55), night: [246, 228, 196], nightA: 0.5 };
  const sails: [Vec3, Vec3, Vec3][] = [
    [
      [P.x0 + 0.9, 4.25, P.back + 1.0],
      [P.x1 - 1.0, 3.55, P.back + 1.3],
      [10.1, 3.95, P.front - 1.1],
    ],
    [
      [P.x1 - 0.8, 4.3, P.front - 1.0],
      [P.x0 + 1.3, 3.5, P.front - 1.2],
      [P.x1 - 0.9, 3.75, -2.6],
    ],
  ];
  for (const [a, b, c] of sails) {
    tri(a, b, c, dots(2300), sail, 0.35, GROUP.right);
    path([a, b, c, a], soft, 18, GROUP.right);
  }
  // Downlights in the boards, and a spot on each leg.
  for (let i = 0; i < 6; i++) {
    lamp(P.x0 + 0.6, P.under - 0.03, lerp(P.back + 1.2, P.front - 1.2, i / 5));
    lamp(lerp(P.x0 + 1.6, P.x1 - 1.6, i / 5), P.under - 0.03, P.front - 0.6);
  }
  for (let i = 0; i < 4; i++) lamp(P.x1 - 0.6, P.under - 0.03, lerp(P.back + 1.5, P.front - 2, i / 3));
  for (const x of [P.x0 + 0.45, P.x1 - 0.45]) lamp(x, 2.5, P.front - 0.66);
  for (const x of [10.6, 13.2]) lamp(x, 3.4, P.back + 0.08);

  // ---------- the house ----------
  tally?.("the house", cloud.asked());

  /** Stone: courses, and the joints between blocks. `keep` leaves the openings clear. */
  function stone(x0: number, x1: number, y0: number, y1: number, z: number, keep?: (x: number, y: number) => boolean) {
    const course = 0.34;
    const mortar = pencil(0.36, 0.2, 0.9);
    const rows = Math.round((y1 - y0) / course);
    const n = dots((x1 - x0) * (y1 - y0) * 29);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(rnd() * rows);
      let x = lerp(x0, x1, rnd());
      let y = y0 + row * course;
      if (rnd() < 0.3) {
        x = x0 + (Math.floor(rnd() * ((x1 - x0) / 0.62)) + (row % 2) * 0.5) * 0.62;
        y += rnd() * course;
        if (x > x1) continue;
      }
      if (keep && !keep(x, y)) continue;
      dot(x, y, z, mortar);
    }
    patch([x0, y0, z], [x1 - x0, 0, 0], [0, y1 - y0, 0], 22, paint(STONE, 0.5), {
      keep: keep ? (x, y) => keep(x, y) : undefined,
    });
  }
  /** A glazed door under a pointed arch, in a white frame. */
  function archDoor(cx: number, z: number, a = 1.15, jamb = 1.95, h = 1.1) {
    for (const s of [-1, 1]) {
      seg([cx + s * a, 0, z], [cx + s * a, jamb, z]);
      seg([cx + s * (a - 0.1), 0, z], [cx + s * (a - 0.1), jamb, z], soft);
    }
    arch(cx, jamb, z, a, h);
    arch(cx, jamb, z, a - 0.1, h - 0.1, soft);
    seg([cx, 0, z], [cx, jamb, z], soft);
    seg([cx - a, jamb, z], [cx + a, jamb, z], soft);
    for (const s of [-0.5, 0.5]) seg([cx + s * a, jamb, z], [cx + s * a * 0.7, jamb + h * 0.62, z], faint);
    patch([cx - a, 0, z - 0.05], [2 * a, 0, 0], [0, jamb + h, 0], 150, pane, {
      keep: (x, y) => Math.abs(x - cx) < (y < jamb ? a - 0.1 : archWidth(a - 0.1, h - 0.1, y - jamb)),
    });
  }
  const inDoor =
    (cx: number, a = 1.15, jamb = 1.95, h = 1.1) =>
    (x: number, y: number) =>
      !(y < jamb + h && Math.abs(x - cx) < (y < jamb ? a : archWidth(a, h, y - jamb)));
  /** A white rail on thin posts, along x. */
  function rail(x0: number, x1: number, y: number, z: number, h = 0.9) {
    seg([x0, y + h, z], [x1, y + h, z], ink, 22);
    seg([x0, y + 0.08, z], [x1, y + 0.08, z], soft, 16);
    const posts = Math.round((x1 - x0) / 0.16);
    for (let i = 0; i < dots((x1 - x0) * 30); i++) {
      const x = x0 + (Math.floor(rnd() * posts) + 0.5) * ((x1 - x0) / posts);
      dot(x, y + 0.08 + rnd() * (h - 0.08), z, soft);
    }
  }

  // The low stone wing at the balcony end: an open arch to the arcade, a glazed arch, a terrace on top under an awning.
  const WING = { x0: -14, x1: -7.6, top: 4.6 };
  const arcade = { cx: -12.4, a: 1.3, jamb: 2.0, h: 1.2 };
  const keepWing = (x: number, y: number) =>
    inDoor(arcade.cx, arcade.a, arcade.jamb, arcade.h)(x, y) && inDoor(-9.2)(x, y);
  stone(WING.x0, WING.x1, 0, WING.top, FACE, keepWing);
  frame(WING.x0, WING.x1, 0, WING.top, FACE);
  for (const s of [-1, 1]) seg([arcade.cx + s * arcade.a, 0, FACE], [arcade.cx + s * arcade.a, arcade.jamb, FACE]);
  arch(arcade.cx, arcade.jamb, FACE, arcade.a, arcade.h);
  // Inside the arcade: its far wall and its lamps, seen through the arch.
  frame(arcade.cx - 1.6, arcade.cx + 1.6, 0, 3.3, FACE - 3.6, faint, 16);
  lamp(arcade.cx, 3.0, FACE - 1.8);
  archDoor(-9.2, FACE);
  rail(WING.x0, WING.x1, WING.top, FACE + 0.05);
  // The awning, white with a red edge, coming down from the wall behind.
  const awning: [Vec3, Vec3, Vec3, Vec3] = [
    [-14.2, 7.5, -6.6],
    [-10.4, 7.5, -6.6],
    [-10.4, 6.35, -3.3],
    [-14.2, 6.35, -3.3],
  ];
  tri(awning[0], awning[1], awning[2], dots(900), white, 0, GROUP.left);
  tri(awning[0], awning[2], awning[3], dots(900), white, 0, GROUP.left);
  path([...awning, awning[0]], ink, 22);
  patch(awning[3], [3.8, 0, 0], [0, -0.26, 0], 240, paint(RED, 0.85));
  // The wall of the upper floor behind that terrace, with its windows.
  frame(-14.4, -7.6, WING.top, 7.5, -6.6, soft, 18);
  for (const x of [-13, -9.6]) {
    frame(x - 0.7, x + 0.7, 4.7, 6.9, -6.58, soft);
    patch([x - 0.7, 4.7, -6.58], [1.4, 0, 0], [0, 2.2, 0], 80, pane);
  }

  // The white bay: five tall niches between slim piers, each with a window, a little balcony and a pointed head.
  const BAY = { x0: -7.6, x1: -1.8, z: FACE + 0.4, top: 7.4 };
  const pier = 0.37;
  const niche = (BAY.x1 - BAY.x0 - 6 * pier) / 5;
  frame(BAY.x0, BAY.x1, 0, BAY.top, BAY.z, ink, 28);
  patch([BAY.x0, 0, BAY.z], [BAY.x1 - BAY.x0, 0, 0], [0, BAY.top, 0], 30, wash);
  for (const x of [BAY.x0, BAY.x1]) {
    path(
      [
        [x, 0, BAY.z],
        [x, 0, FACE],
      ],
      soft,
    );
    seg([x, BAY.top, BAY.z], [x, BAY.top, FACE], soft);
  }
  for (let i = 0; i < 5; i++) {
    const x0 = BAY.x0 + pier + i * (niche + pier);
    const x1 = x0 + niche;
    const cx = (x0 + x1) / 2;
    const zi = BAY.z - 0.22;
    seg([x0, 0, BAY.z], [x0, 6.05, BAY.z], ink, 28);
    seg([x1, 0, BAY.z], [x1, 6.05, BAY.z], ink, 28);
    arch(cx, 6.05, BAY.z, niche / 2, 0.66, ink, 30, 1.5);
    // The window at the foot of it.
    frame(x0 + 0.07, x1 - 0.07, 0.25, 3.1, zi, soft, 22);
    seg([x0 + 0.07, 2.2, zi], [x1 - 0.07, 2.2, zi], faint);
    patch([x0 + 0.07, 0.25, zi], [niche - 0.14, 0, 0], [0, 2.85, 0], 170, pane);
    // The balcony and the tall opening above.
    seg([x0, 4.3, BAY.z], [x1, 4.3, BAY.z], soft);
    seg([x0, 5.15, BAY.z + 0.04], [x1, 5.15, BAY.z + 0.04], ink, 22);
    for (let k = 0; k < dots(26); k++)
      dot(x0 + (Math.floor(rnd() * 5) + 0.5) * (niche / 5), lerp(4.3, 5.15, rnd()), BAY.z + 0.04, soft);
    patch([x0, 4.3, zi], [niche, 0, 0], [0, 2.4, 0], 150, pane, {
      keep: (x, y) => y < 6.05 || Math.abs(x - cx) < archWidth(niche / 2, 0.66, y - 6.05, 1.5),
    });
  }
  // The roof terrace on top of it.
  seg([BAY.x0 - 0.15, BAY.top, BAY.z + 0.12], [BAY.x1 + 0.15, BAY.top, BAY.z + 0.12], ink, 28);
  rail(BAY.x0, BAY.x1, BAY.top, BAY.z + 0.05);

  // The stone bay beyond it, two floors of it, with the second glazed arch.
  const EAST = { x0: -1.8, x1: 1.4, top: 6.3 };
  const keepEast = (x: number, y: number) => inDoor(-0.2)(x, y) && !(y > 4.05 && y < 5.75 && Math.abs(x + 0.2) < 0.65);
  stone(EAST.x0, EAST.x1, 0, EAST.top, FACE, keepEast);
  frame(EAST.x0, EAST.x1, 0, EAST.top, FACE);
  archDoor(-0.2, FACE);
  frame(-0.85, 0.45, 4.05, 5.75, FACE, soft);
  patch([-0.85, 4.05, FACE - 0.03], [1.3, 0, 0], [0, 1.7, 0], 100, pane);
  rail(EAST.x0, EAST.x1, EAST.top, FACE + 0.05, 0.85);

  // Then a plain white wall, one floor high and set back a step, with a door, and ivy clipped into a column at its end.
  const LOW = { x0: 1.4, x1: P.x0, z: FACE - 0.6, top: 4.3 };
  frame(LOW.x0, LOW.x1, 0, LOW.top, LOW.z, ink, 22);
  seg([LOW.x0, 0, FACE], [LOW.x0, EAST.top, FACE], ink);
  patch([LOW.x0, 0, LOW.z], [LOW.x1 - LOW.x0, 0, 0], [0, LOW.top, 0], 26, wash);
  frame(2.7, 4.0, 0, 2.45, LOW.z + 0.02);
  patch([2.7, 0, LOW.z + 0.02], [1.3, 0, 0], [0, 2.45, 0], 110, pane);
  rail(LOW.x0, LOW.x1, LOW.top, LOW.z + 0.05, 0.85);
  for (let i = 0; i < dots(1500); i++) {
    const ang = rnd() * TAU;
    const y = rnd() * 5.2;
    const r = 0.5 * (y > 4.6 ? Math.sqrt(Math.max(0, 1 - ((y - 4.6) / 0.6) ** 2)) : 1) * (0.8 + 0.2 * rnd());
    dot(5.75 + Math.cos(ang) * r, y, LOW.z + 0.55 + Math.sin(ang) * r, rnd() < 0.5 ? leaf : green);
  }

  // The roof: red tile, its gable to the front, timber in the gable.
  const RIDGE: Vec3 = [-6.6, 11.9, -6.8];
  const EAVES: [Vec3, Vec3] = [
    [-15, 7.6, -6.8],
    [1.8, 7.6, -6.8],
  ];
  for (const eave of EAVES) {
    seg(eave, RIDGE, ink, 28, GROUP.left);
    seg([eave[0], eave[1] - 0.28, eave[2]], [RIDGE[0], RIDGE[1] - 0.36, RIDGE[2]], soft, 22, GROUP.left);
    // The slope behind, running back from the gable.
    patch(eave, [RIDGE[0] - eave[0], RIDGE[1] - eave[1], 0], [0, 0, -15], 14, paint(TILE, 0.72), {
      rows: 30,
      group: GROUP.left,
    });
  }
  seg(RIDGE, [RIDGE[0], RIDGE[1], RIDGE[2] - 15], soft, 14, GROUP.left);
  patch([-11.6, 7.5, -6.85], [9.6, 0, 0], [0, 3.6, 0], 60, wood, {
    rows: 22,
    group: GROUP.left,
    keep: (x, y) =>
      y < 7.6 + (4.3 * (8.4 - Math.abs(x - RIDGE[0]))) / 8.4 - 0.5 && !(y < 9.6 && Math.abs(x + 4.7) < 2.9),
  });
  // The top floor behind the roof terrace, lit.
  frame(-7.6, -1.8, 7.5, 9.6, -6.84, soft, 18);
  patch([-7.3, 7.6, -6.83], [5.2, 0, 0], [0, 1.9, 0], 40, pane, { group: GROUP.left });

  // ---------- the floor ----------
  tally?.("the floor", cloud.asked());

  // Grey boards in fields, with pale bands between them, along the house and along the front.
  const BANDS = [-10, -4.6, 0.8, P.x0];
  const board = pencil(0.3, 0.17, 0.95);
  for (let i = 0; i + 1 < BANDS.length; i++) {
    const x0 = (BANDS[i] as number) + 0.35;
    const x1 = (BANDS[i + 1] as number) - 0.35;
    patch([x0, 0, FACE + 0.95], [x1 - x0, 0, 0], [0, 0, EDGE - 0.65 - (FACE + 0.95)], 34, board, { rows: 22 });
    frame(x0, x1, 0, 0, FACE + 0.95, faint, 14);
    path(
      [
        [x0, 0, FACE + 0.95],
        [x0, 0, EDGE - 0.65],
        [x1, 0, EDGE - 0.65],
        [x1, 0, FACE + 0.95],
      ],
      faint,
      14,
    );
  }
  // Under the pergola: one big field, pale tiles round it.
  patch([P.x0 + 0.5, 0, P.back + 0.9], [P.x1 - P.x0 - 1.1, 0, 0], [0, 0, P.front - 1.3 - (P.back + 0.9)], 26, board, {
    rows: 30,
  });
  path(
    [
      [P.x0 + 0.5, 0, P.back + 0.9],
      [P.x1 - 0.6, 0, P.back + 0.9],
      [P.x1 - 0.6, 0, P.front - 1.3],
      [P.x0 + 0.5, 0, P.front - 1.3],
      [P.x0 + 0.5, 0, P.back + 0.9],
    ],
    faint,
    14,
  );
  // The round balcony: the same boards, cut to its curve.
  const inRound = (x: number, z: number) => (x - ROUND.x) ** 2 + (z - ROUND.z) ** 2 < (ROUND.r - 0.3) ** 2;
  patch([ROUND.x - ROUND.r, 0, FACE + 0.3], [ROUND.r, 0, 0], [0, 0, EDGE - FACE - 0.3], 30, board, {
    rows: 22,
    keep: (x, _y, z) => inRound(x, z),
  });
  // The foot of the house, and the edge of the terrace.
  seg([WING.x0, 0, FACE], [LOW.x0, 0, FACE], ink, 22);
  seg([ROUND.x, 0, EDGE], [P.x0, 0, EDGE], soft, 18);

  // ---------- the edge: glass, planters, the round wall ----------
  tally?.("the edge: glass, planters, the round wall", cloud.asked());

  /** A run of glass on a low kerb. */
  function glazing(a: [number, number], b: [number, number]) {
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    seg([a[0], 0.3, a[1]], [b[0], 0.3, b[1]], soft, 18);
    seg([a[0], 1.32, a[1]], [b[0], 1.32, b[1]], soft, 20);
    patch([a[0], 0.3, a[1]], [b[0] - a[0], 0, b[1] - a[1]], [0, 1.02, 0], 26, glass);
    for (let k = 0; k <= Math.round(run / 1.6); k++) {
      const t = k / Math.round(run / 1.6);
      seg([lerp(a[0], b[0], t), 0.3, lerp(a[1], b[1], t)], [lerp(a[0], b[0], t), 1.32, lerp(a[1], b[1], t)], faint, 14);
    }
  }
  glazing([ROUND.x, EDGE], [P.x0, EDGE]);
  glazing([P.x0 + 0.9, P.front - 0.05], [P.x1 - 0.9, P.front - 0.05]);
  glazing([P.x1 - 0.05, P.front - 0.6], [P.x1 - 0.05, P.back]);

  /** A square planter with something growing in it. */
  function planter(x: number, z: number, w: number, h: number, pot: Mat, grow: "ball" | "tree" | "flowers") {
    crate(x - w / 2, x + w / 2, 0, h, z - w / 2, z + w / 2, soft, pot, 20, 60);
    if (grow === "ball") ball(x, h + 0.42, z, [0.42, 0.44, 0.42], dots(420), rnd() < 0.5 ? leaf : green);
    if (grow !== "ball")
      ball(x, h + 0.12, z, [w * 0.42, 0.16, w * 0.42], dots(110), dab(rnd() < 0.5 ? [196, 36, 48] : PINK, 0.9, 3.5));
    if (grow === "tree") {
      // A small tree with a spreading head.
      tube([x, h, z], [x, h + 1.0, z], 0.04, 0.03, dots(60), soft, where(x));
      for (let k = 0; k < 7; k++) {
        const ang = rnd() * TAU;
        const out = 0.5 + rnd() * 0.5;
        seg(
          [x, h + 0.8 + rnd() * 0.3, z],
          [x + Math.cos(ang) * out, h + 1.4 + rnd() * 0.9, z + Math.sin(ang) * out],
          soft,
          18,
        );
      }
      ball(x, h + 1.75, z, [0.85, 0.6, 0.85], dots(260), dab(FOLIAGE, 0.55, 6));
    }
  }
  const whitePot = paint(WHITE, 0.5);
  const darkPot = paint([70, 72, 76], 0.75);
  // Along the house, between the windows and the doors.
  for (const x of [-10.6, -7.9, -1.5, 1.1]) planter(x, FACE + 0.55, 0.9, 0.62, whitePot, "tree");
  // Along the front.
  for (const x of [-9.3, -2.6, 4.9]) planter(x, EDGE - 0.42, 0.8, 0.6, whitePot, "flowers");
  // Box in dark pots either side of the way in under the pergola.
  planter(5.95, FACE + 0.2, 0.6, 0.62, darkPot, "ball");
  planter(5.95, EDGE - 0.75, 0.6, 0.62, darkPot, "ball");

  // The hedge and the roses along the glass under the pergola.
  for (let i = 0; i < dots(3700); i++) {
    const x = lerp(P.x0 + 1.0, P.x1 - 0.8, rnd());
    const y = 0.32 + rnd() ** 0.8 * (0.82 + 0.12 * Math.sin(x * 2.3));
    const z = lerp(P.front - 0.72, P.front - 0.18, rnd());
    const flower = y > 0.7 && rnd() < 0.3;
    dot(x, y, z, flower ? dab(rnd() < 0.6 ? PINK : ROSE, 0.9, 3.5) : rnd() < 0.5 ? leaf : green);
  }
  // White troughs hang outside the front, with green trailing from them, and small lamps among it.
  for (let i = 0; i < dots(3400); i++) {
    const x = lerp(ROUND.x + 0.3, P.x0 - 0.2, rnd());
    const t = rnd() ** 1.7;
    const hang = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(x * 1.9) * Math.sin(x * 0.7 + 1));
    dot(x, 0.18 - t * (0.5 + hang), EDGE + 0.22 + rnd() * 0.3, rnd() < 0.55 ? leaf : green);
  }
  crate(ROUND.x + 0.2, P.x0 - 0.1, -0.42, 0, EDGE + 0.12, EDGE + 0.55, soft, null, 14);
  for (let k = 0; k < 9; k++) lamp(lerp(ROUND.x + 1, P.x0 - 1, k / 8), 0.12, EDGE + 0.34);

  // The round balcony's wall: a white drum, two floors of it.
  const sweep = (t: number): [number, number] => {
    const ang = lerp(Math.PI / 2, Math.PI * 1.12, t);
    return [ROUND.x + Math.cos(ang) * ROUND.r, ROUND.z + Math.sin(ang) * ROUND.r];
  };
  for (const [y, mat, per] of [
    [1.02, ink, 30],
    [0.94, soft, 20],
    [0, soft, 18],
    [GARDEN, ink, 22],
  ] as const) {
    for (let i = 0; i < dots(ROUND.r * 1.95 * per); i++) {
      const [x, z] = sweep(rnd());
      dot(x, y, z, mat, GROUP.left);
    }
  }
  for (let i = 0; i < dots(2600); i++) {
    const [x, z] = sweep(rnd());
    dot(x, lerp(GARDEN, 1.02, rnd()), z, rnd() < 0.5 ? wash : paint(WHITE, 0.28), GROUP.left);
  }
  // A window low in it.
  for (let i = 0; i < dots(420); i++) {
    const [x, z] = sweep(lerp(0.3, 0.42, rnd()));
    dot(x, lerp(-2.6, -1.5, rnd()), z, rnd() < 0.25 ? soft : pane, GROUP.left);
  }

  // ---------- what the terrace is set with ----------
  tally?.("what the terrace is set with", cloud.asked());

  const cloth = paint(WHITE, 0.6);
  /** A high table on one leg, stools round it and a candle on it. */
  function highTable(x: number, z: number) {
    disc(x, 1.1, z, 0.36, dots(90), ink);
    disc(x, 1.1, z, 0.36, dots(150), cloth, true);
    tube([x, 0.03, z], [x, 1.08, z], 0.035, 0.035, dots(80), soft, where(x));
    disc(x, 0.03, z, 0.26, dots(60), soft);
    for (let i = 0; i < dots(5); i++) dot(x, 1.17 + rnd() * 0.05, z, flame);
    const turn = rnd() * TAU;
    for (let k = 0; k < 3; k++) {
      const ang = turn + (k / 3) * TAU;
      const sx = x + Math.sin(ang) * 0.95;
      const sz = z + Math.cos(ang) * 0.95;
      disc(sx, 0.76, sz, 0.17, dots(50), ink);
      disc(sx, 0.76, sz, 0.17, dots(40), cloth, true);
      disc(sx, 0.3, sz, 0.15, dots(26), faint);
      for (let leg = 0; leg < 4; leg++) {
        const a = (leg / 4) * TAU + 0.6;
        seg(
          [sx + Math.sin(a) * 0.13, 0.76, sz + Math.cos(a) * 0.13],
          [sx + Math.sin(a) * 0.19, 0, sz + Math.cos(a) * 0.19],
          soft,
          16,
        );
      }
    }
  }
  for (const [x, z] of TABLES) highTable(x, z);

  /** A square parasol on a side post. */
  function parasol(x: number, z: number, postZ: number) {
    const top: Vec3 = [x, 2.95, z];
    const canvas = paint(CANVAS, 0.5);
    const corners: Vec3[] = [
      [x - 1.5, 2.42, z - 1.5],
      [x + 1.5, 2.42, z - 1.5],
      [x + 1.5, 2.42, z + 1.5],
      [x - 1.5, 2.42, z + 1.5],
    ];
    corners.forEach((corner, i) => {
      const next = corners[(i + 1) % 4] as Vec3;
      tri(top, corner, next, dots(520), canvas);
      seg(top, corner, soft, 16);
      seg(corner, next, ink, 22);
      // The valance, hanging a hand's width.
      seg([corner[0], 2.3, corner[2]], [next[0], 2.3, next[2]], faint, 14);
    });
    seg([x, 0, postZ], [x, 3.25, postZ], ink, 24);
    seg([x, 3.25, postZ], top, ink, 24);
    crate(x - 0.4, x + 0.4, 0, 0.12, postZ - 0.4, postZ + 0.4, soft, null, 14);
  }
  parasol(-0.2, 1.75, EDGE - 0.45);
  // The one on the round balcony is furled for the evening.
  seg([-13.7, 0, FACE + 0.5], [-13.7, 2.9, FACE + 0.5], ink, 24);
  tube([-13.7, 1.1, FACE + 0.5], [-13.7, 2.75, FACE + 0.5], 0.17, 0.05, dots(420), paint(CANVAS, 0.6), GROUP.left);
  crate(-14.1, -13.3, 0, 0.12, FACE + 0.1, FACE + 0.9, soft, null, 14);

  /** A dining table in wood with white chairs along it. */
  function dining(x: number, z: number, long = 2.2) {
    const top: Mat = { ...wood, dayA: 0.7 };
    patch([x - long / 2, 0.75, z - 0.45], [long, 0, 0], [0, 0, 0.9], 150, top, { rows: 5 });
    frame(x - long / 2, x + long / 2, 0.75, 0.75, z - 0.45, ink, 22);
    seg([x - long / 2, 0.75, z + 0.45], [x + long / 2, 0.75, z + 0.45], ink, 22);
    seg([x - long / 2, 0.75, z - 0.45], [x - long / 2, 0.75, z + 0.45], ink, 22);
    seg([x + long / 2, 0.75, z - 0.45], [x + long / 2, 0.75, z + 0.45], ink, 22);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        seg([x + sx * (long / 2 - 0.1), 0, z + sz * 0.38], [x + sx * (long / 2 - 0.1), 0.75, z + sz * 0.38], soft, 16);
    for (const sz of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const cx = x + (k - 1) * (long / 3);
        const cz = z + sz * 0.78;
        crate(cx - 0.22, cx + 0.22, 0, 0.46, cz - 0.22, cz + 0.22, soft, null, 12);
        patch([cx - 0.22, 0.46, cz - 0.22], [0.44, 0, 0], [0, 0, 0.44], 150, cloth);
        patch([cx - 0.22, 0.46, cz + sz * 0.22], [0.44, 0, 0], [0, 0.48, 0], 130, cloth, { rows: 4 });
      }
    }
    for (let i = 0; i < dots(8); i++) dot(x + (rnd() - 0.5) * 0.5, 0.86 + rnd() * 0.05, z, flame);
  }
  dining(-12.2, 0.85);
  for (const [x, z, yaw] of [
    [-12.93, 1.63, Math.PI],
    [-11.47, 1.63, Math.PI],
    [-12.2, 0.07, 0],
    [-11.47, 0.07, 0],
  ] as const)
    mingler(x, z, yaw, { n: share(0.004), seat: 0.47, arms: [REST, REST], glass: false });

  // The sofa in the corner under the pergola: dark cane, grey cushions, bright ones on top.
  const rattan = paint(RATTAN, 0.85, 1.2);
  const grey = paint(CUSHION, 0.8, 1.2);
  /** One arm of it, by the line of its back and which way it faces. */
  function sofa(a: [number, number], b: [number, number], face: [number, number]) {
    const d = SOFA.deep;
    const ux = b[0] - a[0];
    const uz = b[1] - a[1];
    const run = Math.hypot(ux, uz);
    const fx = face[0] * d;
    const fz = face[1] * d;
    // The base, the seat, the back.
    patch([a[0], 0.02, a[1]], [ux, 0, uz], [0, 0.36, 0], 150, rattan, { rows: 5 });
    patch([a[0] + fx, 0.02, a[1] + fz], [ux, 0, uz], [0, 0.36, 0], 260, rattan, { rows: 5 });
    patch([a[0], 0.38, a[1]], [ux, 0, uz], [fx, 0, fz], 330, grey);
    patch([a[0] + fx * 0.14, 0.44, a[1] + fz * 0.14], [ux, 0, uz], [0, 0.46, 0], 300, grey);
    seg([a[0] + fx, 0.4, a[1] + fz], [b[0] + fx, 0.4, b[1] + fz], ink, 22);
    seg([a[0], 0.9, a[1]], [b[0], 0.9, b[1]], ink, 22);
    seg([a[0] + fx, 0.02, a[1] + fz], [b[0] + fx, 0.02, b[1] + fz], soft, 16);
    // Cushions leaning on the back.
    for (let k = 0; k < Math.round(run / 0.62); k++) {
      const t = (k + 0.5) / Math.round(run / 0.62);
      ball(
        a[0] + ux * t + fx * 0.3,
        0.64,
        a[1] + uz * t + fz * 0.3,
        [0.21, 0.2, 0.21],
        dots(170),
        paint(pick([RED, MUSTARD, TEAL, RED, MUSTARD]), 0.92, 1.1),
        GROUP.right,
      );
    }
  }
  sofa([SOFA.x0, SOFA.z1], [SOFA.x1, SOFA.z1], [0, -1]);
  sofa([SOFA.x1, SOFA.z1 - SOFA.deep], [SOFA.x1, SOFA.z0], [-1, 0]);
  // Low wooden tables in front of it, a candle on each.
  for (const [x, z] of [
    [12.0, 0.95],
    [12.0, 0.1],
  ] as const) {
    patch([x - 0.55, 0.4, z - 0.32], [1.1, 0, 0], [0, 0, 0.64], 200, wood, { rows: 4 });
    frame(x - 0.55, x + 0.55, 0.4, 0.4, z - 0.32, ink, 20);
    seg([x - 0.55, 0.4, z + 0.32], [x + 0.55, 0.4, z + 0.32], ink, 20);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) seg([x + sx * 0.5, 0, z + sz * 0.27], [x + sx * 0.5, 0.4, z + sz * 0.27], soft, 16);
    for (let i = 0; i < dots(5); i++) dot(x, 0.5 + rnd() * 0.05, z, flame);
  }
  // A hanging chair in the far corner.
  ball(13.5, 1.15, -5.2, [0.5, 0.62, 0.5], dots(420), paint(RED, 0.85), GROUP.right);
  path(
    [
      [13.95, 0, -5.75],
      [14.05, 1.9, -5.7],
      [13.5, 2.05, -5.2],
      [13.5, 1.75, -5.2],
    ],
    ink,
    22,
  );
  disc(13.7, 0.02, -5.45, 0.55, dots(60), soft);
  ball(3.4, 1.15, FACE - 0.05, [0.48, 0.6, 0.42], dots(380), paint(RED, 0.85));
  path(
    [
      [3.95, 0, FACE - 0.4],
      [4.0, 1.9, FACE - 0.35],
      [3.4, 2.05, FACE - 0.05],
      [3.4, 1.75, FACE - 0.05],
    ],
    ink,
    22,
  );

  // ---------- below the terrace ----------
  tally?.("below the terrace", cloud.asked());

  // The lower floor's face under the front edge, with its windows.
  for (const [x0, x1, z] of [
    [ROUND.x, P.x0, EDGE + 0.05],
    [P.x0, P.x1, P.front],
  ] as const) {
    frame(x0, x1, GARDEN, 0, z, soft, 16);
    patch([x0, GARDEN, z], [x1 - x0, 0, 0], [0, -GARDEN, 0], 14, wash);
    for (let x = x0 + 1.2; x + 1.6 < x1; x += 3.1) {
      frame(x, x + 1.6, GARDEN + 0.1, GARDEN + 2.25, z + 0.02, soft, 16);
      patch([x, GARDEN + 0.1, z + 0.02], [1.6, 0, 0], [0, 2.15, 0], 60, pane);
    }
  }
  // The garden: stone flags with grass between them, and squares of lawn.
  const LAWNS: [number, number, number, number][] = [
    [-5, -1.5, 4.2, 6.2],
    [1.5, 5, 4.6, 6.8],
    [7.6, 10.4, 7.2, 9.6],
    [12.5, 16.5, 4.2, 10.4],
    [-7.5, -4.6, 7.6, 9.8],
  ];
  const onLawn = (x: number, z: number) => LAWNS.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1);
  const flag = pencil(0.34, 0.18, 0.9);
  for (let i = 0; i < dots(4000); i++) {
    let x = lerp(-9.5, 17, rnd());
    let z = lerp(EDGE + 0.5, 10.8, rnd());
    if (onLawn(x, z)) {
      dot(x, GARDEN, z, dab(FOLIAGE, 0.45, 12), GROUP.party);
      continue;
    }
    if (rnd() < 0.5) x = Math.round(x / 0.8) * 0.8;
    else z = Math.round(z / 0.8) * 0.8;
    dot(x, GARDEN, z, flag, GROUP.party);
  }
  // Red loungers on it, and two parasols furled.
  for (const [x, z] of [
    [-3.4, 7.2],
    [0.2, 8.6],
    [2.4, 7.9],
    [-7.2, 5.4],
  ] as const) {
    patch([x - 0.95, GARDEN + 0.3, z - 0.32], [1.9, 0, 0], [0, 0, 0.64], 180, paint(RED, 0.85), { group: GROUP.party });
    crate(x - 0.95, x + 0.95, GARDEN, GARDEN + 0.3, z - 0.32, z + 0.32, soft, null, 10);
  }
  for (const [x, z] of [
    [3.6, 9.2],
    [-0.9, 9.6],
  ] as const) {
    tube([x, GARDEN, z], [x, GARDEN + 2.3, z], 0.03, 0.03, dots(60), soft, GROUP.party);
    tube([x, GARDEN + 0.9, z], [x, GARDEN + 2.2, z], 0.16, 0.05, dots(220), paint(CANVAS, 0.6), GROUP.party);
  }
  // A white rail at the garden's edge, and the stone wall that holds it all up.
  const RIM = 11;
  for (const y of [GARDEN + 0.95, GARDEN + 0.1]) seg([-10.5, y, RIM], [17.3, y, RIM], soft, 14, GROUP.party);
  for (let i = 0; i < dots(1500); i++)
    dot(-10.5 + Math.floor(rnd() * 140) * 0.2, GARDEN + 0.1 + rnd() * 0.85, RIM, faint, GROUP.party);
  for (let i = 0; i < dots(2000); i++) {
    const row = Math.floor(rnd() * 12);
    dot(lerp(-12, 18, rnd()), GARDEN - row * 0.4, RIM + 0.12 + row * 0.03, faint, GROUP.party);
  }
  patch([-12, GARDEN - 4.6, RIM + 0.2], [30, 0, 0], [0, 4.6, 0], 5, paint(STONE, 0.36), { group: GROUP.party });

  // ---------- trees ----------
  tally?.("trees", cloud.asked());

  const light: Mat = { ...dab(FOLIAGE, 0.6, 8), night: [66, 88, 64], nightA: 0.62 };
  const shade: Mat = { ...dab(LEAF, 0.66, 8), night: [44, 62, 54], nightA: 0.66 };
  /** A head of leaves: clumps of them on a dome, darker underneath. */
  function canopy(x: number, y: number, z: number, r: number, n: number) {
    const clumps = 11;
    for (let k = 0; k < clumps; k++) {
      const ang = rnd() * TAU;
      const up = rnd();
      const out = Math.sqrt(1 - up * up * 0.8) * r * (0.35 + 0.4 * rnd());
      const cx = x + Math.cos(ang) * out;
      const cy = y + (up - 0.35) * r * 0.75;
      const cz = z + Math.sin(ang) * out;
      const clump = r * (0.3 + rnd() * 0.16);
      for (let i = 0; i < dots(n / clumps); i++) {
        const u = rnd() * 2 - 1;
        const turn = rnd() * TAU;
        const q = Math.sqrt(1 - u * u);
        const d = clump * (0.62 + 0.38 * Math.sqrt(rnd()));
        put(
          cx + Math.cos(turn) * q * d,
          cy + u * d * 0.82,
          cz + Math.sin(turn) * q * d,
          u + (rnd() - 0.5) * 0.6 > 0 ? light : shade,
          GROUP.sky,
          0,
        );
      }
    }
  }
  // The big tree that hangs over the pergola's end.
  tube([18.4, GARDEN - 1, -2.6], [18.2, 4.2, -2.4], 0.42, 0.28, dots(500), soft, GROUP.sky);
  for (const [dx, dy, dz] of [
    [-2.2, 2.4, 0.8],
    [1.5, 3.4, -1.6],
    [0.2, 1.6, 2.2],
  ] as const)
    seg([18.2, 4, -2.4], [18.2 + dx, 4 + dy, -2.4 + dz], soft, 20, GROUP.sky);
  canopy(18.4, 8.4, -2.4, 6.2, 3800);
  canopy(15.8, 9.6, -8.5, 4.6, 1900);
  // Woods beside the house, and their tops behind its roof.
  for (const [x, y, z, r, n] of [
    [24, 8, -13, 6, 1250],
    [27, 5.5, 2, 5.5, 1100],
    [22.5, 2, 10, 4.4, 850],
    [-20.5, 1.5, 8, 4.4, 850],
    [-31, 9, -24, 7, 900],
    [-14, 17.5, -40, 7, 740],
    [-2, 19.5, -44, 7.5, 740],
    [10, 18, -40, 7, 740],
    [20, 13, -28, 6.5, 820],
    [31, 10, -22, 6.5, 820],
  ] as const)
    canopy(x, y, z, r, n);
  // And the tops of those growing below the wall.
  for (const [x, r] of [
    [-12, 3],
    [-5, 2.6],
    [2, 3.2],
    [9, 2.6],
    [15.5, 3.2],
  ] as const)
    canopy(x, GARDEN - 5.2, RIM + 5, r, 470);

  // ---------- the pool ----------
  tally?.("the pool", cloud.asked());

  // Beside the house, a floor down from the terrace: the pool, lit once the light goes, behind a white trellis of arches.
  const POOL = { x0: -28, x1: -21.5, z0: -17, z1: -5, y: GARDEN + 0.4 };
  const pool: Mat = { day: [104, 172, 204], dayA: 0.6, night: [126, 222, 236], nightA: 0.95, size: 1.3, fx: FX.none };
  patch([POOL.x0, POOL.y - 0.1, POOL.z0], [POOL.x1 - POOL.x0, 0, 0], [0, 0, POOL.z1 - POOL.z0], 19, pool, {
    group: GROUP.left,
  });
  path(
    [
      [POOL.x0, POOL.y, POOL.z0],
      [POOL.x1, POOL.y, POOL.z0],
      [POOL.x1, POOL.y, POOL.z1],
      [POOL.x0, POOL.y, POOL.z1],
      [POOL.x0, POOL.y, POOL.z0],
    ],
    ink,
    20,
    GROUP.left,
  );
  patch(
    [POOL.x0 - 2.5, POOL.y, POOL.z0 - 2],
    [POOL.x1 - POOL.x0 + 4.5, 0, 0],
    [0, 0, POOL.z1 - POOL.z0 + 4],
    4,
    pencil(0.22, 0.13, 0.9),
    {
      group: GROUP.left,
      keep: (x, _y, z) => !(x > POOL.x0 && x < POOL.x1 && z > POOL.z0 && z < POOL.z1),
    },
  );
  for (let z = POOL.z0 - 1; z < POOL.z1 + 1.2; z += 2.3) {
    // One arch of the trellis: its hoop, and the lattice in it.
    const x = POOL.x1 + 2.2;
    for (let i = 0; i < dots(150); i++) {
      const a = rnd() * Math.PI;
      const hoop = rnd() < 0.5;
      const q = hoop ? 1 : Math.sqrt(rnd());
      const up = Math.sin(a) * q;
      const along = Math.cos(a) * q;
      const lattice = hoop ? 0 : (Math.round((along + up) * 4) / 4 - (along + up)) * 0.5;
      put(x, POOL.y + 0.9 + up * 1.7 + lattice, z + 1.15 + along * 1.05 + lattice, soft, GROUP.left, POOL.y);
    }
    seg([x, POOL.y, z], [x, POOL.y + 0.9, z], soft, 18, GROUP.left);
  }
  for (const [x, z] of [
    [POOL.x0 - 1.4, POOL.z1 + 0.6],
    [POOL.x1 + 0.9, POOL.z1 + 1.4],
  ] as const) {
    tube([x, POOL.y, z], [x, POOL.y + 2.3, z], 0.03, 0.03, dots(40), soft, GROUP.left);
    for (let i = 0; i < dots(220); i++) {
      const a = rnd() * TAU;
      const q = Math.sqrt(rnd()) * 1.5;
      put(x + Math.cos(a) * q, POOL.y + 2.5 - q * 0.3, z + Math.sin(a) * q, paint(RED, 0.85), GROUP.left, POOL.y);
    }
  }

  // ---------- the valley ----------
  tally?.("the valley", cloud.asked());

  const FAR = 640;
  const far = (dayA: number, nightA: number): Mat => pencil(dayA, nightA, 0.95);
  /** The ridge across the valley: it climbs away from the sea, and has a village on it. */
  const ridge = (x: number, depth: number) =>
    Math.max(0, -x - 30) * (0.2 - depth * 0.05) +
    14 * Math.sin(x * 0.011 + 1.4 + depth) +
    6 * Math.sin(x * 0.031 + depth * 2.1) -
    10 -
    depth * 6;
  for (let i = 0; i < dots(3900); i++) {
    const depth = Math.floor(rnd() * 3);
    const x = lerp(-640, 130, rnd());
    const z = 300 + depth * 130;
    const y = ridge(x, depth) - (rnd() < 0.72 ? 0 : rnd() * 26);
    if (y < -40) continue;
    put(x, y, z, far(0.5 - depth * 0.12, 0.36 - depth * 0.08), GROUP.sky, 0);
  }
  // Its houses, small and square, and their lights.
  const town: Mat = { day: BARK, dayA: 0.5, night: GLOW, nightA: 0.95, size: 1.3, fx: FX.flame };
  for (let i = 0; i < dots(1100); i++) {
    const x = -60 - rnd() ** 0.8 * 520;
    const y = ridge(x, 0) - 3 - rnd() * 40;
    const w = 3 + rnd() * 5;
    for (let k = 0; k < 4; k++)
      put(x + (rnd() - 0.5) * w, y + (rnd() - 0.5) * w * 0.7, 300, far(0.42, 0.2), GROUP.sky, 0);
    if (rnd() < 0.6) put(x, y, 299, town, GROUP.sky, 0);
  }
  // Two pylons on its skyline.
  for (const x of [-150, -228]) {
    const y = ridge(x, 0);
    for (const s of [-1, 1]) {
      for (let i = 0; i < dots(40); i++) {
        const t = rnd();
        put(x + s * 4.5 * (1 - t), y + t * 26, 300, far(0.55, 0.4), GROUP.sky, 0);
      }
    }
    for (const [h, w] of [
      [18, 7],
      [23, 5],
    ] as const)
      for (let i = 0; i < dots(14); i++) put(x + (rnd() - 0.5) * 2 * w, y + h, 300, far(0.55, 0.4), GROUP.sky, 0);
  }
  // The sea: a level line, and the light lying on it under the sun.
  const sun: [number, number] = [SUNSET[0] * FAR, SUNSET[1] * FAR];
  const HORIZON = 1.6;
  for (let i = 0; i < dots(1500); i++) put(lerp(-120, 560, rnd()), HORIZON, FAR, far(0.5, 0.42), GROUP.sky, 0);
  const sea: Mat = { day: [176, 150, 120], dayA: 0.3, night: [236, 190, 150], nightA: 0.3, size: 1, fx: FX.none };
  for (let i = 0; i < dots(1750); i++) {
    const t = rnd() ** 1.6;
    const y = HORIZON - 0.6 - t * 34;
    const x = lerp(-110, 520, rnd());
    const dash = (rnd() - 0.5) * (4 + t * 10);
    put(x + dash, y, FAR - t * 60, sea, GROUP.sky, 0);
  }
  const glitter: Mat = {
    day: [236, 170, 80],
    dayA: 0.75,
    night: [255, 196, 120],
    nightA: 0.85,
    size: 1.3,
    fx: FX.star,
  };
  for (let i = 0; i < dots(1500); i++) {
    const t = rnd() ** 1.5;
    // Short level strokes, wider and further apart the nearer they are.
    const y = HORIZON - 0.5 - Math.round((t * 30) / (0.5 + t * 2.4)) * (0.5 + t * 2.4);
    const spread = (rnd() + rnd() + rnd() - 1.5) * (9 + t * 26);
    put(sun[0] + spread, y, sun[1] - t * 55, glitter, GROUP.sky, 0);
  }
  // The sun itself, half way into the water.
  const low: Mat = { day: [240, 164, 62], dayA: 0.95, night: [246, 120, 70], nightA: 0.95, size: 1.25, fx: FX.none };
  for (let i = 0, tries = 0; i < dots(2600) && tries < dots(2600) * 3; tries++) {
    const ang = rnd() * TAU;
    const q = Math.sqrt(rnd()) * 14;
    const y = 5.5 + Math.sin(ang) * q;
    if (y < HORIZON + 0.3) continue;
    put(sun[0] + Math.cos(ang) * q, y, sun[1], low, GROUP.sky, 0);
    i++;
  }

  // ---------- the sky ----------
  tally?.("the sky", cloud.asked());

  // Whatever is left becomes the first stars.
  while (used() < count) {
    const up = lerp(0.12, 0.96, rnd());
    const ang = rnd() * TAU;
    const r = lerp(700, 800, rnd());
    const q = Math.sqrt(1 - up * up);
    const star: Mat = {
      day: CREAM,
      dayA: 0,
      night: [255, 250, 238],
      nightA: lerp(0.35, 0.9, rnd()),
      size: rnd() < 0.08 ? 2 : lerp(0.95, 1.35, rnd()),
      fx: FX.star,
    };
    put(Math.cos(ang) * q * r, up * r, Math.sin(ang) * q * r, star, GROUP.sky, 0);
  }

  return world;
}
