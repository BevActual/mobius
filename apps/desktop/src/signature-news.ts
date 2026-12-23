/**
 * A phone number under someone's name at the end of their email that is not on their card. Found on this computer
 * without asking Mobius. A wrong offer is worse than a missing one, so it has to stand after their own name.
 */
import type { Contact, ContactValue } from '@mobius/shared';

const digits = (s: string) => s.replace(/\D/g, '');
const NUMBER = /(?:\+|\(|\b)\d[\d ().\-/]{6,}\d/g;
const LABELS: [RegExp, string][] = [
  [/\b(?:mobile|mob|cell|cellphone|m|c)\b[.:\s]*$/i, 'cell'],
  [/\b(?:home|h)\b[.:\s]*$/i, 'home'],
  [/\b(?:phone|tel|telephone|office|direct|work|desk|t|p|o|d|w)\b[.:\s]*$/i, 'work'],
];

/** What they wrote themselves: the lines before the message they answer. */
function own(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const end = lines.findIndex((l) => /^\s*>/.test(l) || /^\s*On .{6,} wrote:\s*$/.test(l) || /^\s*-{3,}\s*(?:original|forwarded) message/i.test(l) || /^\s*_{10,}\s*$/.test(l) || /^\s*From: .+@/.test(l));
  return (end < 0 ? lines : lines.slice(0, end)).map((l) => l.trim()).filter(Boolean);
}

/** The same phone, however it is written: +44 7700 900123 and 07700 900123. */
const samePhone = (a: string, b: string) => { const x = digits(a), y = digits(b); return x === y || (Math.min(x.length, y.length) >= 9 && x.slice(-9) === y.slice(-9)); };

/** The first number in the signature of `text` that is not on the card, with what kind it is, or null. */
export function newNumber(text: string, card: Contact): ContactValue | null {
  const lines = own(text);
  const names = card.name.toLowerCase().split(/\s+/).filter((w) => w.length > 2 && !/^(?:dr|mrs?|ms|prof)\.?$/.test(w));
  // Their name by itself near the end, not in a greeting or a sentence.
  const from = Math.max(0, lines.length - 12);
  const at = lines.findIndex((l, i) => i >= from && l.length <= 60 && !/^(?:hi|hello|hey|dear)\b/i.test(l) && !/[?!]$/.test(l) && names.some((n) => l.toLowerCase().split(/[^\p{L}\p{N}'’-]+/u).includes(n)));
  if (at < 0) return null;
  for (const line of lines.slice(at)) {
    for (const hit of line.matchAll(NUMBER)) {
      const value = hit[0].trim();
      const before = line.slice(0, hit.index);
      const count = digits(value).length;
      const label = LABELS.find(([re]) => re.test(before))?.[1];
      // Digits alone could be an order or an account; a phone says so, or is written as one.
      if (count < 9 || count > 15 || /\bfax\b|\bf[.:]\s*$/i.test(before) || !(label || /^\+|[ ().-]/.test(value))) continue;
      if (/^\d{4}[-/.]\d{1,2}[-/.]\d/.test(value) || /(?:vat|reg|company|account|iban|order|invoice|no)\b[^,|]*$/i.test(before)) continue;
      if (card.phones.some((p) => samePhone(p.value, value))) return null;
      return { value, label: label ?? 'work' };
    }
  }
  return null;
}
