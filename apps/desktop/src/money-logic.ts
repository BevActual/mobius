/**
 * What Money works out from a book and its transactions: which category a payee goes under (the book's rules, then a
 * short list of well-known names), the subscriptions hiding in repeats, a month's budget, account balances, and the
 * monthly totals the Reports charts draw. Nothing here reads or writes files.
 */
import { csvLine, decimal, money, partsOf, type Book, type Category, type Goal, type Rule, type Thing, type Txn } from './money-format';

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

export type Every = 'week' | 'fortnight' | 'month' | 'quarter' | 'year';
export interface Subscription {
  key: string;
  /** The payee as the latest charge wrote it. */
  payee: string;
  every: Every;
  /** The latest charge, in cents (negative), or the latest pay (positive). */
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
  ['fortnight', 13, 15, 3, 26],
  ['month', 26, 35, 3, 12],
  ['quarter', 85, 95, 3, 4],
  ['year', 355, 375, 2, 1],
];
const addEvery = (date: string, every: Every): string => {
  if (every === 'week' || every === 'fortnight') return dateOf(dayOf(date) + (every === 'week' ? 7 : 14));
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
  return repeats(txns.filter((t) => t.amount < 0 && !skip.has(t.category)), today);
}

/** The money in that repeats, such as pay: found as charges are, among what is filed as income. */
export function repeatingPay(txns: readonly Txn[], today: string, categories: readonly Category[]): Subscription[] {
  const income = new Set(categories.filter((c) => c.income).map((c) => c.id));
  return repeats(txns.filter((t) => t.amount > 0 && income.has(t.category)), today);
}

function repeats(txns: readonly Txn[], today: string): Subscription[] {
  const groups = new Map<string, Txn[]>();
  for (const t of txns) {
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
    const amounts = run.map((t) => Math.abs(t.amount)).sort((a, b) => a - b);
    const usual = amounts[Math.floor(amounts.length / 2)]!;
    // Steady: most charges within 10% of the usual one (a price rise now and then is fine).
    if (run.filter((t) => Math.abs(Math.abs(t.amount) - usual) <= usual * 0.1 + 1).length * 3 < run.length * 2) continue;
    const latest = run[run.length - 1]!;
    const before = run[run.length - 2]!;
    const next = addEvery(latest.date, every);
    out.push({
      key, payee: latest.payee, every, amount: latest.amount, yearly: Math.abs(latest.amount) * perYear, last: latest.date, next, count: run.length,
      rose: Math.abs(latest.amount) > Math.abs(before.amount) * 1.05,
      stopped: dayOf(today) - dayOf(next) > 7,
    });
  }
  return out.sort((a, b) => Number(a.stopped) - Number(b.stopped) || b.yearly - a.yearly);
}

/** A charge expected soon, and what the accounts hold after it. */
export interface Upcoming { payee: string; date: string; amount: number; balance: number }
/**
 * The repeating charges due in the `days` after `from`, in date order, each with what the everyday accounts (checking
 * and cash) would hold after it: a forecast that knows only the charges that repeat.
 */
export function upcoming(subs: readonly Subscription[], from: string, days: number, start: number): Upcoming[] {
  const end = dayOf(from) + days;
  const list: { payee: string; date: string; amount: number }[] = [];
  for (const s of subs) {
    if (s.stopped) continue;
    let at = s.next;
    for (let n = 0; n < 60 && dayOf(at) <= end; n += 1, at = addEvery(at, s.every)) {
      if (dayOf(at) > dayOf(from)) list.push({ payee: s.payee, date: at, amount: s.amount });
    }
  }
  list.sort((a, b) => a.date.localeCompare(b.date) || a.payee.localeCompare(b.payee));
  let balance = start;
  return list.map((u) => { balance += u.amount; return { ...u, balance }; });
}

/** What the everyday accounts may hold over the days ahead. */
export interface LookAhead {
  /** The charges and pay due, in date order, each with what is held after it. */
  coming: Upcoming[];
  /** Spending that does not repeat, in cents a month, as it was over the last three months; it is spread over the days ahead. */
  usual: number;
  /** What is held at the end of some of the days: every week, or every month when looking further than 100 days. */
  line: { date: string; balance: number }[];
  low: { date: string; balance: number };
}
/**
 * Looks `days` past `from` (the newest transaction): what is held now, the charges and the pay that repeat, and the usual
 * other spending. With less than four weeks of transactions there is no usual spending to go by yet.
 */
export function lookAhead(book: Pick<Book, 'categories'>, txns: readonly Txn[], from: string, days: number, start: number): LookAhead {
  const both = [...subscriptions(txns, from, book.categories), ...repeatingPay(txns, from, book.categories)].filter((s) => !s.stopped);
  const known = new Set(both.map((s) => `${Math.sign(s.amount)}${s.key}`));
  const of = new Map(book.categories.map((c) => [c.id, c]));
  const today = dayOf(from);
  const first = Math.max(today - 90, txns.reduce((m, t) => Math.min(m, dayOf(t.date)), today));
  let other = 0;
  for (const t of txns) {
    const at = dayOf(t.date);
    if (at <= first || at > today || known.has(`${Math.sign(t.amount)}${payeeKeyOf(t.payee)}`)) continue;
    for (const part of partsOf(t)) {
      const c = of.get(part.category);
      if (!c?.transfer && !c?.income && (c || part.amount < 0)) other -= part.amount;
    }
  }
  const perDay = today - first >= 28 ? Math.max(0, other) / (today - first) : 0;
  const due = upcoming(both, from, days, 0);
  const out: LookAhead = { coming: [], usual: Math.round((perDay * 365) / 12), line: [{ date: from, balance: start }], low: { date: from, balance: start } };
  let held = start, next = 0;
  for (let n = 1; n <= days; n += 1) {
    const date = dateOf(today + n);
    held -= perDay;
    for (; next < due.length && due[next]!.date === date; next += 1) {
      held += due[next]!.amount;
      out.coming.push({ ...due[next]!, balance: Math.round(held) });
    }
    if (Math.round(held) < out.low.balance) out.low = { date, balance: Math.round(held) };
    if (n === days || (days > 100 ? dateOf(today + n + 1).endsWith('-01') : n % 7 === 0)) out.line.push({ date, balance: Math.round(held) });
  }
  return out;
}

// ——— Budgets, balances, totals ———

export interface BudgetRow { category: Category; spent: number; budget: number; left: number; /** Left (or overspent, negative) from earlier months, when the book carries budgets over. */ carried: number }
export interface MonthSummary { month: string; income: number; spent: number; rows: BudgetRow[]; unfiled: number }

/** A month's ("2026-03") spending by category against each budget; refunds count against what was spent. */
export function monthSummary(book: Pick<Book, 'categories' | 'rollover'>, txns: readonly Txn[], month: string): MonthSummary {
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
    .map((c) => ({ category: c, spent: spent.get(c.id) ?? 0, budget: c.budget ?? 0, left: (c.budget ?? 0) - (spent.get(c.id) ?? 0), carried: 0 }));
  if (book.rollover) {
    const carried = carriedInto(book, txns, month);
    for (const r of rows) { r.carried = carried.get(r.category.id) ?? 0; r.left += r.carried; }
  }
  return { month, income, spent: total, rows, unfiled };
}

/** What had been spent by the end of each day of a month, in cents: the last is the month's `spent`. */
export function spendingByDay(book: Pick<Book, 'categories'>, txns: readonly Txn[], month: string): number[] {
  const of = new Map(book.categories.map((c) => [c.id, c]));
  const out = Array.from({ length: new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate() }, () => 0);
  for (const t of txns) {
    const day = +t.date.slice(8, 10) - 1;
    if (!t.date.startsWith(month) || !(day in out)) continue;
    for (const part of partsOf(t)) {
      const c = of.get(part.category);
      if (c?.transfer || c?.income || (!c && part.amount > 0)) continue;
      out[day]! -= part.amount;
    }
  }
  for (let i = 1; i < out.length; i++) out[i]! += out[i - 1]!;
  return out;
}

/** At most this many months back are carried over (a book of many years would otherwise carry its whole past). */
export const ROLLOVER_MONTHS = 24;
/**
 * What each budgeted category carries into `month`: every earlier month's budget less what was spent, from the first
 * month with transactions (at most two years back). Overspending carries too, as a debt the next month pays back.
 */
export function carriedInto(book: Pick<Book, 'categories'>, txns: readonly Txn[], month: string): Map<string, number> {
  const out = new Map<string, number>();
  const first = txns.reduce((m, t) => (t.date && t.date < m ? t.date : m), month).slice(0, 7);
  if (first >= month) return out;
  const before = monthsTo(month, ROLLOVER_MONTHS + 1).slice(0, -1).filter((m) => m >= first);
  for (const m of before) {
    for (const r of monthSummary({ categories: book.categories }, txns, m).rows) {
      if (r.budget > 0) out.set(r.category.id, (out.get(r.category.id) ?? 0) + r.left);
    }
  }
  return out;
}

/** Each account's balance: what it opened with and every transaction since. */
export function balances(book: Pick<Book, 'accounts'>, txns: readonly Txn[]): Map<string, number> {
  const out = new Map(book.accounts.map((a) => [a.id, a.opening]));
  for (const t of txns) if (out.has(t.account)) out.set(t.account, out.get(t.account)! + t.amount);
  return out;
}

/** What a thing was last said to be worth by the end of a month, below zero when it is owed; null before the first time. */
export function thingWorth(t: Thing, month: string): { on: string; amount: number } | null {
  const last = t.worth.filter((w) => w.on.slice(0, 7) <= month).at(-1);
  return last ? { on: last.on, amount: t.owe ? -last.amount : last.amount } : null;
}

/**
 * What the accounts held together at the end of each of `months`, less what is owed on cards, with what the book's
 * things were worth then: from the first month anything is known to the last one.
 */
export function worthByMonth(book: Pick<Book, 'accounts' | 'things'>, txns: readonly Txn[], months: readonly string[]): { month: string; worth: number }[] {
  const mine = new Set(book.accounts.map((a) => a.id));
  const things = book.things ?? [];
  const list = txns.filter((t) => mine.has(t.account) && t.date).map((t) => ({ month: t.date.slice(0, 7), amount: t.amount })).sort((a, b) => a.month.localeCompare(b.month));
  const known = [...list.map((t) => t.month), ...things.flatMap((t) => t.worth.map((w) => w.on.slice(0, 7)))].sort();
  if (known.length === 0) return [];
  const [first, last] = [known[0]!, known[known.length - 1]!];
  let held = book.accounts.reduce((n, a) => n + a.opening, 0), i = 0;
  return [...months].sort().filter((m) => m >= first && m <= last).map((month) => {
    for (; i < list.length && list[i]!.month <= month; i += 1) held += list[i]!.amount;
    return { month, worth: things.reduce((n, t) => n + (thingWorth(t, month)?.amount ?? 0), held) };
  });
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

// ——— A year's report, and charges worth a look ———

export interface YearRow { category: Category; months: number[]; total: number }
export interface YearReport {
  year: string;
  income: number;
  spent: number;
  /** Spending by category, each month and the year (refunds count against it); categories with nothing left out. */
  rows: YearRow[];
  /** Income by category, the same way. */
  incomeRows: YearRow[];
  /** Spent but not filed yet. */
  unfiled: number;
  /** Categories marked as counting for taxes, with their transactions (split parts as their own lines). */
  tax: { category: Category; total: number; lines: { date: string; payee: string; amount: number; memo: string; receipt?: string }[] }[];
}

/** One calendar year ("2026") by category and month: what came in, what went out, and what counts for taxes. */
export function yearReport(book: Pick<Book, 'categories'>, txns: readonly Txn[], year: string): YearReport {
  const of = new Map(book.categories.map((c) => [c.id, c]));
  const spent = new Map<string, number[]>();
  const came = new Map<string, number[]>();
  const tax = new Map<string, YearReport['tax'][number]>();
  let income = 0; let out = 0; let unfiled = 0;
  const add = (m: Map<string, number[]>, id: string, month: number, v: number) => { const row = m.get(id) ?? Array<number>(12).fill(0); row[month] = (row[month] ?? 0) + v; m.set(id, row); };
  for (const t of txns) {
    if (!t.date.startsWith(`${year}-`)) continue;
    const month = +t.date.slice(5, 7) - 1;
    for (const part of partsOf(t)) {
      const c = of.get(part.category);
      if (c?.transfer) continue;
      if (c?.tax) {
        const e = tax.get(c.id) ?? { category: c, total: 0, lines: [] };
        e.total += part.amount;
        e.lines.push({ date: t.date, payee: t.payee, amount: part.amount, memo: t.memo, ...(t.receipt ? { receipt: t.receipt } : {}) });
        tax.set(c.id, e);
      }
      if (c?.income || (!c && part.amount > 0)) { income += part.amount; if (c) add(came, c.id, month, part.amount); continue; }
      out -= part.amount;
      if (!c) { unfiled -= part.amount; continue; }
      add(spent, c.id, month, -part.amount);
    }
  }
  const rowsOf = (m: Map<string, number[]>) => book.categories.filter((c) => m.has(c.id)).map((c) => { const months = m.get(c.id)!; return { category: c, months, total: months.reduce((a, b) => a + b, 0) }; }).filter((r) => r.total !== 0 || r.months.some(Boolean));
  return {
    year, income, spent: out, rows: rowsOf(spent), incomeRows: rowsOf(came), unfiled,
    tax: book.categories.filter((c) => tax.has(c.id)).map((c) => { const e = tax.get(c.id)!; return { ...e, lines: e.lines.sort((a, b) => a.date.localeCompare(b.date)) }; }),
  };
}

/** The years the transactions cover, newest first. */
export const yearsOf = (txns: readonly Txn[]): string[] => [...new Set(txns.map((t) => t.date.slice(0, 4)))].filter((y) => /^\d{4}$/.test(y)).sort().reverse();

/** A year's report as CSV for a spreadsheet or an accountant: a line a category, a column a month, then the year. */
export function reportCsv(r: YearReport): string {
  const head = ['Category', 'Group', ...Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(2000, i, 1)).toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })), 'Year'];
  const line = (name: string, group: string, months: readonly number[], total: number) => csvLine([name, group, ...months.map(decimal), decimal(total)]);
  const lines = [csvLine(head)];
  for (const x of r.incomeRows) lines.push(line(x.category.name, x.category.group, x.months, x.total));
  for (const x of r.rows) lines.push(line(x.category.name, x.category.group, x.months.map((v) => -v), -x.total));
  if (r.unfiled) lines.push(csvLine(['Not filed', '', ...Array<string>(12).fill(''), decimal(-r.unfiled)]));
  lines.push(csvLine(['Came in', '', ...Array<string>(12).fill(''), decimal(r.income)]));
  lines.push(csvLine(['Spent', '', ...Array<string>(12).fill(''), decimal(-r.spent)]));
  if (r.tax.length) {
    lines.push('', csvLine(['For taxes', 'Date', 'Payee', 'Amount', 'Note', 'Receipt']));
    for (const t of r.tax) for (const l of t.lines) lines.push(csvLine([t.category.name, l.date, l.payee, decimal(l.amount), l.memo, l.receipt ?? '']));
  }
  return `${lines.join('\n')}\n`;
}

export type OddKind = 'twice' | 'bigger' | 'rose';
export interface OddCharge { txn: Txn; kind: OddKind; /** What it is like: "Charged twice: also on 3 March", "3× the usual 12.00". */ why: string }

/**
 * Charges worth a second look, newest first: the same amount from the same payee twice within three days (a double
 * charge), much more than that payee usually takes (over twice the usual and at least 20 more, after three or more
 * charges), and a repeating charge that went up. Transfers, income and the ones the person said are fine are left out.
 */
export function oddCharges(book: Pick<Book, 'categories' | 'fine' | 'currency'>, txns: readonly Txn[], today: string): OddCharge[] {
  const skip = new Set(book.categories.filter((c) => c.transfer || c.income).map((c) => c.id));
  const fine = new Set(book.fine ?? []);
  const out = txns.filter((t) => t.amount < 0 && !skip.has(t.category)).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const byPayee = new Map<string, Txn[]>();
  for (const t of out) { const k = payeeKeyOf(t.payee); if (k) byPayee.set(k, [...(byPayee.get(k) ?? []), t]); }
  const found = new Map<string, OddCharge>();
  const say = (c: number) => money(c, book.currency);
  for (const list of byPayee.values()) {
    list.forEach((t, i) => {
      const twin = list.slice(0, i).reverse().find((p) => p.amount === t.amount && dayOf(t.date) - dayOf(p.date) <= 3 && (!t.ref || t.ref !== p.ref));
      if (twin) { found.set(t.id, { txn: t, kind: 'twice', why: `Same amount ${twin.date === t.date ? 'the same day' : `on ${twin.date}`} too` }); return; }
      const before = list.slice(0, i).map((p) => -p.amount).sort((a, b) => a - b);
      if (before.length >= 3) {
        const usual = before[Math.floor(before.length / 2)]!;
        if (-t.amount > usual * 2 && -t.amount - usual >= 2000) found.set(t.id, { txn: t, kind: 'bigger', why: `${Math.round((-t.amount / usual) * 10) / 10}× the usual ${say(usual)}` });
      }
    });
  }
  for (const s of subscriptions(txns, today, book.categories as Category[])) {
    if (!s.rose || s.stopped) continue;
    const list = byPayee.get(s.key) ?? [];
    const last = list.filter((t) => t.date === s.last).pop();
    const prev = last ? list.slice(0, list.indexOf(last)).pop() : undefined;
    if (last && prev && !found.has(last.id)) found.set(last.id, { txn: last, kind: 'rose', why: `Up from ${say(-prev.amount)}` });
  }
  return [...found.values()].filter((o) => !fine.has(o.txn.id)).sort((a, b) => b.txn.date.localeCompare(a.txn.date));
}
