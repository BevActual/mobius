import { describe, expect, it } from 'vitest';
import { allChecks, cellLook, choicesFrom, choicesIn, isTicked, restyle } from './sheets-styles';

const all = { r0: 0, c0: 0, r1: 1, c1: 0 };

describe('dropdowns and checkboxes', () => {
  it('reads choices a line each, trimmed and once', () => {
    expect(choicesFrom(' To do\n\nDoing\r\nTo do\nDone ')).toEqual(['To do', 'Doing', 'Done']);
    expect(choicesFrom(Array.from({ length: 70 }, (_, i) => `c${i}`).join('\n'))).toHaveLength(50);
  });
  it('begins a dropdown with the different values in the cells', () => {
    expect(choicesIn([['Booked', 'x'], ['', 'y'], ['Waiting'], ['Booked']], { r0: 0, c0: 0, r1: 3, c1: 0 })).toEqual(['Booked', 'Waiting']);
  });
  it('sets one or the other on a range, and takes it away', () => {
    const picked = restyle({ A1: { b: true } }, all, { pick: ['Yes', 'No'] })!;
    expect(picked).toEqual({ A1: { b: true, pick: ['Yes', 'No'] }, A2: { pick: ['Yes', 'No'] } });
    const checked = restyle(picked, all, { check: true })!;
    expect(checked).toEqual({ A1: { b: true, check: true }, A2: { check: true } });
    expect(allChecks(checked, all)).toBe(true);
    expect(restyle(checked, all, { check: false })).toEqual({ A1: { b: true } });
    expect(restyle(picked, all, { pick: null })).toEqual({ A1: { b: true } });
    expect(cellLook({ pick: ['a'] }).attrs['data-pick']).toBe(true);
  });
  it('ticks TRUE and what reads as yes', () => {
    expect(['TRUE', 'true', 'yes', '1', 'x'].every(isTicked)).toBe(true);
    expect(['FALSE', '', 'no', '0'].some(isTicked)).toBe(false);
  });
});
