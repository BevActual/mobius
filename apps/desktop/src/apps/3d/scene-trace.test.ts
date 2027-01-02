import { describe, expect, it } from 'vitest';
import { geometryOf, parseScene, type Vec3 } from './scene-format';
import { MAT, SKY, buildBoxes, dayLight, focusOf, meet, skyPicture, partsOf, traceFinish, traceLights, traceMaterials, traceScene, traceShapes } from './scene-trace';
import { pickTable } from './scene-trace-gl';
import { nearness, shapesKey } from './scene-render';

const scene = (objects: object[], world: object = {}) => parseScene(JSON.stringify({ version: 1, world: { colour: '#30343c', strength: 1, ...world }, objects }));
const ball = (id: string, at: Vec3, material: object = {}) => ({ id, name: id, kind: 'sphere', at, turn: [0, 0, 0], scale: [1, 1, 1], smooth: true, material: { colour: '#ffffff', metal: 0, rough: 0.5, ...material } });

describe('what a ray meets', () => {
  it('finds the nearest triangle through the boxes, as trying every triangle does', () => {
    const t = traceScene(scene([ball('a', [0, 0, 1]), ball('b', [3, 1, 1]), { ...ball('c', [-3, 0, 2]), kind: 'torus' }]), geometryOf);
    let hits = 0;
    for (let i = 0; i < 300; i++) {
      const o: Vec3 = [Math.sin(i) * 9, Math.cos(i * 1.7) * 9, 3 + Math.sin(i * 0.3) * 2], to: Vec3 = [Math.sin(i * 2.1) * 3, Math.cos(i * 3.3), 1], d = to.map((v, k) => v - o[k]!) as Vec3, l = Math.hypot(...d), u = d.map((v) => v / l) as Vec3;
      let best = Infinity;
      for (let q = 0; q < t.count; q++) {
        const alone = { ...t, count: 1, places: t.places.slice(q * 12, q * 12 + 12), boxes: new Float32Array([-1e3, -1e3, -1e3, 0, 1e3, 1e3, 1e3, 1]) };
        best = Math.min(best, meet(alone, o, u) ?? Infinity);
      }
      const got = meet(t, o, u) ?? Infinity;
      if (best < Infinity) hits++;
      expect(got).toBeCloseTo(best, 4);
    }
    expect(hits).toBeGreaterThan(60);
  });
  it('keeps every triangle once, whatever the shapes: also a thousand in the same place', () => {
    const places = new Float32Array(1000 * 12);
    for (let i = 0; i < 1000; i++) places.set([0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0], i * 12);
    const { boxes, order } = buildBoxes(places, 1000);
    expect([...order].sort((a, b) => a - b)).toEqual([...Array(1000).keys()]);
    let held = 0;
    for (let b = 0; b < boxes.length / 8; b++) held += boxes[b * 8 + 7]!;
    expect(held).toBe(1000);
  });
  it('focuses as set, or on what stands in the middle', () => {
    const t = traceScene(scene([ball('a', [0, 0, 0])]), geometryOf);
    expect(focusOf({}, [0, -6, 0], [0, 1, 0], t)).toBeCloseTo(5, 1);
    expect(focusOf({ focus: 2.5 }, [0, -6, 0], [0, 1, 0], t)).toBe(2.5);
  });
});

describe('light', () => {
  it('counts what glows by its size and brightness, and leaves hidden lights out', () => {
    const doc = scene([ball('a', [0, 0, 0]), ball('b', [4, 0, 0], { emit: 2 }), { id: 'l', name: 'l', kind: 'light', at: [0, 0, 5], turn: [0, 0, 0], scale: [2, 1, 1], light: { type: 'area', power: 100, colour: '#ffffff', size: 1 } }, { id: 'm', name: 'm', kind: 'light', hidden: true, at: [0, 0, 5], turn: [0, 0, 0], scale: [1, 1, 1], light: { type: 'sun', power: 3, colour: '#ffffff' } }]);
    const t = traceScene(doc, geometryOf);
    expect(t.glowing.length / 4).toBeGreaterThan(100);
    expect(t.glow).toBeCloseTo(4 * Math.PI * 2, -0.5);
    expect(t.glowing[t.glowing.length - 4]).toBeCloseTo(1, 5);
    const l = traceLights(doc);
    expect(l.count).toBe(1);
    expect([l.lights[3], l.lights[7], l.lights[15]]).toEqual([3, 1, 0.5]);
  });
  it('picks places in the sky as often as they are bright', () => {
    const sky = skyPicture({ colour: '#000000', strength: 1, sky: 'studio' }, [0, 0, 1]), table = pickTable(sky), n = SKY[0] * SKY[1];
    let all = 0;
    for (let i = 0; i < n; i++) { expect(table[i * 4]).toBeGreaterThanOrEqual(-1e-6); all += (table[i * 4 + 2]! * 2 * Math.PI * Math.PI * Math.sin(((Math.floor(i / SKY[0]) + 0.5) / SKY[1]) * Math.PI)) / n; }
    expect(all).toBeCloseTo(1, 3);
  });
  it('has a blue day under a high sun, and a red edge to the sky under a low one', () => {
    const noon = dayLight([0, 0.5, 0.866], [0.3, 0, 0.954]), dusk = dayLight([0.995, 0, 0.1], [0.9986, 0, 0.052]);
    expect(noon[2]).toBeGreaterThan(noon[0] * 1.5);
    expect(dusk[0]).toBeGreaterThan(dusk[2] * 1.5);
  });
});

describe('what is prepared again', () => {
  it('only colors, finishes and what glows differ: the shapes stay; turning to glass does not count as that', () => {
    const a = shapesKey(scene([ball('a', [0, 0, 0])]));
    expect(shapesKey(scene([ball('a', [0, 0, 0], { colour: '#ff0000', rough: 0.1, metal: 1, coat: 1 })]))).toBe(a);
    expect(shapesKey(scene([ball('a', [0, 0, 1])]))).not.toBe(a);
    expect(shapesKey(scene([ball('a', [0, 0, 0], { emit: 1, texture: 'x.png' })]))).toBe(a);
    expect(shapesKey(scene([ball('a', [0, 0, 0], { glass: 1 })]))).not.toBe(a);
  });
  it('a lamp turned up on kept shapes gives what doing it all again gives', () => {
    const at = (emit: number) => scene([ball('a', [0, 0, 0]), ball('b', [4, 0, 0], { emit })]);
    const { parts, shapes: made } = partsOf(at(1), geometryOf), shapes = traceShapes(parts, made);
    for (const emit of [0, 1, 3]) expect({ ...shapes, ...traceFinish(at(emit), shapes) }).toEqual(traceScene(at(emit), geometryOf));
  });
  it('keeps a plain sky as one color, the same all round', () => {
    const plain = skyPicture({ colour: '#ff0000', strength: 2 }, [0, 0, 1]);
    expect(plain.length).toBe(4);
    expect(plain[0]).toBeGreaterThan(plain[1]!);
  });
  it('gives each picture one number, however many shapes show it', () => {
    const m = traceMaterials(scene([ball('a', [0, 0, 0], { texture: 'x.png' }), ball('b', [0, 0, 0]), ball('c', [0, 0, 0], { texture: 'x.png' })]));
    expect(m.pictures).toEqual(['x.png']);
    expect([m.materials[8], m.materials[MAT * 4 + 8], m.materials[2 * MAT * 4 + 8]]).toEqual([1, 0, 1]);
  });

  it('marks what is set aside, and says how near things are as greys', () => {
    const doc = scene([ball('a', [0, 0, 0]), ball('b', [3, 0, 0])]), aside = (only: Set<string> | null) => { const m = traceMaterials(doc, only).materials; return [m[19], m[8 * 4 + 19]]; };
    expect(aside(null)).toEqual([0, 0]);
    expect(aside(new Set(['b']))).toEqual([1, 0]);
    const grey = nearness(new Float32Array([1, 2, 4, 0]), new Float32Array([1, 1, 1, 0]));
    expect([...grey]).toEqual([255, 98, 20, 0]);
  });
});
