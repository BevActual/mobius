/**
 * Formatting while writing mail: the marks go in the text as Markdown (**bold**, *italic*, [text](address),
 * "- " and "1. " lists), and the host sends an HTML part beside the plain text when there are any
 * (crates/mobius-host/src/mail/rich.rs). Each change answers the new text and what to select in it.
 */
export interface Edit { text: string; start: number; end: number }

/** Bold (`**`) or italic (`*`): around the selection, or taken off when it already has them. */
export function toggleMark(text: string, start: number, end: number, mark: '**' | '*'): Edit {
  const m = mark.length;
  const before = text.slice(Math.max(0, start - m), start);
  const after = text.slice(end, end + m);
  // `*` inside `**` is not italic: look for the mark with no more stars next to it.
  const lone = (i: number) => mark === '**' || (text[i] !== '*');
  if (before === mark && after === mark && lone(start - m - 1) && lone(end + m)) {
    return { text: text.slice(0, start - m) + text.slice(start, end) + text.slice(end + m), start: start - m, end: end - m };
  }
  const inner = text.slice(start, end);
  if (inner.length > 2 * m && inner.startsWith(mark) && inner.endsWith(mark)) {
    return { text: text.slice(0, start) + inner.slice(m, -m) + text.slice(end), start, end: end - 2 * m };
  }
  return { text: text.slice(0, start) + mark + inner + mark + text.slice(end), start: start + m, end: end + m };
}

/** A link: the selection becomes its text; the address is selected to type over (or is the selection, if it is one). */
export function makeLink(text: string, start: number, end: number): Edit {
  const chosen = text.slice(start, end);
  if (/^(https?:\/\/|mailto:)\S+$/i.test(chosen)) {
    const out = `[${chosen}](${chosen})`;
    return { text: text.slice(0, start) + out + text.slice(end), start: start + 1, end: start + 1 + chosen.length };
  }
  const label = chosen || 'link';
  const out = `[${label}](https://)`;
  const at = start + label.length + 3;
  return { text: text.slice(0, start) + out + text.slice(end), start: at, end: at + 'https://'.length };
}

const BULLET = /^(\s*)[-*] /;
const NUMBER = /^(\s*)\d+[.)] /;

/** The lines the selection touches become a list ("- " or "1. "), or stop being one when they all already are. */
export function toggleList(text: string, start: number, end: number, numbered: boolean): Edit {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const stop = text.indexOf('\n', Math.max(start, end - (end > start && text[end - 1] === '\n' ? 1 : 0)));
  const to = stop < 0 ? text.length : stop;
  const lines = text.slice(from, to).split('\n');
  const is = numbered ? NUMBER : BULLET;
  const all = lines.every((l) => is.test(l) || !l.trim());
  let n = 0;
  const next = lines.map((l) => {
    if (!l.trim()) return l;
    const bare = l.replace(BULLET, '$1').replace(NUMBER, '$1');
    if (all) return bare;
    n += 1;
    return (numbered ? `${n}. ` : '- ') + bare;
  }).join('\n');
  return { text: text.slice(0, from) + next + text.slice(to), start: from, end: from + next.length };
}

/** Whether the text has marks that send it formatted (shown under the message as a note). */
export function hasFormatting(text: string): boolean {
  return /\*\*[^*\n]+\*\*|(^|[^*\w])\*[^*\s][^*\n]*\*(?!\*)|\[[^\]\n]+\]\((https?:|mailto:)[^)\s]+\)|^\s*(?:[-*]|\d+[.)]) \S/m.test(text);
}
