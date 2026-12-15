import { DoubleSide, LatheGeometry, Mesh, ShaderMaterial, CanvasTexture, Vector2 } from "three";

// The first place setting fills the frame as the moon gives way to the table.
export function porcelain(canvas: HTMLCanvasElement) {
  const logo = canvas.closest("#top")?.querySelector<HTMLImageElement>('a[href="#top"] img');
  const art = document.createElement("canvas");
  art.width = art.height = 256;
  if (logo?.naturalWidth) art.getContext("2d")?.drawImage(logo, 16, 16, 224, 224);
  const stamp = new CanvasTexture(art);
  const profile = [
    [0, 0.9],
    [0.093, 0.9],
    [0.103, 0.901],
    [0.111, 0.905],
    [0.12, 0.912],
    [0.131, 0.916],
    [0.156, 0.917],
    [0.162, 0.915],
    [0.162, 0.912],
    [0.15, 0.89],
    [0.132, 0.871],
    [0.186, 0.871],
    [0.189, 0.868],
    [0.189, 0.836],
  ].map(([radius, height]) => new Vector2(radius, height));
  const geometry = new LatheGeometry(profile, 96).rotateX(Math.PI / 2);
  const material = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { stamp: { value: stamp } },
    vertexShader: `
      varying vec3 p,n;
      void main(){
        p=position;n=normal;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `
      varying vec3 p,n;
      uniform sampler2D stamp;
      void main(){
        vec3 eye=cameraPosition-p;
        vec3 N=normalize(n);
        if(dot(N,eye)<0.)N=-N;
        vec3 sun=normalize(vec3(-.8,.5,1.));
        float r=length(p.xy),w=max(.0005,fwidth(r));
        float angle=atan(p.y,p.x);
        float rim=abs(r-.152+.00046*cos(16.*angle));
        float gold=1.-smoothstep(.00065,.00085+w,rim);
        float shade=.58+.45*dot(N,sun)-.13*smoothstep(.09,.12,r);
        vec3 c=mix(vec3(.96,.82,.64),vec3(.58,.235,.052),gold)*shade;
        float shine=pow(max(dot(N,normalize(sun+normalize(eye))),0.),65.);
        vec2 uv=mat2(.97,.24,-.24,.97)*p.xy/.128+.5;
        float ink=texture2D(stamp,uv).a;
        c=mix(c,vec3(.33,.007,.009),ink);
        c+=vec3(1.,.79,.49)*shine*(.37+gold);
        if(p.z<.872){
          float weave=sin(1830.*r+.4*cos(104.*angle));
          c=vec3(.44,.23,.105)*(.48+.08*weave+.51*smoothstep(.126,.178,r));
        }
        gl_FragColor=vec4(c,length(eye));
      }`,
  });
  const mesh = new Mesh(geometry, material);
  return {
    mesh,
    dispose() {
      stamp.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}
