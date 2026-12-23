import { describe, expect, it } from 'vitest';
import type { SheetRule } from '@mobius/shared';
import { meets, paintCells, paintStyle, ruleText } from './sheets-rules';

const values = [
  ['Item', 'Cost', 'Note'],
  ['Hotel', '$4,480', 'booked'],
  ['Venue', '620', ''],
  ['Lunch', '320', 'Booked late'],
];
const rule = (r: Partial<SheetRule>): SheetRule => ({ id: 'r1', range: 'B2:B4', when: 'gt', value: '500', fill: 'red', ...r });

describe('sheet rules', () => {
  it('compares numbers as the cell shows them', () => {
    expect(meets(rule({}), '$4,480')).toBe(true);
    expect(meets(rule({}), '320')).toBe(false);
    expect(meets(rule({}), 'text')).toBe(false);
    expect(meets(rule({ when: 'between', value: '700', value2: '300' }), '620')).toBe(true);
    expect(meets(rule({ when: 'eq', value: 'BOOKED' }), 'booked')).toBe(true);
    expect(meets(rule({ when: 'eq', value: '620' }), '620.0')).toBe(true);
    expect(meets(rule({ when: 'neq', value: 'x' }), '')).toBe(false);
    expect(meets(rule({ when: 'contains', value: 'book' }), 'Booked late')).toBe(true);
    expect(meets(rule({ when: 'blank' }), ' ')).toBe(true);
    expect(meets(rule({ when: 'notBlank' }), 'a')).toBe(true);
  });

  it('paints matching cells, earlier rules first', () => {
    const got = paintCells([rule({}), rule({ id: 'r2', when: 'notBlank', fill: 'green', ink: 'ink' })], values);
    expect(got.get('1:1')).toMatchObject({ fill: 'red', rule: 'r1' });
    expect(got.get('2:1')).toMatchObject({ fill: 'red' });
    expect(got.get('3:1')).toMatchObject({ fill: 'green', ink: 'ink', rule: 'r2' });
    expect(got.has('0:1')).toBe(false);
  });

  it('shades a color scale from the smallest to the largest number', () => {
    const got = paintCells([rule({ when: 'scale', fill: 'green' })], values);
    expect(got.get('3:1')!.strength).toBeCloseTo(0.08);
    expect(got.get('1:1')!.strength).toBeCloseTo(0.58);
    expect(paintStyle(got.get('1:1')!)['--rule-fill']).toBe('color-mix(in srgb, var(--c-green) 58%, transparent)');
    expect(paintStyle({ fill: 'red', strength: 0.24, ink: 'ink', rule: 'r1' })['--rule-ink']).toBe('var(--ink)');
  });

  it('says a rule in a sentence', () => {
    expect(ruleText(rule({}))).toBe('B2:B4 greater than 500');
    expect(ruleText(rule({ when: 'contains', value: 'late' }))).toBe('B2:B4 text contains “late”');
    expect(ruleText(rule({ when: 'between', value: '1', value2: '5' }))).toBe('B2:B4 between 1 and 5');
    expect(ruleText(rule({ when: 'scale' }))).toBe('B2:B4 color scale');
  });

  it('compares days and times', () => {
    expect(meets({ when: 'lt', value: '2026-12-10' }, '12/6/2026')).toBe(true);
    expect(meets({ when: 'lt', value: '2026-12-10' }, '2027-01-02')).toBe(false);
    expect(meets({ when: 'between', value: '9:00', value2: '17:00' }, '4:30 PM')).toBe(true);
    expect(meets({ when: 'eq', value: '2026-12-06' }, '12/6/2026')).toBe(true);
    expect(meets({ when: 'gt', value: '2026-12-10' }, 'later')).toBe(false);
  });
});
