import { describe, expect, it, vi } from "vitest";

import { type Act, inOrder, timeline } from "@/components/wedding/story/acts";
import { storyFor } from "@/lib/wedding-details.server";

import { chapters, filmFor } from "./story-film.server";

const cuts: [Act[], string[], number][] = [
  [[], ["mountain"], 11],
  [["brunch"], ["mountain", "brunch"], 16],
  [["terrace"], ["terrace", "mountain"], 16.2],
  [["terrace", "brunch"], ["terrace", "mountain", "brunch"], 21.2],
  [["garden"], ["arrival", "road", "mountain"], 27.28],
  [["garden", "brunch"], ["arrival", "road", "mountain", "brunch"], 32.28],
  [["terrace", "garden"], ["opening", "road", "mountain"], 31.08],
  [["terrace", "garden", "brunch"], ["opening", "road", "mountain", "brunch"], 36.08],
];

describe("the invitation's film", () => {
  it.each(cuts)("only unlocks the invited chapters for %j", (optional, parts, length) => {
    const { acts, lines } = storyFor(
      optional.map((act) => {
        if (act === "terrace") return "preWedding";
        if (act === "garden") return "wedding";
        return "brunch";
      }),
    );
    expect(acts).toEqual(inOrder(optional));
    expect(chapters(acts)).toEqual(parts);
    const { seconds, captions } = timeline(acts);
    expect(seconds).toBeCloseTo(length);
    expect(captions).toHaveLength(lines.length);
    let previous = 0;
    for (const [start, end] of captions) {
      expect(start).toBeGreaterThan(previous);
      expect(end).toBeGreaterThan(start);
      previous = end;
    }
    expect(previous).toBeCloseTo(seconds);
    vi.stubEnv("STORY_FILM_KEY", "sample-film-key");
    try {
      const film = filmFor(acts);
      expect(film?.map(({ part }) => part)).toEqual(["header-" + parts.join("-"), ...parts]);
      expect(new Set(film?.map(({ key }) => key)).size).toBe(parts.length + 1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps the plain hero when the server key is missing", () => {
    vi.stubEnv("STORY_FILM_KEY", undefined);
    try {
      expect(filmFor(["mountain"])).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
