import { describe, expect, it } from 'vitest';
import { addressOf, parseDesign, writeDesign, type DesignDoc } from './design-format';
import { buildSite, phoneOf, sitePages, slug } from './design-site';
import { nest, planOf, type Item } from './design-site-layout';

/** Half its size to a letter: near enough to break lines where a page would. */
const measure = (text: string, font: string) => text.length * (parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? '16') / 2);
const text = (id: string, x: number, y: number, w: number, words: string, size = 16, more: object = {}) => ({ id, type: 'text', name: id, x, y, w, h: size * 1.3, text: words, size, weight: 500, color: '#111111', ...more });
const box = (id: string, x: number, y: number, w: number, h: number, more: object = {}) => ({ id, type: 'rect', name: id, x, y, w, h, fill: '#eeeeee', ...more });
const frame = (id: string, name: string, w: number, h: number, children: object[], more: object = {}) => ({ id, name, x: 0, y: 0, w, h, fill: '#ffffff', children, ...more });
const design = (frames: object[], more: object = {}): DesignDoc => {
  const read = parseDesign(JSON.stringify({ version: 1, styles: [{ name: 'Ink', color: '#1d1a22' }], frames, ...more }));
  if (!('doc' in read)) throw new Error(read.error);
  return read.doc;
};
const site = (doc: DesignDoc) => buildSite(doc, null, { pictures: { 'a.png': { file: 'pictures/a.webp', w: 800, h: 600 } }, inline: {}, measure, name: 'Harbor' });
const ruleOf = (css: string, name: string) => new RegExp(`^\\s*\\.${name} \\{ ([^}]*) \\}`, 'm').exec(css)?.[1] ?? '';

describe('finding a page in a drawing', () => {
  const thing = (id: string, x: number, y: number, w: number, h: number, kind: Item['kind'] = 'text'): Item => ({ x, y, w, h, kind, node: { id, name: id, type: kind === 'text' ? 'text' : 'rect', align: 'left' } as Item['node'], z: 0, kids: [], washes: [] });
  const say = (list: Item[]): string => { const show = (p: ReturnType<typeof planOf>): string => (!p ? '' : p.type === 'one' ? p.item.node.name : p.type === 'stage' ? `stage(${p.items.map((i) => i.node.name).join(' ')})` : `${p.type}(${p.parts.map(show).join(' ')})`); return show(planOf(list)); };

  it('puts a layer inside the front-most one that holds it, and a wash on what it covers', () => {
    const { kids, washes } = nest({ x: 0, y: 0, w: 400, h: 400 }, [thing('back', 0, 0, 400, 400, 'shape'), thing('card', 20, 20, 200, 200, 'shape'), thing('words', 30, 30, 100, 20)]);
    expect(washes.map((w) => w.node.name)).toEqual(['back']);
    expect(kids.map((k) => [k.node.name, k.kids.map((c) => c.node.name)])).toEqual([['card', ['words']]]);
  });
  it('reads a heading first, then the cards under it side by side, each with its own words', () => {
    const cards = [0, 1, 2].flatMap((k) => [thing(`pic${k}`, k * 130, 60, 110, 80, 'image'), thing(`cap${k}`, k * 130, 150, 110, 20)]);
    expect(say([thing('heading', 0, 0, 120, 30), ...cards])).toBe('rows(heading columns(rows(pic0 cap0) rows(pic1 cap1) rows(pic2 cap2)))');
  });
  it('keeps words drawn across each other where they are', () => {
    expect(say([thing('a', 0, 0, 100, 40), thing('b', 50, 10, 100, 40)])).toBe('stage(a b)');
  });
});

describe('a design as a website', () => {
  it('names its pages, with the first one as the site opens and a phone frame with its page', () => {
    const doc = design([frame('f1', 'Visit us', 1280, 600, []), frame('f2', 'Home', 1280, 600, []), frame('f3', 'Home, phone', 390, 800, []), frame('f4', 'Prix d’été', 1280, 600, [])]);
    expect(sitePages(doc, null).map((p) => [p.file, p.phone?.id])).toEqual([['index.html', 'f3'], ['visit-us.html', undefined], ['prix-d-ete.html', undefined]]);
    expect([phoneOf('Home (mobile)'), phoneOf('Home / Phone'), phoneOf('Telephone')]).toEqual(['Home', 'Home', null]);
    expect(slug('  Ünder & over! ')).toBe('under-over');
  });

  it('stands columns below each other on a phone, and shrinks big type with the screen', () => {
    const made = site(design([frame('f1', 'Home', 1280, 900, [text('title', 60, 60, 900, 'A long and quiet afternoon', 80), ...[0, 1].flatMap((k) => [box(`card${k}`, 60 + k * 600, 300, 560, 300), text(`say${k}`, 90 + k * 600, 330, 400, 'Some words')])])]));
    const css = made.files['style.css']!;
    expect(made.files['index.html']).toContain('<h1 class="title">A long and quiet afternoon</h1>');
    expect(ruleOf(css, 'title')).toMatch(/font-size: clamp\([\d.]+px, 6\.25vw, 80px\)/);
    expect(ruleOf(css, 'columns')).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(css.slice(css.indexOf('@media (max-width: 700px)'))).toMatch(/\.columns \{ grid-template-columns: minmax\(0, 1fr\)/);
  });

  it('links pages, addresses and frames opened over a page, and says which links go nowhere', () => {
    const made = site(design([
      frame('f1', 'Home', 1280, 600, [text('a', 60, 60, 100, 'Prices', 16, { link: 'f2' }), text('b', 60, 120, 100, 'Mail', 16, { href: 'mailto:a@b.example' }), text('c', 60, 180, 100, 'Ask', 16, { link: 'f3', overlay: true }), text('d', 60, 240, 100, 'Gone', 16, { link: 'f9' })]),
      frame('f2', 'Prices', 1280, 600, [text('e', 60, 60, 100, 'Back', 16, { link: 'back' })]), frame('f3', 'Ask us', 400, 300, [text('f', 20, 20, 60, 'Close', 16, { link: 'back' })]),
    ]));
    const home = made.files['index.html']!;
    expect(Object.keys(made.files).sort()).toEqual(['index.html', 'prices.html', 'style.css']);
    expect(home).toMatch(/<a class="[^"]+" href="prices.html">Prices<\/a>/);
    expect(home).toMatch(/href="mailto:a@b.example">Mail/);
    expect(home).toMatch(/<button[^>]* popovertarget="over-f3"[^>]*>/);
    expect(home).toMatch(/popovertarget="over-f3" popovertargetaction="hide"/);
    expect(made.files['prices.html']).toMatch(/href="index.html">Back/);
    expect(made.lost).toEqual([{ page: 'Home', layer: 'd' }]);
  });

  it('writes words as words, whatever is in them, and never a script', () => {
    const doc = design([frame('f1', '<b>Home</b>', 1280, 400, [text('a', 60, 60, 600, '<script>alert(1)</script> & "more"', 20, { href: 'https://x.example/"><script>' }), { id: 'p', type: 'image', name: 'p', x: 60, y: 120, w: 300, h: 200, src: 'a.png', alt: 'A "boat" <b>' }])], { site: { name: '</title><script>', about: '"><script>' } });
    const html = site(doc).files['index.html']!;
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;more&quot;');
    expect(html).toContain('alt="A &quot;boat&quot; &lt;b&gt;"');
  });

  it('keeps what a design says about its site, and drops addresses that are not links', () => {
    const doc = design([frame('f1', 'Home', 400, 400, [box('a', 0, 0, 10, 10, { href: 'javascript:alert(1)' }), box('b', 0, 0, 10, 10, { href: 'tel:+15550100' })])], { site: { name: 'Harbor', about: '', lang: 'pt' } });
    expect(doc.site).toEqual({ name: 'Harbor', lang: 'pt' });
    expect(doc.frames[0]!.children.map((n) => n.href)).toEqual([undefined, 'tel:+15550100']);
    const again = parseDesign(writeDesign(doc));
    expect('doc' in again && again.doc).toEqual(doc);
    expect(['example.com/a', 'me@example.com', '+1 (555) 010-0100', 'https://a.b', 'not one', 'javascript:alert(1)'].map(addressOf)).toEqual(['https://example.com/a', 'mailto:me@example.com', 'tel:+15550100100', 'https://a.b', null, null]);
  });
});
