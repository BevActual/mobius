import { starterScene, worldBox, writeScene, type Geometry, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';

/** Whether nothing has been done in it yet: a new scene, with the cube, light and camera each begins with. */
export const isUntouched = (doc: SceneDoc): boolean => writeScene(doc) === writeScene(starterScene());

/**
 * What comes from another app into a new scene takes the place of the cube it began with, and its light and camera
 * stand as near or as far as that is small or big: a part of 6 cm would be lost beside a cube of 2 m.
 */
export function inPlaceOfTheCube(doc: SceneDoc, came: readonly SceneObject[], geometry: (o: SceneObject) => Geometry | null): void {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const o of came) {
    if (o.kind === 'light' || o.kind === 'camera') continue;
    const box = worldBox(o, geometry(o));
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, box.min[k]!); max[k] = Math.max(max[k]!, box.max[k]!); }
  }
  const size = Math.max(...max.map((v, k) => v - min[k]!));
  if (!Number.isFinite(size) || size <= 0) return;
  doc.objects = doc.objects.filter((o) => o.id !== 'cube');
  // The cube is 2 m across, about a point 1 m up.
  const by = size / 2, middle = min.map((v, k) => (v + max[k]!) / 2);
  for (const o of doc.objects) if (o.id === 'light' || o.id === 'camera') {
    o.at = o.at.map((v, k) => middle[k]! + (v - (k === 2 ? 1 : 0)) * by) as Vec3;
    if (o.light) o.light.power *= by * by;
  }
}
