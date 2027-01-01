/**
 * Investing in Money: what the person holds, worked out from what they bought and sold (`trades` in the book), and what
 * it is and was worth at the prices a broker gives. All of it is in US dollars, in cents, as the prices are.
 */
import type { Trade } from './money-format';

export interface Quote { price: number; /** What it closed at the day before. */ before: number | null; /** When the price was, and the day it belongs to. */ at: string | null; day: string | null }
/** The day a company's shares were split, and how many each one became (0.1 when ten became one). */
export interface SplitDay { symbol: string; on: string; times: number }
/** Time (ISO), closing price, shares traded. */
export type Bar = readonly [string, number, number];
export interface Hold { symbol: string; name: string; shares: number; /** What the shares still held cost, in cents. */ paid: number; /** Cents; at what was paid while there is no price. */ worth: number; price: number | null; before: number | null }
export interface Point { t: number; v: number; volume?: number }
export type Range = '1D' | '1W' | '1M' | '6M' | '1Y' | 'All';
export const RANGES: readonly Range[] = ['1D', '1W', '1M', '6M', '1Y', 'All'];

const day = (t: number) => new Date(t).toISOString().slice(0, 10);
/** Fewer than this is what rounding leaves behind, not shares. */
const DUST = 1e-7;

/** What to ask for to draw a stretch of time: how far apart the prices are, and from which day. */
export function askFor(range: Range, today: string, first?: string): { every: '5Min' | '30Min' | '1Day'; from: string } {
  const t = Date.parse(`${today}T00:00:00Z`), back = (days: number) => day(t - days * 86_400_000);
  // A day may be the last one the market was open, after a long weekend.
  if (range === '1D') return { every: '5Min', from: back(5) };
  if (range === '1W') return { every: '30Min', from: back(7) };
  if (range === 'All') return { every: '1Day', from: first && first > '2016-01-01' ? first : '2016-01-01' };
  return { every: '1Day', from: back(range === '1M' ? 31 : range === '6M' ? 183 : 366) };
}

const newYork = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** The bars a range shows: within a day only the market's own hours, and for one day only the last one there was. */
export function shown(bars: readonly Bar[], range: Range): Bar[] {
  if (range !== '1D' && range !== '1W') return [...bars];
  const local = bars.map((b) => { const p = Object.fromEntries(newYork.formatToParts(new Date(b[0])).map((x) => [x.type, x.value])); return { b, day: `${p.year}-${p.month}-${p.day}`, at: `${p.hour}:${p.minute}` }; }).filter((x) => x.at >= '09:30' && x.at < '16:00');
  const last = local.at(-1)?.day;
  return local.filter((x) => range === '1W' || x.day === last).map((x) => x.b);
}

/** Trades as if every split since had always been, oldest first, a day's purchases before its sales. */
export function withSplits(trades: readonly Trade[], splits: readonly SplitDay[]): Trade[] {
  return trades.map((t) => ({ ...t, shares: splits.filter((s) => s.symbol === t.symbol && t.on < s.on).reduce((n, s) => n * s.times, t.shares) }))
    .sort((a, b) => a.on.localeCompare(b.on) || Number(!!a.sold) - Number(!!b.sold) || a.id.localeCompare(b.id));
}

/** What is held after some trades (`withSplits` first), each with what it cost on average. Selling takes its share of the cost. */
export function heldAfter(trades: readonly Trade[]): Map<string, { name: string; shares: number; paid: number }> {
  const out = new Map<string, { name: string; shares: number; paid: number }>();
  for (const t of trades) {
    const h = out.get(t.symbol) ?? { name: t.name, shares: 0, paid: 0 };
    if (t.sold) {
      const left = Math.max(0, h.shares - t.shares);
      h.paid = left > DUST ? h.paid * (left / h.shares) : 0;
      h.shares = left > DUST ? left : 0;
    } else { h.shares += t.shares; h.paid += t.amount; }
    if (t.name !== t.symbol) h.name = t.name;
    out.set(t.symbol, h);
  }
  return out;
}
/** Sales of more shares than were there: something bought was not written down. */
export function soldTooMany(trades: readonly Trade[]): Trade | null {
  const have = new Map<string, number>();
  for (const t of trades) {
    const now = have.get(t.symbol) ?? 0;
    if (t.sold && t.shares > now + 1e-4) return t;
    have.set(t.symbol, t.sold ? Math.max(0, now - t.shares) : now + t.shares);
  }
  return null;
}

/** What is held now, the most worth first. */
export function holdings(trades: readonly Trade[], quotes: Readonly<Record<string, Quote>>): Hold[] {
  return [...heldAfter(trades)].filter(([, h]) => h.shares > 0).map(([symbol, h]): Hold => {
    const q = quotes[symbol];
    return { symbol, name: h.name, shares: h.shares, paid: Math.round(h.paid), worth: q ? Math.round(h.shares * q.price * 100) : Math.round(h.paid), price: q?.price ?? null, before: q?.before ?? null };
  }).sort((a, b) => b.worth - a.worth || a.symbol.localeCompare(b.symbol));
}

/** How much more what is held is worth than the evening before, not counting money put in or taken out since: null
 * when no price says. */
export function changeToday(trades: readonly Trade[], quotes: Readonly<Record<string, Quote>>): number | null {
  let sum = 0, known = false;
  for (const symbol of new Set(trades.map((t) => t.symbol))) {
    const q = quotes[symbol];
    if (!q || q.before === null || !q.day) continue;
    const mine = trades.filter((t) => t.symbol === symbol), today = q.day.slice(0, 10);
    const now = heldAfter(mine).get(symbol)!.shares, then = heldAfter(mine.filter((t) => t.on < today)).get(symbol)?.shares ?? 0;
    const putIn = mine.filter((t) => t.on >= today).reduce((n, t) => n + (t.sold ? -t.amount : t.amount), 0);
    known = known || now > 0 || then > 0;
    sum += now * q.price * 100 - then * q.before * 100 - putIn;
  }
  return known ? Math.round(sum) : null;
}

/** What was held was worth over a stretch of time, in cents, and what it is worth `now` at the end. A company with no
 * price counts at what was paid, as it does in the total. */
export function worthOver(trades: readonly Trade[], bars: Readonly<Record<string, readonly Bar[]>>, now: { t: number; worth: number } | null): Point[] {
  const at = [...new Set(Object.values(bars).flatMap((l) => l.map((b) => Date.parse(b[0]))))].sort((a, b) => a - b);
  const lines = new Map(Object.entries(bars).map(([s, l]) => [s, l.map((b) => [Date.parse(b[0]), b[1]] as const)]));
  const next = new Map<string, number>();
  const held = new Map<string, { name: string; shares: number; paid: number }>();
  const out: Point[] = [];
  let done = 0, before: Trade[] = [];
  for (const t of at) {
    const today = day(t);
    let more = false;
    while (done < trades.length && trades[done]!.on <= today) { before = [...before, trades[done]!]; done += 1; more = true; }
    if (more) { held.clear(); for (const [s, h] of heldAfter(before)) held.set(s, h); }
    let v = 0;
    for (const [symbol, h] of held) {
      if (h.shares <= 0) continue;
      const line = lines.get(symbol);
      if (!line?.length) { v += h.paid; continue; }
      let i = next.get(symbol) ?? 0;
      while (i + 1 < line.length && line[i + 1]![0] <= t) i += 1;
      next.set(symbol, i);
      v += h.shares * line[i]![1] * 100;
    }
    if (out.length || v > 0) out.push({ t, v: Math.round(v) });
  }
  if (now && out.length && now.t > out.at(-1)!.t) out.push({ t: now.t, v: now.worth });
  return out;
}

/** Shares as people write them: "62.4", "1,250", at most four decimals. */
export const sharesText = (n: number): string => (n > 0 && n < 0.0001 ? 'under 0.0001' : n.toLocaleString('en-US', { maximumFractionDigits: 4 }));
export const sharesWords = (n: number): string => { const s = sharesText(n); return `${s} ${s === '1' ? 'share' : 'shares'}`; };
export const percent = (part: number, opts: { sign?: boolean; places?: number } = {}): string => {
  const p = opts.places ?? 2, s = (Math.abs(part) * 100).toFixed(p);
  return `${Number(s) === 0 ? '' : part < 0 ? '−' : opts.sign ? '+' : ''}${s}%`;
};

/** How what is held is spread: the largest ones, the rest as one, and cash, as parts of the whole. */
export function spread(holds: readonly Hold[], cash: number, most = 5): { name: string; part: number; cash?: boolean }[] {
  const all = holds.reduce((n, h) => n + h.worth, 0) + Math.max(0, cash);
  if (all <= 0) return [];
  const many = holds.length > most, first = many ? holds.slice(0, most - 1) : holds, rest = holds.slice(first.length).reduce((n, h) => n + h.worth, 0);
  return [
    ...first.map((h) => ({ name: h.name, part: h.worth / all })),
    ...(rest > 0 ? [{ name: `${holds.length - first.length} others`, part: rest / all }] : []),
    ...(cash > 0 ? [{ name: 'Cash', part: cash / all, cash: true }] : []),
  ].filter((x) => x.part > 0);
}

/** One company that has become much more of the whole than it was of the money put in: a fact, not advice. */
export function grownLarge(holds: readonly Hold[]): { name: string; now: number; paid: number } | null {
  const worth = holds.reduce((n, h) => n + h.worth, 0), paid = holds.reduce((n, h) => n + h.paid, 0);
  if (holds.length < 2 || worth <= 0 || paid <= 0) return null;
  const top = holds.map((h) => ({ name: h.name, now: h.worth / worth, paid: h.paid / paid })).sort((a, b) => (b.now - b.paid) - (a.now - a.paid))[0]!;
  return top.now >= 0.2 && top.now - top.paid >= 0.05 ? top : null;
}

/** Round numbers between the least and the most, for the lines across a chart. */
export function roundLines(low: number, high: number, about = 3): number[] {
  const gap = (high - low) / about;
  if (!(gap > 0)) return [];
  const pow = 10 ** Math.floor(Math.log10(gap)), step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= gap)!;
  const out: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high; v += step) out.push(Math.round(v / step) * step);
  return out;
}

/** An order as the card holds it before it is reviewed. */
export type OrderKind = 'now' | 'limit' | 'stop';
export interface SaidOrder { side: 'buy' | 'sell'; dollars?: number; shares?: number; /** Of what is held. */ part?: number; kind: OrderKind; price?: number }
/** An order said in words ("buy $500", "sell half", "buy 2 shares at 190", "sell 20 if it falls to 180"); null when it is
 * something else, such as a question. */
export function orderFromWords(words: string): SaidOrder | null {
  const w = words.trim().toLowerCase().replace(/(\d),(?=\d{3})/g, '$1').replace(/[.!]+$/, '');
  const m = /^(?:please )?(buy|sell)\s+(.+)$/.exec(w);
  if (!m) return null;
  const side = m[1] as 'buy' | 'sell';
  let rest = m[2]!, kind: OrderKind = 'now', price: number | undefined;
  const waits = /\s+(?:(at|for)|(?:if|when|once) (?:it|the price) (?:(falls|drops|goes down|is down|gets down)|(rises|climbs|goes up|is up|gets up|goes over)|(?:reaches|hits|is))(?: (?:to|below|under|above|over|past))*)\s*\$?(\d+(?:\.\d+)?)(?:\s*(?:dollars|each|a share|per share|or (?:less|more|better)))*$/.exec(rest);
  if (waits) {
    price = Number(waits[4]);
    // Buying as it rises, or selling as it falls, waits for the price to pass; the rest wait for a price at least as good.
    kind = (side === 'buy' && waits[3]) || (side === 'sell' && waits[2]) ? 'stop' : 'limit';
    rest = rest.slice(0, waits.index);
  }
  rest = rest.replace(/\s+(now|today)$/, '').trim();
  const made = (x: Partial<SaidOrder>): SaidOrder | null => (price === undefined || price > 0 ? { side, kind, ...(price === undefined ? {} : { price }), ...x } : null);
  if (side === 'sell' && /^(all|everything|all of it|it all|the lot)$/.test(rest)) return made({ part: 1 });
  if (side === 'sell' && /^half( of it)?$/.test(rest)) return made({ part: 0.5 });
  const dollars = /^\$\s?(\d+(?:\.\d+)?)(?: worth)?$/.exec(rest) ?? /^(\d+(?:\.\d+)?) dollars(?: worth)?$/.exec(rest);
  if (dollars && Number(dollars[1]) > 0) return made({ dollars: Number(dollars[1]) });
  const shares = /^(\d+(?:\.\d+)?|a|one)(?: (?:more )?shares?)?$/.exec(rest);
  if (shares) { const n = /\d/.test(shares[1]!) ? Number(shares[1]) : 1; return n > 0 ? made({ shares: n }) : null; }
  return null;
}
