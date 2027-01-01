import { columnIndex, columnName } from './sheets-view';

/**
 * Units (docs/guide/units.md). A column's unit is the one its heading gives, `Length (m)`, so it stays with the table in
 * any program. A formula's unit is worked out from those of the cells it uses, and held against what its own heading
 * says. Nothing is said where a unit isn't known: a wrong question is worse than a missing one.
 */

/** What a unit is made of (powers of the base ones), and how many of those one of it is. */
export interface Unit { of: Record<string, number>; scale: number }
const PLAIN: Unit = { of: {}, scale: 1 };

const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));
const clean = (of: Record<string, number>) => Object.fromEntries(Object.entries(of).filter(([, n]) => Math.abs(n) > 1e-9));
const times = (a: Unit, b: Unit, by = 1): Unit => {
  const of = { ...a.of };
  for (const [k, n] of Object.entries(b.of)) of[k] = (of[k] ?? 0) + n * by;
  return { of: clean(of), scale: a.scale * b.scale ** by };
};
const power = (a: Unit, n: number): Unit => ({ of: clean(Object.fromEntries(Object.entries(a.of).map(([k, v]) => [k, v * n]))), scale: a.scale ** n });
const alike = (a: Unit, b: Unit) => { const [x, y] = [clean(a.of), clean(b.of)]; return Object.keys(x).length === Object.keys(y).length && Object.entries(x).every(([k, n]) => near(n, y[k] ?? 0)); };
const isPlain = (u: Unit) => Object.keys(u.of).length === 0;

const base = (of: Record<string, number>, scale = 1): Unit => ({ of, scale });
const N = { kg: 1, m: 1, s: -2 }, J = { kg: 1, m: 2, s: -2 }, W = { kg: 1, m: 2, s: -3 }, V = { kg: 1, m: 2, s: -3, A: -1 };
/** Units a prefix may go before (km, mV, µg). */
const PREFIXED: Record<string, Unit> = {
  m: base({ m: 1 }), s: base({ s: 1 }), g: base({ kg: 1 }, 1e-3), A: base({ A: 1 }), K: base({ K: 1 }), mol: base({ mol: 1 }), cd: base({ cd: 1 }), N: base(N), J: base(J), W: base(W), V: base(V),
  Pa: base({ kg: 1, m: -1, s: -2 }), Hz: base({ s: -1 }), C: base({ A: 1, s: 1 }), F: base({ kg: -1, m: -2, s: 4, A: 2 }), 'Ω': base({ kg: 1, m: 2, s: -3, A: -2 }), ohm: base({ kg: 1, m: 2, s: -3, A: -2 }),
  T: base({ kg: 1, s: -2, A: -1 }), Wb: base({ ...V, s: -2 }), H: base({ kg: 1, m: 2, s: -2, A: -2 }), L: base({ m: 3 }, 1e-3), l: base({ m: 3 }, 1e-3), eV: base(J, 1.602176634e-19), Wh: base(J, 3600), bar: base({ kg: 1, m: -1, s: -2 }, 1e5), cal: base(J, 4.184), B: base({ byte: 1 }), M: base({ mol: 1, m: -3 }, 1000),
};
const PREFIXES: Record<string, number> = { p: 1e-12, n: 1e-9, 'µ': 1e-6, 'μ': 1e-6, u: 1e-6, m: 1e-3, c: 1e-2, d: 1e-1, h: 1e2, k: 1e3, M: 1e6, G: 1e9, T: 1e12 };
const WHOLE: Record<string, Unit> = {
  min: base({ s: 1 }, 60), h: base({ s: 1 }, 3600), hr: base({ s: 1 }, 3600), hour: base({ s: 1 }, 3600), d: base({ s: 1 }, 86400), day: base({ s: 1 }, 86400), sec: base({ s: 1 }), second: base({ s: 1 }), minute: base({ s: 1 }, 60), week: base({ s: 1 }, 604800),
  t: base({ kg: 1 }, 1000), lb: base({ kg: 1 }, 0.45359237), oz: base({ kg: 1 }, 0.028349523125), in: base({ m: 1 }, 0.0254), ft: base({ m: 1 }, 0.3048), yd: base({ m: 1 }, 0.9144), mi: base({ m: 1 }, 1609.344), ha: base({ m: 2 }, 1e4), mph: base({ m: 1, s: -1 }, 0.44704), kph: base({ m: 1, s: -1 }, 1 / 3.6), atm: base({ kg: 1, m: -1, s: -2 }, 101325),
  rad: base({ rad: 1 }), deg: base({ rad: 1 }, Math.PI / 180), '°': base({ rad: 1 }, Math.PI / 180), '°C': base({ '°C': 1 }), '°F': base({ '°F': 1 }), $: base({ $: 1 }), '€': base({ '€': 1 }), '£': base({ '£': 1 }), '¥': base({ '¥': 1 }), USD: base({ $: 1 }), EUR: base({ '€': 1 }), GBP: base({ '£': 1 }),
};

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const own = <T>(of: Record<string, T>, key: string): T | undefined => (Object.hasOwn(of, key) ? of[key] : undefined);
const named = (s: string): Unit | null => {
  const whole = own(WHOLE, s) ?? own(PREFIXED, s);
  if (whole) return whole;
  const by = own(PREFIXES, s[0] ?? ''), rest = own(PREFIXED, s.slice(1));
  return by !== undefined && rest ? { of: rest.of, scale: rest.scale * by } : null;
};

/** `m/s²`, `kg m^2 s^-2`, `N·m`: what a unit written in words is, or null when it isn't one. */
export function unitIn(said: string): Unit | null {
  let text = said.trim().replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (m) => `^${[...m].map((c) => (c === '⁻' ? '-' : String(RAISED.indexOf(c)))).join('')}`).replace(/−/g, '-').replace(/\*\*/g, '^').replace(/\bper\b/g, '/');
  if (!text) return null;
  let out: Unit = PLAIN, under = false, some = false;
  // Everything after a stroke is under it, as in J/(kg K); a second stroke is written by few and read two ways.
  const parts = text.split('/');
  if (parts.length > 2) return null;
  for (text of parts) {
    for (const word of text.replace(/^\s*\((.*)\)\s*$/, '$1').split(/[\s·*×.⋅]+/).filter(Boolean)) {
      if (word === '1' && !under) continue;
      const m = /^([^\d^+-]+)(?:\^?([+-]?\d+))?$/.exec(word), u = m && named(m[1]!);
      if (!m || !u) return null;
      out = times(out, power(u, m[2] ? Number(m[2]) : 1), under ? -1 : 1);
      some = true;
    }
    under = true;
  }
  // "USD m" is millions, not metres.
  return some && !(out.of.m === 1 && ['$', '€', '£', '¥'].some((k) => out.of[k] === 1)) ? out : null;
}

/** A heading's name and the unit after it: `Length (m)`, `Speed [m/s]`. */
export function unitOf(heading: string): { name: string; said: string; unit: Unit } | null {
  const m = /^(.*\S)\s*[([]([^()[\]]*(?:\([^()]*\)[^()[\]]*)?)[)\]]\s*$/.exec(heading.trim()), unit = m && unitIn(m[2]!);
  return m && unit ? { name: m[1]!, said: m[2]!.trim(), unit } : null;
}

const raised = (n: number) => (n === 1 ? '' : [...String(n)].map((c) => (c === '-' ? '⁻' : RAISED[Number(c)]!)).join(''));
/** Units with a name of their own, tried before writing one out. */
const KNOWN = ['m', 's', 'kg', 'A', 'K', 'mol', 'N', 'J', 'W', 'V', 'Pa', 'Hz', 'C', 'Ω', 'L', 'm/s', 'm/s²', 'm²', 'm³', 'rad'];
/** A unit as people write it; null when it takes a number to say it (such as 0.01 m³) or a root of one. */
export function unitSay(u: Unit, words: readonly string[] = []): string | null {
  if (isPlain(u)) return near(u.scale, 1) ? '' : null;
  for (const w of [...words, ...KNOWN]) { const k = unitIn(w); if (k && alike(k, u) && near(k.scale, u.scale)) return w; }
  // Made of the units the table itself uses: s × s is s², cm by cm is cm².
  const used = words.flatMap((w) => { const k = unitIn(w), of = k ? Object.keys(k.of) : []; return k && of.length === 1 && !/[\d/⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(w) ? [{ of: of[0]!, w, k }] : []; });
  const make = (left: [string, number][], scale: number, top: string[], bottom: string[]): string | null => {
    const [first, ...rest] = left;
    if (!first) return near(scale, u.scale) ? `${top.join('·') || '1'}${bottom.length ? `/${bottom.length > 1 ? `(${bottom.join('·')})` : bottom[0]}` : ''}` : null;
    const plain = unitIn(first[0]);
    for (const { w, k } of [...used.filter((x) => x.of === first[0]), ...(plain ? [{ w: first[0], k: plain }] : [])]) {
      const by = first[1] / k.of[first[0]]!;
      if (!Number.isInteger(by)) continue;
      const one = `${w}${raised(Math.abs(by))}`, out = make(rest, scale * k.scale ** by, by > 0 ? [...top, one] : top, by > 0 ? bottom : [...bottom, one]);
      if (out) return out;
    }
    return null;
  };
  return make(Object.entries(u.of), 1, [], []);
}

/** What a part of a formula comes to: a unit and the plain numbers it was multiplied by; `any` for a plain number; null when not known. */
type Worth = { unit: Unit; by: number; any?: boolean } | null;
/** Something that can't be: two things added that aren't alike. */
class Off extends Error {}

type Token = { is: 'number' | 'ref' | 'name' | 'text' | 'op'; text: string };
function tokens(formula: string): Token[] | null {
  const out: Token[] = [], from = formula.slice(1);
  const rule = /\s+|(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|("(?:[^"]|"")*")|((?:'[^']+'|[A-Za-z_][\w.]*)![$A-Za-z0-9:]+)|(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?(?![\w(.]))|([A-Za-z_][\w.]*)|(<=|>=|<>|[-+*/^(),<>=&%:])/gy;
  while (rule.lastIndex < from.length) {
    const at = rule.lastIndex, m = rule.exec(from);
    if (!m || rule.lastIndex === at) return null;
    const is = (['number', 'text', 'name', 'ref', 'name', 'op'] as const).find((_, i) => m[i + 1] !== undefined);
    // A cell of another sheet: its heading isn't here.
    if (is) out.push(m[3] !== undefined ? { is: 'name', text: '!' } : { is, text: m[0] });
  }
  return out;
}

/** Functions that give back what they are given, when all of it is alike. */
const SAME = new Set(['SUM', 'AVERAGE', 'MIN', 'MAX', 'MEDIAN', 'STDEV', 'STDEV.S', 'STDEV.P', 'STDEVP', 'IFERROR', 'MODE', 'MOD', 'AVEDEV', 'GEOMEAN']);
const FIRST = new Set(['ABS', 'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'INT', 'TRUNC', 'LARGE', 'SMALL', 'PERCENTILE', 'QUARTILE', 'INTERCEPT', 'STEYX', 'TRIMMEAN', 'CEILING', 'FLOOR', 'SUMIF', 'AVERAGEIF']);
const COUNTS = new Set(['COUNT', 'COUNTA', 'COUNTIF', 'COUNTIFS', 'COUNTBLANK', 'PI', 'ROW', 'COLUMN', 'ROWS', 'COLUMNS', 'CORREL', 'PEARSON', 'RSQ', 'SIGN', 'RAND', 'T.TEST']);
const BARE = new Set(['EXP', 'LN', 'LOG', 'LOG10', 'ASIN', 'ACOS', 'ATAN']);
const TURN = new Set(['SIN', 'COS', 'TAN']);
const NUMBER = (by: number): Worth => ({ unit: PLAIN, by, any: true });

function worth(formula: string, of: (ref: string) => Worth, say: (u: Unit) => string): Worth {
  const all = tokens(formula);
  if (!all) return null;
  let at = 0;
  const is = (text: string) => all[at]?.is === 'op' && all[at]!.text === text;
  const eat = (text: string) => { if (!is(text)) throw new SyntaxError(text); at++; };
  /** Two things put together by + or -, or held against each other. */
  const both = (a: Worth, b: Worth, how: string): Worth => {
    // 0.5 more of something is of its kind; so is a temperature moved to another scale, which can't be told from here.
    if (a?.any && b?.any) return NUMBER(NaN);
    const [x, y] = a?.any ? [b, a] : [a, b];
    if (!x || !y) return null;
    if (y.any) return '°C' in x.unit.of || '°F' in x.unit.of || 'K' in x.unit.of ? null : { unit: x.unit, by: NaN };
    if (!alike(x.unit, y.unit)) throw new Off(`${how} ${say(a!.unit) || 'a plain number'} and ${say(b!.unit) || 'a plain number'}`);
    if (!near(x.unit.scale, y.unit.scale)) {
      // One of them may have been brought to the other's size by a number: 100 * m + cm.
      if (!near(x.by, 1) || !near(y.by, 1)) return null;
      throw new Off(`${how} ${say(a!.unit)} and ${say(b!.unit)}`);
    }
    return { unit: x.unit, by: near(x.by, y.by) ? x.by : NaN };
  };
  const compare = (): Worth => {
    let a = add();
    while (all[at]?.is === 'op' && /^(?:<=|>=|<>|[<>=&])$/.test(all[at]!.text)) { const op = all[at++]!.text, b = add(); if (op !== '&') both(a, b, 'compares'); a = op === '&' ? null : NUMBER(NaN); }
    return a;
  };
  const add = (): Worth => { let a = mul(); while (is('+') || is('-')) { const how = all[at++]!.text === '+' ? 'adds' : 'subtracts'; a = both(a, mul(), how); } return a; };
  const mul = (): Worth => {
    let a = unary();
    while (is('*') || is('/')) {
      const by = all[at++]!.text === '*' ? 1 : -1, b = unary();
      a = a && b ? { unit: times(a.unit, b.unit, by), by: a.by * b.by ** by, ...(a.any && b.any ? { any: true } : {}) } : null;
    }
    return a;
  };
  const unary = (): Worth => { if (is('-') || is('+')) { const minus = all[at++]!.text === '-', a = unary(); return a && { ...a, by: minus ? -a.by : a.by }; } return raise(); };
  const raise = (): Worth => {
    let a = one();
    while (is('^') || is('%')) {
      if (all[at++]!.text === '%') { a = a && { ...a, by: a.by / 100 }; continue; }
      const n = is('-') || is('+') ? unary() : one();
      a = a && n?.any ? (a.any ? NUMBER(a.by ** n.by) : Number.isFinite(n.by) ? { unit: power(a.unit, n.by), by: a.by ** n.by } : null) : null;
    }
    return a;
  };
  const one = (): Worth => {
    const t = all[at++];
    if (!t) throw new SyntaxError('end');
    if (t.is === 'number') return NUMBER(Number(t.text));
    if (t.is === 'text') return null;
    if (t.is === 'ref') return of(t.text.replace(/\$/g, '').toUpperCase());
    if (t.is === 'op') { if (t.text !== '(') throw new SyntaxError(t.text); const a = compare(); eat(')'); return a; }
    if (!is('(')) return null;
    eat('(');
    const args: Worth[] = [];
    // A place left empty, IF(a,,b), is nothing.
    while (!is(')')) { if (is(',')) { at++; args.push(null); continue; } args.push(compare()); if (is(',')) { at++; if (is(')')) args.push(null); } }
    eat(')');
    const f = t.text.toUpperCase(), a = args[0] ?? null, b = args[1] ?? null;
    if (f === 'IF') return args.length > 2 ? alikeOr(b, args[2]!) : b;
    if (f === 'PI') return NUMBER(Math.PI);
    if (COUNTS.has(f)) return NUMBER(NaN);
    if (f === 'SUMIF' || f === 'AVERAGEIF') return args[2] ?? (args.length < 3 ? a : null);
    if (FIRST.has(f)) return a;
    if (f === 'SUM' || f === 'MIN' || f === 'MAX' || f === 'AVERAGE') return args.length ? args.reduce((x, y) => both(x, y, f === 'SUM' ? 'adds' : 'puts together')) : null;
    if (SAME.has(f)) return args.reduce(alikeOr, a);
    if (f === 'VAR' || f === 'VAR.S' || f === 'VAR.P' || f === 'DEVSQ' || f === 'SUMSQ') return args.length === 1 && a && !a.any ? { unit: power(a.unit, 2), by: a.by ** 2 } : null;
    if (f === 'SQRT') return a && (a.any ? NUMBER(Math.sqrt(a.by)) : { unit: power(a.unit, 0.5), by: Math.sqrt(a.by) });
    if (f === 'POWER') return a && b?.any && Number.isFinite(b.by) ? (a.any ? NUMBER(a.by ** b.by) : { unit: power(a.unit, b.by), by: a.by ** b.by }) : null;
    if (f === 'PRODUCT' || f === 'SUMPRODUCT') return args.length > 1 ? args.reduce((x, y) => (x && y ? { unit: times(x.unit, y.unit), by: x.by * y.by, ...(x.any && y.any ? { any: true } : {}) } : null)) : null;
    if (f === 'SLOPE') return a && b ? { unit: times(a.unit, b.unit, -1), by: a.by / b.by } : null;
    if (f === 'RADIANS' || f === 'DEGREES') return a && !a.any && !('rad' in a.unit.of) && !isPlain(a.unit) ? null : { unit: base({ rad: 1 }, f === 'RADIANS' ? 1 : Math.PI / 180), by: 1 };
    if (TURN.has(f)) { if (a && !a.any && a.unit.of.rad === 1 && near(a.unit.scale, Math.PI / 180) && near(a.by, 1)) throw new Off(`${f} takes radians, and is given ${say(a.unit)}`); return NUMBER(NaN); }
    if (BARE.has(f)) { if (a && !a.any && !isPlain(a.unit)) throw new Off(`${f} takes a plain number, and is given ${say(a.unit)}`); return NUMBER(NaN); }
    return null;
  };
  try { const out = compare(); return at === all.length ? out : null; } catch (e) { if (e instanceof SyntaxError) return null; throw e; }
}
const alikeOr = (a: Worth, b: Worth): Worth => (a?.any ? b : b?.any ? a : a && b && alike(a.unit, b.unit) && near(a.unit.scale, b.unit.scale) ? { unit: a.unit, by: near(a.by, b.by) ? a.by : NaN } : null);

export interface ColumnUnit {
  col: number;
  name: string;
  /** What its heading says, `m`; empty when it says nothing. */
  said: string;
  /** What its formulas come to, when it has any that can be read. */
  made?: string;
  /** How, in the columns' names: `Ten swings ÷ 10`. Left out when that would be long. */
  how?: string;
  /** The first cell where something doesn't agree, how many there are, and what is wrong. */
  off?: { row: number; cells: number; says: string };
}
/** What is wrong in a cell; `mixed` when it puts together things that can't be, so its number means nothing. */
export interface UnitOff { says: string; mixed: boolean }
export interface Units { columns: ColumnUnit[]; /** Cells that don't agree, by `row:column`. */ off: Map<string, UnitOff> }

/** The units of a sheet whose first row is its headings. */
export function unitsOf(cells: readonly (readonly string[])[]): Units {
  const top = cells[0] ?? [], heads = top.map((t) => (t.startsWith('=') ? null : unitOf(t))), off = new Map<string, UnitOff>();
  if (!heads.some(Boolean)) return { columns: [], off };
  const words = [...new Set(heads.flatMap((h) => (h ? [h.said] : [])))];
  const say = (u: Unit) => unitSay(u, words) ?? 'another unit';
  // A column with no unit of its own has that of its formulas, when they all come to one.
  const worked = new Map<number, Worth>(), busy = new Set<number>();
  const ofColumn = (c: number): Worth => {
    const h = heads[c];
    if (h) return { unit: h.unit, by: 1 };
    if (worked.has(c)) return worked.get(c)!;
    if (busy.has(c)) return null;
    busy.add(c);
    let out: Worth = null;
    for (let r = 1; r < Math.min(cells.length, 200); r++) {
      const text = cells[r]?.[c] ?? '';
      if (!text) continue;
      const w = text.startsWith('=') ? read(text) : null;
      if (!w || w.any || (out && !(alike(out.unit, w.unit) && near(out.unit.scale, w.unit.scale)))) { out = null; break; }
      out = { unit: w.unit, by: 1 };
      // The first says it for a column filled down; the last may be its total, which is alike.
      if (r > 2) break;
    }
    busy.delete(c);
    worked.set(c, out);
    return out;
  };
  const ofRef = (ref: string): Worth => {
    const [from, to] = ref.split(':').map((p) => /^([A-Z]+)(\d+)$/.exec(p)!), a = columnIndex(from![1]!), b = to ? columnIndex(to[1]!) : a;
    if (Number(from![2]) < 2 && !to) return null;
    let out = ofColumn(Math.min(a, b));
    for (let c = Math.min(a, b) + 1; c <= Math.max(a, b); c++) out = alikeOr(out, ofColumn(c));
    return out;
  };
  const read = (text: string): Worth => { try { return worth(text, ofRef, say); } catch (e) { if (e instanceof Off) return null; throw e; } };
  const columns: ColumnUnit[] = [];
  const seen = new Map<string, UnitOff | null>();
  const nameAt = (c: number) => heads[c]?.name ?? (top[c]?.trim() || `Column ${columnName(c)}`);
  for (let c = 0; c < top.length; c++) {
    const h = heads[c], name = nameAt(c);
    let made: string | undefined, how: string | null = null, first: ColumnUnit['off'];
    for (let r = 1; r < cells.length; r++) {
      const text = cells[r]?.[c] ?? '';
      if (!text.startsWith('=')) continue;
      // Filled down, a formula is the same but for its rows.
      const key = `${c} ${text.replace(/(\$?[A-Za-z]{1,3}\$?)(\d+)/g, (_m, l: string, n: string) => `${l}${Number(n) < 2 ? n : '#'}`)}`;
      let wrong = seen.get(key);
      if (wrong === undefined) {
        let says = '', mixed = false;
        try {
          const w = worth(text, ofRef, say);
          if (w && !w.any) {
            const it = unitSay(w.unit, words);
            if (it && made === undefined) { made = it; how = howSay(text, nameAt); }
            if (h && !alike(w.unit, h.unit)) says = `This comes to ${it || (it === '' ? 'a plain number' : 'another unit')}, and its heading says ${h.said}.`;
            else if (h) {
              const ratio = w.unit.scale / h.unit.scale;
              // Another size of the same thing: right when a number in the formula brings it there.
              if (!near(ratio, 1) && (near(w.by, 1) || near(w.by, 1 / ratio))) says = near(w.by, 1) ? `This comes to ${it ?? 'another size of unit'}, and its heading says ${h.said}. It needs ${ratio >= 1 ? `× ${short(ratio)}` : `÷ ${short(1 / ratio)}`}.` : `This turns ${it ?? 'its unit'} into ${h.said} the wrong way round. It needs ${ratio >= 1 ? `× ${short(ratio)}` : `÷ ${short(1 / ratio)}`}.`;
              else if (!near(ratio, 1)) made = h.said;
            }
          }
        } catch (e) {
          if (!(e instanceof Off)) throw e;
          mixed = !e.message.includes('takes');
          says = mixed ? `This ${e.message}, which can’t go together.` : `${e.message}.`;
        }
        wrong = says ? { says, mixed } : null;
        seen.set(key, wrong);
      }
      if (!wrong) continue;
      off.set(`${r}:${c}`, wrong);
      if (first) first.cells++; else first = { row: r, cells: 1, says: wrong.says };
    }
    if (h || made || first) columns.push({ col: c, name, said: h?.said ?? '', ...(made ? { made } : {}), ...(how ? { how } : {}), ...(first ? { off: first } : {}) });
  }
  return { columns, off };
}
const short = (n: number) => Number(n.toPrecision(6)).toLocaleString('en-US', { maximumFractionDigits: 6 });

/** A formula in the names of its columns, when it is short: `=B2/10` is `Ten swings ÷ 10`. */
function howSay(formula: string, nameAt: (c: number) => string): string | null {
  const all = tokens(formula);
  if (!all || all.length < 2 || all.some((t) => t.is === 'name' || t.is === 'text' || t.text.includes(':'))) return null;
  const out = all.map((t) => (t.is === 'ref' ? nameAt(columnIndex(/[A-Z]+/i.exec(t.text)![0].toUpperCase())) : t.text === '*' ? ' × ' : t.text === '/' ? ' ÷ ' : t.text === '-' ? ' − ' : /^(?:[+<>=]|<=|>=|<>)$/.test(t.text) ? ` ${t.text} ` : t.text)).join('');
  return out.replace(/\^2(?!\d)/g, '²').replace(/\^3(?!\d)/g, '³').length <= 44 ? out.replace(/\^2(?!\d)/g, '²').replace(/\^3(?!\d)/g, '³') : null;
}

/** A heading with this unit after its name, in place of the one it had: `Length (cm)`. */
export const withUnit = (heading: string, unit: string): string => { const name = unitOf(heading)?.name ?? heading.trim(); return unit.trim() ? `${name} (${unit.trim()})` : name; };
