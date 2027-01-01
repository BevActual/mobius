/**
 * Turning a Scene object about any line through it, kept as Blender keeps a turn: three angles in degrees, about x,
 * then y, then z (R = Rz · Ry · Rx, as matrixOf in scene-format.ts builds it).
 */
import type { Vec3 } from './scene-format';

type M3 = [number, number, number, number, number, number, number, number, number]; // row-major

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** The turn as a matrix, rows first. */
export function turnMatrix(turn: Vec3): M3 {
  const [x, y, z] = turn.map(rad) as Vec3;
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  return [
    cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
    sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
    -sy, cy * sx, cy * cx,
  ];
}

/** The three angles of a turn matrix; when y is at ±90° (where x and z turn the same way) x is taken as 0. */
export function turnOf(m: M3): Vec3 {
  const sy = Math.max(-1, Math.min(1, -m[6]));
  const y = Math.asin(sy);
  if (Math.abs(sy) > 0.99999) return [0, deg(y), deg(Math.atan2(-m[1], m[4]))];
  return [deg(Math.atan2(m[7], m[8])), deg(y), deg(Math.atan2(m[3], m[0]))];
}

/** A turn by `degrees` about the unit line `axis` (in the world), as a matrix. */
function about(axis: Vec3, degrees: number): M3 {
  const [x, y, z] = axis;
  const c = Math.cos(rad(degrees)), s = Math.sin(rad(degrees)), t = 1 - c;
  return [
    t * x * x + c, t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c,
  ];
}

function times(a: M3, b: M3): M3 {
  const out = new Array<number>(9).fill(0) as M3;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[r * 3 + c] = a[r * 3]! * b[c]! + a[r * 3 + 1]! * b[3 + c]! + a[r * 3 + 2]! * b[6 + c]!;
  return out;
}

/** `turn` turned further by `degrees` about the world line `axis`. A turn about z alone just adds to z. */
export function turnAbout(turn: Vec3, axis: Vec3, degrees: number): Vec3 {
  if (Math.abs(axis[0]) < 1e-12 && Math.abs(axis[1]) < 1e-12) return [turn[0], turn[1], turn[2] + Math.sign(axis[2] || 1) * degrees];
  const l = Math.hypot(...axis) || 1;
  const next = turnOf(times(about([axis[0] / l, axis[1] / l, axis[2] / l], degrees), turnMatrix(turn)));
  // Tidy: -0 and 1e-13 read as 0.
  return next.map((v) => (Math.abs(v) < 1e-9 ? 0 : v)) as Vec3;
}
