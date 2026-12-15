import {
  BufferGeometry,
  CustomBlending,
  OneFactor,
  ZeroFactor,
  SrcAlphaFactor,
  OneMinusSrcAlphaFactor,
  DepthTexture,
  DoubleSide,
  HalfFloatType,
  MathUtils,
  Matrix4,
  LinearMipmapLinearFilter,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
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
import { porcelain } from "./porcelain";
import * as shaders from "./shaders";
import { sampleParty } from "./sketch";

export function createWorld(canvas: HTMLCanvasElement) {
  const gl = new WebGLRenderer({ canvas, alpha: true, antialias: false });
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
  const filtered = { generateMipmaps: true, minFilter: LinearMipmapLinearFilter };
  const hdr = { ...filtered, type: HalfFloatType };
  const main = new WebGLRenderTarget(1, 1, hdr);
  const soft = new WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false });
  const mirror = new WebGLRenderTarget(1, 1, hdr);
  const contact = new WebGLRenderTarget(512, 512, filtered);
  const overhead = new OrthographicCamera(-1, 1, 1, -1, 0.1, 64);
  overhead.up.set(0, 1, 0);
  const footprint = new Matrix4();
  const previous = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  const uniforms: Record<string, { value: unknown }> = {};
  function set(name: string, value: unknown) {
    if (uniforms[name]) uniforms[name].value = value;
    else uniforms[name] = { value };
  }
  const party = sampleParty(canvas);
  set("sketch", party?.texture ?? null);
  set("marks", party?.count ?? 0);
  set("size", size);
  set("image", main.texture);
  set("soft", soft.texture);
  set("shade", shadow.depthTexture);
  set("lightPV", lightPV);
  set("footprint", footprint);
  set("contact", contact.texture);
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
  const ink = new Points(
    empty,
    new ShaderMaterial({
      ...surface,
      defines: { INK: 1 },
      fragmentShader: shaders.ink,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  ink.frustumCulled = false;
  const page = new Scene();
  page.add(finish, ink);
  const lit = new ShaderMaterial({ ...surface, fragmentShader: shaders.fragmentShader });
  const silk = new ShaderMaterial({
    ...surface,
    fragmentShader: shaders.veil,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    blending: CustomBlending,
    blendSrc: SrcAlphaFactor,
    blendDst: OneMinusSrcAlphaFactor,
    // The opaque pass stores camera distance in alpha for the lens.
    blendSrcAlpha: ZeroFactor,
    blendDstAlpha: OneFactor,
  });
  const model = new Mesh(empty, [lit, silk]);
  const reflection = new Mesh(
    empty,
    new ShaderMaterial({
      ...surface,
      defines: { REFLECTED: 1 },
      fragmentShader: shaders.reflection,
    }),
  );
  reflection.frustumCulled = false;
  const silhouettes = new Mesh(
    empty,
    new ShaderMaterial({
      ...surface,
      defines: { CONTACT: 1 },
      fragmentShader: "void main(){gl_FragColor=vec4(1.,gl_FragCoord.z,0.,1.);}",
    }),
  );
  silhouettes.frustumCulled = false;
  const caster = new Mesh(
    empty,
    new ShaderMaterial({ ...surface, fragmentShader: "void main(){gl_FragColor=vec4(1.);}" }),
  );
  model.frustumCulled = caster.frustumCulled = false;
  let plate: ReturnType<typeof porcelain> | undefined;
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
    const scale = Math.min(window.devicePixelRatio, 2, 1880 / Math.max(w, h)) * quality;
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    if (size.x === width && size.y === height) return;
    size.set(width, height);
    camera.aspect = width / height;
    gl.setSize(width, height, false);
    previous.setSize(width, height);
    main.setSize(width, height);
    soft.setSize(Math.ceil(width / 3), Math.ceil(height / 3));
    mirror.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
  }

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
    if (id === 5 && !plate) {
      plate = porcelain(canvas);
      scene.add(plate.mesh);
    }
    if (plate) plate.mesh.visible = id === 5;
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
    set("carry", blend > 0 && !view);
    // Reuse the sunlight map between animation samples.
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
    // Project only the moving silhouettes. Mip levels soften the shadow away from the feet.
    const extent = clamp(focus * 1.12, 6, 24);
    overhead.left = overhead.bottom = -extent;
    overhead.top = overhead.right = extent;
    overhead.position.copy(target);
    overhead.position.z += 28;
    overhead.lookAt(target);
    overhead.updateProjectionMatrix();
    overhead.updateMatrixWorld();
    footprint.multiplyMatrices(overhead.projectionMatrix, overhead.matrixWorldInverse);
    silhouettes.geometry = geometry;
    gl.setRenderTarget(contact);
    gl.render(silhouettes, overhead);
    // The floor is at z=0. Reflect the actual dancers and lamps at half resolution.
    const polished = id === 4 && local > 1 && local < 10 && quality > 0.65;
    if (polished) {
      reflection.geometry = geometry;
      gl.setRenderTarget(mirror);
      gl.render(reflection, camera);
      reflection.geometry = empty;
    }
    set("floorLight", polished ? mirror.texture : null);
    gl.setRenderTarget(main);
    gl.render(scene, camera);
    gl.setRenderTarget(soft);
    gl.render(glow, camera);
    gl.setRenderTarget(outgoing ? previous : null);
    ink.geometry = asset.dots;
    gl.render(page, camera);
  }
  return {
    begin(time: number, duration: number, dt: number) {
      // A phone in low power mode can hold a steady 30 fps.
      if (dt > 0.045 && quality > 0.66 && ++slowFrames >= 10) {
        quality *= 0.8;
        slowFrames = 0;
      } else if (dt < 0.04) slowFrames = Math.max(0, slowFrames - 1);
      resize();
      set("progress", clamp(time / 5.2, 0, 1));
      set("closing", smoothstep(time, duration - 0.92, duration));
    },
    draw,
    dispose() {
      party?.texture.dispose();
      plate?.dispose();
      ink.material.dispose();
      lit.dispose();
      silk.dispose();
      for (const o of [reflection, silhouettes, caster, glow, finish, sky, wind]) o.material.dispose();
      for (const o of [quad, empty, wind.geometry, shadow, main, soft, previous, mirror, contact]) o.dispose();
      gl.dispose();
    },
  };
}
