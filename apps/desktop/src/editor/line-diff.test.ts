import { describe, expect, it } from 'vitest';
import { beforeOf, carryEdits, changeGroups, diffCounts, diffLines, undoGroup } from './line-diff';

describe('line diff', () => {
  it('marks added and removed lines and keeps the rest', () => {
    const lines = diffLines('# Plan\n- one\n- two\n', '# Plan\n- one\n- 2\n- three\n');
    expect(lines).toEqual([
      { kind: 'same', text: '# Plan' },
      { kind: 'same', text: '- one' },
      { kind: 'removed', text: '- two' },
      { kind: 'added', text: '- 2' },
      { kind: 'added', text: '- three' },
      { kind: 'same', text: '' },
    ]);
    expect(diffCounts(lines)).toEqual({ added: 2, removed: 1 });
  });
  it('shows lines added at the end as only those lines', () => {
    const lines = diffLines('# Plan\n\nCall the printer.\n', '# Plan\n\nCall the printer.\n\n- Order posters\n- Proof by Thursday\n');
    expect(diffCounts(lines)).toEqual({ added: 3, removed: 0 });
    expect(lines.filter((l) => l.kind === 'added').map((l) => l.text)).toEqual(['', '- Order posters', '- Proof by Thursday']);
  });
  it('treats a new page as all added', () => {
    expect(diffCounts(diffLines('', 'a\nb'))).toEqual({ added: 2, removed: 1 });
  });
});

describe('undoing one change', () => {
  const lines = diffLines('# Plan\n- one\n- two\n\nEnd\n', '# Plan\n- 1\n- two\n\nEnd\n- more\n');
  it('groups neighboring added and removed lines into one change', () => {
    expect(changeGroups(lines)).toEqual([null, 0, 0, null, null, null, 1, null]);
  });
  it('puts back only the chosen change', () => {
    expect(undoGroup(lines, 0)).toBe('# Plan\n- one\n- two\n\nEnd\n- more\n');
    expect(undoGroup(lines, 1)).toBe('# Plan\n- 1\n- two\n\nEnd\n');
  });
  it('compares Windows and plain line breaks alike, so a rewrite shows only the paragraph it changed', () => {
    const before = '# Brief\r\n\r\nA long first paragraph.\r\n\r\nThe rest stays.\r\n';
    const after = '# Brief\n\nShorter.\n\nThe rest stays.\n';
    const changed = diffLines(before, after).filter((l) => l.kind !== 'same');
    expect(changed).toEqual([{ kind: 'removed', text: 'A long first paragraph.' }, { kind: 'added', text: 'Shorter.' }]);
  });
});

describe('typing in a page that holds a change of Mobius’s', () => {
  const was = '# Trip\n\nPack light.\n\nBring a map.\n';
  const his = '# Trip\n\nPack one bag each.\n\nBring a map.\n';
  const lines = diffLines(was, his);
  const now = (l: ReturnType<typeof diffLines>) => l.filter((x) => x.kind !== 'removed').map((x) => x.text).join('\n');

  it('takes what is typed inside the change into it, and Discard still brings the old words back', () => {
    const typed = '# Trip\n\nPack one small bag each.\n\nBring a map.\n';
    const next = carryEdits(lines, typed);
    expect(now(next)).toBe(typed);
    expect(beforeOf(next)).toBe(was);
    expect(diffCounts(next)).toEqual({ added: 1, removed: 1 });
    expect(undoGroup(next, 0)).toBe(was);
  });
  it('leaves what is typed elsewhere out of the change, so Discard never takes it away', () => {
    const typed = '# Our trip\n\nPack one bag each.\n\nBring a map.\n\nAnd water.\n';
    const next = carryEdits(lines, typed);
    expect(now(next)).toBe(typed);
    expect(diffCounts(next)).toEqual({ added: 1, removed: 1 });
    expect(undoGroup(next, 0)).toBe('# Our trip\n\nPack light.\n\nBring a map.\n\nAnd water.\n');
  });
  it('keeps a paragraph split inside the change in it, and both edits at once in their places', () => {
    const typed = '# Our trip\n\nPack one bag.\n\nOne each.\n\nBring a map.\n';
    const next = carryEdits(lines, typed);
    expect(now(next)).toBe(typed);
    expect(undoGroup(next, 0)).toBe('# Our trip\n\nPack light.\n\nBring a map.\n');
  });
  it('keeps two changes apart', () => {
    const two = diffLines('a\n\nb\n\nc\n', 'A\n\nb\n\nC\n');
    const next = carryEdits(two, 'A1\n\nb2\n\nC\n');
    expect(undoGroup(next, 0)).toBe('a\n\nb2\n\nC\n');
    expect(undoGroup(next, 1)).toBe('A1\n\nb2\n\nc\n');
  });
  it('is no change once it is typed back, and nothing moves when nothing was typed', () => {
    expect(carryEdits(lines, was).every((l) => l.kind === 'same')).toBe(true);
    expect(carryEdits(lines, his)).toEqual(lines);
  });
  it('holds with words only added and only taken out', () => {
    const more = diffLines('a\n', 'a\n\nx\n\ny\n');
    expect(undoGroup(carryEdits(more, 'a\n\nx\n\nmid\n\ny!\n'), 0)).toBe('a\n');
    const less = diffLines('a\n\nx\n\nb\n', 'a\n\nb\n');
    expect(undoGroup(carryEdits(less, 'a\n\nb!\n'), 0)).toBe('a\n\nx\n\nb!\n');
  });
  it('always holds the page as it is now, whatever was typed', () => {
    let seed = 7;
    const pick = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
    const page = () => Array.from({ length: 1 + pick(7) }, () => 'abc'[pick(3)]).join('\n');
    for (let i = 0; i < 2000; i++) {
      const [a, b, c] = [page(), page(), page()];
      expect(now(carryEdits(diffLines(a!, b!), c!))).toBe(c);
    }
  });
});
