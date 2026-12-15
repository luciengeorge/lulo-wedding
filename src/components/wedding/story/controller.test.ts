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
    expect(shotAt(shots, drive + 0.3).weight).toBe(0);
  }
});

it("loads only one scene ahead and releases both models on a long seek", async () => {
  const { shots } = timeline(["terrace", "garden", "brunch"]);
  const keys = shots.map(({ part }) => ({ part, key: "sample" }));
  const signal = new AbortController();
  const dispose = vi.fn();
  vi.mocked(loadScene).mockImplementation(async () => ({
    dispose,
    geometry: new BufferGeometry(),
    poses: new DataTexture(),
    frames: 1,
    book: { camera: [], step: 1, chapter: 0, palette: [], sun: [0, 0, 1], radius: 1, center: null },
  }));
  const world = { draw: vi.fn(), begin: vi.fn(), dispose: vi.fn() };
  vi.mocked(createWorld).mockReturnValue(world);
  const draw = await openStory(document.createElement("canvas"), shots, keys, signal.signal);
  expect(draw(0, 0, 0, 0, 0)).toBe(true);
  await Promise.resolve();
  expect(loadScene).toHaveBeenCalledTimes(2);
  expect(draw(6.12, 1, 0, 0, 0.02)).toBe(true);
  const views = world.draw.mock.calls.slice(-2).map((args) => args[7]);
  expect(views[0]).toBeDefined();
  expect(views[0]).toBe(views[1]);
  expect(draw(34, 1, 0, 0, 0.02)).toBe(false);
  expect(dispose).toHaveBeenCalledTimes(2);
  await Promise.resolve();
  expect(draw(34, 1, 0, 0, 0.02)).toBe(true);
  expect(vi.mocked(loadScene).mock.calls.map(([key]) => key.part)).toEqual(["terrace", "walk", "brunch"]);
  signal.abort();
  expect(dispose).toHaveBeenCalledTimes(3);
  expect(world.dispose).toHaveBeenCalledOnce();
});
