import { describe, expect, it } from 'vitest';
import { changeSays, chartSays, footSums, inTime, shareWords, shownSums } from './sheets-says';

const COSTS = [['Item', 'Unit cost', 'Cost'], ['Battery packs', '6000', '48000'], ['Traction motor', '4700', '9400'], ['Sled hire', '6500', '6500'], ['Jigs', '240', '960'], ['Total', '', '=SUM(C2:C5)']];
const shown = (cells: string[][], total: string) => cells.map((r) => r.map((t) => (t.startsWith('=') ? total : t)));
const say = (cells: string[][], values: string[][], range: string, kind: 'column' | 'bar' | 'line' = 'bar') => chartSays({ range, kind }, cells, values, (r, c) => values[r]?.[c] ?? '', {});

describe('a chart in one sentence', () => {
  const values = shown(COSTS, '64860');
  const two = (rows: string[][]) => rows;
  it('speaks of a share only where the sheet adds the column up', () => {
    const costs = COSTS.map((r) => [r[0]!, r[2]!]);
    const worked = values.map((r) => [r[0]!, r[2]!]);
    expect(say(costs, worked, 'A1:B5')).toMatchObject({ says: 'About three quarters of Cost is Battery packs', about: 'Cost by Item' });
    expect(say(costs.slice(0, 5), worked.slice(0, 5), 'A1:B5')?.says).toBe('Highest Cost: Battery packs, 48000');
    // A count is of the rows, and some of them may have nothing in the column.
    const counted = [['App', 'Count'], ['Docs', '1'], ['Tasks', '3'], ['(empty)', '2'], ['Total', '=SUM(B2:B4)']];
    expect(say(counted, shown(counted, '6'), 'A1:B4')?.says).toBe('Half are Tasks');
    const most = counted.map((r) => (r[0] === '(empty)' ? ['(empty)', '8'] : r));
    expect(say(most, shown(most, '12'), 'A1:B4')?.says).toBe('Two thirds have no App');
    // A sum of something else is not this column's.
    expect(say(costs, worked.map((r) => r.map((t) => (t === '64860' ? '70000' : t))), 'A1:B5')?.says).toMatch(/^Highest/);
  });
  it('says where it went over time', () => {
    const rows = two([['Month', 'Sales'], ['Jan', '1200'], ['Feb', '900'], ['Mar', '4000']]);
    expect(say(rows, rows, 'A1:B4', 'line')).toMatchObject({ says: 'Sales rose from 1200 to 4000, Jan to Mar', bars: null });
    const flat = two([['Year', 'Staff'], ['2024', '5'], ['2025', '5']]);
    expect(say(flat, flat, 'A1:B3')?.says).toBe('Staff stayed at 5, 2024 to 2025');
    const back = two([['Year', 'Staff'], ['2024', '5'], ['2025', '9'], ['2026', '5']]);
    expect(say(back, back, 'A1:B4')?.says).toBe('Staff is 5 in 2024 and again in 2026');
  });
  it('sets two columns against each other, and not when they are of another size', () => {
    const rows = two([['Item', 'Plan', 'Paid'], ['Van', '100', '120'], ['Hall', '80', '90'], ['Food', '60', '50']]);
    expect(say(rows, rows, 'A1:C4')?.says).toBe('Paid is higher than Plan in 2 of 3');
    const unlike = two([['Item', 'Qty', 'Cost'], ['Van', '1', '1200'], ['Hall', '2', '800']]);
    expect(say(unlike, unlike, 'A1:C3')?.says).toBe('Highest: Cost, Van, 1200');
  });
  it('says a tie as a tie, and nothing without names', () => {
    const rows = two([['Item', 'Score'], ['Ada', '9'], ['Bo', '9'], ['Cy', '4']]);
    expect(say(rows, rows, 'A1:B4')?.says).toBe('Highest Score: Ada and Bo, 9');
    const same = two([['Item', 'Score'], ['Ada', '9'], ['Bo', '9']]);
    expect(say(same, same, 'A1:B3')?.says).toBe('Score is 9 for each');
    const bare = two([['', 'Score'], ['', '9'], ['', '4']]);
    expect(say(bare, bare, 'A1:B3')?.says).toBeNull();
  });
  it('puts the small ones together only in a column that adds up', () => {
    const rows = [['Item', 'Cost'], ...Array.from({ length: 9 }, (_, i) => [`Part ${'abcdefghi'[i]}`, String((i + 1) * 10)])];
    const sum = [...rows, ['Total', '=SUM(B2:B10)']];
    const worked = [...rows, ['Total', '450']];
    const bars = say(sum, worked, 'A1:B10')!.bars!;
    expect(bars.map((b) => b.name)).toEqual(['Part i', 'Part h', 'Part g', 'Part f', 'Part e', 'Everything else']);
    expect(bars.at(-1)).toMatchObject({ value: 100, text: '100' });
    expect(say(rows, rows, 'A1:B10')!.bars!.map((b) => b.name)).toHaveLength(9);
  });
  it('knows times and shares', () => {
    expect(inTime(['Jan', 'Feb 2026'])).toBe(true);
    expect(inTime(['2026-01-01', '2026-02-01'])).toBe(true);
    expect(inTime(['May', 'Ada'])).toBe(false);
    expect([shareWords(0.5), shareWords(0.684), shareWords(0.41)]).toEqual(['half', 'about two thirds', '41%']);
  });
});

describe('the sums at the foot', () => {
  const show = (v: string[][]) => (r: number, c: number) => v[r]?.[c] ?? '';
  it('takes the row of totals and the named cells', () => {
    const cells = [['Item', 'Cost', 'Paid'], ['Van', '100', '40'], ['Hall', '50', '50'], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)'], ['', '', '']];
    const values = [['Item', 'Cost', 'Paid'], ['Van', '100', '40'], ['Hall', '50', '50'], ['Total', '150', '90'], ['', '', '60']];
    const names = [{ name: 'Left_to_pay', sheet: 'One', range: 'C5' }, { name: 'Costs', sheet: 'One', range: 'B2:B3' }, { name: 'Rate', sheet: 'Two', range: 'A1' }];
    const all = footSums(cells, values, 3, true, names, 'One', show(values));
    expect(all.map((x) => `${x.label} ${x.text}`)).toEqual(['Cost 150', 'Paid 90', 'Left to pay 60']);
    expect(shownSums(all, { 'sum:Paid': false }).map((x) => x.label)).toEqual(['Cost', 'Left to pay']);
  });
  it('calls a total that stands alone by its own name', () => {
    const cells = [['Item', 'Cost'], ['Van', '100'], ['Total', '=SUM(B2:B2)']];
    expect(footSums(cells, shown(cells, '100'), 2, true, [], 'One', show(shown(cells, '100')))).toMatchObject([{ label: 'Total', text: '100' }]);
    expect(footSums(cells, shown(cells, '100'), -1, true, [], 'One', show(cells))).toEqual([]);
  });
  it('keeps to three until more are ticked', () => {
    const all = ['A', 'B', 'C', 'D'].map((l, c) => ({ id: `sum:${l}`, label: l, text: '1', r: 1, c }));
    expect(shownSums(all, {}).map((x) => x.label)).toEqual(['A', 'B', 'C']);
    expect(shownSums(all, { 'sum:D': true, 'sum:A': true, 'sum:B': true, 'sum:C': true })).toHaveLength(4);
    expect(shownSums([...all, { id: 'name:Rate', label: 'Rate', text: '1', r: 0, c: 9 }], {}).map((x) => x.label)).toEqual(['A', 'B', 'Rate']);
  });
});

describe('what Mobius changed, in words', () => {
  const before = [['Item', 'Cost'], ['Van', '100'], ['Hall', '50']];
  it('names rows and columns that are new', () => {
    expect(changeSays(before, [...before, ['Total', '=SUM(B2:B3)']], true)).toEqual({ text: 'Added the total row', rows: [3, 3] });
    expect(changeSays(before, [before[0]!, ['Food', '20'], before[1]!, before[2]!], true)).toEqual({ text: 'Added the “Food” row', rows: [1, 1] });
    expect(changeSays(before, [...before, ['a', '1'], ['b', '2']], true)?.text).toBe('Added 2 rows');
    expect(changeSays(before, before.map((r, i) => [...r, ['Paid', '40', '50'][i]!]), true)).toEqual({ text: 'Added the “Paid” column', cols: [2, 2] });
  });
  it('lets a formula follow the row put in, but not change with nothing moved', () => {
    const sum = [...before, ['Total', '=SUM(B2:B3)']];
    expect(changeSays(sum, [...before, ['Food', '20'], ['Total', '=SUM(B2:B4)']], true)?.text).toBe('Added the “Food” row');
    expect(changeSays(sum, [...before, ['Total', '=MAX(B2:B3)'], ['x', '1']], true)?.text).not.toMatch(/^Added/);
  });
  it('counts cells, says where, and tells filling in from changing', () => {
    expect(changeSays(before, [before[0]!, ['Van', '120'], before[2]!], true)?.text).toBe('Changed B2');
    expect(changeSays(before, [before[0]!, ['Van', '120'], ['Hall', '60']], true)?.text).toBe('Changed 2 cells in “Cost”');
    expect(changeSays([['a', '', ''], ['b', 'x', 'y']], [['a', '1', '2'], ['b', 'x', 'y']], false)?.text).toBe('Filled in 2 cells in row 1');
    expect(changeSays(before, before.slice(0, 2), true)?.text).toBe('Took out row 3');
    expect(changeSays(null, before, true)?.text).toBe('Made this sheet');
    expect(changeSays(before, before, true)).toBeNull();
  });
});
