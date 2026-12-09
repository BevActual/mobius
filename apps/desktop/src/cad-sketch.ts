/**
 * CAD's sketch rules (docs/design/cad-and-3d.md, "Sketches"): an outline's edges and points held by constraints, as
 * SolidWorks and Fusion hold a sketch: a length, horizontal or vertical, equal, parallel or at right angles to another
 * edge, a point fixed in place. A small solver of our own (MIT, rather than FreeCAD's LGPL planegcs) moves the points
 * as little as it can so every rule holds, live as a point is dragged, and says how many more rules would hold the
 * outline still ("fully defined", shown black as SolidWorks does).
 *
 * Edge `e` runs from point e to point e + 1 (the last back to the first).
 */
export type Pt = [number, number];
export type Constraint =
  | { kind: 'length'; edge: number; value: number; expr?: string }
  | { kind: 'radius'; edge: number; value: number; expr?: string }
  | { kind: 'tangent'; point: number }
  | { kind: 'horizontal' | 'vertical'; edge: number }
  | { kind: 'equal' | 'parallel' | 'perpendicular'; edges: [number, number] }
  | { kind: 'fix'; point: number; at: Pt };
export type ConstraintKind = Constraint['kind'];

export const CONSTRAINT_NAMES: Record<ConstraintKind, string> = {
  length: 'Length', radius: 'Radius', tangent: 'Smooth', horizontal: 'Horizontal', vertical: 'Vertical', equal: 'Equal', parallel: 'Parallel', perpendicular: 'At right angles', fix: 'Fixed',
};
/** The mark drawn on an edge or point for each rule. */
export const CONSTRAINT_MARKS: Record<Exclude<ConstraintKind, 'length' | 'radius'>, string> = {
  tangent: '◠', horizontal: 'H', vertical: 'V', equal: '=', parallel: '∥', perpendicular: '⊥', fix: '⚓',
};

const MAX_RULES = 400;

/** The rules a file holds, any that do not fit its outline left out. */
export function readConstraints(v: unknown, points: number): Constraint[] {
  if (!Array.isArray(v)) return [];
  const edge = (e: unknown) => (typeof e === 'number' && Number.isInteger(e) && e >= 0 && e < points ? e : null);
  const fin = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const out: Constraint[] = [];
  for (const c of v.slice(0, MAX_RULES)) {
    if (!c || typeof c !== 'object') continue;
    const r = c as Record<string, unknown>;
    if (r.kind === 'length' || r.kind === 'radius') {
      const e = edge(r.edge), value = fin(r.value);
      // A length or radius made from the part's parameters keeps its sum (`expr`), worked out again when they change.
      if (e !== null && value !== null && value > 0) out.push({ kind: r.kind, edge: e, value: Math.min(1000, value), ...(typeof r.expr === 'string' && r.expr.trim() ? { expr: r.expr.slice(0, 200) } : {}) });
    }
    else if (r.kind === 'tangent') { const p = edge(r.point); if (p !== null) out.push({ kind: 'tangent', point: p }); }
    else if (r.kind === 'horizontal' || r.kind === 'vertical') { const e = edge(r.edge); if (e !== null) out.push({ kind: r.kind, edge: e }); }
    else if (r.kind === 'equal' || r.kind === 'parallel' || r.kind === 'perpendicular') {
      const [a, b] = Array.isArray(r.edges) && r.edges.length === 2 ? r.edges.map(edge) : [null, null];
      if (a != null && b != null && a !== b) out.push({ kind: r.kind, edges: [a, b] });
    } else if (r.kind === 'fix') {
      const p = edge(r.point);
      const [x, y] = Array.isArray(r.at) && r.at.length === 2 ? r.at.map(fin) : [null, null];
      if (p !== null && x != null && y != null) out.push({ kind: 'fix', point: p, at: [x, y] });
    }
  }
  return out;
}

/** The edges a rule is about (a fixed point: none). */
export function edgesOf(c: Constraint, n = Infinity): number[] {
  if (c.kind === 'tangent') return Number.isFinite(n) ? [(c.point - 1 + n) % n, c.point] : [];
  return 'edge' in c ? [c.edge] : 'edges' in c ? [...c.edges] : [];
}
/** The points a rule moves. */
function pointsOf(c: Constraint, n: number): number[] {
  if (c.kind === 'fix') return [c.point];
  return [...new Set(edgesOf(c, n).flatMap((e) => [e, (e + 1) % n]))];
}

// ---- Arcs: an edge may bow out as an arc, by its bulge (as DXF has it): tan of a quarter of the angle it turns
// through, positive bowing to the right of the way the edge runs (outwards on an outline drawn counter-clockwise). ----

export interface Arc { centre: Pt; r: number; start: number; sweep: number }

/** The arc an edge makes, or null when it is straight. */
export function arcOf(a: Pt, b: Pt, bulge: number): Arc | null {
  if (!bulge || Math.abs(bulge) < 1e-9) return null;
  const dx = b[0] - a[0], dy = b[1] - a[1], c = Math.hypot(dx, dy);
  if (c < 1e-12) return null;
  const sweep = 4 * Math.atan(bulge);
  const r = (c * (1 + bulge * bulge)) / (4 * bulge);
  // The centre is to the left of the chord for a bulge to the right, at r less the sagitta from the middle.
  const s = (bulge * c) / 2;
  const nx = dy / c, ny = -dx / c;
  const centre: Pt = [(a[0] + b[0]) / 2 - nx * (r - s), (a[1] + b[1]) / 2 - ny * (r - s)];
  return { centre, r: Math.abs(r), start: Math.atan2(a[1] - centre[1], a[0] - centre[0]), sweep };
}

/** The middle of an edge as drawn: on the arc when it is one. */
export function edgeMiddle(a: Pt, b: Pt, bulge = 0): Pt {
  const dx = b[0] - a[0], dy = b[1] - a[1], c = Math.hypot(dx, dy) || 1;
  const s = (bulge * c) / 2;
  return [(a[0] + b[0]) / 2 + (dy / c) * s, (a[1] + b[1]) / 2 - (dx / c) * s];
}

/** The way an edge runs as it leaves `a` (start) or reaches `b` (end), as a unit vector. */
export function edgeWay(a: Pt, b: Pt, bulge: number, end: boolean): Pt {
  const arc = arcOf(a, b, bulge);
  if (!arc) { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; }
  const q = end ? b : a;
  const rx = q[0] - arc.centre[0], ry = q[1] - arc.centre[1], l = Math.hypot(rx, ry) || 1;
  // Counter-clockwise round the centre for a positive sweep.
  return arc.sweep > 0 ? [-ry / l, rx / l] : [ry / l, -rx / l];
}

/** An outline with its arcs made into short straight pieces, about one every `step` mm (at least 4 an arc). */
export function expandOutline(points: readonly Pt[], bulges: readonly number[] = [], step = 0.6): Pt[] {
  const out: Pt[] = [];
  points.forEach((a, e) => {
    out.push([a[0], a[1]]);
    const b = points[(e + 1) % points.length]!;
    const arc = arcOf(a, b, bulges[e] ?? 0);
    if (!arc) return;
    const pieces = Math.max(4, Math.min(256, Math.ceil((Math.abs(arc.sweep) * arc.r) / step)));
    for (let k = 1; k < pieces; k++) {
      const t = arc.start + (arc.sweep * k) / pieces;
      out.push([arc.centre[0] + arc.r * Math.cos(t), arc.centre[1] + arc.r * Math.sin(t)]);
    }
  });
  return out;
}

/** An SVG path of the outline (y up turned to SVG's y down), arcs drawn as arcs. */
export function outlinePath(points: readonly Pt[], bulges: readonly number[] = []): string {
  if (!points.length) return '';
  const parts = [`M${points[0]![0]},${-points[0]![1]}`];
  points.forEach((a, e) => {
    const b = points[(e + 1) % points.length]!;
    const arc = arcOf(a, b, bulges[e] ?? 0);
    // SVG's y runs down, so a counter-clockwise arc here is drawn with the sweep flag 0.
    parts.push(arc ? `A${arc.r},${arc.r} 0 ${Math.abs(arc.sweep) > Math.PI ? 1 : 0} ${arc.sweep > 0 ? 0 : 1} ${b[0]},${-b[1]}` : `L${b[0]},${-b[1]}`);
  });
  return `${parts.join(' ')} Z`;
}

/** The bulge that rounds the corner at point `i` with an arc of radius `r`: the corner's two new ends and the arc's bulge. */
export function roundCorner(points: readonly Pt[], i: number, r: number): { a: Pt; b: Pt; bulge: number } | null {
  const n = points.length;
  const p = points[i]!, prev = points[(i - 1 + n) % n]!, next = points[(i + 1) % n]!;
  const u: Pt = [prev[0] - p[0], prev[1] - p[1]], v: Pt = [next[0] - p[0], next[1] - p[1]];
  const lu = Math.hypot(...u), lv = Math.hypot(...v);
  if (lu < 1e-9 || lv < 1e-9) return null;
  const cos = (u[0] * v[0] + u[1] * v[1]) / (lu * lv);
  const angle = Math.acos(Math.max(-1, Math.min(1, cos)));
  if (angle < 1e-3 || Math.PI - angle < 1e-3) return null;
  const d = r / Math.tan(angle / 2);
  if (d >= lu || d >= lv) return null;
  const r9 = (x: number) => Math.round(x * 1e9) / 1e9 || 0;
  const a: Pt = [r9(p[0] + (u[0] / lu) * d), r9(p[1] + (u[1] / lu) * d)], b: Pt = [r9(p[0] + (v[0] / lv) * d), r9(p[1] + (v[1] / lv) * d)];
  // Turning left at the corner (a convex corner of a counter-clockwise outline) the arc turns left too.
  const left = (-u[0]) * v[1] - (-u[1]) * v[0] > 0;
  const turn = Math.PI - angle;
  return { a, b, bulge: (left ? 1 : -1) * Math.tan(turn / 4) };
}

/** The rules after a point is put in after point `after` (it splits edge `after`): rules on that edge are dropped. */
export function afterInsert(rules: readonly Constraint[], after: number): Constraint[] {
  const e = (x: number) => (x > after ? x + 1 : x);
  return rules.flatMap((c): Constraint[] => {
    if (edgesOf(c).includes(after)) return [];
    if (c.kind === 'fix' || c.kind === 'tangent') return [{ ...c, point: e(c.point) }];
    if ('edge' in c) return [{ ...c, edge: e(c.edge) }];
    return [{ ...c, edges: [e(c.edges[0]), e(c.edges[1])] }];
  });
}
/** The rules after point `gone` is taken out: rules on the two edges that met there, or on the point, are dropped. */
export function afterRemove(rules: readonly Constraint[], gone: number, n: number): Constraint[] {
  const before = (gone - 1 + n) % n;
  const e = (x: number) => (x > gone ? x - 1 : x);
  return rules.flatMap((c): Constraint[] => {
    if (c.kind === 'fix') return c.point === gone ? [] : [{ ...c, point: e(c.point) }];
    if (c.kind === 'tangent') return c.point === gone || c.point === (gone + 1) % n ? [] : [{ ...c, point: e(c.point) }];
    if (edgesOf(c).some((x) => x === gone || x === before)) return [];
    if ('edge' in c) return [{ ...c, edge: e(c.edge) }];
    return [{ ...c, edges: [e(c.edges[0]), e(c.edges[1])] }];
  });
}

/** How far a rule is from holding: one or two numbers, 0 when it holds. `bl` holds each edge's bulge. */
function residuals(c: Constraint, p: readonly Pt[], bl: readonly number[]): number[] {
  const n = p.length;
  const d = (e: number): Pt => { const a = p[e]!, b = p[(e + 1) % n]!; return [b[0] - a[0], b[1] - a[1]]; };
  const len = (v: Pt) => Math.hypot(v[0], v[1]);
  switch (c.kind) {
    case 'length': return [len(d(c.edge)) - c.value];
    case 'radius': {
      const b = bl[c.edge] ?? 0;
      if (!b) return [c.value];
      return [(len(d(c.edge)) * (1 + b * b)) / (4 * Math.abs(b)) - c.value];
    }
    case 'tangent': {
      const before = (c.point - 1 + n) % n;
      const t1 = edgeWay(p[before]!, p[c.point]!, bl[before] ?? 0, true), t2 = edgeWay(p[c.point]!, p[(c.point + 1) % n]!, bl[c.point] ?? 0, false);
      return [(t1[0] * t2[1] - t1[1] * t2[0]) * Math.sqrt(Math.max(1e-9, len(d(before)) * len(d(c.point))))];
    }
    case 'horizontal': return [d(c.edge)[1]];
    case 'vertical': return [d(c.edge)[0]];
    case 'equal': return [len(d(c.edges[0])) - len(d(c.edges[1]))];
    case 'parallel': case 'perpendicular': {
      const a = d(c.edges[0]), b = d(c.edges[1]);
      const l = len(a) * len(b) || 1e-9;
      // Scaled by the edges' own lengths, so the rule pulls as hard on a short edge as on a long one.
      const k = Math.sqrt(l);
      return [(c.kind === 'parallel' ? a[0] * b[1] - a[1] * b[0] : a[0] * b[0] + a[1] * b[1]) / k];
    }
    case 'fix': return [p[c.point]![0] - c.at[0], p[c.point]![1] - c.at[1]];
  }
}

/** What a rule can move: point coordinates, and the bulges of arcs it is about (a straight edge stays straight). */
type Var = { p: number; k: 0 | 1 } | { b: number };
function varsOf(c: Constraint, n: number, bl: readonly number[]): Var[] {
  const out: Var[] = pointsOf(c, n).flatMap((i) => [{ p: i, k: 0 as const }, { p: i, k: 1 as const }]);
  if (c.kind === 'radius' || c.kind === 'tangent') for (const e of edgesOf(c, n)) if (bl[e]) out.push({ b: e });
  return out;
}
const varKey = (v: Var) => ('b' in v ? `b${v.b}` : `p${v.p}.${v.k}`);

/** Solves A x = b in place (A n × n, row by row) by Gaussian elimination with partial pivoting. */
function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  for (let col = 0; col < n; col++) {
    let best = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r]![col]!) > Math.abs(a[best]![col]!)) best = r;
    if (Math.abs(a[best]![col]!) < 1e-14) return null;
    [a[col], a[best]] = [a[best]!, a[col]!];
    [b[col], b[best]] = [b[best]!, b[col]!];
    for (let r = col + 1; r < n; r++) {
      const f = a[r]![col]! / a[col]![col]!;
      if (!f) continue;
      for (let k = col; k < n; k++) a[r]![k]! -= f * a[col]![k]!;
      b[r]! -= f * b[col]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r]!;
    for (let k = r + 1; k < n; k++) s -= a[r]![k]! * x[k]!;
    x[r] = s / a[r]![r]!;
  }
  return x;
}

export interface Solved {
  points: Pt[];
  /** Each edge's bulge (0 straight). */
  bulges: number[];
  /** Rules that could not all hold together (their indices): they disagree. */
  broken: number[];
  /** How many more numbers it takes to hold the outline still; 0 is fully defined. */
  free: number;
}

/**
 * The points (and arcs' bulges) moved as little as possible so every rule holds. `drag` pulls one point toward a place
 * (as the pointer drags it): the rules win where they disagree with it.
 */
export function solve(points: readonly Pt[], rules: readonly Constraint[], drag?: { point: number; to: Pt }, bulges: readonly number[] = []): Solved {
  const n = points.length;
  const p: Pt[] = points.map((q) => [q[0], q[1]]);
  const bl: number[] = points.map((_, e) => bulges[e] ?? 0);
  if (drag && p[drag.point]) p[drag.point] = [drag.to[0], drag.to[1]];
  const live = rules.filter((c) => pointsOf(c, n).every((i) => i < n));
  // Only what some rule touches is solved for; the rest stays where it is put.
  const vars: Var[] = [];
  const slot = new Map<string, number>();
  for (const c of live) for (const v of varsOf(c, n, bl)) if (!slot.has(varKey(v))) { slot.set(varKey(v), vars.length); vars.push(v); }
  const get = (v: Var) => ('b' in v ? bl[v.b]! : p[v.p]![v.k]);
  const set = (v: Var, x: number) => { if ('b' in v) bl[v.b] = x; else p[v.p]![v.k] = x; };
  const m = vars.length;
  const start = vars.map(get);
  const scale = Math.max(1, ...points.flat().map(Math.abs));
  // Each thing is pulled gently back to where it started (the dragged point to the pointer), so the solution is the
  // one nearest to it. Then, with the pulls let go, a last few steps make the rules hold exactly.
  let exact = false;
  // A bow is cheap to change next to a point (a radius set on an arc bends it rather than moving its ends).
  const pull = (v: Var) => (exact ? 0 : 'b' in v ? 1e-8 : drag && v.p === drag.point ? 1e-3 : 1e-6);
  const rowsAt = () => {
    const rows: { r: number; grad: Map<number, number> }[] = [];
    for (const c of live) {
      const r0 = residuals(c, p, bl);
      const grads = r0.map(() => new Map<number, number>());
      for (const v of varsOf(c, n, bl)) {
        const keep = get(v);
        const eps = 'b' in v ? 1e-7 : 1e-7 * scale;
        set(v, keep + eps);
        const r1 = residuals(c, p, bl);
        set(v, keep);
        r1.forEach((x, j) => { const g = (x - r0[j]!) / eps; if (g) grads[j]!.set(slot.get(varKey(v))!, g); });
      }
      r0.forEach((r, j) => rows.push({ r, grad: grads[j]! }));
    }
    return rows;
  };
  const pulled = () => vars.reduce((s, v, k) => s + pull(v) * (get(v) - start[k]!) ** 2, 0);
  for (const phase of [false, true]) {
    exact = phase;
    let mu = 1e-3;
    for (let iter = 0; iter < (phase ? 30 : 60) && m; iter++) {
      const rows = rowsAt();
      const cost = rows.reduce((s, x) => s + x.r * x.r, 0) + pulled();
      if (rows.every((x) => Math.abs(x.r) < 1e-10 * scale) && iter > 0) break;
      // Normal equations: (JᵀJ + W + μ) δ = −(Jᵀr + W (x − start)).
      const A = Array.from({ length: m }, () => new Array<number>(m).fill(0));
      const g = new Array<number>(m).fill(0);
      for (const { r, grad } of rows) for (const [a, va] of grad) { g[a]! += va * r; for (const [b, vb] of grad) A[a]![b]! += va * vb; }
      vars.forEach((v, k) => { A[k]![k]! += pull(v) + mu; g[k]! += pull(v) * (get(v) - start[k]!); });
      const step = solveLinear(A, g.map((x) => -x));
      if (!step) { mu *= 10; continue; }
      const before = vars.map(get);
      vars.forEach((v, k) => set(v, before[k]! + step[k]!));
      const after = live.flatMap((c) => residuals(c, p, bl)).reduce((s, r) => s + r * r, 0) + pulled();
      if (after > cost) { vars.forEach((v, k) => set(v, before[k]!)); mu *= 10; if (mu > 1e8) break; } else mu = Math.max(1e-9, mu / 10);
    }
  }
  const tolerance = 1e-6 * scale;
  const broken = live.flatMap((c) => (residuals(c, p, bl).some((r) => Math.abs(r) > tolerance) ? [rules.indexOf(c)] : []));
  const r6 = (x: number) => Math.round(x * 1e6) / 1e6 || 0;
  return { points: p.map(([x, y]) => [r6(x), r6(y)]), bulges: bl.map((b) => Math.round(b * 1e9) / 1e9 || 0), broken, free: freedom(p, live, bl) };
}

/** How many ways the outline can still change without breaking a rule: 2 a point and 1 an arc, less the rules' independent pulls. */
export function freedom(points: readonly Pt[], rules: readonly Constraint[], bulges: readonly number[] = []): number {
  const n = points.length;
  const p: Pt[] = points.map((q) => [q[0], q[1]]);
  const bl: number[] = points.map((_, e) => bulges[e] ?? 0);
  const arcs = bl.flatMap((b, e) => (b ? [e] : []));
  const col = (v: Var) => ('b' in v ? n * 2 + arcs.indexOf(v.b) : v.p * 2 + v.k);
  const cols = n * 2 + arcs.length;
  const scale = Math.max(1, ...points.flat().map(Math.abs));
  const rows: number[][] = [];
  for (const c of rules) {
    const r0 = residuals(c, p, bl);
    const grads = r0.map(() => new Array<number>(cols).fill(0));
    for (const v of varsOf(c, n, bl)) {
      const get = () => ('b' in v ? bl[v.b]! : p[v.p]![v.k]);
      const set = (x: number) => { if ('b' in v) bl[v.b] = x; else p[v.p]![v.k] = x; };
      const keep = get(), eps = 'b' in v ? 1e-6 : 1e-6 * scale;
      set(keep + eps);
      const r1 = residuals(c, p, bl);
      set(keep);
      r1.forEach((x, j) => { grads[j]![col(v)] = ((x - r0[j]!) / eps) * ('b' in v ? scale : 1); });
    }
    rows.push(...grads);
  }
  // The rank, by elimination with a tolerance.
  let rank = 0;
  for (let c = 0; c < cols && rank < rows.length; c++) {
    let best = rank;
    for (let r = rank + 1; r < rows.length; r++) if (Math.abs(rows[r]![c]!) > Math.abs(rows[best]![c]!)) best = r;
    if (Math.abs(rows[best]![c]!) < 1e-6) continue;
    [rows[rank], rows[best]] = [rows[best]!, rows[rank]!];
    for (let r = rank + 1; r < rows.length; r++) {
      const f = rows[r]![c]! / rows[rank]![c]!;
      if (f) for (let k = c; k < cols; k++) rows[r]![k]! -= f * rows[rank]![k]!;
    }
    rank++;
  }
  return cols - rank;
}

/** A rule's words for the list. */
export function describe(c: Constraint): string {
  const e = (x: number) => `edge ${x + 1}`;
  switch (c.kind) {
    case 'length': return `${e(c.edge)} is ${Math.round(c.value * 1000) / 1000} mm${c.expr ? ` (${c.expr})` : ''}`;
    case 'radius': return `${e(c.edge)} has radius ${Math.round(c.value * 1000) / 1000} mm${c.expr ? ` (${c.expr})` : ''}`;
    case 'tangent': return `smooth at point ${c.point + 1}`;
    case 'horizontal': return `${e(c.edge)} is horizontal`;
    case 'vertical': return `${e(c.edge)} is vertical`;
    case 'equal': return `${e(c.edges[0])} and ${e(c.edges[1])} are equal`;
    case 'parallel': return `${e(c.edges[0])} and ${e(c.edges[1])} are parallel`;
    case 'perpendicular': return `${e(c.edges[0])} and ${e(c.edges[1])} are at right angles`;
    case 'fix': return `point ${c.point + 1} is fixed`;
  }
}
