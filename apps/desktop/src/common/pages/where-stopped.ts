import type { Node } from '@tiptap/pm/model';

/**
 * Where the person stopped in a thing, in a few words, for its card on the Desk (Carry on): "Pricing: … a flat fee for
 * the first". Kept per device over a restart, by the thing's file ("docs/Work/Plan.md"). It is opened at that place by
 * its own app (doc-places.ts); this is only what is said of it.
 */
const KEPT = 'mobius.stops';
const MOST = 100;
/** What is said, and the part of the thing its card's picture shows: a page's heading, a deck's slide (from 0). */
export interface Stop { words: string; part?: string }
const all = (): Array<[string, string, string?]> => {
  try {
    const v = JSON.parse(window.localStorage.getItem(KEPT) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((e): e is [string, string, string?] => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string') : [];
  } catch { return []; }
};

/** Nothing (at its start, as a thing opens the first time) takes away what was said. */
export function keepStop(file: string, stop: Stop | string | null): void {
  const { words, part } = typeof stop === 'string' ? { words: stop, part: undefined } : stop ?? { words: '', part: undefined };
  const was = all(), at = was.find(([f]) => f === file);
  if ((at?.[1] ?? '') === words && at?.[2] === part) return;
  try { window.localStorage.setItem(KEPT, JSON.stringify([...was.filter(([f]) => f !== file), ...(words ? [part === undefined ? [file, words] : [file, words, part]] : [])].slice(-MOST))); } catch { /* Not said. */ }
}
export function stopOf(file: string | null): Stop | null {
  const at = file ? all().find(([f]) => f === file) : undefined;
  return at ? { words: at[1], ...(typeof at[2] === 'string' ? { part: at[2] } : {}) } : null;
}

const WORDS = 7;
/** The last few words before the cursor, with … where more come before them. */
const tail = (text: string): string => {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean), last = words.slice(-WORDS).join(' ').slice(-60);
  return words.length > WORDS ? `… ${last}` : last;
};

/** The place `at` in a page: the heading it is under, and with `writing` the words just before it. Null at the page's start. */
export function stopIn(doc: Node, at: number, writing: boolean): Stop | null {
  const $at = doc.resolve(Math.max(0, Math.min(at, doc.content.size)));
  const block = $at.depth ? $at.index(0) : Math.min($at.index(0), doc.childCount - 1);
  // The first block is the page's own name, which its card already says.
  if (block <= 0) return null;
  let heading = '';
  for (let i = block; i > 0 && !heading; i--) { const node = doc.child(i); if (node.type.name === 'heading') heading = node.textContent.trim(); }
  const inHeading = doc.child(block).type.name === 'heading';
  const words = writing && !inHeading && $at.parent.isTextblock ? tail($at.parent.textBetween(0, $at.parentOffset, ' ', ' ')) : '';
  const said = [heading.slice(0, 60), words].filter(Boolean).join(': ');
  return said ? { words: said, ...(heading ? { part: heading } : {}) } : null;
}
