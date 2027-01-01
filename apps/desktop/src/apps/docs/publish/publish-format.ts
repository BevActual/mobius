/**
 * A Publish publication (docs/design/publish.md): fixed pages with frames on them, the words in stories that flow from
 * one text frame to the next. One JSON file in `workspace/publish/<folder>/<name>.json`; lengths in millimetres.
 */
import { apartId } from '../../../common/basics/apart-id';

export type ItemKind = 'text' | 'picture' | 'shape' | 'line' | 'number';
export type Fit = 'fill' | 'fit';
export type ShapeKind = 'rect' | 'ellipse';

export interface PubItem {
  id: string;
  kind: ItemKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Text frames: the story they show. Frames that share one are its thread, in page order then frame order. */
  story?: string;
  /** Text frames: columns (1-4) and the gap between them in mm. */
  columns?: number;
  gutter?: number;
  /** Pictures: a link into the publication's files folder, and how it sits in its frame. */
  src?: string;
  fit?: Fit;
  /** Pictures: cropped in, as InDesign's frame content: scaled by `zoom` (1 to 5) about the place `focus` (0 to 1 each
   * way, from the top left), which also says which part shows when the picture is wider or taller than its frame. */
  zoom?: number;
  focus?: { x: number; y: number };
  shape?: ShapeKind;
  /** Shapes and lines: fill and line colours as #rrggbb, the line's width in points. */
  fill?: string;
  /** Pictures and rectangles: rounded corners, in millimetres. */
  radius?: number;
  stroke?: string;
  weight?: number;
}

export interface Margins { top: number; bottom: number; inside: number; outside: number }
export interface PageSetup {
  w: number; h: number; facing: boolean; margins: Margins; bleed: number;
  /** Print on a bigger sheet with the bleed and crop marks, for a print shop to cut. */
  marks?: boolean;
}
export interface PubPage { master?: string; items: PubItem[] }
export interface Master { id: string; name: string; items: PubItem[] }
/** Paragraph styles, by the kind of block in a story's Markdown: body text and three levels of heading. */
export type StyleId = 'body' | 'h1' | 'h2' | 'h3';
export type FontId = 'serif' | 'sans' | 'mono';
export type Align = 'left' | 'justify' | 'center' | 'right';
export interface TextStyle {
  font: FontId;
  /** Size in points. */
  size: number;
  /** Line height, times the size. */
  leading: number;
  /** Space after the paragraph, in points. */
  space: number;
  color: string;
  align: Align;
  bold: boolean;
}
export type Styles = Record<StyleId, TextStyle>;
export interface Publication {
  version: 1; page: PageSetup; masters: Master[]; pages: PubPage[]; stories: Record<string, string>;
  /** Only what differs from DEFAULT_STYLES is kept. */
  styles?: Partial<Record<StyleId, Partial<TextStyle>>>;
}

export const STYLE_IDS: readonly StyleId[] = ['body', 'h1', 'h2', 'h3'];
export const STYLE_NAMES: Record<StyleId, string> = { body: 'Body', h1: 'Title', h2: 'Heading', h3: 'Subheading' };
export const DEFAULT_STYLES: Styles = {
  body: { font: 'serif', size: 10.5, leading: 1.45, space: 6, color: '#1a1a1a', align: 'left', bold: false },
  h1: { font: 'sans', size: 26, leading: 1.1, space: 9, color: '#1a1a1a', align: 'left', bold: true },
  h2: { font: 'sans', size: 15, leading: 1.2, space: 4.5, color: '#1a1a1a', align: 'left', bold: true },
  h3: { font: 'sans', size: 11.5, leading: 1.25, space: 3, color: '#1a1a1a', align: 'left', bold: true },
};
export const FONT_STACKS: Record<FontId, string> = {
  serif: "'Iowan Old Style', Charter, Georgia, serif",
  sans: "var(--font, Inter), system-ui, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, Consolas, monospace",
};
const FONTS: readonly FontId[] = ['serif', 'sans', 'mono'];
const ALIGNS: readonly Align[] = ['left', 'justify', 'center', 'right'];

export const MAX_PAGES = 200;
export const MAX_ITEMS = 300;
export const MAX_STORY = 200_000;
/** CSS pixels to a millimetre at 100%. */
export const PX_PER_MM = 96 / 25.4;

export const PAPERS = [
  { id: 'a4', label: 'A4', w: 210, h: 297 },
  { id: 'a5', label: 'A5', w: 148, h: 210 },
  { id: 'letter', label: 'Letter', w: 215.9, h: 279.4 },
  { id: 'half-letter', label: 'Half letter', w: 139.7, h: 215.9 },
  { id: 'dl', label: 'DL flyer', w: 99, h: 210 },
  { id: 'square', label: 'Square', w: 210, h: 210 },
] as const;
export type PaperId = (typeof PAPERS)[number]['id'];

const num = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.round(Math.min(max, Math.max(min, n)) * 100) / 100;
};
const colour = (v: unknown): string | undefined => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined);
const KINDS: readonly ItemKind[] = ['text', 'picture', 'shape', 'line', 'number'];

export const defaultSetup = (): PageSetup => ({ w: 210, h: 297, facing: false, margins: { top: 15, bottom: 15, inside: 15, outside: 15 }, bleed: 3 });

function readItem(v: unknown, page: PageSetup): PubItem | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const kind = KINDS.find((k) => k === o.kind);
  if (!kind || typeof o.id !== 'string' || !o.id) return null;
  const item: PubItem = {
    id: o.id.slice(0, 40), kind,
    x: num(o.x, -page.w, page.w * 2, 0), y: num(o.y, -page.h, page.h * 2, 0),
    // A line runs from (x, y) by (w, h), either way; everything else is a box at least a millimetre each way.
    w: num(o.w, kind === 'line' ? -page.w * 3 : 1, page.w * 3, 50), h: num(o.h, kind === 'line' ? -page.h * 3 : 1, page.h * 3, kind === 'line' ? 0 : 30),
  };
  if (kind === 'text' && typeof o.story === 'string' && o.story) {
    item.story = o.story.slice(0, 40);
    const cols = num(o.columns, 1, 4, 1);
    if (cols > 1) { item.columns = Math.round(cols); item.gutter = num(o.gutter, 0, 30, 5); }
  }
  if (kind === 'picture') {
    if (typeof o.src === 'string' && o.src) item.src = o.src.slice(0, 500);
    if (o.fit === 'fit') item.fit = 'fit';
    const zoom = num(o.zoom, 1, 5, 1);
    if (zoom > 1) item.zoom = Math.round(zoom * 100) / 100;
    const f = o.focus && typeof o.focus === 'object' ? o.focus as Record<string, unknown> : null;
    if (f) {
      const x = num(f.x, 0, 1, 0.5), y = num(f.y, 0, 1, 0.5);
      if (x !== 0.5 || y !== 0.5) item.focus = { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 };
    }
  }
  if (kind === 'shape' && o.shape === 'ellipse') item.shape = 'ellipse';
  const fill = colour(o.fill); if (fill && (kind === 'shape' || kind === 'text')) item.fill = fill;
  if (kind === 'picture' || (kind === 'shape' && item.shape !== 'ellipse')) { const radius = num(o.radius, 0, 500, 0); if (radius > 0) item.radius = Math.round(radius * 10) / 10; }
  const stroke = colour(o.stroke); if (stroke && (kind === 'shape' || kind === 'line' || kind === 'picture')) item.stroke = stroke;
  if (item.stroke || kind === 'line') item.weight = num(o.weight, 0.25, 20, 1);
  return item;
}

function readItems(v: unknown, page: PageSetup): PubItem[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  return v.slice(0, MAX_ITEMS).map((x) => readItem(x, page)).filter((x): x is PubItem => !!x && !seen.has(x.id) && !!seen.add(x.id));
}

/** A publication read from its file: anything unknown or out of range made safe, or why it could not be read. */
export function parsePublication(text: string): { pub: Publication } | { problem: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { problem: 'This publication is not valid JSON.' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { problem: 'This publication is not a publication.' };
  const o = raw as Record<string, unknown>;
  const p = (o.page && typeof o.page === 'object' ? o.page : {}) as Record<string, unknown>;
  const m = (p.margins && typeof p.margins === 'object' ? p.margins : {}) as Record<string, unknown>;
  const d = defaultSetup();
  const w = num(p.w, 50, 1000, d.w);
  const h = num(p.h, 50, 1000, d.h);
  const page: PageSetup = {
    w, h, facing: p.facing === true,
    margins: { top: num(m.top, 0, h / 3, d.margins.top), bottom: num(m.bottom, 0, h / 3, d.margins.bottom), inside: num(m.inside, 0, w / 3, d.margins.inside), outside: num(m.outside, 0, w / 3, d.margins.outside) },
    bleed: num(p.bleed, 0, 10, d.bleed),
  };
  if (p.marks === true) page.marks = true;
  const masters: Master[] = Array.isArray(o.masters)
    ? o.masters.slice(0, 20).flatMap((x) => {
      if (!x || typeof x !== 'object') return [];
      const mo = x as Record<string, unknown>;
      return typeof mo.id === 'string' && mo.id ? [{ id: mo.id.slice(0, 20), name: typeof mo.name === 'string' && mo.name ? mo.name.slice(0, 60) : mo.id, items: readItems(mo.items, page) }] : [];
    })
    : [];
  const pagesRaw = Array.isArray(o.pages) ? o.pages.slice(0, MAX_PAGES) : [];
  const pages: PubPage[] = pagesRaw.map((x) => {
    const po = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const pg: PubPage = { items: readItems(po.items, page) };
    if (typeof po.master === 'string' && masters.some((mm) => mm.id === po.master)) pg.master = po.master;
    return pg;
  });
  if (!pages.length) pages.push({ items: [] });
  const stories: Record<string, string> = {};
  if (o.stories && typeof o.stories === 'object' && !Array.isArray(o.stories)) {
    for (const [k, v] of Object.entries(o.stories as Record<string, unknown>).slice(0, 200)) if (typeof v === 'string') stories[k.slice(0, 40)] = v.slice(0, MAX_STORY);
  }
  // A text frame always has a story to show, even an empty one.
  for (const pg of [...pages, ...masters]) for (const it of pg.items) if (it.kind === 'text' && it.story && !(it.story in stories)) stories[it.story] = '';
  const pub: Publication = { version: 1, page, masters, pages, stories };
  const styles = readStyles(o.styles);
  if (styles) pub.styles = styles;
  return { pub };
}

function readStyles(v: unknown): Publication['styles'] | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: NonNullable<Publication['styles']> = {};
  for (const id of STYLE_IDS) {
    const raw = (v as Record<string, unknown>)[id];
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const st: Partial<TextStyle> = {};
    if (FONTS.includes(r.font as FontId)) st.font = r.font as FontId;
    if (typeof r.size === 'number') st.size = num(r.size, 5, 120, DEFAULT_STYLES[id].size);
    if (typeof r.leading === 'number') st.leading = num(r.leading, 0.8, 3, DEFAULT_STYLES[id].leading);
    if (typeof r.space === 'number') st.space = num(r.space, 0, 72, DEFAULT_STYLES[id].space);
    const c = colour(r.color); if (c) st.color = c;
    if (ALIGNS.includes(r.align as Align)) st.align = r.align as Align;
    if (typeof r.bold === 'boolean') st.bold = r.bold;
    const kept = trimStyle(id, st);
    if (kept) out[id] = kept;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A style with what matches the default left out, or nothing when all of it does. */
function trimStyle(id: StyleId, st: Partial<TextStyle>): Partial<TextStyle> | undefined {
  const d = DEFAULT_STYLES[id];
  const kept = Object.fromEntries(Object.entries(st).filter(([k, v]) => v !== undefined && v !== d[k as keyof TextStyle])) as Partial<TextStyle>;
  return Object.keys(kept).length ? kept : undefined;
}

/** Every style in full: the publication's changes over the defaults. */
export function stylesOf(pub: Publication): Styles {
  const out = {} as Styles;
  for (const id of STYLE_IDS) out[id] = { ...DEFAULT_STYLES[id], ...pub.styles?.[id] };
  return out;
}

/** Change one style; what goes back to the default is no longer written. */
export function setStyle(pub: Publication, id: StyleId, patch: Partial<TextStyle>): void {
  const next = trimStyle(id, { ...pub.styles?.[id], ...patch });
  const styles = { ...pub.styles };
  if (next) styles[id] = next; else delete styles[id];
  if (Object.keys(styles).length) pub.styles = styles; else delete pub.styles;
}

/** The styles as CSS custom properties, for the pages, the printed pages and the box the words are measured in. */
export function styleVars(styles: Styles): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of STYLE_IDS) {
    const st = styles[id];
    out[`--pub-${id}-font`] = FONT_STACKS[st.font];
    out[`--pub-${id}-size`] = `${st.size}pt`;
    out[`--pub-${id}-leading`] = String(st.leading);
    out[`--pub-${id}-space`] = `${st.space}pt`;
    out[`--pub-${id}-color`] = st.color;
    out[`--pub-${id}-align`] = st.align;
    out[`--pub-${id}-weight`] = st.bold ? '700' : '400';
  }
  return out;
}

/** The body text's line, in millimetres: the baseline grid's step. */
export const baselineStep = (styles: Styles) => (styles.body.size * styles.body.leading * 25.4) / 72;

/** An item's keys in the order they are written, whatever order they were set in. */
const ITEM_KEYS: (keyof PubItem)[] = ['id', 'kind', 'story', 'x', 'y', 'w', 'h', 'columns', 'gutter', 'src', 'fit', 'zoom', 'focus', 'shape', 'radius', 'fill', 'stroke', 'weight'];

/** The file as written: each item on a line of its own, so a change shows as the line it touched. */
export function writePublication(pub: Publication): string {
  const items = (list: readonly PubItem[], pad: string) => (list.length ? `[\n${list.map((it) => `${pad}  ${JSON.stringify(it, ITEM_KEYS)}`).join(',\n')}\n${pad}]` : '[]');
  const pages = pub.pages.map((pg) => `    {${pg.master ? `"master": ${JSON.stringify(pg.master)}, ` : ''}"items": ${items(pg.items, '    ')}}`).join(',\n');
  const masters = pub.masters.map((m) => `    {"id": ${JSON.stringify(m.id)}, "name": ${JSON.stringify(m.name)}, "items": ${items(m.items, '    ')}}`).join(',\n');
  const styles = pub.styles && Object.keys(pub.styles).length ? `  "styles": ${JSON.stringify(pub.styles)},\n` : '';
  return `{\n  "version": 1,\n  "page": ${JSON.stringify(pub.page)},\n${styles}${pub.masters.length ? `  "masters": [\n${masters}\n  ],\n` : ''}  "pages": [\n${pages}\n  ],\n  "stories": ${JSON.stringify(pub.stories, null, 2).replace(/\n/g, '\n  ')}\n}\n`;
}

/** Every item id in the publication. */
const allIds = (pub: Publication) => new Set([...pub.pages, ...pub.masters].flatMap((pg) => pg.items.map((it) => it.id)));

/** An id not used yet: `t3`, `p1`, `s2`… by kind. */
export function freshId(pub: Publication, kind: ItemKind): string {
  const prefix = { text: 't', picture: 'p', shape: 's', line: 'l', number: 'n' }[kind];
  const used = allIds(pub);
  return apartId(prefix, 1, used);
}

/** A story id not used yet. */
export function freshStory(pub: Publication): string {
  return apartId('s', 1, new Set(Object.keys(pub.stories)));
}

/** The frames of a story in the order its words run through them: page by page, and in a page in the frames' order. */
export function threadOf(pub: Publication, story: string): { page: number; item: PubItem }[] {
  return pub.pages.flatMap((pg, page) => pg.items.filter((it) => it.kind === 'text' && it.story === story).map((item) => ({ page, item })));
}

/** Where an item is: its page (-1 on a master, with the master's id) and index, or null. */
export function findItem(pub: Publication, id: string): { page: number; index: number; item: PubItem; master?: string } | null {
  for (let page = 0; page < pub.pages.length; page += 1) {
    const index = pub.pages[page]!.items.findIndex((it) => it.id === id);
    if (index >= 0) return { page, index, item: pub.pages[page]!.items[index]! };
  }
  for (const m of pub.masters) {
    const index = m.items.findIndex((it) => it.id === id);
    if (index >= 0) return { page: -1, index, item: m.items[index]!, master: m.id };
  }
  return null;
}

/** A new master, lettered A, B, C… in turn, empty or with `items`. */
export function addMaster(pub: Publication, name?: string): string {
  const letters = 'ABCDEFGHIJKLMNOPQRST';
  const id = [...letters].find((l) => !pub.masters.some((m) => m.id === l)) ?? `M${pub.masters.length + 1}`;
  pub.masters.push({ id, name: name?.trim() || (pub.masters.length ? `Master ${id}` : 'Body'), items: [] });
  return id;
}

/** Take a master away: the pages that used it keep only their own items. */
export function removeMaster(pub: Publication, id: string): void {
  pub.masters = pub.masters.filter((m) => m.id !== id);
  for (const pg of pub.pages) if (pg.master === id) delete pg.master;
  dropOrphanStories(pub);
}

/**
 * A master's items as they sit on a page. On a left-hand page of a facing publication they are mirrored, so what
 * is at the outside edge on the right (a page number, a running head) is at the outside edge on the left too.
 */
export function masterItemsOn(pub: Publication, page: number): PubItem[] {
  const id = pub.pages[page]?.master;
  const master = id ? pub.masters.find((m) => m.id === id) : undefined;
  if (!master) return [];
  if (isRight(page, pub.page.facing)) return master.items;
  return master.items.map((it) => (it.kind === 'line' ? { ...it, x: pub.page.w - it.x, w: -it.w } : { ...it, x: Math.round((pub.page.w - it.x - it.w) * 100) / 100 }));
}

/** Whether a page is a right-hand page. A facing publication starts on the right, as a book does. */
export const isRight = (page: number, facing: boolean) => !facing || page % 2 === 0;

/** The page's text area inside its margins (inside margin towards the spine on facing pages). */
export function textArea(setup: PageSetup, page: number): { x: number; y: number; w: number; h: number } {
  const { top, bottom, inside, outside } = setup.margins;
  const left = setup.facing ? (isRight(page, true) ? inside : outside) : inside;
  const right = setup.facing ? (isRight(page, true) ? outside : inside) : outside;
  return { x: left, y: top, w: Math.max(10, setup.w - left - right), h: Math.max(10, setup.h - top - bottom) };
}

/** The pages as spreads: a facing publication has its first page alone on the right, then pairs. */
export function spreads(count: number, facing: boolean): number[][] {
  if (!facing) return Array.from({ length: count }, (_, i) => [i]);
  const out: number[][] = [[0]];
  for (let i = 1; i < count; i += 2) out.push(i + 1 < count ? [i, i + 1] : [i]);
  return out;
}

/** A new page after `after`, with a text frame in its margins carrying on `story` when given. */
export function addPage(pub: Publication, after: number, story?: string): number {
  const at = Math.min(Math.max(after + 1, 0), pub.pages.length);
  if (pub.pages.length >= MAX_PAGES) return -1;
  const master = pub.pages[Math.max(0, after)]?.master;
  const pg: PubPage = { items: [] };
  if (master) pg.master = master;
  pub.pages.splice(at, 0, pg);
  if (story) {
    const area = textArea(pub.page, at);
    pg.items.push({ id: freshId(pub, 'text'), kind: 'text', story, ...area });
  }
  return at;
}

/** Take a page out; the stories its frames carried stay (they still flow through any other frames). */
export function removePage(pub: Publication, page: number): void {
  if (pub.pages.length <= 1) return;
  pub.pages.splice(page, 1);
  dropOrphanStories(pub);
}

export function movePage(pub: Publication, from: number, to: number): void {
  const [pg] = pub.pages.splice(from, 1);
  if (pg) pub.pages.splice(Math.min(Math.max(to, 0), pub.pages.length), 0, pg);
}

/** Stories no frame shows any more go, unless they still have words (those stay until their last frame goes). */
export function dropOrphanStories(pub: Publication): void {
  const shown = new Set([...pub.pages, ...pub.masters].flatMap((pg) => pg.items.flatMap((it) => (it.story ? [it.story] : []))));
  for (const k of Object.keys(pub.stories)) if (!shown.has(k)) delete pub.stories[k];
}

export function removeItems(pub: Publication, ids: ReadonlySet<string>): void {
  for (const pg of [...pub.pages, ...pub.masters]) pg.items = pg.items.filter((it) => !ids.has(it.id));
  dropOrphanStories(pub);
}

/**
 * Make a text frame carry on `story` after the frames already in its thread. A frame with words of its own is not
 * taken (its story would be lost); an empty one gives up its story.
 */
export function linkFrame(pub: Publication, id: string, story: string): 'linked' | 'has words' | 'not text' {
  const found = findItem(pub, id);
  if (!found || found.item.kind !== 'text' || found.master) return 'not text';
  const own = found.item.story;
  if (own === story) return 'linked';
  if (own && (pub.stories[own] ?? '').trim() && threadOf(pub, own).length === 1) return 'has words';
  found.item.story = story;
  dropOrphanStories(pub);
  return 'linked';
}

/** A frame leaves its thread and gets a new, empty story of its own. */
export function unlinkFrame(pub: Publication, id: string): void {
  const found = findItem(pub, id);
  if (!found || found.item.kind !== 'text') return;
  const story = freshStory(pub);
  pub.stories[story] = '';
  found.item.story = story;
}

/** A publication for a paper and page count, each page with a text frame in its margins, all one story. */
export function newPublication(paper: PaperId, pages: number, facing: boolean): Publication {
  const size = PAPERS.find((p) => p.id === paper) ?? PAPERS[0];
  const small = Math.min(size.w, size.h) < 120;
  const m = small ? 10 : 15;
  const pub: Publication = { version: 1, page: { w: size.w, h: size.h, facing, margins: { top: m, bottom: m + 3, inside: facing ? m + 3 : m, outside: m }, bleed: 3 }, masters: [], pages: [], stories: { s1: '' } };
  for (let i = 0; i < Math.min(Math.max(pages, 1), MAX_PAGES); i += 1) {
    pub.pages.push({ items: [] });
    pub.pages[i]!.items.push({ id: freshId(pub, 'text'), kind: 'text', story: 's1', ...textArea(pub.page, i) });
  }
  return pub;
}

/** The number a page shows: 1 for the first. */
export const pageNumber = (page: number) => String(page + 1);

/** Room round the page on a sheet printed with crop marks, in mm: the bleed, then the marks. */
export const MARK_ROOM = 12;
/** The crop marks for a page printed with them: short lines in line with the trim, outside the bleed, in mm on the sheet. */
export function cropMarks(page: PageSetup): { x1: number; y1: number; x2: number; y2: number }[] {
  const o = MARK_ROOM;
  const gap = Math.max(page.bleed, 2);
  const len = o - gap - 1;
  const xs = [o, o + page.w];
  const ys = [o, o + page.h];
  const out: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const x of xs) for (const y of ys) {
    const left = x === o;
    const top = y === o;
    // A level line beside the corner, and an upright one above or below it.
    out.push({ x1: left ? x - gap : x + gap, y1: y, x2: left ? x - gap - len : x + gap + len, y2: y });
    out.push({ x1: x, y1: top ? y - gap : y + gap, x2: x, y2: top ? y - gap - len : y + gap + len });
  }
  return out;
}

/** How a picture sits in its frame on screen and on paper: its fit, the part that shows, and how far it is cropped in. */
export function pictureLook(it: Pick<PubItem, 'fit' | 'zoom' | 'focus'>): { objectFit: 'contain' | 'cover'; objectPosition: string; transform?: string; transformOrigin?: string } {
  const at = `${Math.round((it.focus?.x ?? 0.5) * 1000) / 10}% ${Math.round((it.focus?.y ?? 0.5) * 1000) / 10}%`;
  return { objectFit: it.fit === 'fit' ? 'contain' : 'cover', objectPosition: at, ...(it.zoom && it.zoom > 1 ? { transform: `scale(${it.zoom})`, transformOrigin: at } : {}) };
}
