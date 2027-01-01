import { describe, expect, it } from 'vitest';
import { GROOVES, ringsOf, roundOf, setWay, takeWay } from './studio-start';
import { barBeats, parseSong, type Song } from './song-format';
import { wavOf } from './studio-engine';

const song = (over: Partial<Song>): Song => { const s = parseSong(''); if (!('song' in s)) throw new Error('no song'); return { ...s.song, ...over }; };

describe('Music’s first page', () => {
  it('has six grooves, each with something to draw and to hear in its round', async () => {
    expect(GROOVES).toHaveLength(6);
    for (const g of GROOVES) {
      const s = await g.song();
      expect(s, g.name).not.toBeNull();
      const { from, to } = roundOf(s!, g.part), rings = ringsOf(s!, g.part?.from);
      expect(to - from, g.name).toBe(8 * barBeats(s!));
      expect(rings.filter((r) => r.at.length > 0).length, g.name).toBeGreaterThan(2);
      for (const { from: a, to: b } of rings.flatMap((r) => r.at)) expect(a >= 0 && b <= 1 && b > a, g.name).toBe(true);
    }
  });

  it('draws a looped clip each time round, cut where the next sound starts', () => {
    const clip = { id: 'c1', start: 0, length: 16, loop: { start: 0, end: 4 }, notes: [{ pitch: 60, start: 0, length: 3, velocity: 100 }, { pitch: 62, start: 2, length: 1, velocity: 100 }] };
    const s = song({ bars: 4 });
    s.tracks = [{ id: 't1', name: 'A', instrument: 'piano', color: 'blue', volume: 1, clips: [clip] } as unknown as Song['tracks'][number]];
    expect(ringsOf(s)[0]!.at.slice(0, 3)).toEqual([{ from: 0, to: 2 / 16 }, { from: 2 / 16, to: 3 / 16 }, { from: 4 / 16, to: 6 / 16 }]);
    expect(ringsOf(s)[0]!.at).toHaveLength(8);
  });

  it('tells the song that opens how it was begun, once', () => {
    setWay({ kind: 'hum' });
    expect(takeWay()).toEqual({ kind: 'hum' });
    expect(takeWay()).toBeNull();
  });

  it('writes what the window opened as a WAV the engine reads', () => {
    const v = new DataView(wavOf([new Float32Array([0, 1]), new Float32Array([-1, 2])], 44_100).buffer);
    expect([v.byteLength, v.getUint32(24, true), v.getUint16(22, true), v.getUint32(40, true)]).toEqual([52, 44_100, 2, 8]);
    expect([44, 46, 48, 50].map((at) => v.getInt16(at, true))).toEqual([0, -32_767, 32_767, 32_767]);
  });
});
