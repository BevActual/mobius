import { expect, test } from 'vitest';
import { roundMark } from './MoneyMonth';
import type { Book, Txn } from './money-format';
import { leftToSpend, likelyCategory, toSort, usualSpending, whereItWent } from './money-month';

const book = {
  rules: [{ match: 'acme payroll', category: 'pay' }],
  categories: [
    { id: 'pay', name: 'Pay', group: 'Income', income: true },
    { id: 'rent', name: 'Rent', group: 'Home', budget: 100000 },
    { id: 'repairs', name: 'Repairs', group: 'Home' },
    { id: 'food', name: 'Groceries', group: 'Food', budget: 50000 },
    { id: 'fun', name: 'Fun', group: 'Life' },
    { id: 'move', name: 'Transfers', group: 'Transfers', transfer: true },
  ],
} as unknown as Book;
let n = 0;
const pay = (date: string, payee: string, amount: number, category = ''): Txn => ({ id: `t${++n}`, date, payee, amount, category, account: 'a', note: '' }) as unknown as Txn;
const bare: Book = { ...book, categories: book.categories.map(({ budget: _b, ...c }) => c) };

test('what is left is the budgets less everything spent, filed or not, and not what was moved', () => {
  const txns = [pay('2026-12-01', 'Rent', -100000, 'rent'), pay('2026-12-02', 'Shop', -20000, 'food'), pay('2026-12-03', 'Cinema', -3000, 'fun'), pay('2026-12-04', 'Someone', -1000), pay('2026-12-05', 'Savings', -40000, 'move'), pay('2026-12-06', 'Acme', 300000, 'pay')];
  expect(leftToSpend(book, txns, '2026-12')).toEqual({ budget: 150000, spent: 124000, left: 26000, carried: 0 });
  expect(leftToSpend(bare, txns, '2026-12')).toBeNull();
  expect(whereItWent(book, txns, '2026-12')).toEqual([{ group: 'Home', spent: 100000, budget: 100000 }, { group: 'Food', spent: 20000, budget: 50000 }, { group: 'Life', spent: 3000, budget: 0 }, { group: '', spent: 1000, budget: 0 }]);
});

test('a usual month needs three whole ones, and the first of the book is not whole', () => {
  const txns = [pay('2026-08-20', 'Shop', -100, 'food'), pay('2026-09-02', 'Shop', -40000, 'food'), pay('2026-10-02', 'Shop', -90000, 'food'), pay('2026-12-02', 'Shop', -100, 'food')];
  expect(usualSpending(book, txns, '2026-11')).toBeNull();
  // September, October and November, in which nothing was spent: the middle one.
  expect(usualSpending(book, txns, '2026-12')).toBe(40000);
});

test('a payment is guessed from the rules, then from payees sharing a word, and not when they disagree', () => {
  const past = [pay('2026-11-01', 'Ace Hardware', -5000, 'repairs'), pay('2026-11-02', 'Hill Street Hardware', -5000, 'repairs'), pay('2026-11-03', 'Corner Market', -100, 'food'), pay('2026-11-04', 'Flea Market', -100, 'fun')];
  expect(likelyCategory(book, past, pay('2026-12-01', 'ACME PAYROLL', 5000))?.id).toBe('pay');
  expect(likelyCategory(book, past, pay('2026-12-01', 'Hilltop Hardware', -6418))?.id).toBe('repairs');
  expect(likelyCategory(book, past, pay('2026-12-01', 'Night Market', -100))).toBeNull();
  expect(likelyCategory(book, past, pay('2026-12-01', 'Quill & Co', -100))).toBeNull();
  const waiting = [pay('2026-12-01', 'A', -1), pay('2026-12-03', 'B', -1), pay('2026-12-02', 'C', -1, 'food')];
  expect(toSort(waiting).map((t) => t.payee)).toEqual(['B', 'A']);
});

test('the line is marked at a round amount', () => {
  expect([420000, 90000, 150, 0].map(roundMark)).toEqual([200000, 50000, 80, 0]);
});
