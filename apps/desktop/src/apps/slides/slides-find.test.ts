import { describe, expect, it } from 'vitest';
import { blankSlide } from './slides-format';
import { countOnSlide, replaceInSlides } from './slides-find';

const plan = { ...blankSlide(), title: 'Kestrel plan', bullets: ['Ship Kestrel', 'Rest'], notes: 'Say kestrel slowly' };
const numbers = {
  ...blankSlide(),
  boxes: [
    { kind: 'table' as const, x: 0, y: 0, w: 10, h: 10, table: { rows: [['Name', 'Cost'], ['Kestrel', '12']], header: true } },
    { kind: 'chart' as const, x: 0, y: 0, w: 10, h: 10, chart: { type: 'column' as const, labels: ['Kestrel'], series: [{ name: 'Kestrel', values: [1] }] } },
    { kind: 'text' as const, x: 0, y: 0, w: 10, h: 10, text: 'Kestrel' },
  ],
};
const other = { ...blankSlide(), title: 'Thanks' };

describe('find and replace in a deck', () => {
  it('counts words, notes, boxes, tables and charts', () => {
    expect([plan, numbers, other].map((s) => countOnSlide(s, 'kestrel', false))).toEqual([3, 4, 0]);
    expect(countOnSlide(plan, 'kestrel', true)).toBe(1);
    expect(countOnSlide(plan, '', false)).toBe(0);
  });
  it('replaces them all, and leaves slides without the word as they were', () => {
    const next = replaceInSlides([plan, numbers, other], 'kestrel', 'Falcon', false);
    expect(next[0]).toMatchObject({ title: 'Falcon plan', bullets: ['Ship Falcon', 'Rest'], notes: 'Say Falcon slowly' });
    expect(next[1]!.boxes[0]!.table!.rows[1]).toEqual(['Falcon', '12']);
    expect(next[1]!.boxes[1]!.chart).toMatchObject({ labels: ['Falcon'], series: [{ name: 'Falcon', values: [1] }] });
    expect(next[1]!.boxes[2]!.text).toBe('Falcon');
    expect(next[2]).toBe(other);
  });
});
