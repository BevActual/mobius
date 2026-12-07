import { describe, expect, it } from 'vitest';
import { blankSlide, defaultTheme } from './slides-format';
import { darker, pptxDeck, readBackground } from './slides-pptx';

describe('a deck for PowerPoint', () => {
  it('works out each slide’s colours from the theme, puts charts in as pictures, and says where the picture goes', () => {
    const chart = { type: 'column' as const, labels: ['Q1'], series: [{ name: 'Sales', values: [3] }] };
    const slides = [
      { ...blankSlide(), style: 'accent' as const, title: 'Hello', notes: 'Say hi' },
      { ...blankSlide(), picture: 'Deck files/a.png', boxes: [{ kind: 'chart' as const, x: 1, y: 2, w: 3, h: 4, chart }, { kind: 'chart' as const, x: 0, y: 0, w: 1, h: 1, chart }] },
      { ...blankSlide(), style: 'dark' as const, title: 'Pic', picture: 'Deck files/b.png', skip: true },
    ];
    const out = pptxDeck(slides, { ...defaultTheme(), heading: 'serif' }, 'Offsite', new Map([['1:0', 'PNG']]));
    expect(out.slides[0]).toMatchObject({ bg: { from: '#5856d6', to: '#2c2a6e', angle: 160 }, ink: '#ffffff', heading: 'Georgia', body: 'Arial', notes: 'Say hi', fit: '' });
    expect(out.slides[1]!.fit).toBe('full');
    expect(out.slides[1]!.boxes).toEqual([{ kind: 'chart', x: 1, y: 2, w: 3, h: 4, png: 'PNG' }]);
    expect(out.slides[2]).toMatchObject({ bg: { from: '#1d1a2e' }, fit: 'side', skip: true });
    const own = pptxDeck([{ ...blankSlide(), style: 'accent' }], { ...defaultTheme(), accent: '#ffcc00' }, 'x');
    expect(own.slides[0]).toMatchObject({ bg: { from: '#ffcc00', to: darker('#ffcc00', 0.55) }, ink: '#111111' });
  });
  it('sends a clip with its poster frame, or without one when none was drawn', () => {
    const v = { kind: 'video' as const, x: 1, y: 2, w: 3, h: 4, src: 'Deck files/a.mp4', loop: true };
    const out = pptxDeck([{ ...blankSlide(), boxes: [v, { ...v, src: 'Deck files/b.mp4' }] }], defaultTheme(), 'x', new Map([['0:0', 'PNG']]));
    expect(out.slides[0]!.boxes).toEqual([{ ...v, png: 'PNG' }, { ...v, src: 'Deck files/b.mp4' }]);
  });
  it('reads colours and gradients', () => {
    expect(readBackground('linear-gradient(160deg, #F2C29A, #8a6e8e)')).toEqual({ from: '#f2c29a', to: '#8a6e8e', angle: 160 });
    expect(readBackground('#fafafa')).toEqual({ from: '#fafafa' });
    expect(darker('#ff8000', 0.5)).toBe('#804000');
  });
});
