/**
 * The making of (docs/guide/the-making-of.md): a film of a space's work growing from nothing to what it is now, drawn
 * from the versions Mobius already keeps. This file is the film itself: when each piece is on screen, where the camera
 * is, and the picture at any moment, so the same film plays in the window and is written out frame by frame.
 */
import type { AppId } from '../../apps';

export type Shape = 'wide' | 'tall' | 'square';
export const SHAPES: Record<Shape, readonly [number, number]> = { wide: [1920, 1080], tall: [1080, 1920], square: [1080, 1080] };
/** How long a film can be, in seconds, and the most pieces that fit in it without rushing. */
export const LENGTHS = [15, 30, 60, 120] as const;
export type Length = (typeof LENGTHS)[number];
const MOST: Record<Length, number> = { 15: 4, 30: 6, 60: 9, 120: 16 };
export const FILM_FPS = 30;

/** One file in the film. It draws itself, `u` (0 to 1) of the way from nothing to finished, `rest` (0 to 1) once it is seen among the others. */
export interface Piece {
  app: AppId;
  name: string;
  size: readonly [number, number];
  /** When it stood at each point kept, oldest first, and how much of its growing each takes (adding up to 1). */
  whens: readonly number[];
  shares: readonly number[];
  draw: (g: CanvasRenderingContext2D, u: number, rest: number) => void;
}

interface Placed { piece: Piece; x: number; y: number; from: number; to: number }
interface View { at: number; x: number; y: number; w: number }
export interface Film { title: string; ending: string; seconds: number; size: readonly [number, number]; placed: Placed[]; views: View[]; opening: number; all: number; closing: number }

export const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
/** How far `t` is from `a` to `b`, 0 to 1. */
export const part = (t: number, a: number, b: number) => (b <= a ? Number(t >= b) : clamp((t - a) / (b - a)));
export const easeOut = (x: number) => 1 - (1 - clamp(x)) ** 3;
const easeBoth = (x: number) => { const k = clamp(x); return k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; };
export const mix = (a: number, b: number, x: number) => a + (b - a) * x;

/** The pieces a film of this length has room for: the ones that changed most, in the order they were begun. */
export function chosen(pieces: readonly Piece[], seconds: Length): Piece[] {
  return [...pieces].sort((a, b) => b.whens.length - a.whens.length).slice(0, MOST[seconds]).sort((a, b) => a.whens[0]! - b.whens[0]!);
}

const COUNTS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const FIRST: Partial<Record<string, string>> = { notes: 'note', docs: 'draft', sheets: 'row', slides: 'slide', design: 'sketch', board: 'idea', scene: 'shape', cad: 'part', photo: 'picture' };

/** "Five weeks, from first note to last change". */
export function endingOf(pieces: readonly Piece[]): string {
  const first = [...pieces].sort((a, b) => a.whens[0]! - b.whens[0]!)[0];
  if (!first) return '';
  const hours = (Math.max(...pieces.map((p) => p.whens.at(-1)!)) - first.whens[0]!) / 3_600_000;
  const [n, word] = hours >= 24 * 60 ? [hours / (24 * 30.4), 'month'] : hours >= 24 * 14 ? [hours / (24 * 7), 'week'] : hours >= 24 ? [hours / 24, 'day'] : hours >= 1 ? [hours, 'hour'] : [0, ''];
  const count = Math.round(n);
  const from = `from first ${FIRST[first.app] ?? 'draft'} to last change`;
  return count === 0 ? from.replace(/^f/, 'F') : `${COUNTS[count] ?? count} ${word}${count === 1 ? '' : 's'}, ${from}`;
}

const GAP = 130;
/** Where the pieces lie: columns filled in turn, each as short as it can be, so all of them fit the film's shape at the end. */
function lay(pieces: readonly Piece[], shape: Shape): { x: number; y: number }[] {
  const n = pieces.length;
  const columns = Math.max(1, shape === 'wide' ? Math.ceil(n / 2) : shape === 'square' ? Math.ceil(Math.sqrt(n)) : Math.round(Math.sqrt(n / 2)));
  const width = Math.max(...pieces.map((p) => p.size[0]));
  const heights = Array<number>(columns).fill(0);
  const inColumn = pieces.map((p, i) => {
    const c = i < columns ? i : heights.indexOf(Math.min(...heights));
    const y = heights[c]!;
    heights[c] = y + p.size[1] + GAP;
    return { c, y };
  });
  const tallest = Math.max(...heights);
  return inColumn.map(({ c, y }, i) => ({ x: c * (width + GAP) + (width - pieces[i]!.size[0]) / 2, y: y + (tallest - heights[c]!) / 2 }));
}

/** How wide a view shows `w` by `h` whole, with air round it and room for the date below. */
const fit = (w: number, h: number, [fw, fh]: readonly [number, number], air: number) => Math.max(w * air, fw * 0.48, (h * air * fw) / (fh * 0.86));

export function planFilm(title: string, pieces: readonly Piece[], seconds: Length, shape: Shape): Film {
  const size = SHAPES[shape], places = pieces.length > 0 ? lay(pieces, shape) : [];
  const opening = Math.min(1.8, seconds * 0.07), closing = seconds - Math.min(3, seconds * 0.13), all = closing - Math.max(1.8, seconds * 0.08);
  // What changed more is on screen longer, but nothing is a flash.
  const weights = pieces.map((p) => 1 + Math.sqrt(p.whens.length) * 0.45), sum = weights.reduce((a, b) => a + b, 0);
  let t = opening;
  const placed = pieces.map((piece, i): Placed => { const from = t; t += ((all - opening) * weights[i]!) / sum; return { piece, ...places[i]!, from, to: t }; });
  const views: View[] = [];
  placed.forEach((p, i) => {
    const [w, h] = p.piece.size, x = p.x + w / 2, y = p.y + h / 2, near = fit(w, h, size, 1.24), move = i === 0 ? 0 : Math.min(1.1, (p.to - p.from) * 0.3);
    views.push({ at: p.from + move, x, y, w: near }, { at: p.to, x, y, w: near * 0.94 });
  });
  if (placed.length > 0) {
    const left = Math.min(...placed.map((p) => p.x)), right = Math.max(...placed.map((p) => p.x + p.piece.size[0]));
    const top = Math.min(...placed.map((p) => p.y)), bottom = Math.max(...placed.map((p) => p.y + p.piece.size[1]));
    const wide = fit(right - left, bottom - top, size, 1.12), x = (left + right) / 2, y = (top + bottom) / 2;
    views.push({ at: all + Math.min(1.6, (closing - all) * 0.7), x, y, w: wide }, { at: seconds, x, y, w: wide * 0.96 });
  }
  return { title, ending: endingOf(pieces), seconds, size, placed, views, opening, all, closing };
}

/** The film's parts, for cutting it into shots in Video. */
export function shotsOf(film: Film): { name: string; from: number; to: number }[] {
  return [{ name: 'Title', from: 0, to: film.opening }, ...film.placed.map((p) => ({ name: p.piece.name, from: p.from, to: p.to })), { name: 'Everything', from: film.all, to: film.seconds }].filter((s) => s.to - s.from > 0.05);
}

function viewAt(film: Film, t: number): Omit<View, 'at'> {
  const next = film.views.findIndex((v) => v.at > t);
  if (next === 0 || film.views.length === 0) return film.views[0] ?? { x: 0, y: 0, w: 1000 };
  if (next < 0) return film.views.at(-1)!;
  const a = film.views[next - 1]!, b = film.views[next]!, u = part(t, a.at, b.at);
  // Pushing in on a piece is steady; going from one to the next starts and stops gently. A distance is a ratio.
  const k = a.x === b.x && a.y === b.y ? u : easeBoth(u);
  return { x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), w: a.w * (b.w / a.w) ** k };
}

/** The film's own paper and ink: a film looks the same whatever theme it was made in. */
const PAPER = { top: '#fdebdc', bottom: '#fbf9f5', ink: '#1b1b1a', soft: '#676661', line: 'rgba(0, 0, 0, .1)' };
export const CARD_INK = PAPER.ink, CARD_SOFT = PAPER.soft;
let face: string | null = null;
const family = () => (face ??= (typeof document === 'undefined' ? '' : getComputedStyle(document.body).fontFamily) || 'system-ui, sans-serif');
export const font = (px: number, weight = 400) => `${weight} ${px}px ${family()}`;

const DAY = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric' });

/** The moment a piece is shown at, `u` of the way through its growing. */
export function whenAt(p: Piece, u: number): number {
  let gone = 0;
  for (let i = 0; i < p.shares.length; i++) {
    gone += p.shares[i]!;
    if (u < gone) return p.whens[i]!;
  }
  return p.whens.at(-1)!;
}

/** Part of its time on screen a piece grows for; then it stands finished a moment. */
const GROWS = 0.86;
const grown = (p: Placed, t: number) => part(t, p.from, p.from + (p.to - p.from) * GROWS);

/** The film at `t` seconds, on a canvas of any size with the film's shape. */
export function drawFilm(g: CanvasRenderingContext2D, film: Film, t: number): void {
  const [w, h] = film.size, scale = g.canvas.width / w;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.globalAlpha = 1;
  const sky = g.createLinearGradient(0, 0, 0, h * 0.7);
  sky.addColorStop(0, PAPER.top);
  sky.addColorStop(1, PAPER.bottom);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';

  const out = easeOut(part(t, film.closing, film.closing + 0.8)), shown = easeOut(part(t, film.opening * 0.8, film.opening * 0.8 + 0.4)) * (1 - 0.94 * out);
  const v = viewAt(film, t), z = w / v.w, left = w / 2 - v.x * z, top = h * 0.47 - v.y * z, rest = easeBoth(part(t, film.all, film.all + 1));
  for (const p of film.placed) {
    const [pw, ph] = p.piece.size, come = easeOut(part(t, p.from, p.from + 0.6));
    if (come === 0 || shown === 0) continue;
    const x = left + p.x * z, y = top + (p.y + (1 - come) * 46) * z;
    if (x > w || y > h || x + pw * z < 0 || y + ph * z < 0) continue;
    g.save();
    g.globalAlpha = come * shown;
    g.translate(x, y);
    g.scale(z, z);
    g.shadowColor = 'rgba(70, 45, 20, .18)';
    g.shadowBlur = 60 * z * scale;
    g.shadowOffsetY = 24 * z * scale;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.roundRect(0, 0, pw, ph, 18);
    g.fill();
    g.shadowColor = 'transparent';
    g.clip();
    p.piece.draw(g, grown(p, t), rest);
    g.restore();
  }

  // The day, how far the film is, and the app.
  const bar = part(t, film.opening, film.opening + 0.5) * (1 - part(t, film.closing - 0.4, film.closing));
  const now = film.placed.findLast((p) => t >= p.from);
  if (bar > 0 && now) {
    const k = Math.min(w, h) / 1080, side = 72 * k, base = h - 56 * k;
    g.globalAlpha = bar;
    g.font = font(26 * k, 600);
    g.fillStyle = PAPER.ink;
    const day = DAY.format(whenAt(now.piece, grown(now, t)));
    g.fillText(day, side, base);
    const name = t >= film.all ? 'Everything' : now.piece.name, room = 250 * k;
    g.font = font(26 * k, 500);
    g.fillStyle = PAPER.soft;
    g.textAlign = 'right';
    g.fillText(clipped(g, name, room), w - side, base);
    g.textAlign = 'left';
    const a = side + 230 * k, b = w - side - room - 30 * k, y = base - 9 * k;
    g.fillStyle = PAPER.line;
    g.fillRect(a, y, b - a, 4 * k);
    g.fillStyle = PAPER.ink;
    g.fillRect(a, y, (b - a) * part(t, film.opening, film.all), 4 * k);
  }

  const start = 1 - easeOut(part(t, film.opening * 0.72, film.opening));
  if (start > 0) words(g, film, start, film.title, 'The making of', true);
  if (out > 0) words(g, film, out, film.title, film.ending, false);
  g.globalAlpha = 1;
}

/** `text`, shortened with an ellipsis to fit. */
export function clipped(g: CanvasRenderingContext2D, text: string, room: number): string {
  if (g.measureText(text).width <= room) return text;
  let n = text.length;
  while (n > 1 && g.measureText(`${text.slice(0, n)}…`).width > room) n--;
  return `${text.slice(0, n).trimEnd()}…`;
}

function words(g: CanvasRenderingContext2D, { size: [w, h] }: Film, alpha: number, title: string, small: string, above: boolean): void {
  const k = Math.min(w, h) / 1080;
  g.globalAlpha = alpha;
  g.textAlign = 'center';
  let px = 112 * k;
  g.font = font(px, 700);
  const wide = g.measureText(title).width;
  px = Math.max(48 * k, Math.min(px, (px * w * 0.86) / Math.max(1, wide)));
  g.font = font(px, 700);
  g.fillStyle = PAPER.ink;
  g.fillText(clipped(g, title, w * 0.9), w / 2, h / 2 + px * 0.3);
  g.font = font(34 * k, 500);
  g.fillStyle = PAPER.soft;
  g.fillText(clipped(g, small, w * 0.9), w / 2, above ? h / 2 - px * 0.95 : h / 2 + px * 0.95);
  g.textAlign = 'left';
}
