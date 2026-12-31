import { describe, expect, it } from 'vitest';
import { closedAfter } from './desk-shelf';

describe('what was closed on purpose', () => {
  it('is remembered when it goes, and forgotten when it is open again', () => {
    expect(closedAfter([], ['docs a', 'docs b'], ['docs b'])).toEqual(['docs a']);
    expect(closedAfter(['docs a'], ['docs b'], ['docs b', 'docs a'])).toEqual([]);
  });
  it('stays the same list while nothing changes', () => {
    const closed = ['docs a'];
    expect(closedAfter(closed, ['docs b'], ['docs b'])).toBe(closed);
  });
});
