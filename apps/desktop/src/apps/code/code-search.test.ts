import { describe, expect, it } from 'vitest';
import { matchParts, patternOf, resultsLine, searchFiles } from './code-search';

const FILES = { 'src/a.ts': 'const total = 1;\nreturn total + Total;\n', 'src/b.js': '// total here\n' };

describe('code search', () => {
  it('finds text, whole words, case and patterns, in paths that match include', () => {
    const all = searchFiles(FILES, { query: 'total' });
    expect('files' in all && [all.count, all.files.map((f) => f.path)]).toEqual([4, ['src/a.ts', 'src/b.js']]);
    expect('files' in all && all.files[0]!.matches[1]).toEqual({ line: 1, start: 7, end: 12, text: 'return total + Total;' });
    const cased = searchFiles(FILES, { query: 'Total', caseSensitive: true });
    expect('count' in cased && cased.count).toBe(1);
    const only = searchFiles(FILES, { query: 'total', include: '.js' });
    expect('count' in only && only.count).toBe(1);
    const re = searchFiles(FILES, { query: 'to\\w+', regex: true, wholeWord: true });
    expect('count' in re && re.count).toBe(4);
    const cut = searchFiles(FILES, { query: 'total' }, 2);
    expect('count' in cut && [cut.count, cut.limited, resultsLine(cut)]).toEqual([2, true, '2+ results in 1 file']);
    expect(patternOf({ query: '(' , regex: true })).toBe('That pattern does not read as a regular expression.');
    expect(patternOf({ query: 'a.b' })).toEqual(/a\.b/gi);
  });
  it('cuts a long line around its match', () => {
    const line = `${'x'.repeat(100)}needle tail`;
    expect(matchParts(line, 100, 106)).toEqual([`…${'x'.repeat(40)}`, 'needle', ' tail']);
    expect(resultsLine({ files: [], count: 0, limited: false })).toBe('No results');
  });
});
