import { backgroundOf, type BackgroundId } from '../../common/media/cut-format';
import { apartId } from '../../common/basics/apart-id';

/**
 * Marks on a screenshot: arrows, boxes, words, numbers and the rest, kept as what they are (in the recording's
 * `about.json`) so each can still be moved or taken away, and drawn into `Marked up.png` for use elsewhere. The
 * screenshot itself is never changed. Places and sizes are in the picture's own points.
 */
export type MarkKind = 'arrow' | 'box' | 'oval' | 'pen' | 'highlight' | 'text' | 'step' | 'spotlight' | 'blur';
export interface Mark {
  id: string;
  kind: MarkKind;
  /** From here to there: the two ends of an arrow, two corners of anything with a size, one place for words and numbers. */
  x: number; y: number; x2: number; y2: number;
  color: string;
  /** How bold: the line's width and the words' size follow it, with the picture's own size. */
  size: MarkSize;
  text?: string;
  /** A pen's line, as x, y, x, y… */
  points?: number[];
}
export type MarkSize = 1 | 2 | 3;
export interface Markup { version: 1; marks: Mark[]; background?: BackgroundId; crop?: { x: number; y: number; w: number; h: number } }

export const MARK_TOOLS: readonly { kind: MarkKind; name: string; key: string }[] = [
  { kind: 'arrow', name: 'Arrow', key: 'A' }, { kind: 'box', name: 'Box', key: 'B' }, { kind: 'oval', name: 'Oval', key: 'O' }, { kind: 'pen', name: 'Pen', key: 'P' },
  { kind: 'highlight', name: 'Highlighter', key: 'H' }, { kind: 'text', name: 'Text', key: 'T' }, { kind: 'step', name: 'Numbered step', key: 'N' },
  { kind: 'spotlight', name: 'Spotlight', key: 'S' }, { kind: 'blur', name: 'Hide', key: 'X' },
];
export const MARK_COLORS: readonly { value: string; name: string }[] = [
  { value: '#e5484d', name: 'Red' }, { value: '#f5a524', name: 'Orange' }, { value: '#ffd60a', name: 'Yellow' }, { value: '#30a46c', name: 'Green' }, { value: '#3b82f6', name: 'Blue' }, { value: '#111111', name: 'Black' }, { value: '#ffffff', name: 'White' },
];
const KINDS = new Set<string>(MARK_TOOLS.map((t) => t.kind));
const MAX_MARKS = 200;
const MAX_LINE = 4000;
export const EMPTY_MARKUP: Markup = { version: 1, marks: [] };

/** Marks as the file has them, unusable ones left out. */
export function readMarkup(raw: unknown): Markup {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 100_000 ? Math.round(v * 10) / 10 : null);
  const seen = new Set<string>();
  const marks = (Array.isArray(o.marks) ? o.marks : []).slice(0, MAX_MARKS).flatMap((v: unknown, i): Mark[] => {
    const m = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const x = num(m.x), y = num(m.y);
    if (typeof m.kind !== 'string' || !KINDS.has(m.kind) || x === null || y === null) return [];
    let id = typeof m.id === 'string' && m.id ? m.id.slice(0, 40) : `m${i + 1}`;
    while (seen.has(id)) id += '+';
    seen.add(id);
    const points = Array.isArray(m.points) ? m.points.slice(0, MAX_LINE).map(num).filter((n): n is number => n !== null) : [];
    return [{
      id, kind: m.kind as MarkKind, x, y, x2: num(m.x2) ?? x, y2: num(m.y2) ?? y, color: typeof m.color === 'string' && /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#e5484d', size: m.size === 1 || m.size === 3 ? m.size : 2,
      ...(typeof m.text === 'string' ? { text: m.text.slice(0, 500) } : {}), ...(m.kind === 'pen' && points.length >= 4 ? { points: points.slice(0, points.length - (points.length % 2)) } : {}),
    }];
  }).filter((m) => m.kind !== 'pen' || m.points);
  const c = (o.crop && typeof o.crop === 'object' ? o.crop : {}) as Record<string, unknown>;
  const [x, y, w, h] = [num(c.x), num(c.y), num(c.w), num(c.h)];
  const background = backgroundOf(o.background);
  return { version: 1, marks, ...(background ? { background: background.id } : {}), ...(x !== null && y !== null && w !== null && h !== null && x >= 0 && y >= 0 && w >= 1 && h >= 1 ? { crop: { x, y, w, h } } : {}) };
}

export const freshMarkId = (marks: readonly Mark[]): string => apartId('m', marks.length + 1, new Set(marks.map((m) => m.id)));
/** The box around a mark, its corners put in order. */
export const boxOf = (m: Pick<Mark, 'x' | 'y' | 'x2' | 'y2'>) => ({ x: Math.min(m.x, m.x2), y: Math.min(m.y, m.y2), w: Math.abs(m.x2 - m.x), h: Math.abs(m.y2 - m.y) });

/** One point of line on this picture: a big picture needs bolder marks to look the same. */
export const unitOf = (width: number, height: number): number => Math.max(1, sideOf(width, height) / 1000);
/** A picture much taller than it is wide: a long page, which is scrolled rather than shown whole. */
export const isLong = (width: number, height: number): boolean => height > width * LONG;
// Past an ordinary screen stood on its side (16 to 9), which is still shown whole.
const LONG = 1.8;
/** A picture's longer side, by which marks and margins are sized. A long page goes by its width: nobody sees all of it at once. */
export const sideOf = (width: number, height: number): number => Math.max(width, Math.min(height, width * LONG));
export const lineOf = (m: Pick<Mark, 'size'>, unit: number): number => [2.5, 4, 7][m.size - 1]! * unit;
export const wordsOf = (m: Pick<Mark, 'size'>, unit: number): number => [16, 24, 38][m.size - 1]! * unit;
export const stepOf = (m: Pick<Mark, 'size'>, unit: number): number => [12, 17, 26][m.size - 1]! * unit;
const FONT = '"Inter Variable", Inter, system-ui, "Segoe UI", sans-serif';

/** The numbers of the steps, in the order they were put down: taking one away numbers the rest anew. */
export const stepNumber = (marks: readonly Mark[], id: string): number => marks.filter((m) => m.kind === 'step').findIndex((m) => m.id === id) + 1;
/** Ink that reads on this colour. */
const inkOn = (color: string): string => {
  const n = parseInt(color.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 160 ? '#111111' : '#ffffff';
};

/** The mark under a point, the topmost first; `reach` is how near a line counts as on it. */
export function markAt(marks: readonly Mark[], x: number, y: number, unit: number, measure: (m: Mark) => number, reach = 8 * unit): Mark | null {
  const near = (ax: number, ay: number, bx: number, by: number) => {
    const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
    return Math.hypot(x - ax - t * dx, y - ay - t * dy);
  };
  for (const m of [...marks].reverse()) {
    const b = boxOf(m), within = lineOf(m, unit) / 2 + reach;
    const inside = x >= b.x - within && x <= b.x + b.w + within && y >= b.y - within && y <= b.y + b.h + within;
    if (m.kind === 'arrow' && near(m.x, m.y, m.x2, m.y2) <= within) return m;
    if (m.kind === 'pen' && m.points?.some((_, i, p) => i % 2 === 0 && i + 3 < p.length && near(p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!) <= within)) return m;
    if (m.kind === 'step' && Math.hypot(x - m.x, y - m.y) <= stepOf(m, unit) + reach / 2) return m;
    if (m.kind === 'text') { const s = wordsOf(m, unit), lines = (m.text ?? '').split('\n').length; if (x >= m.x - reach && x <= m.x + measure(m) + reach && y >= m.y - reach && y <= m.y + s * 1.25 * lines + reach) return m; }
    // An outline is taken by its edge, so what is inside it can be reached; what is filled, anywhere.
    if ((m.kind === 'highlight' || m.kind === 'blur') && inside) return m;
    if ((m.kind === 'box' || m.kind === 'oval' || m.kind === 'spotlight') && inside && !(x > b.x + within && x < b.x + b.w - within && y > b.y + within && y < b.y + b.h - within)) return m;
  }
  return null;
}

/** The mark moved by so much. */
export const movedMark = (m: Mark, dx: number, dy: number): Mark => ({
  ...m, x: m.x + dx, y: m.y + dy, x2: m.x2 + dx, y2: m.y2 + dy, ...(m.points ? { points: m.points.map((p, i) => p + (i % 2 ? dy : dx)) } : {}),
});

type Pen = CanvasRenderingContext2D;

/** Makes a patch unreadable: squares so coarse that nothing can be worked back from them. */
function hide(g: Pen, picture: CanvasImageSource, width: number, height: number, b: ReturnType<typeof boxOf>, unit: number): void {
  const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y));
  const w = Math.min(width - x, Math.ceil(b.w)), h = Math.min(height - y, Math.ceil(b.h));
  if (w < 1 || h < 1) return;
  const cell = Math.max(14 * unit, Math.min(w, h) / 6);
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(w / cell));
  small.height = Math.max(1, Math.round(h / cell));
  const s = small.getContext('2d')!;
  s.imageSmoothingQuality = 'high';
  s.drawImage(picture, x, y, w, h, 0, 0, small.width, small.height);
  g.save();
  g.imageSmoothingEnabled = false;
  g.drawImage(small, x, y, w, h);
  g.restore();
}

function drawArrow(g: Pen, m: Mark, line: number): void {
  const angle = Math.atan2(m.y2 - m.y, m.x2 - m.x), length = Math.hypot(m.x2 - m.x, m.y2 - m.y);
  const head = Math.min(length * 0.6, line * 4.5);
  g.save();
  g.translate(m.x2, m.y2);
  g.rotate(angle);
  // A tail that widens to the head, as a drawn arrow does.
  g.beginPath();
  g.moveTo(-length, 0);
  g.lineTo(-head * 0.8, -line * 0.7);
  g.lineTo(-head, -head * 0.55);
  g.lineTo(0, 0);
  g.lineTo(-head, head * 0.55);
  g.lineTo(-head * 0.8, line * 0.7);
  g.closePath();
  g.lineJoin = 'round';
  g.lineWidth = line * 0.35;
  g.fill();
  g.stroke();
  g.restore();
}

/** The marks over the picture, which is already drawn at 0, 0. `skip` leaves out the one being typed in. */
export function drawMarks(g: Pen, picture: CanvasImageSource, width: number, height: number, marks: readonly Mark[], skip?: string): void {
  const unit = unitOf(width, height);
  // What is hidden comes first, so no mark is lost under it; then the light, then everything drawn.
  for (const m of marks) if (m.kind === 'blur') hide(g, picture, width, height, boxOf(m), unit);
  const lit = marks.filter((m) => m.kind === 'spotlight');
  if (lit.length) {
    g.save();
    g.beginPath();
    g.rect(0, 0, width, height);
    for (const m of lit) { const b = boxOf(m); g.roundRect(b.x, b.y, b.w, b.h, Math.min(8 * unit, b.w / 2, b.h / 2)); }
    g.fillStyle = 'rgba(0, 0, 0, 0.55)';
    g.fill('evenodd');
    g.restore();
  }
  for (const m of marks) {
    if (m.id === skip) continue;
    const line = lineOf(m, unit), b = boxOf(m);
    g.save();
    g.strokeStyle = m.color;
    g.fillStyle = m.color;
    g.lineWidth = line;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    if (m.kind === 'highlight') { g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.45; g.fillRect(b.x, b.y, b.w, b.h); }
    // A soft edge keeps a mark readable on a picture of its own colour.
    else { g.shadowColor = 'rgba(0, 0, 0, 0.28)'; g.shadowBlur = 5 * unit; g.shadowOffsetY = unit; }
    if (m.kind === 'arrow') drawArrow(g, m, line);
    else if (m.kind === 'box') { g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, Math.min(6 * unit, b.w / 2, b.h / 2)); g.stroke(); }
    else if (m.kind === 'oval') { g.beginPath(); g.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2); g.stroke(); }
    else if (m.kind === 'pen' && m.points) { g.beginPath(); for (let i = 0; i + 1 < m.points.length; i += 2) g.lineTo(m.points[i]!, m.points[i + 1]!); g.stroke(); }
    else if (m.kind === 'step') {
      const r = stepOf(m, unit);
      g.beginPath();
      g.arc(m.x, m.y, r, 0, Math.PI * 2);
      g.fill();
      g.shadowColor = 'transparent';
      g.fillStyle = inkOn(m.color);
      g.font = `700 ${r * 1.15}px ${FONT}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(stepNumber(marks, m.id)), m.x, m.y + r * 0.06);
    } else if (m.kind === 'text') {
      const size = wordsOf(m, unit);
      g.font = `650 ${size}px ${FONT}`;
      g.textBaseline = 'top';
      g.shadowColor = 'transparent';
      g.lineWidth = size * 0.18;
      g.strokeStyle = inkOn(m.color);
      (m.text ?? '').split('\n').forEach((words, i) => { const y = m.y + i * size * 1.25 + size * 0.12; g.strokeText(words, m.x, y); g.fillText(words, m.x, y); });
    }
    g.restore();
  }
}

/** How wide a mark's words are. */
export function measureWords(g: Pen, m: Mark, unit: number): number {
  g.save();
  g.font = `650 ${wordsOf(m, unit)}px ${FONT}`;
  const w = Math.max(0, ...(m.text ?? '').split('\n').map((l) => g.measureText(l).width));
  g.restore();
  return w;
}

/** The finished picture: the marks drawn in, cut to its crop, and standing on its background. */
export function drawMarkedUp(picture: CanvasImageSource, width: number, height: number, markup: Markup): HTMLCanvasElement {
  const flat = document.createElement('canvas');
  flat.width = width;
  flat.height = height;
  const f = flat.getContext('2d')!;
  f.drawImage(picture, 0, 0, width, height);
  drawMarks(f, picture, width, height, markup.marks);
  const c = cropIn(markup.crop, width, height);
  const back = markup.background ? backgroundOf(markup.background) : undefined;
  const edge = back ? Math.round(sideOf(c.w, c.h) * 0.06) : 0;
  const out = document.createElement('canvas');
  out.width = c.w + edge * 2;
  out.height = c.h + edge * 2;
  const g = out.getContext('2d')!;
  if (back) {
    const reach = (out.width + out.height) / 4, x = out.width / 2, y = out.height / 2;
    const fill = g.createLinearGradient(x - reach, y - reach, x + reach, y + reach);
    back.stops.forEach((s, i) => fill.addColorStop(i / (back.stops.length - 1), s));
    g.fillStyle = fill;
    g.fillRect(0, 0, out.width, out.height);
    const corner = sideOf(c.w, c.h) * 0.012;
    g.save();
    g.shadowColor = 'rgba(0, 0, 0, 0.4)';
    g.shadowBlur = edge * 0.6;
    g.shadowOffsetY = edge * 0.18;
    g.fillStyle = '#000';
    g.beginPath();
    g.roundRect(edge, edge, c.w, c.h, corner);
    g.fill();
    g.restore();
    g.beginPath();
    g.roundRect(edge, edge, c.w, c.h, corner);
    g.clip();
  }
  g.drawImage(flat, c.x, c.y, c.w, c.h, edge, edge, c.w, c.h);
  return out;
}

/** The crop on whole points inside the picture; all of it when there is none. */
export function cropIn(crop: Markup['crop'], width: number, height: number): { x: number; y: number; w: number; h: number } {
  if (!crop) return { x: 0, y: 0, w: width, h: height };
  const x = Math.min(width - 1, Math.max(0, Math.round(crop.x))), y = Math.min(height - 1, Math.max(0, Math.round(crop.y)));
  return { x, y, w: Math.max(1, Math.min(width - x, Math.round(crop.w))), h: Math.max(1, Math.min(height - y, Math.round(crop.h))) };
}
export const isMarked = (m: Markup): boolean => m.marks.length > 0 || !!m.background || !!m.crop;
