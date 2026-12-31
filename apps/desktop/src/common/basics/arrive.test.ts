import { afterEach, describe, expect, it, vi } from 'vitest';
import { arriveGap, landing, mobiusWorks, newBlocks, newIn } from './arrive';

describe('the beat', () => {
  it('is 60 ms for a few things, and closer for many, so all have started by 450 ms', () => {
    expect(arriveGap(1)).toBe(60);
    expect(arriveGap(4)).toBe(60);
    expect(arriveGap(100) * 99).toBeCloseTo(450);
  });
});

describe('what counts as new', () => {
  it('is what was not there before, once each', () => {
    expect(newIn(new Set(['a', 'b']), ['b', 'c', 'c', 'd'])).toEqual(['c', 'd']);
  });
  it('in a page is a block that was not there, wherever it was put in', () => {
    expect(newBlocks(new Set(['Trip', 'Pack light']), ['Trip', 'Book the ferry', 'Pack light', 'Call Sam'])).toEqual([1, 3]);
  });
  it('is not a paragraph still being written, but is one that only starts as another still there does', () => {
    expect(newBlocks(new Set(['Trip', 'We leave']), ['Trip', 'We leave on Friday'])).toEqual([]);
    expect(newBlocks(new Set(['Trip']), ['Trip', 'Trip costs'])).toEqual([1]);
  });
});

describe('when something can be Mobius’s', () => {
  afterEach(() => vi.useRealTimers());
  it('is while it works and a moment after, never otherwise', () => {
    vi.useFakeTimers({ toFake: ['performance'] });
    expect(landing()).toBe(false);
    mobiusWorks(true);
    vi.advanceTimersByTime(60_000);
    expect(landing()).toBe(true);
    mobiusWorks(false);
    vi.advanceTimersByTime(2_000);
    mobiusWorks(false);
    expect(landing()).toBe(true);
    vi.advanceTimersByTime(1_500);
    expect(landing()).toBe(false);
  });
});
