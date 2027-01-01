import { describe, expect, it } from 'vitest';
import { newFigure } from './scene-figure';
import type { SceneObject } from './scene-format';
import { toGlb } from './scene-gltf';
import { shapeOf } from './scene-modifiers';
import { dataUrlOf, drawChange, drawFrom, intoScene, meanFinish, nextSide, standing, thingName } from './scene-model';
import { geometryCache } from './scene-view';

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1, 2, 3]);
const box = (at: [number, number, number], texture?: string): SceneObject => ({ id: `b${at[0]}`, name: 'Box', kind: 'cube', at, turn: [0, 0, 0], scale: [2, 2, 4], material: { colour: '#ffffff', metal: 0, rough: 0.3, ...(texture ? { texture } : {}) } }) as SceneObject;
const file = (objects: SceneObject[]) => toGlb({ version: 1, world: { colour: '#000000', strength: 1 }, objects }, geometryCache(shapeOf), 'Made', () => ({ mime: 'image/png', bytes: PNG }));

describe('a model made from a picture', () => {
  it('stands on the ground at a size to work with, its picture on it', () => {
    const made = standing(file([box([5, 7, 9], 'a.png')]), 'Lamp', false);
    // The longest side, its height, is a metre; its foot is on the ground and its middle over the origin.
    expect(made.size[2]).toBeCloseTo(1, 3);
    expect(made.objects).toHaveLength(1);
    const o = made.objects[0]!, z = o.mesh!.positions.filter((_, i) => i % 3 === 2);
    expect(o.name).toBe('Lamp');
    expect(o.at[0]).toBeCloseTo(0, 3);
    expect(o.at[2] + Math.min(...z)).toBeCloseTo(0, 3);
    expect(o.material!.texture).toBe(dataUrlOf({ mime: 'image/png', bytes: PNG }));
  });

  it('comes into a scene under names and ids of its own, with its kept picture, and leaves out one that was not kept', () => {
    const made = standing(file([box([0, 0, 0], 'a.png')]), 'Lamp', false), had = [{ ...box([1, 1, 1]), id: made.objects[0]!.id, name: 'Lamp' }];
    const url = made.objects[0]!.material!.texture!;
    const { objects, character } = intoScene(made, 'Lamp', [3, 0, 0], false, had, new Map([[url, 'Files/Lamp.png']]));
    expect(character).toBeNull();
    expect(objects[0]!.id).not.toBe(had[0]!.id);
    expect(objects[0]!.name).not.toBe('Lamp');
    expect(objects[0]!.at[0]).toBeCloseTo(3, 3);
    expect(objects[0]!.material!.texture).toBe('Files/Lamp.png');
    expect(intoScene(made, 'Lamp', [0, 0, 0], false, [], new Map()).objects[0]!.material!.texture).toBeUndefined();
    // The model itself is as it was, for another look.
    expect(made.objects[0]!.material!.texture).toBe(url);
  });

  it('is given bones as a person as tall as one', () => {
    const made = standing(file(newFigure([]).objects), 'Explorer', true);
    expect(made.size[2]).toBeCloseTo(1.7, 2);
    const { objects, character } = intoScene(made, 'Explorer', [2, 0, 0], true, []);
    expect(character!.name).toBe('Explorer');
    expect(objects.every((o) => o.group === 'Explorer')).toBe(true);
    expect(character!.joints.head[2]).toBeGreaterThan(character!.joints.hips[2]);
    expect(Math.abs(character!.joints.hips[0] - 2)).toBeLessThan(0.2);
  });

  it('says so when there is no shape in what came back', () => {
    expect(() => standing(file([{ id: 'l', name: 'L', kind: 'light', at: [0, 0, 1], turn: [0, 0, 0], scale: [1, 1, 1], light: { type: 'point', power: 10, colour: '#ffffff' } } as SceneObject]), 'X', false)).toThrow(/no shape/);
  });

  it('reads how rough and how much of a metal it is only where the shape uses the picture', () => {
    // Two by two: rough metal at the top left, nothing anywhere else.
    const data = [0, 204, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255], at = meanFinish(data, 2);
    expect(at([0.1, 0.1, 0.2, 0.3])).toEqual({ rough: 0.8, metal: 1 });
    expect(at([])).toEqual({ rough: 0.6, metal: 0 });
  });

  it('names a thing after its picture, and asks for a picture that can be made in the round', () => {
    expect(thingName('my_explorer.png')).toBe('My explorer');
    expect(thingName('IMG_2041.jpeg')).toBe('Model');
    expect(drawFrom('A lamp')).toMatch(/^A lamp\n.*plain white background/);
    expect(drawChange('Rounder boots')).toContain('Rounder boots');
    expect(nextSide([])).toBe('front');
    expect(nextSide([{ id: 1, dataUrl: '', name: '', side: 'front' }])).toBe('back');
  });
});
