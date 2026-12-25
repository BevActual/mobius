/**
 * CAD's parameters (docs/design/cad-and-3d.md, "Parameters"): named values and sums (`wall = 2`, `width = depth * 1.5`)
 * that any size of any shape can be made from. The file keeps each size as a plain number (what the kernel, exports and
 * Mobius read) and, beside it, the sum it was made from (`exprs`), so changing a parameter changes every size that uses it.
 */
import { solve, type Constraint } from './cad-sketch';

export interface Param { name: string; expr: string }

/** What a sum may call, besides + − × ÷ ^ and brackets. Angles are in degrees, as everywhere in CAD. */
const FUNCTIONS: Record<string, (...a: number[]) => number> = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  min: Math.min, max: Math.max,
  sin: (d) => Math.sin((d * Math.PI) / 180), cos: (d) => Math.cos((d * Math.PI) / 180), tan: (d) => Math.tan((d * Math.PI) / 180),
};
const CONSTANTS: Record<string, number> = { pi: Math.PI };
/** Units a number may carry; the sum is in millimetres. */
const UNITS: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4 };

export const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/;
/** Whether a name can be a parameter: a word, and not a function, constant or unit. */
export function goodName(name: string): boolean {
  return NAME.test(name) && !(name in FUNCTIONS) && !(name in CONSTANTS) && !(name in UNITS);
}

/** A sum worked out, its names looked up in `vars`. Throws an Error that says what is wrong, in plain words. */
export function evaluate(expr: string, vars: Readonly<Record<string, number>> = {}): number {
  const src = expr.trim().replace(/^=/, '');
  let at = 0;
  const space = () => { while (at < src.length && /\s/.test(src[at]!)) at++; };
  const peek = () => { space(); return src[at] ?? ''; };
  const word = () => { space(); const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(at)); if (m) at += m[0].length; return m?.[0] ?? ''; };
  const primary = (): number => {
    const c = peek();
    if (c === '(') { at++; const v = sum(); if (peek() !== ')') throw new Error('a bracket is not closed'); at++; return v; }
    if (c === '-') { at++; return -power(); }
    if (c === '+') { at++; return power(); }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(at));
    if (num) {
      at += num[0].length;
      const v = Number(num[0]);
      // A unit right after the number: 2cm, 1 in.
      const save = at;
      const u = word();
      if (u && u in UNITS) return v * UNITS[u]!;
      at = save;
      return v;
    }
    const name = word();
    if (!name) throw new Error(c ? `“${c}” is not understood here` : 'it ends too soon');
    if (name in FUNCTIONS) {
      if (peek() !== '(') throw new Error(`${name} needs brackets: ${name}(…)`);
      at++;
      const args = [sum()];
      while (peek() === ',') { at++; args.push(sum()); }
      if (peek() !== ')') throw new Error('a bracket is not closed');
      at++;
      return FUNCTIONS[name]!(...args);
    }
    if (name in CONSTANTS) return CONSTANTS[name]!;
    if (name in vars) return vars[name]!;
    throw new Error(`there is no parameter called ${name}`);
  };
  const power = (): number => { const b = primary(); if (peek() === '^') { at++; return b ** power(); } return b; };
  const product = (): number => {
    let v = power();
    for (;;) {
      const c = peek();
      if (c === '*' || c === '×') { at++; v *= power(); } else if (c === '/' || c === '÷') { at++; const d = power(); if (d === 0) throw new Error('it divides by nothing'); v /= d; } else return v;
    }
  };
  const sum = (): number => {
    let v = product();
    for (;;) {
      const c = peek();
      if (c === '+') { at++; v += product(); } else if (c === '-' || c === '−') { at++; v -= product(); } else return v;
    }
  };
  if (!src) throw new Error('it is empty');
  const v = sum();
  space();
  if (at < src.length) throw new Error(`“${src.slice(at, at + 8)}” is not understood here`);
  if (!Number.isFinite(v)) throw new Error('it does not come to a number');
  return v;
}

/** The names a sum uses (not its functions, constants or units). */
export function namesIn(expr: string): string[] {
  const out = new Set<string>();
  for (const m of expr.matchAll(/(?<![\w.])[A-Za-z_][A-Za-z0-9_]*/g)) if (goodName(m[0])) out.add(m[0]);
  return [...out];
}

/** Whether a field's text is a plain number (kept as it is) rather than a sum (kept beside the number it makes). */
export const isPlainNumber = (text: string) => /^\s*-?(\d+\.?\d*|\.\d+)\s*$/.test(text);

/** Every parameter worked out, each after those it uses; those that cannot be (unknown names, going round in a
 * circle, a bad sum) say why. */
export function resolveParams(params: readonly Param[]): { values: Record<string, number>; problems: Record<string, string> } {
  const values: Record<string, number> = {};
  const problems: Record<string, string> = {};
  const left = new Map(params.map((p) => [p.name, p]));
  for (let progress = true; progress && left.size;) {
    progress = false;
    for (const [name, p] of left) {
      const needs = namesIn(p.expr);
      if (needs.some((n) => left.has(n) && n !== name)) continue;
      if (needs.includes(name)) { problems[name] = 'it uses itself'; left.delete(name); progress = true; continue; }
      try { values[name] = evaluate(p.expr, values); } catch (e) { problems[name] = (e as Error).message; }
      left.delete(name);
      progress = true;
    }
  }
  for (const name of left.keys()) problems[name] = 'it goes round in a circle with another parameter';
  return { values, problems };
}

/** The sizes a sum can make, by their key in `exprs`: `size.0` is a box's width. */
export const EXPR_KEYS = ['size.0', 'size.1', 'size.2', 'r', 'r2', 'h', 'tube', 'round', 'd', 't', 'at.0', 'at.1', 'at.2', 'turn.0', 'turn.1', 'turn.2'] as const;
export type ExprKey = (typeof EXPR_KEYS)[number];
type Sized = { size?: [number, number, number]; at: [number, number, number]; turn?: [number, number, number]; r?: number; r2?: number; h?: number; tube?: number; round?: number; d?: number; t?: number };

/** A size by its key. */
export function fieldOf(s: Sized, key: ExprKey): number | undefined {
  const [k, i] = key.split('.') as [keyof Sized, string | undefined];
  const v = s[k];
  return i === undefined ? (v as number | undefined) : (v as number[] | undefined)?.[Number(i)];
}
/** A size set by its key. */
export function setField(s: Sized, key: ExprKey, value: number): void {
  const [k, i] = key.split('.') as [keyof Sized, string | undefined];
  if (i === undefined) { (s as Record<string, unknown>)[k] = value; return; }
  const list = ((s[k] as number[] | undefined) ?? (k === 'size' ? [20, 20, 20] : [0, 0, 0])).slice() as [number, number, number];
  list[Number(i)] = value;
  (s as Record<string, unknown>)[k] = list;
}

type Drawn = { points?: [number, number][]; constraints?: Constraint[]; bulges?: number[] };

/**
 * Every size made from a sum worked out again from the parameters, in place, and every outline whose length or radius
 * rules are sums moved to fit them. Returns the sums that could not be worked out (shape id, key, why); their sizes
 * keep their last value. A rule's key is `rule.<n>`, n its place in the outline's rules.
 */
export function applyExprs(shapes: (Sized & Drawn & { id: string; exprs?: Record<string, string> })[], params: readonly Param[]): { id: string; key: string; problem: string }[] {
  const { values } = resolveParams(params);
  const out: { id: string; key: string; problem: string }[] = [];
  for (const s of shapes) {
    for (const [key, expr] of Object.entries(s.exprs ?? {})) {
      if (!(EXPR_KEYS as readonly string[]).includes(key)) continue;
      try { setField(s, key as ExprKey, evaluate(expr, values)); } catch (e) { out.push({ id: s.id, key, problem: (e as Error).message }); }
    }
    out.push(...applyRuleSums(s, values));
  }
  return out;
}

/** An outline's length and radius rules worked out from their sums, and the outline moved (solved) to fit them. */
export function applyRuleSums(s: Drawn & { id: string }, values: Record<string, number>): { id: string; key: string; problem: string }[] {
  const rules = s.constraints;
  if (!rules?.some((c) => (c.kind === 'length' || c.kind === 'radius') && c.expr) || !s.points?.length) return [];
  const out: { id: string; key: string; problem: string }[] = [];
  let changed = false;
  const next = rules.map((c, i): Constraint => {
    if ((c.kind !== 'length' && c.kind !== 'radius') || !c.expr) return c;
    try {
      const v = evaluate(c.expr, values);
      if (!(v > 0)) throw new Error('it must come to more than 0');
      if (Math.abs(v - c.value) < 1e-9) return c;
      changed = true;
      return { ...c, value: Math.min(1000, v) };
    } catch (e) { out.push({ id: s.id, key: `rule.${i}`, problem: (e as Error).message }); return c; }
  });
  if (!changed) return out;
  const solved = solve(s.points, next, undefined, s.bulges ?? []);
  const round = (x: number) => Math.round(x * 1e6) / 1e6;
  s.constraints = next;
  s.points = solved.points.map(([x, y]) => [round(x), round(y)]);
  if (solved.bulges.some(Boolean)) s.bulges = solved.bulges.map(round); else delete s.bulges;
  return out;
}

/** A name for a new parameter: size, size2, … */
export function freshName(params: readonly Param[], base = 'size'): string {
  const used = new Set(params.map((p) => p.name));
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}${n}`)) n++;
  return `${base}${n}`;
}
