import {
  BufferGeometry,
  DepthTexture,
  DoubleSide,
  HalfFloatType,
  MathUtils,
  Matrix4,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";

import type { Book, Model } from "./geometry";

import { frameCamera } from "./camera";
import { petals } from "./petals";
import * as shaders from "./shaders";

export function createWorld(canvas: HTMLCanvasElement) {
  const gl = new WebGLRenderer({ canvas, antialias: false });
  if (!gl.extensions.has("EXT_color_buffer_float") && !gl.extensions.has("EXT_color_buffer_half_float")) {
    gl.dispose();
    throw new Error("Unsupported render targets");
  }
  const scene = new Scene();
  const camera = new PerspectiveCamera(42, 1, 0.05, 280);
  const light = new OrthographicCamera(-1, 1, 1, -1, 0.1, 118);
  const sun = new Vector3();
  const lightPV = new Matrix4();
  const size = new Vector2();
  const shadowSize = window.innerWidth < 700 ? 1024 : 1536;
  const shadow = new WebGLRenderTarget(shadowSize, shadowSize, { minFilter: NearestFilter, magFilter: NearestFilter });
  shadow.depthTexture = new DepthTexture(shadowSize, shadowSize, UnsignedIntType);
  const main = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
  const soft = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  const previous = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  const uniforms: Record<string, { value: unknown }> = {};
  function set(name: string, value: unknown) {
    if (uniforms[name]) uniforms[name].value = value;
    else uniforms[name] = { value };
  }
  set("size", size);
  set("image", main.texture);
  set("soft", soft.texture);
  set("shade", shadow.depthTexture);
  set("lightPV", lightPV);
  set("sun", sun);

  const quad = new PlaneGeometry(2, 2);
  function pass(fragmentShader: string) {
    const mesh = new Mesh(
      quad,
      new ShaderMaterial({ uniforms, vertexShader: shaders.flat, fragmentShader, depthTest: false, depthWrite: false }),
    );
    mesh.frustumCulled = false;
    return mesh;
  }
  const sky = pass(shaders.sky);
  sky.renderOrder = -5;
  const glow = pass(shaders.glow);
  const finish = pass(shaders.finish);
  const empty = new BufferGeometry();
  const surface = { vertexShader: shaders.vertexShader, uniforms, side: DoubleSide };
  const model = new Mesh(empty, new ShaderMaterial({ ...surface, fragmentShader: shaders.fragmentShader }));
  const caster = new Mesh(
    empty,
    new ShaderMaterial({ ...surface, fragmentShader: "void main(){gl_FragColor=vec4(1.);}" }),
  );
  model.frustumCulled = caster.frustumCulled = false;
  const wind = petals(uniforms);
  scene.add(sky, model, wind);
  let lastShadow = -1;
  let lastLocal = -1;
  let lastScene = -1;
  let quality = 1;
  let slowFrames = 0;
  const { smoothstep, clamp } = MathUtils;

  function resize() {
    const w = canvas.clientWidth || 1,
      h = canvas.clientHeight || 1;
    const scale = Math.min(window.devicePixelRatio, 1.8, 1570 / Math.max(w, h)) * quality;
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    if (size.x === width && size.y === height) return;
    size.set(width, height);
    camera.aspect = width / height;
    gl.setSize(width, height, false);
    previous.setSize(width, height);
    main.setSize(width, height);
    soft.setSize(Math.ceil(width / 6), Math.ceil(height / 6));
  }

  // Reuse a shadow map while the camera moves between animation samples.
  function draw(
    asset: Model,
    local: number,
    clock: number,
    x: number,
    y: number,
    blend: number,
    outgoing: boolean,
    view?: { book: Book; local: number },
  ) {
    const { book, geometry, poses, frames } = asset;
    const id = book.chapter;
    wind.visible = id === 0;
    model.geometry = caster.geometry = geometry;
    set("poses", poses);
    set("chapter", id);
    const { target, focus, direction, across, upward } = frameCamera(
      camera,
      view?.book ?? book,
      view?.local ?? local,
      clock,
      x,
      y,
    );
    set("direction", direction);
    set("across", across);
    set("upward", upward);
    set("focus", focus);
    set("day", id === 1 ? (book.daylight ? 1 : smoothstep(local, 0.08, 1.29)) : id === 2 || id === 5 ? 1 : 0);
    set("night", id === 4 ? smoothstep(local, 0.14, 3.8) : 0);
    set("clock", clock);
    set("moment", local);
    set("pose", clamp((local * 25) / book.step, 0, frames - 1));
    set("previous", outgoing ? null : previous.texture);
    set("transition", blend);
    if (lastScene !== id || clock - lastShadow > 0.09 || Math.abs(local - lastLocal) > 0.18) {
      const { radius, center } = book;
      const pivot = center ? new Vector3(...center) : target;
      sun.set(...book.sun).normalize();
      light.left = light.bottom = -radius;
      light.right = light.top = radius;
      light.position.copy(sun).multiplyScalar(56).add(pivot);
      light.up.set(0, 0, 1);
      light.lookAt(pivot);
      light.updateProjectionMatrix();
      light.updateMatrixWorld();
      lightPV.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse);
      gl.setRenderTarget(shadow);
      gl.render(caster, light);
      lastScene = id;
      lastShadow = clock;
      lastLocal = local;
    }
    gl.setRenderTarget(main);
    gl.render(scene, camera);
    gl.setRenderTarget(soft);
    gl.render(glow, camera);
    gl.setRenderTarget(outgoing ? previous : null);
    gl.render(finish, camera);
  }
  return {
    begin(time: number, duration: number, dt: number) {
      if (dt > 0.045 && quality > 0.66 && ++slowFrames >= 12) {
        quality *= 0.8;
        slowFrames = 0;
      } else if (dt < 0.034) slowFrames = 0;
      resize();
      set("progress", clamp(time / 5.2, 0, 1));
      set("closing", smoothstep(time, duration - 0.92, duration));
    },
    draw,
    dispose() {
      for (const o of [model, caster, glow, finish, sky, wind]) o.material.dispose();
      for (const o of [quad, empty, wind.geometry, shadow, main, soft, previous]) o.dispose();
      gl.dispose();
    },
  };
}
