import { describe, expect, it } from 'vitest';
import { canPlan, MOST_ROWS, planName, planSheet, rowsNeeded } from './sheets-plan';
import type { Claim, Column, Find } from './sheets-standout';

const column = (name: string, names: string[] | null, values: number[]): Column => ({ at: names ? 0 : 1, name, names, values });
const find = (claim: Claim, a: Column, b: Column, found: number, kept = found): Find => ({ a, b, claim, found, kept, state: 'held', chance: 0.001, rows: a.values.map((_, row) => ({ row, kept: row % 3 === 0 })) });
const who = column('Timer', ['Dana', 'Sam'], [0, 1, 0, 1, 0, 1, 0, 1]);
const time = column('Period (s)', null, [1, 2, 1, 2, 1, 2, 1, 3]);
const apart: Claim = { is: 'apart', high: 1, low: 0 };

describe('planning a test', () => {
  it('asks for as many as the usual tables say', () => {
    // Two groups half a standard deviation apart lie the right way round 63.8% of the time: 63 or 64 in each.
    expect(rowsNeeded(find(apart, who, time, 2 * 0.63816 - 1))).toBe(2 * 64);
    // A correlation of 0.3: 85 by Fisher's way.
    expect(rowsNeeded(find({ is: 'along', way: 1 }, time, time, 0.3))).toBe(85);
  });
  it('goes by the weaker sight of it', () => {
    expect(rowsNeeded(find(apart, who, time, 0.8, 0.3))).toBe(rowsNeeded(find(apart, who, time, 0.3)));
  });
  it('gives each group as many rows, in a random order that stays the same', () => {
    const f = find(apart, who, time, 0.5), { cells, rows } = planSheet(f), set = cells.slice(7).map((r) => r[1]);
    expect(set).toHaveLength(rows);
    expect(set.filter((s) => s === 'Sam')).toHaveLength(rows / 2);
    expect(set.join()).not.toBe([...set].sort().join());
    expect(planSheet(f).cells).toEqual(cells);
    expect(cells[1]![0]).toContain(`" of ${rows} filled in. The answer comes when all are."`);
  });
  it('spreads numbers evenly over those seen', () => {
    const { cells } = planSheet(find({ is: 'along', way: -1 }, column('Length', null, [0.2, 1, 0.6, 1.2]), time, 0.9));
    expect([...new Set(cells.slice(7).map((r) => Number(r[1])))].sort((a, b) => a - b)).toEqual([0.2, 0.45, 0.7, 0.95, 1.2]);
  });
  it('says so when it would take too many', () => {
    const { cells, rows } = planSheet(find(apart, who, time, 0.06));
    expect(rows).toBe(MOST_ROWS);
    expect(cells[3]![0]).toMatch(/^It looks small: it would take about [\d,]+ new measurements/);
  });
  it('is only for what may be so, and can be set', () => {
    const f = find(apart, who, time, 0.5);
    expect(canPlan(f)).toBe(true);
    expect(canPlan({ ...f, state: 'gone' })).toBe(false);
    expect(canPlan({ ...f, b: { ...time, when: true } })).toBe(false);
    expect(planName({ ...f, b: { ...time, name: 'Cost/day' } })).toBe('Test of Cost day');
  });
});
