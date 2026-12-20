import { describe, expect, it } from 'vitest';
import { boxesMeet, splitTitle, tipPlace } from './Tooltip';

describe('tooltip titles', () => {
  it('draws a shortcut in brackets as key caps after the name', () => {
    expect(splitTitle('Undo (Ctrl+Z)')).toEqual({ name: 'Undo', keys: [['Ctrl', 'Z']] });
    expect(splitTitle('Create component (Ctrl+Alt+K)')).toEqual({ name: 'Create component', keys: [['Ctrl', 'Alt', 'K']] });
    expect(splitTitle('Previous photo (←)')).toEqual({ name: 'Previous photo', keys: [['←']] });
    expect(splitTitle('Back (Alt+Left)')).toEqual({ name: 'Back', keys: [['Alt', 'Left']] });
    expect(splitTitle('Close (Esc)')).toEqual({ name: 'Close', keys: [['Esc']] });
    expect(splitTitle('Settings (Ctrl+,)')).toEqual({ name: 'Settings', keys: [['Ctrl', ',']] });
  });
  it('reads several shortcuts for one action, and the plus key itself', () => {
    expect(splitTitle('Zoom (− and +)')).toEqual({ name: 'Zoom', keys: [['−'], ['+']] });
    expect(splitTitle('Zoom in (Ctrl+=)')).toEqual({ name: 'Zoom in', keys: [['Ctrl', '=']] });
  });
  it('keeps a bracket that is not a shortcut as part of the name', () => {
    expect(splitTitle('Forget this line (you can undo it)')).toEqual({ name: 'Forget this line (you can undo it)', keys: [] });
    expect(splitTitle('Hide Mobius')).toEqual({ name: 'Hide Mobius', keys: [] });
  });
});

describe('tooltip placement', () => {
  const box = { left: 100, right: 300, top: 50, bottom: 80 };
  it('centres a tip under its element, or above it near the foot of the window', () => {
    expect(tipPlace(box, 900)).toEqual({ x: 200, y: 86, below: true });
    expect(tipPlace(box, 100)).toEqual({ x: 200, y: 44, below: false });
  });
  it('shows a data-tip-at="pointer" tip above the pointer, kept within its element', () => {
    expect(tipPlace(box, 900, 140)).toEqual({ x: 140, y: 44, below: false });
    expect(tipPlace(box, 900, 20)).toEqual({ x: 100, y: 44, below: false });
    expect(tipPlace(box, 900, 500)).toEqual({ x: 300, y: 44, below: false });
  });
});

describe('a tip over a web page', () => {
  it('counts as over the page when the boxes overlap at all, not when they only touch', () => {
    const page = { left: 0, right: 800, top: 100, bottom: 600 };
    expect(boxesMeet({ left: 10, right: 90, top: 96, bottom: 120 }, page)).toBe(true);
    expect(boxesMeet({ left: 10, right: 90, top: 70, bottom: 100 }, page)).toBe(false);
    expect(boxesMeet({ left: 10, right: 90, top: 70, bottom: 100.5 }, page)).toBe(true);
    expect(boxesMeet({ left: 801, right: 900, top: 200, bottom: 220 }, page)).toBe(false);
  });
});
