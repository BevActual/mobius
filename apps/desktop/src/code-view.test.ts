import { describe, expect, it } from 'vitest';
import { applyGroups, changeGroups, codeOutline, colourLines, definitionsIn, nameColumn, conflictParts, pairColours, settleConflict, gitMark, gitMarks, highlight, langOf, lineDiff, parentsOf, sideBySide, testLineKind, testsGlance } from './code-view';

const OLD = `import { Share } from './types'

export function splitTotal(total: number, people: number): Share[] {
  const cents = Math.round(total * 100)
  const each = cents / people
  return Array.from({ length: people }, () => Math.round(each) / 100)
}
`;
const NEW = `import { Share } from './types'

export function splitTotal(total: number, people: number): Share[] {
  const cents = Math.round(total * 100)
  const each = Math.floor(cents / people)
  const extra = cents - each * people
  return Array.from({ length: people }, (_, i) => (each + (i < extra ? 1 : 0)) / 100)
}
`;

describe('code', () => {
  it('knows a file by its name', () => {
    expect(langOf('src/budget.ts')).toBe('ts');
    expect(langOf('main.rs')).toBe('rust');
    expect(langOf('README')).toBe('plain');
    expect(parentsOf('src/lib/a.ts')).toEqual(['src', 'src/lib']);
  });

  it('colours keywords, types, calls, strings, numbers and comments', () => {
    expect(highlight("export function splitTotal(total: number) { // why", 'ts')).toEqual([
      { t: 'export', k: 'kw' }, { t: ' ', k: 'plain' }, { t: 'function', k: 'kw' }, { t: ' ', k: 'plain' }, { t: 'splitTotal', k: 'fn' },
      { t: '(total: ', k: 'plain' }, { t: 'number', k: 'type' }, { t: ') { ', k: 'plain' }, { t: '// why', k: 'com' },
    ]);
    expect(highlight("x = 'a # b' # c", 'py').map((t) => t.k)).toEqual(['plain', 'str', 'plain', 'com']);
    expect(highlight('let n = 100_000;', 'rust').find((t) => t.k === 'num')?.t).toBe('100_000');
    expect(highlight('v2 = 3', 'ts').filter((t) => t.k === 'num').map((t) => t.t)).toEqual(['3']);
  });

  it('shows what changed line by line, and keeps or puts back each change', () => {
    const rows = lineDiff(OLD, NEW);
    expect(rows.filter((r) => r.kind === 'del').map((r) => r.text.trim())).toEqual(['const each = cents / people', 'return Array.from({ length: people }, () => Math.round(each) / 100)']);
    expect(rows.filter((r) => r.kind === 'add')).toHaveLength(3);
    expect(rows[rows.length - 1]).toEqual({ kind: 'same', text: '}', n: 8 });
    expect(changeGroups(rows)).toEqual([[4, 8]]);
    expect(applyGroups(rows, new Set([0]), true)).toBe(NEW);
    expect(applyGroups(rows, new Set(), true)).toBe(OLD);
    const two = lineDiff('a\nb\nc\nd\n', 'A\nb\nc\nD\n');
    expect(changeGroups(two)).toHaveLength(2);
    expect(applyGroups(two, new Set([1]), true)).toBe('a\nb\nc\nD\n');
    expect(lineDiff('', 'x\n')).toEqual([{ kind: 'add', text: 'x', n: 1 }]);
  });

  it('reads test output as passed or failed', () => {
    expect(testLineKind('  ✓ splits 5420 across 7')).toBe('pass');
    expect(testLineKind(' ✕ shares always add back to the total')).toBe('fail');
    expect(testLineKind('test result: ok. 3 passed; 0 failed')).toBe('pass');
    expect(testLineKind('Tests  1 failed | 1 passed (2)')).toBe('fail');
    expect(testLineKind('running 3 tests')).toBe('plain');
  });
});

describe('git marks', () => {
  it('reads porcelain status letters as Xcode marks them', () => {
    expect(gitMark('M').letter).toBe('M');
    expect(gitMark('MM').letter).toBe('M');
    expect(gitMark('AM').letter).toBe('A');
    expect(gitMark('D').letter).toBe('D');
    expect(gitMark('R').letter).toBe('R');
    expect(gitMark('??')).toEqual({ letter: '?', label: 'Not tracked by git yet' });
    expect(gitMark('UU').letter).toBe('C');
  });
  it('marks a renamed file under its new name', () => {
    const marks = gitMarks([{ status: 'R', path: 'src/old.js -> src/new.js' }, { status: '??', path: 'notes.txt' }]);
    expect([...marks.keys()]).toEqual(['src/new.js', 'notes.txt']);
  });
});

describe('Code in Glance', () => {
  it('shows nothing when the tests passed or never ran', () => {
    expect(testsGlance(null, 'npm test')).toBeNull();
    expect(testsGlance({ passed: true, output: 'ok', seconds: 1, timedOut: false }, 'npm test')).toBeNull();
    expect(testsGlance({ passed: false, output: 'x\nStopped.', seconds: 1, timedOut: false, stopped: true }, 'npm test')).toBeNull();
  });
  it('leads with the line that says what failed, then the command and the time', () => {
    const facts = testsGlance({ passed: false, output: 'running 3 tests\n  ✓ adds\n  ✗ total: expected 30, received 29\n2 passed, 1 failed', seconds: 1.23, timedOut: false }, 'npm test');
    expect(facts).toEqual([{ label: 'Failed', value: '✗ total: expected 30, received 29' }, { label: 'Command', value: 'npm test' }, { label: 'Took', value: '1.2 s' }]);
  });
  it('names the failing test from node --test, in TAP or spec form', () => {
    const tap = 'TAP version 13\n# Subtest: voltage\nok 1 - voltage\n# Subtest: pack temperature\nnot ok 2 - pack temperature\n  ---\n  failureType: \'testCodeFailure\'\n  error: |-\n    Expected values to be strictly equal:\n# fail 1';
    expect(testsGlance({ passed: false, output: tap, seconds: 0.4, timedOut: false }, 'npm test')?.[0]).toEqual({ label: 'Failed', value: 'pack temperature fails' });
    const spec = '✔ voltage (0.8ms)\n✖ pack temperature (2.1ms)\n  AssertionError [ERR_AssERTION]: Expected values to be strictly equal:\nℹ fail 1\n✖ failing tests:';
    expect(testsGlance({ passed: false, output: spec, seconds: 0.4, timedOut: false }, 'npm test')?.[0]).toEqual({ label: 'Failed', value: 'pack temperature fails' });
  });
  it('says a run that ran out of time took too long', () => {
    expect(testsGlance({ passed: false, output: '', seconds: 120, timedOut: true }, 'cargo test')?.[0]).toEqual({ label: 'Failed', value: 'Took too long' });
  });
});

describe('codeOutline', () => {
  it('lists TypeScript functions, classes and types with their lines', () => {
    const src = ['import x from "y";', 'export function add(a: number) {', '  return a;', '}', 'export const run = async (n: number) => n;', 'class Box {', '  // function nope() {}', '}', 'export type Id = string;', 'interface Shape {}'].join('\n');
    expect(codeOutline(src, 'ts').map((e) => [e.name, e.kind, e.line])).toEqual([
      ['add', 'function', 2], ['run', 'function', 5], ['Box', 'class', 6], ['Id', 'type', 9], ['Shape', 'interface', 10],
    ]);
  });
  it('nests Python methods under their class', () => {
    const out = codeOutline('class A:\n    def go(self):\n        pass\ndef main():\n    pass', 'py');
    expect(out.map((e) => [e.name, e.depth])).toEqual([['A', 0], ['go', 1], ['main', 0]]);
  });
  it('reads Markdown headings, not ones inside code fences', () => {
    const out = codeOutline('# Title\n```\n# not a heading\n```\n## Part', 'md');
    expect(out.map((e) => [e.name, e.depth, e.line])).toEqual([['Title', 0, 1], ['Part', 1, 5]]);
  });
  it('gives nothing for files it cannot read', () => {
    expect(codeOutline('{"a": 1}', 'json')).toEqual([]);
  });
});

describe('change marks against the last commit', () => {
  it('marks added, changed and deleted lines where they are now', async () => {
    const { changeMarks } = await import('./code-view');
    const before = 'a\nb\nc\nd\ne\n';
    const after = 'a\nB\nc\nnew\nd\n';
    expect(changeMarks(lineDiff(before, after))).toEqual([
      { kind: 'change', first: 1, last: 1, removed: ['b'] },
      { kind: 'add', first: 3, last: 3, removed: [] },
      { kind: 'delete', first: 4, last: 4, removed: ['e'], atEnd: true },
    ]);
    expect(changeMarks(lineDiff('a\nb\nc\n', 'a\nc\n'))).toEqual([{ kind: 'delete', first: 1, last: 1, removed: ['b'] }]);
  });
});

describe('sideBySide', () => {
  it('faces old lines with the new ones that replace them, with gaps and both sides numbered', () => {
    const rows = sideBySide(lineDiff('a\nb\nc\nd\n', 'a\nB\nB2\nc\n'));
    expect(rows.map((r) => [r.left ? `${r.left.n}:${r.left.text}` : '', r.right ? `${r.right.n}:${r.right.text}` : '', r.changed, r.starts ?? null])).toEqual([
      ['1:a', '1:a', false, null],
      ['2:b', '2:B', true, 0],
      ['', '3:B2', true, null],
      ['3:c', '4:c', false, null],
      ['4:d', '', true, 1],
    ]);
    expect(changeGroups(lineDiff('a\nb\nc\nd\n', 'a\nB\nB2\nc\n'))).toHaveLength(2);
  });
});

describe('conflicts', () => {
  const FILE = 'a\n<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> other\nb\n<<<<<<< HEAD\nx\n||||||| base\nw\n=======\ny\n>>>>>>> other\n';
  it('splits a file at git\'s markers, with diff3 bases, and finds none in a plain file', () => {
    const parts = conflictParts(FILE)!;
    expect(parts.map((p) => p.kind)).toEqual(['text', 'conflict', 'text', 'conflict', 'text']);
    expect(parts[1]).toEqual({ kind: 'conflict', ours: ['mine'], theirs: ['theirs'], base: null, oursName: 'HEAD', theirsName: 'other' });
    expect(parts[3]).toMatchObject({ ours: ['x'], theirs: ['y'], base: ['w'] });
    expect(conflictParts('a\n=======\nb\n')).toBeNull();
    expect(conflictParts('<<<<<<< HEAD\nno end\n')).toBeNull();
  });
  it('settles one conflict and leaves the others as git wrote them', () => {
    const parts = conflictParts(FILE)!;
    expect(settleConflict(parts, 0, 'theirs')).toBe('a\ntheirs\nb\n<<<<<<< HEAD\nx\n|||||||\nw\n=======\ny\n>>>>>>> other\n');
    const both = settleConflict(conflictParts(settleConflict(parts, 0, 'ours'))!, 0, 'both');
    expect(both).toBe('a\nmine\nb\nx\ny\n');
    expect(conflictParts(both)).toBeNull();
  });
});

describe('pairColours', () => {
  it('colours brackets by depth across lines, leaving strings, comments and a stray closer alone', () => {
    const lines = colourLines(['f(a[0], { b: "(" })', '  g()', ')', '} // )'], 'ts');
    const brackets = pairColours(lines).map((toks) => toks.filter((t) => t.k.startsWith('b')).map((t) => `${t.t}${t.k}`).join(' '));
    expect(brackets).toEqual(['(b1 [b2 ]b2 {b2 }b2 )b1', '(b1 )b1', '', '']);
    const deep = pairColours(colourLines(['(((()))'], 'ts'))[0]!.filter((t) => t.k !== 'plain' && t.k !== 'fn').map((t) => t.k);
    expect(deep).toEqual(['b1', 'b2', 'b3', 'b1', 'b1', 'b3', 'b2']);
  });
});

describe('definitionsIn and nameColumn', () => {
  it('finds the definitions to count uses of, and where each name starts', () => {
    const text = 'export function splitTotal(total) {}\nconst add = (a, b) => a + b\nclass Box {}\n';
    expect(definitionsIn(text, 'ts').map((d) => [d.name, d.line])).toEqual([['splitTotal', 0], ['add', 1], ['Box', 2]]);
    expect(nameColumn('export function splitTotal(total) {}', 'splitTotal')).toBe(16);
    expect(nameColumn('const $el = 1', '$el')).toBe(6);
    expect(nameColumn('const totals = total', 'total')).toBe(15);
    expect(definitionsIn('# Title', 'md')).toEqual([]);
  });
});
