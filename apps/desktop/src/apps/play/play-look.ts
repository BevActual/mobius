/** Small pictures of things made of shapes, drawn here by hand: what a kind is known by in lists, and what there is to add. */
import { apply, geometryOf, matrixOf, type SceneObject, type Vec3 } from '../3d/scene-format';
import type { Kind } from './play-format';
import { surfaceOf } from './play-surfaces';

type Shape = NonNullable<NonNullable<Kind['look']>['objects']>[number];
const SIZE = 112, MOST = 90;
const LIGHT: Vec3 = [0.42, -0.5, 0.76];
/** From before it and to its side, and from a little above. */
const WAY = (-52 * Math.PI) / 180, DOWN = 0.42;
const rgb = (hex: string | undefined): Vec3 => { const h = /^#([0-9a-f]{6})$/i.exec(hex ?? '')?.[1] ?? 'cccccc'; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Vec3; };
const kept = new Map<string, string | null>();

/** The picture of some shapes as a data address, or null where there is nothing to draw with. */
export function lookOf(objects: readonly Shape[] | undefined): string | null {
  if (!objects?.length) return null;
  const key = JSON.stringify(objects), had = kept.get(key);
  if (had !== undefined) return had;
  let made: string | null = null;
  try { made = draw(objects); } catch { /* One of a kind that is not drawn here. */ }
  if (kept.size > 400) kept.clear();
  kept.set(key, made);
  return made;
}

function draw(objects: readonly Shape[]): string | null {
  const volume = (o: Shape) => (o.scale ?? [1, 1, 1]).reduce((a, b) => a * Math.max(Math.abs(b), 0.02), 1);
  const largest = objects.length > MOST ? [...objects].sort((a, b) => volume(b) - volume(a)).slice(0, MOST) : objects;
  const canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }), on = canvas.getContext('2d');
  if (!on) return null;
  const [s, c, sd, cd] = [Math.sin(WAY), Math.cos(WAY), Math.sin(DOWN), Math.cos(DOWN)];
  // Across, up, and how near.
  const seen = ([x, y, z]: Vec3): Vec3 => { const along = x * c + y * s; return [-x * s + y * c, z * cd - along * sd, along * cd + z * sd]; };
  const sides: { at: [Vec3, Vec3, Vec3]; fill: string; near: number }[] = [];
  for (const o of largest) {
    const all = { id: '', name: '', at: [0, 0, 0], turn: [0, 0, 0], scale: [1, 1, 1], ...o } as unknown as SceneObject, g = geometryOf(all);
    if (!g) continue;
    const m = matrixOf(all), colour = rgb(surfaceOf(o.material?.made_of)?.colour ?? o.material?.colour ?? '#c8c8cc'), glow = Math.min(1, (o.material?.emit ?? 0) * 0.6);
    const points: Vec3[] = [];
    for (let i = 0; i < g.positions.length; i += 3) points.push(apply(m, [g.positions[i]!, g.positions[i + 1]!, g.positions[i + 2]!]));
    for (let i = 0; i < g.indices.length; i += 3) {
      const [p, q, r] = [points[g.indices[i]!]!, points[g.indices[i + 1]!]!, points[g.indices[i + 2]!]!];
      const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], long = Math.hypot(n[0]!, n[1]!, n[2]!);
      const at = [seen(p), seen(q), seen(r)] as [Vec3, Vec3, Vec3];
      // Only what faces us.
      if (!long || (at[1][0] - at[0][0]) * (at[2][1] - at[0][1]) - (at[1][1] - at[0][1]) * (at[2][0] - at[0][0]) <= 0) continue;
      const lit = Math.max(0, (n[0]! * LIGHT[0] + n[1]! * LIGHT[1] + n[2]! * LIGHT[2]) / long), much = Math.max(0.56 + 0.52 * lit, glow * 1.15);
      sides.push({ at, fill: `rgb(${colour.map((x) => Math.round(Math.min(255, x * much))).join(' ')})`, near: at[0][2] + at[1][2] + at[2][2] });
    }
  }
  if (!sides.length) return null;
  const flat = sides.flatMap((x) => x.at), [x0, x1, y0, y1] = [Math.min(...flat.map((p) => p[0])), Math.max(...flat.map((p) => p[0])), Math.min(...flat.map((p) => p[1])), Math.max(...flat.map((p) => p[1]))];
  const fit = (SIZE - 8) / Math.max(x1 - x0, y1 - y0, 0.001), px = (p: Vec3): [number, number] => [SIZE / 2 + (p[0] - (x0 + x1) / 2) * fit, SIZE / 2 - (p[1] - (y0 + y1) / 2) * fit];
  for (const t of sides.sort((a, b) => a.near - b.near)) {
    on.beginPath();
    t.at.forEach((p, i) => { const [x, y] = px(p); if (i) on.lineTo(x, y); else on.moveTo(x, y); });
    on.closePath();
    on.fillStyle = on.strokeStyle = t.fill;
    on.lineWidth = 0.7;
    on.fill(); on.stroke();
  }
  return canvas.toDataURL();
}
