import { describe, expect, it } from 'vitest';
import { childrenFirst, graphRows, lanesIn, onThisBranch } from './code-graph';

const c = (id: string, ...parents: string[]) => ({ id, parents });

describe('the graph beside History', () => {
  it('keeps one branch in one lane', () => {
    const rows = graphRows([c('c', 'b'), c('b', 'a'), c('a')]);
    expect(rows.map((r) => r.lane)).toEqual([0, 0, 0]);
    expect(lanesIn(rows)).toBe(1);
    expect(rows[0]!.above).toEqual([]);
    expect(rows[2]!.below).toEqual([]);
  });

  it('opens a lane for what a merge brought in, and closes it where the branch started', () => {
    const rows = graphRows([c('m', 'b', 'f'), c('f', 'a'), c('b', 'a'), c('a')]);
    expect(rows.map((r) => r.lane)).toEqual([0, 1, 0, 0]);
    expect(rows[0]!.below).toEqual([{ from: 0, to: 0, colour: 0 }, { from: 0, to: 1, colour: 1 }]);
    expect(rows[3]!.above).toEqual([{ from: 0, to: 0, colour: 0 }, { from: 1, to: 0, colour: 1 }]);
  });

  it('gives a branch that is not merged its own lane and colour, and uses a lane again once it is free', () => {
    const rows = graphRows([c('x', 'a'), c('y', 'a'), c('a', 'r'), c('z', 'r'), c('r')]);
    expect(rows.map((r) => r.lane)).toEqual([0, 1, 0, 1, 0]);
    expect(new Set([rows[0]!.colour, rows[1]!.colour, rows[3]!.colour]).size).toBe(3);
    expect(lanesIn(rows)).toBe(2);
  });

  it('joins every line below a row to one above the next', () => {
    const rows = graphRows([c('p', 'm', 'q'), c('m', 'b', 'f', 'g'), c('q', 'f'), c('g', 'a'), c('f', 'a'), c('b', 'a'), c('a', 'gone')]);
    for (let i = 1; i < rows.length; i += 1) {
      expect([...new Set(rows[i]!.above.map((l) => l.from))].sort()).toEqual([...new Set(rows[i - 1]!.below.map((l) => l.to))].sort());
    }
    // The last commit's parent is past the end of the list: its line goes on.
    expect(rows.at(-1)!.below).toHaveLength(1);
  });

  it('puts every commit above those it was made from, and keeps git\'s order otherwise', () => {
    const ids = (list: { id: string }[]) => list.map((x) => x.id).join('');
    expect(ids(childrenFirst([c('m', 'b', 'f'), c('a'), c('f', 'a'), c('b', 'a')]))).toBe('mfba');
    expect(ids(childrenFirst([c('x', 'a'), c('y', 'a'), c('a', 'gone')]))).toBe('xya');
  });

  it('draws nothing to a parent that was listed first', () => {
    expect(graphRows([c('a'), c('b', 'a')])[1]!.below).toEqual([]);
  });

  it('knows which commits are on the branch checked out', () => {
    const list = [{ ...c('f', 'a') }, { ...c('b', 'a'), refs: [{ name: 'main', kind: 'branch' as const, here: true }] }, c('a')];
    expect([...onThisBranch(list)!].sort()).toEqual(['a', 'b']);
    expect(onThisBranch([c('a')])).toBeNull();
  });
});
