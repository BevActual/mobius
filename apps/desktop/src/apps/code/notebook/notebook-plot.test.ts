import { describe, expect, it } from 'vitest';
import type { NbTable } from '../code-notebook';
import { casesOf, casesPlot, casesSay, errColumn, fitOf, guessCases, pointsOf, pointsPlot, withOff, type Point } from './notebook-plot';
import { ticksAround } from '../../../ui/Chart';
import { plotSvg } from './notebook-export';

const pt = (x: number, y: number, err: number | null = null): Point => ({ x, y, err });
const table = (columns: string[], rows: (number | string | null)[][]): NbTable => ({ kind: 'table', columns, rows, total: rows.length, text: '' });

describe('a line through points', () => {
  it('is the one of least squares, with its standard errors', () => {
    // Worked by hand: x 1 to 5, y 2.1 3.9 6.2 7.8 10.1: slope 1.99, start 0.05, residual sum of squares 0.107.
    const f = fitOf([2.1, 3.9, 6.2, 7.8, 10.1].map((y, i) => pt(i + 1, y)), 'line')!;
    expect(f.values[0]).toBeCloseTo(0.05, 9);
    expect(f.values[1]).toBeCloseTo(1.99, 9);
    expect(f.off[1]).toBeCloseTo(Math.sqrt(0.107 / 3 / 10), 9);
    expect(f.off[0]).toBeCloseTo(Math.sqrt((0.107 / 3) * (1 / 5 + 9 / 10)), 9);
  });
  it('counts each point by its error bar, taken as it is', () => {
    // Two groups at x = 1 and x = 2 of known errors: through zero, b = sum(xy/e²)/sum(x²/e²), off by 1/sqrt(sum(x²/e²)).
    const f = fitOf([pt(1, 2, 0.1), pt(2, 4.4, 0.2)], 'zero')!;
    expect(f.values[0]).toBeCloseTo((2 / 0.01 + 8.8 / 0.04) / (1 / 0.01 + 4 / 0.04), 9);
    expect(f.off[0]).toBeCloseTo(1 / Math.sqrt(200), 9);
  });
  it('finds powers and decays, and says when there is none', () => {
    const p = fitOf([1, 2, 3, 4, 5].map((x) => pt(x, 3 * x ** 1.5)), 'power')!, e = fitOf([0, 1, 2, 3].map((x) => pt(x, 80 * Math.exp(-0.4 * x))), 'exp')!;
    expect(p.values.map((v) => Number(v.toFixed(6)))).toEqual([3, 1.5]);
    expect(e.values.map((v) => Number(v.toFixed(6)))).toEqual([80, -0.4]);
    expect(fitOf([pt(1, 2), pt(2, 3)], 'line')).toBeNull();
    expect(fitOf([pt(1, 2), pt(1, 3), pt(1, 4)], 'line')).toBeNull();
    expect(fitOf([pt(0, 2), pt(1, 3), pt(2, 4)], 'power')).toBeNull();
    expect(fitOf([pt(0, -2), pt(1, 3), pt(2, 4)], 'exp')).toBeNull();
  });
  it('is written with its error to a figure or two', () => {
    expect([withOff(4.0281, 0.0213), withOff(9.7973, 0.0312), withOff(1234.6, 12.4), withOff(-0.4, 0.0123), withOff(2, 0)]).toEqual(['4.03 ± 0.02', '9.80 ± 0.03', '1235 ± 12', '−0.400 ± 0.012', '2']);
  });
});

describe('points and maps', () => {
  it('reads points with their error column, and leaves empty rows out', () => {
    const t = table(['length', 'period', 'period_err'], [[0.2, 0.9, 0.02], [0.4, null, 0.02], ['0.6', 1.55, 0.02]]);
    expect(errColumn(t.columns)).toBe('period_err');
    expect(errColumn(['terror', 'used', 'nurse'])).toBeUndefined();
    const s = pointsOf(t, { kind: 'points', x: 'length', y: ['period'], err: 'period_err' });
    expect(s[0]!.points).toEqual([pt(0.2, 0.9, 0.02), pt(0.6, 1.55, 0.02)]);
    const plot = pointsPlot(s, [null], { x: 'length', y: 'period' }, 600, 300)!;
    expect(plot.spots).toHaveLength(2);
    for (const shape of plot.shapes) if (shape.is === 'dot') { expect(shape.x).toBeGreaterThan(0); expect(shape.x).toBeLessThan(600); }
  });
  it('sees a map in a value for every pair, and which side makes no difference', () => {
    const rows = [0.2, 0.4, 0.6].flatMap((l) => [10, 20, 30, 40].map((a) => [a, l, a * a]));
    const t = table(['angle', 'length', 'longer'], rows), chart = guessCases(t)!;
    expect(chart).toEqual({ kind: 'map', x: 'angle', y: ['length'], of: 'longer' });
    const c = casesOf(t, chart)!;
    expect([c.lo, c.hi, c.across.length, c.down.length]).toEqual([100, 1600, 4, 3]);
    expect(casesSay(c, { x: 'angle', y: 'length', of: 'longer' })).toBe('length makes no difference to longer here. Only angle does.');
    expect(casesPlot(c, { x: 'angle', y: 'length', of: 'longer' }, 600).spots).toHaveLength(12);
    expect(plotSvg(t, chart)).toMatch(/^<figure class="chart"><svg.*<rect.*<\/svg><\/figure>$/);
    // Measurements of the same pair twice are no map, nor is a plain list.
    expect(guessCases(table(['a', 'b', 'c'], [...rows, rows[0]!]))).toBeNull();
    expect(guessCases(table(['month', 'paid', 'worth'], [['Jan', 1, 2], ['Feb', 2, 4], ['Mar', 3, 7]]))).toBeNull();
  });
  it('puts round ticks around the values', () => {
    expect(ticksAround(0.2, 1.3, 5)).toEqual([0, 0.25, 0.5, 0.75, 1, 1.25, 1.5]);
    expect(ticksAround(980, 1010, 3)).toEqual([980, 990, 1000, 1010]);
    expect(ticksAround(5, 5, 4)).toEqual([0, 5, 10]);
  });
});
