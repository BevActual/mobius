import { describe, expect, it } from 'vitest';
import { copyAb, switchAb } from './studio-ab';
import { newEffect, parseSong, writeSong, type Effect, type Song } from './song-format';

describe('device A/B', () => {
  it('starts B on the defaults, swaps the states, copies the shown one, and keeps both in the song', () => {
    const e = newEffect('delay', 'fx1') as Extract<Effect, { kind: 'delay' }>;
    e.mix = 0.9;
    switchAb(e);
    expect(e).toMatchObject({ b: true, mix: (newEffect('delay', 'x') as Extract<Effect, { kind: 'delay' }>).mix, other: { mix: 0.9 } });
    e.feedback = 0.1;
    switchAb(e);
    expect(e.b).toBeUndefined();
    expect(e).toMatchObject({ mix: 0.9, other: { feedback: 0.1 } });
    copyAb(e);
    expect(e.other).toMatchObject({ mix: 0.9, feedback: e.feedback });
    switchAb(e);
    const song: Song = { version: 2, tempo: 120, key: 'C major', bars: 4, tracks: [{ id: 't', name: 'T', instrument: 'bass', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [], fx: [e] }] };
    const again = parseSong(writeSong(song));
    expect('song' in again && again.song.tracks[0]!.fx![0]).toMatchObject({ b: true, mix: 0.9, other: { mix: 0.9 } });
    const stack = { id: 's', kind: 'stack', on: true, chains: [], macros: [] } as Effect;
    switchAb(stack);
    expect(stack).not.toHaveProperty('b');
  });
});
