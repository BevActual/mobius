import { describe, expect, it } from 'vitest';
import type { ComparedLimit, ComparedTable } from '@mobius/shared';
import { disagree, inUnit, parseCompared, slide, slidTo, stands } from './compared-format';

const found = (value: string, base: number, kind: string, n = 1) => ({ value, base, kind, from: [{ n, words: `It is ${value}.` }] });
const RAW = {
  title: 'Machines', facts: ['Price', 'Height'], at: 5, asked: { things: [] },
  things: [
    { name: 'Arden', cells: [[found('$429', 42900, 'price')], [found('12.2 in', 309.88, 'length')]] },
    { name: 'Bell', cells: [[], [found('14.6 in', 370.84, 'length'), found('33 cm', 330, 'length', 2)]] },
  ],
  sources: [{ n: 1, url: 'https://a.example/x', title: 'A' }, { n: 2, url: 'https://b.example', title: '' }],
  limit: { label: 'Room', fact: 1, value: 13.5, per: 25.4, unit: 'in', kind: 'length', most: true },
};
const table = parseCompared(RAW)!;

describe('a comparison from the web', () => {
  it('shows only values with a page behind them, and pages on the web', () => {
    expect(table.things.map((t) => t.cells.map((c) => c.length))).toEqual([[1, 1], [0, 2]]);
    const bad = parseCompared({ ...RAW, sources: [{ n: 1, url: 'javascript:alert(1)', title: '' }, RAW.sources[1]] })!;
    expect(bad.sources.map((s) => s.n)).toEqual([2]);
    expect(bad.things[0]!.cells).toEqual([[], []]);
    expect(parseCompared({ ...RAW, things: [RAW.things[0]] })).toBeNull();
    // A kept one comes back from its file as it was.
    expect(parseCompared(JSON.parse(JSON.stringify(table)))).toEqual(table);
  });

  it('says how each stands to the limit, by the worst of what the pages say', () => {
    const at = (t: number, n: number) => stands(table.things[t]!, table.limit!, 'Height', n);
    expect(at(0, 13.5)).toEqual({ within: true, words: 'Fits, 1.3 in to spare' });
    expect(disagree(table.things[1]!.cells[1]!)).toBe(true);
    expect(at(1, 13.5)).toEqual({ within: false, words: '1.1 in too tall' });
    expect(at(1, 14.58)?.words).toBe('0.1 in too tall');
    expect(at(0, 12.2)?.words).toBe('Just fits');
    const spend: ComparedLimit = { label: 'To spend', fact: 0, value: 400, per: 100, unit: '$', kind: 'price', most: true };
    expect(stands(table.things[0]!, spend, 'Price', 400)?.words).toBe('$29 over');
    expect(stands(table.things[0]!, spend, 'Price', 450)?.words).toBe('$21 under');
    expect(stands(table.things[1]!, spend, 'Price', 400)).toBeNull();
    expect(stands(table.things[0]!, { ...spend, most: false }, 'Price', 450)?.words).toBe('$21 short');
  });

  it('writes amounts in the unit they said, and slides past everything found', () => {
    expect([inUnit(13.5, table.limit!), inUnit(0.25, table.limit!), inUnit(12.34, table.limit!)]).toEqual(['13½ in', '¼ in', '12.3 in']);
    const { min, max, step } = slide(table);
    expect(min).toBeLessThan(12.2);
    expect(max).toBeGreaterThan(14.6);
    expect(Number.isInteger(13.5 / step)).toBe(true);
    // Kept where it was slid to, it still goes as far as before, from what they said first.
    const lower = slidTo(table, 12.5);
    expect(lower.limit).toMatchObject({ value: 12.5, was: 13.5 });
    expect(slide(lower)).toEqual({ min, max, step });
    expect(parseCompared(JSON.parse(JSON.stringify(slidTo(lower, 12))))!.limit).toMatchObject({ value: 12, was: 13.5 });
    const odd = slide({ ...table, limit: { ...table.limit!, value: 13.3 } } as ComparedTable);
    expect(Math.abs(13.3 / odd.step - Math.round(13.3 / odd.step))).toBeLessThan(1e-6);
  });
});
