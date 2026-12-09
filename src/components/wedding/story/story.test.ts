import { describe, expect, it } from "vitest";

import { storyFor } from "@/lib/wedding-details.server";

import {
  type Act,
  ARRIVED,
  BRUNCH_SECONDS,
  captionsOf,
  DOORWAY_SECONDS,
  filmSeconds,
  GARDEN_SECONDS,
  type Line,
  LINES_IN,
  MOUNTAIN_SECONDS,
  OPENING,
  TERRACE_SECONDS,
  TURN_SECONDS,
} from "./acts";
import { createCloud, DOT, DOWN, HAIR, NAVY, type Person, SKIN, WHITE } from "./cloud";
import { pairFlat, pairingOrder, type Pool } from "./flat";
import { buildGarden } from "./garden";
import {
  AISLE,
  ALLEY,
  carAt,
  CIRCLE,
  COUPLE,
  DOORWAY,
  DRIVE,
  GATE,
  LAMPS,
  PATH,
  PLAZA_Y,
  ROAD,
  STEPS,
  TO_GATE,
  WAY_LENGTH,
} from "./garden-plan";
import { pitchTent } from "./tent";
import { buildTerrace, TERRACE_FLOORS } from "./terrace";
import { CAPTIONS, film, FLAT, momentAt, TENT, through, towards } from "./timeline";
import { buildWorld, FX, GROUP, ground, LIFTS, MODE, type World } from "./world";

const WIDE = 1440 / 836;
const TALL = 393 / 600;

type Camera = { position: readonly number[]; target: readonly number[] };
/** How fast a camera is going at a time, in metres a second, and how fast it is turning its head, in degrees a second. */
function going(at: (seconds: number) => { camera: Camera }, seconds: number) {
  const dt = 1 / 120;
  const [a, b] = [at(seconds - dt).camera, at(seconds + dt).camera];
  const facing = ({ position, target }: Camera) =>
    Math.atan2((target[0] as number) - (position[0] as number), (target[2] as number) - (position[2] as number));
  const turned = facing(b) - facing(a);
  return {
    speed: Math.hypot(...[0, 1, 2].map((k) => (b.position[k] as number) - (a.position[k] as number))) / (2 * dt),
    turning: (Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned))) * 180) / Math.PI / (2 * dt),
  };
}
/** That a camera comes to rest slowing all the way: it never picks up again, and is never pulled up short. */
function expectToSlowIn(at: (seconds: number) => { camera: Camera }, from: number, to: number) {
  let slowest = Infinity;
  for (let t = from; t <= to; t += 0.02) {
    const { speed } = going(at, t);
    expect(speed).toBeLessThan(slowest + 2);
    expect(speed - going(at, Math.min(to, t + 0.1)).speed).toBeLessThan(4);
    slowest = Math.min(slowest, speed);
  }
  expect(going(at, to - 0.05).speed).toBeLessThan(1.5);
}
/** What a party can be invited to, as the film has it: every mix that makes a different story. */
const EVERY_STORY = [
  ["", "", ""],
  ["preWedding", "", ""],
  ["brunch", "", ""],
  ["wedding", "", ""],
  ["wedding", "brunch", ""],
  ["preWedding", "wedding", ""],
  ["preWedding", "wedding", "brunch"],
] as const;

function seeded() {
  let a = 1;
  return () => {
    a = (a * 16807) % 2147483647;
    return a / 2147483647;
  };
}

describe("the cloud", () => {
  // As many points as a phone gets, the fewer of the two counts in use. With far fewer the party alone would fill it.
  const world = buildWorld(160_000);

  it("uses every point it was given, the same way each time", () => {
    const again = buildWorld(160_000);
    expect(world.position.every(Number.isFinite)).toBe(true);
    expect(world.group.every((group) => group <= GROUP.sky)).toBe(true);
    expect(Array.from(again.position)).toEqual(Array.from(world.position));
    // A full cloud ends on stars; one that ran out early would end on zeros.
    expect(world.look[(world.count - 1) * 4 + 1]).toBe(FX.star);
  });

  it("has the party, the lifts and the sky in it", () => {
    const modes = new Set<number>();
    for (let i = 0; i < world.count; i++) modes.add(world.look[i * 4 + 3] as number);
    expect([...modes].sort()).toEqual([MODE.still, MODE.rider, MODE.dancer, MODE.couple]);
    for (const group of Object.values(GROUP)) expect(world.group.includes(group)).toBe(true);
  });

  it("keeps the stars for the night", () => {
    for (let i = 0; i < world.count; i++) {
      if (world.look[i * 4 + 1] !== FX.star) continue;
      expect(world.day[i * 4 + 3]).toBe(0);
      expect(world.night[i * 4 + 3]).toBeGreaterThan(100);
    }
  });

  it("hangs both cables clear of the ground all the way up", () => {
    for (const lift of LIFTS) {
      for (let t = 0; t <= 1; t += 0.02) {
        const x = lift.a[0] + (lift.b[0] - lift.a[0]) * t;
        const z = lift.a[2] + (lift.b[2] - lift.a[2]) * t;
        const cable = lift.a[1] + (lift.b[1] - lift.a[1]) * t;
        expect(cable - ground(x, z)).toBeGreaterThan(2);
      }
    }
  });
});

describe("a person", () => {
  const drawn = (n: number, extra: Partial<Person> = {}) => {
    const cloud = createCloud(n + 200, 7);
    cloud.person({
      x: 0,
      z: 0,
      yaw: 0.4,
      height: 1.8,
      top: NAVY,
      bottom: NAVY,
      skin: SKIN[1] as [number, number, number],
      hair: HAIR[0] as [number, number, number],
      arms: [DOWN, DOWN],
      n,
      ...extra,
    });
    const used = cloud.used();
    const at = (i: number) => cloud.world.position.subarray(i * 3, i * 3 + 3);
    // A veil is a scatter of fine marks, and not of the dots that make the body.
    const body = [...Array(used).keys()].filter((i) => (cloud.world.look[i * 4] as number) < 0);
    return { cloud, used, at, body, size: -(cloud.world.look[0] as number) };
  };

  it("is made of dots that cover, all of a size, as many as were asked for or a few less", () => {
    for (const n of [150, 1000, 5000]) {
      const { cloud, used, body, size } = drawn(n);
      expect(used).toBeGreaterThan(n * 0.9);
      expect(used).toBeLessThanOrEqual(n);
      expect(body.length).toBe(used);
      for (const i of body) {
        expect(cloud.world.look[i * 4]).toBeCloseTo(-size, 5);
        expect(cloud.world.day[i * 4 + 3]).toBe(255);
        expect(cloud.world.night[i * 4 + 3]).toBe(255);
      }
    }
  });

  it("has bigger dots the fewer it has, so that a guest in a crowd is as solid as the bride", () => {
    const [few, some, many] = [150, 1000, 5000].map((n) => drawn(n));
    expect(few?.size).toBeGreaterThan((some?.size ?? 0) * 1.5);
    expect(some?.size).toBeGreaterThan((many?.size ?? 0) * 1.5);
    // Laid side by side, a figure's dots would cover it more than once over: about 1.8 square metres of person.
    for (const figure of [some, many]) {
      if (!figure) continue;
      const across = figure.size * DOT;
      expect(figure.used * across * across).toBeGreaterThan(2.6);
      expect(figure.used * across * across).toBeLessThan(4.5);
    }
  });

  it("spreads its dots evenly, and does not throw them down to fall in clumps and gaps", () => {
    const { at, body, size } = drawn(1200);
    const nearest = body.map((i) => {
      const a = at(i);
      let best = Infinity;
      for (const j of body) {
        if (j === i) continue;
        const b = at(j);
        best = Math.min(
          best,
          Math.hypot(
            (a[0] as number) - (b[0] as number),
            (a[1] as number) - (b[1] as number),
            (a[2] as number) - (b[2] as number),
          ),
        );
      }
      return best;
    });
    nearest.sort((a, b) => a - b);
    const across = size * DOT;
    // Thrown at random, half of them would lie within a third of a dot of another.
    expect(nearest[Math.floor(nearest.length / 2)]).toBeGreaterThan(across * 0.42);
    expect(nearest[Math.floor(nearest.length * 0.1)]).toBeGreaterThan(across * 0.2);
  });

  it("is lit from above: hair is lightest on the crown of the head", () => {
    const { cloud, at, body } = drawn(4000);
    const tone = (i: number) =>
      (cloud.world.day[i * 4] as number) +
      (cloud.world.day[i * 4 + 1] as number) +
      (cloud.world.day[i * 4 + 2] as number);
    // Hair is far darker than skin, whatever light it is in.
    const hair = body.filter((i) => (at(i)[1] as number) > 1.62 && tone(i) < 120);
    const top = Math.max(...hair.map((i) => at(i)[1] as number));
    const crown = hair.filter((i) => (at(i)[1] as number) > top - 0.03).map(tone);
    const all = hair.map(tone);
    expect(Math.max(...crown)).toBe(Math.max(...all));
    expect(Math.min(...crown)).toBeGreaterThan(Math.min(...all));
    expect(new Set(all).size).toBeGreaterThan(3);
  });

  it("wears a shirt under a dark jacket, and a dress leaves the shoulders bare", () => {
    const suit = drawn(3000);
    const white = suit.body.filter(
      (i) =>
        (suit.cloud.world.day[i * 4] as number) > 150 &&
        (suit.at(i)[1] as number) > 1.05 &&
        (suit.at(i)[1] as number) < 1.45,
    );
    expect(white.length).toBeGreaterThan(12);
    const dress = drawn(3000, { dress: true, top: WHITE, bottom: WHITE });
    const shoulders = dress.body.filter((i) => Math.abs((dress.at(i)[1] as number) - (0.53 + 0.285) * 1.8) < 0.005);
    expect(shoulders.length).toBeGreaterThan(5);
    // Skin, but for the straps: redder than it is blue.
    const bare = shoulders.filter(
      (i) => (dress.cloud.world.day[i * 4] as number) - (dress.cloud.world.day[i * 4 + 2] as number) > 25,
    );
    expect(bare.length / shoulders.length).toBeGreaterThan(0.7);
  });
});

describe("the story by scroll position", () => {
  it("is the mountain alone for a guest with nothing else, exactly as it was", () => {
    const plain = film(["mountain"]);
    expect(plain.seconds).toBe(MOUNTAIN_SECONDS);
    expect(plain.places).toEqual([{ name: "mountain" }]);
    for (const p of [0, 0.1, 0.4, 0.77, 1]) expect(plain.at(p, WIDE)).toEqual(momentAt(p, WIDE));
  });

  it("starts square on to the sketch, with nothing changed", () => {
    const start = momentAt(0, WIDE);
    expect(start.camera.target).toEqual(FLAT.target);
    expect(start.camera.position).toEqual([FLAT.target[0], FLAT.target[1], FLAT.target[2] + FLAT.radius]);
    expect(start).toMatchObject({ swap: 0, morph: 0, night: 0, caption: -1, lift: 0 });
  });

  it("has the dots in place before the sketch starts to lift", () => {
    for (let p = 0; p <= 1; p += 0.005) {
      const moment = momentAt(p, WIDE);
      if (moment.morph > 0) expect(moment.swap).toBe(1);
    }
  });

  it("goes from day to night once, and ends at night", () => {
    expect(momentAt(9 / MOUNTAIN_SECONDS, WIDE).night).toBe(0);
    expect(momentAt(12.5 / MOUNTAIN_SECONDS, WIDE).night).toBe(1);
    expect(momentAt(1, WIDE)).toMatchObject({ morph: 1, night: 1 });
  });

  /** How far round the dance floor the camera is, in turns, from one moment to the next. */
  const swept = (from: number, to: number) => {
    const angle = (p: number) => {
      const { position, target } = momentAt(p, WIDE).camera;
      return Math.atan2(position[0] - target[0], position[2] - target[2]);
    };
    let total = 0;
    let most = -Infinity;
    for (let p = from, was = angle(from); p < to;) {
      p = Math.min(to, p + 0.0005);
      const now = angle(p);
      const step = Math.atan2(Math.sin(now - was), Math.cos(now - was));
      total += step;
      most = Math.max(most, step);
      was = now;
    }
    return { turns: total / (2 * Math.PI), most };
  };

  it("comes straight down from the slope to the dance floor, with no stop at either lift on the way", () => {
    let last = Infinity;
    for (let p = ARRIVED; p <= 11 / MOUNTAIN_SECONDS; p += 0.002) {
      const { position, target } = momentAt(p, WIDE).camera;
      // The party stays in the middle of the picture: the lifts stand well to either side of it.
      expect(Math.abs(target[0])).toBeLessThan(0.01);
      for (const lift of LIFTS) expect(Math.abs(target[0] - (lift.a[0] + lift.b[0]) / 2)).toBeGreaterThan(8);
      const far = Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]);
      expect(far).toBeLessThanOrEqual(last + 1e-9);
      last = far;
    }
    expect(last).toBeLessThan(25);
  });

  it("drifts right as the light goes, then sweeps across the dance floor's front the one way, never stopping", () => {
    const turnsBack = 10.2 / MOUNTAIN_SECONDS;
    const arrives = 11 / MOUNTAIN_SECONDS;
    const leaves = 16 / MOUNTAIN_SECONDS;
    expect(swept(ARRIVED, turnsBack).turns).toBeCloseTo(40 / 360, 3);
    for (const p of [arrives, (arrives + leaves) / 2, leaves])
      momentAt(p, WIDE).camera.target.forEach((value, k) => expect(value).toBeCloseTo([0, 1.9, 0][k] as number, 6));
    // From its right to its left, 50 degrees, and it keeps moving all the way to the last look.
    expect(swept(arrives, leaves).turns).toBeCloseTo(-50 / 360, 3);
    expect(swept(turnsBack + 0.001, 1 - 0.01).most).toBeLessThan(0);
    expect(swept(leaves, 1).turns).toBeCloseTo(-4 / 360, 3);
  });

  it("shows each line in turn, and the last one to the end", () => {
    const seen: number[] = [];
    for (let p = 0; p <= 1.0001; p += 0.002) {
      const { caption } = momentAt(Math.min(p, 1), WIDE);
      if (caption >= 0 && seen[seen.length - 1] !== caption) seen.push(caption);
    }
    expect(seen).toEqual(CAPTIONS.map((_, index) => index));
    expect(momentAt(1, WIDE).caption).toBe(CAPTIONS.length - 1);
  });

  it.each([WIDE, TALL])("never jumps the camera (aspect %f)", (aspect) => {
    let last = momentAt(0, aspect).camera.position;
    for (let p = 0.001; p <= 1; p += 0.001) {
      const next = momentAt(p, aspect).camera.position;
      expect(Math.hypot(next[0] - last[0], next[1] - last[1], next[2] - last[2])).toBeLessThan(4);
      last = next;
    }
  });

  it("stands further back on a narrow screen to keep the slope in", () => {
    const distance = (aspect: number) => {
      const { position, target } = momentAt(0.25, aspect).camera;
      return Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]);
    };
    expect(distance(TALL)).toBeGreaterThan(distance(WIDE));
  });
});

describe("the terrace", () => {
  const terrace = buildTerrace(160_000);

  it("uses every point it was given, the same way each time", () => {
    const again = buildTerrace(160_000);
    expect(terrace.position.every(Number.isFinite)).toBe(true);
    expect(Array.from(again.position)).toEqual(Array.from(terrace.position));
    // A full cloud ends on stars; one that ran out early would have lost the sun and the sea before them.
    expect(terrace.look[(terrace.count - 1) * 4 + 1]).toBe(FX.star);
  });

  it("has room left for a sky of stars, on a phone and on a desktop", () => {
    for (const count of [160_000, 250_000]) {
      const world = buildTerrace(count);
      let stars = 0;
      for (let i = 0; i < count; i++) if (world.day[i * 4 + 3] === 0 && world.look[i * 4 + 1] === FX.star) stars++;
      expect(stars / count).toBeGreaterThan(0.02);
    }
  });

  it("has a part for each of the hero's drawings to turn into", () => {
    for (const group of Object.values(GROUP)) expect(terrace.group.includes(group)).toBe(true);
  });

  it("has dancing in the middle of it, and not only guests standing along its side", () => {
    const pivots = new Set<string>();
    for (let i = 0; i < terrace.count; i++)
      if (terrace.look[i * 4 + 3] === MODE.dancer) pivots.add(`${terrace.move[i * 4]},${terrace.move[i * 4 + 1]}`);
    expect(pivots.size).toBeGreaterThanOrEqual(12);
    // In front of the house, back from the glass.
    for (const pivot of pivots) expect(Number(pivot.split(",")[1])).toBeLessThan(0.6);
  });

  it("stands its guests on the floor, and nobody through the wall of the house or over the edge", () => {
    const [strip, pergola, round] = TERRACE_FLOORS;
    const inside = ([x0, z0, x1, z1]: readonly number[], x: number, z: number) => x > x0 && x < x1 && z > z0 && z < z1;
    for (let i = 0; i < terrace.count; i++) {
      const mode = terrace.look[i * 4 + 3];
      if (mode !== MODE.mingler && mode !== MODE.dancer) continue;
      const [x, y, z] = terrace.position.subarray(i * 3, i * 3 + 3) as unknown as [number, number, number];
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(2.1);
      expect(inside(strip, x, z) || inside(pergola, x, z) || inside(round, x, z)).toBe(true);
    }
  });
});

describe("the garden", () => {
  const garden = buildGarden(160_000);
  const fxOf = (world: World, mode?: number) => {
    const seen = new Set<number>();
    for (let i = 0; i < world.count; i++)
      if (mode === undefined || world.look[i * 4 + 3] === mode) seen.add(world.look[i * 4 + 1] as number);
    return seen;
  };

  it("uses every point it was given, the same way each time", () => {
    const again = buildGarden(160_000);
    expect(garden.position.every(Number.isFinite)).toBe(true);
    expect(Array.from(again.position)).toEqual(Array.from(garden.position));
    // A full cloud ends on what is left over; one that ran out early would have lost the road and the view before that.
    expect(garden.look[(garden.count - 1) * 4 + 1]).toBe(FX.star);
  });

  it("has room to spare, on a phone and on a desktop", () => {
    for (const count of [160_000, 250_000]) {
      const world = buildGarden(count);
      let spare = 0;
      for (let i = 0; i < count; i++) if (world.look[i * 4 + 1] === FX.star) spare++;
      expect(spare / count).toBeGreaterThan(0.012);
    }
  });

  it("has a part for each of the hero's drawings to turn into", () => {
    for (const group of Object.values(GROUP)) expect(garden.group.includes(group)).toBe(true);
  });

  it("has the couple at the rail until they leave, and in the car from then on", () => {
    expect(fxOf(garden).has(FX.until)).toBe(true);
    // The car itself is always there. Only the two in it wait for the cue.
    expect([...fxOf(garden, MODE.car)].sort()).toEqual([FX.none, FX.bulb, FX.after]);
    for (let i = 0; i < garden.count; i++) {
      if (garden.look[i * 4 + 1] !== FX.after) continue;
      expect(garden.look[i * 4 + 3]).toBe(MODE.car);
    }
  });

  it("draws the car about its own middle, small enough to be a car", () => {
    for (let i = 0; i < garden.count; i++) {
      if (garden.look[i * 4 + 3] !== MODE.car) continue;
      const [x, y, z] = garden.position.subarray(i * 3, i * 3 + 3) as unknown as [number, number, number];
      expect(Math.abs(x)).toBeLessThan(1.2);
      expect(Math.abs(z)).toBeLessThan(2.4);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(2);
    }
  });
});

describe("the way the car goes", () => {
  const steps = Array.from({ length: Math.floor(WAY_LENGTH / 0.25) }, (_, i) => carAt(i * 0.25));

  it("starts at the end of the path, goes through the gate and off up the road to the left", () => {
    const [x, y, z] = carAt(0).at;
    expect(x).toBeGreaterThan(PATH.x0);
    expect(x).toBeLessThan(PATH.x1 + 0.5);
    expect(z).toBeLessThan(PATH.z1);
    expect(y).toBeCloseTo(PLAZA_Y, 1);
    const gate = carAt(TO_GATE).at;
    expect(Math.abs(gate[0] - GATE.x)).toBeLessThan(GATE.half - 1);
    expect(gate[2]).toBeCloseTo(DRIVE.gate, 0);
    const end = carAt(WAY_LENGTH).at;
    expect(end[0]).toBeLessThan(-80);
    expect(end[1]).toBeGreaterThan(gate[1] + 3);
  });

  it("waits facing the gate and goes straight to it, and not round the turning circle", () => {
    expect(Math.abs(Math.abs(carAt(0).yaw) - Math.PI)).toBeLessThan(0.1);
    const from = steps.map(({ at }) => Math.hypot(at[0] - CIRCLE.x, at[2] - CIRCLE.z));
    expect(Math.min(...from)).toBeGreaterThan(CIRCLE.island + 0.9);
    // All the way to the gate it stays on the path's own side, and every step takes it nearer.
    const drive = steps.filter(({ at }) => at[2] > DRIVE.gate);
    expect(Math.max(...drive.map(({ at }) => at[0]))).toBeLessThan(PATH.x1);
    for (let i = 1; i < drive.length; i++)
      expect((drive[i] as (typeof drive)[number]).at[2]).toBeLessThan((drive[i - 1] as (typeof drive)[number]).at[2]);
  });

  it("keeps to the right hand lane down the drive, clear of the island and the kerb", () => {
    const { island } = DRIVE;
    for (const { at } of steps) {
      if (at[2] > island.from || at[2] < island.to) continue;
      expect(at[0]).toBeGreaterThan(island.x1 + 0.6);
      if (at[2] < -93) expect(at[0]).toBeLessThan(DRIVE.x1 - 0.8);
    }
  });

  it("never jumps, and never spins on the spot", () => {
    for (let i = 1; i < steps.length; i++) {
      const a = (steps[i - 1] as (typeof steps)[number]).at;
      const b = (steps[i] as (typeof steps)[number]).at;
      expect(Math.hypot(b[0] - a[0], b[2] - a[2])).toBeLessThan(0.3);
      const turn = (steps[i] as (typeof steps)[number]).yaw - (steps[i - 1] as (typeof steps)[number]).yaw;
      expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(0.12);
    }
  });
});

describe("the tent, for a story with the brunch", () => {
  const plain = buildWorld(160_000);
  const pitched = buildWorld(160_000, undefined, pitchTent);
  const count = (world: World, of: (i: number) => boolean) => {
    let n = 0;
    for (let i = 0; i < world.count; i++) if (of(i)) n++;
    return n;
  };
  // The moon is the only thing with no dot by day that is not a star.
  const moon = (world: World) => (i: number) => world.day[i * 4 + 3] === 0 && world.look[i * 4 + 1] === FX.none;

  it("leaves the moon whole, and room for stars", () => {
    expect(count(pitched, moon(pitched))).toBe(count(plain, moon(plain)));
    expect(pitched.look[(pitched.count - 1) * 4 + 1]).toBe(FX.star);
    for (const points of [160_000, 250_000]) {
      const world = buildWorld(points, undefined, pitchTent);
      expect(count(world, (i) => world.look[i * 4 + 1] === FX.star) / points).toBeGreaterThan(0.012);
    }
  });

  it("is full only the morning after, when the party has gone home", () => {
    const after = (world: World) => count(world, (i) => world.look[i * 4 + 1] === FX.after);
    expect(after(plain)).toBe(0);
    expect(after(pitched)).toBeGreaterThan(3000);
    // The same party as without it.
    const party = (world: World) => count(world, (i) => world.look[i * 4 + 1] === FX.until);
    expect(party(pitched)).toBe(party(plain));
  });

  it("stands on its own level ground, left of the teleski", () => {
    expect(TENT.x + TENT.half).toBeLessThan(Math.min(LIFTS[0].a[0], LIFTS[0].b[0]) - 3);
    for (let i = 0; i < pitched.count; i++) {
      if (pitched.look[i * 4 + 1] !== FX.after) continue;
      const [x, y, z] = pitched.position.subarray(i * 3, i * 3 + 3) as unknown as [number, number, number];
      expect(Math.abs(x - TENT.x)).toBeLessThan(TENT.half);
      expect(z).toBeGreaterThan(TENT.back);
      expect(z).toBeLessThan(TENT.front);
      expect(y).toBeGreaterThanOrEqual(TENT.y);
    }
  });
});

describe("who is sent which story", () => {
  const words = (story: { lines: Line[] }) => JSON.stringify(story.lines).toLowerCase();

  it("gives a page with no party behind it the mountain alone", () => {
    expect(storyFor([]).acts).toEqual(["mountain"]);
  });

  it("follows the party's own days, in order", () => {
    expect(storyFor(["wedding"]).acts).toEqual(["garden", "mountain"]);
    expect(storyFor(["brunch", "wedding"]).acts).toEqual(["garden", "mountain", "brunch"]);
    expect(storyFor(["preWedding", "wedding", "brunch"]).acts).toEqual(["terrace", "garden", "mountain", "brunch"]);
    expect(storyFor(["preWedding"]).acts).toEqual(["terrace", "mountain"]);
  });

  it.each(EVERY_STORY)("has words for every line there is a time for (%s)", (...keys) => {
    const story = storyFor(keys.filter(Boolean) as Parameters<typeof storyFor>[0]);
    expect(story.lines).toHaveLength(captionsOf(story.acts).length);
    expect(story.lines).toHaveLength(story.acts.reduce((sum, act) => sum + LINES_IN[act], 0));
  });

  it("says nothing of the pre-wedding or the brunch to a party not invited to them", () => {
    const wedding = words(storyFor(["wedding"]));
    for (const word of [
      "terrace",
      "pre-wedding",
      "thursday",
      "achkout",
      "two nights",
      "brunch",
      "khaymeh",
      "sunday",
      "then",
    ])
      expect(wedding).not.toContain(word);
    expect(words(storyFor(["wedding", "brunch"]))).not.toContain("terrace");
    expect(words(storyFor(["preWedding", "wedding"]))).not.toContain("brunch");
  });
});

describe.each(EVERY_STORY)("a story for a party invited to %s %s %s", (...keys) => {
  const { acts } = storyFor(keys.filter(Boolean) as Parameters<typeof storyFor>[0]);
  const story = film(acts);
  const lines = captionsOf(acts);
  const last = story.places.length - 1;

  it("runs as long as it says, through the places its acts have", () => {
    expect(story.seconds).toBeCloseTo(filmSeconds(acts), 9);
    expect(story.places.map((place) => place.name)).toEqual(acts.filter((act) => act !== "brunch"));
  });

  it("starts square on to the sketch, with nothing changed", () => {
    const start = story.at(0, WIDE);
    start.camera.target.forEach((value, k) => expect(value).toBeCloseTo(FLAT.target[k] as number, 6));
    [FLAT.target[0], FLAT.target[1], FLAT.target[2] + FLAT.radius].forEach((value, k) =>
      expect(start.camera.position[k]).toBeCloseTo(value, 6),
    );
    expect(start).toMatchObject({ swap: 0, morph: 0, from: 0, turn: 0, night: 0, caption: -1, lift: 0 });
  });

  it("has the dots in place before the sketch starts to lift", () => {
    for (let p = 0; p <= 1; p += 0.002) {
      const moment = story.at(p, WIDE);
      if (moment.morph > 0) expect(moment.swap).toBe(1);
    }
  });

  it("makes each place in turn, and never goes back", () => {
    let far = 0;
    for (let p = 0; p <= 1.00001; p += 0.001) {
      const moment = story.at(Math.min(p, 1), WIDE);
      expect(moment.to - moment.from).toBe(last === 0 ? 0 : 1);
      if (moment.turn > 0) expect(moment.morph).toBe(1);
      const now = moment.from + moment.turn;
      expect(now).toBeGreaterThanOrEqual(far - 1e-9);
      far = now;
    }
    expect(far).toBe(last);
  });

  it("shows each line in turn, and none while the dots are in the air between places", () => {
    const seen: number[] = [];
    for (let p = 0; p <= 1.00001; p += 0.0005) {
      const moment = story.at(Math.min(p, 1), WIDE);
      if (moment.turn > 0 && moment.turn < 1 && !moment.byDoor) expect(moment.caption).toBe(-1);
      if (moment.caption >= 0 && seen[seen.length - 1] !== moment.caption) seen.push(moment.caption);
    }
    expect(seen).toEqual(lines.map((_, index) => index));
    expect(story.at(1, WIDE).caption).toBe(lines.length - 1);
  });

  it("gets dark once, for the party on the mountain", () => {
    const steps = Array.from({ length: 2001 }, (_, i) => story.at(i / 2000, WIDE));
    let nights = 0;
    steps.forEach((moment, i) => {
      // Dusk on the terrace is not night.
      if (moment.night > 0.7 && (steps[i - 1]?.night ?? 0) <= 0.7) nights++;
      if (story.places[moment.turn < 1 ? moment.from : moment.to]?.name !== "mountain")
        expect(moment.night).toBeLessThan(0.6);
    });
    expect(nights).toBe(1);
    // It ends in the dark, under the moon; or, with the brunch, in the light of the morning after.
    expect(story.at(1, WIDE).night).toBe(acts.includes("brunch") ? 0 : 1);
  });

  it.each([WIDE, TALL])("never jumps the camera (aspect %f)", (aspect) => {
    let was = story.at(0, aspect).camera;
    for (let p = 0.0005; p <= 1; p += 0.0005) {
      const next = story.at(p, aspect).camera;
      for (const which of ["position", "target"] as const) {
        const [a, b] = [was[which], next[which]];
        expect(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])).toBeLessThan(which === "position" ? 4 : 8);
      }
      was = next;
    }
  });

  it("never looks from where it stands", () => {
    for (let p = 0; p <= 1; p += 0.001) {
      const { position, target } = story.at(p, TALL).camera;
      expect(Math.hypot(target[0] - position[0], target[1] - position[1], target[2] - position[2])).toBeGreaterThan(1);
    }
  });
});

describe("the whole story, from the terrace to the brunch", () => {
  const acts: Act[] = ["terrace", "garden", "mountain", "brunch"];
  const story = film(acts);
  /** The film at a time in seconds. */
  const at = (seconds: number, aspect = WIDE) => story.at(seconds / story.seconds, aspect);
  const opening = OPENING * MOUNTAIN_SECONDS;
  const door = opening + TERRACE_SECONDS;
  const alley = door + DOORWAY_SECONDS;
  const rail = alley + GARDEN_SECONDS.walk;
  const road = rail + GARDEN_SECONDS.leave;

  it("is dusk on the terrace and never night, and broad day for the ceremony", () => {
    const dusk = at(door - 0.2).night;
    expect(dusk).toBeGreaterThan(0.5);
    expect(dusk).toBeLessThan(0.6);
    expect(at(alley + 0.1).night).toBeGreaterThan(0.4);
    expect(at(alley + 4).night).toBe(0);
    expect(at(rail - 1).night).toBe(0);
  });

  it("keeps the camera off the floor and out of the house while it is on the terrace", () => {
    for (let t = opening + TERRACE_SECONDS * 0.5; t <= door; t += 0.05) {
      const [x, y, z] = at(t).camera.position;
      expect(y).toBeGreaterThan(1.5);
      // The house's face is at z = -3 as far along as the pergola, and the pergola's own back wall at -6.5.
      expect(z).toBeGreaterThan(x < 6.3 ? -3 : -6.5);
    }
  });

  it("goes out by the door in the back of the pergola, and down the middle of the alley", () => {
    let through = false;
    for (let t = door - 3; t <= alley + 3.3; t += 0.02) {
      const [x, y, z] = at(t).camera.position;
      // Through the wall at the back of the pergola only where the door is, and under its head.
      if (Math.abs(z - DOORWAY.z) < 0.3) {
        through = true;
        expect(x).toBeGreaterThan(DOORWAY.x0 + 0.3);
        expect(x).toBeLessThan(DOORWAY.x1 - 0.3);
        expect(y).toBeLessThan(DOORWAY.top - 0.5);
      }
      if (z < ALLEY.from && z > ALLEY.to) {
        expect(x).toBeGreaterThan(ALLEY.x0 + 0.8);
        expect(x).toBeLessThan(ALLEY.x1 - 0.8);
        expect(y).toBeLessThan(ALLEY.top - 1);
      }
      expect(y).toBeGreaterThan(1.5);
    }
    expect(through).toBe(true);
  });

  it("walks through the door in one go: facing it as the dots start through, in the alley as the last arrive", () => {
    const facing = at(door).camera;
    expect(facing.position[2]).toBeGreaterThan(DOORWAY.z + 4);
    expect(facing.target[2]).toBeLessThan(facing.position[2] - 4);
    expect(Math.abs(facing.target[0] - (DOORWAY.x0 + DOORWAY.x1) / 2)).toBeLessThan(0.3);
    expect(at(alley).camera.position[2]).toBeLessThan(ALLEY.from);
    // It does not stop on the way: every tenth of a second takes it further in, to the top of the steps and on.
    for (let t = door; t < alley + 1.2; t += 0.1)
      expect(at(t + 0.1).camera.position[2]).toBeLessThan(at(t).camera.position[2] - 0.15);
    // The dots go through with it, at its pace, and only here do they go by a door.
    expect(at(door + DOORWAY_SECONDS / 2)).toMatchObject({ from: 0, to: 1, byDoor: true });
    expect(at(door + DOORWAY_SECONDS / 2).turn).toBeCloseTo(0.5, 6);
    expect(at(door - 0.1).byDoor).toBe(false);
    expect(at(alley + 0.1).byDoor).toBe(false);
    expect(at(road + 1).byDoor).toBe(false);
  });

  it("goes round to the door in one move: it never stops on the way, and never snaps its head round", () => {
    for (let t = door - 2; t <= alley + 1; t += 0.02) {
      const { speed, turning } = going(at, t);
      expect(speed).toBeGreaterThan(5);
      expect(turning).toBeLessThan(120);
    }
  });

  it("is quick down the alley, and slower all the way from the foot of the steps to the two of them", () => {
    expect(going(at, alley + 0.2).speed).toBeGreaterThan(20);
    expectToSlowIn(at, alley + 0.5, rail);
    for (let t = alley; t <= rail; t += 0.02) expect(going(at, t).turning).toBeLessThan(90);
  });

  it("shows the alley through the door only once the camera has turned to it", () => {
    expect(at(door - 2).cue[0]).toBe(0);
    expect(at(door - 0.5).cue[0]).toBe(1);
    expect(at(door + DOORWAY_SECONDS / 2).cue[0]).toBe(1);
    const terrace = buildTerrace(160_000);
    const garden = buildGarden(160_000);
    let shown = 0;
    for (let i = 0; i < terrace.count; i++) {
      const [x, y, z] = terrace.position.subarray(i * 3, i * 3 + 3) as unknown as [number, number, number];
      // Behind the pergola's back wall, where the room and the alley are.
      if (x < ALLEY.x0 - 0.1 || x > ALLEY.x1 + 0.3 || z > DOORWAY.z - 0.05 || z < STEPS.to - 0.1 || y > ALLEY.top + 0.1)
        continue;
      expect([FX.after, FX.late]).toContain(terrace.look[i * 4 + 1]);
      shown++;
    }
    expect(shown).toBeGreaterThan(1000);
    // What it shows there is what the garden has there: a lamp where each lamp hangs.
    const mid = (ALLEY.x0 + ALLEY.x1) / 2;
    const lampAt = (world: World, fx: number, z: number) => {
      for (let i = 0; i < world.count; i++) {
        if (world.look[i * 4 + 1] !== fx) continue;
        const [x, y, zz] = world.position.subarray(i * 3, i * 3 + 3) as unknown as [number, number, number];
        if (Math.hypot(x - mid, y - 2.6, zz - z) < 0.15) return true;
      }
      return false;
    };
    for (const z of LAMPS) {
      expect(lampAt(terrace, FX.late, z)).toBe(true);
      expect(lampAt(garden, FX.bulb, z)).toBe(true);
    }
  });

  it("comes up onto the plaza and stops in front of the two of them, above the guests' heads", () => {
    const { position, target } = at(rail - 0.01).camera;
    expect(position[1]).toBeGreaterThan(PLAZA_Y + 1.5);
    expect(position[0]).toBeLessThan(COUPLE[0] - 3);
    expect(Math.abs(position[2] - AISLE)).toBeLessThan(0.5);
    expect(Math.hypot(target[0] - COUPLE[0], target[2] - COUPLE[2])).toBeLessThan(0.5);
  });

  it("has them at the rail for the ceremony, and in the car when it pulls away", () => {
    expect(at(rail - 1).cue[0]).toBe(0);
    expect(at(rail + 2).cue[0]).toBe(1);
    const parked = at(rail + 1).car;
    const moving = at(rail + 3.5).car;
    expect(Math.hypot(moving[0] - parked[0], moving[2] - parked[2])).toBeGreaterThan(20);
    // On the drive, short of the gate, as the dots start to leave for the mountain: they follow it out.
    expect(at(road).car[2]).toBeGreaterThan(DRIVE.gate + 20);
    expect(at(road).car[2]).toBeLessThan(DRIVE.gate + 40);
    // And through the gate with the camera still on it, before the camera looks up the hill.
    const out = at(road + 1.15);
    expect(out.car[2]).toBeLessThan(DRIVE.gate);
    expect(Math.hypot(out.camera.target[0] - out.car[0], out.camera.target[2] - out.car[2])).toBeLessThan(6);
  });

  it("goes out through the gate behind the car, and not over the wall beside it", () => {
    let through = false;
    for (let t = road; t <= road + TURN_SECONDS; t += 0.02) {
      const moment = at(t);
      const [x, , z] = moment.camera.position;
      if (Math.abs(z - DRIVE.gate) > 0.6) continue;
      through = true;
      expect(Math.abs(x - GATE.x)).toBeLessThan(GATE.half - 0.4);
      // The car is ahead of it, already out on the road.
      expect(moment.car[2]).toBeLessThan(DRIVE.gate - 3);
    }
    expect(through).toBe(true);
  });

  it("follows the car down the drive from behind it, clear of the island", () => {
    for (let t = rail + 2.9; t <= road; t += 0.05) {
      const moment = at(t);
      const [x, y, z] = moment.camera.position;
      expect(z).toBeGreaterThan(moment.car[2] + 3);
      expect(x).toBeGreaterThan(DRIVE.island.x1 + 0.5);
      expect(y - moment.car[1]).toBeGreaterThan(2);
    }
  });

  it("finds the mountain up the road the car took, facing the way it went", () => {
    const moment = at(road + TURN_SECONDS + 0.01);
    const car = at(road + TURN_SECONDS - 0.01).car;
    const { position, target } = moment.camera;
    // Looking up the road, to the left as the gate is left: the way the car has gone, a little way up it.
    expect(target[0]).toBeLessThan(position[0] - 50);
    expect(car[0]).toBeLessThan(position[0] - 25);
    expect(car[2]).toBeLessThan(ROAD.z0);
    expect(moment).toMatchObject({ from: 1, to: 2, turn: 1, morph: 1, night: 0 });
  });

  it("is the mountain as every guest sees it, only stood somewhere else", () => {
    const seat = story.places[2]?.seat;
    expect(seat).toBeDefined();
    if (!seat) return;
    for (const clock of [0.45, 0.6, 0.8, 1]) {
      const here = at(road + TURN_SECONDS + (clock - ARRIVED) * MOUNTAIN_SECONDS);
      const alone = momentAt(clock, WIDE);
      expect(here.night).toBeCloseTo(alone.night, 6);
      const c = Math.cos(seat.turn);
      const s = Math.sin(seat.turn);
      const [x, y, z] = alone.camera.position;
      expect(here.camera.position[0]).toBeCloseTo(c * x + s * z + seat.at[0], 4);
      expect(here.camera.position[1]).toBeCloseTo(y + seat.at[1], 4);
      expect(here.camera.position[2]).toBeCloseTo(-s * x + c * z + seat.at[2], 4);
    }
  });

  it("sends the party home by morning in a story that never leaves the mountain, too", () => {
    const short = film(["mountain", "brunch"]);
    expect(short.places).toEqual([{ name: "mountain", seat: undefined }]);
    expect(short.at(0.5, WIDE)).toMatchObject({ from: 0, to: 0, turn: 0, cue: [0, 0] });
    expect(short.at(1, WIDE)).toMatchObject({ from: 0, to: 0, turn: 0, cue: [1, 0], night: 0 });
  });

  it("ends the morning after, at the tent, with the party gone home", () => {
    const end = at(story.seconds);
    expect(end).toMatchObject({ night: 0, turn: 1, caption: captionsOf(acts).length - 1 });
    expect(end.cue[1]).toBe(1);
    // Until the morning the party is still there.
    expect(at(story.seconds - BRUNCH_SECONDS - 1).cue[1]).toBe(0);
  });
});

describe("a story that starts at the white gate", () => {
  const acts: Act[] = ["garden", "mountain"];
  const story = film(acts);
  const at = (seconds: number, aspect = WIDE) => story.at(seconds / story.seconds, aspect);
  const opening = OPENING * MOUNTAIN_SECONDS;
  /** The garden's own ground, from where the film has stood it. */
  const local = ([x, y, z]: readonly number[]): [number, number, number] => {
    const seat = story.places[0]?.seat;
    if (!seat) return [x as number, y as number, z as number];
    const c = Math.cos(seat.turn);
    const s = Math.sin(seat.turn);
    const dx = (x as number) - seat.at[0];
    const dz = (z as number) - seat.at[2];
    return [c * dx - s * dz, (y as number) - seat.at[1], s * dx + c * dz];
  };

  it("comes in from the road through the gate, and not through the wall beside it", () => {
    expect(local(at(opening).camera.position)[2]).toBeLessThan(ROAD.z1);
    let through = false;
    for (let t = opening; t <= opening + GARDEN_SECONDS.arrive; t += 0.02) {
      const [x, , z] = local(at(t).camera.position);
      if (Math.abs(z - DRIVE.gate) > 0.6) continue;
      through = true;
      expect(Math.abs(x - GATE.x)).toBeLessThan(GATE.half - 0.4);
    }
    expect(through).toBe(true);
  });

  it("walks the left hand lane, clear of the island, and stays above the guests' heads", () => {
    for (let t = opening + 3.3; t <= opening + GARDEN_SECONDS.arrive; t += 0.05) {
      const [x, y, z] = local(at(t).camera.position);
      if (z < DRIVE.island.from && z > DRIVE.island.to) expect(x).toBeLessThan(DRIVE.island.x0 - 0.5);
      expect(y).toBeGreaterThan(PLAZA_Y + 1.5);
    }
  });

  it("comes round onto the aisle slower all the way to the two of them", () => {
    expectToSlowIn(at, opening + 5.9, opening + GARDEN_SECONDS.arrive);
    for (let t = opening + 5.4; t <= opening + GARDEN_SECONDS.arrive; t += 0.02)
      expect(going(at, t).turning).toBeLessThan(90);
  });

  it("is day from start to the mountain, and has no pre-wedding in it", () => {
    for (let t = 0; t <= opening + GARDEN_SECONDS.arrive + GARDEN_SECONDS.leave; t += 0.25) expect(at(t).night).toBe(0);
    expect(story.places.map((place) => place.name)).not.toContain("terrace");
  });
});

describe("a value run through keys", () => {
  it("passes through each of them, and rests on the ends", () => {
    const times = [0, 1, 3, 4];
    const values = [0, 2, 3, 3];
    times.forEach((time, i) => expect(through(times, values, time)).toBeCloseTo(values[i] as number, 9));
    expect(through(times, values, -1)).toBe(0);
    expect(through(times, values, 9)).toBe(3);
  });

  it("never goes past the keys on the way", () => {
    const times = [0, 1, 1.2, 4];
    const values = [0, 10, 10.1, 0];
    for (let t = 0; t <= 4; t += 0.01) {
      const value = through(times, values, t);
      expect(value).toBeGreaterThanOrEqual(-1e-9);
      expect(value).toBeLessThanOrEqual(10.1 + 1e-9);
    }
  });
});

describe("the hand-over between the sketch and the dots", () => {
  it("moves at the rate given, and stops on the goal", () => {
    expect(towards(0, 1, 2, 0.25)).toBe(0.5);
    expect(towards(0.9, 1, 2, 0.25)).toBe(1);
    expect(towards(0.3, 0, 2, 0.25)).toBe(0);
  });

  it("is there at once when the rate has no limit", () => {
    expect(towards(0.7, 0, Infinity, 0.016)).toBe(0);
  });

  // After a resize the rate is infinite, and a frame can come stamped no later than the last.
  it.each([0, -0.004])("stays where it is on a frame with no time in it (%f s)", (dt) => {
    expect(towards(1, 0, Infinity, dt)).toBe(1);
    expect(towards(0, 0, 1000 / 280, dt)).toBe(0);
  });
});

describe("where each point starts on the sketch", () => {
  const world = buildWorld(6_000);
  const order = pairingOrder(world);
  /** A drawing that is one short row of red pixels at height `y`. */
  const row = (y: number): Pool => {
    const points = new Float32Array(40);
    const inks = new Uint8Array(80);
    for (let i = 0; i < 20; i++) {
      points.set([i - 10, y], i * 2);
      inks.set([155, 13, 23, 255], i * 4);
    }
    return { points, inks, sizes: new Float32Array(20).fill(0.5) };
  };
  const { flat, ink } = pairFlat(world, order, [row(100), row(0), row(-100)], 800, 600, seeded());
  const where = (group: number) => {
    const ys: number[] = [];
    for (let i = 0; i < world.count; i++) if (world.group[i] === group) ys.push(flat[i * 3 + 1] as number);
    return ys;
  };

  it("puts every part of the place on its own drawing", () => {
    for (const [group, y] of [
      [GROUP.left, 100],
      [GROUP.right, 0],
      [GROUP.party, -100],
    ] as const) {
      expect(where(group).every((value) => Math.abs(value - y) < 1)).toBe(true);
    }
  });

  it("takes the drawing's colour, and gives each of its pixels one dot and no more", () => {
    const dots = new Map<string, number>();
    for (let i = 0; i < world.count; i++) {
      if (world.group[i] === GROUP.sky) {
        expect(flat[i * 3 + 2]).toBe(0);
        continue;
      }
      expect(Array.from(ink.subarray(i * 4, i * 4 + 4))).toEqual([155, 13, 23, 255]);
      if (flat[i * 3 + 2] === 0) continue;
      const pixel = `${flat[i * 3]},${flat[i * 3 + 1]}`;
      dots.set(pixel, (dots.get(pixel) ?? 0) + 1);
    }
    // Three drawings of twenty pixels each.
    expect(dots.size).toBe(60);
    expect([...dots.values()].every((count) => count === 1)).toBe(true);
  });

  it("makes a dot just big enough to fill its pixel", () => {
    const sizes = new Set(Array.from(flat.filter((_, index) => index % 3 === 2)).filter((size) => size > 0));
    expect([...sizes]).toEqual([expect.closeTo(0.56, 2)]);
  });

  it("spreads its dots over the whole drawing when it has fewer points than pixels", () => {
    const few = buildWorld(40);
    const spread = pairFlat(few, pairingOrder(few), [row(100), row(0), row(-100)], 800, 600, seeded());
    for (const group of [GROUP.left, GROUP.right, GROUP.party]) {
      const xs: number[] = [];
      for (let i = 0; i < few.count; i++) if (few.group[i] === group) xs.push(spread.flat[i * 3] as number);
      if (xs.length < 3) continue;
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(10);
    }
  });

  it("leaves a part unseen when its drawing could not be read", () => {
    const empty: Pool = { points: new Float32Array(0), inks: new Uint8Array(0), sizes: new Float32Array(0) };
    const blank = pairFlat(world, order, [empty, empty, empty], 800, 600, seeded());
    expect(blank.flat.filter((_, index) => index % 3 === 2).every((value) => value === 0)).toBe(true);
  });
});
