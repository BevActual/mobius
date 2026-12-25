import { describe, expect, it } from 'vitest';
import { foldRows, lineCounts, turnCodeFiles } from './code-turn-review';
import { lineDiff } from './code-view';

describe('turnCodeFiles', () => {
  it('keeps one project’s files, inside the project, once each, leaving out kept ones', () => {
    const files = ['notes/a.md', 'code/app/src/a.ts', 'code/other/x.ts', 'code\\app\\src\\b.ts', 'code/app/src/a.ts', 'code/app/done.ts'];
    expect(turnCodeFiles(files, 'app', (f) => f.endsWith('done.ts'))).toEqual(['src/a.ts', 'src/b.ts']);
  });
});

describe('foldRows', () => {
  const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n');
  const after = before.replace('line 10', 'line ten');
  const rows = lineDiff(before, after);
  it('counts added and removed lines', () => {
    expect(lineCounts(rows)).toEqual({ added: 1, removed: 1 });
  });
  it('shows a change with lines around it and folds the rest', () => {
    const folded = foldRows(rows, 2);
    expect(folded[0]).toEqual({ hidden: 7 });
    expect(folded.filter((f) => 'row' in f)).toHaveLength(6);
    expect(folded[folded.length - 1]).toEqual({ hidden: 8 });
  });
  it('folds nothing when everything is near a change', () => {
    expect(foldRows(lineDiff('a\nb', 'a\nc'), 3).every((f) => 'row' in f)).toBe(true);
  });
});
