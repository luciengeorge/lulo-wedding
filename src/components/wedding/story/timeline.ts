/**
 * The story as a function of how far through it the guest is, 0 to 1: where
 * the camera is, which place the dots are making, how far they have become it,
 * how late in the day it is and which line of text is up. No drawing here, so
 * it can be tested as numbers.
 *
 * A story is put together from acts, and not every guest gets the same ones:
 * `film` below. The mountain is the act every story has.
 */
import {
  type Act,
  ARRIVED,
  BRUNCH_SECONDS,
  captionsOf,
  DOORWAY_SECONDS,
  filmSeconds,
  GARDEN_SECONDS,
  inOrder,
  MOUNTAIN_SECONDS,
  OPENING,
  type PlaceName,
  TERRACE_SECONDS,
  TURN_SECONDS,
} from "./acts";
import { carAt, DOORWAY, GATE, ROAD, TO_GATE } from "./garden-plan";
import { ground, type Vec3 } from "./world";

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far `p` is through the stretch from `a` to `b`. */
export const span = (p: number, a: number, b: number) => clamp((p - a) / (b - a));
const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/**
 * `value` moved towards `goal` at `rate` a second, over a frame `dt` seconds
 * long. The rate may be infinite: there at once. A frame with no time in it
 * moves nothing, whatever the rate.
 */
export function towards(value: number, goal: number, rate: number, dt: number) {
  if (!(dt > 0)) return value;
  const gap = goal - value;
  return Math.abs(gap) <= rate * dt ? goal : value + Math.sign(gap) * rate * dt;
}

/** A phone held upright sees a narrow slice, so it gets a wider lens. */
export const fieldOfView = (aspect: number) => (aspect < 0.8 ? 54 : 36);

type Key = {
  at: number;
  target: Vec3;
  radius: number;
  /** Degrees above the target. */
  elevation: number;
  /** Degrees round it: 0 looks up the hill from below, 180 back down from above. */
  azimuth: number;
  /** How wide the subject is for its distance. A narrower screen backs off to keep it in. */
  fit: number;
};

const mid = (a: Vec3, b: Vec3, t: number, lift = 0): Vec3 => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t) + lift,
  lerp(a[2], b[2], t),
];

/** The flat sketch sits on this plane, seen square on from this far. */
export const FLAT = { target: [0, 10, 0] as Vec3, radius: 60 };
const DANCE_FLOOR: Vec3 = [0, 1.9, 0];

/** A time on the mountain's own clock, given in seconds. */
const at = (seconds: number) => seconds / MOUNTAIN_SECONDS;
/** Once round the dance floor: when the camera gets to it, and how long the circle takes. */
const ROUND = { from: 11, seconds: 6 };
/** How far round it is, 0 to 1: it sets off gently, and comes to rest as gently. */
function circled(t: number, ramp = 0.24) {
  const top = 1 / (1 - ramp);
  if (t < ramp) return (top * t * t) / (2 * ramp);
  if (t > 1 - ramp) return 1 - (top * (1 - t) * (1 - t)) / (2 * ramp);
  return top * (t - ramp / 2);
}

/*
 * The picture is raised to clear the captions (see `lift`), so a target shows
 * about a third of the way down the stage, with room for more below it than above.
 */
const KEYS: Key[] = [
  { at: 0, target: FLAT.target, radius: FLAT.radius, elevation: 0, azimuth: 0, fit: 0 },
  { at: OPENING, target: FLAT.target, radius: FLAT.radius, elevation: 0, azimuth: 0, fit: 0 },
  // The whole slope, from below, the party at its foot.
  { at: ARRIVED, target: [0, 18.5, -15], radius: 92, elevation: 1, azimuth: 0, fit: 0.8 },
  { at: at(9.3), target: [0, 17.5, -15], radius: 86, elevation: 2, azimuth: -5, fit: 0.8 },
  // Down to the dance floor as the light goes, and once round it.
  ...Array.from({ length: 10 }, (_, i): Key => {
    const t = i / 9;
    const near = Math.sin(Math.PI * t);
    return {
      at: at(ROUND.from + ROUND.seconds * t),
      target: DANCE_FLOOR,
      radius: 21 - 3.5 * near,
      elevation: 8 + 5 * near,
      azimuth: 360 * circled(t),
      fit: 0.85 - 0.05 * near,
    };
  }),
  // Last, from low on the ground: the party, the slope behind it, the moon over the crest.
  { at: 1, target: [0, 15.5, -46], radius: 81, elevation: -8.5, azimuth: 360, fit: 1 },
];

/** The mountain's lines of text, and the stretch of that act each is up for. */
export const CAPTIONS = [
  { from: at(8.2), to: at(12) },
  { from: at(12.8), to: 2 },
] as const;

/** Where the car is, and which way it points: x, y, z, and the turn about the upright. */
export type Car = readonly [number, number, number, number];
/** Where a place stands in the story's space: moved to `at`, and turned by `turn` radians about the upright. */
export type Seat = { at: Vec3; turn: number };

export type Moment = {
  camera: { position: Vec3; target: Vec3; fov: number };
  /** 0: the hero's names are still up. 1: they have gone, and the story has the stage. */
  swap: number;
  /** 0: the flat sketch. 1: the place. */
  morph: number;
  /** The two places the dots are between, by their order in the film, and how far from one to the other. */
  from: number;
  to: number;
  turn: number;
  /** 0: day. 1: night. */
  night: number;
  /** Which caption is up, or -1. */
  caption: number;
  /** How far the picture is raised to clear the captions, as a share of the stage's height. */
  lift: number;
  /** The car in the garden, in the garden's own frame. */
  car: Car;
  /** Who is where, in the place the dots are leaving and in the one they are going to: 0 before each place's cue, 1 after it. */
  cue: readonly [number, number];
  /** The dots go on to the next place through the door between the two, and not through the air. */
  byDoor: boolean;
};

type Orbit = { target: Vec3; radius: number; elevation: number; azimuth: number };
type Pose = { position: Vec3; target: Vec3 };

/** Where a camera described that way stands. */
function standing({ target, radius, elevation, azimuth }: Orbit): Vec3 {
  const up = (elevation * Math.PI) / 180;
  const round = (azimuth * Math.PI) / 180;
  return [
    target[0] + Math.cos(up) * Math.sin(round) * radius,
    target[1] + Math.sin(up) * radius,
    target[2] + Math.cos(up) * Math.cos(round) * radius,
  ];
}
const posed = (orbit: Orbit): Pose => ({ position: standing(orbit), target: orbit.target });

const fitted = (key: Key, aspect: number) => key.radius * Math.max(1, key.fit / aspect);
/** How far the picture is raised once the dots have left the sketch. Less on a phone held upright: the picture is small there, and the captions sit on open ground. */
const liftFor = (aspect: number) => (aspect < 0.8 ? 0.12 : 0.2);
const PARKED: Car = [0, 0, 0, 0];

/**
 * The mountain's camera on its own clock. The dots leave the sketch for the
 * slope and settle there; from then on the camera keeps moving through each
 * key it is only passing.
 */
function mountainOrbit(p: number, aspect: number): Orbit {
  if (p > ARRIVED) return orbitAt(KEYS.slice(2), p, aspect);
  const i = p > OPENING ? 1 : 0;
  const a = KEYS[i] as Key;
  const b = KEYS[i + 1] as Key;
  const t = inOut(span(p, a.at, b.at));
  return {
    target: mid(a.target, b.target, t),
    radius: lerp(fitted(a, aspect), fitted(b, aspect), t),
    elevation: lerp(a.elevation, b.elevation, t),
    azimuth: lerp(a.azimuth, b.azimuth, t),
  };
}

/** The mountain on its own clock, which starts with the hero still up: 0 to 1 over `MOUNTAIN_SECONDS`. */
export function momentAt(p: number, aspect: number): Moment {
  const orbit = mountainOrbit(p, aspect);
  const morph = inOut(span(p, OPENING, ARRIVED));
  return {
    camera: { position: standing(orbit), target: orbit.target, fov: fieldOfView(aspect) },
    swap: swapAt(p * MOUNTAIN_SECONDS),
    morph,
    from: 0,
    to: 0,
    turn: 0,
    night: inOut(span(p, at(9.2), at(11.8))),
    caption: CAPTIONS.findIndex((caption) => p >= caption.from && p < caption.to),
    lift: liftFor(aspect) * morph,
    car: PARKED,
    cue: [0, 0],
    byDoor: false,
  };
}
/** The hero's names go, and the story has the stage: how far along that is, so many seconds in. */
const swapAt = (seconds: number) => span(seconds, 0.16, 1.2);

/**
 * A value that runs smoothly through the ones given at the times given, without
 * going past any of them on the way: the camera keeps moving through a key it
 * is only passing, and comes to rest at one it stays on.
 */
export function through(times: readonly number[], values: readonly number[], at: number): number {
  const last = times.length - 1;
  if (at <= (times[0] as number)) return values[0] as number;
  if (at >= (times[last] as number)) return values[last] as number;
  let i = 0;
  while (at > (times[i + 1] as number)) i++;
  const slope = (k: number) =>
    ((values[k + 1] as number) - (values[k] as number)) / ((times[k + 1] as number) - (times[k] as number));
  // How fast it is going as it passes key k: not at all at either end, or where it turns back.
  const speed = (k: number) => {
    if (k === 0 || k === last) return 0;
    const before = slope(k - 1);
    const after = slope(k);
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  };
  const h = (times[i + 1] as number) - (times[i] as number);
  const t = (at - (times[i] as number)) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * (values[i] as number) +
    (t3 - 2 * t2 + t) * h * speed(i) +
    (-2 * t3 + 3 * t2) * (values[i + 1] as number) +
    (t3 - t2) * h * speed(i + 1)
  );
}

/** The camera on its way round a run of keys. */
function orbitAt(keys: readonly Key[], at: number, aspect: number): Orbit {
  const times = keys.map((key) => key.at);
  const run = (of: (key: Key) => number) => through(times, keys.map(of), at);
  return {
    target: [run((key) => key.target[0]), run((key) => key.target[1]), run((key) => key.target[2])],
    radius: run((key) => fitted(key, aspect)),
    elevation: run((key) => key.elevation),
    azimuth: run((key) => key.azimuth),
  };
}

/** A camera given outright: where it stands and what it looks at, at a time. A narrow screen backs off by `fit`. */
type Shot = { at: number; pos: Vec3; look: Vec3; fit?: number };
/** The camera on its way through a run of shots. */
function shotAt(shots: readonly Shot[], at: number, aspect: number): Pose {
  const times = shots.map((shot) => shot.at);
  const run = (of: (shot: Shot) => number) => through(times, shots.map(of), at);
  const target: Vec3 = [run((s) => s.look[0]), run((s) => s.look[1]), run((s) => s.look[2])];
  const back = Math.max(1, run((s) => s.fit ?? 0) / aspect);
  return {
    position: [0, 1, 2].map(
      (k) => (target[k] as number) + (run((s) => s.pos[k] as number) - (target[k] as number)) * back,
    ) as Vec3,
    target,
  };
}

const turned = (p: Vec3, seat: Seat | undefined): Vec3 => {
  if (!seat) return p;
  const c = Math.cos(seat.turn);
  const s = Math.sin(seat.turn);
  return [c * p[0] + s * p[2] + seat.at[0], p[1] + seat.at[1], -s * p[0] + c * p[2] + seat.at[2]];
};
const seated = (pose: Pose, seat: Seat | undefined): Pose => ({
  position: turned(pose.position, seat),
  target: turned(pose.target, seat),
});
/** One seat inside another: where a place stands when the place it is given by has itself been moved. */
const within = (outer: Seat | undefined, inner: Seat): Seat =>
  outer ? { at: turned(inner.at, outer), turn: outer.turn + inner.turn } : inner;
/**
 * What a camera at `from` looks at as it turns from one thing to another. It
 * turns its head: looking half way between a near thing and a far one would
 * swing it most of the way round at once.
 */
function turning(from: Vec3, a: Vec3, b: Vec3, t: number): Vec3 {
  const reach = (to: Vec3) => Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const [ra, rb] = [reach(a), reach(b)];
  const way = [0, 1, 2].map((k) =>
    lerp(((a[k] as number) - (from[k] as number)) / ra, ((b[k] as number) - (from[k] as number)) / rb, t),
  );
  const far = lerp(ra, rb, t) / Math.hypot(way[0] as number, way[1] as number, way[2] as number);
  return [0, 1, 2].map((k) => (from[k] as number) + (way[k] as number) * far) as Vec3;
}

/** The camera on its way from one pose to another: it moves across, and turns its head. */
function between(a: Pose, b: Pose, t: number): Pose {
  const position = mid(a.position, b.position, t);
  return { position, target: turning(position, a.target, b.target, t) };
}

/** What one place gives the film at a time on its own clock, in its own frame. */
type Beat = {
  pose: Pose;
  night: number;
  /** Which of the act's own lines is up, or -1. */
  line: number;
  act: Act;
  morph?: number;
  car?: Car;
  cue?: number;
};
type Track = {
  place: PlaceName;
  seconds: number;
  /** How long the camera stays with what it is watching here once the dots have started to leave. */
  stays?: number;
  at(t: number, aspect: number): Beat;
};

// ---------- the terrace ----------

/** A time on the terrace's own clock, given in seconds. */
const on = (seconds: number) => seconds / TERRACE_SECONDS;
/**
 * The terrace's camera, on the terrace's own clock: 0 as the dots leave the
 * sketch, 1 as it sets off for the door in the back of the pergola. The house
 * stands along -z there and the valley is to +z (terrace.ts), so the camera
 * starts out over the valley, comes along the terrace over the dancing, and
 * in under the pergola, where the door is.
 */
const TERRACE_KEYS: Key[] = [
  { at: 0, target: FLAT.target, radius: FLAT.radius, elevation: 0, azimuth: 0, fit: 0 },
  // As a drone sees it: the house, the terrace along its front, the pergola at the far end, the lights coming on.
  { at: on(2), target: [0.5, 2.5, -0.5], radius: 46, elevation: 21, azimuth: -32, fit: 1 },
  { at: on(2.8), target: [0.5, 2.5, -0.5], radius: 43.5, elevation: 20, azimuth: -35, fit: 1 },
  // Down to the round balcony, and along the terrace over the dancing.
  { at: on(3.9), target: [-2.5, 1.6, 0.3], radius: 12.8, elevation: 7.5, azimuth: -88.6, fit: 0 },
  { at: on(4.8), target: [7.5, 1.2, 0.8], radius: 10.2, elevation: 13.6, azimuth: -95.8, fit: 0 },
  // On towards the pergola: where it is heading as it is taken by hand, and never gets to.
  { at: on(5.3), target: [10.8, 1.3, 0.9], radius: 5.55, elevation: 9, azimuth: -103.5, fit: 0 },
];
/**
 * The camera is taken by hand for the way out. Over the dancing the two fly the
 * same line, and there the one gives way to the other, so that it never stops.
 */
const BY_HAND = { from: on(3.9), to: on(4.8) };
/** One of the terrace's keys as the walk out has it, on the walk's clock. */
const flown = (key: Key): Shot => ({
  at: (key.at - 1) * TERRACE_SECONDS,
  pos: standing(key),
  look: key.target,
  fit: key.fit,
});

/** The couple at the rail, and where both ways into the garden come to rest in front of them. */
const AT_THE_RAIL: Vec3 = [20.3, 3.95, -44.5];
/** Low, just over the heads of the front rows, so that the valley is behind the two of them. */
const CLOSER: Vec3 = [15.3, 4.2, -44.45];

const DOOR_X = (DOORWAY.x0 + DOORWAY.x1) / 2;
/**
 * The way from the terrace to the ceremony, in one move: along the terrace, in
 * under the pergola and round to the left in one curve, slowing into it, to the
 * door in its back wall; through it and down the alley at a run; and slower
 * again from the foot of the lit steps, up them and round over the guests'
 * heads to the rail. In seconds from the dots starting through the door: the
 * terrace has what comes before, the garden what comes after they have all
 * gone through, and while they go the two agree.
 */
const WAY: Shot[] = [
  // Along the terrace as the orbit flies it, down from the drone's view and over the dancing.
  ...TERRACE_KEYS.slice(2, 5).map(flown),
  // Slower, on the valley side of the terrace, and already looking round to the pergola's back wall.
  { at: -0.9, pos: [2.6, 3, 0.05], look: [8.1, 1.5, -2.4] },
  { at: -0.5, pos: [6.3, 2.45, 0.3], look: [9.3, 1.8, -4.3] },
  { at: -0.25, pos: [7.65, 2.1, -0.7], look: [8.45, 1.95, -5.6] },
  // Facing the door, the lamps of the alley showing through it, and from here straight through and faster.
  { at: 0, pos: [8.05, 1.85, -2.4], look: [DOOR_X + 0.2, 2, DOORWAY.z - 0.5] },
  { at: DOORWAY_SECONDS / 2, pos: [7.35, 1.64, DOORWAY.z - 0.1], look: [6.7, 1.55, -20] },
  { at: DOORWAY_SECONDS - 0.2, pos: [6.78, 1.62, -11], look: [6.6, 1.5, -27] },
  { at: DOORWAY_SECONDS + 0.1, pos: [6.62, 1.62, -17.7], look: [6.6, 1.9, -33] },
  { at: DOORWAY_SECONDS + 0.3, pos: [6.6, 1.64, -23.1], look: [6.7, 2.6, -36] },
  // The foot of the lit steps. From here it is slower all the way, and looks round to the two of them as it climbs.
  { at: DOORWAY_SECONDS + 0.5, pos: [6.6, 1.72, -27.3], look: [6.9, 3.4, -38.5] },
  { at: DOORWAY_SECONDS + 1, pos: [6.95, 4.45, -34], look: [11.3, 4.3, -41.5] },
  { at: DOORWAY_SECONDS + 1.5, pos: [8.6, 5.1, -38.4], look: [16.5, 4.1, -44.2] },
  { at: DOORWAY_SECONDS + 2, pos: [10.55, 5.05, -41.15], look: [19, 4, -44.4] },
  { at: DOORWAY_SECONDS + 2.5, pos: [12.1, 4.95, -42.95], look: AT_THE_RAIL },
  { at: DOORWAY_SECONDS + 3, pos: [13.35, 4.85, -43.9], look: AT_THE_RAIL },
  { at: DOORWAY_SECONDS + 3.4, pos: [14, 4.8, -44.4], look: AT_THE_RAIL },
  { at: DOORWAY_SECONDS + 4, pos: [14.75, 4.45, -44.43], look: AT_THE_RAIL },
  { at: DOORWAY_SECONDS + GARDEN_SECONDS.walk, pos: CLOSER, look: AT_THE_RAIL },
];

/** The terrace's lines of text, and the stretch of that act each is up for. */
export const TERRACE_CAPTIONS = [{ from: on(1.3), to: on(5.6) }] as const;

/** How dark the terrace gets: dusk, with the lamps on. It never gets to night. */
const DUSK = 0.56;

/** Which of a run of stretches `at` falls in, or -1. */
const upAt = (windows: readonly { from: number; to: number }[], at: number) =>
  windows.findIndex((window) => at >= window.from && at < window.to);

const terrace: Track = {
  place: "terrace",
  seconds: TERRACE_SECONDS,
  at(t, aspect) {
    const q = t / TERRACE_SECONDS;
    return {
      // It runs on past its end, through the door, while the dots go on to the garden.
      pose: between(
        posed(orbitAt(TERRACE_KEYS, q, aspect)),
        shotAt(WAY, t - TERRACE_SECONDS, aspect),
        inOut(span(q, BY_HAND.from, BY_HAND.to)),
      ),
      night: DUSK * inOut(span(q, on(2.1), on(3.8))),
      line: upAt(TERRACE_CAPTIONS, q),
      act: "terrace",
      morph: inOut(span(q, 0, on(2))),
      // The way through the door is not there to be seen until the camera turns to it.
      cue: inOut(span(t, TERRACE_SECONDS - 1.3, TERRACE_SECONDS - 0.5)),
    };
  },
};

// ---------- the garden ----------

/** Or in from the road, for a story that starts here: the white gate, the drive under its trees, the path, and down the aisle. */
const ARRIVE: Shot[] = [
  { at: 0, pos: [GATE.x, 10, ROAD.z1 - 58.5], look: [GATE.x, 10, ROAD.z1 + 1.5] },
  { at: 2.1, pos: [GATE.x, 7.4, -162], look: [GATE.x, 4.6, -131], fit: 0.5 },
  { at: 3.1, pos: [-7.9, 7, -137], look: [-8.2, 5, -112] },
  // Down the left hand lane, clear of the trees on the island, and across to the path once past its end.
  { at: 4.4, pos: [-8.6, 6, -88], look: [-7.6, 4.2, -66] },
  // With a look at the car that is waiting at the end of the path.
  { at: 5, pos: [-8.5, 5.8, -69.5], look: [-2.8, 3.3, -61] },
  { at: 5.4, pos: [-5, 5.6, -61.5], look: [5, 4.2, -52.5] },
  // Round onto the aisle and over the guests' heads, slower all the way to the two of them.
  { at: 5.9, pos: [-2.85, 5.6, -51.45], look: [9, 4, -46] },
  { at: 6.4, pos: [1.3, 5.5, -46], look: [17, 4, -44.6] },
  { at: 6.9, pos: [6.65, 5.3, -44.67], look: AT_THE_RAIL },
  { at: 7.4, pos: [10.75, 5.05, -44.5], look: AT_THE_RAIL },
  { at: 7.9, pos: [13.95, 4.6, -44.46], look: AT_THE_RAIL },
  { at: GARDEN_SECONDS.arrive, pos: CLOSER, look: AT_THE_RAIL },
];
/** Where the garden stands for a story that starts in it: turned to face the hero's sketch, the road where the sketch is. */
const FROM_THE_ROAD: Seat = { at: [GATE.x, 0, ROAD.z1 + 1.5], turn: Math.PI };

/**
 * And out: back from the rail to the car at the end of the path, which waits
 * facing the gate, and behind it straight down the drive. The dots leave for
 * the mountain as it nears the gate, and it runs on meanwhile, the camera still
 * behind it: out through the gate, left onto the road and off up the hill. In
 * seconds from the couple leaving the rail.
 */
const LEAVE = GARDEN_SECONDS.leave;
const AWAY: Shot[] = [
  { at: 0, pos: CLOSER, look: AT_THE_RAIL },
  // Round and back over the guests' heads, under the trees.
  { at: 0.7, pos: [10.5, 5.3, -46.3], look: [3, 3.6, -55.5] },
  // Down the path to the car, from behind it, the drive ahead of them both.
  { at: 1.4, pos: [-3.1, 6.1, -51], look: [-3.3, 3.1, -62.3] },
  { at: 2.1, pos: [-3.2, 6.6, -54], look: [-3.5, 3.1, -68] },
  // From here on it rides with the car.
  { at: LEAVE + 0.8, pos: [-4.4, 8, -118], look: [-3.7, 3.4, -128] },
];
/** How far along its way the car is. It pulls away as the camera reaches it. */
const DRIVEN = {
  at: [1.1, 1.6, 2.7, LEAVE, LEAVE + 1.1, LEAVE + TURN_SECONDS],
  metres: [0, 3, 22, TO_GATE - 28, TO_GATE, TO_GATE + 40],
};
/** How much the camera rides with the car, and how much it looks at it. */
const RIDES = { at: [1.9, 2.9], share: [0, 1] };
const WATCHES = { at: [0.8, 1.3], share: [0, 1] };
/** Riding, it comes along behind and above the car, on the line the car took. Watching, it looks at it, or a little ahead of it down the drive; and over it, once it is on the road, to where the road goes. */
const BEHIND = { back: 9.5, side: 0.3, up: 3.3 };
const AHEAD = { at: [1.4, 3, LEAVE + 0.5, LEAVE + 1.1], by: [0, -3.5, -2, 0], up: [0.55, 0.9, 0.8, 0.8] };
/** And once it is through the gate, the camera looks on past it, up the road it has turned onto, to where the party is. */
const BEYOND = { at: [LEAVE + 1.1, LEAVE + 1.9], share: [0, 1] };

function away(t: number, aspect: number): { pose: Pose; car: Car } {
  const metres = through(DRIVEN.at, DRIVEN.metres, t);
  const { at, yaw } = carAt(metres);
  const behind = carAt(Math.max(0, metres - BEHIND.back)).at;
  const free = shotAt(AWAY, t, aspect);
  const rides = through(RIDES.at, RIDES.share, t);
  const watches = through(WATCHES.at, WATCHES.share, t);
  const aim: Vec3 = [at[0], at[1] + through(AHEAD.at, AHEAD.up, t), at[2] + through(AHEAD.at, AHEAD.by, t)];
  const position = mid(free.position, [behind[0] + BEHIND.side, behind[1] + BEHIND.up, behind[2]], rides);
  const upTheHill: Vec3 = [UP_THE_ROAD.at[0], UP_THE_ROAD.at[1] + 4, UP_THE_ROAD.at[2]];
  const target = turning(position, free.target, aim, watches);
  return {
    pose: { position, target: turning(position, target, upTheHill, through(BEYOND.at, BEYOND.share, t)) },
    car: [at[0], at[1], at[2], yaw],
  };
}

/** The garden's lines: the ceremony, then the car. When the first is up depends on the way in. */
const GARDEN_CAPTIONS = {
  // It comes up in the alley, on the way, and stays while the camera rests on the two of them.
  walk: [{ from: 0.2, to: GARDEN_SECONDS.walk - 0.2 }],
  // Or on the way down the drive.
  arrive: [{ from: 4.2, to: GARDEN_SECONDS.arrive - 0.2 }],
  leave: { from: 0.4, to: LEAVE - 0.1 },
} as const;

function garden(way: "walk" | "arrive"): Track {
  const first = GARDEN_SECONDS[way];
  const car0 = carAt(0);
  return {
    place: "garden",
    seconds: first + LEAVE,
    // It follows the car out through the gate before it looks up the hill.
    stays: 1,
    at(t, aspect) {
      if (t < first) {
        return {
          // From the terrace its clock is already running as the dots come through the door.
          pose: way === "walk" ? shotAt(WAY, t + DOORWAY_SECONDS, aspect) : shotAt(ARRIVE, t, aspect),
          // From the terrace it is still dusk at the door, and day by the top of the steps.
          night: way === "walk" ? DUSK * (1 - inOut(span(t, 0, 0.9))) : 0,
          line: upAt(GARDEN_CAPTIONS[way], t),
          act: "garden",
          morph: way === "arrive" ? inOut(span(t, 0, 2.1)) : 1,
          car: [car0.at[0], car0.at[1], car0.at[2], car0.yaw],
          cue: 0,
        };
      }
      const since = t - first;
      const { pose, car } = away(since, aspect);
      const line = GARDEN_CAPTIONS.leave;
      return {
        pose,
        night: 0,
        line: since >= line.from && since < line.to ? 1 : -1,
        act: "garden",
        car,
        cue: inOut(span(since, 0.3, 0.9)),
      };
    },
  };
}

// ---------- the mountain ----------

/** Where the mountain stands when the garden has come before it: up the road the car has taken, its slope rising the way the road climbs. */
const UP_THE_ROAD: Seat = { at: [-78, 8, ROAD.z1 + 1.1], turn: Math.PI / 2 };

/** The mountain from where its dots would have landed, when another place has come before it. */
const mountain: Track = {
  place: "mountain",
  seconds: (1 - ARRIVED) * MOUNTAIN_SECONDS,
  at(t, aspect) {
    const clock = clamp(ARRIVED + t / MOUNTAIN_SECONDS, ARRIVED, 1);
    const own = momentAt(clock, aspect);
    return { pose: posed(mountainOrbit(clock, aspect)), night: own.night, line: own.caption, act: "mountain", cue: 0 };
  },
};
/** Or as the whole story's first place, the hero's own moment included. */
const mountainFirst: Track = {
  place: "mountain",
  seconds: MOUNTAIN_SECONDS,
  at(t, aspect) {
    const clock = clamp(t / MOUNTAIN_SECONDS);
    const own = momentAt(clock, aspect);
    return {
      pose: posed(mountainOrbit(clock, aspect)),
      night: own.night,
      line: own.caption,
      act: "mountain",
      morph: own.morph,
      cue: 0,
    };
  },
};

/** The tent the brunch is in: left of the teleski, a little way up the slope. Where its floor is, and how high. */
export const TENT = { x: -37, front: -31, back: -41, half: 8, y: ground(-37, -31) + 0.4 };
/** The morning after: the light comes back, and the camera leaves the dance floor for the tent. In seconds. */
function brunch(aspect: number): Shot[] {
  const last = posed(mountainOrbit(1, aspect));
  return [
    { at: 0, pos: last.position, look: last.target },
    { at: 2.2, pos: [-13, TENT.y + 5, 6], look: [TENT.x + 4, TENT.y + 1.5, TENT.back + 4] },
    { at: 3.6, pos: [TENT.x + 7, TENT.y + 3, TENT.front + 14], look: [TENT.x, TENT.y + 1.9, TENT.back + 4], fit: 0.9 },
    // And slowly in on its open side, the whole of it still in the picture.
    {
      at: BRUNCH_SECONDS,
      pos: [TENT.x + 5.5, TENT.y + 2.6, TENT.front + 10],
      look: [TENT.x, TENT.y + 1.9, TENT.back + 4],
      fit: 0.9,
    },
  ];
}
const morning: Track = {
  place: "mountain",
  seconds: BRUNCH_SECONDS,
  at(t, aspect) {
    return {
      pose: shotAt(brunch(aspect), t, aspect),
      night: 1 - inOut(span(t, 0.1, 2)),
      line: t >= 1.4 ? 0 : -1,
      act: "brunch",
      // The dancers have gone home, and the tables in the tent are full.
      cue: inOut(span(t, 0.5, 1.6)),
    };
  },
};

// ---------- the film ----------

export type Film = {
  /** How long it runs when it plays itself. */
  seconds: number;
  /** The places the dots make, in order, and where each stands. The dots leave the hero's sketch for the first. */
  places: readonly { name: PlaceName; seat?: Seat }[];
  at(p: number, aspect: number): Moment;
};

/** The first place's own clock waits out the hero's moment, the names going, before it starts. */
const HERO = OPENING * MOUNTAIN_SECONDS;

/**
 * The story for one guest: the hero, then whichever acts are theirs. With the
 * mountain alone it is that act and nothing else.
 */
export function film(given: readonly Act[]): Film {
  const acts = inOrder(given);
  const seconds = filmSeconds(acts);
  if (acts.length === 1) return { seconds, places: [{ name: "mountain" }], at: momentAt };

  const has = (act: Act) => acts.includes(act);
  const first = acts[0] as Act;
  // The garden is laid out on the terrace's own ground; on its own it is turned to face the sketch.
  const gardenSeat = first === "garden" ? FROM_THE_ROAD : undefined;
  const places: { name: PlaceName; seat?: Seat }[] = [
    ...(has("terrace") ? [{ name: "terrace" as const }] : []),
    ...(has("garden") ? [{ name: "garden" as const, seat: gardenSeat }] : []),
    { name: "mountain", seat: has("garden") ? within(gardenSeat, UP_THE_ROAD) : undefined },
  ];
  const tracks: Track[] = [
    ...(has("terrace") ? [terrace] : []),
    ...(has("garden") ? [garden(has("terrace") ? "walk" : "arrive")] : []),
    first === "mountain" ? mountainFirst : mountain,
    ...(has("brunch") ? [morning] : []),
  ];
  const lines = captionsOf(acts);
  const lineOf = (beat: Beat) =>
    beat.line < 0 ? -1 : lines.findIndex((line) => line.act === beat.act && line.line === beat.line);
  const indexOf = (track: Track) => places.findIndex((place) => place.name === track.place);
  const seatOf = (track: Track) => (places[indexOf(track)] as { seat?: Seat }).seat;
  const last = places.length - 1;

  // The film as stretches of time: each track in turn, and between two that are different places, the dots going from one to the other.
  type Stretch = { from: number; to: number; track: Track; next?: Track; lead: number };
  const stretches: Stretch[] = [];
  let clock = 0;
  tracks.forEach((track, i) => {
    const lead = i === 0 && first !== "mountain" ? HERO : 0;
    stretches.push({ from: clock, to: clock + lead + track.seconds, track, lead });
    clock += lead + track.seconds;
    const next = tracks[i + 1];
    if (next && next.place !== track.place) {
      const turn = track.place === "terrace" && next.place === "garden" ? DOORWAY_SECONDS : TURN_SECONDS;
      stretches.push({ from: clock, to: clock + turn, track, next, lead });
      clock += turn;
    }
  });

  return {
    seconds,
    places,
    at(p, aspect) {
      const t = clamp(p) * seconds;
      const fov = fieldOfView(aspect);
      const stretch = stretches.find((s) => t < s.to) ?? (stretches[stretches.length - 1] as Stretch);
      const { track, next, lead } = stretch;
      const i = indexOf(track);
      const swap = swapAt(t);
      const lift = liftFor(aspect);

      if (next) {
        // On to the next place: the dots go, the camera with them. The place being left runs on meanwhile.
        // The place being come to has its own clock running too, down to 0 as the last of them arrive.
        // Through the door they go at the pace of the walk; through the air they set off and settle gently.
        const byDoor = track.place === "terrace";
        const turn = byDoor ? span(t, stretch.from, stretch.to) : inOut(span(t, stretch.from, stretch.to));
        const a = track.at(track.seconds + (t - stretch.from), aspect);
        const b = next.at(t - stretch.to, aspect);
        const moved = byDoor ? turn : inOut(span(t, stretch.from + (track.stays ?? 0), stretch.to));
        const pose = between(seated(a.pose, seatOf(track)), seated(b.pose, seatOf(next)), moved);
        return {
          camera: { ...pose, fov },
          swap,
          morph: 1,
          from: i,
          to: i + 1,
          turn,
          night: lerp(a.night, b.night, turn),
          // Through the door the line for the way in is already up; through the air there is none.
          caption: byDoor ? lineOf(b) : -1,
          lift,
          car: a.car ?? b.car ?? PARKED,
          cue: [a.cue ?? 0, b.cue ?? 0],
          byDoor,
        };
      }

      const own = Math.max(0, t - stretch.from - lead);
      const beat = track.at(own, aspect);
      const pose = seated(beat.pose, seatOf(track));
      const morph = beat.morph ?? 1;
      const cue = beat.cue ?? 0;
      return {
        camera: { ...pose, fov },
        swap,
        morph,
        // The dots are in this place, with the next ready for them; in the last, they have arrived from the one before.
        // A story with one place and more than one act in it never leaves that place.
        from: i < last || last === 0 ? i : last - 1,
        to: last === 0 ? 0 : i < last ? i + 1 : last,
        turn: i < last || last === 0 ? 0 : 1,
        night: beat.night,
        caption: t < lead ? -1 : lineOf(beat),
        lift: lift * morph,
        car: beat.car ?? PARKED,
        cue: i < last || last === 0 ? [cue, 0] : [1, cue],
        byDoor: false,
      };
    },
  };
}

/** How many metres one CSS pixel covers on the flat sketch's plane. */
export function metresPerPixel(stageHeight: number, aspect: number) {
  return (2 * FLAT.radius * Math.tan((fieldOfView(aspect) * Math.PI) / 360)) / stageHeight;
}
