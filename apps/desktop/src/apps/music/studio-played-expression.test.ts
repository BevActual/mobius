import { describe, expect, it } from 'vitest';
import { expressionOf, hearMove, playedLines } from './studio-played-expression';
import { MAX_EXPRESSION_POINTS } from './song-format';

describe('a keyboard’s expression kept with the note it records', () => {
  it('keeps each line that moved, from where it rests, and leaves out the rest', () => {
    const lines = playedLines();
    hearMove(lines, 0.5, { bend: 2, slide: 0.5, pressure: null });
    hearMove(lines, 1, { bend: 0, slide: 0.5, pressure: 0.8 });
    const got = expressionOf(lines, 2);
    expect(got.bend).toEqual([{ beat: 0, value: 0 }, { beat: 0.5, value: 2 }, { beat: 1, value: 0 }]);
    expect(got.pressure).toEqual([{ beat: 0, value: 0.8 }]);
    expect(got.slide).toBeUndefined();
  });
  it('folds moves closer than a 64th of a beat into one point, and holds to the note’s length', () => {
    const lines = playedLines();
    hearMove(lines, 0.25, { bend: 1, slide: 0.6, pressure: null });
    hearMove(lines, 0.255, { bend: 1.5, slide: 0.6, pressure: null });
    hearMove(lines, 3, { bend: -1, slide: 0.6, pressure: null });
    const got = expressionOf(lines, 1);
    expect(got.bend).toEqual([{ beat: 0, value: 0 }, { beat: 0.25, value: 1.5 }]);
    expect(got.slide).toEqual([{ beat: 0, value: 0.5 }, { beat: 0.25, value: 0.6 }]);
  });
  it('starts where the line was when the note starts later than the key, and thins a long line', () => {
    const lines = playedLines();
    for (let i = 1; i <= 200; i++) hearMove(lines, i / 50, { bend: Math.sin(i / 10) * 12, slide: 0.5, pressure: null });
    const shifted = expressionOf(lines, 8, 1);
    expect(shifted.bend![0]!.beat).toBe(0);
    expect(shifted.bend![0]!.value).toBeCloseTo(Math.sin(50 / 10) * 12, 2);
    expect(shifted.bend!.length).toBe(MAX_EXPRESSION_POINTS);
    expect(shifted.bend![shifted.bend!.length - 1]!.beat).toBeCloseTo(3, 3);
  });
});
