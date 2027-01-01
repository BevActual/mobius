import { describe, expect, it } from 'vitest';
import { blankSlide, type Box } from './slides-format';
import { boxParcel, slideParcel } from './slides-out';

const place = { x: 0, y: 0, w: 50, h: 50 };
const table: Box = { ...place, kind: 'table', table: { header: true, rows: [['Day', '**Sold**'], ['Mon', '12']] } };
const from = { title: 'Plan', path: 'slides/Work/Plan.md' };

describe('what a slide gives another app', () => {
  it('gives its words as lines, named after it, without their marks', () => {
    const slide = { ...blankSlide(), title: 'Next', bullets: ['**Ship** it', 'Rest'], boxes: [table, { ...place, kind: 'text' as const, text: 'And eat' }] };
    expect(slideParcel(slide, from)).toEqual({ from: { ...from, title: 'Next' }, lines: ['Ship it', 'Rest', 'And eat'] });
  });
  it('gives its table when it says nothing else, and nothing when it is empty', async () => {
    expect((await slideParcel({ ...blankSlide(), boxes: [table] }, from)!.table!())).toEqual({ rows: [['Day', 'Sold'], ['Mon', '12']], header: true, right: [false, true] });
    expect(slideParcel(blankSlide(), from)).toBeNull();
  });
  it("gives a chart's numbers as a table", async () => {
    const chart: Box = { ...place, kind: 'chart', chart: { type: 'bar', labels: ['Q1', 'Q2'], series: [{ name: 'Sales', values: [3, null] }] } as never };
    expect((await boxParcel(chart, from)!.table!()).rows).toEqual([['', 'Sales'], ['Q1', '3'], ['Q2', '']]);
  });
});
