import { BufferGeometry, Float32BufferAttribute, Mesh, ShaderMaterial, DoubleSide } from "three";

export function petals(uniforms: Record<string, { value: unknown }>) {
  const ornament = new BufferGeometry(),
    verts: number[] = [],
    offsets: number[] = [],
    index: number[] = [];
  let rand = 154034;
  const r = () => (rand = Math.imul(rand, 16807) >>> 0) / 4294967296;
  for (let j = 0; j < 82; j++) {
    const origin = [r() * 21 - 13, r(), r(), r()];
    const k = verts.length / 3;
    for (const [x, y, z] of [
      [0, 0, -0.17],
      [0, -1, 0],
      [0.54, -0.48, 0.06],
      [0.72, 0.17, 0.17],
      [0.4, 0.78, 0.29],
      [0, 0.67, 0.2],
      [-0.43, 0.78, 0.37],
      [-0.72, 0.18, 0.26],
      [-0.48, -0.48, 0.09],
    ]) {
      verts.push(x, y, z);
      offsets.push(...origin);
    }
    for (let i = 1; i <= 8; i++) index.push(k, k + i, k + (i % 8) + 1);
  }
  ornament.setAttribute("position", new Float32BufferAttribute(verts, 3));
  ornament.setAttribute("seed", new Float32BufferAttribute(offsets, 4));
  ornament.setIndex(index);
  const petals = new Mesh(
    ornament,
    new ShaderMaterial({
      side: DoubleSide,
      uniforms,
      vertexShader: `
 uniform float clock;attribute vec4 seed;varying vec3 world;varying vec3 blush;
 mat2 rotate2(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
 void main(){
   float f=fract(clock*(.064+.065*seed.z)+seed.y);
   float phase=seed.w*6.28+clock*(1.55+seed.y);
   float across=seed.y<.63?-1.:1.;
   vec3 p=vec3(seed.x+f*2.9+.43*cos(phase),across*(2.67-2.8*f*seed.z+.21*sin(phase*1.3)),(3.55+.58*seed.w)*(1.-f)+.115*sin(phase*1.83));
   vec3 leaf=position*(.024+.013*seed.z)*smoothstep(.0,.13,f)*(1.-smoothstep(.87,.99,f));
   leaf.yz*=rotate2(phase*2.7);leaf.xz*=rotate2(phase*.83);leaf.xy*=rotate2(phase*.89);
   world=p+leaf;blush=mix(vec3(.81,.057,.107),vec3(1.34,.64,.44),seed.w)*(.86+.27*sin(phase+position.y));
   gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
 }`,
      fragmentShader: `varying vec3 world,blush;void main(){gl_FragColor=vec4(blush,length(world-cameraPosition));}`,
    }),
  );
  petals.frustumCulled = false;
  return petals;
}
