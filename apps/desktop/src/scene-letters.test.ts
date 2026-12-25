import { afterEach, describe, expect, it } from 'vitest';
import { geometryOf, newObject, parseScene, writeScene, type SceneDoc } from './scene-format';
import { toEditable } from './scene-edit';
import { applyModifiers, shapeOf } from './scene-modifiers';
import { letterProblem, setLetterMaker } from './scene-letters';
import { solidsReady } from './scene-solids';
import { geometryKey } from './scene-view';

const slab = { positions: [0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0], indices: [0, 1, 2, 0, 3, 1, 0, 2, 3, 1, 3, 2] };
const word = (text: string) => { const o = newObject([], 'text', [0, 0, 0]); o.letters!.text = text; return o; };
const doc = (...objects: SceneDoc['objects']): SceneDoc => ({ version: 1, world: { colour: '#000000', strength: 1 }, objects });

describe('letters', () => {
  afterEach(() => setLetterMaker(null));

  it('keeps the words in the file, and nothing of the shape', () => {
    const o = word('Bakery\nopen');
    const text = writeScene(doc(o));
    expect(text).not.toContain('positions');
    expect(parseScene(text).objects[0]).toMatchObject({ kind: 'text', letters: { text: 'Bakery\nopen', style: 'sans', height: 1, depth: 0.25, round: 0.02 } });
    const odd = parseScene(JSON.stringify({ objects: [{ kind: 'text', letters: { text: 'x'.repeat(300), style: 'gothic', height: -4 } }, { kind: 'text', letters: { text: ' ' } }] })).objects;
    expect(odd).toHaveLength(1);
    expect(odd[0]!.letters).toMatchObject({ style: 'sans', height: 0.001 });
    expect(odd[0]!.letters!.text).toHaveLength(200);
  });

  it('draws nothing until the shape is in, then the shape, and the one before while it changes', async () => {
    const asked: string[] = [];
    setLetterMaker(async (l) => { asked.push(l.text); return slab; });
    const o = word('First');
    const key = geometryKey(o);
    expect(shapeOf(o)).toBeNull();
    await solidsReady(doc(o));
    const first = shapeOf(o)!;
    expect(first.positions.length).toBeGreaterThan(0);
    expect(geometryKey(o)).not.toBe(key);
    expect(shapeOf({ ...o, letters: { ...o.letters!, text: 'Second' } })).toBe(first);
    expect(shapeOf(o)).toBe(first);
    expect(asked).toEqual(['First', 'Second']);
  });

  it('says why when they cannot be made', async () => {
    setLetterMaker(async () => ({ problem: 'No font here has the letter ☃.' }));
    const o = word('☃');
    await solidsReady(doc(o));
    expect(letterProblem(o.letters!)).toContain('No font here');
    expect(geometryOf(o)).toBeNull();
  });

  it('becomes an ordinary mesh when its corners are edited or a modifier is applied', async () => {
    setLetterMaker(async () => slab);
    const o = word('Edit');
    await solidsReady(doc(o));
    expect(toEditable(o, shapeOf)).toMatchObject({ kind: 'mesh' });
    expect(toEditable(o, shapeOf)).not.toHaveProperty('letters');
    const made = applyModifiers({ ...o, modifiers: [{ type: 'array', count: 2, offset: [1, 0, 0] }] }, 0)!;
    expect(made.kind).toBe('mesh');
    expect(made.letters).toBeUndefined();
  });
});
