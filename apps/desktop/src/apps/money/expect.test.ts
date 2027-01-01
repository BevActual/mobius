import { describe, expect, it } from 'vitest';
import { besideDays, chanceText, since, spanOf, weekChange, type Chances } from './expect';
import type { Bar } from './invest';
import { parseBook, starterBook, writeBook } from './money-format';

const DAY = 86_400_000, T = Date.parse('2026-12-01T05:00:00Z');
const chance = (c: number | null, result: 'yes' | 'no' | null = null) => chanceText({ chance: c, result });

describe('what people expect', () => {
  it('is followed in the book, and read back', () => {
    const book = { ...starterBook(), following: [{ slug: 'fed-march', event: 'fed-cut', name: 'Will the Fed cut rates by March?' }] };
    expect(parseBook(writeBook(book))).toEqual({ book });
    expect(writeBook(starterBook())).not.toContain('following');
    const bad = parseBook(writeBook(book).replace('"event":"fed-cut",', ''));
    expect('book' in bad && bad.book.following).toBeUndefined();
  });
  it('is never a sure thing until it is settled', () => {
    expect([chance(0.62), chance(0.004), chance(0.999), chance(1, 'yes'), chance(0, 'no'), chance(null)]).toEqual(['62%', 'under 1%', 'over 99%', 'Yes', 'No', '–']);
  });
  it('asks for a stretch the market keeps, and shows the part wanted', () => {
    expect([spanOf('1D'), spanOf('1Y'), spanOf('All')]).toEqual([{ span: 'day', days: null }, { span: 'all', days: 366 }, { span: 'all', days: null }]);
    expect(since([[1, 0.1], [5, 0.2], [9, 0.3]], 5)).toEqual([[5, 0.2], [9, 0.3]]);
    expect(since([[1, 0.1]], 5)).toEqual([]);
  });
  it('compares with a week ago only when it was asked then', () => {
    const line: Chances = [[T, 0.5], [T + 3 * DAY, 0.54], [T + 9 * DAY, 0.6]];
    expect(weekChange(line, 0.62, T + 10 * DAY)).toBe(8);
    expect(weekChange(line.slice(2), 0.62, T + 10 * DAY)).toBeNull();
    expect(weekChange([[T, 0.5]], 0.62, T + 20 * DAY)).toBeNull();
  });
  it('counts the days a holding rose as the chance did', () => {
    // Twenty days; the chance jumps on days 3, 6, 9, 12 and 15, and the price rises on all of those but the last.
    const jumps = [3, 6, 9, 12, 15];
    let c = 0.1, p = 100;
    const bars: Bar[] = [], line: [number, number][] = [];
    for (let d = 0; d < 20; d += 1) {
      if (jumps.includes(d)) c += 0.05;
      p += jumps.includes(d) && d !== 15 ? 1 : -1;
      bars.push([new Date(T + d * DAY).toISOString(), p, 1]);
      line.push([T + d * DAY + 15 * 3_600_000, c]);
    }
    expect(besideDays(line, bars)).toEqual({ rose: 4, since: T + DAY + 16 * 3_600_000 });
    // A chance known only once a day, in the evening before, can't be laid beside that day's price.
    expect(besideDays(line.map(([t, v]) => [t - 15 * 3_600_000, v]), bars)).toBeNull();
    expect(besideDays(line, bars.slice(0, 10))).toBeNull();
  });
});
