# Hotel sketch in Stay: build plan

Design: `docs/superpowers/specs/2026-12-08-hotel-sketch-design.md` (approved 8 December 2026). This plan sets the order of the work and how each step is checked. Where it makes a call the design left open, it says so.

## Shape

One PR, on a new branch `lucien/hotel-sketch` taken from the spike's HEAD. PR #44 (Stay rates and nearby hotels) is still open, so the PR targets `lucien/finish-hotel-options`. Once #44 merges, retarget it to `main`.

Before calling it done: `pnpm typecheck`, `pnpm lint:check`, `pnpm test`, `e2e/guest/home.spec.ts`, and the `verify` skill (open Stay on a desktop and a phone, with and without reduced motion).

## Steps

1. **Clear out the spike.**
   - Delete `src/components/wedding/hotel/cloud.ts`, `scene.ts` and `hotel-art.tsx`, and `src/routes/spike-hotel.tsx`.
   - Regenerate `src/routeTree.gen.ts` (the dev server or `pnpm build` does it). Check: `git diff main -- src/routeTree.gen.ts` is empty.
   - Take `export` off `Stay` in `info-sections.tsx`, and remove the `HotelArtSpike` import and its use.
   - Move `model.ts` to `tools/hotel-sketch/model.ts`, fix the import in `build.ts`, and drop "SPIKE, throwaway" from the file headers.
   - `src/components/wedding/hotel/` should now be gone.
   - Check: `pnpm typecheck`.

2. **Build both versions in `tools/hotel-sketch/build.ts`.**
   - Wrap the fitting and rendering in `build(variant: "wide" | "narrow")`, as in `tools/venue-sketch/build.ts`.
   - **Wide:** as now, giving `hotel.svg` at about 900 × 636.
   - **Narrow:**
     - Fit to the hotel parts only: main block, wings, tower and terrace, plus a 6% margin. Then widen or deepen the box to 4:3 around their centre, and keep the mountain line inside the top edge.
     - Width 600. *(My call: the frame on a phone is about 360 px across, so 600 gives sharp lines at 2x without the weight of 900.)*
     - Skip any part whose projected box falls fully outside the frame.
     - Writes `hotel-narrow.svg`.
   - Print the size of each file and its gzipped size (`zlib.gzipSync`).
   - Check: open both files in the browser with `#still` and compare them with the spike's still.

3. **Draw-in in about 6 s.**
   - Keep the paint order, back to front, since it hides lines behind walls. Change only each item's start time, `--t`:
     - the hotel (parts that are not `far` and not ground, plus the trees) from 0.2 s to 3 s, near to far;
     - then the village (`far` parts) from 2.5 s to 4.2 s;
     - the ground and the mountain last, by 4.4 s.
   - With the 1.6 s stroke, the drawing finishes by about 6 s. *(My call: ground and mountain last, so the eye goes to the hotel first.)*
   - Check: the printed draw time is no more than 6.2 s. Watch the draw-in once in the browser.

4. **Weight.**
   - Far parts: no fine lines (as now), and one pass of the hand jitter instead of two, if `hand.ts` `draw()` allows it. If it doesn't, simplify the far strokes with fewer points before `draw()`.
   - Round coordinates to whole pixels for far parts only.
   - Targets: the wide file at 110 KB gzipped or less, the narrow one at 70 KB or less.
   - Check: the printed sizes, and a side-by-side still against the step 2 output, with no visible change at 1x.

5. **Component.** Add `src/components/wedding/hotel-sketch.tsx`.
   - Constants: `STILL`, `REDUCED` and the comment explaining `?still#still`, copied from `venue-sketch.tsx`. `WIDE = "(min-width: 40rem)"`, Tailwind's `sm`.
   - A frame `div` with `aspect-[4/3] sm:aspect-[900/646]` (use the numbers the build prints), `aria-hidden`, `overflow-hidden`.
   - An IntersectionObserver with `threshold: 0.3` sets `shown` once, then disconnects.
   - When shown, a `<picture>`, as in `VenueSketch`:
     - sources for reduced motion + wide, and for reduced motion alone (`?still#still`), then wide;
     - an `<img>` with the narrow file, `alt=""`, `decoding="async"`, `className="block size-full"`.
   - Reduced motion is picked by the `<picture>` media queries, not by `matchMedia`. That way it also works when the setting changes before the image loads.
   - A short header comment in the style of `VenueSketch`.

6. **Place it.** In `Stay`, render `<HotelSketch />` between the intro and the rates table, where the spike was. Keep the spike's `mt-6 mb-2` spacing unless the table margin makes it double. Check against the screenshot.

7. **Test.**
   - In `e2e/guest/home.spec.ts`, inside the existing Stay jump test: after the jump, expect `#stay img[src*="/art/hotel/"]` to be attached. *(My call: one line in a test that already scrolls there, not a new test.)*
   - Run `pnpm test`, `pnpm typecheck`, `pnpm lint:check`, and `pnpm exec playwright test e2e/guest/home.spec.ts`.

8. **Verify** (`verify` skill).
   - Take screenshots of Stay at 1280 × 900 and at 390 × 844:
     - during the draw-in, at about 2 s;
     - at the end, at about 7 s;
     - with reduced motion emulated, where the still should show at once.
   - Check that the draw-in doesn't start before the frame is in view: load the page at the top, wait 8 s, scroll to Stay, and see the drawing begin.
   - Check that the page doesn't jump when the image arrives.

9. **Ship.**
   - Commit once Lucien asks. Include the design, this plan, the tool, both SVGs, the component and the test.
   - Open the PR with the repo template.
   - Record the work in the vault.

## Open questions

None.
