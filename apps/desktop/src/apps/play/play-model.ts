/**
 * Something made in 3D, or a model from elsewhere (.glb), as a kind of thing in a game: its file goes in the game's
 * `models/` as it is, only stood on the ground and made the size of something one can meet, and what it is solid as and
 * which moves it has are written in its kind, where a person or Mobius can change them.
 */
import { apply, geometryOf, matrixOf, type Geometry, type SceneObject, type Vec3 } from '../3d/scene-format';
import { fromGltf, readGltfFile } from '../3d/scene-gltf';
import { lighterShape } from '../3d/scene-lighter';
import { written, type Game, type Patch } from './play-format';

export interface Brought { kind: string; /** The model's file in the game, and what is in it. */ file: string; bytes: Uint8Array; patch: Patch; /** How far it reaches from its middle, in metres. */ reach: number; /** What was done to it on the way in, for the person to know. */ said: string | null }

/** Kept small: all of a game is sent to whoever plays it. */
export const MOST_MODEL = 60 * 1024 * 1024;
/** What things are solid as is felt with the feet, not seen. */
const SOLID = 600;
const round = (v: number, to = 1000) => Math.round(v * to) / to || 0;

/** The corners of a shape as a game has them: a model's front is where a game's 0 degrees looks. */
function corners(o: SceneObject, g: Geometry, scale: number, up: number): number[] {
  const m = matrixOf(o), out: number[] = [];
  for (let i = 0; i < g.positions.length; i += 3) {
    const [x, y, z] = apply(m, [g.positions[i]!, g.positions[i + 1]!, g.positions[i + 2]!]);
    out.push(-y * scale, x * scale, z * scale + up);
  }
  return out;
}
interface Box { min: Vec3; max: Vec3 }
function boxOf(points: readonly number[]): Box {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  points.forEach((v, i) => { const k = i % 3; if (v < min[k]!) min[k] = v; if (v > max[k]!) max[k] = v; });
  return { min, max };
}

/** A .glb whose whole scene is made larger or smaller and lifted, by one node put over all of it. */
export function stood(bytes: Uint8Array, scale: number, up: number): Uint8Array {
  if (scale === 1 && Math.abs(up) < 0.005) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), long = view.getUint32(12, true), rest = bytes.subarray(20 + long);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + long))) as { scene?: number; scenes?: { nodes?: number[] }[]; nodes?: unknown[] };
  const scene = json.scenes?.[json.scene ?? 0];
  if (!scene?.nodes?.length || !json.nodes) return bytes;
  json.nodes.push({ name: 'Stands', children: scene.nodes, scale: [scale, scale, scale], translation: [0, up, 0] });
  scene.nodes = [json.nodes.length - 1];
  const text = new TextEncoder().encode(JSON.stringify(json)), padded = Math.ceil(text.length / 4) * 4, out = new Uint8Array(20 + padded + rest.length).fill(0x20, 20, 20 + padded), to = new DataView(out.buffer);
  to.setUint32(0, 0x46546c67, true); to.setUint32(4, 2, true); to.setUint32(8, out.length, true); to.setUint32(12, padded, true); to.setUint32(16, 0x4e4f534a, true);
  out.set(text, 20); out.set(rest, 20 + padded);
  return out;
}

/** What the engine cannot read in a file, in words for the person who chose it. */
function unread(bytes: Uint8Array): string | null {
  if (bytes.length < 20 || new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true) !== 0x46546c67) return 'It is not a .glb file. Most 3D programs can export one.';
  if (bytes.length > MOST_MODEL) return `It is larger than ${MOST_MODEL / 1024 / 1024} MB.`;
  const needs = (readGltfFile(bytes).json as { extensionsRequired?: string[] }).extensionsRequired ?? [];
  if (needs.some((n) => /draco|meshopt/i.test(n))) return 'Its shapes are packed in a way games here do not read. Export it again without compression.';
  return null;
}

/** A name for a file that no other in the game has: "Old Tower" is `old-tower`, then `old-tower-2`. */
export function freeName(title: string, taken: (name: string) => boolean): string {
  const plain = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'model';
  for (let n = 1; ; n++) { const name = n === 1 ? plain : `${plain}-${n}`; if (!taken(name)) return name; }
}

/** The model as a new kind in the game. Throws an Error whose message can be shown when it cannot be one. */
export function modelKind(game: Game, title: string, given: Uint8Array, files: readonly string[]): Brought {
  const wrong = unread(given);
  if (wrong) throw new Error(wrong);
  const { objects } = fromGltf(given), json = readGltfFile(given).json as { skins?: unknown[]; animations?: { name?: string; extras?: { pace?: number } }[] };
  const shapes = objects.filter((o) => !o.hidden).flatMap((o) => { const g = geometryOf(o); return g ? [{ o, g }] : []; });
  if (!shapes.length) throw new Error('There is no shape in it.');
  // How large it is, and where its foot is, before anything is done to it.
  const all = boxOf(shapes.flatMap(({ o, g }) => { const b = boxOf(corners(o, g, 1, 0)); return [...b.min, ...b.max]; }));
  const size = Math.max(...all.max.map((v, k) => v - all.min[k]!));
  // One made in centimetres or millimetres comes in a hundred or a thousand times too large.
  let scale = 1;
  while (size * scale > 100) scale /= 10;
  while (size > 0 && size * scale < 0.05) scale *= 10;
  const up = -all.min[2] * scale, tall = (all.max[2] - all.min[2]) * scale;
  const reach = Math.max(...[0, 1].flatMap((k) => [Math.abs(all.min[k]!), Math.abs(all.max[k]!)])) * scale;
  const moves = Object.fromEntries((json.animations ?? []).flatMap((a) => (a.name ? [[a.name, round(a.extras?.pace ?? 0)]] : [])));
  // What has bones bends, and is solid as its middle: someone is as wide as their shoulders, not as their arms held out.
  const person = !!json.skins?.length;
  const solid = person
    ? [{ kind: 'cylinder', at: [0, 0, round(tall / 2)], scale: [round(tall * 0.17), round(tall * 0.17), round(tall / 2)] }]
    : shapes.map(({ o, g }) => {
      const few = g.indices.length / 3 > SOLID ? lighterShape(g, SOLID / (g.indices.length / 3)) : g, points = corners(o, few ?? g, scale, up);
      if (few && few.indices.length / 3 <= SOLID * 3) return { name: o.name, kind: 'mesh', mesh: { positions: points.map((v) => round(v)), indices: [...few.indices] } };
      const b = boxOf(points);
      return { name: o.name, kind: 'cube', at: b.max.map((v, k) => round((v + b.min[k]!) / 2)), scale: b.max.map((v, k) => Math.max(0.005, round((v - b.min[k]!) / 2))) };
    });
  const kind = freeName(title, (n) => game.kinds.has(n) || files.includes(`models/${n}.glb`)), file = `models/${kind}.glb`;
  const made = { version: 1, name: title, look: { model: file, ...(Object.keys(moves).length ? { moves } : {}) }, body: { as: 'stays', solid } };
  const sized = (v: number) => (v < 1 ? `${Math.round(v * 100)} cm` : `${round(v, 10)} m`);
  return { kind, file, reach: person ? 0.4 : reach, bytes: stood(given, scale, up), patch: { [`kinds/${kind}.json`]: `${written(made)}\n` }, said: scale === 1 ? null : `It was ${sized(size)} large, so it came in at ${sized(size * scale)}. Change its size at the right.` };
}
