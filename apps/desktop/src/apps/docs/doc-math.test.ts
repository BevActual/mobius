import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';
import { ownMarked } from '../../common/library/note-files';
import { BLOCK_MATH, INLINE_MATH, mathMarkup } from '../../common/pages/math';
import { MathBlock, MathInline } from './doc-math';

const extensions = [StarterKit, MathInline, MathBlock];
getSchema(extensions);
const markdown = new MarkdownManager({ marked: ownMarked(), extensions });
const roundTrip = (md: string) => markdown.serialize(markdown.parse(md)).trim();
const types = (md: string) => (markdown.parse(md).content ?? []).map((n) => n.type);
const inline = (md: string) => (markdown.parse(md).content?.[0]?.content ?? []).map((n) => (n.type === 'mathInline' ? `math:${String(n.attrs?.tex)}` : n.text));

describe('equations in Docs', () => {
  it('reads $…$ in a line as an equation and writes it back the same', () => {
    expect(inline('Area is $\\pi r^2$ here.')).toEqual(['Area is ', 'math:\\pi r^2', ' here.']);
    expect(roundTrip('Area is $\\pi r^2$ here.')).toBe('Area is $\\pi r^2$ here.');
  });

  it('leaves money and lone dollar signs as words', () => {
    expect(inline('It costs $5 and $6 today.')).toEqual(['It costs $5 and $6 today.']);
    expect(inline('Only $ 5 $ left')).toEqual(['Only $ 5 $ left']);
    expect(INLINE_MATH.exec('$x$5')).toBeNull();
    expect(INLINE_MATH.exec('$$x$$')).toBeNull();
  });

  it('reads $$ … $$ on lines of their own as an equation of its own, and writes it back', () => {
    expect(types('Before.\n\n$$\n\\int_0^1 x^2\\,dx\n$$\n\nAfter.')).toEqual(['paragraph', 'mathBlock', 'paragraph']);
    expect(roundTrip('Before.\n\n$$\n\\int_0^1 x^2\\,dx\n$$\n\nAfter.')).toBe('Before.\n\n$$\n\\int_0^1 x^2\\,dx\n$$\n\nAfter.');
    expect(BLOCK_MATH.exec('$$e=mc^2$$\n')?.[1]).toBe('e=mc^2');
  });

  it('draws LaTeX as MathML, and says what is wrong rather than failing', async () => {
    expect(await mathMarkup('x^2', false)).toContain('<math');
    expect(await mathMarkup('\\frac{1}{2}', true)).toContain('display="block"');
    const bad = await mathMarkup('\\frac{1}{', false);
    expect(bad).toContain('frac');
  });
});
