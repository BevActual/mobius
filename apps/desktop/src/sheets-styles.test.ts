import { describe, expect, it } from 'vitest';
import { allHave, cellLook, restyle } from './sheets-styles';

describe('cell styles', () => {
  const g = { r0: 0, c0: 0, r1: 1, c1: 1 };
  it('turns bold on for the whole range unless all of it is bold, and off when it is', () => {
    const one = { A1: { b: true } };
    const on = restyle(one, g, { toggle: 'b' })!;
    expect(on).toEqual({ A1: { b: true }, B1: { b: true }, A2: { b: true }, B2: { b: true } });
    expect(allHave(on, g, 'b')).toBe(true);
    expect(restyle(on, g, { toggle: 'b' })).toEqual({});
  });
  it('sets and takes off colours and alignment, and clear makes cells plain', () => {
    const s = restyle({ A1: { i: true } }, { r0: 0, c0: 0, r1: 0, c1: 0 }, { fill: 'yellow' })!;
    expect(s).toEqual({ A1: { i: true, fill: 'yellow' } });
    expect(restyle(s, { r0: 0, c0: 0, r1: 0, c1: 0 }, { fill: null })).toEqual({ A1: { i: true } });
    expect(restyle(s, { r0: 0, c0: 0, r1: 0, c1: 1 }, { align: 'center' })).toEqual({ A1: { i: true, fill: 'yellow', align: 'center' }, B1: { align: 'center' } });
    expect(restyle(s, g, { clear: true })).toEqual({});
  });
  it('refuses a range too big to style, and gives a styled cell its look', () => {
    expect(restyle({}, { r0: 0, c0: 0, r1: 9999, c1: 2 }, { toggle: 'b' })).toBeNull();
    const look = cellLook({ b: true, fill: 'yellow', ink: 'red', align: 'right' });
    expect(look.attrs).toMatchObject({ 'data-b': true, 'data-fill': true, 'data-ink': true, 'data-align': 'right' });
    expect(look.vars['--cell-ink']).toBe('var(--red)');
    expect(cellLook(undefined)).toEqual({ vars: {}, attrs: {} });
  });
});
