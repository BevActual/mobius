import { describe, expect, it } from 'vitest';
import { endLive, lastWords, liveNow, setLive, setLiveEnder, subscribeLive } from './live-state';

describe('Mobius Live state', () => {
  it('tells listeners of a change, not of the same state again, and clears what was said when it ends', () => {
    let told = 0;
    const off = subscribeLive(() => { told += 1; });
    setLive({ status: 'listening' });
    setLive({ status: 'listening' });
    expect(told).toBe(1);
    setLive({ heard: 'move it to Friday', saying: 'Moving it now.' });
    expect(liveNow()).toMatchObject({ status: 'listening', heard: 'move it to Friday', saying: 'Moving it now.' });
    setLive({ status: 'off' });
    expect(liveNow()).toEqual({ status: 'off', level: 0, heard: '', saying: '' });
    off();
  });

  it('ends through the composer that is listening', () => {
    let ended = false;
    setLiveEnder(() => { ended = true; });
    endLive();
    expect(ended).toBe(true);
    setLiveEnder(null);
    endLive();
  });

  it('keeps the last words of a long line, from a word boundary', () => {
    expect(lastWords('short')).toBe('short');
    const long = 'please move the design review to Friday afternoon and then tell Sam and Priya that the room changed to four';
    const kept = lastWords(long, 40);
    expect(kept.startsWith('…')).toBe(true);
    expect(long.endsWith(kept.slice(1))).toBe(true);
    expect(kept.length).toBeLessThanOrEqual(41);
  });
});

describe('Live reads', () => {
  it('starts each Live message with the program in front, once, and nothing when Live is off', async () => {
    const { withLiveReads, LIVE_FRONT_READ } = await import('./live-state');
    const mine = { tool: 'tasks.list', arguments: {} };
    expect(withLiveReads([mine], false)).toEqual([mine]);
    expect(withLiveReads([mine], true)).toEqual([LIVE_FRONT_READ, mine]);
    expect(withLiveReads([mine], true, true)).toEqual([{ tool: 'computer.front', arguments: { ring: true } }, mine]);
    expect(withLiveReads([LIVE_FRONT_READ], true)).toEqual([LIVE_FRONT_READ]);
    expect(withLiveReads(Array.from({ length: 6 }, () => mine), true)).toHaveLength(6);
  });
});
