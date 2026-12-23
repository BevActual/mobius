import { describe, expect, it } from 'vitest';
import { blankSlide, defaultTheme } from './slides-format';
import { darker, pptxDeck, readBackground } from './slides-pptx';

describe('a deck for PowerPoint', () => {
  it('works out each slide’s colors from the theme, sends charts with their numbers, and says where the picture goes', () => {
    const chart = { type: 'column' as const, labels: ['Q1'], series: [{ name: 'Sales', values: [3] }] };
    const slides = [
      { ...blankSlide(), style: 'accent' as const, title: 'Hello', notes: 'Say hi' },
      { ...blankSlide(), picture: 'Deck files/a.png', boxes: [{ kind: 'chart' as const, x: 1, y: 2, w: 3, h: 4, chart }] },
      { ...blankSlide(), style: 'dark' as const, title: 'Pic', picture: 'Deck files/b.png', skip: true },
    ];
    const out = pptxDeck(slides, { ...defaultTheme(), heading: 'serif' }, 'Offsite');
    expect(out.slides[0]).toMatchObject({ bg: { from: '#5856d6', to: '#2c2a6e', angle: 160 }, ink: '#ffffff', heading: 'Georgia', body: 'Arial', notes: 'Say hi', fit: '' });
    expect(out.slides[1]!.fit).toBe('full');
    expect(out.slides[1]!.boxes).toEqual([{ kind: 'chart', x: 1, y: 2, w: 3, h: 4, chart }]);
    expect(out.slides[2]).toMatchObject({ bg: { from: '#1d1a2e' }, fit: 'side', skip: true });
    const own = pptxDeck([{ ...blankSlide(), style: 'accent' }], { ...defaultTheme(), accent: '#ffcc00' }, 'x');
    expect(own.slides[0]).toMatchObject({ bg: { from: '#ffcc00', to: darker('#ffcc00', 0.55) }, ink: '#111111' });
  });
  it('puts a title at the top when a chart would lie on it, and leaves it in the middle beside one', () => {
    const over = { kind: 'chart' as const, x: 20, y: 22, w: 60, h: 64 };
    const top = (s: object) => pptxDeck([{ ...blankSlide(), title: 'Sales', ...s }], defaultTheme(), 'x').slides[0]!.top;
    expect(top({ boxes: [over] })).toBe(true);
    for (const s of [{ boxes: [{ ...over, x: 55, w: 40 }] }, { boxes: [{ ...over, y: 70, h: 20 }] }, { boxes: [{ ...over, kind: 'text' as const }] }, { boxes: [over], bullets: ['One'] }]) expect(top(s)).toBeUndefined();
  });
  it('sends a clip with its poster frame, or without one when none was drawn', () => {
    const v = { kind: 'video' as const, x: 1, y: 2, w: 3, h: 4, src: 'Deck files/a.mp4', loop: true };
    const out = pptxDeck([{ ...blankSlide(), boxes: [v, { ...v, src: 'Deck files/b.mp4' }] }], defaultTheme(), 'x', new Map([['0:0', 'PNG']]));
    expect(out.slides[0]!.boxes).toEqual([{ ...v, png: 'PNG' }, { ...v, src: 'Deck files/b.mp4' }]);
  });
  it('reads colors and gradients', () => {
    expect(readBackground('linear-gradient(160deg, #F2C29A, #8a6e8e)')).toEqual({ from: '#f2c29a', to: '#8a6e8e', angle: 160 });
    expect(readBackground('#fafafa')).toEqual({ from: '#fafafa' });
    expect(darker('#ff8000', 0.5)).toBe('#804000');
  });
});
