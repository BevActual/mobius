import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { chartOf, newCell, parseNotebook, serializeNotebook, type NbCell } from '../code-notebook';
import { casesCell, goalsOf, knownCell, knownOf, lastValue, spread } from './notebook-cases';

/** Cells as they are once run: the last value of each kept as the file keeps it. */
const ran = (...cells: [string, string | null][]): NbCell[] => parseNotebook(JSON.stringify({ cells: cells.map(([source, value], i) => ({ id: `c${i}`, cell_type: 'code', execution_count: i + 1, metadata: {}, source, outputs: value === null ? [] : [{ output_type: 'execute_result', data: { 'text/plain': value } }] })) }))!.cells;
const python = (code: string): unknown => JSON.parse(execFileSync('python3', ['-c', `${code.replace(/\n\[\{/, '\nrows = [{')}\nimport json; print(json.dumps(rows))`], { encoding: 'utf8' }));

describe('many cases', () => {
  const cells = ran(
    ['angle = 20   # degrees, 10 to 120\nlength = 1.0   # metres, 0.2 to 1.6\ng = 9.81', null],
    ['import math\nsmall = 2 * math.pi * math.sqrt(length / g)\nsmall', '2.006'],
    ['print("unrelated")', null],
    ['swing = small * (1 + math.radians(angle) ** 2 / 16)\nlonger = 100 * (swing / small - 1)\nround(\n    longer, 3)', '0.762']);
  it('finds what gives a number, and puts the way to it in one cell', () => {
    expect(goalsOf(cells, 'c0').map((g) => g.id)).toEqual(['c1', 'c3']);
    const cell = casesCell(cells, 'c0', 'c3', [{ name: 'angle', from: 10, to: 120, count: 12 }, { name: 'length', from: 0.2, to: 1.6, count: 8 }], 'python')!;
    expect(cell.source).toContain('def one_case(angle, length):\n    g = 9.81\n    import math');
    expect(cell.source).not.toContain('unrelated');
    expect(chartOf(cell)).toEqual({ kind: 'map', x: 'angle', y: ['length'], of: 'result' });
    const rows = python(cell.source) as { angle: number; length: number; result: number }[];
    expect(rows).toHaveLength(96);
    expect(rows.find((r) => r.angle === 20 && r.length === 1)!.result).toBeCloseTo(0.762, 3);
    // It reads back from the file as it was.
    expect(chartOf(parseNotebook(serializeNotebook({ cells: [cell], raw: {} }))!.cells[0]!)).toEqual(chartOf(cell));
  });
  it('does the same in JavaScript, and with one number', () => {
    const js = ran(['const r = 2; // 1 to 5\nconst h = 3;', null], ['const area = Math.PI * r ** 2;\narea * h', '37.7']);
    const cell = casesCell(js, 'c0', 'c1', [{ name: 'r', from: 1, to: 5, count: 5 }], 'javascript')!;
    const rows = new Function(cell.source.replace(/\n\[/, '\nreturn ['))() as { r: number; result: number }[];
    expect(rows.map((r) => Math.round(r.result))).toEqual([9, 38, 85, 151, 236]);
    expect(chartOf(cell)).toEqual({ kind: 'points', x: 'r', y: ['result'] });
  });
  it('knows a value from what only does something', () => {
    expect(lastValue('a = 1\na + 1')).toEqual({ before: 'a = 1', value: 'a + 1' });
    for (const no of ['a = 1', 'print(a)', 'for i in x:\n    i', 'x += 2', "s = '''\na\n'''\ns", 'a, b = 1, 2']) expect(lastValue(no)).toBeNull();
    expect(lastValue('f(a=1)')!.value).toBe('f(a=1)');
    expect(lastValue('a == b')!.value).toBe('a == b');
    expect(spread({ name: 'a', from: 0, to: 1, count: 3 })).toEqual([0, 0.5, 1]);
  });
});

describe('known answers', () => {
  it('are right within how close is close enough', () => {
    const got = knownOf({ columns: ['case', 'should be', 'got', 'within'], rows: [['Small swing', 2.007, 2.0071, 0.01], ['Energy kept', 1, 1.22, 0.01], ['At rest', 0, 0, 0.01], ['Turns back', 'never', 'never', null], ['Broken', 3, null, 0.1]] })!;
    expect(got.map((k) => k.right)).toEqual([true, false, true, true, false]);
    expect(got[1]!.says).toBe('Got 1.22, not 1 (22% more)');
    expect(got[4]!.says).toBe('Got nothing, not 3');
    expect(knownOf({ columns: ['case', 'got'], rows: [['a', 1]] })).toBeNull();
    expect(knownOf({ columns: ['case', 'should be', 'got', 'who', 'when'], rows: [['a', 1, 1, 'x', 'y']] })).toBeNull();
  });
  it('start from a cell that runs', () => {
    const rows = python(knownCell('python').source.replace(/\n\[\n/, '\n[{"x": 0}] and [\n').replace(/\n\[\{"x": 0\}\] and/, '\nrows ='));
    expect(rows).toHaveLength(2);
    expect(new Function(knownCell('javascript').source.replace(/\n\[/, '\nreturn ['))()).toHaveLength(2);
    expect(newCell('code').source).toBe('');
  });
});
