// The geometry follows the camera's focus plane. Nearby things cross the frame
// faster than the distant hills, with enough extra picture to cover the sides.
export const relief = `
  uniform sampler2D reliefMap;
  uniform vec2 crop, glance;
  uniform float clock, strength, held, opening, portrait;
  varying vec2 filmUv, screenUv;

  void main() {
    filmUv = (uv - .5) * crop + .5;
    // A soft depth gradient keeps the mesh from folding along silhouettes.
    vec2 stepUv = 1.25 / vec2(textureSize(reliefMap, 0));
    vec4 field = vec4(0.);
    for (int i = -1; i <= 1; i++) {
      for (int j = -1; j <= 1; j++) {
        float weight = float((2 - abs(i)) * (2 - abs(j))) / 16.;
        field += weight * texture2D(reliefMap, filmUv + vec2(i,j) * stepUv);
      }
    }
    float near = (field.r - .5) * strength;
    vec2 p = position.xy;
    vec2 edge = 1. - smoothstep(vec2(.74), vec2(1.), abs(p));
    vec2 eye = glance * vec2(.061, .042);
    float orbit = mix(1., .24, portrait);
    float breeze = sin(clock * 1.6 + filmUv.y * 12. + filmUv.x * 8.)
                   + .5 * sin(clock * 2.4 + filmUv.x * 28.);
    float sway = sin(clock * 1.9 + filmUv.x * 21.);
    vec2 motion = vec2(.0037, .0014) * breeze * field.g
                + vec2(.0028, .001) * sway * field.b * held * orbit;
    p += edge * (eye * near * orbit + motion * strength);
    p *= 1. + .016 * strength + .05 * opening;
    p += eye * .19 * strength;
    screenUv = p * .5 + .5;
    gl_Position = vec4(p, 0., 1.);
  }
`;

export const wash = `
  uniform sampler2D movie, reliefMap;
  uniform float clock, colour, strength;
  uniform vec2 pixel;
  varying vec2 filmUv, screenUv;

  float grain(vec2 p) {
    return fract(52.982 * fract(dot(p, vec2(.06711, .005838))));
  }
  float value(vec2 p) {
    return dot(texture2D(movie, p).rgb, vec3(.28, .57, .15));
  }

  void main() {
    vec2 p = filmUv;
    vec3 image = texture2D(movie, p).rgb;
    float glow = texture2D(reliefMap, p).a * strength;
    image += vec3(.16, .09, .035) * glow * (.6 + .4 * sin(clock * 3. + p.x * 51. + p.y * 32.));
    if (colour < 1.) {
      float g = grain(floor(gl_FragCoord.xy));
      vec2 spot = p - vec2(.5, .14);
      float distance = length(spot) + .024 * sin(p.x * 19. + p.y * 9.)
        + .012 * cos(p.y * 43. + p.x * 13.) + .045 * (g - .5);
      float ink = smoothstep(-.10, .14, colour * 1.64 - distance);
      float paint = smoothstep(.18, .55, colour * 1.64 - distance);
      vec2 q = p + (g - .5) * pixel * 1.45;
      vec2 h = vec2(pixel.x, 0.), v = vec2(0., pixel.y);
      float edges = length(vec2(value(q+h)-value(q-h), value(q+v)-value(q-v)));
      float shade = 1. - value(q);
      float hatch = smoothstep(.81, 1., sin((q.x / pixel.x + q.y / pixel.y) * 1.55 + g));
      vec3 paper = vec3(.966, .923, .856) + (g - .5) * .036;
      vec3 lead = vec3(.23, .16, .12);
      vec3 sketch = mix(paper, lead, ink * clamp(edges * 1.6 + shade * (.10 + .21 * hatch), 0., .9));
      image = mix(sketch, image, paint);
    }
    // At the edge the wash breaks up into the fibres of the invitation.
    float grainy = grain(floor(gl_FragCoord.xy));
    float x = screenUv.x;
    float lip = .005 * sin(33. * x + sin(12. * x) * 4. + screenUv.y * 3.)
              + .002 * sin(125. * x + 3. * sin(x * 44.)) + .0018 * cos(247. * x);
    float edge = min(screenUv.y, (1. - screenUv.y) * 1.75) + lip + .009 * (grainy - .5);
    float feather = smoothstep(.007, .034, edge);
    vec3 parchment = vec3(.966, .923, .856) + (grainy - .5) * .04;
    gl_FragColor = vec4(mix(parchment, image, feather), 1.);
  }
`;

// A second clock keeps the breeze going when the camera stops.
export const flight = `
  uniform float clock, dusk, height, strength;
  uniform vec2 glance, crop;
  uniform sampler2D reliefMap;
  varying float alpha, angle, turn;
  void main() {
    float seed = position.x;
    float z = position.z;
    float t = clock * (.036 + .062 * z) + position.y;
    float a = t * 11. + seed * 78.;
    float x = seed * 1.34 - .17 + .09 * sin(a) + .033 * sin(a * 2.1);
    float y = fract(t) * 1.18 - .09;
    y = mix(1. - y, y, dusk);
    vec2 p = vec2(x, y) + glance * (z - .5) * .052;
    float ground = texture2D(reliefMap, (p - .5) * crop + .5).r;
    alpha = smoothstep(-.02,.10,z-ground) * strength;
    angle = a * 1.7;
    turn = abs(cos(a * 1.25));
    gl_Position = vec4(p * 2. - 1., 0., 1.);
    gl_PointSize = clamp(height * (.003 + .023 * z * z) * (1. - .48 * dusk), 2., 44.);
  }
`;

export const petal = `
  uniform float dusk, air;
  varying float alpha, angle, turn;
  void main() {
    vec2 p = gl_PointCoord * 2. - 1.;
    vec2 q = mat2(cos(angle),sin(angle),-sin(angle),cos(angle)) * p;
    q.x /= .21 + .52 * turn;
    q.y += .19 * q.x * q.x;
    float rose = 1. - smoothstep(.42, .94, length(q));
    float spark = exp(-dot(p,p)*5.);
    vec3 tint = mix(vec3(1.,.76,.68),vec3(1.,.87,.59),dusk);
    gl_FragColor = vec4(tint, mix(rose,spark,dusk) * alpha * air * (.36 + .34 * turn));
  }
`;
