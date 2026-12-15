import { MathUtils, type PerspectiveCamera, Vector3 } from "three";

import type { Book } from "./geometry";

const { clamp, smoothstep, lerp } = MathUtils;

function sample(rows: number[][], frame: number) {
  const a = clamp(frame, 0, rows.length - 1),
    i = Math.floor(a);
  const next = rows[Math.min(rows.length - 1, i + 1)];
  return rows[i].map((v, k) => lerp(v, next[k], a - i));
}

// A smooth dolly through the opening drawing. Key times are uneven.
function dolly(path: number[][], t: number) {
  let i = 1;
  while (i < path.length - 1 && t > path[i][0]) i++;
  const a = path[Math.max(0, i - 2)],
    b = path[i - 1],
    c = path[i],
    d = path[Math.min(path.length - 1, i + 1)];
  const h = c[0] - b[0],
    x = (t - b[0]) / h;
  return b.map(
    (v, k) =>
      lerp(v, c[k], smoothstep(x, 0, 1)) +
      h * x * (1 - x) * (((1 - x) * (c[k] - a[k])) / (c[0] - a[0]) - (x * (d[k] - b[k])) / (d[0] - b[0])),
  );
}

export function frameCamera(
  camera: PerspectiveCamera,
  book: Book,
  local: number,
  clock: number,
  dx: number,
  dy: number,
) {
  const { aspect } = camera;
  const phone = clamp((1.22 - aspect) / 0.63, 0, 1);
  const frame = local * 25;
  const record = sample(book.camera, frame);
  if (book.phone && phone > 0) {
    const narrow = sample(book.phone, frame);
    for (let i = 0; i < record.length; i++) record[i] = lerp(record[i], narrow[i], phone);
  }
  const eye = new Vector3().fromArray(record);
  const target = new Vector3().fromArray(record, 3);
  camera.up.fromArray(record, 6).normalize();
  const id = book.chapter;
  const t = clamp(local / 5.2, 0, 1);
  let tangent = record[10] / (2 * record[9]) / Math.max(aspect, book.phone ? 0.49 : 1.31);
  if (!book.phone)
    tangent *= 1 + phone * (id === 3 ? 0.62 : id === 2 ? 0.22 - 0.04 * smoothstep(local, 3.5, 4.4) : 0.18);
  if (book.path && local < 5.55) {
    const [, x, y, z, ax, ay, az, mm] = dolly(book.path, t);
    const first = 1 - smoothstep(t, 0, 0.224),
      wide = clamp((aspect - 1.6) / 0.55, 0, 1);
    const blend = 1 - smoothstep(local, 4.49, 5.55);
    tangent = lerp(tangent, (18 / mm) * (1 / Math.max(aspect, 1.22) + phone * (0.097 + first * 0.185)), blend);
    eye.lerp(new Vector3(x, y, z), blend);
    target.lerp(
      new Vector3(ax, ay - 0.24 * phone * smoothstep(t, 0.87, 1), az + first * (phone * 2.8 - wide * 4.4 - 0.54)),
      blend,
    );
    camera.up.lerp(new Vector3(0, 0, 1), blend).normalize();
  }
  if (id === 1) {
    target.x += phone * 0.39 * smoothstep(local, 0, 0.85) * (1 - smoothstep(local, 1.43, 2.38));
    target.z += 0.13 * phone * smoothstep(local, 0, 0.42);
  }
  if (id === 2) {
    target.z -= (0.1 + 0.08 * phone) * (1 - smoothstep(local, 3.5, 4.4));
    tangent *= 1 + 0.105 * (1 - smoothstep(local, 1, 2.1));
  }
  if (id === 5) {
    tangent *= 1 - 0.15 * smoothstep(local, 3.55, 5) * phone;
    target.z -= 0.095 * smoothstep(local, 0.31, 1.8) * (1 - smoothstep(local, 2.3, 4));
  }
  const dist = eye.distanceTo(target);
  const side = new Vector3().subVectors(target, eye).cross(camera.up).normalize();
  const drift = Math.min(0.58, dist * 0.083) + (book.path ? Math.max(0, dist * 0.034 - 0.35) : 0);
  eye.addScaledVector(side, (dx + 0.064 * Math.sin(clock * 0.49)) * drift);
  eye.z += dy * drift * 0.51;
  camera.position.copy(eye);
  camera.fov = MathUtils.radToDeg(2 * Math.atan(tangent));
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  const direction = camera.getWorldDirection(new Vector3());
  const across = direction.clone().cross(camera.up).normalize();
  const upward = across.clone().cross(direction);
  const focus = id === 0 ? dist * (1 - 0.51 * smoothstep(t, 0.41, 0.64) * (1 - smoothstep(t, 0.83, 1))) : dist;
  return {
    target,
    focus,
    direction,
    across: across.multiplyScalar(2 * tangent * aspect),
    upward: upward.multiplyScalar(2 * tangent),
  };
}
