/**
 * CAD's drawings (docs/design/cad-and-3d.md, "Drawings"): a part's front, top and right views and a view from above a
 * corner, laid out on a sheet at a standard scale with its overall sizes and a title block, as a workshop drawing.
 * The kernel draws the views (seen and hidden lines); this lays them out, measures, and writes the sheet as SVG for
 * the screen and print, and as DXF for other CAD programs.
 *
 * Sheet coordinates are millimetres from the sheet's top left, y down.
 */
import type { CadDrawingData, CadDrawingView } from '@mobius/shared';
import type { DrawingSetup } from './cad-format';
import { paperFor } from '../docs/doc-page-setup';
import { notesOf, toleranceWords } from './cad-tolerance';

export type SheetSize = 'A4' | 'A3' | 'Letter' | 'Tabloid';
/** Third angle (America): the top view above the front, the right view to its right. First angle (Europe): the other way. */
export type Projection = 'third' | 'first';
export const SHEETS: Record<SheetSize, { w: number; h: number }> = { A4: { w: 297, h: 210 }, A3: { w: 420, h: 297 }, Letter: { w: 279.4, h: 215.9 }, Tabloid: { w: 431.8, h: 279.4 } };
/** The sheets to choose from, first the ones used where the person is. */
export const sheetsFor = (locale: string): SheetSize[] => (paperFor(locale) === 'letter' ? ['Letter', 'Tabloid', 'A4', 'A3'] : ['A4', 'A3', 'Letter', 'Tabloid']);
/** The scales a drawing is made at, biggest first: 5:1 down to 1:100. */
export const SCALES = [5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 50, 1 / 100] as const;

const BORDER = 10;
const TITLE_W = 110;
const TITLE_H = 24;
/** Room between views, and round them for their sizes. */
const GAP = 22;
const TEXT = 3.5;

export interface SheetLine { points: [number, number][]; hidden: boolean; layer: 'part' | 'hidden' | 'size' | 'frame' }
export interface SheetText { at: [number, number]; text: string; size: number; anchor: 'start' | 'middle' | 'end'; turned?: boolean; layer: 'size' | 'frame' }
export interface SheetArrow { at: [number, number]; way: [number, number] }
export interface Sheet {
  w: number; h: number;
  /** The scale the views are drawn at (2 is twice life size). */
  scale: number;
  lines: SheetLine[];
  texts: SheetText[];
  arrows: SheetArrow[];
}

/** A scale as people write it: 1:2, 1:1, 2:1. */
export function scaleWords(k: number): string {
  return k >= 1 ? `${Math.round(k * 100) / 100}:1` : `1:${Math.round((1 / k) * 100) / 100}`;
}
const mm = (x: number) => `${Math.round(x * 100) / 100}`;

/** The biggest standard scale at which the views fit in the room left by the border and the title block. */
export function pickScale(size: [number, number, number], sheet: SheetSize): number {
  const [w, d, h] = size;
  const { w: sw, h: sh } = SHEETS[sheet];
  // Front (w × h) and right (d × h) side by side, top (w × d) above; the corner view takes what room is left.
  const roomW = sw - 2 * BORDER - 3 * GAP, roomH = sh - 2 * BORDER - TITLE_H - 3 * GAP;
  const needW = w + d, needH = d + h;
  return SCALES.find((k) => needW * k <= roomW && needH * k <= roomH) ?? SCALES[SCALES.length - 1]!;
}

/** The drawing laid out on its sheet. */
export function layOut(drawing: CadDrawingData, { sheet = 'A4', projection = 'third', hidden = true, scale, title = '', date = '', places = true, tolerances }: {
  sheet?: SheetSize; projection?: Projection; hidden?: boolean; scale?: number; title?: string; date?: string; /** Where round holes are, from the left and the bottom of their view. */ places?: boolean; tolerances?: DrawingSetup;
} = {}): Sheet {
  const { w: sw, h: sh } = SHEETS[sheet];
  const k = scale ?? pickScale(drawing.size, sheet);
  const out: Sheet = { w: sw, h: sh, scale: k, lines: [], texts: [], arrows: [] };
  const { front, top, right, iso } = drawing.views;
  const wide = (v: CadDrawingView) => (v.max[0] - v.min[0]) * k, tall = (v: CadDrawingView) => (v.max[1] - v.min[1]) * k;

  // The front view's bottom left corner on the sheet; the others line up with it, as projection asks.
  const left = BORDER + GAP + 4;
  const bottom = sh - BORDER - TITLE_H - GAP;
  const third = projection === 'third';
  const frontAt: [number, number] = [left + (third ? 0 : wide(right) + GAP), third ? bottom : bottom - tall(top) - GAP];
  const place = (v: CadDrawingView, at: [number, number]) => (p: [number, number]): [number, number] => [at[0] + (p[0] - v.min[0]) * k, at[1] - (p[1] - v.min[1]) * k];
  const frontPut = place(front, frontAt);
  const topAt: [number, number] = [frontAt[0], third ? frontAt[1] - tall(front) - GAP : frontAt[1] + GAP + tall(top)];
  const rightAt: [number, number] = [third ? frontAt[0] + wide(front) + GAP : frontAt[0] - GAP - wide(right), frontAt[1]];
  const views: [CadDrawingView, (p: [number, number]) => [number, number], boolean][] = [
    [front, frontPut, hidden], [top, place(top, topAt), hidden], [right, place(right, rightAt), hidden],
  ];
  // The corner view in the room above the right view (third angle) or above the row of views (first angle), at the
  // views' scale when it fits there, smaller when it does not, and left out when it would be too small to read.
  const roomX0 = third ? topAt[0] + wide(top) + GAP : BORDER + 8, roomX1 = sw - BORDER - 8;
  const roomY0 = BORDER + 8, roomY1 = frontAt[1] - tall(front) - GAP;
  const iw = Math.max(1e-6, iso.max[0] - iso.min[0]), ih = Math.max(1e-6, iso.max[1] - iso.min[1]);
  const isoK = Math.min(k, (roomX1 - roomX0) / iw, (roomY1 - roomY0) / ih);
  if (isoK > 0 && isoK * Math.max(iw, ih) >= 25) {
    const at: [number, number] = [(roomX0 + roomX1 - iw * isoK) / 2, (roomY0 + roomY1 + ih * isoK) / 2];
    views.push([iso, (p) => [at[0] + (p[0] - iso.min[0]) * isoK, at[1] - (p[1] - iso.min[1]) * isoK], false]);
  }
  for (const [v, put, withHidden] of views) {
    for (const l of v.lines) {
      if (l.hidden && !withHidden) continue;
      const pts: [number, number][] = [];
      for (let i = 0; i + 1 < l.points.length; i += 2) pts.push(put([l.points[i]!, l.points[i + 1]!]));
      out.lines.push({ points: pts, hidden: l.hidden, layer: l.hidden ? 'hidden' : 'part' });
    }
  }

  // Overall sizes: width under the front, height to its left, depth to the left of the top (or right) view.
  const [w, d, h] = drawing.size;
  const marked = (key: string, value: number) => toleranceWords(tolerances?.sizes?.[key], value);
  const f0 = frontPut([front.min[0], front.min[1]]), f1 = frontPut([front.max[0], front.max[1]]);
  dimension(out, [f0[0], f0[1]], [f1[0], f0[1]], [0, 1], 10, w, marked('width', w));
  dimension(out, [f0[0], f0[1]], [f0[0], f1[1]], [-1, 0], 10, h, marked('height', h));
  const tv = views[1]![1], t0 = tv([top.min[0], top.min[1]]), t1 = tv([top.max[0], top.max[1]]);
  dimension(out, [t0[0], t0[1]], [t0[0], t1[1]], [-1, 0], 10, d, marked('depth', d));

  // Round holes and bosses, in each view they are seen round from: one leader for those of a size (4× ⌀6), a cross on
  // each middle, and where the middles are from the view's left and bottom.
  // The middles' places go first: the leaders' words keep clear of them.
  const rounds = views.slice(0, 3).map(([v, put]) => ({ v, put, round: holesOf(v) }));
  for (const { v, put, round } of rounds) {
    for (const c of round) {
      const [x, y] = put(c.centre), half = Math.min(2, c.r * k * 0.4);
      out.lines.push({ points: [[x - half, y], [x + half, y]], hidden: false, layer: 'size' }, { points: [[x, y - half], [x, y + half]], hidden: false, layer: 'size' });
    }
    // Away from the front view's own sizes: in first angle the top view lies under them and the right view beside them.
    if (places && round.length) placesOf(out, v, put, round, { under: !third && v === top, left: !third && v === right });
  }
  const taken = [...out.texts.map(boxOf), ...out.lines.flatMap((l) => l.points.slice(1).map((b, i): Box => { const a = l.points[i]!; return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; }))];
  let called = 0;
  for (const { put, round } of rounds) {
    const bySize = new Map<number, Hole[]>();
    for (const c of round) bySize.set(sizeOf(c), [...(bySize.get(sizeOf(c)) ?? []), c]);
    for (const [across, those] of bySize) {
      if (called++ >= 12) break;
      const text = `${those.length > 1 ? `${those.length}× ` : ''}⌀${mm(across)}${marked(`d${mm(across)}`, across)}`;
      // From the one furthest up and to the right, where there is most room; the shortest leader whose words lie over nothing.
      const c = those.reduce((a, b) => (b.centre[0] + b.centre[1] > a.centre[0] + a.centre[1] ? b : a));
      const { edge, elbow, way, at } = leader(put(c.centre), c.r * k, text, taken, out);
      out.lines.push({ points: [edge, elbow, [elbow[0] + way[0] * at.wide, elbow[1]]], hidden: false, layer: 'size' });
      out.arrows.push({ at: edge, way: [-way[0] * Math.SQRT1_2, -way[1] * Math.SQRT1_2] });
      out.texts.push({ at: [elbow[0] + way[0], elbow[1] - 1], text, size: TEXT, anchor: way[0] > 0 ? 'start' : 'end', layer: 'size' });
      taken.push(at.box);
    }
  }

  const notes = notesOf(tolerances);
  if (notes) out.texts.push({ at: [sw - BORDER - 1.5, sh - BORDER - TITLE_H - 2.5], text: notes, size: 2.8, anchor: 'end', layer: 'frame' });
  frame(out, title, k, projection, date);
  return out;
}

type Box = [number, number, number, number];
const wideOf = (text: string, size: number) => text.length * size * 0.58;
function boxOf(t: SheetText): Box {
  const wide = wideOf(t.text, t.size), [x, y] = t.at;
  // Turned words run up from their place.
  if (t.turned) { const y1 = t.anchor === 'middle' ? y + wide / 2 : t.anchor === 'end' ? y + wide : y; return [x - t.size * 0.8, y1 - wide, x + 0.5, y1]; }
  const x0 = t.anchor === 'start' ? x : t.anchor === 'end' ? x - wide : x - wide / 2;
  return [x0, y - t.size * 0.8, x0 + wide, y + 0.5];
}
/** A leader off a circle at 45°, with room for its words: the shortest that lies over the least. */
function leader(centre: [number, number], r: number, text: string, taken: readonly Box[], sheet: Sheet) {
  const wide = wideOf(text, TEXT) + 2;
  const over = (b: Box) => taken.filter((o) => o[0] < b[2] && o[2] > b[0] && o[1] < b[3] && o[3] > b[1]).length + (b[0] < BORDER || b[1] < BORDER || b[2] > sheet.w - BORDER || b[3] > sheet.h - BORDER ? 100 : 0);
  let best: { edge: [number, number]; elbow: [number, number]; way: [number, number]; at: { box: Box; wide: number } } | null = null, least = Infinity;
  for (let long = 6; long <= 46; long += 2) for (const way of [[1, -1], [-1, -1], [1, 1], [-1, 1]] as [number, number][]) {
    const edge: [number, number] = [centre[0] + way[0] * r * Math.SQRT1_2, centre[1] + way[1] * r * Math.SQRT1_2], elbow: [number, number] = [edge[0] + way[0] * long, edge[1] + way[1] * long];
    const x = way[0] > 0 ? elbow[0] : elbow[0] - wide, box: Box = [x, elbow[1] - TEXT - 1, x + wide, elbow[1] + 0.5], score = over(box) + long / 200;
    if (score < least) { least = score; best = { edge, elbow, way, at: { box, wide } }; }
  }
  return best!;
}
type Hole = { centre: [number, number]; r: number };
const sizeOf = (c: Hole): number => Math.round(c.r * 200) / 100;
/** The whole circles seen in a view, each once (a hole's two rims are one over the other). */
export function holesOf(v: CadDrawingView): Hole[] {
  const out: Hole[] = [];
  for (const l of v.lines) {
    if (l.hidden || l.points.length < 16 || out.length >= 60) continue;
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < l.points.length; i += 2) pts.push([l.points[i]!, l.points[i + 1]!]);
    const c = circleOf(pts);
    if (c && !out.some((o) => sizeOf(o) === sizeOf(c) && Math.hypot(o.centre[0] - c.centre[0], o.centre[1] - c.centre[1]) < 0.01)) out.push(c);
  }
  return out;
}
/** Each round size on the drawing once, smallest first: what a tolerance is given to. */
export const roundSizes = (d: CadDrawingData): number[] => [...new Set([d.views.front, d.views.top, d.views.right].flatMap((v) => holesOf(v).map(sizeOf)))].sort((a, b) => a - b);

/** How far the middles are from the view's left edge, over it (or `under`), and from its bottom, at its right (or `left`): a line and a number for each, 0 at the edge. */
function placesOf(out: Sheet, v: CadDrawingView, put: (p: [number, number]) => [number, number], round: readonly Hole[], { under, left }: { under: boolean; left: boolean }): void {
  const once = (all: number[]) => [...new Set(all.map((x) => Math.round(x * 100) / 100))].sort((a, b) => a - b);
  const line = (points: [number, number][]) => out.lines.push({ points, hidden: false, layer: 'size' });
  const [x0, y0] = v.min, [x1, y1] = put(v.max), [xa, ya] = put(v.min);
  // The edge each row stands at, and which way it goes from there.
  const row = under ? ya : y1, down = under ? 1 : -1, side = left ? xa : x1, away = left ? -1 : 1;
  // Numbers nearer than this on the sheet would lie over one another: the next is moved along, its line bent to it.
  const APART = 3.4;
  const spread = (at: number[], way: 1 | -1) => at.reduce<number[]>((all, p) => { const last = all.at(-1); all.push(last === undefined || (p - last) * way >= APART ? p : last + APART * way); return all; }, []);
  const xs = [0, ...once(round.map((c) => c.centre[0] - x0))].slice(0, 13), ys = [0, ...once(round.map((c) => c.centre[1] - y0))].slice(0, 13);
  const sx = xs.map((x) => put([x0 + x, y0])[0]), sy = ys.map((y) => put([x0, y0 + y])[1]);
  spread(sx, 1).forEach((to, i) => {
    line([[sx[i]!, row + down * 1.5], [sx[i]!, row + down * 3], [to, row + down * 5], [to, row + down * 6]]);
    out.texts.push({ at: [to + 1, row + down * 6.8], text: mm(xs[i]!), size: 2.8, anchor: under ? 'end' : 'start', turned: true, layer: 'size' });
  });
  spread(sy, -1).forEach((to, i) => {
    line([[side + away * 1.5, sy[i]!], [side + away * 3, sy[i]!], [side + away * 5, to], [side + away * 6, to]]);
    out.texts.push({ at: [side + away * 6.8, to + 1], text: mm(ys[i]!), size: 2.8, anchor: left ? 'end' : 'start', layer: 'size' });
  });
}

/** A closed line that is a whole circle: its centre and radius; or null. */
export function circleOf(pts: [number, number][]): { centre: [number, number]; r: number } | null {
  const first = pts[0]!, last = pts[pts.length - 1]!;
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 1e-3) return null;
  // The last point is the first again: counted once.
  const ring = pts.slice(0, -1);
  const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length, cy = ring.reduce((a, p) => a + p[1], 0) / ring.length;
  const rs = pts.map((p) => Math.hypot(p[0] - cx, p[1] - cy));
  const r = rs.reduce((a, b) => a + b, 0) / rs.length;
  if (r < 1e-3 || rs.some((x) => Math.abs(x - r) > Math.max(0.01, r * 0.01))) return null;
  return { centre: [cx, cy], r };
}

/** A size between two points on the sheet, set off `away` mm on the side `side`, reading `value` mm. */
function dimension(out: Sheet, a: [number, number], b: [number, number], side: [number, number], away: number, value: number, tolerance = ''): void {
  const off = (p: [number, number], by: number): [number, number] => [p[0] + side[0] * by, p[1] + side[1] * by];
  // Extension lines from just off the part to a little past the size line.
  out.lines.push({ points: [off(a, 1.5), off(a, away + 2)], hidden: false, layer: 'size' });
  out.lines.push({ points: [off(b, 1.5), off(b, away + 2)], hidden: false, layer: 'size' });
  const p = off(a, away), q = off(b, away);
  const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
  // Too short for its arrows inside: they point in from outside, on the line run on past both ends.
  const outside = l < 12;
  const ux = dx / l, uy = dy / l;
  out.lines.push({ points: outside ? [[p[0] - ux * 6, p[1] - uy * 6], [q[0] + ux * 6, q[1] + uy * 6]] : [p, q], hidden: false, layer: 'size' });
  out.arrows.push(outside ? { at: p, way: [ux, uy] } : { at: p, way: [-ux, -uy] }, outside ? { at: q, way: [-ux, -uy] } : { at: q, way: [ux, uy] });
  const upright = Math.abs(dy) > Math.abs(dx);
  const mid: [number, number] = [(p[0] + q[0]) / 2 + side[0] * 1.6, (p[1] + q[1]) / 2 + (upright ? 0 : side[1] > 0 ? 4.2 : -1.6)];
  out.texts.push({ at: mid, text: mm(value) + tolerance, size: TEXT, anchor: 'middle', turned: upright, layer: 'size' });
}

/** The border and the title block: name, scale, units, projection, date. */
function frame(out: Sheet, title: string, k: number, projection: Projection, date: string): void {
  const { w, h } = out;
  const box = (x0: number, y0: number, x1: number, y1: number) => out.lines.push({ points: [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]], hidden: false, layer: 'frame' });
  box(BORDER, BORDER, w - BORDER, h - BORDER);
  const x0 = w - BORDER - TITLE_W, y0 = h - BORDER - TITLE_H;
  box(x0, y0, w - BORDER, h - BORDER);
  out.lines.push({ points: [[x0, y0 + 12], [w - BORDER, y0 + 12]], hidden: false, layer: 'frame' });
  for (const x of [x0 + 30, x0 + 60, x0 + 85]) out.lines.push({ points: [[x, y0 + 12], [x, h - BORDER]], hidden: false, layer: 'frame' });
  out.texts.push({ at: [x0 + 3, y0 + 8.5], text: title || 'Part', size: 5, anchor: 'start', layer: 'frame' });
  const cells: [string, string][] = [['Scale', scaleWords(k)], ['Units', 'mm'], ['Projection', projection === 'third' ? 'Third angle' : 'First angle'], ['Date', date]];
  const xs = [x0, x0 + 30, x0 + 60, x0 + 85, w - BORDER];
  cells.forEach(([label, value], i) => {
    out.texts.push({ at: [xs[i]! + 2, y0 + 16], text: label, size: 2.2, anchor: 'start', layer: 'frame' });
    out.texts.push({ at: [xs[i]! + 2, y0 + 21.5], text: value, size: 3, anchor: 'start', layer: 'frame' });
  });
}

/** The arrowhead of a size line as a closed triangle, 3 mm long. */
export function arrowPoints(a: SheetArrow): [number, number][] {
  const [ux, uy] = a.way, [x, y] = a.at;
  const back: [number, number] = [x - ux * 3, y - uy * 3];
  return [[x, y], [back[0] - uy * 0.9, back[1] + ux * 0.9], [back[0] + uy * 0.9, back[1] - ux * 0.9]];
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The sheet as an SVG file, in millimetres. */
export function toSvg(s: Sheet): string {
  const path = (p: [number, number][]) => p.map((q, i) => `${i ? 'L' : 'M'}${mm(q[0])} ${mm(q[1])}`).join('');
  const stroke = { part: 'stroke="#000" stroke-width="0.5"', hidden: 'stroke="#000" stroke-width="0.25" stroke-dasharray="2 1"', size: 'stroke="#000" stroke-width="0.18"', frame: 'stroke="#000" stroke-width="0.35"' };
  const lines = s.lines.map((l) => `<path d="${path(l.points)}" fill="none" ${stroke[l.layer]}/>`);
  const arrows = s.arrows.map((a) => `<path d="${path(arrowPoints(a))}Z" fill="#000"/>`);
  const texts = s.texts.map((t) => `<text x="${mm(t.at[0])}" y="${mm(t.at[1])}" font-size="${t.size}" text-anchor="${t.anchor}"${t.turned ? ` transform="rotate(-90 ${mm(t.at[0])} ${mm(t.at[1])})"` : ''} font-family="Inter, Arial, sans-serif">${esc(t.text)}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s.w}mm" height="${s.h}mm" viewBox="0 0 ${s.w} ${s.h}">\n<rect width="${s.w}" height="${s.h}" fill="#fff"/>\n${[...lines, ...arrows, ...texts].join('\n')}\n</svg>\n`;
}

/** Words as an R12 file has them: its own codes for the signs that are not in its letters. */
const dxfWords = (t: string) => t.replace(/[\r\n]/g, ' ').replace(/⌀/g, '%%c').replace(/±/g, '%%p').replace(/−/g, '-').replace(/×/g, 'x').replace(/µ/g, 'u');

/**
 * The sheet as a DXF file (AutoCAD R12, ASCII), in millimetres with y up as DXF has it: the part's lines on PART,
 * hidden lines dashed on HIDDEN, sizes on SIZES, the border and title block on FRAME.
 */
export function toDxf(s: Sheet): string {
  const out: string[] = [];
  const put = (...pairs: (string | number)[]) => { for (let i = 0; i < pairs.length; i += 2) out.push(String(pairs[i]), typeof pairs[i + 1] === 'number' ? fmt(pairs[i + 1] as number) : String(pairs[i + 1])); };
  const fmt = (x: number) => (Number.isInteger(x) ? String(x) : String(Math.round(x * 10000) / 10000));
  const y = (v: number) => s.h - v;
  const layers: [string, string][] = [['PART', 'CONTINUOUS'], ['HIDDEN', 'DASHED'], ['SIZES', 'CONTINUOUS'], ['FRAME', 'CONTINUOUS']];
  const layerOf = { part: 'PART', hidden: 'HIDDEN', size: 'SIZES', frame: 'FRAME' } as const;
  put(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 9, '$EXTMIN', 10, 0, 20, 0, 9, '$EXTMAX', 10, s.w, 20, s.h, 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'TABLES');
  put(0, 'TABLE', 2, 'LTYPE', 70, 2);
  put(0, 'LTYPE', 2, 'CONTINUOUS', 70, 0, 3, 'Solid line', 72, 65, 73, 0, 40, 0);
  put(0, 'LTYPE', 2, 'DASHED', 70, 0, 3, '__ __ __', 72, 65, 73, 2, 40, 3, 49, 2, 49, -1);
  put(0, 'ENDTAB');
  put(0, 'TABLE', 2, 'LAYER', 70, layers.length);
  for (const [name, type] of layers) put(0, 'LAYER', 2, name, 70, 0, 62, 7, 6, type);
  put(0, 'ENDTAB', 0, 'ENDSEC');
  put(0, 'SECTION', 2, 'ENTITIES');
  for (const l of s.lines) {
    for (let i = 0; i + 1 < l.points.length; i++) {
      const a = l.points[i]!, b = l.points[i + 1]!;
      put(0, 'LINE', 8, layerOf[l.layer], 10, a[0], 20, y(a[1]), 30, 0, 11, b[0], 21, y(b[1]), 31, 0);
    }
  }
  for (const a of s.arrows) {
    const [p, q, r] = arrowPoints(a);
    // A filled triangle: a SOLID's corners go 1, 2, 4, 3.
    put(0, 'SOLID', 8, 'SIZES', 10, p![0], 20, y(p![1]), 30, 0, 11, q![0], 21, y(q![1]), 31, 0, 12, r![0], 22, y(r![1]), 32, 0, 13, r![0], 23, y(r![1]), 33, 0);
  }
  for (const t of s.texts) {
    const justify = t.anchor === 'middle' ? 1 : t.anchor === 'end' ? 2 : 0;
    put(0, 'TEXT', 8, t.layer === 'size' ? 'SIZES' : 'FRAME', 10, t.at[0], 20, y(t.at[1]), 30, 0, 40, t.size, 1, dxfWords(t.text));
    if (t.turned) put(50, 90);
    if (justify) put(72, justify, 11, t.at[0], 21, y(t.at[1]), 31, 0);
  }
  put(0, 'ENDSEC', 0, 'EOF');
  return `${out.join('\n')}\n`;
}
