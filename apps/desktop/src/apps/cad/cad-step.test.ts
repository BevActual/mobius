import { describe, expect, it } from 'vitest';
import type { CadStepSolid } from '@mobius/shared';
import { parsePart, writePart, type Part } from './cad-format';
import { stepPieces } from './cad-step';

const solid = (name: string, min: [number, number, number], max: [number, number, number], problem?: string): CadStepSolid => ({ name, min, max, volume: 1, ...(problem ? { problem } : {}) });
const empty: Part = { version: 1, shapes: [] };

describe('bringing a STEP file in', () => {
  it('makes one solid a shape', () => {
    const got = stepPieces(empty, 'P%20files/a.step', 'Bracket', [solid('x', [100, 0, 5], [120, 10, 9])], [1, 2, 3]);
    expect(got.components).toEqual([]);
    expect(got.shapes).toMatchObject([{ kind: 'step', name: 'Bracket', file: 'P%20files/a.step', size: [20, 10, 4], at: [1, 2, 3], op: 'add' }]);
    expect(got.shapes[0]!.solid).toBeUndefined();
  });
  it('makes several solids components, where the file has them, the same name for the same thing', () => {
    const part: Part = { version: 1, shapes: [], components: [{ id: 'c1', name: 'Base' }] };
    const got = stepPieces(part, 'f', 'Machine', [solid('Plate', [0, 0, 10], [100, 50, 15]), solid('Bolt', [0, 0, 15], [10, 10, 35]), solid('Bolt', [90, 40, 15], [100, 50, 35]), solid('', [40, 20, 0], [60, 30, 10])], [0, 0, 7]);
    expect(got.components.map((c) => [c.id, c.name])).toEqual([['c2', 'Plate'], ['c3', 'Bolt'], ['c4', 'Bolt'], ['c5', 'Solid 4']]);
    expect(got.components[1]!.colour).toBe(got.components[2]!.colour);
    expect(got.shapes.map((s) => [s.in, s.solid, s.at])).toEqual([['c2', 0, [0, 0, 17]], ['c3', 1, [-45, -20, 22]], ['c4', 2, [45, 20, 22]], ['c5', 3, [0, 0, 7]]]);
    // Kept in the file as they are.
    const whole: Part = { version: 1, components: [...part.components!, ...got.components], shapes: got.shapes };
    expect(parsePart(writePart(whole))).toMatchObject({ part: { shapes: got.shapes } });
  });
  it('leaves out what the file does not close, and brings in as one shape what is too many or too far apart', () => {
    const got = stepPieces(empty, 'f', 'Two', [solid('Skin', [0, 0, 0], [1, 1, 1], 'open'), solid('Core', [0, 0, 0], [2, 2, 2])], [0, 0, 0]);
    expect(got.left).toEqual(['Skin']);
    expect(got.shapes).toMatchObject([{ name: 'Two', solid: 1 }]);
    const many = stepPieces(empty, 'f', 'Many', Array.from({ length: 201 }, (_, i) => solid('n', [i, 0, 0], [i + 1, 1, 1])), [0, 0, 0]);
    expect(many).toMatchObject({ joined: 'many', components: [], shapes: [{ name: 'Many', size: [201, 1, 1] }] });
    expect(stepPieces(empty, 'f', 'Far', [solid('a', [0, 0, 0], [1, 1, 1]), solid('b', [3000, 0, 0], [3001, 1, 1])], [0, 0, 0]).joined).toBe('far');
    expect(stepPieces(empty, 'f', 'None', [solid('Skin', [0, 0, 0], [1, 1, 1], 'open')], [0, 0, 0]).shapes).toEqual([]);
  });
});
