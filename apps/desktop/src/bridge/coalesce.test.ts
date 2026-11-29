import { describe, expect, it } from 'vitest';
import { coalesced } from './coalesce';

describe('coalesced', () => {
  it('runs once for one caller', async () => {
    let runs = 0;
    const read = coalesced(async (k: string) => { runs++; return `${k}${runs}`; });
    expect(await read('a')).toBe('a1');
    expect(runs).toBe(1);
  });
  it('shares the next call among everyone who asks while one is out, so none gets an answer begun before it asked', async () => {
    const started: string[] = [];
    const ends: (() => void)[] = [];
    const read = coalesced((k: string) => { const n = started.push(k); return new Promise<number>((res) => { ends.push(() => res(n)); }); });
    const first = read('a');
    const later = [read('a'), read('a'), read('a')];
    expect(started).toHaveLength(1);
    ends[0]!();
    expect(await first).toBe(1);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(started).toHaveLength(2);
    ends[1]!();
    expect(await Promise.all(later)).toEqual([2, 2, 2]);
    // Done: the next caller starts afresh.
    const again = read('a');
    expect(started).toHaveLength(3);
    ends[2]!();
    expect(await again).toBe(3);
  });
  it('keeps keys apart, and a failure only fails the callers of that call', async () => {
    let n = 0;
    const read = coalesced(async (k: string) => { n++; if (k === 'bad') throw new Error('no'); return k; });
    await expect(read('bad')).rejects.toThrow('no');
    expect(await read('good')).toBe('good');
    expect(await read('bad').catch(() => 'failed')).toBe('failed');
    expect(n).toBe(3);
  });
});
