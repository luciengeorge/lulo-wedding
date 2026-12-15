import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import type { Book } from "./geometry";

import { frameCamera } from "./camera";

function view(chapter: number, seconds: number, x: number, aspect: number) {
  const camera = new PerspectiveCamera(42, aspect, 0.05, 280);
  const book: Book = {
    chapter,
    step: 1,
    palette: [],
    radius: 1,
    center: null,
    sun: [0, 0, 1],
    camera: Array(150).fill([0, -5, 1.5, 0, 0, 1.5, 0, 0, 1, 30, 36]),
  };
  const { target } = frameCamera(camera, book, seconds, 0, x, 0);
  camera.updateMatrixWorld();
  return {
    ray: camera.getWorldDirection(new Vector3()),
    aim: target.project(camera),
    distance: camera.position.distanceTo(new Vector3(0, 0, 1.5)),
  };
}

describe.each([0.48, 1.78])("looking around at aspect %f", (aspect) => {
  it("keeps the couple above the text throughout the arc", () => {
    const a = view(4, 5, -2.25, aspect);
    const b = view(4, 5, 2.25, aspect);
    expect(a.ray.angleTo(b.ray)).toBeGreaterThan(0.8);
    expect(a.distance).toBeCloseTo(b.distance);
    for (const v of [a, b]) {
      expect(v.aim.x).toBeCloseTo(0);
      expect(v.aim.y).toBeCloseTo(aspect < 1 ? 0.2 : 0.24);
    }
  });
  it("limits the view in the passage and opens it up on the plaza", () => {
    const span = (t: number) => view(1, t, -2.25, aspect).ray.angleTo(view(1, t, 2.25, aspect).ray);
    expect(span(1)).toBeLessThan(0.2);
    expect(span(5.8)).toBeGreaterThan(0.45);
  });
});
