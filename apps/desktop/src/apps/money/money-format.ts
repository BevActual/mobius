/**
 * Money's files (docs/design/new-apps.md, Money): a book is `money/<folder>/<book>.json` with its accounts, categories
 * (each with a monthly budget), and the rules that file a payee under a category; its transactions are kept beside it,
 * one CSV a year (`<book> files/<year>.csv`), so they open in Sheets or any spreadsheet. Amounts are whole cents in
 * memory and decimals in the files; money out is negative.
 */
import { readBets, type Bet } from './bets';
import { readPlans, type Plan } from './plan';

export type AccountKind = 'checking' | 'savings' | 'credit' | 'cash' | 'other';
export interface Account { id: string; name: string; kind: AccountKind; /** The balance before the first transaction, in cents. */ opening: number }
export interface Category {
  id: string;
  name: string;
  /** Where it sits in the list ("Food", "Home"). */
  group: string;
  /** What may go out on it each month, in cents; none is no budget. */
  budget?: number;
  /** Money in (salary), not spending. */
  income?: boolean;
  /** Money between the person's own accounts: neither spending nor income. */
  transfer?: boolean;
  /** Counts for taxes (gifts to charity, work costs, medical): listed apart in a year's report. */
  tax?: boolean;
}
/** A payee's words, as `payeeKey` writes them, filed under a category. Learned rules come from the person's own changes. */
export interface Rule { match: string; category: string; learned?: boolean }
/** Something saved up for: a target in cents, reached by a set date ("YYYY-MM") or whenever. Progress is an account's
 * balance when it names one, else what the person says they have put by (`saved`). */
export interface Goal { id: string; name: string; target: number; by?: string; account?: string; saved?: number }
/** Something owned (a house, a car, a pension) or owed (a loan, a mortgage) that no account here holds: what it was worth
 * on the days the person said, oldest first, in cents above zero. It counts towards net worth from the first of them. */
export interface Thing { id: string; name: string; owe?: boolean; worth: { on: string; amount: number }[] }
/** Shares bought or sold, as the person or their broker's file says: how many on the day, and the whole of what was paid or
 * received for them with its fees, in US cents. Later splits of the shares are not written in; they are worked out. */
export interface Trade { id: string; /** YYYY-MM-DD. */ on: string; symbol: string; name: string; sold?: boolean; shares: number; amount: number }
/** A company the person keeps an eye on. */
export interface Watched { symbol: string; name: string }
/** A prediction market's question the person follows: its own name there, that of its event, and what it asks. */
export interface Followed { slug: string; event: string; name: string }
export interface Book {
  version: 1; currency: string; accounts: Account[]; categories: Category[]; rules: Rule[]; goals?: Goal[]; things?: Thing[];
  trades?: Trade[]; watching?: Watched[]; following?: Followed[];
  /** Buying rules (plan.ts). What one may do is not here: the person starts it, and Mobius keeps that apart from the book. */
  plans?: Plan[];
  /** Practice bets, with pretend money (bets.ts). */
  bets?: Bet[];
  /** Transactions the person looked at and said are fine (by id), so "Worth a look" stops showing them. */
  fine?: string[];
  /** What is left of a budget (or overspent) carries into the next month, as YNAB does. */
  rollover?: boolean;
}
/** One part of a split transaction: some of its amount, under a category of its own. */
export interface Split { category: string; amount: number }
export interface Txn {
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  account: string;
  payee: string;
  /** Cents; money out is negative. */
  amount: number;
  /** A category id, or '' when not filed yet. */
  category: string;
  memo: string;
  /** The bank's own id for it (OFX FITID), so importing the same file again adds nothing. */
  ref: string;
  /** The parts of one payment filed apart (a supermarket shop that was food and a present). */
  splits?: Split[];
  /** A receipt kept with the book, by its file name in `<book> files/`. */
  receipt?: string;
}

export const TXN_COLUMNS = ['id', 'date', 'account', 'payee', 'amount', 'category', 'memo', 'ref', 'splits', 'receipt'] as const;

const cat = (id: string, name: string, group: string, extra: Partial<Category> = {}): Category => ({ id, name, group, ...extra });
/** The categories a new book starts with: few, broad, and easy to rename. */
export const STARTER_CATEGORIES: Category[] = [
  cat('salary', 'Salary', 'Income', { income: true }),
  cat('other-income', 'Other income', 'Income', { income: true }),
  cat('rent', 'Rent or mortgage', 'Home'),
  cat('utilities', 'Utilities', 'Home'),
  cat('groceries', 'Groceries', 'Food'),
  cat('eating-out', 'Eating out', 'Food'),
  cat('transport', 'Transport', 'Getting around'),
  cat('shopping', 'Shopping', 'Life'),
  cat('health', 'Health', 'Life'),
  cat('fun', 'Fun', 'Life'),
  cat('subscriptions', 'Subscriptions', 'Life'),
  cat('travel', 'Travel', 'Life'),
  cat('transfer', 'Transfers', 'Transfers', { transfer: true }),
];
/** What a new book holds (as `money_starter` in crates/mobius-workspace/src/notes.rs): one account and the starter categories. */
export const starterBook = (): Book => ({ version: 1, currency: 'USD', accounts: [{ id: 'a1', name: 'Everyday account', kind: 'checking', opening: 0 }], categories: STARTER_CATEGORIES.map((c) => ({ ...c })), rules: [] });

const KINDS: readonly AccountKind[] = ['checking', 'savings', 'credit', 'cash', 'other'];
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const cents = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined);

/** A book from its file's text, with what is missing filled in; a problem when it is not one. */
export function parseBook(text: string): { book: Book } | { problem: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { problem: 'This book is not JSON.' }; }
  if (!raw || typeof raw !== 'object') return { problem: 'This book is not a JSON object.' };
  const r = raw as Record<string, unknown>;
  const accounts = (Array.isArray(r.accounts) ? r.accounts : []).flatMap((a): Account[] => {
    if (!a || typeof a !== 'object') return [];
    const o = a as Record<string, unknown>;
    const id = str(o.id);
    if (!id) return [];
    return [{ id, name: str(o.name, id), kind: KINDS.includes(o.kind as AccountKind) ? (o.kind as AccountKind) : 'checking', opening: cents(o.opening) ?? 0 }];
  });
  const categories = (Array.isArray(r.categories) ? r.categories : STARTER_CATEGORIES).flatMap((c): Category[] => {
    if (!c || typeof c !== 'object') return [];
    const o = c as Record<string, unknown>;
    const id = str(o.id);
    if (!id) return [];
    const budget = cents(o.budget);
    return [{ id, name: str(o.name, id), group: str(o.group, 'Other'), ...(budget !== undefined && budget > 0 ? { budget } : {}), ...(o.income === true ? { income: true } : {}), ...(o.transfer === true ? { transfer: true } : {}), ...(o.tax === true ? { tax: true } : {}) }];
  });
  const rules = (Array.isArray(r.rules) ? r.rules : []).flatMap((x): Rule[] => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const match = str(o.match).trim().toLowerCase();
    const category = str(o.category);
    return match && category ? [{ match, category, ...(o.learned === true ? { learned: true } : {}) }] : [];
  });
  const goals = (Array.isArray(r.goals) ? r.goals : []).flatMap((x): Goal[] => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const id = str(o.id);
    const target = cents(o.target);
    if (!id || target === undefined || target <= 0) return [];
    const saved = cents(o.saved);
    return [{ id, name: str(o.name, 'Goal'), target, ...(/^\d{4}-\d{2}$/.test(str(o.by)) ? { by: str(o.by) } : {}), ...(str(o.account) ? { account: str(o.account) } : {}), ...(saved !== undefined && saved > 0 ? { saved } : {}) }];
  });
  const things = (Array.isArray(r.things) ? r.things : []).flatMap((x): Thing[] => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const id = str(o.id);
    const worth = (Array.isArray(o.worth) ? o.worth : []).flatMap((w): Thing['worth'] => {
      const v = (w ?? {}) as Record<string, unknown>;
      const amount = cents(v.amount);
      return /^\d{4}-\d{2}-\d{2}$/.test(str(v.on)) && amount !== undefined && amount >= 0 ? [{ on: str(v.on), amount }] : [];
    }).sort((a, b) => a.on.localeCompare(b.on));
    return id && worth.length ? [{ id, name: str(o.name, id), ...(o.owe === true ? { owe: true } : {}), worth }] : [];
  });
  const trades = (Array.isArray(r.trades) ? r.trades : []).flatMap((x): Trade[] => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const id = str(o.id), on = str(o.on), symbol = str(o.symbol).trim().toUpperCase(), amount = cents(o.amount);
    const shares = typeof o.shares === 'number' && Number.isFinite(o.shares) ? o.shares : 0;
    if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(on) || !symbol || shares <= 0 || amount === undefined || amount < 0) return [];
    return [{ id, on, symbol, name: str(o.name) || symbol, ...(o.sold === true ? { sold: true } : {}), shares, amount }];
  });
  const watching = (Array.isArray(r.watching) ? r.watching : []).flatMap((x): Watched[] => {
    const o = (x ?? {}) as Record<string, unknown>;
    const symbol = str(o.symbol).trim().toUpperCase();
    return symbol ? [{ symbol, name: str(o.name) || symbol }] : [];
  });
  const following = (Array.isArray(r.following) ? r.following : []).flatMap((x): Followed[] => {
    const o = (x ?? {}) as Record<string, unknown>;
    const slug = str(o.slug), event = str(o.event);
    return slug && event ? [{ slug, event, name: str(o.name) || slug }] : [];
  });
  const plans = readPlans(r.plans), bets = readBets(r.bets);
  const fine = [...new Set((Array.isArray(r.fine) ? r.fine : []).filter((x): x is string => typeof x === 'string' && !!x))];
  return { book: { version: 1, currency: /^[A-Z]{3}$/.test(str(r.currency)) ? str(r.currency) : 'USD', accounts, categories, rules, ...(goals.length ? { goals } : {}), ...(things.length ? { things } : {}), ...(trades.length ? { trades } : {}), ...(watching.length ? { watching } : {}), ...(following.length ? { following } : {}), ...(plans.length ? { plans } : {}), ...(bets.length ? { bets } : {}), ...(fine.length ? { fine } : {}), ...(r.rollover === true ? { rollover: true } : {}) } };
}

/** The book's file text: one account, category or rule a line, so a change reads as one line in history. */
export function writeBook(b: Book): string {
  const list = (items: readonly unknown[]) => (items.length ? `[\n${items.map((i) => `    ${JSON.stringify(i)}`).join(',\n')}\n  ]` : '[]');
  return `{\n  "version": 1,\n  "currency": ${JSON.stringify(b.currency)},\n  "accounts": ${list(b.accounts)},\n  "categories": ${list(b.categories)},\n  "rules": ${list(b.rules)}${b.goals?.length ? `,\n  "goals": ${list(b.goals)}` : ''}${b.things?.length ? `,\n  "things": ${list(b.things)}` : ''}${b.trades?.length ? `,\n  "trades": ${list(b.trades)}` : ''}${b.watching?.length ? `,\n  "watching": ${list(b.watching)}` : ''}${b.following?.length ? `,\n  "following": ${list(b.following)}` : ''}${b.plans?.length ? `,\n  "plans": ${list(b.plans)}` : ''}${b.bets?.length ? `,\n  "bets": ${list(b.bets)}` : ''}${b.fine?.length ? `,\n  "fine": ${JSON.stringify(b.fine)}` : ''}${b.rollover ? ',\n  "rollover": true' : ''}\n}\n`;
}

/** Cents as the files write them: "-12.50". */
export const decimal = (c: number): string => `${c < 0 ? '-' : ''}${Math.floor(Math.abs(c) / 100)}.${String(Math.abs(c) % 100).padStart(2, '0')}`;
/** Money as the person reads it, in the book's currency ("−$12.50", "€1,204.00"). */
export function money(c: number, currency: string, opts: { sign?: boolean; whole?: boolean } = {}): string {
  let text: string;
  try {
    text = new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: opts.whole ? 0 : 2, maximumFractionDigits: opts.whole ? 0 : 2 }).format(Math.abs(c) / 100);
  } catch { text = (Math.abs(c) / 100).toFixed(opts.whole ? 0 : 2); }
  return `${c < 0 ? '−' : opts.sign && c > 0 ? '+' : ''}${text}`;
}

/** One CSV line's cells (RFC 4180: quotes, doubled quotes, commas and line breaks inside quotes). */
export function parseCsv(text: string, sep = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i]!;
    if (quoted) {
      if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}
const csvCell = (v: string) => (/[",\n\r]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export const csvLine = (cells: readonly string[]) => cells.map(csvCell).join(',');

/** Splits as one CSV cell: `groceries:-40.00;gifts:-12.50`. */
export const writeSplits = (splits: readonly Split[]): string => splits.map((p) => `${p.category}:${decimal(p.amount)}`).join(';');
export function readSplits(cell: string): Split[] {
  return cell.split(';').flatMap((part): Split[] => {
    const at = part.lastIndexOf(':');
    if (at < 1) return [];
    const amount = Number(part.slice(at + 1));
    return Number.isFinite(amount) && amount !== 0 ? [{ category: part.slice(0, at).trim(), amount: Math.round(amount * 100) }] : [];
  });
}
/** What a transaction is filed as, part by part: its splits, with anything they leave over under its own category;
 * or the whole of it under its category. */
export function partsOf(t: Pick<Txn, 'amount' | 'category' | 'splits'>): Split[] {
  if (!t.splits?.length) return [{ category: t.category, amount: t.amount }];
  const left = t.amount - t.splits.reduce((s, p) => s + p.amount, 0);
  return left ? [...t.splits, { category: t.category, amount: left }] : [...t.splits];
}

/** A year's transactions as their CSV file: a header, then each by date. */
export function writeYear(txns: readonly Txn[]): string {
  const sorted = [...txns].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return `${[csvLine(TXN_COLUMNS), ...sorted.map((t) => csvLine([t.id, t.date, t.account, t.payee, decimal(t.amount), t.category, t.memo, t.ref, writeSplits(t.splits ?? []), t.receipt ?? '']))].join('\n')}\n`;
}
/** A year's CSV file back as transactions; rows that are not one (no date or amount) are left out. */
export function readYear(text: string): Txn[] {
  const rows = parseCsv(text);
  const head = rows[0]?.map((h) => h.trim().toLowerCase()) ?? [];
  const at = (name: string) => head.indexOf(name);
  return rows.slice(1).flatMap((r, n): Txn[] => {
    const get = (name: string) => (at(name) >= 0 ? (r[at(name)] ?? '').trim() : '');
    const date = get('date');
    const amount = Number(get('amount'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(amount)) return [];
    const t: Txn = { id: get('id') || `t${date.replace(/-/g, '')}${n}`, date, account: get('account'), payee: get('payee'), amount: Math.round(amount * 100), category: get('category'), memo: get('memo'), ref: get('ref') };
    const splits = readSplits(get('splits'));
    if (splits.length) t.splits = splits;
    if (get('receipt') && !/[\\/]/.test(get('receipt'))) t.receipt = get('receipt');
    return [t];
  });
}

/** The years a set of transactions spans, each with its own, for writing one file a year. */
export function byYear(txns: readonly Txn[]): Map<string, Txn[]> {
  const out = new Map<string, Txn[]>();
  for (const t of txns) { const y = t.date.slice(0, 4); out.set(y, [...(out.get(y) ?? []), t]); }
  return out;
}

let made = 0;
/** A new id, unique within a book (time-based, with a counter for many in one go). */
export const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(made++).toString(36)}`;
