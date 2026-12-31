/**
 * What the month opens on (MoneyMonth.tsx): what is left of its budgets, what a month usually costs, and what a payment
 * not filed yet is likely to be. Each is counted from the book alone, and is null when there is too little to go by.
 */
import { partsOf, type Book, type Category, type Txn } from './money-format';
import { categoryFor, monthSummary, monthsTo, payeeKeyOf, unfiledPart } from './money-logic';

export interface GroupShare { /** '' for what is not filed yet. */ group: string; spent: number; /** With what earlier months left; 0 when nothing in it is budgeted. */ budget: number }
export interface LeftToSpend { /** The month's budgets, with what earlier months left. */ budget: number; /** All that was spent, budgeted or not. */ spent: number; left: number; carried: number }

/** What is left of a month's budgets once everything spent is taken off; null in a book without budgets. */
export function leftToSpend(book: Pick<Book, 'categories' | 'rollover'>, txns: readonly Txn[], month: string): LeftToSpend | null {
  const { rows, spent } = monthSummary(book, txns, month);
  const budgeted = rows.filter((r) => r.budget > 0);
  if (!budgeted.length) return null;
  const carried = budgeted.reduce((n, r) => n + r.carried, 0);
  const budget = budgeted.reduce((n, r) => n + r.budget, carried);
  return { budget, spent, left: budget - spent, carried };
}

/** How many whole months there must be before one can be called usual, and how many are looked at. */
export const USUAL_LEAST = 3;
const USUAL_MOST = 6;
/** What a month usually costs: the middle one of the last whole months. The book's first month may have begun part way, so it is not one. */
export function usualSpending(book: Pick<Book, 'categories'>, txns: readonly Txn[], month: string): number | null {
  const first = txns.reduce((m, t) => (t.date && t.date < m ? t.date : m), month).slice(0, 7);
  const whole = monthsTo(month, USUAL_MOST + 1).slice(0, -1).filter((m) => m > first);
  if (whole.length < USUAL_LEAST) return null;
  const each = whole.map((m) => monthSummary({ categories: book.categories }, txns, m).spent).sort((a, b) => a - b);
  const mid = each.length >> 1;
  return each.length % 2 ? each[mid]! : Math.round((each[mid - 1]! + each[mid]!) / 2);
}

/** Where the month went, by group against its budgets: the most spent first, what is not filed last. */
export function whereItWent(book: Pick<Book, 'categories' | 'rollover'>, txns: readonly Txn[], month: string): GroupShare[] {
  const { rows, unfiled } = monthSummary(book, txns, month);
  const of = new Map<string, GroupShare>();
  for (const r of rows) {
    const g = of.get(r.category.group) ?? { group: r.category.group, spent: 0, budget: 0 };
    of.set(g.group, { ...g, spent: g.spent + r.spent, budget: g.budget + (r.budget > 0 ? Math.max(0, r.budget + r.carried) : 0) });
  }
  return [...[...of.values()].filter((g) => g.spent > 0).sort((a, b) => b.spent - a.spent), ...(unfiled > 0 ? [{ group: '', spent: unfiled, budget: 0 }] : [])];
}

/** Payments with nothing said about them yet, newest first. One split with a part not filed is opened, not guessed. */
export const toSort = (txns: readonly Txn[]): Txn[] => txns.filter(unfiledPart).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

/**
 * What a payment is likely to be: what the book's rules say, else the category that most payments sharing a word with its
 * payee were filed under ("Hilltop Hardware" after "Ace Hardware"). It is only offered; the person files it.
 */
export function likelyCategory(book: Pick<Book, 'rules' | 'categories'>, txns: readonly Txn[], t: Txn): Category | null {
  const of = new Map(book.categories.map((c) => [c.id, c]));
  const ruled = of.get(categoryFor(book, t.payee, t.amount));
  if (ruled) return ruled;
  const words = (payee: string) => payeeKeyOf(payee).split(' ').filter((w) => w.length >= 4);
  const mine = new Set(words(t.payee));
  if (!mine.size) return null;
  const votes = new Map<string, number>();
  let all = 0;
  for (const x of txns) {
    if (x.id === t.id || Math.sign(x.amount) !== Math.sign(t.amount) || !words(x.payee).some((w) => mine.has(w))) continue;
    for (const part of partsOf(x)) if (of.has(part.category)) { votes.set(part.category, (votes.get(part.category) ?? 0) + 1); all += 1; }
  }
  const [best] = [...votes].sort((a, b) => b[1] - a[1]);
  return best && best[1] * 2 > all ? of.get(best[0])! : null;
}
