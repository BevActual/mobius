import { describe, expect, it } from 'vitest';
import { fontOf, layoutText, readTextSpec, type TextSpec } from './paint-text';

const spec = (o: Partial<TextSpec> = {}): TextSpec => ({ text: 'Hi\nthere', font: 'sans', size: 20, color: '#112233', bold: false, italic: false, align: 'left', x: 100, y: 50, ...o });
const measure = (l: string) => l.length * 10;

describe('text layers', () => {
  it('lays lines out from the top, one line height apart', () => {
    const { lines, box } = layoutText(spec(), measure);
    expect(lines.map((l) => [l.text, l.x, l.y])).toEqual([['Hi', 100, 50], ['there', 100, 75]]);
    expect(box).toEqual({ x: 100, y: 50, w: 50, h: 50 });
  });
  it('centres and right-aligns round the point', () => {
    const c = layoutText(spec({ align: 'center' }), measure);
    expect(c.box.x).toBe(75);
    expect(c.lines[0]!.x).toBe(90);
    const r = layoutText(spec({ align: 'right' }), measure);
    expect(r.box.x).toBe(50);
    expect(r.lines[0]!.x).toBe(80);
  });
  it('keeps a box for empty text, for the caret', () => {
    const { lines, box } = layoutText(spec({ text: '' }), measure);
    expect(lines).toHaveLength(1);
    expect(box.w).toBe(10);
    expect(box.h).toBe(25);
  });
  it('reads a spec from a file, checking each part', () => {
    expect(readTextSpec(JSON.stringify(spec({ bold: true })))).toEqual(spec({ bold: true }));
    const odd = readTextSpec({ text: 'x', font: 'comic', size: 99999, color: 'red', align: 'up' })!;
    expect([odd.font, odd.size, odd.color, odd.align]).toEqual(['sans', 800, '#1f2430', 'left']);
    expect(readTextSpec('{nope')).toBeNull();
    expect(readTextSpec({ size: 3 })).toBeNull();
  });
  it('names the font for the canvas', () => {
    expect(fontOf(spec({ bold: true, italic: true }), 2)).toMatch(/^italic 700 40px "Inter Variable"/);
  });
});
