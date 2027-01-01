/**
 * Checks written math, one line after the other: does each line follow from the lines above it? No AI model and no
 * algebra system. The lines above are taken as true, numbers that make them true are found many times over, and the next
 * line has to hold for those numbers too. A line that is right holds for all of them; a wrong one holds for none.
 *
 * It reads ordinary LaTeX: sums, products, fractions, powers, roots, the usual functions, a derivative or a definite
 * integral written out. What it can't read, or can't be sure of, it leaves alone: a wrong question is worse than a
 * missing one.
 */

type Env = Map<string, number>;
interface Ex { at: (env: Env) => number; /** It is this letter and nothing else. */ name?: string; /** It is this number as written, and half of its last place. */ num?: { v: number; half: number } }
export type StepState = 'start' | 'follows' | 'rounded' | 'always' | 'new' | 'given' | 'wrong' | 'unread' | 'after';
export interface Step { tex: string; state: StepState; /** What is wrong, with numbers that show it. */ why?: string }

class Unread extends Error {}
const FN: Record<string, (x: number) => number> = { sin: Math.sin, cos: Math.cos, tan: Math.tan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, ln: Math.log, log: Math.log, exp: Math.exp, cot: (x) => 1 / Math.tan(x), sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x) };
const INVERSE: Record<string, string> = { sin: 'arcsin', cos: 'arccos', tan: 'arctan' };
const GREEK = /^(alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|kappa|lambda|mu|nu|xi|rho|varrho|sigma|tau|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Phi|Psi|Omega|ell|hbar)$/;
const SPACE = /^(,|;|:|!| |quad|qquad|displaystyle|textstyle|left|right|big|Big|bigl|bigr|Bigl|Bigr|bigg|Bigg|biggl|biggr|nonumber|limits)$/;

/** LaTeX in pieces: `\name`, a number, a letter or a sign. */
function pieces(tex: string): string[] {
  const out: string[] = [];
  const re = /\\(?:text|mathrm|operatorname)\s*\{([^{}]*)\}|\\([A-Za-z]+|.)|(\d+(?:\{,\}\d{3})*(?:\.\d+)?|\.\d+)|(\S)/gs;
  for (let m = re.exec(tex); m; m = re.exec(tex)) {
    if (m[1] !== undefined) { const word = m[1].trim(); if (FN[word]) out.push(`\\${word}`); else if (/^[A-Za-z][A-Za-z ]*$/.test(word)) out.push(`"${word}`); else throw new Unread(); } else if (m[2] !== undefined) { if (!SPACE.test(m[2])) out.push(`\\${m[2]}`); } else if (m[3] !== undefined) out.push(m[3].replaceAll('{,}', ''));
    else if (m[4] !== '~' && m[4] !== '&') out.push(m[4]!);
  }
  return out;
}

const num = (v: number, text?: string): Ex => ({ at: () => v, ...(text ? { num: { v, half: 0.5 * 10 ** -(text.split('.')[1]?.length ?? 0) } } : {}) });
class Reader {
  private i = 0;
  /** Decimals read, each with how far off its rounding can put it. */
  readonly rounded: number[] = [];
  readonly names = new Set<string>();
  private bound: string[] = [];
  private inside = 0;
  constructor(private readonly t: string[], private readonly functions: ReadonlySet<string>) {}
  private now(): string | undefined { return this.t[this.i]; }
  private eat(s: string) { if (this.now() !== s) throw new Unread(); this.i += 1; }
  whole(): Ex { const e = this.sum(); if (this.i < this.t.length) throw new Unread(); return e; }
  private sum(): Ex {
    let left: Ex | null = null;
    for (;;) {
      let sign = 1, signed = false;
      while (this.now() === '+' || this.now() === '-' || this.now() === '−') { if (this.now() !== '+') sign = -sign; signed = true; this.i += 1; }
      if (left && !signed) return left;
      const right: Ex = this.product(), was = left as Ex | null;
      if (was) left = { at: (e) => was.at(e) + sign * right.at(e) };
      else left = sign === 1 ? right : { at: (e) => -right.at(e), ...(right.num ? { num: { v: -right.num.v, half: right.num.half } } : {}) };
    }
  }
  /** Whether another factor stands here, with no sign between. */
  private more(): boolean {
    const t = this.now();
    if (t === undefined || /^[+\-−)\]}=|,!^_/*]$/.test(t) || t === '\\}' || t === '\\cdot' || t === '\\times' || t === '\\div') return false;
    return !(this.inside && t === 'd' && this.isLetter(this.t[this.i + 1]));
  }
  private isLetter(t: string | undefined): boolean { return !!t && (/^[A-Za-z]$/.test(t) || (t.startsWith('\\') && GREEK.test(t.slice(1)))); }
  private product(stopAtFunction = false): Ex {
    let left = this.power(), plain = !!left.num;
    for (;;) {
      const t = this.now();
      if (t === '*' || t === '\\cdot' || t === '\\times') { if (stopAtFunction) return left; this.i += 1; const a = left, b = this.power(); left = { at: (e) => a.at(e) * b.at(e) }; plain = false; } else if (t === '/' || t === '\\div') {
        if (stopAtFunction) return left;
        this.i += 1;
        const a = left, b = this.power();
        left = { at: (e) => a.at(e) / b.at(e) };
        // `1/2 mv²` is a half of it; `a/bc` could be read two ways.
        if (this.more() && !(plain && b.num)) throw new Unread();
        plain = false;
      } else if (this.more()) {
        if (stopAtFunction && t!.startsWith('\\') && FN[t!.slice(1)]) return left;
        const a = left, b = this.power();
        if (b.num) throw new Unread();
        left = { at: (e) => a.at(e) * b.at(e) }; plain = false;
      } else return left;
    }
  }
  private power(): Ex {
    let base = this.atom();
    while (this.now() === '!') { this.i += 1; const b = base; base = { at: (e) => { const n = b.at(e); if (!Number.isInteger(n) || n < 0 || n > 60) return NaN; let f = 1; for (let k = 2; k <= n; k += 1) f *= k; return f; } }; }
    if (this.now() !== '^') return base;
    this.i += 1;
    if (this.now() === '\\circ') { this.i += 1; return { at: (e) => base.at(e) * Math.PI / 180 }; }
    if (this.now() === '{' && this.t[this.i + 1] === '\\circ' && this.t[this.i + 2] === '}') { this.i += 3; return { at: (e) => base.at(e) * Math.PI / 180 }; }
    const to = this.arg();
    if (this.now() === '^') throw new Unread();
    return { at: (e) => base.at(e) ** to.at(e) };
  }
  /** What a command is given: a group in braces, or the one piece that comes next. */
  private arg(): Ex {
    if (this.now() === '{') { this.i += 1; const e = this.closed(() => this.sum()); this.eat('}'); return e; }
    const t = this.now();
    // `x^23` is x² times 3 to LaTeX.
    if (t && /^\d{2,}$/.test(t)) throw new Unread();
    return this.atom();
  }
  /** Inside brackets, a `d` belongs to no integral around them. */
  private closed<T>(f: () => T): T { const was = this.inside; this.inside = 0; const r = f(); this.inside = was; return r; }
  private named(name: string): Ex {
    if (this.now() === '_') {
      this.i += 1;
      if (this.now() === '{') { let sub = '', deep = 0; do { const t = this.now(); if (t === undefined) throw new Unread(); if (t === '{') deep += 1; else if (t === '}') deep -= 1; else sub += t.replace(/^["\\]/, ''); this.i += 1; } while (deep); name += `_${sub}`; } else { name += `_${(this.now() ?? '').replace(/^["\\]/, '')}`; this.i += 1; }
    }
    if (this.now() === "'" || (this.now() === '(' && this.functions.has(name))) throw new Unread();
    if (this.now() === '^' && (this.t[this.i + 1] === "'" || this.t[this.i + 1] === '*' || this.t[this.i + 1] === '\\prime')) throw new Unread();
    if (!this.bound.includes(name)) this.names.add(name);
    return { name, at: (e) => e.get(name) ?? NaN };
  }
  private atom(): Ex {
    const t = this.now();
    if (t === undefined) throw new Unread();
    this.i += 1;
    if (/^[\d.]+$/.test(t)) { const v = Number(t); if (t.includes('.')) this.rounded.push(Math.abs((0.5 * 10 ** -t.split('.')[1]!.length) / (v || 1))); return num(v, t); }
    if (t === '(' || t === '[') { const e = this.closed(() => this.sum()); if (this.now() !== ')' && this.now() !== ']') throw new Unread(); this.i += 1; return { at: e.at }; }
    if (t === '{') { const e = this.closed(() => this.sum()); this.eat('}'); return e; }
    if (t === '|') { const e = this.closed(() => this.sum()); this.eat('|'); return { at: (env) => Math.abs(e.at(env)) }; }
    if (t.startsWith('"')) return this.named(t.slice(1));
    if (/^[A-Za-z]$/.test(t)) {
      if (t === 'e' && this.now() === '^') return num(Math.E);
      // An i may be the root of -1.
      if (t === 'i' && this.now() !== '_' && !this.bound.includes('i')) throw new Unread();
      return this.named(t);
    }
    const cmd = t.startsWith('\\') ? t.slice(1) : '';
    if (cmd === 'pi') return num(Math.PI);
    if (GREEK.test(cmd)) return this.named(cmd);
    if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
      if (this.now() === '{' && this.t[this.i + 1] === 'd' && this.t[this.i + 2] === '}') return this.derivative();
      if (this.now() === '{' && (this.t[this.i + 1] === 'd' || this.t[this.i + 1] === '\\partial') && this.t.slice(this.i).join('').match(/^\{(d|\\partial)[^{}]*\}\{(d|\\partial)[^{}]*\}/)) throw new Unread();
      const a = this.arg(), b = this.arg();
      return { at: (e) => a.at(e) / b.at(e) };
    }
    if (cmd === 'sqrt') {
      let n: Ex | null = null;
      if (this.now() === '[') { this.i += 1; n = this.closed(() => this.sum()); this.eat(']'); }
      const x = this.arg(), root = n;
      return { at: (e) => { const v = x.at(e), k = root ? root.at(e) : 2; return v < 0 && k % 2 === 1 ? -((-v) ** (1 / k)) : v ** (1 / k); } };
    }
    if (FN[cmd]) return this.applied(cmd);
    if (cmd === 'int') return this.integral();
    if (cmd === 'sum' || cmd === 'prod') return this.series(cmd === 'sum');
    throw new Unread();
  }
  private applied(cmd: string): Ex {
    let f = FN[cmd]!, to: Ex | null = null, base: Ex | null = null;
    if (cmd === 'log' && this.now() === '_') { this.i += 1; base = this.arg(); }
    if (this.now() === '^') {
      this.i += 1;
      if (this.now() === '{' && this.t[this.i + 1] === '-') { if (this.t[this.i + 2] !== '1' || this.t[this.i + 3] !== '}' || !INVERSE[cmd]) throw new Unread(); this.i += 4; f = FN[INVERSE[cmd]!]!; } else to = this.arg();
    }
    const x = this.now() === '(' || this.now() === '{' ? this.atom() : this.product(true);
    // Which log a bare one means does not matter among letters, but it does to a number.
    if (cmd === 'log' && !base && x.num) throw new Unread();
    if ((this.now() === '^' || this.now() === '!') && !to) throw new Unread();
    const lg = base, up = to;
    return { at: (e) => { let v = f(x.at(e)); if (lg) v /= Math.log(lg.at(e)); return up ? v ** up.at(e) : v; } };
  }
  /** `d/dx` of what follows, by small steps to either side. */
  private derivative(): Ex {
    this.i += 3; this.eat('{'); this.eat('d');
    const x = this.atom().name;
    if (!x) throw new Unread();
    this.eat('}');
    const f = this.product();
    return { at: (e) => { const v = e.get(x) ?? NaN, h = 1e-3 * Math.max(1, Math.abs(v)), g = (d: number) => f.at(new Map(e).set(x, v + d)); return (45 * (g(h) - g(-h)) - 9 * (g(2 * h) - g(-2 * h)) + g(3 * h) - g(-3 * h)) / (60 * h); } };
  }
  /** A definite integral, by Simpson's rule. One without its ends is a family of functions, and is left alone. */
  private integral(): Ex {
    let a: Ex | null = null, b: Ex | null = null;
    for (let k = 0; k < 2; k += 1) { if (this.now() === '_') { this.i += 1; a = this.arg(); } else if (this.now() === '^') { this.i += 1; b = this.arg(); } }
    if (!a || !b) throw new Unread();
    let at = this.i, deep = 0;
    while (at < this.t.length && !(deep === 0 && this.t[at] === 'd' && this.isLetter(this.t[at + 1]))) { if (/^[({[]$/.test(this.t[at]!)) deep += 1; else if (/^[)}\]]$/.test(this.t[at]!)) deep -= 1; at += 1; }
    const x = this.t[at + 1]?.replace(/^\\/, '');
    if (!x) throw new Unread();
    const from = a, to = b, known = this.names.has(x);
    this.bound.push(x); this.inside += 1;
    const f = this.now() === 'd' && at === this.i ? num(1) : this.sum();
    this.inside -= 1; this.bound.pop();
    if (this.i !== at) throw new Unread();
    this.i += 2;
    if (!known) this.names.delete(x);
    return { at: (e) => { const lo = from.at(e), hi = to.at(e), n = 200, h = (hi - lo) / n, g = (k: number) => f.at(new Map(e).set(x, lo + k * h)); let s = g(0) + g(n); for (let k = 1; k < n; k += 1) s += g(k) * (k % 2 ? 4 : 2); return s * h / 3; } };
  }
  private series(adds: boolean): Ex {
    this.eat('_'); this.eat('{');
    const k = this.now()!; this.i += 1;
    if (!/^[A-Za-z]$/.test(k)) throw new Unread();
    this.eat('=');
    const from = this.sum(); this.eat('}'); this.eat('^');
    const to = this.arg();
    this.bound.push(k); const f = this.product(); this.bound.pop();
    return { at: (e) => { const a = from.at(e), b = to.at(e); if (!Number.isInteger(a) || !Number.isInteger(b) || b - a > 500) return NaN; let s = adds ? 0 : 1; for (let j = a; j <= b; j += 1) { const v = f.at(new Map(e).set(k, j)); if (adds) s += v; else s *= v; } return s; } };
  }
}

interface Equation { left: Ex; right: Ex; names: ReadonlySet<string>; /** How far its rounded decimals can put it off, as a share. */ loose: number }
const equation = (a: Reader, left: Ex, b: Reader, right: Ex): Equation => ({ left, right, names: new Set([...a.names, ...b.names]), loose: 3 * [...a.rounded, ...b.rounded].reduce((x, y) => x + y, 0) });

/** The lines of an equation block, without the marks that only place them. Null when it is something else (a matrix, cases). */
export function linesOf(tex: string): string[] | null {
  const t = tex.replace(/\\(begin|end)\{(aligned|align\*?|gather\*?|gathered|split|equation\*?)\}(\[[a-z]\])?/g, '');
  if (/\\begin/.test(t)) return null;
  return t.split(/\\\\(?:\[[^\]]*\])?/).map((l) => l.replace(/\\(tag|label)\*?\{[^{}]*\}/g, '').replaceAll('&', ' ').trim().replace(/[,.;]$/, '').trim()).filter(Boolean);
}
/** A line cut at its equals signs, outside any brackets. */
function sides(tex: string): string[] {
  const out = ['']; let deep = 0;
  for (const c of tex) { if (c === '{') deep += 1; if (c === '}') deep -= 1; if (c === '=' && deep === 0) out.push(''); else out[out.length - 1] += c; }
  return out.map((s) => s.trim());
}

let seed = 1;
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const off = (q: Equation, e: Env) => { const l = q.left.at(e), r = q.right.at(e); return l * r > 0 ? Math.log(l / r) : (l - r) / (1 + Math.abs(l) + Math.abs(r)); };
const holds = (q: Equation, e: Env, loose = 0): boolean | null => {
  const l = q.left.at(e), r = q.right.at(e), d = Math.abs(l - r);
  if (!Number.isFinite(d)) return null;
  return d <= 1e-6 * Math.max(Math.abs(l), Math.abs(r)) || d < 1e-9 || d <= loose * Math.max(Math.abs(l), Math.abs(r));
};
/**
 * Moves these numbers to the nearest ones that make every equation true (Newton's method, the shortest step each time).
 * Above zero it goes by how many times as large, so 0.02 and 100,000 can stand in one equation.
 */
function solved(eqs: readonly Equation[], start: Env, free: readonly string[], anySign = true): Env | null {
  const e = new Map(start);
  for (let round = 0; round < 60; round += 1) {
    const r = eqs.map((q) => off(q, e));
    if (r.some((x) => !Number.isFinite(x))) return null;
    if (r.every((x) => Math.abs(x) < 1e-13)) return e;
    const J = eqs.map((q, i) => free.map((n) => { const v = e.get(n)!, h = 1e-6 * (anySign ? Math.max(1, Math.abs(v)) : v), up = off(q, new Map(e).set(n, v + h)), down = off(q, new Map(e).set(n, v - h)); return (Number.isFinite(up) && Number.isFinite(down) ? (up - down) / (2 * h) : Number.isFinite(up) ? (up - r[i]!) / h : 0) * (anySign ? 1 : v); }));
    const m = eqs.length, A = J.map((a, i) => [...J.map((b, j) => a.reduce((s, x, k) => s + x * b[k]!, 0)), r[i]!]);
    // Lines that say the same as each other leave no single answer: a touch on the diagonal picks the shortest step.
    const touch = 1e-9 * A.reduce((s, row, i) => s + row[i]!, 0) + 1e-14;
    A.forEach((row, i) => { row[i]! += touch; });
    for (let c = 0; c < m; c += 1) {
      let p = c; for (let i = c + 1; i < m; i += 1) if (Math.abs(A[i]![c]!) > Math.abs(A[p]![c]!)) p = i;
      [A[c], A[p]] = [A[p]!, A[c]!];
      const d = A[c]![c]!; if (Math.abs(d) < 1e-300) return null;
      for (let i = 0; i < m; i += 1) if (i !== c) { const f = A[i]![c]! / d; for (let k = c; k <= m; k += 1) A[i]![k]! -= f * A[c]![k]!; }
    }
    const y = A.map((row, i) => row[m]! / row[i]!);
    free.forEach((n, k) => { const step = J.reduce((s, row, i) => s + row[k]! * y[i]!, 0), v = e.get(n)!, most = anySign ? 0.5 * Math.max(1, Math.abs(v)) : 2, by = Math.max(-most, Math.min(most, step)); e.set(n, anySign ? v - by : v * Math.exp(-by)); });
  }
  return eqs.every((q) => Math.abs(off(q, e)) < 1e-10) ? e : null;
}
/** Letters a line gives a number outright: they are that number, and the rest is solved around them. */
function set(eqs: readonly Equation[]): { at: Env; rest: Equation[] } {
  const at: Env = new Map(), rest: Equation[] = [];
  for (const q of eqs) { const n = q.right.num && q.left.name; if (n && !at.has(n)) at.set(n, q.right.num!.v); else rest.push(q); }
  return { at, rest };
}
/** Numbers that make all of these true, found from many starts: letters above zero, or of any sign. */
function samples(all: readonly Equation[], names: readonly string[], anySign: boolean): Env[] {
  const out: Env[] = [], { at, rest: eqs } = set(all), free = names.filter((n) => !at.has(n));
  for (let k = 0; k < 48 && out.length < 16; k += 1) {
    const e = solved(eqs, new Map([...at, ...free.map((n): [string, number] => [n, (0.4 + random() * 2.4) * (anySign && random() < 0.5 ? -1 : 1)])]), free, anySign);
    if (e && free.every((n) => { const v = e.get(n)!; return Number.isFinite(v) && Math.abs(v) < 1e9 && (anySign || v > 1e-30); })) out.push(e);
  }
  return out;
}

export const said = (v: number): string => { const t = Math.abs(v) >= 1e6 || (v !== 0 && Math.abs(v) < 1e-4) ? v.toExponential(3) : String(Number(v.toPrecision(4))); return t.replace('-', '−'); };
const SHOWN: Record<string, string> = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', nu: 'ν', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', eta: 'η', kappa: 'κ', Delta: 'Δ', Omega: 'Ω', Phi: 'Φ', Psi: 'Ψ', Theta: 'Θ', hbar: 'ħ', ell: 'ℓ' };
const shown = (n: string) => n.split('_').map((p) => SHOWN[p] ?? p).join('');
/** Easy numbers to show it with: whole ones, and one letter worked out from them. */
function example(all: readonly Equation[], q: Equation, every: readonly string[], any: Env): Env {
  const { at, rest: eqs } = set(all), names = every.filter((n) => !at.has(n));
  const last = q.left.name ?? q.right.name;
  for (const v of [...names].sort((a, b) => Number(b === last) - Number(a === last))) {
    for (let from = 1; from < 4; from += 1) {
      const e = solved(eqs, new Map([...at, ...names.map((n, k): [string, number] => [n, n === v ? 1.3 : from + k])]), [v], false);
      if (e && e.get(v)! > 0 && holds(q, e) === false) return e;
    }
  }
  return any;
}
function why(eqs: readonly Equation[], q: Equation, names: readonly string[], found: readonly Env[]): string {
  const e = example(eqs, q, names, found[0]!), v = q.left.name ?? q.right.name, l = q.left.at(e), r = q.right.at(e);
  const used = [...q.names].filter((n) => n !== v).map((n) => `${shown(n)} = ${said(e.get(n)!)}`), many = used.length > 1 ? `${used.slice(0, -1).join(', ')} and ${used.at(-1)!}` : used[0];
  const first = v ? `the lines above give ${shown(v)} = ${said(e.get(v)!)}, and this one gives ${said(q.left.name === v ? r : l)}` : `the left side is ${said(l)} and the right side is ${said(r)}`;
  const start = many ? `With ${many}, ${first}.` : `${first[0]!.toUpperCase()}${first.slice(1)}.`;
  const ratios = found.map((s) => q.right.at(s) / q.left.at(s)), x = ratios[0]!;
  if (!q.names.size || !ratios.every((y) => Math.abs(y / x - 1) < 1e-6)) return start;
  if (Math.abs(x + 1) < 1e-6) return `${start} The sign is the other way round.`;
  for (const [f, word] of [[1, ''], [Math.PI, 'π']] as const) {
    for (const [y, what] of [[x / f, 'big'], [1 / x / f, 'small']] as const) { const n = Math.round(y); if (n > (f === 1 ? 1 : 0) && n <= 100 && Math.abs(y / n - 1) < 1e-6) return `${start} The right side is ${n === 2 && !word ? (what === 'big' ? 'twice' : 'half of') : `${n === 1 && word ? '' : n}${word} times`} ${n === 2 && !word ? 'what it should be' : `too ${what}`}.`; }
  }
  return start;
}

/**
 * Each line of a block of equations with what can be said of it. `given`: lines the person said are facts of their own,
 * not steps. After a wrong line the rest waits: it would only be wrong again.
 */
export function checkSteps(tex: string, given: ReadonlySet<string> = new Set()): Step[] | null {
  const lines = linesOf(tex);
  if (!lines) return null;
  seed = 20261231;
  const functions = new Set([...tex.matchAll(/([A-Za-z])\s*(?:\\left)?\(\s*(?:[A-Za-z]|\d+|\\[a-z]+)\s*(?:\\right)?\)/g)].map((m) => m[1]!));
  const facts: Equation[] = [], known = new Set<string>(), out: Step[] = [];
  let before: string | null = null, stopped = false, rough = 0, gap = false;
  for (const line of lines) {
    if (stopped) { out.push({ tex: line, state: 'after' }); continue; }
    try {
      const parts = sides(line);
      if (parts.length < 2) { before = parts[0]!; const r = new Reader(pieces(before), functions); r.whole(); for (const n of r.names) known.add(n); out.push({ tex: line, state: 'start' }); continue; }
      if (parts[0] === '') { if (before === null) throw new Unread(); parts[0] = before; }
      const read = parts.map((p) => { const r = new Reader(pieces(p), functions); return { r, e: r.whole() }; });
      const first = out.length === 0 || !out.some((s) => s.state !== 'unread');
      let state: StepState | null = null, reason: string | undefined;
      for (let k = 1; k < read.length; k += 1) {
        const q = equation(read[k - 1]!.r, read[k - 1]!.e, read[k]!.r, read[k]!.e);
        const got: Judged = given.has(line) ? { state: 'given' } : judged(q, facts, known, first && k === 1 && parts[0] !== before, rough);
        // A line above that could not be read may say what makes this one right.
        if (got.state === 'unread' || (gap && got.state === 'wrong')) throw new Unread();
        // What a line says is the least sure of its parts.
        if (state === null || got.state === 'wrong' || (got.state === 'rounded' && state !== 'new')) state = got.state;
        if (got.state === 'wrong') { reason = got.why; break; }
        // A line that follows adds nothing the lines above don't have, unless it picks one of two roots.
        if (got.state === 'start' || got.state === 'new' || got.state === 'given' || got.root) facts.push(q); else rough += q.loose;
        for (const n of q.names) known.add(n);
      }
      out.push({ tex: line, state: state!, ...(reason ? { why: reason } : {}) });
      if (state === 'wrong') stopped = true;
      before = parts.at(-1)!;
    } catch (e) {
      if (!(e instanceof Unread)) throw e;
      out.push({ tex: line, state: 'unread' });
      before = null; gap = true;
    }
  }
  return out;
}

interface Judged { state: StepState; why?: string; root?: true }
function judged(q: Equation, facts: readonly Equation[], known: ReadonlySet<string>, first: boolean, rough: number): Judged {
  const all = [...new Set([...known, ...q.names])], loose = q.loose + facts.reduce((s, f) => s + f.loose, rough);
  const fits = (found: readonly Env[]) => { const got = found.map((e) => holds(q, e)).filter((x): x is boolean => x !== null); return { of: got.length, yes: got.filter(Boolean).length }; };
  const lone = q.right.num ?? q.left.num;
  const near = (found: readonly Env[]) => found.length > 0 && found.every((e) => { const l = q.left.at(e), r = q.right.at(e); return lone ? Math.abs(l - r) <= lone.half * 1.02 + loose * Math.max(Math.abs(l), Math.abs(r)) : loose > 0 && holds(q, e, loose) === true; });
  if (q.names.size === 0) { const ok = holds(q, new Map()); return ok === null ? { state: 'unread' } : ok ? { state: 'always' } : near([new Map()]) ? { state: 'rounded' } : { state: 'wrong', why: why([], q, [], [new Map()]) }; }
  const anywhere = fits(samples([], [...q.names], false));
  if (anywhere.of >= 5 && anywhere.yes === anywhere.of) return { state: 'always' };
  if (first) return { state: 'start' };
  if (!facts.length) return anywhere.of >= 5 && !q.left.name && !q.right.name && anywhere.yes === 0 && !lone && [...q.names].every((n) => known.has(n)) ? { state: 'wrong', why: why([], q, [...q.names], samples([], [...q.names], false)) } : { state: 'new' };
  if ([...q.names].some((n) => !known.has(n))) return { state: 'new' };
  let found = samples(facts, all, false);
  let got = fits(found);
  if (got.of < 5) { found = samples(facts, all, true); got = fits(found); if (got.of < 5) return { state: 'unread' }; }
  if (got.yes === got.of) return { state: 'follows' };
  if (near(found)) return { state: 'rounded' };
  // One of two roots is a fair step, and so is the one below zero.
  const either = fits(samples(facts, all, true));
  if (either.yes >= either.of * 0.2 && either.of >= 5) return { state: 'follows', root: true };
  if (got.yes > 0 || either.yes > 0) return { state: 'unread' };
  // A letter still free to be anything is given a number here: a fact, not a step.
  const v = q.left.name && q.right.num ? q.left.name : q.right.name && q.left.num ? q.right.name : null;
  if (v) { const at = found.map((e) => e.get(v)!); if (Math.max(...at) - Math.min(...at) > 1e-3) return { state: 'given' }; }
  return { state: 'wrong', why: why(facts, q, all, found) };
}
