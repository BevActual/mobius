/** What Investing asks the broker for, and keeps fresh while it is looked at: prices, lines and the practice account. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MoneyBroker, MoneyOrder, MoneyPractice } from '@mobius/shared';
import { askFor, changeToday, heldAfter, holdings, shown, withSplits, worthOver, type Bar, type Hold, type Point, type Quote, type Range, type SplitDay } from './invest';
import type { Trade, Watched } from './money-format';

const PRICES_MS = 20_000, LINES_MS = 300_000;

type Said<T> = T | { ok: false; message: string } | undefined;
const failed = (v: unknown): v is { ok: false; message: string } => !!v && typeof v === 'object' && (v as { ok?: unknown }).ok === false;

/** An answer kept while its question (`key`) stays the same, asked again every so often while the window is seen. A null
 * key asks nothing. The last answer stays through a failed one, with what went wrong. */
export function useAnswer<T>(key: string | null, ask: () => Promise<Said<T>> | undefined, every: number): { value: T | null; problem: string | null; again: () => void } {
  const [said, setSaid] = useState<{ key: string; value: T | null; problem: string | null } | null>(null);
  const asking = useRef(ask);
  asking.current = ask;
  const live = useRef(key);
  live.current = key;
  const again = useCallback(() => {
    const k = live.current;
    if (k === null) return;
    const settle = (value: T | null, problem: string | null) => { if (live.current === k) setSaid((s) => ({ key: k, value: value ?? (s?.key === k ? s.value : null), problem })); };
    Promise.resolve(asking.current()).then((v) => (v === undefined ? settle(null, null) : failed(v) ? settle(null, v.message) : settle(v as T, null)), () => settle(null, 'The prices could not be read.'));
  }, []);
  useEffect(() => {
    if (key === null) return undefined;
    again();
    const t = setInterval(() => { if (document.visibilityState === 'visible') again(); }, every);
    return () => clearInterval(t);
  }, [key, every, again]);
  return said && said.key === key ? { value: said.value, problem: said.problem, again } : { value: null, problem: null, again };
}

/** Whether a practice account is connected; null until known. */
export function useBroker(): { broker: MoneyBroker | null; set: (b: MoneyBroker) => void } {
  const [broker, set] = useState<MoneyBroker | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.resolve(window.mobius.money?.broker?.()).then((b) => { if (live) set(b && !failed(b) ? b as MoneyBroker : { connected: false }); }, () => { if (live) set({ connected: false }); });
    return () => { live = false; };
  }, []);
  return { broker, set };
}

const list = (symbols: Iterable<string>) => [...new Set(symbols)].sort();
/** The latest prices of some companies. */
export function useQuotes(on: boolean, symbols: Iterable<string>) {
  const all = list(symbols);
  return useAnswer<Record<string, Quote>>(on && all.length ? all.join(',') : null, () => window.mobius.money?.quotes?.(all), PRICES_MS);
}
/** Prices over a stretch of time. */
export function useBars(on: boolean, symbols: Iterable<string>, range: Range, today: string, first?: string) {
  const all = list(symbols), { every, from } = askFor(range, today, first);
  const { value, ...rest } = useAnswer<Record<string, Bar[]>>(on && all.length ? `${every} ${from} ${range} ${all.join(',')}` : null, () => window.mobius.money?.bars?.(all, every, from), LINES_MS);
  return { ...rest, value: useMemo(() => value && Object.fromEntries(Object.entries(value).map(([s, l]) => [s, shown(l, range)])), [value, range]) };
}
export function usePractice(on: boolean) { return useAnswer<MoneyPractice>(on ? 'practice' : null, () => window.mobius.money?.practice?.(), PRICES_MS); }

const cents = (n: number | null) => (n === null ? null : Math.round(n * 100));
/** What Investing is about: the person's own shares, or the practice account's. Amounts are cents. */
export interface Account {
  practice: boolean;
  holds: Hold[];
  /** Null for the person's own: their cash is in their accounts. */
  cash: number | null;
  worth: number; paid: number; today: number | null;
  line: Point[] | null;
  /** Bought and sold, with splits worked in. */
  trades: Trade[];
  waiting: MoneyOrder[];
  problem: string | null;
}

/** The person's own shares at today's prices. */
export function useYours(on: boolean, trades: readonly Trade[], range: Range, today: string, quotes: Readonly<Record<string, Quote>>): Account {
  const symbols = list(trades.map((t) => t.symbol));
  const first = trades.reduce((m, t) => (!m || t.on < m ? t.on : m), '');
  const { value: splits, problem: noSplits } = useAnswer<SplitDay[]>(on && symbols.length ? `${first} ${symbols.join(',')}` : null, () => window.mobius.money?.splits?.(symbols, first), 6 * 3_600_000);
  const bars = useBars(on, symbols, range, today, first);
  return useMemo(() => {
    const all = withSplits(trades, splits ?? []), holds = holdings(all, quotes);
    const worth = holds.reduce((n, h) => n + h.worth, 0), at = Math.max(0, ...holds.map((h) => Date.parse(quotes[h.symbol]?.at ?? '') || 0));
    return {
      practice: false, holds, cash: null, worth, paid: holds.reduce((n, h) => n + h.paid, 0), today: changeToday(all, quotes),
      // Without the splits an old purchase could look ten times too small: no line is better than a wrong one.
      line: bars.value && splits ? worthOver(all, bars.value, at ? { t: at, worth } : null) : null,
      trades: all, waiting: [], problem: noSplits ?? bars.problem,
    };
  }, [trades, splits, quotes, bars.value, bars.problem, noSplits]);
}

/** Done orders as trades, so the same chart marks them. */
const asTrades = (orders: readonly MoneyOrder[], names: ReadonlyMap<string, string>): Trade[] => orders.filter((o) => o.filled > 0 && o.filledAt !== null).map((o) => ({
  id: o.id, on: (o.done ?? o.at ?? '').slice(0, 10), symbol: o.symbol, name: names.get(o.symbol) ?? o.symbol, ...(o.side === 'sell' ? { sold: true } : {}), shares: o.filled, amount: Math.round(o.filled * o.filledAt! * 100),
}));
/** The practice account as the same thing, so everything else draws either. */
export function usePracticeAccount(on: boolean, range: Range, said: { value: MoneyPractice | null; problem: string | null }): Account | null {
  const line = useAnswer<[number, number][]>(on ? range : null, () => window.mobius.money?.practiceLine?.(range), LINES_MS);
  const p = said.value;
  return useMemo(() => {
    if (!p) return null;
    const holds = p.holds.filter((h) => h.shares > 0).map((h): Hold => ({ symbol: h.symbol, name: h.name ?? h.symbol, shares: h.shares, paid: cents(h.paid)!, worth: cents(h.worth) ?? cents(h.paid)!, price: h.price, before: h.before })).sort((a, b) => b.worth - a.worth);
    const names = new Map(holds.map((h) => [h.symbol, h.name]));
    const worth = cents(p.worth) ?? 0;
    const points = line.value?.map(([t, v]) => ({ t, v: Math.round(v * 100) })) ?? null;
    if (points?.length && worth) points.push({ t: Math.max(Date.now(), points.at(-1)!.t + 1), v: worth });
    return { practice: true, holds, cash: cents(p.cash), worth, paid: holds.reduce((n, h) => n + h.paid, 0), today: p.before === null ? null : worth - cents(p.before)!, line: points, trades: asTrades(p.orders, names), waiting: p.waiting, problem: said.problem ?? line.problem };
  }, [p, said.problem, line.value, line.problem]);
}

/** Cash not promised to orders that wait, and shares not promised to sales that do. */
export function free(p: MoneyPractice, symbol: string, price: number | null): { cash: number; shares: number } {
  const left = (o: MoneyOrder) => (o.shares ?? 0) - o.filled;
  const buying = p.waiting.filter((o) => o.side === 'buy').reduce((n, o) => n + (o.dollars ?? left(o) * (o.price ?? (o.symbol === symbol ? price ?? 0 : 0))), 0);
  const held = p.holds.find((h) => h.symbol === symbol)?.shares ?? 0;
  const selling = p.waiting.filter((o) => o.side === 'sell' && o.symbol === symbol).reduce((n, o) => n + (o.dollars && price ? o.dollars / price : left(o)), 0);
  return { cash: Math.max(0, (p.cash ?? 0) - buying), shares: Math.max(0, held - selling) };
}
export const heldNow = (trades: readonly Trade[]): string[] => [...heldAfter(trades)].filter(([, h]) => h.shares > 0).map(([s]) => s);
export type { Watched };
