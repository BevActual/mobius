/** What a material is shown on while it is made: a ball of it on a floor of it, a slab, or the very thing it is for, in a low sun. */
import type { Camera } from '../cad/cad-view';
import { madeMaterial, worldBox, type Geometry, type Material, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';
import type { Recipe } from './scene-made';

export type Shown = 'ball' | 'flat' | 'object';
const PLAIN: Material = { colour: '#4a4c50', metal: 0, rough: 0.85 };
const thing = (id: string, kind: SceneObject['kind'], at: Vec3, scale: Vec3, material: Material): SceneObject => ({ id, name: id, kind, at, turn: [0, 0, 0], scale, material, ...(kind === 'sphere' ? { smooth: true as const } : {}) });

export function stageOf(r: Recipe, shown: Shown, own: SceneObject | null, geometry: (o: SceneObject) => Geometry | null): { doc: SceneDoc; cam: Camera } {
  // Two pieces of it go round the ball, whatever it is the size of: cloth is looked at closer than a cliff.
  const made = madeMaterial(r), objects: SceneObject[] = [], k = r.metres * 0.32;
  let cam: Camera = { yaw: -Math.PI / 2, pitch: 0.2, dist: k * 5, target: [0, 0, k * 0.94] };
  if (shown === 'ball') objects.push(thing('ball', 'sphere', [0, 0, k], [k, k, k], made), thing('floor', 'plane', [0, 0, 0], [k * 40, k * 40, 1], made));
  else if (shown === 'flat') { objects.push(thing('floor', 'plane', [0, 0, 0], [k * 40, k * 40, 1], made)); cam = { yaw: -Math.PI / 2, pitch: 0.85, dist: k * 5, target: [0, 0, 0] }; }
  else if (own) {
    const o = { ...own, material: made }, box = worldBox(o, geometry(o)), mid = [0, 1, 2].map((a) => (box.min[a]! + box.max[a]!) / 2) as Vec3, size = Math.hypot(...box.max.map((v, a) => v - box.min[a]!));
    objects.push({ ...o, at: [o.at[0] - mid[0], o.at[1] - mid[1], o.at[2] - box.min[2]] }, thing('floor', 'plane', [0, 0, 0], [size * 20, size * 20, 1], PLAIN));
    cam = { yaw: -1.1, pitch: 0.3, dist: size * 1.7, target: [0, 0, (box.max[2] - box.min[2]) / 2] };
  }
  return { cam, doc: { version: 1, world: { colour: '#3d434c', strength: 1, sky: 'studio' }, objects: [...objects, { id: 'sun', name: 'Sun', kind: 'light', at: [0, 0, 5], turn: [52, 0, -52], scale: [1, 1, 1], light: { type: 'sun', power: 3.6, colour: '#ffedd8', size: 1 } }] } };
}
/** The ball alone, filling a square picture. */
export const closeBall = (r: Recipe): Camera => { const k = r.metres * 0.32; return { yaw: -Math.PI / 2, pitch: 0.1, dist: k * 3.42, target: [0, 0, k] }; };
