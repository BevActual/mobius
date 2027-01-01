import type { CodeSearchQuery, CodeSearchResult } from '@mobius/shared';

/**
 * Code's Search panel: what a search asks for and how its results read. The search itself runs on this computer
 * (code_search.rs); `searchFiles` does the same over files in memory, for the browser preview and the tests.
 */

/** The query as a pattern, or why it is not one. */
export function patternOf(q: CodeSearchQuery): RegExp | string {
  if (!q.query) return 'Type what to find.';
  const body = q.regex ? q.query : q.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    return new RegExp(q.wholeWord ? `\\b(?:${body})\\b` : body, q.caseSensitive ? 'g' : 'gi');
  } catch {
    return 'That pattern does not read as a regular expression.';
  }
}

/** Every match in these files, as the core answers a search. */
export function searchFiles(files: Record<string, string>, q: CodeSearchQuery, limit = 2000): CodeSearchResult | { ok: false; message: string } {
  const re = patternOf(q);
  if (typeof re === 'string') return { ok: false, message: re };
  const out: CodeSearchResult = { files: [], count: 0, limited: false };
  for (const path of Object.keys(files).sort()) {
    if (q.include && !path.includes(q.include)) continue;
    const matches: CodeSearchResult['files'][number]['matches'] = [];
    files[path]!.split('\n').forEach((text, line) => {
      for (const m of text.matchAll(re)) {
        if (!m[0]) continue;
        if (out.count >= limit) { out.limited = true; return; }
        out.count += 1;
        matches.push({ line, start: m.index, end: m.index + m[0].length, text });
      }
    });
    if (matches.length) out.files.push({ path, matches });
  }
  return out;
}

/** A result line cut around its match, so the match shows even in a long line: before, the match, after. */
export function matchParts(text: string, start: number, end: number, room = 40): [string, string, string] {
  const from = Math.max(0, start - room);
  const before = (from > 0 ? '…' : '') + text.slice(from, start).trimStart();
  return [before, text.slice(start, end), text.slice(end, end + 200)];
}

/** "12 results in 3 files", or the reason there are none. */
export function resultsLine(found: CodeSearchResult): string {
  if (found.count === 0) return 'No results';
  const r = `${found.count}${found.limited ? '+' : ''} result${found.count === 1 ? '' : 's'}`;
  return `${r} in ${found.files.length} file${found.files.length === 1 ? '' : 's'}`;
}
