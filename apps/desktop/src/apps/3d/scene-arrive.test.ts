import { expect, it } from 'vitest';
import { inPlaceOfTheCube, isUntouched } from './scene-arrive';
import { geometryOf, newObject, starterScene } from './scene-format';

it('what comes into a new scene takes the cube’s place, and the camera and the light come as near as it is small', () => {
  const doc = starterScene(), small = { ...newObject(doc.objects, 'cube', [0, 0, 0.1]), scale: [0.1, 0.1, 0.1] as [number, number, number] };
  expect(isUntouched(doc)).toBe(true);
  inPlaceOfTheCube(doc, [small], geometryOf);
  expect(doc.objects.map((o) => o.id)).toEqual(['light', 'camera']);
  expect(doc.objects[1]!.at.map((v) => Math.round(v * 100) / 100)).toEqual([0.74, -0.69, 0.5]);
  expect(doc.objects[0]!.light!.power).toBeCloseTo(10);
  expect(isUntouched(doc)).toBe(false);
});
