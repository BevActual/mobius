import { describe, expect, it } from 'vitest';
import { fitted } from './file-cover';

describe('fitted', () => {
  it('makes a large picture fit a tile and leaves a small one its size', () => {
    expect(fitted(4000, 3000)).toEqual([480, 360]);
    expect(fitted(3000, 4000)).toEqual([270, 360]);
    expect(fitted(32, 32)).toEqual([32, 32]);
    expect(fitted(20_000, 2)).toEqual([480, 1]);
  });
});
