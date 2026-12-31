/**
 * A buying rule the person makes in Investing (`plans` in the book): as it is kept, as a sentence whose parts can be
 * pressed, as the engine follows it, and what a test of it says in words. The engine that works rules out is
 * crates/mobius-host/src/apps/money/plan.rs.
 */
import type { MoneyRule, MoneyRuleWhen, MoneyTested } from '@mobius/shared';
import { percent } from './invest';
import { money, type Watched } from './money-format';

export type PlanOf = { kind: 'traded'; most: number } | { kind: 'these'; companies: Watched[] };
/** Amounts are cents, changes percent. */
export interface Plan { id: string; name: string; of: PlanOf; when: MoneyRuleWhen[]; buy: number; limit: number; sell: MoneyRule['sell'] }

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const days = (v: unknown): number | null => { const n = num(v); return n !== null && n >= 1 && n <= 260 ? Math.round(n) : null; };

function readWhen(v: unknown): MoneyRuleWhen | null {
  const o = obj(v), d = days(o.days), by = num(o.by);
  switch (o.kind) {
    case 'moved': return by && by > -100 && by <= 1000 && d ? { kind: 'moved', by, days: d } : null;
    case 'edge': return typeof o.high === 'boolean' && d ? { kind: 'edge', high: o.high, days: d } : null;
    case 'average': return typeof o.above === 'boolean' && d ? { kind: 'average', above: o.above, days: d } : null;
    case 'sales': return { kind: 'sales', by: by ?? 0 };
    case 'monthly': return { kind: 'monthly' };
    default: return null;
  }
}
/** The rules in a book's file. One with a part that can't be read is left out whole: without that part it would do something else. */
export function readPlans(raw: unknown): Plan[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): Plan[] => {
    const o = obj(x), id = typeof o.id === 'string' ? o.id : '', of = obj(o.of), sell = obj(o.sell), buy = num(o.buy), limit = num(o.limit);
    const list = Array.isArray(o.when) ? o.when.map(readWhen) : [];
    if (!id || !list.length || list.some((w) => w === null) || !buy || !limit || buy < 100 || limit < buy) return [];
    const most = days(of.most) ?? num(of.most), companies = (Array.isArray(of.companies) ? of.companies : []).flatMap((c): Watched[] => { const k = obj(c), s = typeof k.symbol === 'string' ? k.symbol.trim().toUpperCase() : ''; return s ? [{ symbol: s, name: typeof k.name === 'string' && k.name ? k.name : s }] : []; });
    const from: PlanOf | null = of.kind === 'these' ? { kind: 'these', companies } : of.kind === 'traded' && most && most >= 1 && most <= 500 ? { kind: 'traded', most: Math.round(most) } : null;
    if (!from) return [];
    const part = (v: unknown, whole = false) => { const n = num(v); return n && n > 0 ? (whole ? Math.max(1, Math.round(n)) : n) : undefined; };
    const d = part(sell.days, true), down = part(sell.down), up = part(sell.up);
    return [{ id, name: typeof o.name === 'string' && o.name ? o.name : 'Rule', of: from, when: list as MoneyRuleWhen[], buy: Math.round(buy), limit: Math.round(limit), sell: { ...(d ? { days: d } : {}), ...(down ? { down } : {}), ...(up ? { up } : {}) } }];
  });
}

/** The rule as the engine follows it. */
export const ruleOf = (p: Plan): MoneyRule => ({
  of: p.of.kind === 'these' ? { kind: 'these', symbols: p.of.companies.map((c) => c.symbol).sort() } : p.of,
  when: p.when, buy: p.buy / 100, limit: p.limit / 100, sell: p.sell,
});
const plain = (r: MoneyRule) => JSON.stringify([r.of.kind === 'these' ? [...r.of.symbols].sort() : r.of.most, r.when.map((w) => [w.kind, 'by' in w ? w.by : 0, 'days' in w ? w.days : 0, 'high' in w ? w.high : 'above' in w ? w.above : 0]), r.buy, r.limit, r.sell.days ?? 0, r.sell.down ?? 0, r.sell.up ?? 0]);
/** Whether two rules do the same, however they are written. */
export const sameRule = (a: MoneyRule, b: MoneyRule): boolean => plain(a) === plain(b);

const usd = (cents: number) => money(cents, 'USD', { whole: cents % 100 === 0 });
/** Trading days as people say them. */
export const STRETCHES: readonly { days: number; words: string }[] = [{ days: 1, words: 'a day' }, { days: 5, words: 'a week' }, { days: 21, words: 'a month' }, { days: 63, words: 'three months' }, { days: 126, words: 'six months' }, { days: 252, words: 'a year' }];
export const stretch = (d: number): string => STRETCHES.find((s) => s.days === d)?.words ?? `${d} trading days`;
const names = (l: readonly string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} or ${l.at(-1)}`);
const pc = (n: number) => `${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;

export const ofWords = (of: PlanOf): string => (of.kind === 'traded' ? `one of the ${of.most} most traded US companies` : !of.companies.length ? 'a company you choose' : of.companies.length > 3 ? `one of ${of.companies.length} companies you chose` : names(of.companies.map((c) => c.name)));
export function whenWords(w: MoneyRuleWhen): string {
  switch (w.kind) {
    case 'moved': return `${w.by < 0 ? 'falls' : 'rises'} ${pc(w.by)} or more in ${stretch(w.days)}`;
    case 'edge': return `is at its ${w.high ? 'highest' : 'lowest'} in ${stretch(w.days)}`;
    case 'average': return `is ${w.above ? 'above' : 'below'} its average of ${stretch(w.days)}`;
    case 'sales': return w.by > 0 ? `its sales grew more than ${pc(w.by)} in a year` : 'its sales are growing';
    case 'monthly': return 'the month begins';
  }
}
/** The part of the rule a press changes. */
export type Part = 'of' | 'buy' | 'limit' | 'days' | 'down' | 'up' | 'and' | 'sell' | number;
export type Piece = { text: string } | { part: Part; words: string };
/** The rule as a sentence: plain words between the parts that can be pressed. */
export function sentence(p: Plan): Piece[] {
  const monthly = p.when.length === 1 && p.when[0]!.kind === 'monthly';
  const out: Piece[] = [{ text: 'When ' }];
  if (monthly) out.push({ part: 0, words: whenWords(p.when[0]!) }, { text: ', buy ' }, { part: 'buy', words: usd(p.buy) }, { text: ' of ' }, { part: 'of', words: ofWords(p.of) });
  else {
    out.push({ part: 'of', words: ofWords(p.of) });
    // "its sales are growing" stands as a clause of its own: it reads as one only after another.
    p.when.forEach((w, i) => { out.push({ text: i ? (i === p.when.length - 1 ? ' and ' : ', ') : w.kind === 'sales' || w.kind === 'monthly' ? ' fits, and ' : ' ' }, { part: i, words: whenWords(w) }); });
    out.push({ text: ', buy ' }, { part: 'buy', words: usd(p.buy) });
  }
  const sells: Piece[] = [...(p.sell.days ? [{ part: 'days', words: `after ${p.sell.days} days` } as const] : []), ...(p.sell.down ? [{ part: 'down', words: `if it falls ${pc(p.sell.down)}` } as const] : []), ...(p.sell.up ? [{ part: 'up', words: `if it rises ${pc(p.sell.up)}` } as const] : [])];
  if (sells.length) { out.push({ text: '. Sell ' }); sells.forEach((s, i) => { if (i) out.push({ text: i === sells.length - 1 ? ', or ' : ', ' }); out.push(s); }); } else out.push({ text: '. ' }, { part: 'sell', words: 'Never sell' });
  out.push({ text: '. Have at most ' }, { part: 'limit', words: usd(p.limit) }, { text: ' in it.' });
  return out;
}
export const said = (p: Plan): string => sentence(p).map((x) => ('text' in x ? x.text : x.words)).join('');

/** Why a company fits, from the numbers behind each part of the rule. */
export function because(when: readonly MoneyRuleWhen[], facts: readonly number[]): string {
  const all = when.flatMap((w, i): string[] => {
    const n = facts[i];
    if (n === undefined) return [];
    if (w.kind === 'moved') return [`it ${n < 0 ? 'fell' : 'rose'} ${Math.abs(n).toFixed(1)}% in ${stretch(w.days)}`];
    if (w.kind === 'edge') return [`it is at its ${w.high ? 'highest' : 'lowest'} in ${stretch(w.days)}`];
    if (w.kind === 'average') return [`it is ${Math.abs(n).toFixed(1)}% ${n < 0 ? 'below' : 'above'} its average of ${stretch(w.days)}`];
    if (w.kind === 'sales') return [`its sales grew ${n.toFixed(0)}% in a year`];
    return ['a new month began'];
  });
  const s = all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')}, and ${all.at(-1)}`;
  return s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}.` : '';
}

/** What a rule needs before it can be followed. */
export const missing = (p: Plan): string | null => (p.of.kind === 'these' && !p.of.companies.length ? 'Choose which companies it looks at.' : null);

export interface Verdict { title: string; words: string; good: boolean }
/** Fewer sales than this say nothing about a rule (FEW in plan.rs). */
const FEW = 30;
/** What a test came to, in one line. Holding the fund is the measure, and the last years, kept apart, count the most. */
export function verdict(t: MoneyTested): Verdict {
  const r = (n: number) => `${n < 0 ? 'lost' : 'made'} ${percent(Math.abs(n), { places: 0 })}`;
  const apart = t.first.from !== t.last.from, never = t.sales === 0, times = never ? t.buys : t.sales;
  const words = apart ? `Over its last three years, kept apart from the rest, it ${r(t.last.rule)}. Just holding the fund ${r(t.last.fund)}.` : `It ${r(t.last.rule)}. Just holding the fund ${r(t.last.fund)}.`;
  if (t.buys === 0) return { title: 'It never bought anything.', words: 'Nothing fitted this rule in all that time.', good: false };
  const first = t.first.rule > t.first.fund, last = t.last.rule > t.last.fund;
  if (!last && apart && first) return { title: 'It looked good, then stopped working.', words, good: false };
  if (!last) return { title: 'Just holding the fund did better.', words, good: false };
  if (times < FEW) return { title: 'It did better, but too few times to tell.', words: `${words} It only ${never ? 'bought' : 'sold'} ${times} ${times === 1 ? 'time' : 'times'}, which can be luck.`, good: false };
  if (apart && !first) return { title: 'It only did well lately.', words, good: false };
  return { title: 'It held up, so far.', words: `${words} The past is no promise.`, good: true };
}
/** What to weigh a test by: said as facts, the ones that apply. */
export function toKnow(t: MoneyTested, p: Plan): string[] {
  const few = t.won > 0 && t.half > 0 && t.half <= Math.max(3, t.sales * 0.05);
  return [
    ...(few && t.sales >= FEW ? [`Half of what it gained came from ${t.half} of its ${t.sales} sales.`] : []),
    ...(t.tried > 1 ? [`This is version ${t.tried} of the rule you tested. The more versions are tried, the likelier one looks good by luck.`] : []),
    ...(p.of.kind === 'these' ? ['You chose these companies knowing how they did since, so the past looks better than it would have felt.'] : t.gone > 0 ? [`Companies that have left the market since are in it: ${t.gone} of ${t.looked}.`] : ['Companies that have left the market since could not be found, so the real past was a little worse.']),
    ...(p.when.some((w) => w.kind === 'sales') ? ['A report on sales counts from 90 days after its quarter, when it was sure to be out.'] : []),
    'What it makes is put back in, as a fund does. At work it keeps to your limit. Each purchase and sale costs 0.1% here, and taxes are not in it.',
  ];
}

/** Rules to begin with. */
export function starts(watching: readonly Watched[]): { label: string; make: (id: string) => Plan }[] {
  const base = { buy: 20_000, limit: 100_000 };
  return [
    { label: 'A good company after a bad week', make: (id) => ({ id, name: 'Good company, bad week', of: { kind: 'traded', most: 500 }, when: [{ kind: 'moved', by: -8, days: 5 }, { kind: 'sales', by: 0 }], sell: { days: 30, down: 10 }, ...base }) },
    { label: 'A new high', make: (id) => ({ id, name: 'A new high', of: { kind: 'traded', most: 100 }, when: [{ kind: 'edge', high: true, days: 252 }], sell: { down: 10 }, ...base }) },
    { label: 'Some of a fund each month', make: (id) => ({ id, name: 'A fund each month', of: { kind: 'these', companies: [{ symbol: 'VTI', name: 'Vanguard Total Stock Market ETF' }] }, when: [{ kind: 'monthly' }], sell: {}, ...base }) },
    ...(watching.length ? [{ label: 'A fall in what I watch', make: (id: string): Plan => ({ id, name: 'A fall in what I watch', of: { kind: 'these', companies: [...watching] }, when: [{ kind: 'moved', by: -5, days: 5 }], sell: { days: 30 }, ...base }) }] : []),
  ];
}
