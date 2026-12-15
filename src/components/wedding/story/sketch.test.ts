import { afterEach, expect, it, vi } from "vitest";

import { sampleParty } from "./sketch";

afterEach(() => vi.restoreAllMocks());

function invitation() {
  const stage = document.createElement("div");
  const drawing = document.createElement("img");
  drawing.className = "lulo-scene-party";
  const canvas = document.createElement("canvas");
  stage.append(drawing, canvas);
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 60, 768, 600));
  vi.spyOn(drawing, "getBoundingClientRect").mockReturnValue(new DOMRect(-80, 160, 968, 500));
  vi.spyOn(drawing, "naturalWidth", "get").mockReturnValue(968);
  return canvas;
}

it("keeps the visible ink aligned when the drawing is wider than the invitation", () => {
  const setTransform = vi.fn();
  const data = Uint8ClampedArray.of(0, 0, 0, 0, 76, 51, 32, 255);
  const context = { setTransform, drawImage: vi.fn(), getImageData: () => ({ data }) };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  const party = sampleParty(invitation())!;
  expect(setTransform).toHaveBeenCalledWith(1, 0, 0, 1, -100, -350);
  expect(party.count).toBe(1);
  const marks = party.texture.image.data!;
  expect(marks[0]).toBeCloseTo(1.5 / 768, 6);
  expect(marks[1]).toBeCloseTo(149.5 / 600, 6);
  expect(marks[2]).toBeCloseTo(0.2);
  expect(marks[3]).toBe(1);
  party.texture.dispose();
});

it("can open without a drawing or when the browser blocks pixel reads", () => {
  expect(sampleParty(document.createElement("canvas"))).toBeNull();
  const context = {
    setTransform: vi.fn(),
    drawImage: vi.fn(),
    getImageData() {
      throw new DOMException("Access denied", "SecurityError");
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  expect(sampleParty(invitation())).toBeNull();
});
