import { act, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { HotelSketch } from "./hotel-sketch";

afterEach(() => {
  vi.unstubAllGlobals();
});

it.each([
  { wide: true, reduced: false, asset: "hotel.svg" },
  { wide: false, reduced: true, asset: "hotel-narrow.svg?still#still" },
])("preloads $asset without starting the drawing offscreen", ({ wide, reduced, asset }) => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("min-width") ? wide : reduced }));
  let approach: () => void;
  let enter: () => void;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(
        callback: (entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void,
        options: IntersectionObserverInit,
      ) {
        const intersect = () => callback([{ isIntersecting: true, intersectionRatio: 0.1 }]);
        if (options.rootMargin) approach = intersect;
        else enter = intersect;
      }
      observe() {}
      disconnect() {}
    },
  );

  const { container } = render(<HotelSketch />);
  act(() => approach());
  const preload = document.head.querySelector(`link[rel="preload"][as="image"][href="/art/hotel/${asset}"]`);
  expect(preload).toBeInTheDocument();
  expect(container.querySelector("img")).toBeNull();

  act(() => enter());
  expect(container.querySelector("img")).toBeInTheDocument();
});
