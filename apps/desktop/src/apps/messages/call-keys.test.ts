import { describe, expect, it } from 'vitest';
import { callTime, keyBytes, keysToApply, newCallKey, someoneCame, someoneLeft } from './call-keys';

describe('team call keys', () => {
  it('makes a fresh 32-byte key each time', () => {
    const a = newCallKey();
    const b = newCallKey();
    expect(keyBytes(a)).toHaveLength(32);
    expect(a).not.toBe(b);
  });

  it('gives each other person’s newest key once, never this computer’s own', () => {
    const keys = [
      { identity: 'b', user: '@pb:t', key: 'old', at: 1 },
      { identity: 'b', user: '@pb:t', key: 'new', at: 5 },
      { identity: 'a', user: '@pa:t', key: 'mine', at: 9 },
      { identity: 'c', user: '@pc:t', key: 'k', at: 3 },
    ];
    expect(keysToApply(keys, new Map(), 'a').map((k) => [k.identity, k.key])).toEqual([['b', 'new'], ['c', 'k']]);
    expect(keysToApply(keys, new Map([['b', 'new'], ['c', 'k']]), 'a')).toEqual([]);
    expect(keysToApply(keys, new Map([['b', 'old'], ['c', 'k']]), 'a').map((k) => k.key)).toEqual(['new']);
  });

  it('notices who came and who left', () => {
    const before = new Set(['a', 'b', 'c']);
    expect(someoneLeft(before, new Set(['a', 'c']))).toBe(true);
    expect(someoneLeft(before, new Set(['a', 'b', 'c', 'd']))).toBe(false);
    expect(someoneCame(before, new Set(['a', 'b', 'c', 'd']))).toBe(true);
    expect(someoneCame(before, new Set(['a']))).toBe(false);
  });

  it('shows how long a call has run', () => {
    expect(callTime(42_000)).toBe('0:42');
    expect(callTime(725_000)).toBe('12:05');
    expect(callTime(3_729_000)).toBe('1:02:09');
  });
});
