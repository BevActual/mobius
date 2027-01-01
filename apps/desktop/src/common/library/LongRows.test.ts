import { describe, expect, it } from 'vitest';
import { STRETCH, drawnFirst } from './LongRows';

describe('a long list', () => {
  it('draws its first rows, and those around the one chosen', () => {
    expect(drawnFirst(3000, 0, -1)).toEqual([0]);
    expect(drawnFirst(3000, 0, 3)).toEqual([0]);
    expect(drawnFirst(3000, 0, 2 * STRETCH + 1)).toEqual([0, 2]);
  });
  it('further down the page, draws nothing until it comes near', () => {
    expect(drawnFirst(50, 500, -1)).toEqual([]);
    expect(drawnFirst(50, 500, 12)).toEqual([0]);
    expect(drawnFirst(0, 0, -1)).toEqual([]);
  });
});
