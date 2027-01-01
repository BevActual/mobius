import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Schema } from '@tiptap/pm/model';
import { keepStop, stopIn, stopOf } from './where-stopped';

const schema = new Schema({ nodes: { doc: { content: 'block+' }, heading: { group: 'block', content: 'text*' }, paragraph: { group: 'block', content: 'text*' }, text: {} } });
const block = (type: 'heading' | 'paragraph', text: string) => schema.node(type, null, text ? [schema.text(text)] : []);
const LONG = 'We charge a flat fee for the first ten people.';
const doc = schema.node('doc', null, [block('heading', 'Plan'), block('paragraph', 'A start.'), block('heading', 'Pricing'), block('paragraph', LONG), block('paragraph', '')]);
/** Just after `words` in the page. */
const after = (words: string): number => { let at = -1; doc.descendants((n, pos) => { const i = n.isText ? n.text!.indexOf(words) : -1; if (i >= 0) at = pos + i + words.length; }); return at; };

describe('where you stopped in a page', () => {
  it('is its heading and the last words before the cursor', () => {
    expect(stopIn(doc, after('the first ten'), true)).toEqual({ words: 'Pricing: … a flat fee for the first ten', part: 'Pricing' });
    expect(stopIn(doc, after('We charge a'), true)).toEqual({ words: 'Pricing: We charge a', part: 'Pricing' });
    expect(stopIn(doc, after('A start.'), true)).toEqual({ words: 'A start.' });
  });
  it('is the heading alone when read, in the heading itself, or on an empty line', () => {
    expect(stopIn(doc, after('the first ten'), false)).toEqual({ words: 'Pricing', part: 'Pricing' });
    expect(stopIn(doc, after('Pric'), true)).toEqual({ words: 'Pricing', part: 'Pricing' });
    expect(stopIn(doc, doc.content.size - 1, true)).toEqual({ words: 'Pricing', part: 'Pricing' });
  });
  it('is nothing at the page’s own name, or when only read above the first heading', () => {
    expect(stopIn(doc, after('Pla'), true)).toBeNull();
    expect(stopIn(doc, after('A start'), false)).toBeNull();
  });
  describe('kept by file', () => {
    beforeEach(() => { const held = new Map<string, string>(); vi.stubGlobal('window', { localStorage: { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => held.set(k, v) } }); });
    afterEach(() => vi.unstubAllGlobals());
    it('says the last one, and nothing once back at the start', () => {
      keepStop('docs/A.md', 'Pricing');
      keepStop('docs/B.md', 'Costs');
      keepStop('docs/A.md', 'Dates');
      expect([stopOf('docs/A.md'), stopOf('docs/B.md'), stopOf('docs/C.md'), stopOf(null)]).toEqual([{ words: 'Dates' }, { words: 'Costs' }, null, null]);
      keepStop('slides/D.md', { words: 'Slide 3 of 4', part: '2' });
      expect(stopOf('slides/D.md')).toEqual({ words: 'Slide 3 of 4', part: '2' });
      keepStop('docs/A.md', null);
      expect(stopOf('docs/A.md')).toBeNull();
    });
  });
});
