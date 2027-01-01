import { describe, expect, it } from 'vitest';
import { steady } from './sheets-chance';
import { columnsOf, findSay, leftSay, lookedSay, sizeSay, standsOut, tableFor, type StandsOut } from './sheets-standout';

const bell = (random: () => number) => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const run = (rows: string[][], cells = rows): StandsOut => { const o = standsOut(cells, rows, tableFor(cells, 0, 0)); if ('error' in o) throw new Error(o.error); return o; };
const table = (heads: string[], n: number, row: (i: number) => (string | number)[]) => [heads, ...Array.from({ length: n }, (_, i) => row(i).map(String))];
const states = (o: StandsOut) => o.finds.map((f) => [f.a.name, f.b.name, f.state]);

/** Measurements where Sam's come out longer, and nothing else goes with anything. */
const pendulum = () => {
  const r = steady(4);
  return table(['Timer', 'Period (s)', 'Warmth', 'Weight', 'Notes'], 72, (i) => {
    const sam = r() < 0.5;
    return [sam ? 'Sam' : 'Dana', (2 + (sam ? 0.02 : 0) + 0.012 * bell(r)).toFixed(4), (20 + 3 * bell(r)).toFixed(1), (100 + 20 * bell(r)).toFixed(0), `row ${i}`];
  });
};

describe('what stands out', () => {
  it('finds what is there, and that it holds in the rows kept back', () => {
    const o = run(pendulum()), f = o.finds[0]!;
    expect(o.looked).toBe(6);
    expect(f.state).toBe('held');
    expect(findSay(f)).toBe('Period is higher where Timer is Sam than where it is Dana.');
    expect(sizeSay(f)).toMatch(/^Middle value in the rows kept back: 2\.0\d+ for Sam, [12][.\d]* for Dana\.$/);
    expect(f.rows).toHaveLength(72);
    expect(f.rows.filter((r) => r.kept)).toHaveLength(24);
    expect(lookedSay(o)).toBe('6 pairs of columns looked at. By chance alone, 1 could look like something.');
  });

  it('says the same each time it is asked', () => { expect(states(run(pendulum()))).toEqual(states(run(pendulum()))); });

  it('is hardly ever fooled where there is nothing', () => {
    let looked = 0, leads = 0, fooled = 0;
    for (let k = 0; k < 150; k++) {
      const r = steady(1000 + k);
      const o = run(table(['a', 'b', 'c', 'd', 'e', 'f'], 90, () => ['xyz'[Math.floor(r() * 3)]!, 'pq'[Math.floor(r() * 2)]!, bell(r).toFixed(3), bell(r).toFixed(3), (r() ** 4).toFixed(5), Math.floor(r() * 5)]));
      looked += o.looked; leads += o.finds.length;
      if (o.finds.some((f) => f.state === 'held')) fooled++;
    }
    expect(looked).toBe(150 * 15);
    // About 1 pair in 20 looks like something, as the words above the finds say; fewer than 1 table in 20 has one that holds.
    expect(leads / looked).toBeGreaterThan(0.03);
    expect(leads / looked).toBeLessThan(0.065);
    expect(fooled / 150).toBeLessThan(0.07);
  });

  it('finds what goes along, up and down, and what is more often so', () => {
    const r = steady(9);
    const o = run(table(['Length', 'Time', 'Left', 'Shift', 'Passed'], 120, () => {
      const x = r() * 10, day = r() < 0.5;
      return [x.toFixed(2), (x * 2 + bell(r)).toFixed(2), (30 - x + bell(r)).toFixed(2), day ? 'Day' : 'Night', r() < (day ? 0.9 : 0.4) ? 'Yes' : 'No'];
    }));
    const held = o.finds.filter((f) => f.state === 'held').map(findSay);
    expect(held).toContain('Where Length is higher, Time is higher too.');
    expect(held).toContain('Where Length is higher, Left is lower.');
    expect(held.some((h) => h === 'Passed is Yes more often where Shift is Day.' || h === 'Passed is No more often where Shift is Night.')).toBe(true);
  });

  it('leaves out what only says another column again, and columns worked out from each other', () => {
    const r = steady(2);
    const rows = table(['inches', 'cm', 'Squared', 'Other'], 40, () => { const x = Math.round(r() * 1000) / 10; return [x / 2.54, x, x * x, r().toFixed(3)]; });
    const o = run(rows, rows.map((row, i) => (i ? [`=B${i + 1}/2.54`, row[1]!, `=A${i + 1}^2`, row[3]!] : row)));
    // The one that was measured stays, and is still told apart from what is worked out from the one left out.
    expect(o.echoes).toEqual([{ name: 'inches', of: 'cm' }]);
    expect([o.worked, o.looked]).toEqual([1, 2]);
    expect(leftSay(o)).toBe('inches was left out, since it says the same as cm. 1 pair was left out, since one column is worked out from the other.');
  });

  it('says when the order of the rows could be behind it', () => {
    const r = steady(6);
    const drift = run(table(['One', 'Two'], 90, (i) => [(i / 10 + 2 * bell(r)).toFixed(3), (i / 5 + 4 * bell(r)).toFixed(3)]));
    expect(drift.finds[0]!.state).toBe('held');
    expect(drift.finds[0]!.but).toContain('both change from the first row to the last');
    const blocks = run(table(['Who', 'Time'], 60, (i) => [i < 30 ? 'Dana' : 'Sam', ((i < 30 ? 0 : 2) + bell(r)).toFixed(3)]));
    expect(blocks.finds[0]!.but).toBe('The rows for Sam mostly come after those for Dana, so anything that changed in between could be behind it.');
    expect(run(pendulum()).finds[0]!.but).toBeUndefined();
  });

  it('reads numbers, days and names, and leaves the rest', () => {
    const rows = table(['Day', 'Price', 'Kind', 'Id', 'Same', 'On'], 30, (i) => [`2026-03-${String(i + 1).padStart(2, '0')}`, `$${i + 1}.50`, i % 3 ? 'Tea' : 'tea ', `x${i}`, 'yes', i % 2]);
    const { columns } = columnsOf(rows, tableFor(rows, 0, 0)!);
    expect(columns.map((c) => [c.name, c.names, c.when ?? false])).toEqual([['Day', null, true], ['Price', null, false], ['On', ['0', '1'], false]]);
  });

  it('reads a table with no headings from its first row', () => {
    const rows = Array.from({ length: 30 }, (_, i) => [String(i), String((i * 7) % 11)]), o = run(rows);
    expect([o.rows, o.first]).toEqual([30, 0]);
    expect(columnsOf(rows, tableFor(rows, 0, 0)!).columns.map((c) => c.name)).toEqual(['Column A', 'Column B']);
  });

  it('says plainly when it can’t look', () => {
    expect(standsOut([], [], null)).toEqual({ error: 'This sheet is empty.' });
    const few = table(['a', 'b'], 10, (i) => [i, i * i]);
    expect(standsOut(few, few, tableFor(few, 0, 0))).toEqual({ error: 'This needs at least 24 rows, so that some can be kept back to check with. This table has 10.' });
  });
});
