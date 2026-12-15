export type Act = "terrace" | "garden" | "mountain" | "brunch";
export type Line = { eyebrow: string; text: string; turn: string };

const ORDER: readonly Act[] = ["terrace", "garden", "mountain", "brunch"];
export const inOrder = (acts: readonly Act[]): Act[] => ORDER.filter((act) => act === "mountain" || acts.includes(act));

export type Shot = { part: string; start: number; end: number; blend: number };
export type SceneKey = { part: string; key: string };

export function timeline(acts: readonly Act[]) {
  const terrace = acts.includes("terrace");
  const wedding = acts.includes("garden");
  const shots: Shot[] = [];
  let frames = 0;
  function add(part: string, count: number, blend = 0) {
    const start = frames / 25;
    frames += count;
    shots.push({ part, start, end: frames / 25, blend });
  }
  if (terrace) add("terrace", wedding ? 155 : 130);
  if (wedding) {
    if (terrace) add("walk", 150, 0.17);
    else {
      add("arrival", 111);
      add("aisle", 99, 0.22);
    }
  }
  const road = frames / 25;
  if (wedding) {
    add("drive", 123, 0.24);
    add("convoy", 74, 0.14);
  }
  const mountain = frames / 25;
  add("mountain", 275, frames ? 0.29 : 0);
  const morning = frames / 25;
  if (acts.includes("brunch")) add("brunch", 125, 0.35);
  const seconds = frames / 25;
  const captions: [number, number][] = [];
  if (terrace) captions.push([0.6, 4.7]);
  if (wedding) captions.push([road - 4.1, road - 0.3], [road + 0.6, mountain - 0.7]);
  captions.push([mountain + 0.5, mountain + 4.2], [mountain + 7, morning - (acts.includes("brunch") ? 0.4 : 0)]);
  if (acts.includes("brunch")) captions.push([morning + 0.45, seconds]);
  return { shots, seconds, captions };
}

export function smooth(n: number) {
  const t = Math.max(0, Math.min(1, n));
  return t * t * (3 - 2 * t);
}
