/** Which person a word in some text is, for pressing and holding a name (Peek.tsx). */
import type { Contact } from '@mobius/shared';

export type NameAt = { person: Contact; from: number; to: number };

const inWord = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

/** Every place `what` stands in `text` as whole words, holding `at`. */
function around(text: string, what: string, at: number): { from: number; to: number } | null {
  for (let i = text.indexOf(what); i >= 0 && i <= at; i = text.indexOf(what, i + 1)) {
    const to = i + what.length;
    if (at <= to && !inWord(text[i - 1]) && !inWord(text[to])) return { from: i, to };
  }
  return null;
}

/**
 * The person whose name is at `at` in `text`: a whole name or an address in any case, else a first name as it is
 * written on the card, when only one person has it. Two people called Sam are nobody: a wrong card is worse than none.
 */
export function nameAt(text: string, at: number, people: readonly Contact[]): NameAt | null {
  const low = text.toLowerCase();
  let best: NameAt | null = null;
  for (const person of people) {
    for (const what of [person.name, person.nickname ?? '', ...person.emails.map((e) => e.value)]) {
      const w = what.trim().toLowerCase();
      // Lower case can be longer than the text it is of, in a few languages: then the places would not be the same.
      if (w.length < 3 || low.length !== text.length) continue;
      const hit = around(low, w, at);
      if (hit && (!best || hit.to - hit.from > best.to - best.from)) best = { person, ...hit };
    }
  }
  if (best) return best;
  const firsts = new Map<string, Contact | null>();
  for (const person of people) {
    const words = person.name.trim().split(/\s+/);
    // "Dr Grace Lee": what they are called is the word after the title.
    const first = words.find((x) => !/^(?:dr|mr|mrs|ms|prof)\.?$/i.test(x)) ?? '';
    if (words.length > 1 && first.length > 1) firsts.set(first, firsts.has(first) ? null : person);
  }
  for (const [first, person] of firsts) {
    const hit = person && around(text, first, at);
    if (hit) return { person: person!, ...hit };
  }
  return null;
}
