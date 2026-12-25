import { describe, expect, it } from 'vitest';
import { restsOf, saysThis } from './live-pointing';

describe('saying "this" to Mobius Live', () => {
  it('tells pointing from the other uses of the word', () => {
    for (const yes of ['Add this to my budget', 'Swap that for this one', 'delete these', 'What is that?', 'put it here', 'move those to Friday', 'read this', 'Make this week’s list like this']) expect(saysThis(yes), yes).toBe(true);
    for (const no of ['What do I have this week?', 'Tell Priya that I’m late', 'open Calendar', 'do it this Friday', 'say that he was right', 'thistle', '']) expect(saysThis(no), no).toBe(false);
  });
});

describe('where the pointer rests', () => {
  const at = (ms: number, x: number) => ({ at: ms, x, y: 100 });
  it('counts a stop, not what it passes over, in order', () => {
    // Still on one thing, across to another, and still there to the end.
    expect(restsOf([at(0, 100), at(600, 180), at(650, 260), at(700, 340), at(750, 420)], 1500).map((s) => s.x)).toEqual([100, 420]);
  });
  it('counts small movements on one thing as one stop, and a moving pointer as none', () => {
    expect(restsOf([at(0, 100), at(100, 104), at(200, 98), at(300, 103)], 400).map((s) => s.x)).toEqual([103]);
    expect(restsOf([at(0, 0), at(100, 60), at(200, 120), at(300, 180)], 400)).toEqual([]);
    expect(restsOf([], 100)).toEqual([]);
  });
});
