import { describe, expect, it } from 'vitest';
import { mergeFile, mergeText, holdsAll } from './text-merge';

describe('mergeText', () => {
  const base = '# Plan\n\nShip on Monday.\n\nCall the printer.\n';
  it('keeps both people’s changes in different places, and in one sentence', () => {
    expect(mergeText(base, base.replace('Plan', 'Plan mine'), base.replace('the printer', 'the big printer'))).toBe('# Plan mine\n\nShip on Monday.\n\nCall the big printer.\n');
    expect(mergeText('Ship on Monday.', 'Ship it on Monday.', 'Ship on Monday morning.')).toBe('Ship it on Monday morning.');
  });
  it('keeps both additions at one place, the one from elsewhere first', () => {
    expect(mergeText('A\n', 'A\nmine\n', 'A\ntheirs\n')).toBe('A\ntheirs\nmine\n');
    expect(mergeText('Go', 'Go now', 'Go home')).toBe('Go home now');
    expect(mergeText('', 'mine', 'theirs')).toBe('theirs mine');
  });
  it('takes one change made by both once, and asks when both changed the same words', () => {
    expect(mergeText('on Monday at 9', 'on Friday at 9', 'on Friday at 10')).toBe('on Friday at 10');
    expect(mergeText('on Monday', 'on Friday', 'on Tuesday')).toBeNull();
    expect(mergeText('one two three', 'one three', 'one TWO three')).toBeNull();
    // A space in what replaced the words is not the space there was.
    expect(mergeText('# Trip plan\n', '# Trip mine plan!\n', '# Journey\nfrom the agent\n')).toBeNull();
  });
  it('always holds every word either person added, whatever they did (or asks)', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    let merged = 0;
    for (let round = 0; round < 400; round++) {
      const words = Array.from({ length: 1 + rnd(8) }, (_, i) => `w${i}`);
      const change = (tag: string) => {
        const out = words.slice(), added: string[] = [];
        for (let k = 0; k <= rnd(2); k++) { const w = `${tag}${k}`; added.push(w); out.splice(rnd(out.length + 1), rnd(2), w); }
        return { text: out.join(rnd(2) ? ' ' : '\n'), out, added: added.filter((w) => out.includes(w)) };
      };
      const [a, b] = [change('a'), change('b')];
      const got = mergeText(words.join(' '), a.out.join(' '), b.out.join(' '));
      if (got === null) continue;
      merged++;
      for (const w of [...a.added, ...b.added]) expect(got.split(/\s+/)).toContain(w);
    }
    expect(merged).toBeGreaterThan(200);
  });
});

describe('mergeFile', () => {
  const board = (items: unknown[], more = {}) => JSON.stringify({ items, ...more }, null, 2) + '\n';
  const [s1, s2] = [{ id: 's1', x: 0, y: 0, text: 'Book the hall' }, { id: 's2', x: 5, y: 5, text: 'two' }];
  it('merges a board by its things: a move, a rewording, additions and a deletion', () => {
    const got = JSON.parse(mergeFile(board([s1, s2]), board([{ ...s1, x: 9 }, s2, { id: 's3a', text: 'mine' }]), board([{ ...s1, y: 7, text: 'Book the big hall' }, { id: 's3b', text: 'theirs' }]))!);
    expect(got.items.map((i: { id: string }) => i.id)).toEqual(['s1', 's3b', 's3a']);
    expect(got.items[0]).toEqual({ id: 's1', x: 9, y: 7, text: 'Book the big hall' });
  });
  it('keeps a thing taken away on one side and changed on the other', () => {
    expect(JSON.parse(mergeFile(board([s1, s2]), board([s2]), board([{ ...s1, x: 3 }, s2]))!).items).toHaveLength(2);
    expect(JSON.parse(mergeFile(board([s1, s2]), board([{ ...s1, x: 3 }, s2]), board([s2]))!).items).toHaveLength(2);
  });
  it('leaves a shape both moved where we put it, and asks about words both changed and plain lists', () => {
    expect(JSON.parse(mergeFile(board([s1]), board([{ ...s1, x: 1 }]), board([{ ...s1, x: 2 }]))!).items[0].x).toBe(1);
    expect(mergeFile(board([s1]), board([{ ...s1, text: 'Book a hall' }]), board([{ ...s1, text: 'Book no hall' }]))).toBeNull();
    expect(mergeFile(board([], { tags: ['a'] }), board([], { tags: ['a', 'b'] }), board([], { tags: ['a', 'c'] }))).toBeNull();
  });
  it('puts a deck together slide by slide where its words cannot tell', () => {
    const deck = (...names: string[]) => `${names.map((n) => `## ${n}`).join('\n\n---\n\n')}\n`;
    const all = deck('one', 'two', 'three', 'four');
    expect(mergeFile(all, deck('one', 'two', 'three'), deck('one', 'two', 'four'))).toBe(deck('one', 'two'));
    expect(mergeFile(all, deck('one', 'two', 'four'), deck('one', 'two', 'three'))).toBe(deck('one', 'two'));
    expect(mergeFile(all, deck('one', 'four'), deck('one', 'two', 'four', 'five'))).toBe(deck('one', 'four', 'five'));
    expect(mergeFile(all, deck('one', 'two', 'three'), deck('one', 'two', 'three'))).toBe(deck('one', 'two', 'three'));
    // One slide reworded here and there: only the person can say.
    expect(mergeFile(all, deck('one', 'mine', 'three', 'four'), deck('one', 'theirs', 'three', 'four'))).toBeNull();
    // Taken out there, reworded here.
    expect(mergeFile(all, deck('one', 'two', 'mine', 'four'), deck('one', 'two', 'four'))).toBeNull();
  });
  it('treats a page that only looks like JSON as text', () => {
    expect(mergeFile('[Plan](a)\n\nx\n', '[Plan](a) mine\n\nx\n', '[Plan](a)\n\nx y\n')).toBe('[Plan](a) mine\n\nx y\n');
  });
});

describe('holdsAll', () => {
  it('tells a text made from ours from one made before it', () => {
    const base = '# Plan\n\nFirst line.\n\nLast line.\n';
    // All written anew here, and added to there.
    expect(holdsAll(base, 'Mine.\n', 'Mine.\n\nAnd theirs.\n')).toBe(true);
    expect(holdsAll(base, 'Mine.\n', '# Plan\n\nFirst line, by them.\n\nLast line.\n')).toBe(false);
    expect(holdsAll(base, 'Mine.\n', base)).toBe(false);
    // A line of ours in the middle.
    const ours = '# Plan\n\nFirst line.\n\nMine here.\n\nLast line.\n';
    expect(holdsAll(base, ours, ours.replace('Last line', 'The end'))).toBe(true);
    expect(holdsAll(base, ours, base.replace('Last line', 'The end'))).toBe(false);
    expect(holdsAll(base, ours, ours.replace('Mine here', 'Mine'))).toBe(false);
    // Taken out here, and back again there.
    expect(holdsAll(base, '# Plan\n\nLast line.\n', base)).toBe(false);
    expect(holdsAll(base, '# Plan\n\nLast line.\n', '# The plan\n\nLast line.\n')).toBe(true);
  });
});

describe('a slide\'s box both changed', () => {
  const box = (words: string, more = '') => `## One\n\n<!-- box: {"kind":"text","x":10${words && `,"text":"${words}"`}} -->${more}\n`;
  it('keeps the words of both', () => {
    expect(mergeFile(box('Three days'), box('Three days, mine'), box('Theirs. Three days'))).toBe(box('Theirs. Three days, mine'));
  });
  it('is asked about when both gave an empty box its words, as only one of the two would be read', () => {
    expect(mergeFile(box(''), box('mine'), box('theirs'))).toBe(null);
  });
  it('is not asked about for a comment that could not be read before either', () => {
    const odd = '<!-- box: {no} -->\n\n';
    expect(mergeFile(odd + 'one two', odd + 'one two mine', odd + 'theirs one two')).toBe(odd + 'theirs one two mine');
  });
});
