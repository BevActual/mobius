/**
 * A receipt finds its payment: what its words say (the shop, the day, the total) and which payment in the book that is.
 * Works from the lines the host read; nothing here reads files or changes the book.
 */
import { payeeKeyOf } from './money-logic';
import { parseAmount, guessDecimal } from './money-import';
import type { Txn } from './money-format';

export interface Receipt {
  /** The shop's name as the receipt prints it, or ''. */
  shop: string;
  /** The days its date could be: two when 03/04 may be read both ways. */
  days: string[];
  /** What was paid, in cents: the most likely first. */
  totals: number[];
  /** Every word on it, for finding a payee's name. */
  words: string;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const day = (y: number, m: number, d: number): string | null => {
  const year = y < 100 ? 2000 + y : y;
  const at = new Date(Date.UTC(year, m - 1, d));
  return year >= 2000 && year < 2100 && at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : null;
};

function daysIn(lines: readonly string[]): string[] {
  const text = lines.join('\n');
  const found: (string | null)[] = [];
  const month = `(${MONTHS.join('|')})[a-z]*\\.?`;
  for (const m of text.matchAll(/\b(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) found.push(day(+m[1]!, +m[2]!, +m[3]!));
  for (const m of text.matchAll(new RegExp(`\\b${month}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, 'gi'))) found.push(day(+m[3]!, MONTHS.indexOf(m[1]!.toLowerCase()) + 1, +m[2]!));
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?[ -]${month}[ -](20\\d\\d|\\d\\d)\\b`, 'gi'))) found.push(day(+m[3]!, MONTHS.indexOf(m[2]!.toLowerCase()) + 1, +m[1]!));
  if (!found.some(Boolean)) {
    const m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d\d|\d\d)\b/.exec(text);
    if (m) found.push(day(+m[3]!, +m[1]!, +m[2]!), day(+m[3]!, +m[2]!, +m[1]!));
  }
  return [...new Set(found.filter((d): d is string => !!d))];
}

const AMOUNT = /(?<![\d.,])\d{1,3}(?:[ ,.]?\d{3})*[.,]\d{2}(?![\d.,]*\d)/g;
/** The lines that say what was paid, the surest words first. */
const PAID = [/\b(grand total|total (paid|due|charged)|amount (paid|due|charged)|balance due|order total)\b/i, /\btotal\b/i, /\b(paid|charged|visa|mastercard|amex|card)\b/i];
const NOT_PAID = /\b(sub\s*-?\s*total|total (savings?|saved|items?|tax|vat|discount)|you saved|points|change)\b/i;

function totalsIn(lines: readonly string[]): number[] {
  const texts = lines.flatMap((l) => l.match(AMOUNT) ?? []);
  const decimal = guessDecimal(texts);
  const amounts = (l: string) => (l.match(AMOUNT) ?? []).map((t) => parseAmount(t, decimal)).filter((n): n is number => !!n && n > 0);
  const found: number[] = [];
  for (const re of PAID) {
    lines.forEach((l, i) => {
      if (!re.test(l) || NOT_PAID.test(l)) return;
      // The amount is at the line's end, or alone on the line below.
      const here = amounts(l);
      const n = here.at(-1) ?? (/^[^a-z]*$/i.test(lines[i + 1] ?? 'x') ? amounts(lines[i + 1]!)[0] : undefined);
      if (n) found.push(n);
    });
  }
  // No line says so: the largest amount on it.
  if (!found.length) { const most = Math.max(0, ...lines.filter((l) => !NOT_PAID.test(l)).flatMap(amounts)); if (most) found.push(most); }
  return [...new Set(found)];
}

export function readReceipt(lines: readonly string[]): Receipt {
  const kept = lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const shop = kept.slice(0, 6).find((l) => /[a-z]{3}/i.test(l) && !/^(receipt|invoice|tax invoice|order|thank|welcome|date|bill to|page)\b/i.test(l) && !/@|www\.|https?:/.test(l)) ?? '';
  return { shop: shop.slice(0, 60), days: daysIn(kept), totals: totalsIn(kept), words: kept.join(' ') };
}

/** "HILLTOP HARDWARE" as a name reads: "Hilltop Hardware". */
export const shopName = (shop: string): string =>
  shop === shop.toUpperCase() ? shop.toLowerCase().replace(/(^|[\s&/-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase()) : shop;

const between = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** How many days after the receipt the payment was booked, over the ways its date can be read; null when it has none or is too far off. */
function daysAfter(r: Receipt, date: string): number | null {
  const near = r.days.map((d) => between(d, date)).filter((n) => n >= -1 && n <= 7);
  return near.length ? near.reduce((a, b) => (Math.abs(a) <= Math.abs(b) ? a : b)) : null;
}

/** Whether the receipt names the payment's payee: its first word that says something is on it. */
function sameShop(r: Receipt, payee: string): boolean {
  const squash = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  const first = payeeKeyOf(payee).split(' ').filter((w) => w.length > 2);
  if (!first.length) return false;
  const words = new Set(r.words.toLowerCase().split(/[^a-z0-9']+/));
  return words.has(first[0]!) || squash(r.shop).includes(squash(first.slice(0, 2).join('')));
}

export interface Found {
  txn: Txn;
  shop: boolean;
  /** Days from the receipt to the payment, or null when the dates don't say. */
  after: number | null;
}

/**
 * The payment a receipt is for. `one` when there is a single best fit; otherwise the few it could be, best first (none
 * when nothing has that amount). The amount must be the same to the cent, and the shop or the day must agree too.
 */
export function paymentFor(r: Receipt, txns: readonly Txn[]): { one: Found | null; maybe: Found[] } {
  const rank = (f: Found) => (f.shop ? 100 : 0) + (f.after === null ? 0 : 50 - Math.abs(f.after)) - r.totals.indexOf(-f.txn.amount) * 10;
  const fits = txns
    .filter((t) => t.amount < 0 && !t.receipt && r.totals.includes(-t.amount))
    .map((txn): Found => ({ txn, shop: sameShop(r, txn.payee), after: daysAfter(r, txn.date) }))
    // A receipt that gives its day rules out a payment far from it, however well the rest fits.
    .filter((f) => (r.days.length ? f.after !== null : true))
    .sort((a, b) => rank(b) - rank(a) || b.txn.date.localeCompare(a.txn.date));
  const [best, next] = fits;
  const sure = best && (best.shop || best.after !== null) && (!next || rank(best) > rank(next));
  return { one: sure ? best : null, maybe: sure ? [] : fits.slice(0, 4) };
}

/** Why it is that payment, in words: "Same shop, same day". */
export function whyWords(f: Found): string {
  const when = f.after === null ? '' : f.after === 0 ? 'same day' : f.after < 0 ? 'the day before' : f.after === 1 ? 'a day later' : `${f.after} days later`;
  const text = [f.shop ? 'same shop' : '', when, 'same amount'].filter(Boolean).slice(0, 3).join(', ');
  return text[0]!.toUpperCase() + text.slice(1);
}

/** What a shop sells, from the words in its own name, for one no rule knows yet. The person sees it and can change it. */
const SELLS: readonly (readonly [string, RegExp])[] = [
  ['eating-out', /\b(cafe|café|coffee|restaurant|kitchen|bistro|grill|pizzeria|pizza|bakery|diner|sushi|taqueria|tavern|pub)\b/i],
  ['groceries', /\b(grocer(y|ies|s)?|supermarket|food market|greengrocer)\b/i],
  ['health', /\b(pharmacy|chemist|clinic|dental|dentist|optician|hospital)\b/i],
  ['transport', /\b(petrol|gas station|fuel|parking|taxi|garage)\b/i],
  ['fun', /\b(cinema|theatre|theater|museum)\b/i],
  ['travel', /\b(hotel|hostel|inn)\b/i],
  ['shopping', /\b(hardware|books?|bookshop|bookstore|clothing|shoes|furniture|electronics|garden cent(er|re)|florist|toys?)\b/i],
];
export function sells(r: Pick<Receipt, 'shop'>, payee: string, known: ReadonlySet<string>): string {
  return SELLS.find(([id, re]) => known.has(id) && (re.test(r.shop) || re.test(payee)))?.[0] ?? '';
}
