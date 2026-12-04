import { describe, expect, it } from 'vitest';
import { addPage, deletePage, moveToPage, pageOf, pagesOf, parseDesign, writeDesign, type DesignDoc } from './design-format';

const read = (o: unknown): DesignDoc => { const r = parseDesign(JSON.stringify(o)); if (!('doc' in r)) throw new Error(r.error); return r.doc; };

describe('pages', () => {
  it('has one page until more are made, and frames with no page are on the first', () => {
    const d = read({ version: 1, frames: [{ id: 'f1' }] });
    expect(pagesOf(d)).toEqual([{ id: 'p1', name: 'Page 1' }]);
    expect(d.pages).toBeUndefined();
    const p2 = addPage(d);
    expect(pagesOf(d).map((p) => p.name)).toEqual(['Page 1', 'Page 2']);
    expect(pageOf(d, d.frames[0]!)).toBe('p1');
    moveToPage(d, 'f1', p2);
    expect(d.frames[0]!.page).toBe('p2');
    moveToPage(d, 'f1', 'p1');
    expect(d.frames[0]!.page).toBeUndefined();
  });

  it('reads pages, dropping a frame’s page that is the first or not there', () => {
    const d = read({ version: 1, pages: [{ id: 'a', name: 'Screens' }, { id: 'b' }, { id: 'a', name: 'Again' }], frames: [{ id: 'f1', page: 'b' }, { id: 'f2', page: 'a' }, { id: 'f3', page: 'zz' }] });
    expect(d.pages).toEqual([{ id: 'a', name: 'Screens' }, { id: 'b', name: 'Page 2' }]);
    expect(d.frames.map((f) => f.page)).toEqual(['b', undefined, undefined]);
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });

  it('deleting a page deletes its frames; the last page stays', () => {
    const d = read({ version: 1, pages: [{ id: 'a', name: 'One' }, { id: 'b', name: 'Two' }], frames: [{ id: 'f1' }, { id: 'f2', page: 'b' }] });
    expect(deletePage(d, 'a')).toBe(true);
    expect(d.frames.map((f) => [f.id, f.page])).toEqual([['f2', undefined]]);
    expect(d.pages).toEqual([{ id: 'b', name: 'Two' }]);
    expect(deletePage(d, 'b')).toBe(false);
  });
});

describe('prototype links', () => {
  it('keeps a layer’s link to a frame, or back', () => {
    const d = read({ version: 1, frames: [{ id: 'f1', children: [{ id: 'a', type: 'rect', link: 'f2' }, { id: 'b', type: 'text', link: 'back' }, { id: 'c', type: 'rect', link: 7 }] }, { id: 'f2' }] });
    expect(d.frames[0]!.children.map((n) => n.link)).toEqual(['f2', 'back', undefined]);
    expect(read(JSON.parse(writeDesign(d)))).toEqual(d);
  });
});
