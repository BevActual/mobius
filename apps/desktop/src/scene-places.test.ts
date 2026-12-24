import { describe, expect, it } from 'vitest';
import { posedScene } from './scene-anim';
import { characterAt } from './scene-character';
import { newFigure } from './scene-figure';
import { fallAsk } from './scene-falls';
import { newObject, parseScene, worldBox, writeScene, type SceneDoc, type SceneObject } from './scene-format';
import { shapeOf } from './scene-modifiers';
import { groundFor, grownScene, heightAt, newForest, newGrown, setTime, spotsOf, standing, timeOf, type Place } from './scene-places';

const ground = (size = 10): SceneObject => ({ ...newObject([], 'plane'), id: 'ground', name: 'Ground', scale: [size, size, 1] });
const post = (at: [number, number, number] = [30, 0, 1]): SceneObject => ({ ...newObject([], 'cube', at), id: 'post', name: 'Post', scale: [0.1, 0.1, 1], group: 'Posts' });
const place = (more: Partial<Place> = {}): Place => ({ name: 'Posts', on: 'ground', many: 60, apart: 1, vary: 0.3, lean: 0, ...more });
const scene = (more: Partial<Place> = {}): SceneDoc => ({ version: 1, world: { colour: '#30343c', strength: 1 }, objects: [ground(), post()], places: [place(more)] });

describe('places', () => {
  it('stands as many on the ground as asked, apart, and the same ones every time', () => {
    const spots = spotsOf(place(), ground(), null);
    expect(spots).toHaveLength(60);
    for (const [i, a] of spots.entries()) {
      expect(Math.abs(a.x)).toBeLessThanOrEqual(10); expect(a.z).toBeCloseTo(0);
      for (const b of spots.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(1);
    }
    expect(spotsOf(place(), ground(), null)).toEqual(spots);
    expect(spotsOf(place({ seed: 2 }), ground(), null)).not.toEqual(spots);
    // More of them leaves the first ones where they were.
    expect(spotsOf(place({ many: 90 }), ground(), null).slice(0, 60)).toEqual(spots);
    // No room for more: it stops rather than crowd them.
    expect(spotsOf(place({ many: 5000, apart: 4 }), ground(), null).length).toBeLessThan(40);
  });

  it('keeps off a path and off steep ground', () => {
    const path: SceneObject = { ...newObject([], 'plane'), id: 'path', scale: [1, 20, 1] };
    const spots = spotsOf(place({ many: 200, apart: 0.2, off: { id: 'path', by: 0.5 } }), ground(), path);
    expect(spots.length).toBe(200);
    for (const s of spots) expect(Math.abs(s.x)).toBeGreaterThan(1.499);
    const steep: SceneObject = { ...ground(), turn: [70, 0, 0] };
    expect(spotsOf(place({ flat: true }), steep, null)).toHaveLength(0);
    expect(spotsOf(place(), steep, null).length).toBeGreaterThan(0);
  });

  it('grows where it is painted and goes where it is rubbed out', () => {
    const more = spotsOf(place({ many: 0, apart: 0.5, paint: [[4, 4, 2, 1]] }), ground(), null);
    expect(more.length).toBeGreaterThan(10);
    for (const s of more) expect(Math.hypot(s.x - 4, s.y - 4)).toBeLessThanOrEqual(2);
    const less = spotsOf(place({ paint: [[0, 0, 5, -1]] }), ground(), null);
    expect(less.length).toBeGreaterThan(0);
    for (const s of less) expect(Math.hypot(s.x, s.y)).toBeGreaterThan(5);
  });

  it('draws every copy as one shape standing on the ground, and leaves the file its pattern', () => {
    const doc = scene({ vary: 0 }), grown = grownScene(doc), o = grown.objects[1]!, box = worldBox(o, shapeOf(o));
    expect(o.mesh!.indices).toHaveLength(36); expect(o.copies!.count).toBe(60);
    expect(box.max[0]).toBeLessThan(10.2); expect(box.min[2]).toBeCloseTo(-0.04, 2); expect(box.max[2]).toBeCloseTo(1.96, 2);
    expect(doc.objects[1]).toEqual(post());
    // Playing does not work it out again; changing its corners shows the pattern.
    expect(posedScene(doc, 5).objects[1]!.mesh).toBe(o.mesh);
    expect(posedScene(doc, 5, true).objects[1]!.kind).toBe('cube');
    expect(fallAsk({ ...doc, objects: [...doc.objects, { ...newObject([], 'sphere', [0, 0, 5]), id: 'ball', falls: { made: 'wood' } }] }).things).toHaveLength(2);
  });

  it('is a few numbers in the file, and goes with its group or its ground', () => {
    const doc = scene({ flat: true, paint: [[1.23456, 2, 1, -1]] }), text = writeScene(doc);
    expect(parseScene(text).places).toEqual([place({ flat: true, paint: [[1.2346, 2, 1, -1]] })]);
    expect(parseScene(writeScene({ ...doc, objects: [ground()] })).places).toBeUndefined();
    expect(parseScene(writeScene({ ...doc, objects: [post()] })).places).toBeUndefined();
    expect(parseScene('{"places":[null,{"name":3},{"name":"x","on":"y"}]}').places).toBeUndefined();
  });

  it('has a forest on a hill, and pines for a plane, small enough for a file', () => {
    const empty: SceneDoc = { version: 1, world: { colour: '#30343c', strength: 1 }, objects: [] }, made = newForest(empty), doc: SceneDoc = { ...empty, ...made };
    expect(made.places.map((p) => p.name)).toEqual(['Pines', 'Rocks', 'Flowers', 'Grass']);
    expect(writeScene(doc).length).toBeLessThan(400_000);
    expect(parseScene(writeScene(doc)).places).toEqual(made.places);
    for (const p of made.places) expect(standing(doc, p)!.spots.length, p.name).toBeGreaterThan(p.many * 0.5);
    expect(groundFor(doc)!.name).toBe('Hill');
    const flat: SceneDoc = { ...empty, objects: [ground()] };
    expect(newGrown(flat, 'pines', ground()).place).toMatchObject({ on: 'ground', kinds: [expect.any(Array), expect.any(Array), expect.any(Array), expect.any(Array)] });
  });

  it('is walked over by a character, up and down with the ground', () => {
    const made = newForest({ version: 1, world: { colour: '#30343c', strength: 1 }, objects: [] }), f = newFigure(made.objects, [1.55, -9.4, 0]), anim = { fps: 24, start: 1, end: 240 };
    const character = { ...f.character, moves: [{ move: 'walk' as const, start: 1, end: 240, speed: 2 }], path: [[1.74, -7], [1.78, -2], [2.5, 6]] as [number, number][] }, doc: SceneDoc = { version: 1, world: { colour: '#30343c', strength: 1 }, ...made, objects: [...made.objects, ...f.objects] };
    const flat = { ...doc, places: [] }, at = (d: SceneDoc, frame: number) => { const { joints: j } = characterAt(d, character, frame, anim); return { foot: Math.min(j.ankleL[2], j.ankleR[2]), ground: heightAt(doc, j.hips[0], j.hips[1])! }; };
    expect(at(doc, 230).ground).toBeGreaterThan(at(doc, 1).ground + 0.5);
    for (const f of [1, 60, 140, 230]) { const up = at(doc, f), level = at(flat, f); expect(up.foot - level.foot).toBeCloseTo(up.ground, 1); }
  });

  it('sets the time of day with the sun and the sky, and keeps the mist', () => {
    const doc = scene();
    doc.world.mist = 0.3;
    expect(timeOf(doc)).toBeNull();
    for (const t of ['morning', 'noon', 'evening', 'night'] as const) { setTime(doc, t); expect(timeOf(parseScene(writeScene(doc)))).toBe(t); }
    expect(doc.world.mist).toBe(0.3);
    expect(doc.objects.filter((o) => o.kind === 'light')).toHaveLength(1);
  });
});
