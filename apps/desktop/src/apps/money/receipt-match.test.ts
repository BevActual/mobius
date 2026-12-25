import { expect, test } from 'vitest';
import { paymentFor, readReceipt, sells, shopName, whyWords } from './receipt-match';
import type { Txn } from './money-format';

const pay = (id: string, date: string, payee: string, amount: number, more: Partial<Txn> = {}): Txn => ({ id, date, account: 'a1', payee, amount, category: '', memo: '', ref: '', ...more });
const HARDWARE = ['HILLTOP HARDWARE', '12 Mill Lane', 'Hinges x4    12.50', 'Wood stain    18.40', 'Sandpaper    3.85', 'Subtotal    34.75', 'TOTAL    34.75', '12/22/26    CARD'];

test('the shop, the day and the total are read from a receipt', () => {
  const r = readReceipt(HARDWARE);
  expect(shopName(r.shop)).toBe('Hilltop Hardware');
  expect(r.days).toEqual(['2026-12-22']);
  expect(r.totals[0]).toBe(3475);
});

test('dates written other ways, and one that can be read both ways', () => {
  expect(readReceipt(['Shop', 'Dec 5, 2026']).days).toEqual(['2026-12-05']);
  expect(readReceipt(['Shop', '5th December 2026']).days).toEqual(['2026-12-05']);
  expect(readReceipt(['Shop', '2026-12-05 14:22']).days).toEqual(['2026-12-05']);
  expect(readReceipt(['Shop', '03/04/2026']).days).toEqual(['2026-03-04', '2026-04-03']);
});

test('a total is told from a subtotal, savings and change, on its own line or the next, with a comma or a dot', () => {
  expect(readReceipt(['A', 'Subtotal 90.00', 'Tax 8.10', 'Total 98.10', 'Cash 100.00', 'Change 1.90']).totals[0]).toBe(9810);
  expect(readReceipt(['A', 'Total savings 200.00', 'Total', '$1,204.50']).totals[0]).toBe(120450);
  expect(readReceipt(['A', 'Summe 12,90', 'Total 1.234,50']).totals[0]).toBe(123450);
  expect(readReceipt(['A', 'Coffee 3.20', 'Cake 4.10']).totals[0]).toBe(410);
  expect(readReceipt(['A photo of a cat']).totals).toEqual([]);
});

test('a receipt finds its payment by amount, shop and day, through the bank’s own way of writing a shop', () => {
  const txns = [pay('t1', '2026-12-22', 'SQ *HILLTOP HARDWARE 0412', -3475), pay('t2', '2026-12-22', 'Cinema Royale', -2800), pay('t3', '2026-11-22', 'HILLTOP HARDWARE', -3475)];
  const { one } = paymentFor(readReceipt(HARDWARE), txns);
  expect(one?.txn.id).toBe('t1');
  expect(whyWords(one!), 'Same shop, same day).toBe(same amount');
});

test('booked days later is still it; the same amount elsewhere, already with a receipt or money in is not', () => {
  const r = readReceipt(HARDWARE);
  expect(whyWords(paymentFor(r, [pay('t1', '2026-12-24', 'HILLTOP HARDWARE', -3475)]).one!), 'Same shop, 2 days later).toBe(same amount');
  expect(paymentFor(r, [pay('t1', '2026-12-22', 'HILLTOP HARDWARE', -3475, { receipt: 'x.pdf' })]).one).toBe(null);
  expect(paymentFor(r, [pay('t1', '2026-12-22', 'HILLTOP HARDWARE', 3475)]).one).toBe(null);
  expect(paymentFor(r, [pay('t1', '2026-12-22', 'HILLTOP HARDWARE', -3476)]).one).toBe(null);
});

test('two that fit alike are asked about, never guessed', () => {
  const two = paymentFor(readReceipt(HARDWARE), [pay('t1', '2026-12-22', 'HILLTOP HARDWARE', -3475), pay('t2', '2026-12-22', 'HILLTOP HARDWARE', -3475)]);
  expect(two.one).toBe(null);
  expect(two.maybe.length).toBe(2);
  // No day and no shop in common: the amount alone is not enough.
  expect(paymentFor(readReceipt(['Total 5.00']), [pay('t1', '2026-12-22', 'Cafe', -500)]).one).toBe(null);
});

test('a shop no rule knows is filed by what its name says it sells, only under a category the book has', () => {
  const known = new Set(['shopping', 'eating-out']);
  expect(sells({ shop: 'HILLTOP HARDWARE' }, 'SQ *HILLTOP', known)).toBe('shopping');
  expect(sells({ shop: 'Luna' }, 'LUNA COFFEE 12', known)).toBe('eating-out');
  expect(sells({ shop: 'City Pharmacy' }, 'CITY PHARMACY', known)).toBe('');
  expect(sells({ shop: 'Marlow & Finch' }, 'MARLOW FINCH', known)).toBe('');
});
