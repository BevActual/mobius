import { isNotesFailure, type NumberFrom, type NumberAsked } from '@mobius/shared';

/**
 * Where a copied number is from, so that pasting it into a document lets it keep up (doc-from.ts). It stays in Mobius:
 * the clipboard gets the number alone, since what is pasted elsewhere says nothing of the person's files.
 */
const KEY = 'mobius.copied-number';
/** By then the clipboard more likely holds something else that only reads the same. */
const STILL_MS = 10 * 60_000;
interface Copied { text: string; from: NumberAsked; at: number }

/** Called as a cell or a printed number is copied; null for a copy of anything else. */
export function copiedNumber(text: string, from: NumberAsked | null): void {
  try {
    if (from && /\d/.test(text)) window.localStorage.setItem(KEY, JSON.stringify({ text: text.trim(), from, at: Date.now() } satisfies Copied));
    else window.localStorage.removeItem(KEY);
  } catch { /* Pasted as a plain number then. */ }
}

/** What a pasted text is, when it is the number copied last. `plain`: the clipboard's own words, which may be 9000 for $9,000. */
export function sourceOfPasted(plain: string): Copied | null {
  try {
    const got = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as Copied | null;
    const digits = (s: string) => s.replace(/[^\d.]/g, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
    return got && Date.now() - got.at < STILL_MS && plain.trim() && digits(got.text) !== '' && (got.text === plain.trim() || digits(got.text) === digits(plain)) ? got : null;
  } catch { return null; }
}

/** The link a document keeps: the cell with its row's and column's names, or the words printed before the number. */
export async function linkOf(from: NumberAsked): Promise<NumberFrom | null> {
  const got = await window.mobius.follow?.source(from).catch(() => null);
  return got && !isNotesFailure(got) ? got.from : null;
}

const NUMBER = /[-−]?[$€£¥]?\d(?:[\d,]*\d)?(?:\.\d+)?(?:e[-+]?\d+)?%?/gi;
/** The one number some chosen words are, in the line they stand in: where it starts there, in characters. */
export function numberChosen(line: string, from: number, to: number): { text: string; start: number } | null {
  const inside = [...line.matchAll(NUMBER)].filter((m) => m.index < to && m.index + m[0].length > from);
  const one = inside.length === 1 ? inside[0]! : null;
  // The whole number, and nothing beside it but spaces.
  if (!one || line.slice(from, to).trim() !== one[0]) return null;
  return { text: one[0], start: [...line.slice(0, one.index)].length };
}
