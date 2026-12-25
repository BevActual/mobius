import { describe, expect, it } from 'vitest';
import { boxOf, cropIn, freshMarkId, isMarked, markAt, movedMark, readMarkup, stepNumber, type Mark } from './markup';

const mark = (kind: Mark['kind'], x: number, y: number, x2 = x, y2 = y, id: string = kind): Mark => ({ id, kind, x, y, x2, y2, color: '#e5484d', size: 2 });
const width = () => 100;

describe('marks on a screenshot', () => {
  it('reads what a file has and leaves out what cannot be drawn', () => {
    const got = readMarkup({ marks: [mark('box', 1, 2, 30, 40), { kind: 'rocket', x: 1, y: 1 }, { kind: 'arrow', x: 'a', y: 1 }, { kind: 'pen', x: 0, y: 0, points: [1, 2] }, { ...mark('step', 5, 5, 5, 5, 'box'), color: 'red' }], background: 'ocean', crop: { x: 0, y: 0, w: 10, h: 10 } });
    expect(got.marks.map((m) => [m.id, m.kind, m.color])).toEqual([['box', 'box', '#e5484d'], ['box+', 'step', '#e5484d']]);
    expect([got.background, got.crop?.w]).toEqual(['ocean', 10]);
    expect(readMarkup(got)).toEqual(got);
    expect([isMarked(readMarkup(null)), isMarked(got)]).toEqual([false, true]);
  });
  it('takes an outline by its edge and what is filled anywhere', () => {
    const marks = [mark('blur', 200, 200, 300, 300), mark('box', 100, 100, 400, 400)];
    expect(markAt(marks, 250, 250, 1, width)?.kind).toBe('blur');
    expect(markAt(marks, 101, 250, 1, width)?.kind).toBe('box');
    expect(markAt(marks, 350, 350, 1, width)).toBeNull();
  });
  it('takes a line near it, the topmost first', () => {
    const marks = [mark('arrow', 0, 0, 100, 100, 'a'), mark('arrow', 0, 100, 100, 0, 'b')];
    expect(markAt(marks, 50, 52, 1, width)?.id).toBe('b');
    expect(markAt(marks, 20, 22, 1, width)?.id).toBe('a');
    expect(markAt(marks, 50, 95, 1, width)).toBeNull();
  });
  it('moves whole, and numbers steps anew when one goes', () => {
    expect(movedMark({ ...mark('pen', 0, 0), points: [1, 2, 3, 4] }, 10, 20).points).toEqual([11, 22, 13, 24]);
    const steps = [mark('step', 1, 1, 1, 1, 'a'), mark('box', 1, 1), mark('step', 2, 2, 2, 2, 'b')];
    expect(stepNumber(steps, 'b')).toBe(2);
    expect(stepNumber(steps.slice(1), 'b')).toBe(1);
    expect(freshMarkId([mark('box', 0, 0, 0, 0, 'm2')])).toBe('m3');
    expect(boxOf(mark('box', 30, 40, 10, 20))).toEqual({ x: 10, y: 20, w: 20, h: 20 });
  });
  it('keeps a crop inside the picture', () => {
    expect(cropIn({ x: 90, y: -5, w: 50, h: 50 }, 100, 100)).toEqual({ x: 90, y: 0, w: 10, h: 50 });
    expect(cropIn(undefined, 100, 80)).toEqual({ x: 0, y: 0, w: 100, h: 80 });
  });
});
