export type Act = "terrace" | "garden" | "mountain" | "brunch";
export type Line = { eyebrow: string; text: string; turn: string };

const ORDER: readonly Act[] = ["terrace", "garden", "mountain", "brunch"];
export const inOrder = (acts: readonly Act[]): Act[] => ORDER.filter((act) => act === "mountain" || acts.includes(act));

/** Seconds in the 25 fps master. The walk joins the first two acts in one continuous shot. */
export function timeline(acts: readonly Act[]) {
  const terrace = acts.includes("terrace");
  const wedding = acts.includes("garden");
  const road = terrace ? 12.2 : 8.4;
  const mountain = wedding ? road + 7.88 : terrace ? 5.2 : 0;
  const morning = mountain + 11;
  const seconds = morning + (acts.includes("brunch") ? 5 : 0);
  const captions: [number, number][] = [];
  if (terrace) captions.push([0.6, 4.7]);
  if (wedding) captions.push([road - 4.1, road - 0.3], [road + 0.6, mountain - 0.7]);
  captions.push([mountain + 0.5, mountain + 4.2], [mountain + 7, morning - (acts.includes("brunch") ? 0.4 : 0)]);
  if (acts.includes("brunch")) captions.push([morning + 0.45, seconds]);
  return { seconds, captions };
}
