/**
 * Typing at the prompt, as fish and Warp help: Tab completes a file or folder name, the rest of a command run before
 * shows faintly ahead of what is typed (→ takes it), and Ctrl+R finds an earlier command by any part of it.
 */

/** The word the cursor is at the end of: where it starts, and what it is without a quote that opened it. */
export function wordAt(line: string, cursor: number): { start: number; word: string; quoted: boolean } {
  const before = line.slice(0, cursor);
  let start = 0, quote: string | null = null;
  for (let i = 0; i < before.length; i++) {
    const ch = before[i]!;
    if (quote) { if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (/\s/.test(ch)) start = i + 1;
  }
  const raw = before.slice(start);
  const quoted = raw.startsWith('"') || raw.startsWith("'");
  return { start, word: quoted ? raw.slice(1).replace(/["']$/, '') : raw, quoted };
}

/** The longest start all the names share, ignoring case where they differ only in it (the first's spelling wins). */
export function commonStart(names: readonly string[]): string {
  if (names.length === 0) return '';
  let n = names[0]!.length;
  for (const name of names.slice(1)) {
    let i = 0;
    while (i < n && i < name.length && name[i]!.toLowerCase() === names[0]![i]!.toLowerCase()) i++;
    n = i;
  }
  return names[0]!.slice(0, n);
}

/**
 * The line with the word at the cursor completed to `name`, the path before its last `/` kept as typed. A name with
 * a space is quoted; a whole file name is followed by a space, a folder (ending in `/`) or a shared start by nothing.
 */
export function completeLine(line: string, cursor: number, name: string, whole: boolean): { line: string; cursor: number } {
  const { start, word, quoted } = wordAt(line, cursor);
  const cut = Math.max(word.lastIndexOf('/'), word.lastIndexOf('\\'));
  const path = (cut >= 0 ? word.slice(0, cut + 1) : '') + name;
  const needsQuote = quoted || /\s/.test(path);
  const folder = path.endsWith('/');
  const text = needsQuote ? `"${path}${whole && !folder ? '"' : ''}` : path;
  const end = whole && !folder ? `${text} ` : text;
  const after = line.slice(cursor);
  return { line: line.slice(0, start) + end + after, cursor: start + end.length };
}

/** The rest of the latest earlier command that starts with what is typed, or '' (nothing typed shows nothing). */
export function suggestion(history: readonly string[], line: string): string {
  if (!line.trim()) return '';
  const hit = history.find((h) => h.startsWith(line) && h.length > line.length);
  return hit ? hit.slice(line.length) : '';
}

/** Earlier commands holding `query` (any case), newest first, at most `max`. */
export function searchHistory(history: readonly string[], query: string, max = 8): string[] {
  const q = query.trim().toLowerCase();
  return history.filter((h) => !q || h.toLowerCase().includes(q)).slice(0, max);
}

/** Where `query` is found in `text` (any case): each match's start, at most `max`. */
export function findAll(text: string, query: string, max = 1000): number[] {
  const out: number[] = [];
  if (!query) return out;
  const t = text.toLowerCase(), q = query.toLowerCase();
  for (let i = t.indexOf(q); i >= 0 && out.length < max; i = t.indexOf(q, i + q.length)) out.push(i);
  return out;
}
