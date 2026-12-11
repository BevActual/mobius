import { describe, expect, it } from 'vitest';
import { lookFromStyle, styleOf } from './doc-look';

describe("words' own look", () => {
  it('reads a span style Docs or docx.rs wrote, and writes it back the same', () => {
    const style = 'color:#1f4e79; font-family:Georgia; font-size:14pt';
    expect(lookFromStyle(style)).toEqual({ color: '#1f4e79', font: 'Georgia', size: 14 });
    expect(styleOf(lookFromStyle(style))).toBe(style);
    expect(styleOf({ font: 'Courier New', size: 10.5 })).toBe('font-family:Courier New; font-size:10.5pt');
  });

  it('keeps only what is safe: a known font, a six-digit colour, a size from 4 to 96 points', () => {
    expect(lookFromStyle("color: #00FF00; font-family: 'Comic Sans'; font-size: 300pt; background: url(x)")).toEqual({ color: '#00ff00' });
    expect(lookFromStyle('color:red; font-size:12px')).toEqual({});
    expect(styleOf({})).toBe('');
  });
});
