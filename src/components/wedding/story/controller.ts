import { type SceneKey, type Shot, smooth } from "./acts";
import { loadScene, type Model } from "./geometry";
import { createWorld } from "./scene";

export function shotAt(shots: readonly Shot[], time: number) {
  let index = shots.length - 1;
  while (index > 0 && time < shots[index].start - shots[index].blend) index--;
  const current = shots[index];
  const weight = current.blend ? 1 - smooth((time - current.start + current.blend) / (2 * current.blend)) : 0;
  return { index, current, weight };
}

// Let each camera coast through the overlap instead of holding its first or last frame.
function coast(t: number, blend: number) {
  return t >= blend ? t : (t + blend) ** 2 / (4 * blend);
}

export async function openStory(
  canvas: HTMLCanvasElement,
  shots: readonly Shot[],
  keys: readonly SceneKey[],
  signal: AbortSignal,
) {
  const assets = new Map<number, Model>();
  const pending = new Map<number, AbortController>();
  const failures = new Set<number>();
  const world = createWorld(canvas);
  signal.addEventListener(
    "abort",
    () => {
      for (const controller of pending.values()) controller.abort();
      for (const asset of assets.values()) asset.dispose();
      world.dispose();
    },
    { once: true },
  );

  async function load(index: number) {
    if (!shots[index] || assets.has(index) || pending.has(index) || failures.has(index)) return;
    const controller = new AbortController();
    pending.set(index, controller);
    try {
      const asset = await loadScene(keys[index], controller.signal);
      if (controller.signal.aborted) asset.dispose();
      else assets.set(index, asset);
    } catch {
      if (!controller.signal.aborted) failures.add(index);
    } finally {
      if (pending.get(index) === controller) pending.delete(index);
    }
  }

  // Keep the current set and one neighbour, even after a long seek.
  function prepare(index: number, blending: boolean) {
    const other = blending ? index - 1 : index + 1;
    for (const [i, asset] of assets) {
      if (i !== index && i !== other) {
        asset.dispose();
        assets.delete(i);
      }
    }
    for (const [i, controller] of pending) {
      if (i !== index && i !== other) {
        controller.abort();
        pending.delete(i);
      }
    }
    void load(index);
    void load(other);
  }
  await load(0);
  signal.throwIfAborted();
  if (!assets.has(0)) throw new Error("Scene unavailable");
  const duration = shots[shots.length - 1].end;
  return (time: number, clock: number, x: number, y: number, dt: number) => {
    const { index, current, weight } = shotAt(shots, time);
    prepare(index, weight > 0);
    if (failures.has(index) || (weight > 0 && failures.has(index - 1))) throw new Error("Scene unavailable");
    const asset = assets.get(index),
      before = assets.get(index - 1);
    if (!asset || (weight > 0 && !before)) return false;
    world.begin(time, duration, dt);
    const local = Math.max(0, time - current.start);
    if (weight > 0 && before) {
      const prior = shots[index - 1];
      const delta = time - current.start;
      // Both approaches to the ceremony continue along the same path.
      // Keep one viewpoint while the two sets exchange light and scenery.
      const through = current.part === "walk" || current.part === "aisle";
      const outgoing = prior.end - prior.start - (through ? Math.max(-delta, 0) : coast(-delta, current.blend));
      const incoming = through ? local : coast(delta, current.blend);
      const view = through
        ? time < current.start
          ? { book: before.book, local: outgoing }
          : { book: asset.book, local }
        : undefined;
      world.draw(before, outgoing, clock, x, y, 0, true, view);
      world.draw(asset, incoming, clock, x, y, weight, false, view);
    } else world.draw(asset, local, clock, x, y, 0, false);
    return true;
  };
}
