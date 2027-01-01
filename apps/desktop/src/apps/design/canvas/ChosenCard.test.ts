import { describe, expect, it } from 'vitest';
import type { DesignFrame, DesignNode } from '../design-format';
import { zoomClear } from '../design-view';
import { chosenPrompt, cornerWords, shadowKind, sliderTop } from './ChosenCard';

describe('the card beside what is chosen', () => {
  it('gives a slider room to grow, in round numbers', () => {
    expect([sliderTop(1), sliderTop(52), sliderTop(250), sliderTop(760)]).toEqual([100, 120, 500, 1600]);
  });
  it('says corners in words at either end', () => {
    expect([cornerWords(0, 52), cornerWords(12, 52), cornerWords(26, 52)]).toEqual(['Square', '12', 'Round']);
  });
  it('knows its own shadows from any other', () => {
    expect(shadowKind([])).toBe('none');
    expect(shadowKind([{ x: 0, y: 4, blur: 12, spread: 0, color: '#00000040' }])).toBe('soft');
    expect(shadowKind([{ x: 0, y: 4, blur: 12, spread: 0, color: '#00000040', inner: true }])).toBe('own');
  });
  it('tells Mobius which layer is meant', () => {
    const frame = { id: 'f1', name: 'Home' } as DesignFrame;
    expect(chosenPrompt('Make it calmer', frame, { id: 'n1', name: 'Button' } as DesignNode)).toContain('the layer "Button" (id n1) in the frame "Home" (id f1)');
    expect(chosenPrompt('Make it calmer', frame, null)).toContain('the frame "Home" (id f1)');
  });
});

describe('fitting the page clear of what stands over it', () => {
  const ends = (box: { x: number; y: number; w: number; h: number }, w: number, h: number) => { const v = zoomClear(box, w, h); return { right: v.pan.x + (box.x + box.w) * v.zoom, bottom: v.pan.y + (box.y + box.h) * v.zoom }; };
  it('leaves the foot and the card’s side free in a wide window', () => {
    const at = ends({ x: 0, y: 0, w: 1250, h: 760 }, 1440, 844);
    expect(at.right).toBeLessThanOrEqual(1440 - 344 + 4);
    expect(at.bottom).toBeLessThanOrEqual(844 - 76);
  });
  it('uses the whole width where there is no room for both', () => {
    expect(ends({ x: 0, y: 0, w: 1250, h: 400 }, 720, 640).right).toBeGreaterThan(600);
  });
});
