/**
 * What was bought and sold, from a broker's own file (CSV): Schwab, Fidelity, Vanguard, Robinhood, E*TRADE and others
 * name the same few columns in their own words. Only rows that say a purchase or a sale of shares are read; dividends,
 * transfers, options and splits are left out and counted.
 */
import type { Trade } from './money-format';
import { csvRows, guessOrder, parseAmount, parseDate } from './money-import';

type Column = 'on' | 'deed' | 'symbol' | 'name' | 'shares' | 'price' | 'amount' | 'fees';
const HEADS: Record<Column, RegExp> = {
  on: /^(run |trade |activity |transaction )?date( acquired)?$/i,
  deed: /^(action|type|transaction( type)?|trans(\.|action)? ?code|activity( type)?|side|buy\/sell)$/i,
  symbol: /^(symbol|ticker|instrument|symbol\/cusip)$/i,
  name: /^(description|security( description| name)?|investment name|name|company)$/i,
  shares: /^(quantity|qty|shares|units|share quantity)$/i,
  price: /^(share )?price( per share)?( \(\$\))?$/i,
  amount: /^(net |principal |total )?(amount|value|total)( \(\$\))?$/i,
  fees: /^(fees?|commission|fees? & comm(ission)?s?|commissions? (and|&) fees?)( \(\$\))?$/i,
};

/** The columns of a broker's file: null when it is not one. */
function columns(rows: readonly string[][]): { head: number; at: Record<Column, number[]> } | null {
  for (let head = 0; head < Math.min(rows.length, 20); head += 1) {
    const names = rows[head]!.map((c) => c.trim());
    const at = Object.fromEntries((Object.keys(HEADS) as Column[]).map((k) => [k, names.flatMap((n, i) => (HEADS[k].test(n) ? [i] : []))])) as Record<Column, number[]>;
    if (at.on.length && at.deed.length && at.symbol.length && at.shares.length && (at.amount.length || at.price.length)) return { head, at };
  }
  return null;
}
/** Whether a file is a broker's list of what was bought and sold, rather than a bank's. */
export const isTrades = (text: string): boolean => columns(csvRows(text)) !== null;

const BOUGHT = /\b(buy|bought|purchased?|reinvest(ment|ed)?|reinvest shares)\b/i, SOLD = /\b(sell|sold|sale)\b/i;
const NOT_SHARES = /\b(open|close)\b|\bput\b|\bcall\b|dividend(?! reinvest)/i;

export function readTrades(text: string): { trades: Omit<Trade, 'id'>[]; /** Rows of something else, or that could not be read. */ left: number } {
  const rows = csvRows(text), cols = columns(rows);
  if (!cols) return { trades: [], left: 0 };
  const { head, at } = cols, body = rows.slice(head + 1);
  const get = (r: readonly string[], k: Column) => at[k].map((i) => (r[i] ?? '').trim()).find(Boolean) ?? '';
  const order = guessOrder(body.map((r) => get(r, 'on')));
  let left = 0;
  const trades = body.flatMap((r): Omit<Trade, 'id'>[] => {
    const on = parseDate(get(r, 'on'), order);
    // Lines under the table (a total, a disclaimer) are not transactions.
    if (!on) return [];
    const deed = get(r, 'deed'), symbol = get(r, 'symbol').toUpperCase();
    const shares = Math.abs(Number(get(r, 'shares').replace(/[,\s]/g, ''))), sold = SOLD.test(deed);
    if (!(shares > 0) || !/^[A-Z][A-Z0-9.]{0,9}$/.test(symbol) || sold === BOUGHT.test(deed) || NOT_SHARES.test(deed)) { left += 1; return []; }
    const said = parseAmount(get(r, 'amount'), '.');
    const price = Number(get(r, 'price').replace(/[$,\s]/g, ''));
    const fees = at.fees.reduce((n, i) => n + Math.abs(parseAmount(r[i] ?? '', '.') ?? 0), 0);
    const amount = said ? Math.abs(said) : price > 0 ? Math.max(0, Math.round(shares * price * 100) + (sold ? -fees : fees)) : null;
    if (amount === null) { left += 1; return []; }
    return [{ on, symbol, name: nameIn(get(r, 'name')) || symbol, ...(sold ? { sold: true } : {}), shares, amount }];
  });
  return { trades, left };
}
/** A broker's description as a name: its first line, without shouting. */
function nameIn(text: string): string {
  const one = text.split(/\r?\n| CUSIP/)[0]!.trim().slice(0, 60);
  return one === one.toUpperCase() ? one.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Etf|Usa|Us|Llc|Plc|Adr)\b/g, (w) => w.toUpperCase()) : one;
}

const same = (t: Omit<Trade, 'id'>) => `${t.on} ${t.symbol} ${t.sold ? 's' : 'b'} ${t.shares} ${t.amount}`;
/** Those not in the book yet: bringing the same file in again adds nothing, and two alike in one file are both kept. */
export function newTrades(read: readonly Omit<Trade, 'id'>[], have: readonly Trade[]): Omit<Trade, 'id'>[] {
  const there = new Map<string, number>();
  for (const t of have) there.set(same(t), (there.get(same(t)) ?? 0) + 1);
  return read.filter((t) => { const n = there.get(same(t)) ?? 0; if (n) there.set(same(t), n - 1); return !n; });
}
