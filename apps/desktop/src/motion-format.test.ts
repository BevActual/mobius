import { describe, expect, it } from 'vitest';
import {
  applyPreset, eased, frameAt, keyTimes, moveKey, newLayer, parseComposition, setEase, setValue, toggleAnimated, toggleKey, valueAt, writeComposition,
  type Composition, type Key,
} from './motion-format';

const read = (text: string): Composition => { const p = parseComposition(text); if (!('comp' in p)) throw new Error(p.problem); return p.comp; };
const empty = (): Composition => read('{"version":1,"stage":{"w":1920,"h":1080,"fps":30,"duration":4},"layers":[]}');

describe('Motion compositions', () => {
  it('reads safely and writes one layer a line, the same again when read back', () => {
    const comp = read(JSON.stringify({
      version: 1, stage: { w: 99999, h: 1080, fps: 30, duration: 4, background: 'red' },
      layers: [
        { id: 'l1', kind: 'text', text: 'Hi', props: { x: 960, y: [{ t: 1, v: 540 }, { t: 0, v: 700, ease: 'out' }, { t: 9, v: 1 }], opacity: 'x' } },
        { id: 'l1', kind: 'rect' }, { id: 'l2', kind: 'blob' }, { id: 'l3', kind: 'ellipse', in: 3, out: 1 },
      ],
    }));
    expect(comp.stage).toMatchObject({ w: 8192, background: '#101418' });
    expect(comp.layers.map((l) => l.id)).toEqual(['l1', 'l3']);
    expect(comp.layers[0]!.props.y).toEqual([{ t: 0, v: 700, ease: 'out' }, { t: 1, v: 540 }, { t: 4, v: 1 }]);
    expect(comp.layers[0]!.props.opacity).toBe(1);
    expect(comp.layers[1]).toMatchObject({ in: 3, out: 3 });
    const text = writeComposition(comp);
    expect(text.split('\n').filter((l) => l.includes('"kind"'))).toHaveLength(2);
    expect(read(text)).toEqual(comp);
  });

  it('eases between keys and holds before the first and after the last', () => {
    expect(eased('linear', 0.5)).toBe(0.5);
    expect(eased('in', 0.5)).toBeLessThan(0.5);
    expect(eased('out', 0.5)).toBeGreaterThan(0.5);
    expect(eased('inout', 0.5)).toBeCloseTo(0.5, 2);
    expect(eased('hold', 0.99)).toBe(0);
    const keys: Key<number>[] = [{ t: 1, v: 0 }, { t: 2, v: 100 }];
    expect(valueAt(keys, 0)).toBe(0);
    expect(valueAt(keys, 1.5)).toBe(50);
    expect(valueAt(keys, 3)).toBe(100);
    expect(valueAt([{ t: 0, v: '#000000' }, { t: 1, v: '#ffffff' }], 0.5)).toBe('#808080');
  });

  it('keys a property once animated, retimes keys and sets their ease', () => {
    const comp = empty();
    const l = newLayer(comp, 'rect', { x: 100, y: 100 });
    comp.layers.push(l);
    setValue(comp.stage, l, 'x', 1, 300);
    expect(l.props.x).toBe(300);
    toggleAnimated(comp.stage, l, 'x', 0);
    setValue(comp.stage, l, 'x', 1.01, 500);
    expect(l.props.x).toEqual([{ t: 0, v: 300 }, { t: 1, v: 500 }]);
    setEase(comp.stage, l, 'x', 0, 'out');
    moveKey(comp.stage, l, 'x', 1, 2);
    expect(l.props.x).toEqual([{ t: 0, v: 300, ease: 'out' }, { t: 2, v: 500 }]);
    toggleKey(comp.stage, l, 'x', 1);
    expect((l.props.x as Key<number>[]).map((k) => k.t)).toEqual([0, 1, 2]);
    expect(keyTimes(l)).toEqual([0, 1, 2]);
    toggleKey(comp.stage, l, 'x', 0);
    toggleKey(comp.stage, l, 'x', 1);
    toggleKey(comp.stage, l, 'x', 2);
    expect(l.props.x).toBe(500);
    toggleAnimated(comp.stage, l, 'y', 0);
    toggleAnimated(comp.stage, l, 'y', 0);
    expect(l.props.y).toBe(100);
  });

  it('draws the layers showing at a time with their values then', () => {
    const comp = empty();
    const a = newLayer(comp, 'text', { x: 960, y: 540 });
    comp.layers.push(a);
    const b = newLayer(comp, 'ellipse', { x: 0, y: 0 });
    b.in = 2;
    comp.layers.push(b);
    applyPreset(comp.stage, a, 'fade-in', 0);
    expect(frameAt(comp, 0).map((d) => [d.layer.id, d.opacity])).toEqual([['l1', 0]]);
    expect(frameAt(comp, 3).map((d) => [d.layer.id, d.opacity])).toEqual([['l1', 1], ['l2', 1]]);
  });

  it('ready-made moves arrive where the layer is', () => {
    const comp = empty();
    const l = newLayer(comp, 'rect', { x: 960, y: 540 });
    applyPreset(comp.stage, l, 'slide-up', 1);
    expect(valueAt(l.props.y, 1)).toBe(540 + 270);
    expect(valueAt(l.props.y, 1.5)).toBe(540);
    applyPreset(comp.stage, l, 'pop', 0);
    expect(valueAt(l.props.scale, 0)).toBe(0);
    expect(valueAt(l.props.scale, 0.5)).toBe(1);
    expect(Math.max(...[0.3, 0.35, 0.4].map((t) => valueAt(l.props.scale, t)))).toBeGreaterThan(1);
    applyPreset(comp.stage, l, 'fade-out', 4);
    expect(valueAt(l.props.opacity, 4)).toBe(0);
    expect(valueAt(l.props.opacity, 3.4)).toBe(1);
  });
});
