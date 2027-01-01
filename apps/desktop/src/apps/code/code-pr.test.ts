import { describe, expect, it } from 'vitest';
import { parsePatch } from './code-pr';

describe('a pull request\'s patch', () => {
  it('reads each file\'s lines with their new line numbers', () => {
    const files = parsePatch('diff --git a/src/a.js b/src/a.js\nindex 1..2 100644\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1,3 +1,3 @@ function a()\n one\n-two\n+TWO\n three\ndiff --git a/new.md b/new.md\nnew file mode 100644\n--- /dev/null\n+++ b/new.md\n@@ -0,0 +1 @@\n+# New\n');
    expect(files.map((f) => [f.path, f.added, f.removed])).toEqual([['src/a.js', 1, 1], ['new.md', 1, 0]]);
    expect(files[0]!.lines).toEqual([
      { kind: 'hunk', text: 'function a()', n: null }, { kind: 'same', text: 'one', n: 1 }, { kind: 'del', text: 'two', n: null }, { kind: 'add', text: 'TWO', n: 2 }, { kind: 'same', text: 'three', n: 3 },
    ]);
  });
});
