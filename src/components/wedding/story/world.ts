import {
  BufferGeometry,
  Camera,
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  Vector2,
  VideoTexture,
  WebGLRenderer,
} from "three";

import { flight, petal, relief, wash } from "./shaders";

type MapStrip = { name: string; data: Uint8Array };
const AREA = 128 * 72;
const FPS = 25;

function smooth(t: number) {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

// The high six bits hold relative depth. Two bits mark foliage, people or light.
function unpack(data: Uint8Array, offset: number, pixels: Uint8Array) {
  for (let i = 0; i < AREA; i++) {
    const sample = data[offset + i]!;
    const kind = sample & 3;
    pixels[4 * i] = sample & 252;
    pixels[4 * i + 1] = kind === 1 ? 255 : 0;
    pixels[4 * i + 2] = kind === 2 ? 255 : 0;
    pixels[4 * i + 3] = kind === 3 ? 255 : 0;
  }
}

export function mount(
  video: HTMLVideoElement,
  context: WebGL2RenderingContext,
  signal: AbortSignal,
  portrait: boolean,
) {
  const canvas = context.canvas as HTMLCanvasElement;
  const stage = canvas.parentElement!;
  const renderer = new WebGLRenderer({ canvas, context });
  const camera = new Camera();
  const scene = new Scene();
  const movie = new VideoTexture(video);
  const pixels = new Uint8Array(AREA * 4);
  const field = new DataTexture(pixels, portrait ? 72 : 128, portrait ? 128 : 72);
  field.flipY = true;
  field.magFilter = field.minFilter = LinearFilter;
  field.needsUpdate = true;

  const uniforms = {
    movie: { value: movie },
    reliefMap: { value: field },
    crop: { value: new Vector2(1, 1) },
    pixel: { value: new Vector2() },
    glance: { value: new Vector2() },
    clock: { value: 0 },
    held: { value: 0 },
    dusk: { value: 0 },
    air: { value: 0 },
    colour: { value: 0 },
    opening: { value: 0 },
    portrait: { value: 0 },
    strength: { value: 0 },
    height: { value: 0 },
  };
  const picture = new Mesh(
    new PlaneGeometry(2, 2, field.image.width, field.image.height),
    new ShaderMaterial({ uniforms, vertexShader: relief, fragmentShader: wash, depthTest: false }),
  );
  const seeds = new Float32Array(42 * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = ((i + 1) * (i + 17) * 0.618034) % 1;
  const wind = new Points(
    new BufferGeometry().setAttribute("position", new Float32BufferAttribute(seeds, 3)),
    new ShaderMaterial({ uniforms, vertexShader: flight, fragmentShader: petal, transparent: true, depthTest: false }),
  );
  picture.frustumCulled = wind.frustumCulled = false;
  scene.add(picture, wind);

  let maps: MapStrip[] = [];
  let lastFrame = -1;
  let frame = 0;
  let rail: HTMLElement | null = null;
  let last = 0;
  let lastColour = -1;
  const target = new Vector2();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  function resize() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h || !video.videoWidth) return;
    const ratio = Math.min(window.devicePixelRatio, 1.75, 1512 / Math.max(w, h));
    renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false);
    const aspect = (w / h) * (video.videoHeight / video.videoWidth);
    uniforms.crop.value.set(Math.min(1, aspect), Math.min(1, 1 / aspect));
    uniforms.pixel.value.set(1.25 / video.videoWidth, 1.25 / video.videoHeight);
    uniforms.height.value = canvas.height;
  }

  function project(index: number) {
    for (const strip of maps) {
      const length = strip.data.length / AREA;
      if (index < length) {
        unpack(strip.data, index * AREA, pixels);
        field.needsUpdate = true;
        const dancing = strip.name === "mountain";
        const driving = strip.name === "road";
        uniforms.dusk.value = dancing || driving ? 1 : 0;
        uniforms.portrait.value = dancing ? smooth((index - 70) / 30) * smooth((225 - index) / 30) : 0;
        const garden = strip.name === "arrival" || strip.name === "opening";
        const outside = garden ? smooth((index - length + 85) / 26) : 0;
        if (driving) uniforms.air.value = 0;
        else if (dancing) uniforms.air.value = smooth((index - 65) / 30);
        else if (garden) uniforms.air.value = outside;
        else uniforms.air.value = strip.name === "brunch" ? 0.32 : 0.5;
        return;
      }
      index -= length;
    }
  }

  function paint(now: number) {
    frame = 0;
    if (document.hidden || signal.aborted || reduced.matches) return;
    frame = requestAnimationFrame(paint);
    if (video.seeking || video.readyState < 2 || now - last < (video.paused ? 32 : 15)) return;
    const dt = Math.min(0.08, (now - last) / 1000);
    last = now;
    const time = video.currentTime;
    const index = Math.floor(time * FPS);
    if (!video.paused) rail?.style.setProperty("--progress", String(time / video.duration));
    if (index !== lastFrame) {
      project(index);
      lastFrame = index;
    }
    uniforms.clock.value += dt;
    uniforms.held.value += (Number(video.paused) - uniforms.held.value) * dt * 5;
    uniforms.glance.value.lerp(target, 1 - Math.exp(-dt * 7));
    uniforms.strength.value = maps.length ? Math.min(1, uniforms.strength.value + 2 * dt) : 0;
    const enter = smooth(time / 2.05);
    const leave = smooth((video.duration - time) / 1.22);
    const colour = Math.min(enter, leave);
    uniforms.colour.value = colour;
    uniforms.opening.value = 1 - enter;
    wind.visible = colour > 0.86 && uniforms.air.value > 0;
    if (colour !== lastColour) {
      lastColour = colour;
      stage.style.setProperty("--bloom", String(smooth(colour * 1.7)));
      stage.style.setProperty("--ink", String(smooth(colour * 4.6)));
      stage.style.setProperty("--words", String(smooth((colour - 0.45) * 3)));
    }
    try {
      renderer.render(scene, camera);
      if (!stage.hasAttribute("data-world")) stage.dataset.world = "";
    } catch {
      dispose();
    }
  }

  function sync() {
    if (stage.dataset.film !== "playing" && stage.dataset.film !== "paused") {
      delete stage.dataset.world;
      target.set(0, 0);
      cancelAnimationFrame(frame);
      frame = 0;
      rail = null;
    } else if (!frame && !document.hidden && !reduced.matches) {
      rail = stage.querySelector(".lulo-route");
      resize();
      frame = requestAnimationFrame(paint);
    }
  }
  // The media playing event can precede React committing the controls.
  const playback = new MutationObserver(sync);
  playback.observe(stage, { attributes: true, attributeFilter: ["data-film"] });
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  const events = new AbortController();
  const options = { signal: events.signal };
  function dispose() {
    events.abort();
    playback.disconnect();
    observer.disconnect();
    cancelAnimationFrame(frame);
    delete stage.dataset.world;
    for (const item of [picture, wind]) {
      item.geometry.dispose();
      item.material.dispose();
    }
    movie.dispose();
    field.dispose();
    renderer.dispose();
    signal.removeEventListener("abort", dispose);
  }
  stage.addEventListener(
    "pointermove",
    (event) => {
      if (!frame || (event.target as Element).closest("button, label, input")) return;
      const rect = stage.getBoundingClientRect();
      target.set(
        1 - (2 * (event.clientX - rect.left)) / rect.width,
        (2 * (event.clientY - rect.top)) / rect.height - 1,
      );
    },
    options,
  );
  stage.addEventListener("pointerleave", () => target.set(0, 0), options);
  stage.addEventListener("pointercancel", () => target.set(0, 0), options);
  document.addEventListener("visibilitychange", sync, options);
  canvas.addEventListener("webglcontextlost", dispose, options);
  reduced.addEventListener("change", dispose, options);
  signal.addEventListener("abort", dispose, { once: true });
  sync();

  return {
    setMaps(strips: MapStrip[]) {
      if (strips.some(({ data }) => !data.length || data.length % AREA !== 0)) return;
      const length = strips.reduce((n, strip) => n + strip.data.length / AREA, 0);
      if (Number.isFinite(video.duration) && length !== Math.round(FPS * video.duration)) return;
      maps = strips;
      lastFrame = -1;
    },
  };
}
