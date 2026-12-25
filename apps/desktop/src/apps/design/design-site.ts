/**
 * A design as a website: each frame of a page of the design becomes a web page that fits any screen, in plain HTML and
 * one style sheet, with no scripts and nothing to build. design-site-layout.ts finds the sections, rows and columns in
 * where the layers are; this writes them. Big type and wide spaces shrink with the screen; columns stand below each
 * other on a phone, unless the design has a frame for phones (`Home, phone` beside `Home`), which is then used as drawn.
 * Links between frames become links between pages, and a frame opened over another opens over the page.
 */
import { componentOf, fontStack, gradientWith, groupChain, inMode, isMask, masksOf, maskShape, membersOf, pageOf, shadowsOf, typeOf, withOverride, type DesignDoc, type DesignFrame, type DesignNode, type Gradient } from './design-format';
import { cornersCss } from './design-shapes';
import { boundsOf } from './design-path';
import { pieces } from './design-text';
import { varName } from './design-react';
import { wrapText } from './design-export';
import { frameSvg } from './design-svg';
import { around, bottom, crosses, holds, inOrder, nest, planOf, right, type Box, type Item, type Plan } from './design-site-layout';

/** A picture as the site carries it: its file, its size, and a small copy for phones when there is one. */
export interface SitePicture { file: string; w: number; h: number; small?: { file: string; w: number } }
/** The fonts a site brings with it: Mobius's own two, and Inter's letters beyond western Europe's when they are used. */
export type SiteFont = 'inter' | 'inter-more' | 'mono';
export const FONT_FILES: Readonly<Record<SiteFont, string>> = { inter: 'fonts/inter.woff2', 'inter-more': 'fonts/inter-more.woff2', mono: 'fonts/jetbrains-mono.woff2' };
export interface SitePage { frame: string; name: string; file: string; /** The frame a phone gets instead. */ phone?: string; /** Text that would be too small to read on a phone. */ tiny: string[]; /** Pictures nobody has described. */ undescribed: string[] }
export interface Site { name: string; pages: SitePage[]; /** The pages and the style sheet, by file. */ files: Record<string, string>; fonts: SiteFont[]; /** Links that go nowhere: the layer's name and its page's. */ lost: { page: string; layer: string }[] }
export interface SiteWith { /** What the site is called until it is given a name of its own. */ name?: string; pictures: Readonly<Record<string, SitePicture>>; /** The same pictures as `data:` addresses, for those cut into a shape. */ inline: Readonly<Record<string, string>>; measure: (text: string, font: string) => number }

type Css = Record<string, string | number>;
const UNITLESS = new Set(['opacity', 'font-weight', 'line-height', 'z-index', 'flex-shrink', 'aspect-ratio']);
const r2 = (v: number) => Math.round(v * 100) / 100;
const px = (v: number) => `${r2(v)}px`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cssText = (c: Css) => Object.entries(c).map(([k, v]) => `${k}: ${typeof v === 'number' && !UNITLESS.has(k) ? px(v) : v}`).join('; ');
/** Below this width a page drawn for a computer stands in one column. */
const PHONE = 700;

export const slug = (name: string) => name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '');
/** The page a phone frame belongs to: "Home, phone", "Home (mobile)", "Home / Phone". Null for any other name. */
export function phoneOf(name: string): string | null {
  const m = /^(.+?)[\s,/|:–—-]*\(?\s*\b(?:phone|mobile)\)?\s*$/i.exec(name.trim());
  return m ? m[1]!.trim() : null;
}
const key = (name: string) => name.trim().toLowerCase();

/** The frames of one page of a design that become web pages, each with its phone frame, the first page first. */
export function sitePages(doc: DesignDoc, page: string | null): { frame: DesignFrame; phone?: DesignFrame; file: string }[] {
  const all = doc.frames.filter((f) => !f.component && (page === null || pageOf(doc, f) === page));
  const over = new Set(all.flatMap((f) => f.children.filter((n) => n.overlay && n.link).map((n) => n.link!)));
  const own = all.filter((f) => !over.has(f.id));
  const phones = new Map<string, DesignFrame>();
  for (const f of own) {
    const of = phoneOf(f.name);
    if (of && f.w < PHONE && own.some((o) => o !== f && key(o.name) === key(of)) && !phones.has(key(of))) phones.set(key(of), f);
  }
  const taken = new Set<string>();
  const pages = own.filter((f) => ![...phones.values()].includes(f));
  const home = pages.find((f) => /^(home|index|start)$/i.test(f.name.trim())) ?? pages[0];
  return [...(home ? [home] : []), ...pages.filter((f) => f !== home)].map((f) => {
    let file = f === home ? 'index' : slug(f.name) || 'page';
    for (let k = 2, base = file; taken.has(file); k++) file = `${base}-${k}`;
    taken.add(file);
    const phone = phones.get(key(f.name));
    return { frame: f, file: `${file}.html`, ...(phone ? { phone } : {}) };
  });
}

export function buildSite(source: DesignDoc, page: string | null, given: SiteWith): Site {
  const named = source.site ?? {};
  const pages = sitePages(source, page);
  const lost: Site['lost'] = [];
  const styles = new Map<string, string>();
  /** Each look once, whatever wears it: its class, how it looks, and what a phone changes. */
  const looks = new Map<string, { name: string; css: Css; phone: Css }>();
  const names = new Set<string>(['wide', 'narrow', 'page', 'over', 'skip']);
  const fontUse = new Map<string, number>();
  for (const { frame, phone } of pages) for (const n of [...frame.children, ...(phone?.children ?? [])]) if (n.type === 'text') { const f = typeOf(n, source).font; fontUse.set(f, (fontUse.get(f) ?? 0) + n.text.length); }
  const mainFont = [...fontUse].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Inter';

  const classOf = (name: string, css: Css, phone: Css): string => {
    if (!Object.keys(css).length && !Object.keys(phone).length) return '';
    const id = JSON.stringify([css, phone]);
    let look = looks.get(id);
    if (!look) {
      const base = (slug(name) || 'part').replace(/^(\d)/, 'n$1');
      let n = base;
      for (let k = 2; names.has(n); k++) n = `${base}-${k}`;
      names.add(n);
      look = { name: n, css, phone };
      looks.set(id, look);
    }
    return look.name;
  };

  const writePage = (frame: DesignFrame, info: SitePage, how: { h1: boolean; overlay?: string }): string => {
    const doc = inMode(source, frame.mode);
    const W = frame.w, wide = W >= PHONE;
    const colour = (c: string): string => {
      if (!c.startsWith('style:')) return c;
      const s = doc.styles.find((x) => x.name === c.slice(6));
      if (!s) return '#ff00ff';
      const v = varName(s.name);
      // A frame shown in another mode keeps that mode's own colors.
      if (styles.has(v) && styles.get(v) !== s.color) return s.color;
      styles.set(v, s.color);
      return `var(${v})`;
    };
    const gradient = (g: Gradient) => gradientWith(g, colour);
    /** A length that shrinks with the screen, never under `least`. */
    const fluid = (v: number, least: number): string => (wide && v > least + 0.5 ? `clamp(${px(least)}, ${r2((v / W) * 100)}vw, ${px(v)})` : px(v));
    const space = (v: number) => (v > 32 ? fluid(v, Math.max(24, v * 0.55)) : px(v));
    const make = (tag: string, name: string, css: Css, phone: Css, inner: string, attrs = ''): string => {
      const c = classOf(name, css, wide ? phone : {});
      const open = `<${tag}${c ? ` class="${c}"` : ''}${attrs}>`;
      return ['img', 'hr'].includes(tag) ? open : `${open}${inner}</${tag}>`;
    };

    const effects = (n: DesignNode): Css => {
      const s: Css = {}, filters: string[] = [], boxes: string[] = [];
      if (n.rotate) s.transform = `rotate(${n.rotate}deg)`;
      if (n.opacity !== undefined && n.opacity !== 1) s.opacity = n.opacity;
      for (const sh of shadowsOf(n)) {
        const c = colour(sh.color);
        if (n.type === 'text') { if (!sh.inner) filters.push(`drop-shadow(${sh.x}px ${sh.y}px ${r2(sh.blur / 2)}px ${c})`); }
        else boxes.push(`${sh.inner ? 'inset ' : ''}${sh.x}px ${sh.y}px ${sh.blur}px ${sh.spread}px ${c}`);
      }
      if (boxes.length) s['box-shadow'] = boxes.join(', ');
      if (n.blur) filters.push(`blur(${n.blur}px)`);
      if (filters.length) s.filter = filters.join(' ');
      if (n.blend) s['mix-blend-mode'] = n.blend;
      if (n.backdrop) s['backdrop-filter'] = `blur(${n.backdrop}px)`;
      return s;
    };
    const paint = (n: DesignNode, fill = true): Css => {
      const s: Css = {};
      if (fill) {
        const flat = (c: string) => `linear-gradient(${colour(c)}, ${colour(c)})`;
        const layers = [...(n.fills ?? [])].reverse().map((p) => ('gradient' in p ? gradient(p.gradient) : flat(p.color)));
        if (n.gradient) layers.push(gradient(n.gradient)); else if (layers.length && n.fill !== 'transparent') layers.push(flat(n.fill));
        if (layers.length) s.background = layers.join(', '); else if (n.fill && n.fill !== 'transparent') s.background = colour(n.fill);
      }
      if (n.type === 'ellipse') s['border-radius'] = '50%';
      else if (n.corners) s['border-radius'] = cornersCss(n);
      // A pill stays a pill when it grows.
      else if (n.radius) s['border-radius'] = n.radius >= Math.min(n.w, n.h) / 2 - 0.5 && n.w !== n.h ? '999px' : n.radius;
      if (n.strokeWidth > 0 && n.stroke !== 'transparent') s.border = `${n.strokeWidth}px solid ${colour(n.stroke)}`;
      return { ...s, ...effects(n) };
    };

    // --- What is on the page: the layers as things, with their words measured and their shapes drawn.
    let z = 0, drawn = 0;
    type Holder = Pick<DesignFrame, 'groups' | 'children'>;
    const art = (f: Holder, nodes: DesignNode[], b: Box): string => {
      const pad = Math.ceil(Math.max(...nodes.map((n) => Math.max(n.strokeWidth, n.blur ? n.blur * 3 : 0, ...shadowsOf(n).map((s) => s.blur + Math.max(Math.abs(s.x), Math.abs(s.y)) + Math.max(0, s.spread))))));
      const inside: DesignFrame = { id: 'art', name: '', x: 0, y: 0, w: b.w + pad * 2, h: Math.max(1, b.h) + pad * 2, fill: 'transparent', radius: 0, stroke: 'transparent', strokeWidth: 0, ...(f.groups ? { groups: f.groups } : {}), children: nodes.map((n) => ({ ...n, x: n.x - b.x + pad, y: n.y - b.y + pad })) };
      return frameSvg(doc, inside, given.inline, given.measure, { ids: `${slug(info.name) || 'p'}${how.overlay ?? ''}${W}-${++drawn}-` })
        .replace(/^[\s\S]*?<svg[^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${pad} ${pad} ${r2(b.w)} ${r2(Math.max(1, b.h))}" aria-hidden="true">`);
    };
    const thing = (kind: Item['kind'], n: DesignNode, b: Box = n): Item => ({ x: b.x, y: b.y, w: b.w, h: b.h, kind, node: n, z: ++z, kids: [], washes: [], ...(n.link || n.href ? { link: n.href ?? n.link!, ...(n.overlay && !n.href ? { overlay: true } : {}) } : {}) });
    /** A group of nothing but shapes, with nothing else on it, is one drawing: an icon, a chart, a barcode. */
    const drawings = new Map<string, boolean>();
    const drawing = (f: Holder, g: string): boolean => {
      let is = drawings.get(g);
      if (is === undefined) {
        const parts = membersOf(f as DesignFrame, g).filter((c) => !c.hidden);
        is = parts.length > 1 && parts.every((c) => ['rect', 'ellipse', 'path', 'line'].includes(c.type) && !c.backdrop);
        if (is) { const b = boundsOf(parts); is = !f.children.some((c) => !c.hidden && !parts.includes(c) && crosses(c, b) && !holds(c, b)); }
        drawings.set(g, is);
      }
      return is;
    };
    const things = (f: Holder, depth = 0): Item[] => {
      const out: Item[] = [], done = new Set<string>();
      for (const n of f.children) {
        if (n.hidden) continue;
        const chain = groupChain(f, n.group);
        const cutOut = chain.filter((g) => { const x = f.groups?.find((y) => y.id === g); return x?.op || x?.mask || drawing(f, g); }).at(-1);
        const plainGroup = chain.filter((g) => g !== cutOut).at(-1);
        const add = (i: Item) => out.push(plainGroup ? { ...i, group: plainGroup } : i);
        if (cutOut) {
          if (done.has(cutOut)) continue;
          done.add(cutOut);
          const parts = membersOf(f as DesignFrame, cutOut).filter((c) => !c.hidden), g = f.groups!.find((x) => x.id === cutOut)!;
          const b = g.mask ? maskShape(f, cutOut) ?? boundsOf(parts) : g.op === 'subtract' ? parts[0]! : boundsOf(parts);
          const i = thing('art', parts.find((p) => p.link || p.href) ?? parts[0]!, b);
          add({ ...i, svg: art(f, parts, b) });
        } else if (isMask(f, n) || masksOf(f, n).length) continue;
        else if (n.type === 'text') {
          if (!n.text.trim()) continue;
          const t = typeOf(n, doc), font = `${t.weight} ${t.size}px ${fontStack(t.font)}`;
          const measure = (s: string) => given.measure(n.case === 'upper' ? s.toUpperCase() : s, font) + (t.letter ?? 0) * s.length;
          const lines = wrapText(n.text, n.w + 1, measure);
          add({ ...thing('text', n), h: lines.length * t.size * t.lineHeight, lines: lines.length, said: Math.max(...lines.map(measure)) });
        } else if (n.type === 'line' && !(n.h < 1 && !n.ends)) { if (n.strokeWidth > 0) add({ ...thing('art', n), svg: art(f, [n], n) }); }
        else if (n.type === 'line') add({ ...thing('shape', n), h: Math.max(1, n.strokeWidth) });
        else if (n.type === 'path') add({ ...thing('art', n), svg: art(f, [{ ...n }], n) });
        else if (n.type === 'image') add(thing('image', n));
        else if (n.type === 'instance') {
          const comp = componentOf(doc, n);
          if (!comp || depth > 4) continue;
          const sx = n.w / (comp.w || 1), sy = n.h / (comp.h || 1), k = Math.min(sx, sy);
          const kids = comp.children.map((c) => withOverride(c, n)).map((c): DesignNode => ({ ...c, x: n.x + c.x * sx, y: n.y + c.y * sy, w: c.w * sx, h: c.h * sy, ...(k === 1 ? {} : { size: c.size * k, radius: c.radius * k }) }));
          const look: DesignNode = { ...n, type: 'rect', fill: comp.fill, radius: comp.radius, stroke: comp.stroke, strokeWidth: comp.strokeWidth, ...(comp.gradient ? { gradient: comp.gradient } : {}), ...(comp.shadow && !n.shadow ? { shadow: comp.shadow } : {}), ...(comp.shadows && !n.shadows ? { shadows: comp.shadows } : {}) };
          const i = thing('shape', look, n);
          const inside = nest(n, things({ children: kids, ...(comp.groups ? { groups: comp.groups } : {}) }, depth + 1));
          add({ ...i, ...inside });
        } else add(thing('shape', n));
      }
      return out;
    };
    const items = things(frame);
    const root = nest({ x: 0, y: 0, w: W, h: frame.h }, items);

    // --- Which words are headings: the biggest is the page's, and those well above the size of most are its sections'.
    const texts: Item[] = [];
    const collect = (list: readonly Item[]) => { for (const i of list) { if (i.kind === 'text') texts.push(i); collect(i.washes); collect(i.kids); } };
    collect(root.kids);
    const bySize = new Map<number, number>();
    for (const t of texts) { const s = Math.round(typeOf(t.node, doc).size); bySize.set(s, (bySize.get(s) ?? 0) + t.node.text.length); }
    const body = [...bySize].filter(([s]) => s <= 24).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 16;
    const biggest = [...texts].filter((t) => /\p{L}/u.test(t.node.text)).sort((a, b) => typeOf(b.node, doc).size - typeOf(a.node, doc).size)[0];
    const tagOf = (i: Item): string => {
      const t = typeOf(i.node, doc);
      if (i === biggest && how.h1 && t.size >= body * 1.25) return 'h1';
      if (!/\p{L}{2}/u.test(i.node.text) || (i.lines ?? 1) > 4) return 'p';
      return t.size >= Math.max(24, body * 1.5) ? 'h2' : t.size >= body * 1.15 && t.weight >= 600 ? 'h3' : 'p';
    };

    type Around = { linked?: boolean; /** Inside a button only words and pictures may stand. */ words?: boolean; top?: boolean };
    /** How a link is opened: the tag, its attributes. Null when it leads nowhere. */
    const linkOf = (i: Item, a: Around): { tag: string; attrs: string; around: Around } | null => {
      if (!i.link || a.linked) return null;
      if (/^(https?:|mailto:|tel:)/i.test(i.link)) return { tag: 'a', attrs: ` href="${esc(i.link)}"`, around: { ...a, linked: true } };
      if (i.link === 'back') {
        if (how.overlay) return { tag: 'button', attrs: ` popovertarget="${how.overlay}" popovertargetaction="hide"`, around: { ...a, linked: true, words: true } };
        const from = pages.find((p) => [...p.frame.children, ...(p.phone?.children ?? [])].some((n) => n.link === frame.id)) ?? pages[0];
        return from ? { tag: 'a', attrs: ` href="${from.file}"`, around: { ...a, linked: true } } : null;
      }
      const target = source.frames.find((f) => f.id === i.link);
      const to = pages.find((p) => p.frame.id === i.link || p.phone?.id === i.link);
      if (i.overlay && target && !to) { opened.add(target.id); return { tag: 'button', attrs: ` popovertarget="over-${esc(target.id)}"`, around: { ...a, linked: true, words: true } }; }
      if (to) return { tag: 'a', attrs: ` href="${to.file}"`, around: { ...a, linked: true } };
      lost.push({ page: info.name, layer: i.node.name });
      return null;
    };
    const opened = new Set<string>();

    const words = (n: DesignNode): string => (n.runs?.length
      ? pieces(n.text, n.runs).map((p) => {
          const look: Css = { ...(p.weight ? { 'font-weight': p.weight } : {}), ...(p.italic ? { 'font-style': 'italic' } : {}), ...(p.color ? { color: colour(p.color) } : {}), ...(p.decoration ? { 'text-decoration': p.decoration === 'strike' ? 'line-through' : 'underline' } : {}) };
          return Object.keys(look).length ? make('span', 'words', look, {}, esc(p.text)) : esc(p.text);
        }).join('')
      : esc(n.text));
    const typeCss = (i: Item, size: string): Css => {
      const n = i.node, t = typeOf(n, doc);
      return {
        ...(t.font === mainFont ? {} : { 'font-family': fontStack(t.font) }), 'font-size': size, 'font-weight': t.weight, 'line-height': t.lineHeight, color: colour(n.color),
        ...(n.align !== 'left' ? { 'text-align': n.align } : {}), ...(t.letter ? { 'letter-spacing': `${Math.round((t.letter / t.size) * 1000) / 1000}em` } : {}),
        ...(n.decoration ? { 'text-decoration': n.decoration === 'strike' ? 'line-through' : 'underline' } : {}), ...(n.case ? { 'text-transform': n.case === 'upper' ? 'uppercase' : 'lowercase' } : {}),
        ...(n.text.includes('\n') ? { 'white-space': 'pre-line' } : {}), ...effects(n),
      };
    };
    /** The least a text's size shrinks to: enough smaller that its longest word still fits a small phone. */
    const leastSize = (n: DesignNode): number => {
      const t = typeOf(n, doc);
      if (t.size <= 24) return t.size;
      const longest = Math.max(1, ...n.text.split(/\s+/).map((w) => given.measure(n.case === 'upper' ? w.toUpperCase() : w, `${t.weight} ${t.size}px ${fontStack(t.font)}`) + (t.letter ?? 0) * w.length));
      return Math.min(Math.max(20, Math.pow(t.size, 0.88)), Math.max(16, (t.size * 270) / longest));
    };
    const text = (i: Item, outer: Css, phone: Css, a: Around, max = false): string => {
      const link = linkOf(i, a), t = typeOf(i.node, doc);
      const css: Css = { ...typeCss(i, fluid(t.size, leastSize(i.node))), ...(max && (i.lines ?? 1) > 1 ? { 'max-width': `${r2((i.w + 1) / t.size)}em` } : {}), ...outer };
      const tag = a.words ? 'span' : link ? link.tag : tagOf(i);
      return make(tag, i.node.name, css, phone, words(i.node), a.words ? '' : link?.attrs ?? '');
    };
    const alt = (n: DesignNode) => { if (!n.alt && !info.undescribed.includes(n.name)) info.undescribed.push(n.name); return ` alt="${esc(n.alt ?? '')}"`; };
    const img = (n: DesignNode, name: string, css: Css, phone: Css, share: number): string => {
      const p = given.pictures[n.src ?? ''];
      if (!p) return make('span', name, { background: '#8884', ...css }, phone, '');
      const small = p.small ? ` srcset="${esc(p.small.file)} ${p.small.w}w, ${esc(p.file)} ${p.w}w" sizes="(max-width: ${PHONE}px) 100vw, ${Math.max(5, Math.min(100, Math.round(share * 100)))}vw"` : '';
      return make('img', name, { ...css, 'object-fit': n.fit === 'contain' ? 'contain' : n.fit === 'stretch' ? 'fill' : 'cover' }, phone, '', ` src="${esc(p.file)}"${small}${alt(n)} width="${p.w}" height="${p.h}"`);
    };
    const COVER: Css = { position: 'absolute', inset: '0', width: '100%', height: '100%' };
    const wash = (i: Item): string => (i.kind === 'image' ? img(i.node, 'cover', { ...COVER, 'z-index': -1, ...paint(i.node, false) }, {}, i.w / W) : make('span', 'wash', { position: 'absolute', inset: '0', 'z-index': -1, ...paint(i.node) }, {}, ''));

    /** Things drawn over each other: the whole keeps its proportions, and everything in it, its words too, grows and shrinks with it. */
    const stage = (list: readonly Item[], b: Box, a: Around): string => {
      const at = (i: Box): Css => ({ position: 'absolute', left: `${r2(((i.x - b.x) / b.w) * 100)}%`, top: `${r2(((i.y - b.y) / b.h) * 100)}%`, width: `${r2((i.w / b.w) * 100)}%` });
      const tall = (i: Box): Css => ({ height: `${r2((i.h / b.h) * 100)}%` });
      return list.map((i): string => {
        const link = linkOf(i, a), under = link?.around ?? a;
        if (i.kind === 'text') {
          const t = typeOf(i.node, doc);
          if (wide && (t.size * 350) / b.w < 11) info.tiny.push(i.node.text.slice(0, 40));
          return make(a.words ? 'span' : link?.tag ?? tagOf(i), i.node.name, { ...typeCss(i, `${r2((t.size / b.w) * 100)}cqw`), ...at(i) }, {}, words(i.node), a.words ? '' : link?.attrs ?? '');
        }
        const inner = stage(i.kids, b, under);
        // Inside a stage every thing is placed on the stage itself, so what one holds follows it.
        const own = i.kind === 'group' ? '' : i.svg ? make('span', i.node.name, { ...at(i), ...tall(i) }, {}, i.svg)
          : i.kind === 'image' ? img(i.node, i.node.name, { ...at(i), ...tall(i), ...paint(i.node, false) }, {}, i.w / W) : make('span', i.node.name, { ...at(i), ...tall(i), ...paint(i.node) }, {}, '');
        const washes = i.washes.map((w) => (w.kind === 'image' ? img(w.node, 'cover', { ...at(w), ...tall(w), ...paint(w.node, false) }, {}, w.w / W) : make('span', w.node.name, { ...at(w), ...tall(w), ...paint(w.node) }, {}, ''))).join('');
        return link ? make(link.tag, `${i.node.name} link`, { display: 'contents' }, {}, `${own}${washes}${inner}`, link.attrs) : `${own}${washes}${inner}`;
      }).join('\n');
    };

    /** Decoration: placed on the row it lies on, from the side it is nearer, behind the words unless it was drawn over them. */
    const stretched = (svg: string) => svg.replace('<svg ', '<svg preserveAspectRatio="none" ');
    const adorn = (d: Item, b: Box, over: readonly Item[], full = false): string => {
      const fromRight = d.x + d.w / 2 > b.x + b.w / 2;
      const spans = d.node.type !== 'ellipse' && d.w >= b.w * 0.9;
      const side = fromRight ? right(b) - right(d) : d.x - b.x, up = d.y - b.y;
      const css: Css = {
        position: 'absolute', 'pointer-events': 'none', [fromRight ? 'right' : 'left']: `${r2((side / b.w) * 100)}%`, top: wide && Math.abs(up) > 24 ? (up < 0 ? `max(${px(up)}, ${r2((up / W) * 100)}vw)` : `min(${px(up)}, ${r2((up / W) * 100)}vw)`) : px(up),
        width: spans ? `${r2((d.w / b.w) * 100)}%` : fluid(d.w, d.w * 0.5), ...(spans ? (full && Math.abs(bottom(b) - bottom(d)) <= 3 ? { bottom: 0 } : { height: px(d.h) }) : { 'aspect-ratio': `${r2(d.w)} / ${r2(Math.max(1, d.h))}` }),
        ...(over.some((i) => i.z > d.z) ? { 'z-index': -1 } : {}),
      };
      // What spans the page is stretched with it.
      return d.svg ? make('span', d.node.name, css, {}, full && spans ? stretched(d.svg) : d.svg) : make('span', d.node.name, { ...css, ...paint(d.node) }, {}, stage([...d.washes, ...d.kids], d, { linked: true }));
    };
    const adorned = (p: Plan, html: string, outer: Css, phone: Css): string => make('div', 'adorned', { position: 'relative', isolation: 'isolate', ...outer }, phone, `\n${html}\n${p.decor.map((d) => adorn(d, p.box, inOrder(p))).join('\n')}\n`);

    /** What a part does in a column: fills it, or keeps its width at the left, the middle or the right. */
    const inColumn = (p: Plan, area: Box, top: string | null): { css: Css; phone: Css } => {
      const left = p.box.x - area.x, rest = right(area) - right(p.box), css: Css = top ? { 'margin-top': top } : {}, phone: Css = {};
      const one = p.type === 'one' ? p.item : null, isText = one?.kind === 'text';
      if (left <= 2 && (rest <= 2 || (isText && one!.node.align === 'left'))) return { css, phone };
      const middle = Math.abs(left - rest) <= Math.max(3, area.w * 0.015), end = !middle && rest <= 2;
      if (isText && middle && one!.node.align === 'center') return { css: (one!.lines ?? 1) > 1 ? { ...css, 'align-self': 'center' } : css, phone };
      css['align-self'] = middle ? 'center' : end ? 'flex-end' : 'flex-start';
      if (!middle && !end && left > 2) { css['margin-left'] = space(left); phone['margin-left'] = 0; }
      if (!isText) { css.width = '100%'; css['max-width'] = px(p.box.w); }
      return { css, phone };
    };

    const plan = (p: Plan, outer: Css, phone: Css, a: Around): string => {
      if (p.decor.length) {
        const bare: Plan = { ...p, decor: [] };
        return adorned(p, plan(bare, {}, {}, { ...a, top: false }), outer, phone);
      }
      if (p.type === 'one') return item(p.item, outer, phone, a);
      if (p.type === 'stage') return make('div', 'stage', { position: 'relative', width: '100%', 'container-type': 'inline-size', 'aspect-ratio': `${r2(p.box.w)} / ${r2(p.box.h)}`, ...outer }, phone, `\n${stage(p.items, p.box, a)}\n`);
      if (p.type === 'rows') return make('div', 'stack', { display: 'flex', 'flex-direction': 'column', ...outer }, phone, `\n${column(p.parts, p.box, a)}\n`);
      return columns(p, outer, phone, a);
    };
    /** Parts one after another, with the spaces between them that the design has. */
    const column = (parts: readonly Plan[], area: Box, a: Around, stretchAt = -1): string => parts.map((p, k) => {
      const gap = k ? p.box.y - bottom(parts[k - 1]!.box) : 0;
      const { css, phone } = inColumn(p, area, k === stretchAt ? 'auto' : k && Math.abs(gap) >= 0.5 ? space(gap) : null);
      if (k + 1 === stretchAt) css['margin-bottom'] = '24px';
      return plan(p, css, phone, a);
    }).join('\n');

    const small = (p: Plan) => p.box.h <= 96 && p.box.w <= Math.max(W * 0.45, 220);
    const columns = (p: Extract<Plan, { parts: Plan[] }>, outer: Css, phone: Css, a: Around): string => {
      const parts = p.parts, gaps = parts.slice(1).map((q, k) => q.box.x - right(parts[k]!.box)), least = Math.max(0, Math.min(...gaps));
      const near = (of: (b: Box) => number) => parts.every((q) => Math.abs(of(q.box) - of(parts[0]!.box)) <= 3);
      const align = near((b) => b.y) && near((b) => b.h) && parts.some((q) => q.box.h > 60) ? 'stretch' : near((b) => b.y + b.h / 2) ? 'center' : near((b) => b.y) ? 'start' : near(bottom) ? 'end' : null;
      const down = (q: Plan): Css => (align === null && q.box.y - p.box.y > 3 ? { 'margin-top': px(q.box.y - p.box.y) } : {});
      const flat = (c: Css): Css => (c['margin-top'] === undefined ? {} : { 'margin-top': 0 });
      // Little lists side by side (the foot of a page) are columns; an icon beside its two lines is a row.
      const lists = p.box.w > W * 0.6 && parts.some((q) => q.type === 'rows');
      if (parts.every(small) && !lists) {
        // A row of little things: they keep their sizes and go on below when there is no room. The widest space gives way first.
        const widest = Math.max(...gaps), big = gaps.filter((g) => g >= widest * 0.6), others = gaps.filter((g) => g < widest * 0.6);
        const push = widest > Math.max(56, 1.8 * Math.max(0, ...others)) ? new Set(gaps.flatMap((g, j) => (big.includes(g) ? [j + 1] : []))) : new Set<number>();
        // The room its words really need, not the boxes they were drawn in.
        const needs = (q: Plan): number => (q.type === 'one' ? Math.min(q.box.w, q.item.kind === 'text' ? q.item.said ?? q.box.w : q.box.w) : q.type === 'rows' ? Math.max(...q.parts.map(needs)) : q.box.w);
        const apart = push.size ? (others.length ? Math.max(0, Math.min(...others)) : 16) : least;
        const total = parts.reduce((s, q) => s + needs(q), 0) + apart * (parts.length - 1);
        const tight = (!push.size && total <= 330) || !wide;
        // Where a phone has no room for them all, the ones that go on below start at the left again.
        const breaks = !tight && total - Math.max(0, apart - 16) * (parts.length - 1) > 350;
        const linked = parts.filter((q) => q.type === 'one' && q.item.link).length;
        return make(linked > 1 && !a.words && !a.linked && p.box.y < 160 ? 'nav' : 'div', 'row', { display: 'flex', ...(tight ? {} : { 'flex-wrap': 'wrap' }), 'align-items': align === 'start' || align === 'stretch' ? 'flex-start' : align === 'end' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start', gap: tight ? px(apart) : `12px ${fluid(apart, Math.min(apart, 16))}`, ...outer }, phone,
          `\n${parts.map((q, j) => {
            const css: Css = { ...down(q), ...(push.has(j) ? { 'margin-left': 'auto' } : j && gaps[j - 1]! - apart > 3 ? { 'margin-left': fluid(gaps[j - 1]! - apart, 0) } : {}) };
            const text = q.type === 'one' && q.item.kind === 'text';
            if (text && tight && q.item.lines === 1) css['white-space'] = 'nowrap';
            if (!text) { if (q.type === 'one' || q.type === 'stage') css.width = px(q.box.w); css['flex-shrink'] = tight || q.type === 'rows' ? 1 : 0; css['max-width'] = '100%'; }
            return plan(q, css, { ...flat(css), ...(breaks ? { ...(css['margin-left'] === undefined ? {} : { 'margin-left': 0 }), ...(text && q.item.node.align === 'right' ? { 'text-align': 'left' } : {}) } : {}) }, a);
          }).join('\n')}\n`);
      }
      const even = parts.every((q) => Math.abs(q.box.w - parts[0]!.box.w) <= parts[0]!.box.w * 0.04);
      const gap = gaps.reduce((s, g) => s + g, 0) / gaps.length;
      const pairs = parts.length >= 4 && parts.every((q) => q.box.w <= W * 0.24);
      return make('div', 'columns', { display: 'grid', 'grid-template-columns': even ? `repeat(${parts.length}, minmax(0, 1fr))` : parts.map((q) => `minmax(0, ${Math.round(q.box.w)}fr)`).join(' '), gap: space(Math.max(0, gap)), ...(align === 'stretch' ? {} : { 'align-items': align ?? 'start' }), ...outer },
        { 'grid-template-columns': pairs ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)', gap: pairs ? '24px 16px' : px(Math.max(20, Math.min(36, gap))), ...phone },
        `\n${parts.map((q) => { const css = down(q); return plan(q, css, { ...flat(css), ...(!pairs && q.type === 'one' && q.item.kind === 'text' && q.item.node.align === 'right' ? { 'text-align': 'left' } : {}) }, { ...a, top: false }); }).join('\n')}\n`);
    };

    const item = (i: Item, outer: Css, phone: Css, a: Around): string => {
      if (i.kind === 'text') return text(i, outer, phone, a, true);
      const link = linkOf(i, a), inside = link?.around ?? a, n = i.node, tag = link ? link.tag : a.words ? 'span' : 'div', attrs = link?.attrs ?? '';
      const full = !!a.top && i.x <= 2 && right(i) >= W - 2;
      const p = planOf(i.kids);
      if (i.kind === 'group') return p ? plan(p, outer, phone, a) : '';
      if (i.svg && !p) return make(tag, n.name, { width: i.w, 'max-width': '100%', 'aspect-ratio': `${r2(i.w)} / ${r2(Math.max(1, i.h))}`, ...outer }, phone, i.svg, `${attrs}${link ? ` aria-label="${esc(n.name)}"` : ''}`);
      if (!p && i.kind === 'image' && i.washes.length === 0) {
        const size: Css = full ? { width: '100%', height: fluid(i.h, Math.min(i.h, 260)) } : { width: '100%', height: 'auto', 'aspect-ratio': `${r2(i.w)} / ${r2(i.h)}` };
        const css = { display: 'block', ...size, ...paint(n, false), ...outer };
        return link ? make(link.tag, `${n.name} link`, { display: 'block', ...outer }, phone, img(n, n.name, { display: 'block', ...size, ...paint(n, false) }, {}, i.w / W), attrs) : img(n, n.name, css, phone, i.w / W);
      }
      if (!p) {
        if (n.type === 'line') return make('hr', n.name, { border: '0', 'border-top': `${Math.max(1, n.strokeWidth)}px ${n.dash ? 'dashed' : 'solid'} ${colour(n.stroke)}`, width: '100%', ...effects(n), ...outer }, phone, '');
        const thin = i.h <= 8 || i.w <= 8 || full;
        const size: Css = thin ? { height: full && i.h > 200 ? fluid(i.h, i.h * 0.6) : px(i.h) } : { 'aspect-ratio': `${r2(i.w)} / ${r2(i.h)}` };
        const look: Css = i.kind === 'image' ? {} : paint(n);
        return make(tag, n.name, { ...size, ...look, ...(i.washes.length ? { position: 'relative', isolation: 'isolate', overflow: 'hidden' } : {}), ...outer }, phone, `${i.kind === 'image' ? img(n, 'cover', { ...COVER, ...paint(n, false) }, {}, i.w / W) : ''}${i.washes.map(wash).join('')}`, attrs);
      }
      return holder(i, p, full, outer, phone, inside, link ? link.tag : full ? 'section' : a.words ? 'span' : 'div', attrs);
    };

    const adornedIn = (p: Plan): boolean => p.decor.length > 0 || ('parts' in p && p.parts.some(adornedIn));
    /** A box with things in it. */
    const holder = (i: Box & Pick<Item, 'kind' | 'node' | 'washes' | 'svg'>, p: Plan, full: boolean, outer: Css, phone: Css, a: Around, tag: string, attrs: string): string => {
      // Decoration goes on the box itself, so that what spans it (hills along a horizon) still does on a wider screen.
      const adorns = [...p.decor, ...('parts' in p ? p.parts.flatMap((q) => q.decor.filter((d) => d.w >= i.w * 0.85)) : [])];
      const everything = inOrder(p);
      p = { ...p, decor: [], ...('parts' in p ? { parts: p.parts.map((q) => ({ ...q, decor: q.decor.filter((d) => !adorns.includes(d)) })) } : {}) } as Plan;
      const parts = p.type === 'rows' ? p.parts : [p];
      const back = i.kind === 'image' || !!i.svg || i.washes.length > 0;
      const bleeds = (q: Plan) => q.type === 'one' && (q.item.kind === 'image' || q.item.kind === 'shape') && q.box.x - i.x <= 2 && right(i) - right(q.box) <= 2;
      const kept = parts.filter((q) => !bleeds(q));
      const lefts = kept.map((q) => q.box.x - i.x), rights = kept.filter((q) => !(q.type === 'one' && q.item.kind === 'text' && q.item.node.align === 'left')).map((q) => right(i) - right(q.box));
      const pad = kept.length ? Math.max(0, Math.min(...lefts, ...rights)) : 0;
      const area: Box = { x: i.x + pad, y: i.y, w: i.w - pad * 2, h: i.h };
      const top = Math.max(0, p.box.y - i.y), end = Math.max(0, bottom(i) - bottom(p.box));
      const lone = parts.length === 1 ? parts[0]! : null;
      const said = lone?.type === 'one' && lone.item.kind === 'text' ? lone.item : null;
      const middleX = said ? said.node.align === 'center' || Math.abs(lefts[0]! - (right(i) - right(said))) <= 3 : !!lone && Math.abs(lone.box.x - i.x - (right(i) - right(lone.box))) <= 3;
      const css: Css = { display: 'flex', 'flex-direction': 'column', ...(i.svg ? {} : i.kind === 'image' ? paint(i.node, false) : paint(i.node)), ...(back ? { position: 'relative', isolation: 'isolate', ...(i.svg ? {} : { overflow: 'hidden' }) } : adorns.length ? { position: 'relative', isolation: 'isolate', overflow: full || adorns.every((d) => holds(i, d)) ? 'hidden' : 'visible' } : adornedIn(p) ? { overflow: 'clip' } : {}) };
      const small: Css = {};
      const under = `${i.svg ? make('span', 'cover', { ...COVER, 'z-index': -1 }, {}, stretched(i.svg)) : ''}${i.kind === 'image' ? img(i.node, 'cover', { ...COVER, 'z-index': -1 }, {}, i.w / W) : ''}${i.washes.map(wash).join('')}`;
      const upon = adorns.map((d) => adorn(d, i, everything, full)).join('\n');
      const lifted = (html: string) => (back ? make('div', 'above', { position: 'relative', display: 'flex', 'flex-direction': 'column', 'flex-grow': '1', 'min-width': '0' }, {}, `\n${html}\n`) : html);
      // A button, a tag, an icon in a circle: as big as it was drawn, what is in it in the middle.
      if (i.h <= 96 && i.w <= 420 && lone && adorns.length === 0 && middleX && Math.abs(top - end) <= Math.max(6, i.h * 0.2)) {
        const round = i.w <= 96;
        return make(tag, i.node.name, { ...css, 'align-items': 'center', 'justify-content': 'center', width: px(i.w), 'max-width': '100%', ...(round ? { height: px(i.h) } : { 'min-height': px(i.h), padding: '6px 12px' }), ...('margin-top' in outer ? {} : {}), ...outer, ...(outer.width === '100%' ? { width: px(i.w) } : {}) }, phone, `${under}${lifted(plan(lone, 'parts' in lone ? { width: 'auto' } : {}, {}, a))}`, attrs);
      }
      const between = parts.slice(1).map((q, k) => q.box.y - bottom(parts[k]!.box));
      const widest = Math.max(top, end, ...between);
      // A tall box with room to spare (a picture with words at its foot) keeps its height, and the widest space gives way.
      const posed = i.h > 220 && (i.kind === 'image' || widest > i.h * 0.24);
      let stretch = -1;
      if (posed) {
        css['min-height'] = full && i.h > 420 ? fluid(i.h, Math.max(400, i.h * 0.7)) : fluid(i.h, Math.min(i.h, Math.max(260, i.h * 0.7)));
        if (Math.abs(top - end) <= i.h * 0.06 && top > 40 && top >= widest * 0.9) css['justify-content'] = 'center';
        else if (widest === top) css['justify-content'] = 'flex-end';
        else if (widest !== end) stretch = between.indexOf(widest) + 1;
      }
      const v = (s: number, was: boolean) => (posed && was ? px(Math.min(s, 24)) : space(s));
      const spaceTop = v(top, widest === top || css['justify-content'] === 'center'), spaceEnd = v(end, widest === end || css['justify-content'] === 'center');
      const sides = pad <= 24 ? px(pad) : fluid(pad, 20);
      css['padding-block'] = spaceTop === spaceEnd ? spaceTop : `${spaceTop} ${spaceEnd}`;
      // On a screen wider than the design the page's edges spread, and what is on it keeps its width in the middle.
      const inline = full ? `max(${sides}, (100% - ${px(area.w)}) / 2)` : sides;
      const mixed = kept.length !== parts.length;
      if (!mixed && pad > 0) css['padding-inline'] = inline;
      const inner = mixed
        ? parts.map((q, k) => {
            const gap = k ? q.box.y - bottom(parts[k - 1]!.box) : 0, topAt = k === stretch ? 'auto' : k && Math.abs(gap) >= 0.5 ? space(gap) : null;
            if (bleeds(q)) return plan(q, topAt ? { 'margin-top': topAt } : {}, {}, a);
            return make('div', 'inset', { display: 'flex', 'flex-direction': 'column', 'padding-inline': inline, ...(topAt ? { 'margin-top': topAt } : {}) }, {}, `\n${column([q], area, { ...a, top: false })}\n`);
          }).join('\n')
        : column(parts, area, { ...a, top: false }, stretch);
      return make(tag, i.node?.name ?? 'part', { ...css, ...outer }, { ...small, ...phone }, `${under}\n${lifted(inner)}\n${upon}${upon ? '\n' : ''}`, attrs);
    };

    // --- The page: what spans it is a section of its own; the rest stands between in the page's own margins.
    // A poster, drawn far bigger than any screen, is shown whole: it is a picture of its own.
    const all: Box = { x: 0, y: 0, w: W, h: frame.h };
    const whole: Plan | null = W > 2000 && root.kids.length ? { type: 'stage', box: all, items: root.kids, decor: [] } : planOf(root.kids);
    const look: DesignNode = { fill: frame.fill, ...(frame.gradient ? { gradient: frame.gradient } : {}), radius: 0, stroke: 'transparent', strokeWidth: 0, opacity: 1, type: 'rect', name: frame.name, w: W, h: frame.h } as DesignNode;
    const main: Box & Pick<Item, 'kind' | 'node' | 'washes'> = { x: 0, y: 0, w: W, h: frame.h, kind: 'shape', node: look, washes: root.washes };
    if (!whole) return make('div', frame.name, { 'min-height': '100vh', ...paint(look) }, {}, root.washes.map(wash).join(''));
    const parts = whole.type === 'rows' && whole.decor.length === 0 ? whole.parts : [whole];
    const spans = (q: Plan) => q.type === 'one' && q.item.kind !== 'text' && q.item.kind !== 'art' && q.box.x <= 2 && right(q.box) >= W - 2;
    if (root.washes.length || !parts.some(spans)) return holder(main, whole, true, how.overlay ? {} : { 'min-height': '100vh' }, {}, { top: true }, how.overlay ? 'div' : 'main', '');
    // Neighbours that do not span the page share a section with the page's background.
    const sections: { parts: Plan[]; spans: boolean }[] = [];
    for (const q of parts) { const s = spans(q), last = sections.at(-1); if (last && !s && !last.spans) last.parts.push(q); else sections.push({ parts: [q], spans: s }); }
    let from = 0;
    const html = sections.map((s, k) => {
      const next = sections[k + 1]?.parts[0]!.box.y ?? frame.h;
      const box = around(s.parts.map((q) => q.box));
      if (s.spans) { const gap = box.y - from; from = bottom(box); return item((s.parts[0] as Plan & { type: 'one' }).item, gap > 1 ? { 'margin-top': space(gap) } : {}, {}, { top: true }); }
      const slice = { x: 0, y: from, w: W, h: next - from };
      from = next;
      const p: Plan = s.parts.length === 1 ? s.parts[0]! : { type: 'rows', box, parts: s.parts, decor: [] };
      return holder({ ...slice, kind: 'shape', node: { ...look, fill: 'transparent', gradient: undefined, name: 'section' } as unknown as DesignNode, washes: [] }, p, true, {}, {}, { top: true }, 'section', '');
    }).join('\n\n');
    const page = make(how.overlay ? 'div' : 'main', frame.name, { display: 'flex', 'flex-direction': 'column', 'overflow-x': 'clip', ...(how.overlay ? {} : { 'min-height': '100vh' }), ...paint(look) }, {}, `\n${html}\n`);
    return page;
  };

  const files: Record<string, string> = {}, list: SitePage[] = [];
  const siteName = named.name?.trim() || given.name || pages[0]?.frame.name || 'Website';
  for (const { frame, phone, file } of pages) {
    const info: SitePage = { frame: frame.id, name: frame.name, file, tiny: [], undescribed: [], ...(phone ? { phone: phone.id } : {}) };
    let body = writePage(frame, info, { h1: true });
    if (phone) { info.tiny = []; body = `<div class="wide">\n${body}\n</div>\n<div class="narrow">\n${writePage(phone, info, { h1: true })}\n</div>`; }
    // Frames opened over the page, and those opened from them.
    const overs = new Map<string, string>();
    for (let k = 0; k < 20; k++) {
      const next = [...`${body}${[...overs.values()].join('')}`.matchAll(/popovertarget="over-([^"]+)"/g)].map((m) => m[1]!).find((id) => !overs.has(id));
      const f = next === undefined ? undefined : source.frames.find((x) => x.id === next);
      if (!f) break;
      overs.set(f.id, `<div class="over" id="over-${esc(f.id)}" popover style="width: ${px(f.w)}${f.radius ? `; border-radius: ${px(f.radius)}` : ''}">\n${writePage(f, info, { h1: false, overlay: `over-${f.id}` })}\n</div>`);
    }
    const title = file === 'index.html' ? siteName : `${frame.name} | ${siteName}`;
    files[file] = `<!doctype html>\n<html lang="${esc(named.lang ?? 'en')}">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(title)}</title>\n${named.about ? `<meta name="description" content="${esc(named.about)}">\n` : ''}<meta property="og:title" content="${esc(title)}">\n${named.about ? `<meta property="og:description" content="${esc(named.about)}">\n` : ''}<link rel="stylesheet" href="style.css">\n</head>\n<body>\n${body}\n${[...overs.values()].join('\n')}${overs.size ? '\n' : ''}</body>\n</html>\n`;
    list.push(info);
  }

  const used = [...looks.values()];
  const all = `${used.map((l) => cssText(l.css)).join()}${fontStack(mainFont)}`;
  const fonts: Site['fonts'] = [...(all.includes('"Inter"') ? ['inter' as const, ...(/[\u0100-\u02ff\u1e00-\u1eff]/.test(Object.values(files).join('')) ? ['inter-more' as const] : [])] : []), ...(all.includes('"JetBrains Mono"') ? ['mono' as const] : [])];
  const face = (f: SiteFont) => `@font-face { font-family: "${f === 'mono' ? 'JetBrains Mono' : 'Inter'}"; src: url("${FONT_FILES[f]}") format("woff2"); font-weight: 100 900; font-display: swap${f === 'inter-more' ? '; unicode-range: U+0100-02FF, U+1E00-1EFF' : ''} }\n`;
  const phoneRules = used.filter((l) => Object.keys(l.phone).length);
  files['style.css'] = `${fonts.map(face).join('')}
${styles.size ? `:root { ${[...styles].map(([k, v]) => `${k}: ${v}`).join('; ')} }\n` : ''}*, ::before, ::after { box-sizing: border-box }
html { -webkit-text-size-adjust: 100%; scroll-behavior: smooth }
body { margin: 0; font: 16px/1.5 ${fontStack(mainFont)}; -webkit-font-smoothing: antialiased }
h1, h2, h3, p { margin: 0; font: inherit; text-wrap: pretty }
h1, h2, h3, p, a, span { overflow-wrap: break-word; min-width: 0 }
a { color: inherit; text-decoration: none }
a, button { -webkit-tap-highlight-color: transparent }
button { appearance: none; margin: 0; padding: 0; border: 0; background: none; font: inherit; color: inherit; text-align: inherit; cursor: pointer }
:focus-visible { outline: 3px solid; outline-offset: 3px }
img { max-width: 100% }
svg { display: block; width: 100%; height: 100%; overflow: visible }
.over { max-width: calc(100vw - 32px); max-height: calc(100vh - 32px); padding: 0; border: 0; margin: auto; overflow: auto }
.over::backdrop { background: #0007 }
${list.some((p) => p.phone) ? `.narrow { display: none }\n@media (max-width: ${PHONE}px) { .wide { display: none } .narrow { display: block } }\n` : ''}@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto } }

${used.map((l) => `.${l.name} { ${cssText(l.css)} }`).join('\n')}
${phoneRules.length ? `\n@media (max-width: ${PHONE}px) {\n${phoneRules.map((l) => `  .${l.name} { ${cssText(l.phone)} }`).join('\n')}\n}\n` : ''}`;
  return { name: siteName, pages: list, files, fonts, lost };
}
