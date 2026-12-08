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
  | { kind: 'length'; edge: number; value: number }
  | { kind: 'horizontal' | 'vertical'; edge: number }
  | { kind: 'equal' | 'parallel' | 'perpendicular'; edges: [number, number] }
  | { kind: 'fix'; point: number; at: Pt };
export type ConstraintKind = Constraint['kind'];

export const CONSTRAINT_NAMES: Record<ConstraintKind, string> = {
  length: 'Length', horizontal: 'Horizontal', vertical: 'Vertical', equal: 'Equal', parallel: 'Parallel', perpendicular: 'At right angles', fix: 'Fixed',
};
/** The mark drawn on an edge or point for each rule. */
export const CONSTRAINT_MARKS: Record<Exclude<ConstraintKind, 'length'>, string> = {
  horizontal: 'H', vertical: 'V', equal: '=', parallel: '∥', perpendicular: '⊥', fix: '⚓',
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
    if (r.kind === 'length') { const e = edge(r.edge), value = fin(r.value); if (e !== null && value !== null && value > 0) out.push({ kind: 'length', edge: e, value: Math.min(1000, value) }); }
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
export function edgesOf(c: Constraint): number[] {
  return 'edge' in c ? [c.edge] : 'edges' in c ? [...c.edges] : [];
}
/** The points a rule moves. */
function pointsOf(c: Constraint, n: number): number[] {
  if (c.kind === 'fix') return [c.point];
  return [...new Set(edgesOf(c).flatMap((e) => [e, (e + 1) % n]))];
}

/** The rules after a point is put in after point `after` (it splits edge `after`): rules on that edge are dropped. */
export function afterInsert(rules: readonly Constraint[], after: number): Constraint[] {
  const e = (x: number) => (x > after ? x + 1 : x);
  return rules.flatMap((c): Constraint[] => {
    if (edgesOf(c).includes(after)) return [];
    if (c.kind === 'fix') return [{ ...c, point: e(c.point) }];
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
    if (edgesOf(c).some((x) => x === gone || x === before)) return [];
    if ('edge' in c) return [{ ...c, edge: e(c.edge) }];
    return [{ ...c, edges: [e(c.edges[0]), e(c.edges[1])] }];
  });
}

/** How far a rule is from holding: one or two numbers, 0 when it holds. */
function residuals(c: Constraint, p: readonly Pt[]): number[] {
  const n = p.length;
  const d = (e: number): Pt => { const a = p[e]!, b = p[(e + 1) % n]!; return [b[0] - a[0], b[1] - a[1]]; };
  const len = (v: Pt) => Math.hypot(v[0], v[1]);
  switch (c.kind) {
    case 'length': return [len(d(c.edge)) - c.value];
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
  /** Rules that could not all hold together (their indices): they disagree. */
  broken: number[];
  /** How many more numbers it takes to hold the outline still; 0 is fully defined. */
  free: number;
}

/**
 * The points moved as little as possible so every rule holds. `drag` pulls one point toward a place (as the pointer
 * drags it): the rules win where they disagree with it.
 */
export function solve(points: readonly Pt[], rules: readonly Constraint[], drag?: { point: number; to: Pt }): Solved {
  const n = points.length;
  const p: Pt[] = points.map((q) => [q[0], q[1]]);
  if (drag && p[drag.point]) p[drag.point] = [drag.to[0], drag.to[1]];
  const live = rules.filter((c) => pointsOf(c, n).every((i) => i < n));
  // Only the points some rule touches are solved for; the rest stay where they are put.
  const held = [...new Set(live.flatMap((c) => pointsOf(c, n)))].sort((a, b) => a - b);
  const slot = new Map(held.map((i, k) => [i, k]));
  const m = held.length * 2;
  const start = p.map((q) => [q[0], q[1]] as Pt);
  const scale = Math.max(1, ...points.flat().map(Math.abs));
  const eps = 1e-7 * scale;
  // Each point is pulled gently back to where it started (the dragged one to the pointer), so the solution is the one
  // nearest to it.
  // Then, with the pulls let go, a last few steps make the rules hold exactly (a pull alone leaves them a hair off).
  let exact = false;
  const pull = (i: number) => (exact ? 0 : drag && i === drag.point ? 1e-3 : 1e-6);
  const jacobian = () => {
    const rows: { r: number; grad: Map<number, number> }[] = [];
    for (const c of live) {
      const r0 = residuals(c, p);
      const grads = r0.map(() => new Map<number, number>());
      for (const i of pointsOf(c, n)) for (const k of [0, 1] as const) {
        const keep = p[i]![k];
        p[i]![k] = keep + eps;
        const r1 = residuals(c, p);
        p[i]![k] = keep;
        r1.forEach((v, j) => { const g = (v - r0[j]!) / eps; if (g) grads[j]!.set(slot.get(i)! * 2 + k, g); });
      }
      r0.forEach((r, j) => rows.push({ r, grad: grads[j]! }));
    }
    return rows;
  };
  for (const phase of [false, true]) {
  exact = phase;
  let mu = 1e-3;
  for (let iter = 0; iter < (phase ? 30 : 60) && m; iter++) {
    const rows = jacobian();
    const cost = rows.reduce((s, x) => s + x.r * x.r, 0) + held.reduce((s, i) => s + pull(i) * ((p[i]![0] - start[i]![0]) ** 2 + (p[i]![1] - start[i]![1]) ** 2), 0);
    if (rows.every((x) => Math.abs(x.r) < 1e-10 * scale) && iter > 0) break;
    // Normal equations: (JᵀJ + W + μ) δ = −(Jᵀr + W (x − start)).
    const A = Array.from({ length: m }, () => new Array<number>(m).fill(0));
    const g = new Array<number>(m).fill(0);
    for (const { r, grad } of rows) {
      for (const [a, va] of grad) { g[a]! += va * r; for (const [b, vb] of grad) A[a]![b]! += va * vb; }
    }
    held.forEach((i, k) => { for (const c of [0, 1] as const) { const s = k * 2 + c; A[s]![s]! += pull(i) + mu; g[s]! += pull(i) * (p[i]![c] - start[i]![c]); } });
    const step = solveLinear(A, g.map((v) => -v));
    if (!step) { mu *= 10; continue; }
    const before = held.map((i) => [p[i]![0], p[i]![1]] as Pt);
    held.forEach((i, k) => { p[i]![0] += step[k * 2]!; p[i]![1] += step[k * 2 + 1]!; });
    const after = live.flatMap((c) => residuals(c, p)).reduce((s, r) => s + r * r, 0) + held.reduce((s, i) => s + pull(i) * ((p[i]![0] - start[i]![0]) ** 2 + (p[i]![1] - start[i]![1]) ** 2), 0);
    if (after > cost) { held.forEach((i, k) => { p[i] = before[k]!; }); mu *= 10; if (mu > 1e8) break; } else mu = Math.max(1e-9, mu / 10);
  }
  }
  const tolerance = 1e-6 * scale;
  const broken = live.flatMap((c) => (residuals(c, p).some((r) => Math.abs(r) > tolerance) ? [rules.indexOf(c)] : []));
  return { points: p.map(([x, y]) => [Math.round(x * 1e6) / 1e6 || 0, Math.round(y * 1e6) / 1e6 || 0]), broken, free: freedom(p, live) };
}

/** How many ways the points can still move without breaking a rule: 2 a point, less the rules' independent pulls. */
export function freedom(points: readonly Pt[], rules: readonly Constraint[]): number {
  const n = points.length;
  const p: Pt[] = points.map((q) => [q[0], q[1]]);
  const eps = 1e-6 * Math.max(1, ...points.flat().map(Math.abs));
  const rows: number[][] = [];
  for (const c of rules) {
    const r0 = residuals(c, p);
    const grads = r0.map(() => new Array<number>(n * 2).fill(0));
    for (const i of pointsOf(c, n)) for (const k of [0, 1] as const) {
      const keep = p[i]![k];
      p[i]![k] = keep + eps;
      const r1 = residuals(c, p);
      p[i]![k] = keep;
      r1.forEach((v, j) => { grads[j]![i * 2 + k] = (v - r0[j]!) / eps; });
    }
    rows.push(...grads);
  }
  // The rank, by elimination with a tolerance.
  let rank = 0;
  const cols = n * 2;
  for (let col = 0; col < cols && rank < rows.length; col++) {
    let best = rank;
    for (let r = rank + 1; r < rows.length; r++) if (Math.abs(rows[r]![col]!) > Math.abs(rows[best]![col]!)) best = r;
    if (Math.abs(rows[best]![col]!) < 1e-6) continue;
    [rows[rank], rows[best]] = [rows[best]!, rows[rank]!];
    for (let r = rank + 1; r < rows.length; r++) {
      const f = rows[r]![col]! / rows[rank]![col]!;
      if (f) for (let k = col; k < cols; k++) rows[r]![k]! -= f * rows[rank]![k]!;
    }
    rank++;
  }
  return cols - rank;
}

/** A rule's words for the list. */
export function describe(c: Constraint): string {
  const e = (x: number) => `edge ${x + 1}`;
  switch (c.kind) {
    case 'length': return `${e(c.edge)} is ${Math.round(c.value * 1000) / 1000} mm`;
    case 'horizontal': return `${e(c.edge)} is horizontal`;
    case 'vertical': return `${e(c.edge)} is vertical`;
    case 'equal': return `${e(c.edges[0])} and ${e(c.edges[1])} are equal`;
    case 'parallel': return `${e(c.edges[0])} and ${e(c.edges[1])} are parallel`;
    case 'perpendicular': return `${e(c.edges[0])} and ${e(c.edges[1])} are at right angles`;
    case 'fix': return `point ${c.point + 1} is fixed`;
  }
}
