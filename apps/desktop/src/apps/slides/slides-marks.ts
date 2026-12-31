/**
 * Bold and italic words in a slide's text, written as Markdown marks: `**bold**` and `*italic*`. The editor's fields
 * keep the marks as typed (Ctrl+B and Ctrl+I put them round the chosen words); the slide, the navigator and Play show
 * the words in bold or italic; PowerPoint gets runs with `b="1"` and `i="1"` (`crates/mobius-workspace/src/pptx.rs`
 * reads and writes the marks by the same rules).
 *
 * A mark opens only before a letter that is not a space and closes only after one, and a mark left open at the end is
 * just the star itself, so `2 * 3` stays as it is.
 */

export interface WordRun { text: string; bold: boolean; italic: boolean }

const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);

/** The words as runs, each bold or italic or plain, with the marks taken out. */
export function wordRuns(text: string): WordRun[] {
  type Piece = { text: string; mark?: 'b' | 'i'; open?: boolean };
  const pieces: Piece[] = [];
  const open: { b: number | null; i: number | null } = { b: null, i: null };
  let at = 0;
  let plain = '';
  const flush = () => { if (plain) pieces.push({ text: plain }); plain = ''; };
  while (at < text.length) {
    if (text[at] !== '*') { plain += text[at]; at += 1; continue; }
    const mark = text.startsWith('**', at) ? 'b' : 'i';
    const len = mark === 'b' ? 2 : 1;
    const before = text[at - 1];
    const after = text[at + len];
    if (open[mark] !== null && !isSpace(before)) {
      flush();
      pieces.push({ text: text.slice(at, at + len), mark, open: false });
      open[mark] = null;
    } else if (open[mark] === null && !isSpace(after)) {
      flush();
      open[mark] = pieces.length;
      pieces.push({ text: text.slice(at, at + len), mark, open: true });
    } else {
      plain += text.slice(at, at + len);
    }
    at += len;
  }
  flush();
  // A mark still open at the end is only its stars.
  for (const left of [open.b, open.i]) if (left !== null) delete pieces[left]!.mark;
  const runs: WordRun[] = [];
  let bold = false;
  let italic = false;
  for (const p of pieces) {
    if (p.mark === 'b') { bold = !!p.open; continue; }
    if (p.mark === 'i') { italic = !!p.open; continue; }
    const last = runs[runs.length - 1];
    if (last && last.bold === bold && last.italic === italic) last.text += p.text;
    else runs.push({ text: p.text, bold, italic });
  }
  return runs;
}

/** The words with no marks: what a slide says, read aloud or in a list. */
export function plainWords(text: string): string {
  return wordRuns(text).map((r) => r.text).join('');
}

/**
 * Ctrl+B or Ctrl+I in a field: the chosen words get the mark round them, or lose it when they already have it. With
 * nothing chosen, the pair goes in at the caret with the caret between them.
 */
export function toggleMark(value: string, start: number, end: number, mark: '**' | '*'): { value: string; start: number; end: number } {
  const n = mark.length;
  const chosen = value.slice(start, end);
  // Already marked just outside the choice (and not the other mark's half): take the marks off.
  const outside = value.slice(start - n, start) === mark && value.slice(end, end + n) === mark
    && (mark === '**' || (value[start - n - 1] !== '*' && value[end + n] !== '*'));
  if (outside) return { value: value.slice(0, start - n) + chosen + value.slice(end + n), start: start - n, end: end - n };
  // Words and their surrounding spaces: the marks go round the words only.
  const lead = chosen.length - chosen.trimStart().length;
  const trail = chosen.length - chosen.trimEnd().length;
  const [a, b] = chosen.trim() ? [start + lead, end - trail] : [start, end];
  return { value: value.slice(0, a) + mark + value.slice(a, b) + mark + value.slice(b), start: a + n, end: b + n };
}

/** Every word is bold. */
export const allBold = (text: string): boolean => {
  const said = text.split('\n').flatMap(wordRuns).filter((r) => r.text.trim());
  return said.length > 0 && said.every((r) => r.bold);
};

/** All of it bold, or none of it when it all is already; what is italic stays so. A line at a time, as PowerPoint gets it. */
export function boldAll(text: string): string {
  const mark = allBold(text) ? '' : '**';
  return text.split('\n').map((line) => {
    const said = wordRuns(line).map((r) => (r.italic ? `*${r.text}*` : r.text)).join('');
    const words = said.trim();
    return words && said.replace(words, () => `${mark}${words}${mark}`);
  }).join('\n');
}
