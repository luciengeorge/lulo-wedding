# Pencil sketch of the InterContinental Mzaar in Stay

Status: approved by Lucien, 8 December 2026. Build plan: `docs/superpowers/plans/2026-12-08-hotel-sketch.md`.

## Why

Stay lists the room block at the InterContinental Mzaar. A drawing of the hotel, in the same pencil as the venue sketch at the top of the home page, shows guests where they will sleep and makes the section feel like part of the invitation, not a rate card.

## Goals

- The hotel as it really stands: the square main block with its hipped roof, the stone tower and low wing to the west, the great arched door, the raised terrace with parasols on the slope side, the chalets of Mzaar round it and the banded mountain behind.
- Seen from up the slope to the south-south-west, as in Lucien's second photo.
- Draws itself in once, the first time it scrolls into view. Holds still for anyone who asks for reduced motion.
- Reads well on a phone as well as on a desktop.

## Non-goals

- The three.js dot cloud (version A) and its turn on scroll.
- Winter, snow or night versions.
- Labels, captions or anything clickable on the drawing.

## Anti-goals

- A heavy download that slows the page. The drawing only loads when it comes into view.
- A drawing that guests read as inaccurate. The layout comes from satellite tiles and OpenStreetMap, not guesses.

## Approaches

- **A: dots in three.js.** The same model as a cloud of dots that gathers and turns as the page scrolls. Lively, but needs WebGL, is heavy on phones, and looks unlike the rest of the site's art.
- **B: pencil SVG.** The model is drawn once at build time into an SVG that draws itself in with CSS, like the venue sketch. No WebGL and no runtime cost. **Picked by Lucien.**

## Design

- **Source.** The model moves from `src/components/wedding/hotel/model.ts` to `tools/hotel-sketch/model.ts`, since only the build uses it. `tools/hotel-sketch/build.ts` writes the files to `public/art/hotel/`, and they are committed, as with `public/art/venue/`.
- **Two versions, as with the venue sketch.**
  - `hotel.svg` (wide) is the full scene, at about 900 × 636.
  - `hotel-narrow.svg` (phones) is cropped closer on the hotel, about 4:3, with fewer of the far chalets.
- **Component.** A new `src/components/wedding/hotel-sketch.tsx`, built the same way as `venue-sketch.tsx`:
  - a `<picture>` with wide and narrow sources, and `?still#still` under reduced motion;
  - `aria-hidden` and `alt=""`, since it is decoration only;
  - the image is only added once 30% of the box is in view, so the draw-in starts where people can see it, and plays once;
  - the box keeps its aspect ratio before then, so nothing jumps.
- **Place.** In Stay, between the paragraph about the room block and the rates table, where the spike sits now: the paragraph names the hotel, the drawing shows it, the rates follow.
- **Draw-in.** Cut from 13.5 s to about 6 s. The hotel draws first, then the village, then the mountain.
- **Weight.** Cut the file from 220 KB gzipped towards 100 KB: no fine lines on the far chalets, and fewer points on long strokes.
- **Clean-up.** Delete the spike: `cloud.ts`, `scene.ts`, `hotel-art.tsx`, `src/routes/spike-hotel.tsx` and its route entry, and the `export` added to `Stay`.

## Left to the builder

- The exact crop of the narrow version and which chalets it drops.
- The order and pacing of the draw-in within about 6 s.
- How to bring the file size down, as long as the drawing looks the same.

## Checks

- `pnpm typecheck`, `pnpm lint:check` and the home e2e tests.
- Screenshots of Stay on a desktop and a phone, with and without reduced motion.
