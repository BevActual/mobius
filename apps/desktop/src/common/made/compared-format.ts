import type { ComparedFound, ComparedLimit, ComparedSource, ComparedTable, ComparedThing } from '@mobius/shared';
import { systemLocale } from '../time/dates';

/** A comparison of things on the web (docs/design/made-for-you.md, "Comparing on the web"), read from what the engine made of the pages (assistant/compared.rs), or from a kept widget's file. */
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const words = (v: unknown, most: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '');
const number = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject) : []);
/** Only a page on the web opens from a source. */
const page = (v: unknown): string => { const url = words(v, 2000); return /^https?:\/\//i.test(url) ? url : ''; };

export function parseCompared(raw: unknown): ComparedTable | null {
  if (!isObject(raw)) return null;
  const facts = (Array.isArray(raw.facts) ? raw.facts : []).map((f) => words(f, 40)).slice(0, 6);
  const sources = list(raw.sources).slice(0, 8).map((s): ComparedSource => ({ n: number(s.n) ?? 0, url: page(s.url), title: words(s.title, 120), ...(words(s.why, 160) ? { why: words(s.why, 160) } : {}) })).filter((s) => s.url);
  const has = new Set(sources.map((s) => s.n));
  const found = (f: Record<string, unknown>): ComparedFound | null => {
    const value = words(f.value, 80), from = list(f.from).map((s) => ({ n: number(s.n) ?? 0, words: words(s.words, 300) })).filter((s) => has.has(s.n)), base = number(f.base), kind = words(f.kind, 20);
    // A value without a page behind it is not shown.
    return value && from.length > 0 ? { value, from, ...(base !== undefined && kind ? { base, kind } : {}), ...(f.check === true ? { check: true } : {}) } : null;
  };
  const things = list(raw.things).slice(0, 4).map((t): ComparedThing => ({
    name: words(t.name, 60),
    cells: facts.map((_, i) => list(Array.isArray(t.cells) ? t.cells[i] : null).map(found).filter((f) => f !== null)),
  })).filter((t) => t.name);
  if (things.length < 2 || facts.length === 0 || sources.length === 0) return null;
  const l = isObject(raw.limit) ? raw.limit : null, value = number(l?.value), per = number(l?.per), fact = number(l?.fact);
  const limit: ComparedLimit | undefined = l && value !== undefined && per && fact !== undefined && fact in facts ? { label: words(l.label, 60), fact, value, per, unit: words(l.unit, 12), kind: words(l.kind, 20), most: l.most !== false, ...(number(l.was) !== undefined ? { was: number(l.was)! } : {}) } : undefined;
  return { title: words(raw.title, 60), facts, things, sources, at: number(raw.at) ?? 0, asked: raw.asked, ...(limit ? { limit } : {}), ...(number(raw.reading) ? { reading: number(raw.reading)! } : {}) };
}

/** Whether pages disagree on a fact: more than one amount was found, and they are not the same. */
export const disagree = (cell: readonly ComparedFound[]): boolean => cell.filter((f) => f.base !== undefined).length > 1;

export const siteOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

const HALVES: Readonly<Record<string, string>> = { '0.25': '¼', '0.5': '½', '0.75': '¾' };
/** An amount in the limit's own unit: "13½ in", "$450", "2.5 kg". */
export function inUnit(n: number, l: ComparedLimit): string {
  if (l.kind === 'price') return `${/^\p{L}/u.test(l.unit) ? '' : l.unit}${n.toLocaleString(systemLocale(), { minimumFractionDigits: 0, maximumFractionDigits: n < 100 ? 2 : 0 })}${/^\p{L}/u.test(l.unit) ? ` ${l.unit}` : ''}`;
  const inches = /^(in|inch|inches|"|”|″|ft|feet)$/i.test(l.unit), whole = Math.floor(n), part = inches ? HALVES[String(Math.round((n - whole) * 100) / 100)] : undefined;
  const said = part ? `${whole || ''}${part}` : (Math.round(n * 10) / 10).toLocaleString(systemLocale());
  return `${said}${/^["”″%]$/.test(l.unit) ? '' : ' '}${l.unit}`.trim();
}

const TOO: readonly [RegExp, string][] = [[/height|tall|high/i, 'too tall'], [/width|wide/i, 'too wide'], [/depth|deep/i, 'too deep'], [/length|long/i, 'too long'], [/weigh/i, 'too heavy']];
/**
 * How a thing stands to the limit where it is slid to: whether it is within, and that in words. By the worst of what the
 * pages say, so one they disagree on doesn't fit until every page has it fitting. Null when no page gives an amount.
 */
export function stands(thing: ComparedThing, limit: ComparedLimit, fact: string, at: number): { within: boolean; words: string } | null {
  const all = (thing.cells[limit.fact] ?? []).filter((f) => f.kind === limit.kind).map((f) => f.base! / limit.per);
  if (all.length === 0) return null;
  const n = limit.most ? Math.max(...all) : Math.min(...all), room = limit.most ? at - n : n - at, within = room > -1e-6;
  // To a tenth, but never so that something too big is 0 too big.
  const by = Math.abs(room) < 0.1 && !within && limit.kind !== 'price' ? 0.1 : Math.round(Math.abs(room) * 100) / 100;
  const much = inUnit(limit.kind === 'price' ? by : Math.round(by * 10) / 10, limit), sized = limit.kind === 'length' || limit.kind === 'volume';
  if (within) return { within, words: by < 0.05 ? (sized ? 'Just fits' : 'Right at it') : sized && limit.most ? `Fits, ${much} to spare` : `${much} ${limit.most ? 'under' : 'more'}` };
  return { within, words: `${much} ${limit.most ? (TOO.find(([is]) => is.test(fact))?.[1] ?? 'over') : 'short'}` };
}

/** The ends and the step of the limit's slider: wide enough to pass everything found, on round steps the limit itself is on. */
export function slide(table: ComparedTable): { min: number; max: number; step: number } {
  const l = table.limit!;
  const said = l.was ?? l.value;
  const all = [said, ...table.things.flatMap((t) => (t.cells[l.fact] ?? []).filter((f) => f.kind === l.kind).map((f) => f.base! / l.per))];
  const top = Math.max(...all) * 1.15, low = Math.min(...all) * 0.85, on = (step: number) => Math.abs(said / step - Math.round(said / step)) < 1e-6;
  const step = [100, 50, 10, 5, 1, 0.5, 0.25, 0.1, 0.05, 0.01].find((s) => s <= (top - low) / 12 && on(s)) ?? 0.01;
  return { min: Math.floor(low / step) * step, max: Math.ceil(top / step) * step, step };
}

/** The comparison with its limit where it was slid to. */
export const slidTo = (table: ComparedTable, value: number): ComparedTable => (table.limit && table.limit.value !== value ? { ...table, limit: { ...table.limit, value, was: table.limit.was ?? table.limit.value } } : table);

/** What goes along with a question asked from the card. */
export const comparedWords = (t: ComparedTable): string[] => [
  ...t.things.map((thing) => `- ${thing.name}: ${t.facts.map((fact, i) => `${fact} ${(thing.cells[i] ?? []).map((f) => `${f.value} ${f.from.map((s) => `[${s.n}]`).join('')}`).join(' or ') || 'not given'}`).join(', ')}`),
  ...t.sources.map((s) => `[${s.n}] ${s.url}`),
];
