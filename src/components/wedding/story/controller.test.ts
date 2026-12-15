import { BufferGeometry, DataTexture } from "three";
import { afterEach, expect, it, vi } from "vitest";

import { timeline } from "./acts";
import { openStory, shotAt } from "./controller";
import { loadScene } from "./geometry";
import { createWorld } from "./scene";

vi.mock("./geometry", () => ({ loadScene: vi.fn() }));
vi.mock("./scene", () => ({ createWorld: vi.fn() }));
afterEach(() => vi.resetAllMocks());

it("keeps both sets in view across the walk and drive transitions", () => {
  for (const { shots } of [timeline(["terrace", "garden"]), timeline(["garden"])]) {
    const join = shots[1].start;
    expect(shotAt(shots, join - 0.3).index).toBe(0);
    expect(shotAt(shots, join).weight).toBeCloseTo(0.5);
    expect(shotAt(shots, join + 0.3)).toMatchObject({ index: 1, weight: 0 });
    const drive = shots[2].start;
    expect(shotAt(shots, drive).weight).toBeCloseTo(0.5);
    expect(shotAt(shots, drive + shots[2].blend + 0.01).weight).toBe(0);
  }
});

async function rehearsal() {
  const { shots } = timeline(["terrace", "garden", "brunch"]);
  const keys = shots.map(({ part }) => ({ part, key: "sample" }));
  const signal = new AbortController();
  const dispose = vi.fn();
  vi.mocked(loadScene).mockImplementation(async () => ({
    dispose,
    geometry: new BufferGeometry(),
    dots: new BufferGeometry(),
    poses: new DataTexture(),
    frames: 1,
    book: { camera: [], step: 1, chapter: 0, palette: [], sun: [0, 0, 1], radius: 1, center: null },
  }));
  const world = { draw: vi.fn(), begin: vi.fn(), dispose: vi.fn() };
  vi.mocked(createWorld).mockReturnValue(world);
  const draw = await openStory(document.createElement("canvas"), shots, keys, signal.signal);
  return { shots, draw, world, dispose, signal };
}

it("lets both cameras move while one drawing becomes the next", async () => {
  const { shots, draw, world, signal } = await rehearsal();
  for (const [index, shot] of shots.entries()) {
    if (!index) continue;
    const prior = shots[index - 1];
    const times = [];
    for (const delta of [-0.1, 0, 0.1]) {
      const t = shot.start + delta;
      if (!draw(t, t, 0, 0, 0.04)) {
        await Promise.resolve();
        expect(draw(t, t, 0, 0, 0.04)).toBe(true);
      }
      const [a, b] = world.draw.mock.calls.slice(-2);
      if (shot.part === "walk") {
        expect(a[7]).toBeDefined();
        expect(a[7]).toBe(b[7]);
      } else {
        expect(a[7]).toBeUndefined();
        expect(b[7]).toBeUndefined();
        expect(a[1]).toBeLessThan(prior.end - prior.start);
        expect(b[1]).toBeGreaterThan(0);
        times.push([a[1], b[1]]);
      }
    }
    for (let i = 1; i < times.length; i++) {
      expect(times[i][0]).toBeGreaterThan(times[i - 1][0]);
      expect(times[i][1]).toBeGreaterThan(times[i - 1][1]);
    }
  }
  signal.abort();
});

it("loads only one scene ahead and releases both models on a long seek", async () => {
  const { draw, dispose, signal, world } = await rehearsal();
  expect(draw(0, 0, 0, 0, 0)).toBe(true);
  await Promise.resolve();
  expect(loadScene).toHaveBeenCalledTimes(2);
  expect(draw(6.12, 1, 0, 0, 0.02)).toBe(true);
  expect(draw(34, 1, 0, 0, 0.02)).toBe(false);
  expect(dispose).toHaveBeenCalledTimes(2);
  await Promise.resolve();
  expect(draw(34, 1, 0, 0, 0.02)).toBe(true);
  expect(vi.mocked(loadScene).mock.calls.map(([key]) => key.part)).toEqual(["terrace", "walk", "brunch"]);
  signal.abort();
  expect(dispose).toHaveBeenCalledTimes(3);
  expect(world.dispose).toHaveBeenCalledOnce();
});
