import { describe, expect, it } from 'vitest';
import { hasFormatting, makeLink, toggleList, toggleMark } from './mail-format';

describe('formatting while writing mail', () => {
  it('bolds and unbolds the selection, or leaves the caret between the marks', () => {
    expect(toggleMark('bring wine', 6, 10, '**')).toEqual({ text: 'bring **wine**', start: 8, end: 12 });
    expect(toggleMark('bring **wine**', 8, 12, '**')).toEqual({ text: 'bring wine', start: 6, end: 10 });
    expect(toggleMark('bring **wine**', 6, 14, '**')).toEqual({ text: 'bring wine', start: 6, end: 10 });
    expect(toggleMark('ab', 1, 1, '*')).toEqual({ text: 'a**b', start: 2, end: 2 });
  });
  it('does not take italic for half of bold', () => {
    expect(toggleMark('**wine**', 2, 6, '*').text).toBe('***wine***');
  });
  it('makes links with the address ready to type', () => {
    const e = makeLink('see the menu', 8, 12);
    expect(e.text).toBe('see the [menu](https://)');
    expect(e.text.slice(e.start, e.end)).toBe('https://');
    expect(makeLink('https://x.example', 0, 17).text).toBe('[https://x.example](https://x.example)');
  });
  it('turns lines into a list and back', () => {
    const e = toggleList('red\nwhite\n\nrosé', 0, 15, false);
    expect(e.text).toBe('- red\n- white\n\n- rosé');
    expect(toggleList(e.text, 0, e.text.length, false).text).toBe('red\nwhite\n\nrosé');
    expect(toggleList('Hi\nred\nwhite', 4, 6, true).text).toBe('Hi\n1. red\nwhite');
    expect(toggleList('- red\n- white', 0, 12, true).text).toBe('1. red\n2. white');
  });
  it('knows when the message goes out formatted', () => {
    expect(hasFormatting('Thursday works.\n\n> quoted')).toBe(false);
    expect(hasFormatting('2 * 3 = 6')).toBe(false);
    expect(hasFormatting('bring **wine**')).toBe(true);
    expect(hasFormatting('- red\n- white')).toBe(true);
    expect(hasFormatting('see [menu](https://x.example)')).toBe(true);
  });
});
