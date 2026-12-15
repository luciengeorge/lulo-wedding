import { describe, expect, it, vi } from "vitest";

import { type Act, inOrder, timeline } from "@/components/wedding/story/acts";
import { storyFor } from "@/lib/wedding-details.server";

import { scenesFor } from "./story-scenes.server";

const cuts: [Act[], string[], number][] = [
  [[], ["mountain"], 11],
  [["brunch"], ["mountain", "brunch"], 16],
  [["terrace"], ["terrace", "mountain"], 16.2],
  [["terrace", "brunch"], ["terrace", "mountain", "brunch"], 21.2],
  [["garden"], ["arrival", "aisle", "drive", "convoy", "mountain"], 27.28],
  [["garden", "brunch"], ["arrival", "aisle", "drive", "convoy", "mountain", "brunch"], 32.28],
  [["terrace", "garden"], ["terrace", "walk", "drive", "convoy", "mountain"], 31.08],
  [["terrace", "garden", "brunch"], ["terrace", "walk", "drive", "convoy", "mountain", "brunch"], 36.08],
];

describe("the invitation's story", () => {
  it.each(cuts)("only unlocks the invited chapters for %j", (optional, parts, length) => {
    const { acts, lines } = storyFor(
      optional.map((act) => {
        if (act === "terrace") return "preWedding";
        if (act === "garden") return "wedding";
        return "brunch";
      }),
    );
    expect(acts).toEqual(inOrder(optional));
    expect(timeline(acts).shots.map((s) => s.part)).toEqual(parts);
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
    vi.stubEnv("STORY_SCENE_KEY", "sample-story-key");
    try {
      const story = scenesFor(acts);
      expect(story?.map(({ part }) => part)).toEqual(parts);
      expect(new Set(story?.map(({ key }) => key)).size).toBe(parts.length);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps the plain hero when the server key is missing", () => {
    vi.stubEnv("STORY_SCENE_KEY", undefined);
    try {
      expect(scenesFor(["mountain"])).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
