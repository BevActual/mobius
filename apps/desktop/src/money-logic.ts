/**
 * What Money works out from a book and its transactions: which category a payee goes under (the book's rules, then a
 * short list of well-known names), the subscriptions hiding in repeats, a month's budget, account balances, and the
 * monthly totals the Reports charts draw. Nothing here reads or writes files.
 */
import { partsOf, type Book, type Category, type Goal, type Rule, type Txn } from './money-format';

const NOISE = new Set(['pos', 'card', 'visa', 'debit', 'credit', 'purchase', 'payment', 'paypal', 'sq', 'tst', 'dd', 'so', 'fpi', 'contactless', 'recurring', 'online', 'www', 'com', 'the', 'ach', 'eft', 'from', 'to', 'ref', 'inc', 'ltd', 'llc']);

/** A payee's words with the bank's noise taken out (card numbers, dates, "POS", "*"), first three words, lowercase. */
export function payeeKeyOf(payee: string): string {
  const words = payee
    .toLowerCase()
    .replace(/https?:\/\//g, ' ')
    .replace(/[^a-z\s&']/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter((w) => w.length > 1 && !NOISE.has(w));
  return words.slice(0, 3).join(' ');
}

/** Well-known payees, for a first guess before the person has filed anything. Words, matched at the start of a key. */
export const KNOWN_PAYEES: ReadonlyArray<readonly [string, string]> = [
  ['netflix', 'subscriptions'], ['spotify', 'subscriptions'], ['disney', 'subscriptions'], ['hulu', 'subscriptions'], ['youtube premium', 'subscriptions'], ['apple com bill', 'subscriptions'], ['icloud', 'subscriptions'], ['adobe', 'subscriptions'], ['github', 'subscriptions'], ['openai', 'subscriptions'], ['anthropic', 'subscriptions'], ['dropbox', 'subscriptions'], ['microsoft', 'subscriptions'],
  ['uber eats', 'eating-out'], ['doordash', 'eating-out'], ['deliveroo', 'eating-out'], ['grubhub', 'eating-out'], ['starbucks', 'eating-out'], ['mcdonald', 'eating-out'], ['chipotle', 'eating-out'], ['subway', 'eating-out'], ['costa', 'eating-out'], ['pret', 'eating-out'],
  ['uber', 'transport'], ['lyft', 'transport'], ['shell', 'transport'], ['chevron', 'transport'], ['exxon', 'transport'], ['bp', 'transport'], ['tfl', 'transport'], ['parking', 'transport'],
  ['whole foods', 'groceries'], ['trader joe', 'groceries'], ['kroger', 'groceries'], ['safeway', 'groceries'], ['aldi', 'groceries'], ['lidl', 'groceries'], ['tesco', 'groceries'], ['sainsbury', 'groceries'], ['walmart', 'groceries'], ['costco', 'groceries'], ['woolworths', 'groceries'], ['coles', 'groceries'],
  ['amazon', 'shopping'], ['amzn', 'shopping'], ['target', 'shopping'], ['ikea', 'shopping'], ['etsy', 'shopping'], ['ebay', 'shopping'],
  ['cvs', 'health'], ['walgreens', 'health'], ['boots', 'health'], ['pharmacy', 'health'],
  ['airbnb', 'travel'], ['expedia', 'travel'], ['booking', 'travel'], ['airline', 'travel'], ['airways', 'travel'], ['delta air', 'travel'], ['united air', 'travel'], ['ryanair', 'travel'], ['easyjet', 'travel'],
  ['steam', 'fun'], ['playstation', 'fun'], ['nintendo', 'fun'], ['ticketmaster', 'fun'], ['cinema', 'fun'],
  ['payroll', 'salary'], ['salary', 'salary'], ['wages', 'salary'],
  ['transfer', 'transfer'], ['savings', 'transfer'],
];

const startsWith = (key: string, match: string) => key === match || key.startsWith(`${match} `) || (match.length >= 4 && key.startsWith(match));

/**
 * The category a payee goes under: the person's own learned rules first, then the book's other rules, the longest match
 * winning, then a well-known name; '' when nothing fits. `amount` keeps money in from landing on a spending guess.
 */
export function categoryFor(book: Pick<Book, 'rules' | 'categories'>, payee: string, amount = -1): string {
  const key = payeeKeyOf(payee);
  if (!key) return '';
  const known = new Set(book.categories.map((c) => c.id));
  const fits = (rules: readonly Rule[]) => rules.filter((r) => known.has(r.category) && startsWith(key, r.match)).sort((a, b) => b.match.length - a.match.length)[0];
  const own = fits(book.rules.filter((r) => r.learned)) ?? fits(book.rules.filter((r) => !r.learned));
  if (own) return own.category;
  // Money in that says it is pay, wherever the word is ("ACME LTD PAYROLL").
  if (amount > 0 && /\b(payroll|salary|wages)\b/.test(key)) {
    const pay = book.categories.find((c) => c.income && known.has(c.id));
    if (pay) return pay.id;
  }
  const guess = KNOWN_PAYEES.filter(([m, c]) => known.has(c) && startsWith(key, m)).sort((a, b) => b[0].length - a[0].length)[0];
  if (!guess) return '';
  const c = book.categories.find((x) => x.id === guess[1]);
  // Money in that looks like a shop is a refund: leave it for the person to file.
  if (amount > 0 && c && !c.income && !c.transfer) return '';
  return guess[1];
}

/** The rules after the person files a payee under a category: one learned rule for that payee's words, replacing any other. */
export function learn(rules: readonly Rule[], payee: string, category: string): Rule[] {
  const match = payeeKeyOf(payee);
  if (!match) return [...rules];
  const rest = rules.filter((r) => r.match !== match);
  return category ? [...rest, { match, category, learned: true }] : rest;
}

/** Files every transaction that has no category yet, as the rules say. */
export const fileAll = (book: Pick<Book, 'rules' | 'categories'>, txns: readonly Txn[]): Txn[] =>
  txns.map((t) => (t.category ? t : { ...t, category: categoryFor(book, t.payee, t.amount) }));

// ——— Subscriptions ———

export type Every = 'week' | 'month' | 'quarter' | 'year';
export interface Subscription {
  key: string;
  /** The payee as the latest charge wrote it. */
  payee: string;
  every: Every;
  /** The latest charge, in cents (negative). */
  amount: number;
  /** What it costs over a year, in cents (positive). */
  yearly: number;
  last: string;
  /** When the next charge is due, YYYY-MM-DD. */
  next: string;
  count: number;
  /** The latest charge is more than 5% above the one before. */
  rose: boolean;
  /** The next charge was due more than a week ago without coming: likely cancelled. */
  stopped: boolean;
}

const DAY = 86_400_000;
const dayOf = (date: string) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) / DAY;
const dateOf = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
const EVERY: ReadonlyArray<readonly [Every, number, number, number, number]> = [
  // kind, least gap, most gap, how many charges make it one, a year's charges
  ['week', 6, 8, 4, 52],
  ['month', 26, 35, 3, 12],
  ['quarter', 85, 95, 3, 4],
  ['year', 355, 375, 2, 1],
];
const addEvery = (date: string, every: Every): string => {
  if (every === 'week') return dateOf(dayOf(date) + 7);
  const months = every === 'month' ? 1 : every === 'quarter' ? 3 : 12;
  const y = +date.slice(0, 4);
  const m = +date.slice(5, 7) - 1 + months;
  const d = +date.slice(8, 10);
  const last = new Date(Date.UTC(y + Math.floor(m / 12), (m % 12) + 1, 0)).getUTCDate();
  return dateOf(Date.UTC(y + Math.floor(m / 12), m % 12, Math.min(d, last)) / DAY);
};

/**
 * The charges that repeat: the same payee, money out, at a steady gap (weekly, monthly, quarterly or yearly) and a
 * steady amount (within 10% of the usual one). `today` decides which have stopped.
 */
export function subscriptions(txns: readonly Txn[], today: string, categories: readonly Category[] = []): Subscription[] {
  const skip = new Set(categories.filter((c) => c.transfer || c.income).map((c) => c.id));
  const groups = new Map<string, Txn[]>();
  for (const t of txns) {
    if (t.amount >= 0 || skip.has(t.category)) continue;
    const k = payeeKeyOf(t.payee);
    if (k) groups.set(k, [...(groups.get(k) ?? []), t]);
  }
  const out: Subscription[] = [];
  for (const [key, all] of groups) {
    const list = [...all].sort((a, b) => a.date.localeCompare(b.date));
    if (list.length < 2) continue;
    const gaps = list.slice(1).map((t, i) => dayOf(t.date) - dayOf(list[i]!.date));
    const sorted = [...gaps].sort((a, b) => a - b);
    const gap = sorted[Math.floor(sorted.length / 2)]!;
    const kind = EVERY.find(([, lo, hi]) => gap >= lo && gap <= hi);
    if (!kind) continue;
    const [every, lo, hi, least, perYear] = kind;
    // The latest run of charges at that gap: an old one-off at the same shop does not break it.
    let start = list.length - 1;
    while (start > 0 && gaps[start - 1]! >= lo - 1 && gaps[start - 1]! <= hi + 1) start -= 1;
    const run = list.slice(start);
    if (run.length < least) continue;
    const amounts = run.map((t) => -t.amount).sort((a, b) => a - b);
    const usual = amounts[Math.floor(amounts.length / 2)]!;
    // Steady: most charges within 10% of the usual one (a price rise now and then is fine).
    if (run.filter((t) => Math.abs(-t.amount - usual) <= usual * 0.1 + 1).length * 3 < run.length * 2) continue;
    const latest = run[run.length - 1]!;
    const before = run[run.length - 2]!;
    const next = addEvery(latest.date, every);
    out.push({
      key, payee: latest.payee, every, amount: latest.amount, yearly: -latest.amount * perYear, last: latest.date, next, count: run.length,
      rose: -latest.amount > -before.amount * 1.05,
      stopped: dayOf(today) - dayOf(next) > 7,
    });
  }
  return out.sort((a, b) => Number(a.stopped) - Number(b.stopped) || b.yearly - a.yearly);
}

// ——— Budgets, balances, totals ———

export interface BudgetRow { category: Category; spent: number; budget: number; left: number }
export interface MonthSummary { month: string; income: number; spent: number; rows: BudgetRow[]; unfiled: number }

/** A month's ("2026-03") spending by category against each budget; refunds count against what was spent. */
export function monthSummary(book: Pick<Book, 'categories'>, txns: readonly Txn[], month: string): MonthSummary {
  const of = new Map(book.categories.map((c) => [c.id, c]));
  const spent = new Map<string, number>();
  let income = 0;
  let total = 0;
  let unfiled = 0;
  for (const t of txns) {
    if (!t.date.startsWith(month)) continue;
    for (const part of partsOf(t)) {
      const c = of.get(part.category);
      if (c?.transfer) continue;
      if (c?.income) { income += part.amount; continue; }
      if (!c) {
        if (part.amount > 0) income += part.amount; else { unfiled += -part.amount; total += -part.amount; }
        continue;
      }
      spent.set(c.id, (spent.get(c.id) ?? 0) - part.amount);
      total -= part.amount;
    }
  }
  const rows = book.categories
    .filter((c) => !c.income && !c.transfer)
    .map((c) => ({ category: c, spent: spent.get(c.id) ?? 0, budget: c.budget ?? 0, left: (c.budget ?? 0) - (spent.get(c.id) ?? 0) }));
  return { month, income, spent: total, rows, unfiled };
}

/** Each account's balance: what it opened with and every transaction since. */
export function balances(book: Pick<Book, 'accounts'>, txns: readonly Txn[]): Map<string, number> {
  const out = new Map(book.accounts.map((a) => [a.id, a.opening]));
  for (const t of txns) if (out.has(t.account)) out.set(t.account, out.get(t.account)! + t.amount);
  return out;
}

/** The months up to and including `last`, oldest first ("2026-01"…). */
export function monthsTo(last: string, count: number): string[] {
  const y = +last.slice(0, 4);
  const m = +last.slice(5, 7) - 1;
  return Array.from({ length: count }, (_, i) => {
    const n = y * 12 + m - (count - 1 - i);
    return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
  });
}

export interface MonthTotal { month: string; income: number; spent: number }
/** Income and spending for each of `months` (transfers left out), for the Reports chart. */
export function monthlyTotals(book: Pick<Book, 'categories'>, txns: readonly Txn[], months: readonly string[]): MonthTotal[] {
  return months.map((m) => {
    const s = monthSummary(book, txns, m);
    return { month: m, income: s.income, spent: s.spent };
  });
}

/** Spending by category group over some months, largest first, for the Reports breakdown. */
export function spendingByGroup(book: Pick<Book, 'categories'>, txns: readonly Txn[], months: readonly string[]): { group: string; spent: number }[] {
  const sums = new Map<string, number>();
  for (const m of months) for (const r of monthSummary(book, txns, m).rows) if (r.spent) sums.set(r.category.group, (sums.get(r.category.group) ?? 0) + r.spent);
  return [...sums].map(([group, spent]) => ({ group, spent })).filter((g) => g.spent > 0).sort((a, b) => b.spent - a.spent);
}

/** "March 2026" for "2026-03". */
export const monthName = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Whether a transaction still has money not filed under a category. */
export const unfiledPart = (t: Pick<Txn, 'amount' | 'category' | 'splits'>): boolean => partsOf(t).some((p) => !p.category && p.amount !== 0);

export interface GoalProgress { goal: Goal; have: number; left: number; share: number; /** Cents a month still needed to reach it by its date. */ perMonth?: number; months?: number; done: boolean }
/** How far each goal has got: from its account's balance, or what was put by, and what a month it still needs. */
export function goalProgress(book: Pick<Book, 'accounts' | 'goals'>, txns: readonly Txn[], today: string): GoalProgress[] {
  const bal = balances(book, txns);
  const now = +today.slice(0, 4) * 12 + +today.slice(5, 7) - 1;
  return (book.goals ?? []).map((goal) => {
    const have = Math.max(0, goal.account ? bal.get(goal.account) ?? 0 : goal.saved ?? 0);
    const left = Math.max(0, goal.target - have);
    const out: GoalProgress = { goal, have, left, share: Math.min(1, have / goal.target), done: left === 0 };
    if (goal.by && left > 0) {
      const months = Math.max(1, +goal.by.slice(0, 4) * 12 + +goal.by.slice(5, 7) - 1 - now + 1);
      out.months = months;
      out.perMonth = Math.ceil(left / months);
    }
    return out;
  });
}
