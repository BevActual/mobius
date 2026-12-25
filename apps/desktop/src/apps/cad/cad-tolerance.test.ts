import { describe, expect, it } from 'vitest';
import { FITS, fitLimits, generalLimit, notesOf, readTolerance, toleranceWords } from './cad-tolerance';
import { parsePart, writePart } from './cad-format';

const um = (fit: string, size: number) => { const l = fitLimits(fit, size); return l && [Math.round(l.up * 1000), Math.round(l.down * 1000)]; };

describe('tolerances', () => {
  it('works fits out as ISO 286 gives them', () => {
    expect(um('H7', 10)).toEqual([15, 0]);
    expect(um('H7', 25)).toEqual([21, 0]);
    expect(um('g6', 25)).toEqual([-7, -20]);
    expect(um('f7', 20)).toEqual([-20, -41]);
    expect(um('k6', 50)).toEqual([18, 2]);
    expect(um('n6', 50)).toEqual([33, 17]);
    expect(um('p6', 25)).toEqual([35, 22]);
    expect(um('h6', 100)).toEqual([0, -22]);
    expect(um('H11', 6.6)).toEqual([90, 0]);
    expect([um('H7', 600), um('Z9', 10), um('k9', 10), um('H7', 0)]).toEqual([null, null, null, null]);
    for (const f of FITS) expect(fitLimits(f.fit, 20), f.fit).not.toBeNull();
  });
  it('reads what is typed, and writes it as a drawing has it', () => {
    expect(toleranceWords('H7', 10)).toBe(' H7 (+0.015/0)');
    expect([' ±0.1 ', '+-0.1', '+/-0,1', '0.1'].map((t) => toleranceWords(t, 10))).toEqual([' ±0.1', ' ±0.1', ' ±0.1', ' ±0.1']);
    expect(toleranceWords('+0.2/0', 10)).toBe(' +0.2/0');
    expect(toleranceWords('-0.1/+0.05', 10)).toBe(' +0.05/−0.1');
    expect(['', 'tight', '0', '+0.1/+0.1', 'H'].map((t) => readTolerance(t, 10))).toEqual([null, null, null, null, null]);
  });
  it('knows what ISO 2768-1 allows a size with none of its own', () => {
    expect([2, 30, 31, 401].map((s) => generalLimit('m', s))).toEqual([0.1, 0.2, 0.3, 0.8]);
    expect([generalLimit('v', 2), generalLimit(undefined, 10), generalLimit('m', 3000)]).toEqual([null, null, null]);
    expect(notesOf({ general: 'm', surface: '3.2' })).toBe('Tolerances not shown: ISO 2768-m.  All faces Ra 3.2 µm');
  });
  it('is kept in the part’s file, and what is not a tolerance’s is left out', () => {
    const got = parsePart(JSON.stringify({ shapes: [], drawing: { sizes: { width: '±0.1', 'd6.6': 'H11', colour: 'red', d5: 4 }, general: 'x', surface: '1.6' } }));
    if ('problem' in got) throw new Error(got.problem);
    expect(got.part.drawing).toEqual({ sizes: { width: '±0.1', 'd6.6': 'H11' }, surface: '1.6' });
    expect(JSON.parse(writePart(got.part)).drawing).toEqual(got.part.drawing);
  });
});
