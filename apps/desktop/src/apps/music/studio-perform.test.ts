import { describe, expect, it } from 'vitest';
import { cutMove, layMoves, movesIn, Played, readMoves, type Move } from './studio-perform';
import { ideaFor, partOf } from './studio-ideas';
import { songOfScenes } from './studio-scene-shape';
import { hearJam, startJam, writeJam } from './studio-moves';
import { deleteTime, duplicateTime, insertSilence } from './studio-time';
import { barBeats, parseSong, writeSong, KEYS, type Song } from './song-format';
import { keyScale } from './midi-effects';

const song = (over: object = {}): Song => {
  const got = parseSong(JSON.stringify({ version: 2, tempo: 120, key: 'A minor', bars: 8, tracks: [
    { id: 'd', name: 'Drums', instrument: 'drums' }, { id: 'b', name: 'Bass', instrument: 'bass' }, { id: 'p', name: 'Pad', instrument: 'pad' }, { id: 'l', name: 'Lead', instrument: 'lead' },
  ], ...over }));
  if (!('song' in got)) throw new Error(got.error);
  return got.song;
};
const path: Move = { kind: 'path', start: 4, length: 4, points: [[0, 0, 0], [1, 0.5, 0.2], [3, -1, 1]] };

describe('what was played with the whole song', () => {
  it('is kept in the song file, and what makes no sense in it is left out', () => {
    const s = song({ main: { volume: 0.8, moves: [{ kind: 'echo', start: 6, length: 2 }, { kind: 'close', start: 0, length: 3.5 }, { kind: 'jump', start: 0, length: 1 }, { kind: 'out', start: 40, length: 1 }, { kind: 'path', start: 1, length: 2, points: [[1, 5, -3], 'no'] }] } });
    expect(s.main!.moves).toEqual([{ kind: 'close', start: 0, length: 3.5 }, { kind: 'path', start: 1, length: 2, points: [[1, 1, 0]] }, { kind: 'echo', start: 6, length: 2 }]);
    const again = parseSong(writeSong(s));
    expect('song' in again && again.song.main!.moves).toEqual(s.main!.moves);
    expect(readMoves([], 8)).toBeUndefined();
  });
  it('is cut where the song is, a path going on from where the finger was', () => {
    expect(cutMove(path, 6, 99)).toEqual({ kind: 'path', start: 6, length: 2, points: [[0, 0.5, 0.2], [1, -1, 1]] });
    expect(cutMove(path, 0, 4)).toBeNull();
    const s = song({ main: { volume: 0.8, moves: [{ kind: 'out', start: 2, length: 4 }, { kind: 'lift', start: 8, length: 2 }] } });
    insertSilence(s, 4, 4);
    expect(s.main!.moves!.map((m) => [m.kind, m.start, m.length])).toEqual([['out', 2, 2], ['out', 8, 2], ['lift', 12, 2]]);
    deleteTime(s, 4, 8);
    expect(s.main!.moves!.map((m) => [m.kind, m.start, m.length])).toEqual([['out', 2, 2], ['out', 4, 2], ['lift', 8, 2]]);
    duplicateTime(s, 8, 12);
    expect(movesIn(s, 12, 16)).toEqual([{ kind: 'lift', start: 0, length: 2 }]);
  });
  it('is written into Arrange with the clips, over what was there', () => {
    const s = song({ main: { volume: 0.8, moves: [{ kind: 'slow', start: 10, length: 8 }] }, tracks: [{ id: 'd', name: 'Drums', instrument: 'drums', slots: [{ name: 'Beat', bars: 1, notes: [{ pitch: 36, start: 0, length: 1, velocity: 1 }] }] }] });
    const jam = startJam(s, {}, 0, 8);
    hearJam(jam, s, { d: { slot: 0, start: 0 } }, 0);
    jam.played.pad('stutter', true, 2); jam.played.pad('stutter', true, 2.5); jam.played.pad('stutter', false, 3);
    jam.played.move({ x: 0.5, y: 0 }, 5); jam.played.move({ x: 1, y: 1 }, 6);
    writeJam(s, jam, 8);
    expect(s.main!.moves).toEqual([{ kind: 'stutter', start: 10, length: 1 }, { kind: 'path', start: 13, length: 3, points: [[0, 0.5, 0], [1, 1, 1]] }, { kind: 'slow', start: 16, length: 2 }]);
    expect(s.tracks[0]!.clips.map((c) => [c.start, c.length])).toEqual([[8, 8]]);
    layMoves(s, [], 0, 99);
    expect(s.main!.moves).toBeUndefined();
  });
  it('a pad let go twice, or never pressed, plays nothing more', () => {
    const p = new Played();
    p.pad('out', false, 1); p.move(null, 1);
    expect(p.until(0, 4)).toEqual([]);
  });
});

describe('an idea for an empty place', () => {
  it('fits: in key, inside its bars, drums on the drums', () => {
    for (const key of KEYS) for (let seed = 1; seed < 9; seed++) {
      const s = song({ key }), { base, notes } = keyScale(key);
      for (const t of s.tracks) {
        const c = ideaFor(s, t, seed % 5, seed), end = c.bars * barBeats(s);
        expect(c.notes.length).toBeGreaterThan(3);
        for (const n of c.notes) {
          expect(n.start).toBeGreaterThanOrEqual(0);
          expect(n.start + n.length).toBeLessThanOrEqual(end + 1e-6);
          if (t.id !== 'd') expect(notes).toContain((((n.pitch - base) % 12) + 12) % 12);
        }
      }
      const top = Math.max(...ideaFor(s, s.tracks[1]!, 0, seed).notes.map((n) => n.pitch));
      expect(top).toBeLessThanOrEqual(60);
    }
  });
  it('sits where the track already plays', () => {
    const s = song({ tracks: [{ id: 'l', name: 'Sub', instrument: 'lead', clips: [{ id: 'c', start: 0, length: 4, notes: [{ pitch: 33, start: 0, length: 1, velocity: 1 }] }] }] });
    expect(partOf(s.tracks[0]!)).toEqual({ part: 'bass', middle: 33 });
  });
  it('is another one with another seed', () => {
    const s = song();
    expect(ideaFor(s, s.tracks[3]!, 0, 1)).not.toEqual(ideaFor(s, s.tracks[3]!, 0, 2));
    expect(ideaFor(s, s.tracks[3]!, 0, 1)).toEqual(ideaFor(s, s.tracks[3]!, 0, 1));
  });
});

it('scenes are heard one after another, each as long as its longest clip', () => {
  const clip = (bars: number) => ({ name: 'C', bars, notes: [{ pitch: 60, start: 0, length: 1, velocity: 1 }] });
  const s = song({ tracks: [{ id: 'a', name: 'A', instrument: 'pad', slots: [clip(1), null, clip(2)] }, { id: 'b', name: 'B', instrument: 'pad', slots: [clip(2)] }] });
  const got = songOfScenes(s)!;
  expect(got.scenes.slice(0, 3)).toEqual([{ from: 0, to: 8 }, null, { from: 8, to: 16 }]);
  expect(got.song.tracks.map((t) => t.clips.map((c) => [c.start, c.length]))).toEqual([[[0, 8], [8, 8]], [[0, 8]]]);
  expect(songOfScenes(song())).toBeNull();
});
