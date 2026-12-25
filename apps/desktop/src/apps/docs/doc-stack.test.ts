import { describe, expect, it } from 'vitest';
import { stackCards } from './doc-stack';

describe('comments beside their words', () => {
  it('stand level with their words when there is room', () => {
    expect(stackCards([{ want: 20, height: 80 }, { want: 200, height: 80 }], 10)).toEqual([20, 200]);
  });
  it('move down so none covers another, whatever order they come in', () => {
    expect(stackCards([{ want: 60, height: 80 }, { want: 20, height: 80 }, { want: 70, height: 40 }], 10)).toEqual([110, 20, 200]);
  });
  it('make way for the one being read, but never above the page', () => {
    expect(stackCards([{ want: 200, height: 80 }, { want: 210, height: 80, first: true }], 10)).toEqual([120, 210]);
    expect(stackCards([{ want: 5, height: 80 }, { want: 30, height: 80, first: true }], 10)).toEqual([0, 90]);
  });
});
