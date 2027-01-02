/**
 * A deck is Markdown, so any editor (and the agent) can read and write it:
 *
 *     <!-- style: dark -->
 *     ### Offsite 2027
 *     ## Lisbon, together
 *     - Three days, eight people
 *     Notes:
 *     Welcome everyone, 30 seconds.
 *     ---
 *     ## Next slide
 *
 * Slides are split by a line `---`. In each: an optional style comment, a `###` kicker above the title, the `#` or `##`
 * title, `-` bullets, other lines as text, and after `Notes:` the presenter notes. A picture is a Markdown image
 * `![](Deck files/photo.png)` on its own line; `<!-- skip -->` leaves the slide out of Play, and
 * `<!-- transition: push -->` names how Play moves on from it (Dissolve when there is none), and `<!-- build -->`
 * brings its bullets in one at a time when played.
 *
 * Free boxes (text boxes and shapes) sit over the layout, one comment line each, in order from back to front:
 *
 *     <!-- box: {"kind":"text","x":10,"y":70,"w":40,"h":12,"text":"Doors at 9","size":2} -->
 *     <!-- box: {"kind":"rect","x":60,"y":20,"w":30,"h":30,"fill":"#ffcc00"} -->
 *
 * x, y, w and h are percent of the slide's width and height, so a box keeps its place at any size. `kind` is text,
 * rect, ellipse or line (a line runs from its box's top left to bottom right; `flip` runs it bottom left to top right).
 * `text` is a box's words (shapes may hold words too), `size` their size in em of the slide's body text (1 when
 * left out), `font` their font (sans, serif or mono; the deck's when left out), `fill` a shape's colour (`#rrggbb`),
 * `color` the words' colour.
 *
 * A chart is a box too: `{"kind":"chart",...,"chart":{"type":"column","labels":["Q1","Q2"],"series":[{"name":"Sales",
 * "values":[12,18]}]}}`, its type column, line or pie (a pie draws the first series only).
 *
 * So is a table: `{"kind":"table",...,"table":{"rows":[["Day","Where"],["Mon","Lisbon"]],"header":true}}`, its rows of
 * cells (at most 20 rows of 10), the first row a header unless `header` is false. `fill` tints the header row.
 *
 * The deck's theme, its colours and fonts, is one comment line before the first slide (left out for the default):
 *
 *     <!-- theme: {"palette":"ocean","heading":"serif","body":"sans","accent":"#0a84ff"} -->
 *
 * `palette` sets the colours of all four slide styles; `heading` (kicker and title) and `body` are sans, serif or mono;
 * `accent` (`#rrggbb`, optional) replaces the palette's Accent style colour. `minutes` (optional) is how long the talk
 * may take: the presenter's view says whether you are on time.
 */
import { pictureCrop, type PictureCrop } from '../../common/media/picture-crop';
export type SlideStyle = 'light' | 'dark' | 'warm' | 'accent';
export const SLIDE_STYLES: SlideStyle[] = ['light', 'dark', 'warm', 'accent'];
export type Transition = 'dissolve' | 'none' | 'push' | 'move-in';
export const TRANSITIONS: Transition[] = ['none', 'dissolve', 'push', 'move-in'];
export type BoxKind = 'text' | 'rect' | 'ellipse' | 'line' | 'chart' | 'table' | 'video' | 'picture';
export const BOX_KINDS: BoxKind[] = ['text', 'rect', 'ellipse', 'line', 'chart', 'table', 'video', 'picture'];
/** Clips a slide plays: kept beside the deck, in its files folder (MP4, WebM or QuickTime). */
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
/** A clip's link is one of the deck's own files: no address, no path from the top. */
/** A picture in a box of its own: a link into the deck's files, as the slide's own picture is, never an address. */
export const pictureLinkOk = (src: unknown): src is string => typeof src === 'string' && src.length > 0 && src.length <= 500 && !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith('/') && !src.includes('..') && /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(src);
export const videoLinkOk = (src: unknown): src is string => typeof src === 'string' && src.length > 0 && src.length <= 500 && !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith('/') && !src.includes('..') && /\.(mp4|m4v|webm|mov)$/i.test(src);
/** A table's cells, row by row (every row as wide as the widest), and whether its first row is a header. */
export interface TableData { rows: string[][]; header: boolean }
export const MAX_TABLE_ROWS = 20, MAX_TABLE_COLS = 10;
/** The most a table or chart is given here. A deck written elsewhere can hold more, and keeps it: what is read is what is
 *  written back, so a limit on reading would lose the rest at the next save. */
const CELL = 200, NAME = 80;
/** A table from its JSON, made safe: each cell text, rows padded to one width. */
export function readTable(raw: unknown): TableData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const rows = (Array.isArray(r.rows) ? r.rows : []).map((row) => (Array.isArray(row) ? row : []).map((c) => (c === null || c === undefined ? '' : String(c))));
  const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
  if (rows.length === 0 || width === 0) return null;
  return { rows: rows.map((row) => [...row, ...Array<string>(width - row.length).fill('')]), header: r.header !== false };
}
/** A table under a slide's title, its words as big as it has room for: read across a room when it is small, all of it in view when it is not. */
export function tableBox(table: TableData): Box {
  const longest = Math.max(1, ...table.rows.flatMap((r) => r.map((c) => c.length))), cols = Math.max(1, ...table.rows.map((r) => r.length));
  // At size 1 a row is about 5.3% of the slide's height, and a letter 1.15% of its width.
  const size = Math.max(0.6, Math.min(1.8, 66 / (5.3 * table.rows.length), (84 / cols - 2) / (1.15 * longest)));
  return { kind: 'table', x: 8, y: 26, w: 84, h: Math.round(Math.min(68, 5.5 * size * table.rows.length)), size: Math.round(size * 100) / 100, table };
}
const longest = (most: number, words: readonly string[] = []): number => words.reduce((n, w) => Math.max(n, w.length), most);
/** A table as text to edit: a row a line, cells tab-separated. */
export const tableText = (t: TableData): string => t.rows.map((row) => row.map((c) => c.replace(/[\t\n]/g, ' ')).join('\t')).join('\n');
/** Text typed or pasted (from Sheets, Excel, or comma-separated) as a table's cells, up to the limits or as much
 *  as the table it takes the place of (`was`) had; null when there are none. */
export function textTable(text: string, header: boolean, was?: TableData): TableData | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim() !== '');
  if (lines.length === 0) return null;
  const sep = lines.some((l) => l.includes('\t')) ? '\t' : ',';
  const [tall, wide] = [Math.max(MAX_TABLE_ROWS, was?.rows.length ?? 0), Math.max(MAX_TABLE_COLS, was?.rows[0]?.length ?? 0)];
  const long = longest(CELL, was?.rows.flat());
  return readTable({ rows: lines.slice(0, tall).map((l) => l.split(sep).slice(0, wide).map((c) => c.trim().slice(0, long))), header });
}
/** The table with a row (`at`, before that row) or a column added or taken out; never below one row and one column. */
export function reshapeTable(t: TableData, change: { add: 'row' | 'column'; at: number } | { remove: 'row' | 'column'; at: number }): TableData {
  const width = t.rows[0]?.length ?? 1;
  if ('add' in change) {
    if (change.add === 'row') return t.rows.length >= MAX_TABLE_ROWS ? t : { ...t, rows: [...t.rows.slice(0, change.at), Array<string>(width).fill(''), ...t.rows.slice(change.at)] };
    return width >= MAX_TABLE_COLS ? t : { ...t, rows: t.rows.map((row) => [...row.slice(0, change.at), '', ...row.slice(change.at)]) };
  }
  if (change.remove === 'row') return t.rows.length <= 1 ? t : { ...t, rows: t.rows.filter((_, i) => i !== change.at) };
  return width <= 1 ? t : { ...t, rows: t.rows.map((row) => row.filter((_, j) => j !== change.at)) };
}
export type ChartType = 'column' | 'line' | 'pie';
export const CHART_TYPES: ChartType[] = ['column', 'line', 'pie'];
/** A chart's numbers: one label per value, and one or more named series. */
export interface ChartData { type: ChartType; labels: string[]; series: { name: string; values: (number | null)[] }[] }
const MAX_LABELS = 60, MAX_SERIES = 8;
/** How many cells a chart's numbers can take, its names with them: the limits, or as many as it has. */
export const mostCells = (was?: ChartData) => ({ rows: 1 + Math.max(MAX_LABELS, was?.labels.length ?? 0), cols: 1 + Math.max(MAX_SERIES, was?.series.length ?? 0) });
/** A chart's numbers from its JSON, made safe: values numbers or gaps, one for each label. */
export function readChart(raw: unknown): ChartData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const type = (CHART_TYPES as unknown[]).includes(r.type) ? r.type as ChartType : 'column';
  const labels = Array.isArray(r.labels) ? r.labels.map((l) => String(l ?? '')) : [];
  const series = (Array.isArray(r.series) ? r.series : []).flatMap((x) => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const values = (Array.isArray(o.values) ? o.values : []).slice(0, labels.length).map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
    while (values.length < labels.length) values.push(null);
    return [{ name: String(o.name ?? ''), values }];
  });
  return labels.length > 0 && series.length > 0 ? { type, labels, series } : null;
}
/** A chart's numbers as a table to edit: a header row of series names, then a label and its values a row, tab-separated. */
export function chartTable(chart: ChartData): string {
  return chartCells(chart).map((row) => row.join('\t')).join('\n');
}
/** A table typed or pasted (from Sheets, or comma-separated) as a chart's numbers, up to the limits or as much as
 *  the chart it takes the place of (`was`) had; null when it holds no numbers. */
export function tableChart(text: string, type: ChartType, was?: ChartData): ChartData | null {
  const rows = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
  if (rows.length < 2) return null;
  const sep = rows[0]!.includes('\t') ? '\t' : ',';
  return cellsChart(rows.map((l) => l.split(sep).map((c) => c.trim())), type, was);
}
/** A chart's numbers as cells, the way `chartTable` has them. */
export const chartCells = (chart: ChartData): string[][] => [['', ...chart.series.map((s) => s.name)], ...chart.labels.map((l, i) => [l, ...chart.series.map((s) => String(s.values[i] ?? ''))])];
/** Cells (the first row names the series) as a chart's numbers; rows and columns with nothing in them are left out. */
export function cellsChart(all: readonly (readonly string[])[], type: ChartType, was?: ChartData): ChartData | null {
  const wide = all.reduce((most, r) => Math.max(most, r.length), 0), said = (c: string | undefined) => (c ?? '').trim() !== '';
  const used = Array.from({ length: wide }, (_, j) => j).filter((j) => j === 0 || all.some((r) => said(r[j])));
  const cells = all.filter((r, i) => i === 0 || r.some(said)).map((r) => used.map((j) => r[j] ?? ''));
  if (cells.length < 2) return null;
  const long = longest(NAME, [...(was?.labels ?? []), ...(was?.series.map((x) => x.name) ?? [])]);
  const names = cells[0]!.slice(1).map((n) => n.slice(0, long));
  const width = Math.min(cells.reduce((most, r) => Math.max(most, r.length), 0) - 1, mostCells(was).cols - 1);
  if (width < 1) return null;
  const num = (c: string | undefined) => { const n = Number((c ?? '').replace(/[,\s$€£%]/g, '')); return c && c.trim() !== '' && Number.isFinite(n) ? n : null; };
  const body = cells.slice(1, mostCells(was).rows);
  return readChart({ type, labels: body.map((r) => (r[0] ?? '').slice(0, long)), series: Array.from({ length: width }, (_, j) => ({ name: names[j] || `Series ${j + 1}`, values: body.map((r) => num(r[j + 1])) })) });
}
/** A free box over the slide's layout: where it is (percent of the slide), what kind, and its words and colours. */
export interface Box { kind: BoxKind; x: number; y: number; w: number; h: number; text?: string; size?: number; /** Its words' own font, in place of the deck's. */ font?: SlideFont; fill?: string; color?: string; flip?: boolean; chart?: ChartData; table?: TableData; /** A clip: its link in the deck's files, whether Play starts it on its own, and whether it plays round. */ src?: string; autoplay?: boolean; loop?: boolean; /** What is cut from a picture's left, top, right and bottom, in percent of the whole of it. */ crop?: PictureCrop }
export interface Slide { style: SlideStyle; kicker: string; title: string; bullets: string[]; text: string; notes: string; picture: string; skip: boolean; transition: Transition; boxes: Box[]; /** Play brings the bullets in one at a time. */ build?: boolean; /** A picture behind the whole slide, over its style's colour: a link into the deck's files. */ background?: string }

export const blankSlide = (): Slide => ({ style: 'light', kicker: '', title: '', bullets: [], text: '', notes: '', picture: '', skip: false, transition: 'dissolve', boxes: [] });

const COLOUR = /^#[0-9a-f]{6}$/i;

export type Palette = 'classic' | 'paper' | 'ocean' | 'forest' | 'ember' | 'mono';
export const PALETTES: Palette[] = ['classic', 'paper', 'ocean', 'forest', 'ember', 'mono'];
export type SlideFont = 'sans' | 'serif' | 'mono';
export const SLIDE_FONTS: SlideFont[] = ['sans', 'serif', 'mono'];
/** The deck's look: one palette for its slide styles, a font for headings and one for the rest, and maybe its own accent. */
export interface DeckTheme { palette: Palette; heading: SlideFont; body: SlideFont; accent?: string; /** How long the talk may take. */ minutes?: number }
export const MOST_MINUTES = 600;
export const defaultTheme = (): DeckTheme => ({ palette: 'classic', heading: 'sans', body: 'sans' });
const THEME_LINE = /^<!--\s*theme:\s*(\{.*\})\s*-->$/;
/** The deck's theme from its theme line (the first one, anywhere), made safe; the default when there is none. */
export function parseTheme(markdown: string): DeckTheme {
  const theme = defaultTheme();
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const m = THEME_LINE.exec(line.trim());
    if (!m) continue;
    let raw: unknown;
    try { raw = JSON.parse(m[1]!); } catch { return theme; }
    if (!raw || typeof raw !== 'object') return theme;
    const r = raw as Record<string, unknown>;
    if ((PALETTES as unknown[]).includes(r.palette)) theme.palette = r.palette as Palette;
    if ((SLIDE_FONTS as unknown[]).includes(r.heading)) theme.heading = r.heading as SlideFont;
    if ((SLIDE_FONTS as unknown[]).includes(r.body)) theme.body = r.body as SlideFont;
    if (typeof r.accent === 'string' && COLOUR.test(r.accent)) theme.accent = r.accent.toLowerCase();
    if (typeof r.minutes === 'number' && r.minutes >= 1) theme.minutes = Math.min(MOST_MINUTES, Math.round(r.minutes));
    return theme;
  }
  return theme;
}
/** The theme's line, or '' for the default theme (so a plain deck stays plain). */
export function writeTheme(theme: DeckTheme | undefined): string {
  if (!theme) return '';
  const out: Record<string, string | number> = {};
  if (theme.palette !== 'classic') out.palette = theme.palette;
  if (theme.heading !== 'sans') out.heading = theme.heading;
  if (theme.body !== 'sans') out.body = theme.body;
  if (theme.accent && COLOUR.test(theme.accent)) out.accent = theme.accent.toLowerCase();
  if (theme.minutes) out.minutes = theme.minutes;
  return Object.keys(out).length > 0 ? `<!-- theme: ${JSON.stringify(out)} -->` : '';
}
const clampPct = (n: unknown, lo: number, hi: number, at: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(Math.min(hi, Math.max(lo, n)) * 100) / 100 : at);
/** A box from its comment's JSON, made safe: unknown kinds and fields are dropped, numbers kept on the slide. */
export function readBox(json: string): Box | null {
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!(BOX_KINDS as unknown[]).includes(r.kind)) return null;
  const box: Box = { kind: r.kind as BoxKind, x: clampPct(r.x, -50, 150, 10), y: clampPct(r.y, -50, 150, 10), w: clampPct(r.w, 0, 200, 30), h: clampPct(r.h, 0, 200, 15) };
  if (typeof r.text === 'string' && r.text) box.text = r.text;
  if (typeof r.size === 'number' && Number.isFinite(r.size) && r.size !== 1) box.size = clampPct(r.size, 0.3, 12, 1);
  if ((SLIDE_FONTS as unknown[]).includes(r.font) && ['text', 'rect', 'ellipse', 'table'].includes(box.kind)) box.font = r.font as SlideFont;
  if (typeof r.fill === 'string' && COLOUR.test(r.fill)) box.fill = r.fill.toLowerCase();
  if (typeof r.color === 'string' && COLOUR.test(r.color)) box.color = r.color.toLowerCase();
  if (r.flip === true && box.kind === 'line') box.flip = true;
  if (box.kind === 'chart') { const chart = readChart(r.chart); if (!chart) return null; box.chart = chart; delete box.fill; }
  if (box.kind === 'table') { const table = readTable(r.table); if (!table) return null; box.table = table; delete box.text; }
  if (box.kind === 'video') {
    if (!videoLinkOk(r.src)) return null;
    box.src = r.src;
    if (r.autoplay === true) box.autoplay = true;
    if (r.loop === true) box.loop = true;
    delete box.text; delete box.fill; delete box.size;
  }
  if (box.kind === 'picture') {
    if (!pictureLinkOk(r.src)) return null;
    box.src = r.src;
    const crop = pictureCrop(r.crop);
    if (crop) box.crop = crop;
    delete box.text; delete box.fill; delete box.size; delete box.color;
  }
  return box;
}
/** A box as its comment line; `-->` never appears inside, so the comment can't end early. */
export const writeBox = (box: Box): string => `<!-- box: ${JSON.stringify(box).replace(/--/g, '-\\u002d')} -->`;

export function parseSlide(chunk: string): Slide {
  const slide = blankSlide();
  const text: string[] = [];
  const notes: string[] = [];
  let inNotes = false;
  for (const raw of chunk.split('\n')) {
    const line = raw.trimEnd();
    if (inNotes) { notes.push(line); continue; }
    // An empty slide is written as this, so it is not lost between two lines of ---.
    if (/^<!--\s*slide\s*-->$/.test(line.trim())) continue;
    // The deck's theme line sits before the first slide; parseTheme reads it.
    if (THEME_LINE.test(line.trim())) continue;
    const style = /^<!--\s*style:\s*(\w+)\s*-->$/.exec(line.trim());
    if (style) { if ((SLIDE_STYLES as string[]).includes(style[1]!)) slide.style = style[1] as SlideStyle; continue; }
    if (/^<!--\s*skip\s*-->$/.test(line.trim())) { slide.skip = true; continue; }
    if (/^<!--\s*build\s*-->$/.test(line.trim())) { slide.build = true; continue; }
    const backdrop = /^<!--\s*background:\s*(.+?)\s*-->$/.exec(line.trim());
    if (backdrop) { if (pictureLinkOk(backdrop[1])) slide.background = backdrop[1]; continue; }
    const move = /^<!--\s*transition:\s*([\w-]+)\s*-->$/.exec(line.trim());
    if (move) { if ((TRANSITIONS as string[]).includes(move[1]!)) slide.transition = move[1] as Transition; continue; }
    const box = /^<!--\s*box:\s*(\{.*\})\s*-->$/.exec(line.trim());
    if (box) { const b = readBox(box[1]!); if (b) slide.boxes.push(b); continue; }
    const picture = /^!\[[^\]]*\]\((.+)\)$/.exec(line.trim());
    if (picture && !slide.picture) { slide.picture = picture[1]!.trim(); continue; }
    if (/^notes:\s*/i.test(line.trim())) { inNotes = true; const rest = line.trim().replace(/^notes:\s*/i, ''); if (rest) notes.push(rest); continue; }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line.trim());
    if (heading) {
      const level = heading[1]!.length;
      if (level >= 3 && !slide.title && !slide.kicker) slide.kicker = heading[2]!.trim();
      else if (!slide.title) slide.title = heading[2]!.trim();
      else text.push(heading[2]!.trim());
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (bullet) { slide.bullets.push(bullet[1]!.trim()); continue; }
    text.push(line);
  }
  slide.text = text.join('\n').trim();
  slide.notes = notes.join('\n').trim();
  return slide;
}

export function parseDeck(markdown: string): Slide[] {
  const chunks = markdown.replace(/\r\n?/g, '\n').split(/\n---[ \t]*\n|^---[ \t]*\n|\n---[ \t]*$/);
  const slides = chunks.map((c) => c.trim()).filter((c) => c.length > 0 && !THEME_LINE.test(c)).map(parseSlide);
  return slides.length > 0 ? slides : [blankSlide()];
}

export function writeSlide(slide: Slide): string {
  const lines: string[] = [];
  if (slide.style !== 'light') lines.push(`<!-- style: ${slide.style} -->`);
  if (slide.skip) lines.push('<!-- skip -->');
  if (slide.transition !== 'dissolve') lines.push(`<!-- transition: ${slide.transition} -->`);
  if (slide.build) lines.push('<!-- build -->');
  if (slide.background && pictureLinkOk(slide.background)) lines.push(`<!-- background: ${slide.background} -->`);
  if (slide.kicker.trim()) lines.push(`### ${slide.kicker.trim()}`);
  if (slide.title.trim()) lines.push(`## ${slide.title.trim()}`);
  for (const b of slide.bullets) if (b.trim()) lines.push(`- ${b.trim()}`);
  if (slide.picture.trim()) lines.push('', `![](${slide.picture.trim()})`);
  if (slide.text.trim()) lines.push('', slide.text.trim());
  if (slide.boxes.length > 0) lines.push('', ...slide.boxes.map(writeBox));
  if (slide.notes.trim()) lines.push('', 'Notes:', slide.notes.trim());
  return lines.length > 0 ? lines.join('\n') : '<!-- slide -->';
}

/** The deck as Markdown, its theme line (when not the default) first. */
export const writeDeck = (slides: readonly Slide[], theme?: DeckTheme) => {
  const head = writeTheme(theme);
  return `${head ? `${head}\n\n` : ''}${slides.map(writeSlide).join('\n\n---\n\n')}\n`;
};

/** Which slides of `after` are new or different from `before`, by position after lining up what is the same. */
export function changedSlides(before: readonly Slide[], after: readonly Slide[]): Set<number> {
  const key = (s: Slide) => writeSlide(s);
  const was = before.map(key);
  const out = new Set<number>();
  let j = 0;
  after.forEach((s, i) => {
    const k = key(s);
    const found = was.indexOf(k, j);
    if (found >= 0) j = found + 1; else out.add(i);
  });
  return out;
}
/** The slide that became slide `i` of `now`: by its title, or by its place in a deck that has as many as before. Null for a new one. */
export function slideBefore(was: readonly Slide[], now: readonly Slide[], i: number): Slide | null {
  const title = now[i]!.title.trim();
  // Slides sharing a title pair up in order.
  const nth = now.slice(0, i).filter((s) => s.title.trim() === title).length;
  const same = title ? was.filter((s) => s.title.trim() === title)[nth] : undefined;
  return same ?? (was.length === now.length ? was[i]! : null);
}
/** The parts of a slide that were not on it before: its words, the bullets and boxes by place, its picture. All, for a new slide. */
export function newOnSlide(before: Slide | null, now: Slide): { kicker: boolean; title: boolean; text: boolean; picture: boolean; bullets: number[]; boxes: number[] } {
  const boxes = new Set(before?.boxes.map((b) => JSON.stringify(b)));
  return {
    kicker: now.kicker !== (before?.kicker ?? ''), title: now.title !== (before?.title ?? ''), text: now.text !== (before?.text ?? ''),
    picture: now.picture !== (before?.picture ?? ''),
    bullets: now.bullets.flatMap((b, i) => (before?.bullets.includes(b) ? [] : [i])),
    boxes: now.boxes.flatMap((b, i) => (boxes.has(JSON.stringify(b)) ? [] : [i])),
  };
}
/**
 * Whether a slide's title stands at the top, not in the middle: with no other words, over a chart, table, picture or
 * clip that would otherwise lie on it.
 */
export function titleAtTop(s: Slide): boolean {
  if (s.picture || s.text.trim() || s.bullets.some((b) => b.trim())) return false;
  return s.boxes.some((b) => ['chart', 'table', 'picture', 'video'].includes(b.kind) && b.x < 50 && b.y < 58 && b.y + b.h > 42);
}

/** The biggest a box can be on a 16:9 slide for something this wide for its height, in the middle. */
export function boxFor(kind: 'video' | 'picture', src: string, ratio: number): Box {
  const slide = 16 / 9, room = 88;
  const w = ratio >= slide ? room : (room * ratio) / slide, h = ratio >= slide ? (room * slide) / ratio : room;
  const tidy = (n: number) => Math.round(n * 10) / 10;
  return { kind, x: tidy((100 - w) / 2), y: tidy((100 - h) / 2), w: tidy(w), h: tidy(h), src };
}

/**
 * A picture twice as wide as it is tall or more, such as a diagram: the slide's own place for a picture would cut its ends
 * off. On a slide with no words but its title it goes in a box instead, whole, under the title; null when it goes as others do.
 */
export function wideBox(slide: Slide, src: string, ratio: number): Box | null {
  if (ratio < 2 || slide.picture || slide.boxes.length || slide.text.trim() || slide.bullets.some((b) => b.trim())) return null;
  const box = boxFor('picture', src, ratio);
  if (!slide.title.trim()) return box;
  const top = 32, room = 62, by = Math.min(1, room / box.h), tidy = (n: number) => Math.round(n * 10) / 10;
  const w = tidy(box.w * by), h = tidy(box.h * by);
  return { ...box, x: tidy((100 - w) / 2), y: tidy(Math.min(55, top + (room - h) / 2)), w, h };
}
