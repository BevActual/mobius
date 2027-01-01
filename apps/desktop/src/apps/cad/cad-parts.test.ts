import { describe, expect, it } from 'vitest';
import type { BuiltComponent, Part } from './cad-format';
import { partsList, partsText, partsWorkbook } from './cad-parts';

const built = (id: string, volume: number): BuiltComponent => ({ id, first: 0, count: 12, volume, min: [0, 0, 0], max: [10, 5, 2] });
const part: Part = { version: 1, shapes: [], components: [
  { id: 'p', name: 'Plate', finish: 'cast' }, { id: 'b1', name: 'Bolt', finish: 'steel' }, { id: 'b2', name: 'Bolt', finish: 'steel' }, { id: 'b3', name: 'Bolt 3', finish: 'steel' },
  { id: 'long', name: 'Bolt', finish: 'steel' }, { id: 'g', name: 'Planet' }, { id: 'g2', name: 'Planet copy', like: 'g', turn: [0, 0, 120] }, { id: 'h', name: 'Jig', hidden: true },
] };
const mesh = { components: [built('p', 10_000), built('b1', 1000), built('b2', 1002), built('b3', 1000), built('long', 1500), built('g', 2000), built('g2', 2000), built('h', 5)] };

describe('a parts list', () => {
  it('counts the same thing once, by copy or by name, finish and amount', () => {
    const rows = partsList(part, mesh);
    expect(rows.map((r) => [r.name, r.count, r.finish])).toEqual([['Plate', 1, 'cast'], ['Bolt', 3, 'steel'], ['Bolt', 1, 'steel'], ['Planet', 2, 'plastic']]);
    expect(rows[1]!.ids).toEqual(['b1', 'b2', 'b3']);
    expect(rows[1]!.each).toBeCloseTo(7.85);
    expect(rows[0]!.size).toEqual([10, 5, 2]);
  });
  it('goes to Sheets with its weights and costs as sums', () => {
    const book = partsWorkbook('Drive: A/B', [...partsList(part, mesh), { ids: ['x'], name: '=1+1', finish: 'brass', count: 1, size: [1, 1, 1], each: 1 }]);
    expect(book.name).toBe('Drive  A B parts');
    expect(book.cells[2]).toEqual(['2', 'Bolt', '3', 'Steel', '10', '5', '2', '7.85', '=C3*H3', '', '=C3*J3']);
    expect(book.cells[5]![1]).toBe(' =1+1');
    expect(book.cells[6]).toEqual(['', 'Total', '=SUM(C2:C6)', '', '', '', '', '', '=SUM(I2:I6)', '', '=SUM(K2:K6)']);
    expect(partsText(partsList(part, mesh)).split('\n')[2]).toBe('2\tBolt\t3\tSteel\t10 × 5 × 2\t7.85');
  });
});
