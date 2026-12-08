import { describe, expect, it } from 'vitest';
import { addPage, linkFrame, newPublication, parsePublication, removeItems, removePage, spreads, textArea, threadOf, unlinkFrame, writePublication, type Publication } from './publish-format';

const read = (text: string): Publication => { const p = parsePublication(text); if (!('pub' in p)) throw new Error(p.problem); return p.pub; };

describe('a publication', () => {
  it('reads what the starter writes, and writes it back the same', () => {
    const pub = newPublication('a5', 2, true);
    expect(pub.page).toMatchObject({ w: 148, h: 210, facing: true });
    expect(threadOf(pub, 's1').map((t) => t.page)).toEqual([0, 1]);
    const text = writePublication(pub);
    expect(writePublication(read(text))).toBe(text);
    expect(text.split('\n').filter((l) => l.includes('"kind"'))).toHaveLength(2);
  });

  it('makes anything out of range safe and drops what it does not know', () => {
    const pub = read(JSON.stringify({ page: { w: 5, h: 99999, margins: { top: -4 } }, pages: [{ master: 'nope', items: [
      { id: 't1', kind: 'text', story: 'a', x: 1, y: 1, w: 50, h: 50, columns: 9 },
      { id: 't1', kind: 'text', x: 0, y: 0, w: 1, h: 1 },
      { id: 'x', kind: 'video', x: 0, y: 0, w: 1, h: 1 },
      { id: 's1', kind: 'shape', x: 0, y: 0, w: 10, h: 10, fill: 'red', stroke: '#ABCDEF' },
    ] }], stories: {} }));
    expect(pub.page.w).toBe(50);
    expect(pub.page.h).toBe(1000);
    expect(pub.page.margins.top).toBe(0);
    expect(pub.pages[0]!.master).toBeUndefined();
    expect(pub.pages[0]!.items.map((i) => i.id)).toEqual(['t1', 's1']);
    expect(pub.pages[0]!.items[0]!.columns).toBe(4);
    expect(pub.pages[0]!.items[1]).toMatchObject({ stroke: '#abcdef', weight: 1 });
    expect(pub.pages[0]!.items[1]!.fill).toBeUndefined();
    expect(pub.stories).toEqual({ a: '' });
    expect('problem' in parsePublication('not json')).toBe(true);
  });

  it('carries a story on through frames in page order, and adds pages for it', () => {
    const pub = newPublication('a4', 1, false);
    pub.stories.s1 = 'Words';
    const at = addPage(pub, 0, 's1');
    expect(at).toBe(1);
    expect(threadOf(pub, 's1').map((t) => t.item.id)).toEqual(['t1', 't2']);
    expect(pub.pages[1]!.items[0]).toMatchObject(textArea(pub.page, 1));
    unlinkFrame(pub, 't2');
    expect(threadOf(pub, 's1')).toHaveLength(1);
    const own = pub.pages[1]!.items[0]!.story!;
    expect(linkFrame(pub, 't2', 's1')).toBe('linked');
    expect(own in pub.stories).toBe(false);
    pub.pages[1]!.items.push({ id: 't9', kind: 'text', story: 'other', x: 0, y: 0, w: 10, h: 10 });
    pub.stories.other = 'Mine';
    expect(linkFrame(pub, 't9', 's1')).toBe('has words');
    removeItems(pub, new Set(['t9']));
    expect('other' in pub.stories).toBe(false);
    removePage(pub, 1);
    expect(pub.pages).toHaveLength(1);
    expect(pub.stories.s1).toBe('Words');
  });

  it('puts facing pages in spreads with the first on its own, and the inside margin by the spine', () => {
    expect(spreads(5, true)).toEqual([[0], [1, 2], [3, 4]]);
    expect(spreads(2, false)).toEqual([[0], [1]]);
    const pub = newPublication('a4', 2, true);
    expect(textArea(pub.page, 0).x).toBe(pub.page.margins.inside);
    expect(textArea(pub.page, 1).x).toBe(pub.page.margins.outside);
  });
});
