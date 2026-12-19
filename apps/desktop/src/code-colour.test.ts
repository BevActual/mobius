import { describe, expect, it } from 'vitest';
import { coloursIn, hexOf, pickedText, showsColours } from './code-colour';

describe('colours in style sheets', () => {
  it('finds hex and rgb colours, not ids or longer hex words', () => {
    const found = coloursIn('a { color: #F80; background: rgba(0, 128, 255, 0.5); border: 1px solid #12345678; } #main-1 #abcdefg');
    expect(found.map((c) => c.text)).toEqual(['#F80', 'rgba(0, 128, 255, 0.5)', '#12345678']);
    expect(found[0]).toMatchObject({ from: 11, to: 15, hex: '#ff8800', alpha: '' });
    expect(found[1]).toMatchObject({ hex: '#0080ff', alpha: '80' });
    expect(found[2]).toMatchObject({ hex: '#123456', alpha: '78' });
  });
  it('reads modern rgb and percentages', () => {
    expect(hexOf('rgb(100% 0% 0% / 50%)')).toEqual({ hex: '#ff0000', alpha: '80' });
    expect(hexOf('#12')).toBeNull();
  });
  it('writes the pick as hex, keeping the alpha', () => {
    const [c] = coloursIn('x: rgba(0,0,0,.25)');
    expect(pickedText(c!, '#AABBCC')).toBe('#aabbcc40');
    expect(showsColours('src/site.css')).toBe(true);
    expect(showsColours('src/app.ts')).toBe(false);
  });
});
