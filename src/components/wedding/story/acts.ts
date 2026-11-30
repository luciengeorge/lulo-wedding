/**
 * What a story is made of, and how long each part runs. Small and on its own,
 * so that the page can know how long a guest's story is, and which lines of
 * text it has, without loading what draws it.
 *
 * Not every guest gets every act: the page's loader decides
 * (src/lib/functions/home-content.ts). In order: the terrace, for the
 * pre-wedding; the garden, for the ceremony and the drive away from it; the
 * mountain, which every story has; and the brunch on the mountain the morning
 * after.
 */
export type Act = "terrace" | "garden" | "mountain" | "brunch";
/** The places the dots make. The brunch is on the mountain. */
export type PlaceName = "terrace" | "garden" | "mountain";

/** A line of text that comes up as the story runs: a small heading, a sentence, and its second half in colour. */
export type Line = { eyebrow: string; text: string; turn: string };

const ORDER: readonly Act[] = ["terrace", "garden", "mountain", "brunch"];
/** A story's acts in the order they run, the mountain always among them. */
export const inOrder = (acts: readonly Act[]): Act[] => ORDER.filter((act) => act === "mountain" || acts.includes(act));

/** The mountain's running time when it is the whole story, the hero's own moment at its start included. */
export const MOUNTAIN_SECONDS = 30;
/** The hero's moment: the names going, before the dots leave the sketch. As a share of the mountain's time. */
export const OPENING = 1.4 / MOUNTAIN_SECONDS;
/** Where the mountain picks up when another place has come before it: the dots have already left the sketch. */
export const ARRIVED = 8.4 / MOUNTAIN_SECONDS;
/** The terrace's running time, from the dots leaving the sketch to the door at the back of the pergola. */
export const TERRACE_SECONDS = 11.8;
/**
 * The garden's: `walk` down the alley and up to the plaza, for a guest who
 * comes from the terrace, or `arrive` through the gate and down the drive, for
 * one whose story starts here; then `leave`, the car down the drive, for both.
 */
export const GARDEN_SECONDS = { walk: 6.9, arrive: 18.8, leave: 6.4 } as const;
export const BRUNCH_SECONDS = 7.5;
/** How long the dots take to go from one place to the next. Through a doorway it is quicker. */
export const TURN_SECONDS = 3;
export const DOORWAY_SECONDS = 2;

/** How many lines of text each act has. Their timing is in timeline.ts, and the words in wedding-details.server.ts. */
export const LINES_IN: Record<Act, number> = { terrace: 2, garden: 3, mountain: 4, brunch: 1 };

/** How long the story runs when it plays itself. */
export function filmSeconds(given: readonly Act[]): number {
  const acts = inOrder(given);
  const brunch = acts.includes("brunch") ? BRUNCH_SECONDS : 0;
  const terrace = acts.includes("terrace");
  const garden = acts.includes("garden");
  if (!terrace && !garden) return MOUNTAIN_SECONDS + brunch;
  return (
    OPENING * MOUNTAIN_SECONDS +
    (terrace ? TERRACE_SECONDS : 0) +
    (terrace && garden ? DOORWAY_SECONDS : 0) +
    (garden ? (terrace ? GARDEN_SECONDS.walk : GARDEN_SECONDS.arrive) + GARDEN_SECONDS.leave : 0) +
    TURN_SECONDS +
    (1 - ARRIVED) * MOUNTAIN_SECONDS +
    brunch
  );
}

/** The story's lines of text in order, each by its act and its place among that act's own. */
export function captionsOf(acts: readonly Act[]): { act: Act; line: number }[] {
  return inOrder(acts).flatMap((act) => Array.from({ length: LINES_IN[act] }, (_, line) => ({ act, line })));
}
