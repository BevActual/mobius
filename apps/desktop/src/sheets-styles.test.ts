import { describe, expect, it } from 'vitest';
import { allHave, allOpen, cellLook, nextOpen, restyle, tableStyles } from './sheets-styles';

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
    expect(cellLook(undefined)).toEqual({ vars: {}, attrs: {}, shadows: [] });
  });
  it('draws borders as Excel does: outside, all, top, bottom, and none', () => {
    const g3 = { r0: 0, c0: 0, r1: 1, c1: 2 };
    expect(restyle({}, g3, { border: 'outside' })).toEqual({ A1: { border: 'tl' }, B1: { border: 't' }, C1: { border: 'tr' }, A2: { border: 'bl' }, B2: { border: 'b' }, C2: { border: 'rb' } });
    expect(restyle({}, g, { border: 'all' })).toEqual({ A1: { border: 'trbl' }, B1: { border: 'trbl' }, A2: { border: 'trbl' }, B2: { border: 'trbl' } });
    // Lines add to what a cell has; None takes them all off and keeps the rest of the style.
    const under = restyle({ A1: { b: true, border: 't' } }, { r0: 0, c0: 0, r1: 0, c1: 1 }, { border: 'bottom' })!;
    expect(under).toEqual({ A1: { b: true, border: 'tb' }, B1: { border: 'b' } });
    expect(restyle(under, { r0: 0, c0: 0, r1: 0, c1: 1 }, { border: 'none' })).toEqual({ A1: { b: true } });
    expect(cellLook({ border: 'tb' }).shadows).toEqual(['inset 0 1px 0 var(--ink)', 'inset 0 -1px 0 var(--ink)']);
  });
});

describe('Format as table', () => {
  it('puts the header in the colour, bands every other row and lines the ends, keeping other styles', () => {
    const g = { r0: 0, c0: 0, r1: 3, c1: 1 };
    const t = tableStyles({ A2: { i: true, fill: 'red', border: 'tl' } }, g, 'blue')!;
    expect(t.A1).toEqual({ b: true, fill: 'blue', border: 'b' });
    expect(t.A2).toEqual({ i: true, border: 'l' });
    expect(t.B3).toEqual({ fill: 'stone' });
    expect(t.B4).toEqual({ border: 'b' });
    // Another colour restyles it.
    expect(tableStyles(t, g, 'green')!.A1).toEqual({ b: true, fill: 'green', border: 'b' });
    expect(tableStyles({}, { r0: 0, c0: 0, r1: 0, c1: 3 }, 'blue')).toBeNull();
  });
  it('leaves cells open on a protected sheet, and goes from one to the next', () => {
    const g = { r0: 0, c0: 0, r1: 1, c1: 1 };
    const open = restyle({ A1: { b: true } }, g, { open: true })!;
    expect(open.A1).toEqual({ b: true, open: true });
    expect(allOpen(open, g)).toBe(true);
    expect(restyle(open, g, { open: false })).toEqual({ A1: { b: true } });
    const some = { B2: { open: true }, A10: { open: true }, D2: { open: true }, C3: { b: true } };
    expect(nextOpen(some, { r: 1, c: 1 })).toEqual({ r: 1, c: 3 });
    expect(nextOpen(some, { r: 1, c: 3 })).toEqual({ r: 9, c: 0 });
    expect(nextOpen(some, { r: 9, c: 0 })).toEqual({ r: 1, c: 1 });
    expect(nextOpen(some, { r: 1, c: 1 }, true)).toEqual({ r: 9, c: 0 });
    expect(nextOpen({ C3: { b: true } }, { r: 0, c: 0 })).toBeNull();
  });
});
