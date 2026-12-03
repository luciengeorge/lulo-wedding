/**
 * Draws the cloud. One set of points, one draw call; the vertex shader places
 * each point between its dot on the flat sketch and its place in the story,
 * carries the chairs round their cables and keeps the guests dancing.
 *
 * A story may go through more than one place. Every place is the same points
 * laid out another way, and the shader takes them from the one they are in to
 * the next.
 *
 * Loaded on its own, after the page: this is the only file that needs three.js.
 */
import {
  BufferAttribute,
  BufferGeometry,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from "three";

import type { Moment, Seat } from "./timeline";

import { DOT } from "./cloud";
import { DOORWAY } from "./garden-plan";
import { FLAT } from "./timeline";
import { FX, LIFTS, MODE, type World } from "./world";

/** A level floor or ceiling, by its corners in x and z and its height: x0, z0, x1, z1, y. It hides what is on its other side. */
export type Slab = readonly [number, number, number, number, number];
/** An upright wall, from one point on the ground to another and from one height to another: x0, z0, x1, z1, y0, y1. It hides what is behind it. */
export type Screen = readonly [number, number, number, number, number, number];
/**
 * One place in the story: its points, where it stands if not where it was laid
 * out, and its floors and walls. `last` is its way out, which the camera leaves
 * by: a spot on its ground and a reach in metres. The points nearest it are the
 * last to go on to the next place.
 */
export type Place = {
  world: World;
  seat?: Seat;
  slabs?: readonly Slab[];
  screens?: readonly Screen[];
  last?: readonly [number, number, number];
};
/** How big a dot that covers what it stands for may be drawn, in CSS pixels: a person a step from the camera. */
const WIDEST = 64;
/** And a dab of paint: leaves, grass, petals. Bigger than a person's dots on the ground, and held smaller on the screen, so that a lawn underfoot stays brushwork. */
const DAB = { over: 4.6, widest: 34 };
const SLABS = 3;
const SCREENS = 5;

const VERTEX = /* glsl */ `
  // A point's place on the flat sketch: x and y from the middle of the stage
  // in pixels, and the size of its dot there (none: it waits unseen). Then its
  // colour there.
  attribute vec3 aFlat;
  attribute vec4 aInk;
  // A number of the point's own, the same in every place: when its turn comes, as the dots leave or the lights come on.
  attribute float aSeed;
  // The place the point is in, or leaving: position, and these.
  attribute vec4 aDay;
  attribute vec4 aNight;
  attribute vec4 aLook;
  attribute vec4 aMove;
  // The place it is going to.
  attribute vec3 aPosB;
  attribute vec4 aDayB;
  attribute vec4 aNightB;
  attribute vec4 aLookB;
  attribute vec4 aMoveB;

  uniform float uTime, uMorph, uNight, uSwap, uRatio, uMetres, uLens, uTurn;
  // Where each of the two places stands: moved to xyz, turned by w.
  uniform vec4 uSeatA, uSeatB;
  // The car: where it is in its place, and which way it points.
  uniform vec4 uCar;
  // Who is where in each of the two places: 0 before its cue, 1 after.
  uniform vec2 uCue;
  // The door between the two places, when the points go through one and not through the air:
  // where it is on the ground, and which way through it. Nothing, otherwise.
  uniform vec4 uDoor;
  // The way out of the place the points are leaving, and how far round it counts as near. No reach: no such place.
  uniform vec3 uLast;
  uniform vec3 uFlatAt;
  uniform vec3 uLiftA[2];
  uniform vec3 uLiftB[2];
  uniform vec2 uLift[2];
  uniform vec4 uSlabA[${SLABS}];
  uniform vec4 uSlabB[${SLABS}];
  uniform float uSlabYA[${SLABS}];
  uniform float uSlabYB[${SLABS}];
  uniform vec4 uScreenA[${SCREENS}];
  uniform vec4 uScreenB[${SCREENS}];
  uniform vec2 uScreenYA[${SCREENS}];
  uniform vec2 uScreenYB[${SCREENS}];

  varying vec4 vColor;
  varying float vSoft;
  varying float vRound;

  const float PI = 3.14159265;

  float hash(float n) { return fract(sin(n) * 43758.5453); }

  // A chair or a tow, drawn about its grip, carried round the loop: up one
  // side, round the top wheel, down the other, round the bottom one.
  vec3 ride(vec3 local, float lift, float place) {
    int i = int(lift + 0.5);
    vec3 a = uLiftA[i];
    vec3 b = uLiftB[i];
    float gauge = uLift[i].x;
    vec3 d = b - a;
    float len = length(d);
    vec3 dir = d / len;
    vec2 h = normalize(d.xz);
    vec3 fwd = vec3(h.x, 0.0, h.y);
    vec3 side = vec3(-h.y, 0.0, h.x);
    float turn = PI * gauge;
    float s = fract(place + uTime * uLift[i].y) * (2.0 * len + 2.0 * turn);
    vec3 c;
    float ang;
    if (s < len) {
      c = a + dir * s + side * gauge;
      ang = 0.0;
    } else if (s < len + turn) {
      ang = (s - len) / gauge;
      c = b + fwd * (gauge * sin(ang)) + side * (gauge * cos(ang));
    } else if (s < 2.0 * len + turn) {
      c = b - dir * (s - len - turn) - side * gauge;
      ang = PI;
    } else {
      ang = PI + (s - 2.0 * len - turn) / gauge;
      c = a + fwd * (gauge * sin(ang)) + side * (gauge * cos(ang));
    }
    vec3 heading = fwd * cos(ang) - side * sin(ang);
    vec3 across = side * cos(ang) + fwd * sin(ang);
    // It swings a little on its hanger.
    float swing = sin(uTime * 1.1 + place * 40.0) * 0.035 * local.y;
    return c + across * (local.x + swing) + vec3(0.0, local.y, 0.0) + heading * local.z;
  }

  // On the beat: a twist about the feet, a lean, a bounce at the knees, and the arms.
  vec3 dance(vec3 p, vec4 mv) {
    float beat = uTime * 5.9;
    float h = max(p.y - ${(0.22).toFixed(2)}, 0.0);
    vec2 o = p.xz - mv.xy;
    float a = sin(beat + mv.z) * 0.2;
    o = mat2(cos(a), -sin(a), sin(a), cos(a)) * o;
    float lean = sin(beat + mv.z * 1.7) * 0.06 * h;
    vec3 q = vec3(mv.x + o.x + lean * cos(mv.z), p.y, mv.y + o.y + lean * sin(mv.z));
    q.y += abs(sin(beat + mv.z)) * 0.08 * smoothstep(0.0, 0.5, h);
    q += vec3(sin(beat * 2.0 + mv.z * 3.0) * 0.13, cos(beat * 2.0 + mv.z * 2.0) * 0.11, cos(beat + mv.z) * 0.09) * mv.w;
    return q;
  }

  // The couple turn together, slowly.
  vec3 waltz(vec3 p, vec4 mv) {
    float a = uTime * 0.42;
    vec2 o = mat2(cos(a), -sin(a), sin(a), cos(a)) * (p.xz - mv.xy);
    float h = max(p.y - ${(0.22).toFixed(2)}, 0.0);
    float sway = sin(uTime * 1.6 + mv.z) * 0.025 * h;
    return vec3(mv.x + o.x + sway, p.y + sin(uTime * 3.2) * 0.012 * h, mv.y + o.y);
  }

  // Standing with a drink: weight from one foot to the other, a turn of the
  // shoulders, and a hand that talks.
  vec3 mingle(vec3 p, vec4 mv) {
    float t = uTime * 0.9 + mv.z;
    float h = max(p.y, 0.0);
    vec2 o = p.xz - mv.xy;
    float a = sin(t * 0.7) * 0.08 * smoothstep(0.0, 1.0, h);
    o = mat2(cos(a), -sin(a), sin(a), cos(a)) * o;
    float sway = sin(t) * 0.022 * h;
    vec3 q = vec3(mv.x + o.x + sway * cos(mv.z), p.y, mv.y + o.y + sway * sin(mv.z));
    q.y += smoothstep(0.55, 1.0, sin(uTime * 0.55 + mv.z * 2.3)) * 0.1 * mv.w;
    q.xz += vec2(sin(uTime * 1.3 + mv.z * 5.0), cos(uTime * 1.1 + mv.z * 3.0)) * 0.025 * mv.w;
    return q;
  }

  // The car and whoever is in it: drawn about the car, wherever on its way it is.
  vec3 driven(vec3 p) {
    float c = cos(uCar.w);
    float s = sin(uCar.w);
    return vec3(uCar.x + c * p.x + s * p.z, uCar.y + p.y, uCar.z - s * p.x + c * p.z);
  }

  // Where a point of a place is just now, by how it moves. In the place's own frame.
  vec3 placed(vec3 p, float mode, vec4 mv) {
    if (mode > ${(MODE.car - 0.5).toFixed(1)}) return driven(p);
    if (mode > ${(MODE.mingler - 0.5).toFixed(1)}) return mingle(p, mv);
    if (mode > ${(MODE.couple - 0.5).toFixed(1)}) return waltz(p, mv);
    if (mode > ${(MODE.dancer - 0.5).toFixed(1)}) return dance(p, mv);
    if (mode > ${(MODE.rider - 0.5).toFixed(1)}) return ride(p, mv.x, mv.y);
    return p;
  }

  // From a place's own frame to where the place stands, and back.
  vec3 seated(vec3 p, vec4 seat) {
    float c = cos(seat.w);
    float s = sin(seat.w);
    return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x) + seat.xyz;
  }
  vec3 unseated(vec3 p, vec4 seat) {
    vec3 d = p - seat.xyz;
    float c = cos(seat.w);
    float s = sin(seat.w);
    return vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
  }

  // A lamp flickers, a bulb breathes, a star twinkles; and some are only there before the cue, or after it.
  float alive(float fx, float rand, float cue) {
    if (fx > ${(FX.late - 0.5).toFixed(1)}) return cue * (0.9 + 0.1 * sin(uTime * 2.3 + rand * 70.0));
    if (fx > ${(FX.after - 0.5).toFixed(1)}) return cue;
    if (fx > ${(FX.until - 0.5).toFixed(1)}) return 1.0 - cue;
    if (fx > ${(FX.flame - 0.5).toFixed(1)}) return 0.8 + 0.2 * sin(uTime * 9.0 + rand * 50.0);
    if (fx > ${(FX.bulb - 0.5).toFixed(1)}) return 0.9 + 0.1 * sin(uTime * 2.3 + rand * 70.0);
    if (fx > ${(FX.star - 0.5).toFixed(1)}) return 0.6 + 0.4 * sin(uTime * 1.4 + rand * 90.0);
    return 1.0;
  }

  // A floor hides what is under it, and a ceiling what is over it: nothing
  // shows where the line from the eye to the point goes through one. Both are
  // given in the place's own frame.
  float shows(vec3 p, vec3 eye, vec4 slabs[${SLABS}], float heights[${SLABS}]) {
    for (int i = 0; i < ${SLABS}; i++) {
      vec4 s = slabs[i];
      float above = eye.y - heights[i];
      float beyond = p.y - heights[i];
      if (above * beyond >= 0.0 || abs(beyond) < 0.25) continue;
      vec3 hit = eye + (p - eye) * (above / (above - beyond));
      if (hit.x > s.x && hit.x < s.z && hit.z > s.y && hit.z < s.w) return 0.0;
    }
    return 1.0;
  }

  // And so does a wall hide what is behind it. A point on the wall itself is not behind it.
  float clears(vec3 p, vec3 eye, vec4 walls[${SCREENS}], vec2 spans[${SCREENS}]) {
    vec2 d = p.xz - eye.xz;
    float far = length(d);
    for (int i = 0; i < ${SCREENS}; i++) {
      vec4 w = walls[i];
      vec2 e = w.zw - w.xy;
      float across = d.x * e.y - d.y * e.x;
      if (abs(across) < 0.0001) continue;
      vec2 o = w.xy - eye.xz;
      float t = (o.x * e.y - o.y * e.x) / across;
      float u = (o.x * d.y - o.y * d.x) / across;
      if (t <= 0.0 || u < 0.0 || u > 1.0 || (1.0 - t) * far < 0.35) continue;
      float y = eye.y + (p.y - eye.y) * t;
      if (y > spans[i].x && y < spans[i].y) return 0.0;
    }
    return 1.0;
  }

  // A bulb or a flame is a light, and glows after dark. So is a bulb that is only there after the cue.
  float glows(float fx) {
    return (fx > ${(FX.bulb - 0.5).toFixed(1)} && fx < ${(FX.flame + 0.5).toFixed(1)}) || fx > ${(FX.late - 0.5).toFixed(1)} ? 1.0 : 0.0;
  }

  void main() {
    float rand = aSeed;
    float own = hash(rand * 91.7);

    // Dusk comes to each point in its own time, like lights coming on.
    float n = smoothstep(0.0, 1.0, clamp(uNight * 1.6 - hash(rand * 13.3) * 0.6, 0.0, 1.0));

    vec3 here = placed(position, aLook.w, aMove);
    vec3 world = seated(here, uSeatA);
    vec3 eye = unseated(cameraPosition, uSeatA);
    vec4 c = mix(aDay, aNight, n);
    c.a *= alive(aLook.y, aLook.z, uCue.x);
    // Whether it can be seen from here at all, or is behind a floor or a wall.
    float seen = shows(here, eye, uSlabA, uSlabYA) * clears(here, eye, uScreenA, uScreenYA);
    // A size below zero is that of a dot that covers what it stands for: a person's.
    float big = abs(aLook.x);
    float solid = step(aLook.x, -0.001);
    float lit = glows(aLook.y);

    if (uTurn > 0.0) {
      vec3 there = placed(aPosB, aLookB.w, aMoveB);
      vec3 next = seated(there, uSeatB);
      vec4 cb = mix(aDayB, aNightB, n);
      vec3 eyeB = unseated(cameraPosition, uSeatB);
      cb.a *= alive(aLookB.y, aLookB.z, uCue.y);
      float go = hash(rand * 57.3);
      float t;
      float faint = 0.0;
      if (dot(uDoor.zw, uDoor.zw) > 0.0) {
        // Through a door, as someone walking through it sees it. What is nearest
        // beyond the door is made first; nothing ahead of the camera leaves until
        // the camera has gone by it; and the last of them go as it arrives.
        float beyond = dot(next.xz - uDoor.xy, uDoor.zw);
        float start = 0.34 * clamp(beyond / 50.0, 0.0, 1.0) + 0.08 * go;
        t = smoothstep(0.0, 1.0, clamp((uTurn - start) / 0.22, 0.0, 1.0));
        t = min(t, smoothstep(0.2, 1.6, dot(cameraPosition.xz - world.xz, uDoor.zw)));
        t = max(t, smoothstep(0.84, 1.0, uTurn));
        world = mix(world, next, t);
        // Both places are standing, so the walls and floors of both hide what is behind them.
        vec3 inA = unseated(world, uSeatA);
        vec3 inB = unseated(world, uSeatB);
        seen = shows(inA, eye, uSlabA, uSlabYA) * clears(inA, eye, uScreenA, uScreenYA)
          * shows(inB, eyeB, uSlabB, uSlabYB) * clears(inB, eyeB, uScreenB, uScreenYB);
        // And a point is not seen on its way: the picture holds, and fills in.
        faint = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(0.82, 1.0, t));
      } else {
        // Through the air: each point goes in its own time, and drifts wide on the way. Those nearest the
        // way out wait longest, and the car is the last to go.
        float wait = 0.31;
        if (uLast.z > 0.0) {
          go = mix(go * 0.3, 1.0, 1.0 - clamp(distance(here.xz, uLast.xy) / uLast.z, 0.0, 1.0));
          wait = 0.6;
        }
        if (aLook.w > ${(MODE.car - 0.5).toFixed(1)}) {
          go = 1.0;
          wait = 0.8;
        }
        t = smoothstep(0.0, 1.0, clamp((uTurn - go * wait) / (1.0 - wait), 0.0, 1.0));
        // On its way it is in the open: out from behind whatever hid it, and not yet behind what will.
        float seenB = shows(there, eyeB, uSlabB, uSlabYB) * clears(there, eyeB, uScreenB, uScreenYB);
        seen = mix(mix(seen, 1.0, smoothstep(0.0, 0.35, t)), seenB, smoothstep(0.65, 1.0, t));
        world = mix(world, next, t);
        world += vec3(sin(go * 40.0 + uTime * 0.6), cos(go * 23.0 + uTime * 0.4) * 0.6, sin(go * 61.0)) * t * (1.0 - t) * 10.0;
      }
      c = mix(c, cb, t);
      c.a *= 1.0 - faint;
      big = mix(big, abs(aLookB.x), t);
      solid = mix(solid, step(aLookB.x, -0.001), t);
      lit = mix(lit, glows(aLookB.y), t);
    }

    c.a *= seen;

    vec3 flat_ = uFlatAt + vec3(aFlat.xy * uMetres, 0.0);

    // Each point leaves the sketch for the place in its own time, and drifts wide on the way.
    float m = smoothstep(0.0, 1.0, clamp(uMorph * 1.45 - own * 0.45, 0.0, 1.0));
    vec3 p = mix(flat_, world, m);
    p += vec3(sin(own * 40.0 + uTime * 0.6), cos(own * 23.0 + uTime * 0.4) * 0.6, sin(own * 61.0)) * m * (1.0 - m) * 7.0;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    float dist = -mv.z;

    // What is far off sits back, as it would in haze.
    if (dist < 240.0) c.a *= mix(1.0, 0.55, smoothstep(70.0, 190.0, dist));

    // On the sketch a point is a dot the size of the pixel it stands for, or it is not there yet.
    vColor = mix(vec4(aInk.rgb, aInk.a * step(0.001, aFlat.z) * uSwap), c, m);

    // A mark stays a mark however near it is. A dot that covers keeps its size on the ground, so it goes on covering.
    float across = ${DOT} * big * uLens / dist;
    float widest = mix(${WIDEST}.0, ${DAB.widest}.0, step(${DAB.over}, big));
    float size = mix(clamp(across, 1.0, 5.0 * big), clamp(across, 1.0, widest), solid) * (1.0 + lit * n * 1.6);
    size = mix(aFlat.z, size, m);
    vSoft = lit * n;
    vRound = solid * m;
    gl_PointSize = size * uRatio;
    gl_Position = projectionMatrix * mv;
  }
`;

const FRAGMENT = /* glsl */ `
  varying vec4 vColor;
  varying float vSoft;
  varying float vRound;

  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = dot(c, c);
    // A dot that covers is round.
    if (vRound > 0.5 && d > 0.25) discard;
    // A lit bulb glows out from its middle; everything else is a plain dot.
    float a = vColor.a * mix(1.0, exp(-d * 16.0), vSoft);
    if (a < 0.04) discard;
    gl_FragColor = vec4(vColor.rgb, a);
  }
`;

export type StoryScene = {
  /** Where each point starts on the sketch, how big a dot there, and in what colour. Set again when the page changes size. */
  setFlat(start: { flat: Float32Array; ink: Uint8Array }, metresPerPixel: number): void;
  resize(width: number, height: number): void;
  /** `shown` is how much of the flat drawing shows, 0 to 1: the dots standing in for the hero's sketch. */
  render(moment: Moment, seconds: number, shown: number): void;
  /** Draws fewer pixels, for a device that is not keeping up. False once there is nothing left to give. */
  ease(): boolean;
  dispose(): void;
};

/**
 * `context` is the canvas's own, already got by story.tsx, which is how it
 * knows the device can draw this at all. `places` are the ones the story goes
 * through, in order, each with as many points as the rest.
 */
export function createScene(canvas: HTMLCanvasElement, context: WebGL2RenderingContext, places: Place[]): StoryScene {
  const { count } = (places[0] as Place).world;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: false });
  let ratio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(ratio);
  renderer.setClearColor(0x000000, 0);

  const geometry = new BufferGeometry();
  const flat = new BufferAttribute(new Float32Array(count * 3), 3);
  const ink = new BufferAttribute(new Uint8Array(count * 4), 4, true);
  geometry.setAttribute("aFlat", flat);
  geometry.setAttribute("aInk", ink);
  // The first place's own random numbers will do for every place: one to a point.
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) seeds[i] = (places[0] as Place).world.look[i * 4 + 2] as number;
  geometry.setAttribute("aSeed", new BufferAttribute(seeds, 1));
  const stores = places.map(({ world }) => ({
    position: new BufferAttribute(world.position, 3),
    day: new BufferAttribute(world.day, 4, true),
    night: new BufferAttribute(world.night, 4, true),
    look: new BufferAttribute(world.look, 4),
    move: new BufferAttribute(world.move, 4),
  }));
  const slabsOf = (place: Place) =>
    Array.from({ length: SLABS }, (_, i) => {
      const [x0, z0, x1, z1] = place.slabs?.[i] ?? [0, 0, 0, 0, 0];
      return new Vector4(x0, z0, x1, z1);
    });
  const heightsOf = (place: Place) => Array.from({ length: SLABS }, (_, i) => place.slabs?.[i]?.[4] ?? 0);
  const screensOf = (place: Place) =>
    Array.from({ length: SCREENS }, (_, i) => {
      const [x0, z0, x1, z1] = place.screens?.[i] ?? [0, 0, 0, 0, 0, 0];
      return new Vector4(x0, z0, x1, z1);
    });
  const spansOf = (place: Place) =>
    Array.from({ length: SCREENS }, (_, i) => new Vector2(place.screens?.[i]?.[4] ?? 0, place.screens?.[i]?.[5] ?? 0));
  const seatOf = ({ seat }: Place) => (seat ? new Vector4(...seat.at, seat.turn) : new Vector4(0, 0, 0, 0));

  const uniforms = {
    uTime: { value: 0 },
    uMorph: { value: 0 },
    uNight: { value: 0 },
    uSwap: { value: 0 },
    uRatio: { value: ratio },
    uMetres: { value: 1 },
    uLens: { value: 1 },
    uTurn: { value: 0 },
    uSeatA: { value: seatOf(places[0] as Place) },
    uSeatB: { value: seatOf(places[0] as Place) },
    uCar: { value: new Vector4(0, 0, 0, 0) },
    uCue: { value: new Vector2(0, 0) },
    uDoor: { value: new Vector4(0, 0, 0, 0) },
    uLast: { value: new Vector3(0, 0, 0) },
    uSlabA: { value: slabsOf(places[0] as Place) },
    uSlabB: { value: slabsOf(places[0] as Place) },
    uSlabYA: { value: heightsOf(places[0] as Place) },
    uSlabYB: { value: heightsOf(places[0] as Place) },
    uScreenA: { value: screensOf(places[0] as Place) },
    uScreenB: { value: screensOf(places[0] as Place) },
    uScreenYA: { value: spansOf(places[0] as Place) },
    uScreenYB: { value: spansOf(places[0] as Place) },
    uFlatAt: { value: new Vector3(...FLAT.target) },
    uLiftA: { value: LIFTS.map((lift) => new Vector3(...lift.a)) },
    uLiftB: { value: LIFTS.map((lift) => new Vector3(...lift.b)) },
    uLift: { value: LIFTS.map((lift) => new Vector2(lift.gauge, lift.speed)) },
  };
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    // Each dot hides what is behind it, so a guest in front of the DJ reads as in front.
    depthWrite: true,
    depthTest: true,
  });
  // Which place the points are in, and which they are going to: the two the shader is handed.
  const held = { from: -1, to: -1 };
  function hold(from: number, to: number) {
    if (from !== held.from) {
      const store = stores[from] as (typeof stores)[number];
      geometry.setAttribute("position", store.position);
      geometry.setAttribute("aDay", store.day);
      geometry.setAttribute("aNight", store.night);
      geometry.setAttribute("aLook", store.look);
      geometry.setAttribute("aMove", store.move);
      uniforms.uSeatA.value = seatOf(places[from] as Place);
      uniforms.uSlabA.value = slabsOf(places[from] as Place);
      uniforms.uSlabYA.value = heightsOf(places[from] as Place);
      uniforms.uScreenA.value = screensOf(places[from] as Place);
      uniforms.uScreenYA.value = spansOf(places[from] as Place);
      uniforms.uLast.value.set(...((places[from] as Place).last ?? [0, 0, 0]));
      held.from = from;
    }
    if (to !== held.to) {
      const store = stores[to] as (typeof stores)[number];
      geometry.setAttribute("aPosB", store.position);
      geometry.setAttribute("aDayB", store.day);
      geometry.setAttribute("aNightB", store.night);
      geometry.setAttribute("aLookB", store.look);
      geometry.setAttribute("aMoveB", store.move);
      uniforms.uSeatB.value = seatOf(places[to] as Place);
      uniforms.uSlabB.value = slabsOf(places[to] as Place);
      uniforms.uSlabYB.value = heightsOf(places[to] as Place);
      uniforms.uScreenB.value = screensOf(places[to] as Place);
      uniforms.uScreenYB.value = spansOf(places[to] as Place);
      held.to = to;
    }
  }
  hold(0, Math.min(1, places.length - 1));
  const points = new Points(geometry, material);
  // The shader moves every point; the box three.js would cull by is not where they are.
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);
  const camera = new PerspectiveCamera(36, 1, 0.5, 900);
  let width = 1;
  let height = 1;

  return {
    setFlat(start, metresPerPixel) {
      (flat.array as Float32Array).set(start.flat);
      (ink.array as Uint8Array).set(start.ink);
      flat.needsUpdate = true;
      ink.needsUpdate = true;
      uniforms.uMetres.value = metresPerPixel;
    },
    resize(nextWidth, nextHeight) {
      width = nextWidth;
      height = nextHeight;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
    },
    render(moment, seconds, shown) {
      const { position, target, fov } = moment.camera;
      camera.fov = fov;
      camera.setViewOffset(width, height, 0, moment.lift * height, width, height);
      camera.position.set(...position);
      camera.lookAt(...target);
      hold(moment.from, moment.to);
      uniforms.uTime.value = seconds;
      uniforms.uTurn.value = moment.turn;
      uniforms.uMorph.value = moment.morph;
      uniforms.uNight.value = moment.night;
      uniforms.uSwap.value = shown;
      uniforms.uCar.value.set(...moment.car);
      uniforms.uCue.value.set(...moment.cue);
      // The one door in the story is the one out of the pergola, and the way through it is towards -z.
      if (moment.byDoor) uniforms.uDoor.value.set((DOORWAY.x0 + DOORWAY.x1) / 2, DOORWAY.z, 0, -1);
      else uniforms.uDoor.value.set(0, 0, 0, 0);
      // Pixels per metre at one metre away, so a dot keeps its size on the ground.
      uniforms.uLens.value = height / (2 * Math.tan((fov * Math.PI) / 360));
      renderer.render(scene, camera);
    },
    ease() {
      if (ratio <= 1) return false;
      ratio = Math.max(1, ratio - 0.5);
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      uniforms.uRatio.value = ratio;
      return true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
