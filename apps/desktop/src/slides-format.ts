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
 * `<!-- transition: push -->` names how Play moves on from it (Dissolve when there is none).
 *
 * Free boxes (text boxes and shapes) sit over the layout, one comment line each, in order from back to front:
 *
 *     <!-- box: {"kind":"text","x":10,"y":70,"w":40,"h":12,"text":"Doors at 9","size":2} -->
 *     <!-- box: {"kind":"rect","x":60,"y":20,"w":30,"h":30,"fill":"#ffcc00"} -->
 *
 * x, y, w and h are percent of the slide's width and height, so a box keeps its place at any size. `kind` is text,
 * rect, ellipse or line (a line runs from its box's top left to bottom right; `flip` runs it bottom left to top right).
 * `text` is a box's words (shapes may hold words too), `size` their size in em of the slide's body text (1 when
 * left out), `fill` a shape's colour (`#rrggbb`), `color` the words' colour.
 *
 * A chart is a box too: `{"kind":"chart",...,"chart":{"type":"column","labels":["Q1","Q2"],"series":[{"name":"Sales",
 * "values":[12,18]}]}}`, its type column, line or pie (a pie draws the first series only).
 */
export type SlideStyle = 'light' | 'dark' | 'warm' | 'accent';
export const SLIDE_STYLES: SlideStyle[] = ['light', 'dark', 'warm', 'accent'];
export type Transition = 'dissolve' | 'none' | 'push' | 'move-in';
export const TRANSITIONS: Transition[] = ['none', 'dissolve', 'push', 'move-in'];
export type BoxKind = 'text' | 'rect' | 'ellipse' | 'line' | 'chart';
export const BOX_KINDS: BoxKind[] = ['text', 'rect', 'ellipse', 'line', 'chart'];
export type ChartType = 'column' | 'line' | 'pie';
export const CHART_TYPES: ChartType[] = ['column', 'line', 'pie'];
/** A chart's numbers: one label per value, and one or more named series. */
export interface ChartData { type: ChartType; labels: string[]; series: { name: string; values: (number | null)[] }[] }
const MAX_LABELS = 60, MAX_SERIES = 8;
/** A chart's numbers from its JSON, made safe: at most 60 labels and 8 series, values numbers or gaps. */
export function readChart(raw: unknown): ChartData | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const type = (CHART_TYPES as unknown[]).includes(r.type) ? r.type as ChartType : 'column';
  const labels = Array.isArray(r.labels) ? r.labels.slice(0, MAX_LABELS).map((l) => String(l ?? '').slice(0, 80)) : [];
  const series = (Array.isArray(r.series) ? r.series : []).slice(0, MAX_SERIES).flatMap((x) => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const values = (Array.isArray(o.values) ? o.values : []).slice(0, labels.length).map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
    while (values.length < labels.length) values.push(null);
    return [{ name: String(o.name ?? '').slice(0, 80), values }];
  });
  return labels.length > 0 && series.length > 0 ? { type, labels, series } : null;
}
/** A chart's numbers as a table to edit: a header row of series names, then a label and its values a row, tab-separated. */
export function chartTable(chart: ChartData): string {
  return [['', ...chart.series.map((s) => s.name)], ...chart.labels.map((l, i) => [l, ...chart.series.map((s) => (s.values[i] === null || s.values[i] === undefined ? '' : String(s.values[i])))])].map((row) => row.join('\t')).join('\n');
}
/** A table typed or pasted (from Sheets, or comma-separated) as a chart's numbers; null when it holds no numbers. */
export function tableChart(text: string, type: ChartType): ChartData | null {
  const rows = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() !== '');
  if (rows.length < 2) return null;
  const sep = rows[0]!.includes('\t') ? '\t' : ',';
  const cells = rows.map((l) => l.split(sep).map((c) => c.trim()));
  const names = cells[0]!.slice(1);
  const width = Math.max(...cells.map((r) => r.length)) - 1;
  if (width < 1) return null;
  const num = (c: string | undefined) => { const n = Number((c ?? '').replace(/[,\s$€£%]/g, '')); return c && c.trim() !== '' && Number.isFinite(n) ? n : null; };
  const body = cells.slice(1);
  return readChart({ type, labels: body.map((r) => r[0] ?? ''), series: Array.from({ length: width }, (_, j) => ({ name: names[j] || `Series ${j + 1}`, values: body.map((r) => num(r[j + 1])) })) });
}
/** A free box over the slide's layout: where it is (percent of the slide), what kind, and its words and colours. */
export interface Box { kind: BoxKind; x: number; y: number; w: number; h: number; text?: string; size?: number; fill?: string; color?: string; flip?: boolean; chart?: ChartData }
export interface Slide { style: SlideStyle; kicker: string; title: string; bullets: string[]; text: string; notes: string; picture: string; skip: boolean; transition: Transition; boxes: Box[] }

export const blankSlide = (): Slide => ({ style: 'light', kicker: '', title: '', bullets: [], text: '', notes: '', picture: '', skip: false, transition: 'dissolve', boxes: [] });

const COLOUR = /^#[0-9a-f]{6}$/i;
const clampPct = (n: unknown, lo: number, hi: number, at: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(Math.min(hi, Math.max(lo, n)) * 100) / 100 : at);
/** A box from its comment's JSON, made safe: unknown kinds and fields are dropped, numbers kept on the slide. */
export function readBox(json: string): Box | null {
  let raw: unknown;
  try { raw = JSON.parse(json); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!(BOX_KINDS as unknown[]).includes(r.kind)) return null;
  const box: Box = { kind: r.kind as BoxKind, x: clampPct(r.x, -50, 150, 10), y: clampPct(r.y, -50, 150, 10), w: clampPct(r.w, 0, 200, 30), h: clampPct(r.h, 0, 200, 15) };
  if (typeof r.text === 'string' && r.text) box.text = r.text.slice(0, 2000);
  if (typeof r.size === 'number' && Number.isFinite(r.size) && r.size !== 1) box.size = clampPct(r.size, 0.3, 12, 1);
  if (typeof r.fill === 'string' && COLOUR.test(r.fill)) box.fill = r.fill.toLowerCase();
  if (typeof r.color === 'string' && COLOUR.test(r.color)) box.color = r.color.toLowerCase();
  if (r.flip === true && box.kind === 'line') box.flip = true;
  if (box.kind === 'chart') { const chart = readChart(r.chart); if (!chart) return null; box.chart = chart; delete box.fill; }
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
    const style = /^<!--\s*style:\s*(\w+)\s*-->$/.exec(line.trim());
    if (style) { if ((SLIDE_STYLES as string[]).includes(style[1]!)) slide.style = style[1] as SlideStyle; continue; }
    if (/^<!--\s*skip\s*-->$/.test(line.trim())) { slide.skip = true; continue; }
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
  const slides = chunks.map((c) => c.trim()).filter((c) => c.length > 0).map(parseSlide);
  return slides.length > 0 ? slides : [blankSlide()];
}

export function writeSlide(slide: Slide): string {
  const lines: string[] = [];
  if (slide.style !== 'light') lines.push(`<!-- style: ${slide.style} -->`);
  if (slide.skip) lines.push('<!-- skip -->');
  if (slide.transition !== 'dissolve') lines.push(`<!-- transition: ${slide.transition} -->`);
  if (slide.kicker.trim()) lines.push(`### ${slide.kicker.trim()}`);
  if (slide.title.trim()) lines.push(`## ${slide.title.trim()}`);
  for (const b of slide.bullets) if (b.trim()) lines.push(`- ${b.trim()}`);
  if (slide.picture.trim()) lines.push('', `![](${slide.picture.trim()})`);
  if (slide.text.trim()) lines.push('', slide.text.trim());
  if (slide.boxes.length > 0) lines.push('', ...slide.boxes.map(writeBox));
  if (slide.notes.trim()) lines.push('', 'Notes:', slide.notes.trim());
  return lines.length > 0 ? lines.join('\n') : '<!-- slide -->';
}

export const writeDeck = (slides: readonly Slide[]) => `${slides.map(writeSlide).join('\n\n---\n\n')}\n`;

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
