import { describe, expect, it } from 'vitest';
import { apartChance, chiSquareTail, overlapChance, ranks, sameWayChance, shuffled, steady, tTails, together, togetherChance } from './sheets-chance';

describe('how likely chance alone is', () => {
  it('agrees with the printed tables', () => {
    expect(chiSquareTail(3.841459, 1)).toBeCloseTo(0.05, 6);
    expect(chiSquareTail(18.307038, 10)).toBeCloseTo(0.05, 6);
    expect(chiSquareTail(2, 2)).toBeCloseTo(Math.exp(-1), 12);
    expect(tTails(2.228139, 10)).toBeCloseTo(0.05, 6);
    expect(tTails(-12.7062, 1)).toBeCloseTo(0.05, 5);
    // With one degree of freedom there is a plain answer to compare with.
    expect(tTails(0.5, 1)).toBeCloseTo(1 - (2 / Math.PI) * Math.atan(0.5), 10);
    expect(tTails(0, 9)).toBe(1);
  });
  it('gives equal numbers the place in their middle', () => {
    expect(ranks([10, 30, 20, 20, 5])).toEqual([2, 5, 3.5, 3.5, 1]);
    expect(together([1, 2, 3], [2, 2, 2])).toBeNull();
  });
  it('reads groups as Kruskal and Wallis did', () => {
    // No ties, three groups of three in full order: H = 7.2, on 2 degrees of freedom.
    expect(apartChance([1, 2, 3, 4, 5, 6, 7, 8, 9], [0, 0, 0, 1, 1, 1, 2, 2, 2], 3)).toBeCloseTo(Math.exp(-3.6), 10);
  });
  it('counts by shuffling what can be counted by hand', () => {
    // Four and four, fully apart: 1 way in 70.
    const two = [0, 0, 0, 0, 1, 1, 1, 1], up = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(sameWayChance(two, up, 1)).toBeCloseTo(1 / 70, 2);
    expect(sameWayChance(two, up, -1)).toBe(1);
    // The lady tasting tea: 3 or more of 4 right by chance 17 times in 70, all 4 right 1 in 70.
    expect(overlapChance(3, 4, 4, 8)).toBeCloseTo(17 / 70, 10);
    expect(overlapChance(4, 4, 4, 8)).toBeCloseTo(1 / 70, 10);
  });
  it('gets the same answer from the curve as from shuffling', () => {
    const random = steady(5), x = Array.from({ length: 200 }, random), y = x.map((v) => v * 0.15 + random());
    const [a, b] = [ranks(x), ranks(y)], r = together(a, b)!;
    expect(Math.abs(sameWayChance(a, b, 1) - togetherChance(r, 200) / 2)).toBeLessThan(0.015);
  });
  it('shuffles the same way each time, and loses nothing', () => {
    const list = [1, 2, 3, 4, 5, 6, 7];
    expect(shuffled(list, steady(3))).toEqual(shuffled(list, steady(3)));
    expect(shuffled(list, steady(3)).sort()).toEqual(list);
  });
});
