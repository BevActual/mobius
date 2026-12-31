import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STYLES, addMaster, addPage, baselineStep, findItem, freshId, linkFrame, masterItemsOn, newPublication, parsePublication, removeItems, removeMaster, removePage,
  setStyle, spreads, styleVars, stylesOf, textArea, threadOf, unlinkFrame, writePublication, type Publication,
} from './publish-format';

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

  it('keeps masters: lettered, mirrored on left-hand pages, found and taken away', () => {
    const pub = newPublication('a4', 3, true);
    const a = addMaster(pub);
    expect(a).toBe('A');
    expect(pub.masters[0]!.name).toBe('Body');
    expect(addMaster(pub, 'Cover')).toBe('B');
    pub.masters[0]!.items.push({ id: 'n1', kind: 'number', x: 180, y: 285, w: 12, h: 6 }, { id: 'l1', kind: 'line', x: 15, y: 280, w: 100, h: 0, stroke: '#000000', weight: 1 });
    for (const pg of pub.pages) pg.master = 'A';
    expect(masterItemsOn(pub, 0)[0]!.x).toBe(180);
    expect(masterItemsOn(pub, 1)[0]!.x).toBe(210 - 180 - 12);
    expect(masterItemsOn(pub, 1)[1]).toMatchObject({ x: 195, w: -100 });
    expect(findItem(pub, 'n1')).toMatchObject({ page: -1, master: 'A' });
    expect(freshId(pub, 'number')).toBe('n2');
    const back = parsePublication(writePublication(pub));
    expect('pub' in back && back.pub.masters).toEqual(pub.masters);
    removeItems(pub, new Set(['l1']));
    expect(pub.masters[0]!.items).toHaveLength(1);
    removeMaster(pub, 'A');
    expect(pub.pages.every((pg) => !pg.master)).toBe(true);
    expect(masterItemsOn(pub, 0)).toEqual([]);
  });

  it('keeps only the text styles that differ from the defaults, and turns them into CSS', () => {
    const pub = newPublication('a4', 1, false);
    setStyle(pub, 'body', { size: 11, font: 'sans' });
    setStyle(pub, 'h1', { color: '#AA0000' as string });
    expect(pub.styles).toEqual({ body: { size: 11, font: 'sans' }, h1: { color: '#AA0000' } });
    setStyle(pub, 'h1', { color: DEFAULT_STYLES.h1.color });
    expect(pub.styles).toEqual({ body: { size: 11, font: 'sans' } });
    const text = writePublication(pub);
    expect(text).toContain('"styles": {"body":{"size":11,"font":"sans"}}');
    const back = parsePublication(text.replace('"size":11', '"size":500,"align":"wobbly"'));
    expect('pub' in back && back.pub.styles).toEqual({ body: { size: 120, font: 'sans' } });
    const all = stylesOf(pub);
    expect(all.body).toMatchObject({ size: 11, font: 'sans', leading: DEFAULT_STYLES.body.leading });
    const vars = styleVars(all);
    expect(vars['--pub-body-size']).toBe('11pt');
    expect(vars['--pub-h1-weight']).toBe('700');
    expect(baselineStep(all)).toBeCloseTo((11 * 1.45 * 25.4) / 72);
    setStyle(pub, 'body', { size: DEFAULT_STYLES.body.size, font: DEFAULT_STYLES.body.font });
    expect(pub.styles).toBeUndefined();
    expect(writePublication(pub)).not.toContain('styles');
  });
});


describe('a picture cropped in its frame', () => {
  it('keeps zoom and focus, within bounds, and draws them', async () => {
    const { pictureLook } = await import('./publish-format');
    const text = JSON.stringify({ version: 1, page: { w: 210, h: 297 }, pages: [{ items: [
      { id: 'p1', kind: 'picture', x: 10, y: 10, w: 80, h: 60, src: 'a.jpg', zoom: 2.5, focus: { x: 0.2, y: 1.4 } },
      { id: 'p2', kind: 'picture', x: 10, y: 10, w: 80, h: 60, src: 'b.jpg', zoom: 1, focus: { x: 0.5, y: 0.5 } },
    ] }] });
    const pub = read(text);
    const [a, b] = pub.pages[0]!.items;
    expect([a!.zoom, a!.focus]).toEqual([2.5, { x: 0.2, y: 1 }]);
    expect([b!.zoom, b!.focus]).toEqual([undefined, undefined]);
    expect(writePublication(pub)).toContain('"zoom":2.5,"focus":{"x":0.2,"y":1}');
    expect(pictureLook(a!)).toEqual({ objectFit: 'cover', objectPosition: '20% 100%', transform: 'scale(2.5)', transformOrigin: '20% 100%' });
    expect(pictureLook({ fit: 'fit' })).toEqual({ objectFit: 'contain', objectPosition: '50% 50%' });
  });
});

describe('rounded corners', () => {
  it('are kept for pictures and rectangles, and for nothing else', () => {
    const item = (o: object) => ({ x: 10, y: 10, w: 80, h: 60, ...o });
    const pub = read(JSON.stringify({ version: 1, page: { w: 210, h: 297 }, pages: [{ items: [
      item({ id: 'p1', kind: 'picture', src: 'a.jpg', radius: 6.25 }), item({ id: 'r1', kind: 'shape', shape: 'rect', fill: '#112233', radius: 4 }),
      item({ id: 'e1', kind: 'shape', shape: 'ellipse', fill: '#112233', radius: 4 }), item({ id: 'p2', kind: 'picture', radius: -3 }),
    ] }] }));
    expect(pub.pages[0]!.items.map((it) => it.radius)).toEqual([6.3, 4, undefined, undefined]);
    expect(writePublication(pub)).toContain('"radius":6.3');
  });
});
