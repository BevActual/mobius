/**
 * A DXF drawing brought into CAD as drawn shapes (the way Fusion's and Onshape's "insert DXF" make sketches): every
 * closed outline in it becomes a prism, the outlines inside others cut through them as holes. Read: LWPOLYLINE,
 * POLYLINE/VERTEX (with their arcs, DXF's bulges), LINE and ARC (joined end to end into loops), and CIRCLE. Splines,
 * ellipses, text and blocks are left out and counted, so the person is told.
 */
import { freshId, type Part, type Shape, type Vec3 } from './cad-format';

export type Pt = [number, number];
/** A closed outline: its corners, and each edge's bow (edge i runs from corner i to the next; 0 straight). */
export interface Loop { points: Pt[]; bulges: number[] }
/** What a drawing gave: its closed outlines in mm, how many open ends were left over, and what was left out. */
export interface DxfDrawing { loops: Loop[]; open: number; skipped: Record<string, number>; unit: string }

/** The most corners one drawn shape keeps (the part file's limit). */
export const MAX_CORNERS = 500;
const MAX_LOOPS = 200;

/** $INSUNITS: how many mm one drawing unit is, and its name. Unitless drawings are taken as mm. */
const UNITS: Record<number, [number, string]> = { 1: [25.4, 'in'], 2: [304.8, 'ft'], 4: [1, 'mm'], 5: [10, 'cm'], 6: [1000, 'm'], 8: [0.0254, 'mil'], 9: [0.001, 'µm'], 10: [914.4, 'yd'] };

/** The file as (code, value) pairs. */
function pairs(text: string): [number, string][] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const out: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt(lines[i]!.trim(), 10);
    if (!Number.isFinite(code)) break;
    out.push([code, lines[i + 1]!.trim()]);
  }
  return out;
}

/** One entity: its type and its codes in order. */
interface Entity { type: string; codes: [number, string][] }

function entitiesOf(p: [number, string][]): { entities: Entity[]; insunits: number } {
  const entities: Entity[] = [];
  let section = '';
  let insunits = 0;
  let current: Entity | null = null;
  for (let i = 0; i < p.length; i++) {
    const [code, value] = p[i]!;
    if (code === 0 && value === 'SECTION') { const name = p[i + 1]; section = name && name[0] === 2 ? name[1] : ''; current = null; i++; continue; }
    if (code === 0 && value === 'ENDSEC') { section = ''; current = null; continue; }
    if (section === 'HEADER' && code === 9 && value === '$INSUNITS') { const v = p[i + 1]; if (v) insunits = Number.parseInt(v[1], 10) || 0; continue; }
    if (section !== 'ENTITIES') continue;
    if (code === 0) { current = { type: value, codes: [] }; entities.push(current); continue; }
    current?.codes.push([code, value]);
  }
  return { entities, insunits };
}

const num = (codes: [number, string][], code: number, fallback = 0): number => {
  const hit = codes.find(([c]) => c === code);
  const v = hit ? Number.parseFloat(hit[1]) : Number.NaN;
  return Number.isFinite(v) ? v : fallback;
};
/** Drawn from below (extrusion z < 0, as some programs write mirrored arcs): x runs the other way. */
const flipped = (codes: [number, string][]) => num(codes, 230, 1) < 0;

/** A piece of outline: its points, and the bow of each edge between them (one fewer than the points). */
interface Piece { points: Pt[]; bulges: number[] }

/** The vertices of an LWPOLYLINE: each 10 starts a vertex, its 20 and 42 (the bow to the next vertex) follow. */
function lwVertices(codes: [number, string][]): { points: Pt[]; bulges: number[]; closed: boolean } {
  const points: Pt[] = [];
  const bulges: number[] = [];
  let closed = false;
  for (const [code, value] of codes) {
    const v = Number.parseFloat(value);
    if (code === 70) closed = (Number.parseInt(value, 10) & 1) === 1;
    else if (code === 10) { points.push([Number.isFinite(v) ? v : 0, 0]); bulges.push(0); }
    else if (code === 20 && points.length) points[points.length - 1]![1] = Number.isFinite(v) ? v : 0;
    else if (code === 42 && bulges.length) bulges[bulges.length - 1] = Number.isFinite(v) ? v : 0;
  }
  return { points, bulges, closed };
}

/** An arc from its centre, radius and angles (degrees, anticlockwise from start to end) as one bowed edge or two. */
function arcPiece(cx: number, cy: number, r: number, from: number, to: number): Piece {
  let sweep = to - from;
  while (sweep <= 0) sweep += 360;
  while (sweep > 360) sweep -= 360;
  const at = (deg: number): Pt => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];
  // A bulge of an arc near a whole turn grows without end: split past a half turn.
  if (sweep > 180) {
    const mid = from + sweep / 2;
    const b = Math.tan((sweep / 2) * (Math.PI / 180) / 4);
    return { points: [at(from), at(mid), at(from + sweep)], bulges: [b, b] };
  }
  return { points: [at(from), at(from + sweep)], bulges: [Math.tan((sweep * Math.PI) / 180 / 4)] };
}

const reversed = (p: Piece): Piece => ({ points: [...p.points].reverse(), bulges: [...p.bulges].reverse().map((b) => -b) });
const near = (a: Pt, b: Pt, tol: number) => Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol;

/** A closed piece as a loop: the repeated last corner dropped. */
function closeLoop(p: Piece, tol: number): Loop | null {
  const points = [...p.points];
  const bulges = [...p.bulges];
  if (points.length > 1 && near(points[0]!, points[points.length - 1]!, tol)) { points.pop(); }
  else bulges.push(0);
  // Corners on top of each other (a zero-length edge) are merged; their edge's bow goes with them.
  const outP: Pt[] = [], outB: number[] = [];
  for (let i = 0; i < points.length; i++) {
    if (outP.length && near(outP[outP.length - 1]!, points[i]!, tol)) continue;
    outP.push(points[i]!); outB.push(bulges[i] ?? 0);
  }
  if (outP.length > 1 && near(outP[0]!, outP[outP.length - 1]!, tol)) { outP.pop(); outB.pop(); }
  // Two arcs make a round outline; a drawn shape needs three corners, so one arc is split at its middle.
  if (outP.length === 2 && outB[0]) {
    const [a, b] = outP as [Pt, Pt];
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1, sag = outB[0] * (len / 2);
    const mid: Pt = [(a[0] + b[0]) / 2 + (dy / len) * sag, (a[1] + b[1]) / 2 - (dx / len) * sag];
    const half = Math.tan(Math.atan(outB[0]) / 2);
    return { points: [a, mid, b], bulges: [half, half, outB[1] ?? 0] };
  }
  if (outP.length < 3) return null;
  return { points: outP, bulges: outB };
}

/** Open pieces joined end to end into closed loops; what does not close is counted. */
function joinPieces(pieces: Piece[], tol: number): { loops: Loop[]; open: number } {
  const left = [...pieces];
  const loops: Loop[] = [];
  let open = 0;
  while (left.length) {
    let chain = left.shift()!;
    let grew = true;
    while (grew && !near(chain.points[0]!, chain.points[chain.points.length - 1]!, tol)) {
      grew = false;
      const end = chain.points[chain.points.length - 1]!;
      const i = left.findIndex((p) => near(p.points[0]!, end, tol) || near(p.points[p.points.length - 1]!, end, tol));
      if (i < 0) break;
      const next = near(left[i]!.points[0]!, end, tol) ? left[i]! : reversed(left[i]!);
      left.splice(i, 1);
      chain = { points: [...chain.points, ...next.points.slice(1)], bulges: [...chain.bulges, ...next.bulges] };
      grew = true;
    }
    if (chain.points.length > 2 && near(chain.points[0]!, chain.points[chain.points.length - 1]!, tol)) {
      const loop = closeLoop(chain, tol);
      if (loop) loops.push(loop);
    } else open++;
  }
  return { loops, open };
}

/** Reads a DXF drawing's closed outlines, in mm. */
export function readDxf(text: string): DxfDrawing {
  const { entities, insunits } = entitiesOf(pairs(text));
  const [scale, unit] = UNITS[insunits] ?? [1, 'mm'];
  const skipped: Record<string, number> = {};
  const loops: Loop[] = [];
  const pieces: Piece[] = [];
  let extent = 0;
  const see = (pts: Pt[]) => { for (const [x, y] of pts) extent = Math.max(extent, Math.abs(x), Math.abs(y)); };
  const flipX = (p: Piece, flip: boolean): Piece => (flip ? { points: p.points.map(([x, y]) => [-x, y] as Pt), bulges: p.bulges.map((b) => -b) } : p);
  // Old POLYLINE: its VERTEX entities follow it until SEQEND.
  let poly: { piece: Piece; closed: boolean; flip: boolean } | null = null;
  const endPoly = () => {
    if (!poly) return;
    const p = flipX(poly.piece, poly.flip);
    see(p.points);
    if (poly.closed) { p.points.push(p.points[0]!); }
    else p.bulges.pop();
    if (p.points.length > 1) pieces.push(p);
    poly = null;
  };
  for (const e of entities) {
    if (e.type !== 'VERTEX' && e.type !== 'SEQEND') endPoly();
    switch (e.type) {
      case 'LWPOLYLINE': {
        const v = lwVertices(e.codes);
        if (v.points.length < 2) break;
        const p = flipX({ points: v.points, bulges: v.bulges }, flipped(e.codes));
        see(p.points);
        if (v.closed) p.points.push(p.points[0]!);
        else p.bulges.pop();
        pieces.push(p);
        break;
      }
      case 'POLYLINE': {
        const flags = Number.parseInt(e.codes.find(([c]) => c === 70)?.[1] ?? '0', 10) || 0;
        // 3D meshes and polyface meshes (flags 16, 64) are not outlines.
        if (flags & (16 | 64)) { skipped.POLYLINE = (skipped.POLYLINE ?? 0) + 1; break; }
        poly = { piece: { points: [], bulges: [] }, closed: (flags & 1) === 1, flip: flipped(e.codes) };
        break;
      }
      case 'VERTEX':
        if (poly) { poly.piece.points.push([num(e.codes, 10), num(e.codes, 20)]); poly.piece.bulges.push(num(e.codes, 42)); }
        break;
      case 'SEQEND': endPoly(); break;
      case 'LINE': {
        const p: Piece = { points: [[num(e.codes, 10), num(e.codes, 20)], [num(e.codes, 11), num(e.codes, 21)]], bulges: [0] };
        see(p.points);
        pieces.push(p);
        break;
      }
      case 'ARC': {
        const r = num(e.codes, 40);
        if (!(r > 0)) break;
        const p = flipX(arcPiece(num(e.codes, 10), num(e.codes, 20), r, num(e.codes, 50), num(e.codes, 51)), flipped(e.codes));
        see(p.points);
        pieces.push(p);
        break;
      }
      case 'CIRCLE': {
        const r = num(e.codes, 40);
        if (!(r > 0)) break;
        const cx = num(e.codes, 10) * (flipped(e.codes) ? -1 : 1), cy = num(e.codes, 20);
        see([[cx - r, cy - r], [cx + r, cy + r]]);
        // Four quarter circles, anticlockwise from the right.
        const q = Math.tan(Math.PI / 8);
        loops.push({ points: [[cx + r, cy], [cx, cy + r], [cx - r, cy], [cx, cy - r]], bulges: [q, q, q, q] });
        break;
      }
      default:
        skipped[e.type] = (skipped[e.type] ?? 0) + 1;
    }
  }
  endPoly();
  // Ends this close count as meeting: a millionth of the drawing's size, at least a thousandth of a unit.
  const tol = Math.max(1e-3, extent * 1e-6);
  const closed: Piece[] = [], open: Piece[] = [];
  for (const p of pieces) (p.points.length > 2 && near(p.points[0]!, p.points[p.points.length - 1]!, tol) ? closed : open).push(p);
  for (const p of closed) { const l = closeLoop(p, tol); if (l) loops.push(l); }
  const joined = joinPieces(open, tol);
  loops.push(...joined.loops);
  // Largest first, so the outline a person sees first is the part's own.
  loops.sort((a, b) => Math.abs(area(flatten(b))) - Math.abs(area(flatten(a))));
  const inMm = loops.slice(0, MAX_LOOPS).map((l) => ({ points: l.points.map(([x, y]) => [x * scale, y * scale] as Pt), bulges: l.bulges }));
  return { loops: inMm, open: joined.open, skipped, unit };
}

/** A loop's corners with its arcs drawn as short straight pieces: for areas and for which loop is inside which. */
export function flatten(l: Loop, steps = 8): Pt[] {
  const out: Pt[] = [];
  const n = l.points.length;
  for (let i = 0; i < n; i++) {
    const a = l.points[i]!, b = l.points[(i + 1) % n]!;
    out.push(a);
    const bow = l.bulges[i] ?? 0;
    if (!bow) continue;
    // The arc's sagitta-based centre: the chord's middle, moved along its normal.
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const turn = 4 * Math.atan(bow);
    const half = Math.hypot(dx, dy) / 2;
    const r = half / Math.sin(turn / 2);
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    const d = r * Math.cos(turn / 2);
    const len = half * 2 || 1;
    const cx = mx - (dy / len) * d, cy = my + (dx / len) * d;
    const start = Math.atan2(a[1] - cy, a[0] - cx);
    for (let k = 1; k < steps; k++) { const t = start + (turn * k) / steps; out.push([cx + Math.abs(r) * Math.cos(t), cy + Math.abs(r) * Math.sin(t)]); }
  }
  return out;
}

export function area(pts: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i]!, q = pts[(i + 1) % pts.length]!; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

function inside(pt: Pt, poly: readonly Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!;
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Which loops are holes: each loop's depth, the number of other loops it sits inside (even: solid, odd: a hole). */
export function depths(loops: readonly Loop[]): number[] {
  const flat = loops.map((l) => flatten(l));
  const sizes = flat.map((f) => Math.abs(area(f)));
  return flat.map((f, i) => {
    // A point just inside the loop's first edge would be ideal; its corners' middle is enough for real drawings.
    const probe: Pt = f.length ? [f.reduce((s, p) => s + p[0], 0) / f.length, f.reduce((s, p) => s + p[1], 0) / f.length] : [0, 0];
    const test = inside(probe, f) ? probe : f[0]!;
    return flat.reduce((d, g, j) => (j !== i && sizes[j]! > sizes[i]! && inside(test, g) ? d + 1 : d), 0);
  });
}

/**
 * Too many corners for one drawn shape: straight runs thinned out (every other corner, again until it fits); null
 * when the arcs alone are too many.
 */
export function thin(l: Loop, most = MAX_CORNERS): Loop | null {
  let cur = l;
  while (cur.points.length > most) {
    const points: Pt[] = [], bulges: number[] = [];
    for (let i = 0; i < cur.points.length; i++) {
      const bow = cur.bulges[i] ?? 0, before = cur.bulges[(i - 1 + cur.points.length) % cur.points.length] ?? 0;
      // A corner between two straight edges, every other one, can go.
      if (i % 2 === 1 && !bow && !before) continue;
      points.push(cur.points[i]!); bulges.push(bow);
    }
    if (points.length === cur.points.length) return null;
    cur = { points, bulges };
  }
  return cur;
}

/**
 * The drawing as shapes for `part`: solids as Drawn shapes `h` tall, holes cutting a little past both faces, all
 * centred on x and y about the drawing's middle and standing at `z`. Names number from those already in the part.
 */
export function shapesFromDxf(drawing: DxfDrawing, part: Part, name: string, h = 10, z = 0): { shapes: Shape[]; dropped: number } {
  const kept = drawing.loops.map((l) => thin(l)).filter((l): l is Loop => l !== null);
  const dropped = drawing.loops.length - kept.length;
  if (!kept.length) return { shapes: [], dropped };
  const all = kept.flatMap((l) => flatten(l));
  const lo = [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1]))];
  const hi = [Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))];
  const mid: Pt = [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2];
  const round = (v: number) => Math.round(v * 1e4) / 1e4;
  const depth = depths(kept);
  const scratch: Part = { ...part, shapes: [...part.shapes] };
  const shapes: Shape[] = [];
  // Outermost first: a hole cuts what is drawn around it, and a solid inside a hole is added after that hole.
  const order = kept.map((_, i) => i).sort((a, b) => depth[a]! - depth[b]!);
  let solids = 0, holes = 0;
  for (const i of order) {
    const l = kept[i]!;
    const hole = depth[i]! % 2 === 1;
    const points = l.points.map(([x, y]) => [round(x - mid[0]), round(y - mid[1])] as Pt);
    const s: Shape = {
      id: freshId(scratch), kind: 'prism', op: hole ? 'cut' : 'add',
      name: hole ? `${name} hole ${++holes}` : kept.length === 1 || order.filter((j) => depth[j]! % 2 === 0).length === 1 ? name : `${name} ${++solids}`,
      points, h: hole ? h + 2 : h, at: [0, 0, hole ? z - 1 : z] as Vec3,
    };
    if (l.bulges.some(Boolean)) s.bulges = l.bulges.map((b) => round(b));
    scratch.shapes.push(s);
    shapes.push(s);
  }
  return { shapes, dropped };
}

/** "2 splines, 1 text" for the note on what was left out. */
export function skippedWords(skipped: Record<string, number>): string {
  const words: Record<string, [string, string]> = { SPLINE: ['spline', 'splines'], ELLIPSE: ['ellipse', 'ellipses'], TEXT: ['text', 'texts'], MTEXT: ['text', 'texts'], INSERT: ['block', 'blocks'], DIMENSION: ['dimension', 'dimensions'], HATCH: ['hatch', 'hatches'], POINT: ['point', 'points'], POLYLINE: ['3D mesh', '3D meshes'] };
  const counts = new Map<string, number>();
  for (const [type, n] of Object.entries(skipped)) {
    const w = words[type];
    if (!w) continue;
    const key = w[0];
    counts.set(key, (counts.get(key) ?? 0) + n);
  }
  return [...counts].map(([k, n]) => { const w = Object.values(words).find((x) => x[0] === k)!; return `${n} ${n === 1 ? w[0] : w[1]}`; }).join(', ');
}
