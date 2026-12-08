/**
 * A Publish publication (docs/design/publish.md): fixed pages with frames on them, the words in stories that flow from
 * one text frame to the next. One JSON file in `workspace/publish/<folder>/<name>.json`; lengths in millimetres.
 */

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
  shape?: ShapeKind;
  /** Shapes and lines: fill and line colours as #rrggbb, the line's width in points. */
  fill?: string;
  stroke?: string;
  weight?: number;
}

export interface Margins { top: number; bottom: number; inside: number; outside: number }
export interface PageSetup { w: number; h: number; facing: boolean; margins: Margins; bleed: number }
export interface PubPage { master?: string; items: PubItem[] }
export interface Master { id: string; name: string; items: PubItem[] }
export interface Publication { version: 1; page: PageSetup; masters: Master[]; pages: PubPage[]; stories: Record<string, string> }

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
  }
  if (kind === 'shape' && o.shape === 'ellipse') item.shape = 'ellipse';
  const fill = colour(o.fill); if (fill && (kind === 'shape' || kind === 'text')) item.fill = fill;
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
  return { pub: { version: 1, page, masters, pages, stories } };
}

/** An item's keys in the order they are written, whatever order they were set in. */
const ITEM_KEYS: (keyof PubItem)[] = ['id', 'kind', 'story', 'x', 'y', 'w', 'h', 'columns', 'gutter', 'src', 'fit', 'shape', 'fill', 'stroke', 'weight'];

/** The file as written: each item on a line of its own, so a change shows as the line it touched. */
export function writePublication(pub: Publication): string {
  const items = (list: readonly PubItem[], pad: string) => (list.length ? `[\n${list.map((it) => `${pad}  ${JSON.stringify(it, ITEM_KEYS)}`).join(',\n')}\n${pad}]` : '[]');
  const pages = pub.pages.map((pg) => `    {${pg.master ? `"master": ${JSON.stringify(pg.master)}, ` : ''}"items": ${items(pg.items, '    ')}}`).join(',\n');
  const masters = pub.masters.map((m) => `    {"id": ${JSON.stringify(m.id)}, "name": ${JSON.stringify(m.name)}, "items": ${items(m.items, '    ')}}`).join(',\n');
  return `{\n  "version": 1,\n  "page": ${JSON.stringify(pub.page)},\n${pub.masters.length ? `  "masters": [\n${masters}\n  ],\n` : ''}  "pages": [\n${pages}\n  ],\n  "stories": ${JSON.stringify(pub.stories, null, 2).replace(/\n/g, '\n  ')}\n}\n`;
}

/** Every item id in the publication. */
const allIds = (pub: Publication) => new Set([...pub.pages, ...pub.masters].flatMap((pg) => pg.items.map((it) => it.id)));

/** An id not used yet: `t3`, `p1`, `s2`… by kind. */
export function freshId(pub: Publication, kind: ItemKind): string {
  const prefix = { text: 't', picture: 'p', shape: 's', line: 'l', number: 'n' }[kind];
  const used = allIds(pub);
  let n = 1;
  while (used.has(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

/** A story id not used yet. */
export function freshStory(pub: Publication): string {
  let n = 1;
  while (`s${n}` in pub.stories) n += 1;
  return `s${n}`;
}

/** The frames of a story in the order its words run through them: page by page, and in a page in the frames' order. */
export function threadOf(pub: Publication, story: string): { page: number; item: PubItem }[] {
  return pub.pages.flatMap((pg, page) => pg.items.filter((it) => it.kind === 'text' && it.story === story).map((item) => ({ page, item })));
}

/** Where an item is: its page and index, or null. */
export function findItem(pub: Publication, id: string): { page: number; index: number; item: PubItem } | null {
  for (let page = 0; page < pub.pages.length; page += 1) {
    const index = pub.pages[page]!.items.findIndex((it) => it.id === id);
    if (index >= 0) return { page, index, item: pub.pages[page]!.items[index]! };
  }
  return null;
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
  for (const pg of pub.pages) pg.items = pg.items.filter((it) => !ids.has(it.id));
  dropOrphanStories(pub);
}

/**
 * Make a text frame carry on `story` after the frames already in its thread. A frame with words of its own is not
 * taken (its story would be lost); an empty one gives up its story.
 */
export function linkFrame(pub: Publication, id: string, story: string): 'linked' | 'has words' | 'not text' {
  const found = findItem(pub, id);
  if (!found || found.item.kind !== 'text') return 'not text';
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
