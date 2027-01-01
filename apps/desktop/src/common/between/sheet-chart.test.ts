import { describe, expect, it } from 'vitest';
import type { SheetChart } from '@mobius/shared';
import { chartNow, chartParcel, chartStill } from './sheet-chart';
import { figureName, readFigure } from './notebook-figure';
import { chartDrawing } from '../pages/chart-svg';

const values = [['Item', 'Cost'], ['Battery packs', '$48,000'], ['Sled hire', '6500']];
const chart: SheetChart = { sheet: 'Costs', kind: 'column', range: 'A1:B3', at: 'F2' };
const sheet = { workbook: 'P2; budget', sheet: 'Costs', cells: values, values, charts: [chart] };
const of = (v: string[][]) => ({ ...sheet, cells: v, values: v });
const drawn = async ({ svg }: { svg: string }) => svg;

describe('a chart of a workbook in a document', () => {
  const from = readFigure(chartParcel(sheet, chart)!.from.figure)!;
  it('is named by what it shows, and keeps where it is from', () => {
    expect(chartParcel(sheet, chart)!.from.title).toBe('Cost by Item');
    expect(chartParcel(sheet, { ...chart, title: 'What it costs' })!.from.title).toBe('What it costs');
    expect(from.path).toBe('sheets/P2; budget/Costs.csv');
    expect(figureName(from)).toBe('P2; budget, Costs');
    expect(chartParcel(sheet, chart)!.from.figure).not.toMatch(/;|--/);
    expect(chartParcel(of([['a', 'b'], ['c', 'd'], ['', '']]), chart)).toBeNull();
  });
  it('is the same until a name or number in it changes, and nothing once it is gone', async () => {
    const now = (s: typeof sheet | null) => chartNow(from, async () => s, drawn);
    expect(await now(sheet)).toEqual({ same: true });
    // A cell outside the chart changes nothing in it.
    expect(await now(of([['Item', 'Cost', 'x'], ...values.slice(1)]))).toEqual({ same: true });
    const next = await now(of([values[0]!, values[1]!, ['Sled hire', '70000']]));
    expect(next).toMatchObject({ png: expect.stringContaining('Highest Cost: Sled hire, 70,000') });
    // Shown another way, it is another drawing.
    expect(await now({ ...sheet, view: { formats: { 1: 'currency' } } } as typeof sheet)).toMatchObject({ print: expect.any(String) });
    expect(await now({ ...sheet, charts: [] })).toBeNull();
    expect(await now(null)).toBeNull();
  });
  it('is found again where rows put in have moved it, and never mixed up with another', () => {
    const id = 'F2|column|A1:B3|', other: SheetChart = { ...chart, at: 'F20', range: 'A30:B40', kind: 'line' };
    expect(chartStill(id, [other, { ...chart, at: 'F3', range: 'A1:B4' }])).toMatchObject({ at: 'F3' });
    expect(chartStill('F2|column|A1:B3|Costs|so far', [{ ...chart, at: 'H9', range: 'C1:D9', title: 'Costs|so far' }, chart])).toMatchObject({ at: 'F2' });
    expect(chartStill('F2|column|A1:B3|Costs', [{ ...chart, at: 'H9', range: 'C1:D9', title: 'Costs' }, { ...other, at: 'F2' }])).toMatchObject({ at: 'H9' });
    expect(chartStill(id, [{ ...chart, at: 'F9', range: 'C1:D3' }, { ...chart, at: 'F30', range: 'C9:D12' }])).toBeNull();
  });
});

describe('the drawing', () => {
  const six = ['Motor test rig number four', 'b', 'c', 'd', 'e', 'f'];
  const bar: SheetChart = { ...chart, kind: 'bar' }, withBar = (v: string[][]) => ({ ...of(v), charts: [bar] });
  it('of a bar chart has one row a name as its card in Sheets, under what it says', async () => {
    const svg = decodeURIComponent((await chartNow({ ...readFigure(chartParcel(sheet, bar)!.from.figure)!, print: 'old' }, async () => withBar([...values, ['', '=SUM(B2:B3)']].map((r, i) => (i === 3 ? ['', '54500'] : r))), drawn) as { png: string }).png);
    expect(svg).toContain('>Highest Cost: Battery packs, $48,000<');
    expect(svg).toContain('>Cost by Item<');
    expect(svg).toContain('>6,500<');
    expect(svg.match(/<rect [^>]*rx="3"/g)).toHaveLength(2);
  });
  it('has long names on two lines, and a legend for two series', () => {
    const one = chartDrawing({ says: null, about: 'Cost <now>', bars: null }, six, [{ name: 'Cost', values: [1, 2, null, 4, 5, 6] }], 'column').svg;
    expect(one).toContain('Cost &lt;now&gt;');
    expect(one).toContain('>Motor test rig<');
    expect(one).toContain('>number four<');
    const two = chartDrawing({ says: null, about: 'Both', bars: null }, ['a', 'b'], [{ name: 'Planned', values: [1, 2] }, { name: 'Spent', values: [2, 1] }], 'line').svg;
    expect(two).toContain('>Planned<');
    expect(two).toContain('>Spent<');
  });
});
