import { describe, expect, it } from 'vitest';
import { clearVotes, parseBoard, pasteItems, sectionOrder, vote, voteResults, writeBoard, type Board } from './board-format';

const read = (items: unknown[]): Board => { const p = parseBoard(JSON.stringify({ version: 1, items })); if ('error' in p) throw new Error(p.error); return p.board; };

describe('board votes', () => {
  it('reads and writes dots on stickies and shapes only, leaving none out of the file', () => {
    const b = read([
      { id: 's1', type: 'sticky', text: 'A', votes: 3 },
      { id: 's2', type: 'sticky', text: 'B', votes: -2 },
      { id: 't1', type: 'text', text: 'T', votes: 4 },
      { id: 'b1', type: 'shape', text: 'C', votes: 2.6 },
    ]);
    expect(b.items.map((x) => ('votes' in x ? x.votes : undefined))).toEqual([3, undefined, undefined, 3]);
    const text = writeBoard(b);
    expect(text).toContain('"votes":3');
    expect(text.split('\n').filter((l) => l.includes('votes')).length).toBe(2);
    expect(parseBoard(text)).toEqual({ board: b });
  });

  it('adds and takes away dots, lists the most voted first and clears them all', () => {
    const b = read([{ id: 's1', type: 'sticky', text: 'A' }, { id: 's2', type: 'sticky', text: 'B' }, { id: 't1', type: 'text', text: 'T' }]);
    vote(b, 's1', 1); vote(b, 's2', 1); vote(b, 's2', 1); vote(b, 't1', 1);
    expect(voteResults(b).map((x) => [x.id, x.votes])).toEqual([['s2', 2], ['s1', 1]]);
    vote(b, 's1', -1); vote(b, 's1', -1);
    expect('votes' in b.items[0]!).toBe(false);
    clearVotes(b);
    expect(voteResults(b)).toEqual([]);
  });

  it('gives a pasted copy no dots', () => {
    const b = read([{ id: 's1', type: 'sticky', text: 'A', votes: 5 }]);
    const [copy] = pasteItems(b, [b.items[0]!], 24, 24);
    const made = b.items.find((x) => x.id === copy)!;
    expect('votes' in made).toBe(false);
  });

  it('walks sections in rows, left to right', () => {
    const b = read([
      { id: 'f3', type: 'section', x: 0, y: 600, w: 400, h: 300, text: 'Third' },
      { id: 'f2', type: 'section', x: 500, y: 40, w: 400, h: 300, text: 'Second' },
      { id: 'f1', type: 'section', x: 0, y: 0, w: 400, h: 300, text: 'First' },
      { id: 's1', type: 'sticky', text: 'not a section' },
    ]);
    expect(sectionOrder(b).map((x) => x.text)).toEqual(['First', 'Second', 'Third']);
  });
});
