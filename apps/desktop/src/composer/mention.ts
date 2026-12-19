import type { ContextItem } from '@mobius/shared';

/**
 * "@" in Mobius's box: in Code, an @ followed by part of a file's name lists the project's files (and what else the
 * app offers, such as the terminal's output); picking one takes the @word out of the box and attaches it as a chip,
 * so Mobius reads it with the message.
 */

/** Rows shown at once. */
export const MENTION_MAX = 8;

/** Something "@" can attach: its row, and how to read it when picked (null when it can't be read). */
export interface Mention {
  key: string;
  label: string;
  detail?: string;
  pick: () => Promise<ContextItem | null>;
}

/** The @word being typed at the caret: its start (the @) and what follows it; null when the caret is not in one. */
export function mentionQuery(draft: string, caret: number): { at: number; query: string } | null {
  const before = draft.slice(0, caret);
  const m = /(^|\s)@([^\s@]*)$/.exec(before);
  if (!m) return null;
  // The caret must end the word: "@bud|get" is editing, not choosing.
  if (/^[^\s]/.test(draft.slice(caret))) return null;
  return { at: before.length - m[2]!.length - 1, query: m[2]!.toLowerCase() };
}

/** The box once a mention is picked: the @word taken out (one space kept between what was either side). */
export function withoutMention(draft: string, at: number, caret: number): { text: string; caret: number } {
  const left = draft.slice(0, at).replace(/[ \t]+$/, '');
  const right = draft.slice(caret).replace(/^[ \t]+/, '');
  const join = left && right ? ' ' : '';
  return { text: `${left}${join}${right}`, caret: left.length + join.length };
}

/**
 * Files that match what was typed: names that start with it first, then names that hold it, then paths that hold it;
 * shorter paths first within each.
 */
export function fileMatches(paths: readonly string[], query: string, max = MENTION_MAX): string[] {
  const q = query.toLowerCase();
  const name = (p: string) => (p.split('/').pop() ?? p).toLowerCase();
  const rank = (p: string): number => {
    if (!q) return 0;
    const n = name(p);
    if (n.startsWith(q)) return 0;
    if (n.includes(q)) return 1;
    if (p.toLowerCase().includes(q)) return 2;
    return -1;
  };
  return paths
    .map((p) => ({ p, r: rank(p) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.p.split('/').length - b.p.split('/').length || a.p.length - b.p.length || a.p.localeCompare(b.p))
    .slice(0, max)
    .map((x) => x.p);
}

/** What the app in front offers to "@" (Code: the open project's files and more); one at a time. */
type MentionSource = (query: string) => Mention[];
let source: MentionSource | null = null;

/** Offers mentions while the app is open; the function given back takes them away again. */
export function offerMentions(next: MentionSource): () => void {
  source = next;
  return () => { if (source === next) source = null; };
}

/** What "@query" lists now, or null when nothing offers mentions. */
export function mentionsFor(query: string): Mention[] | null {
  return source ? source(query) : null;
}
