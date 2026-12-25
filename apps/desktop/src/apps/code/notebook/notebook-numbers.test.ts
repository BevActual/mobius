import { describe, expect, it } from 'vitest';
import { cellSourceHidden, newCell, outputsOf, parseNotebook, serializeNotebook, withSourceHidden, type NbCell } from '../code-notebook';
import { cellsAfter, numbersOf, numberText, withNumber } from './notebook-numbers';

const cell = (id: string, source: string, count: number | null = 1): NbCell => ({ ...newCell('code'), id, source, count });

describe('A cell of numbers', () => {
  it('is one that only sets numbers, each with its words and range', () => {
    const [angle, seeds] = numbersOf('# Try these\nangle = 137.5   # degrees between seeds, 130 to 145\nseeds = 1200\n', 'python');
    expect(angle).toMatchObject({ name: 'angle', label: 'Degrees between seeds', value: 137.5, min: 130, max: 145, step: 0.1, decimals: 1 });
    expect(seeds).toMatchObject({ name: 'seeds', label: 'seeds', value: 1200, min: 0, max: 5000, step: 10 });
    expect(numbersOf('rate = 4 #@param {type:"slider", min:1, max:9, step:0.5}', 'python')[0]).toMatchObject({ min: 1, max: 9, step: 0.5, label: 'rate' });
    expect(numbersOf('const size = 3; // rings', 'javascript')[0]).toMatchObject({ name: 'size', label: 'Rings', value: 3 });
  });

  it('is not one that does anything else', () => {
    for (const s of ['', 'a = 1\nprint(a)', 'a = 1 + 2', "name = 'x'", 'a == 1', 'const a = 1', 'a = 1 // half']) expect(numbersOf(s, 'python'), s).toEqual([]);
  });

  it('writes a number back where it stood', () => {
    const text = 'angle = 137.5   # degrees\nseeds = 1_200';
    expect(withNumber(text, 'python', 'angle', 140.30000000000001)).toBe('angle = 140.3   # degrees\nseeds = 1_200');
    expect(withNumber(text, 'python', 'seeds', 900)).toBe('angle = 137.5   # degrees\nseeds = 900');
    expect(numberText({ decimals: 0, step: 0.5 }, 2)).toBe('2.0');
  });

  it('runs again only what uses it', () => {
    const cells = [cell('n', 'angle = 2'), cell('load', 'table = open("big.csv")'), cell('make', 'points = [i * angle for i in range(9)]'), cell('never', 'print(angle)', null), cell('draw', 'plot(points)'), cell('other', 'table')];
    expect(cellsAfter(cells, 'n')).toEqual(['n', 'make', 'draw']);
    // By way of a name used in a loop, and one changed in place.
    expect(cellsAfter([cell('n', 'k = 2'), cell('a', 'for i in range(k):\n    rows.append(i)'), cell('b', 'len(rows)')], 'n')).toEqual(['n', 'a', 'b']);
  });
});

describe('Figures and hidden code', () => {
  it('a figure is drawn twice as fine as it is shown, and says its size as Jupyter does', () => {
    // A PNG's first bytes: 800 by 600.
    const png = btoa(String.fromCharCode(137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 3, 32, 0, 0, 2, 88, 8, 6, 0, 0, 0));
    const [o] = outputsOf({ ok: true, stdout: '', result: null, images: [png], error: null });
    expect(o).toMatchObject({ kind: 'image', width: 400 });
    const text = serializeNotebook({ cells: [{ ...cell('a', 'x'), outputs: [o!] }], raw: {} });
    expect(JSON.parse(text).cells[0].outputs[0].metadata).toEqual({ 'image/png': { width: 400, height: 300 } });
    expect(parseNotebook(text)!.cells[0]!.outputs[0]).toMatchObject({ width: 400 });
  });

  it('a cell hides its code in the way JupyterLab does', () => {
    const hid = withSourceHidden(cell('a', 'x'), true);
    expect(cellSourceHidden(hid)).toBe(true);
    expect(hid.raw.metadata).toEqual({ jupyter: { source_hidden: true } });
    expect(withSourceHidden(hid, false).raw.metadata).toEqual({});
  });
});
