import { describe, expect, it } from 'vitest';
import { copyTime, cutTime, deleteTime, duplicateTime, insertSilence, pasteTime } from './studio-time';
import type { Song } from './song-format';

const note = (start: number, length = 1) => ({ pitch: 60, start, length, velocity: 0.8 });
const song = (): Song => ({
  version: 2, tempo: 120, key: 'C major', bars: 8,
  locators: [{ beat: 0, name: 'Intro' }, { beat: 8, name: 'Verse' }, { beat: 16, name: 'Chorus' }],
  main: { volume: 0.8, auto: { volume: [{ beat: 0, value: 0.5 }, { beat: 10, value: 1 }] } },
  tracks: [
    // A clip over bars 1 to 3 (beats 0 to 12) and one in bar 5.
    { id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [{ id: 'c1', start: 0, length: 12, notes: [note(0), note(5), note(9)] }, { id: 'c2', start: 16, length: 4, notes: [note(0)] }], auto: { pan: [{ beat: 6, value: 0 }, { beat: 18, value: 1 }] } },
  ],
} as unknown as Song);

describe('Arrange time commands', () => {
  it('Insert Silence cuts what it lands in and moves everything after it later', () => {
    const s = song();
    expect(insertSilence(s, 4, 8)).toBe(true);
    const c = s.tracks[0]!.clips;
    expect(c.map((x) => [x.start, x.length])).toEqual([[0, 4], [12, 8], [24, 4]]);
    // The later piece plays on from where it was cut.
    expect(c[1]!.offset).toBe(4);
    expect(s.bars).toBe(10);
    expect(s.locators!.map((l) => l.beat)).toEqual([0, 16, 24]);
    expect(s.main!.auto!.volume!.map((p) => p.beat)).toEqual([0, 18]);
    expect(s.tracks[0]!.auto!.pan!.map((p) => p.beat)).toEqual([14, 26]);
  });

  it('Delete Time takes the stretch out and closes the gap', () => {
    const s = song();
    expect(deleteTime(s, 8, 16)).toBe(true);
    const c = s.tracks[0]!.clips;
    expect(c.map((x) => [x.id, x.start, x.length])).toEqual([['c1', 0, 8], ['c2', 8, 4]]);
    expect(c[0]!.notes.map((n) => n.start)).toEqual([0, 5]);
    expect(s.bars).toBe(6);
    expect(s.locators!.map((l) => l.name)).toEqual(['Intro', 'Chorus']);
    expect(s.locators![1]!.beat).toBe(8);
    expect(s.main!.auto!.volume!.map((p) => p.beat)).toEqual([0]);
    expect(s.tracks[0]!.auto!.pan!.map((p) => p.beat)).toEqual([6, 10]);
    expect(deleteTime(s, 4, 4)).toBe(false);
  });

  it('Duplicate Time plays the stretch twice, clips cut at its edges and automation copied', () => {
    const s = song();
    expect(duplicateTime(s, 4, 8)).toBe(true);
    const c = s.tracks[0]!.clips;
    // c1 is cut at 4 and 8; the copy of beats 4 to 8 goes in at 8, the rest of c1 after it.
    expect(c.map((x) => [x.start, x.length, x.offset ?? 0])).toEqual([[0, 4, 0], [4, 4, 4], [8, 4, 4], [12, 4, 8], [20, 4, 0]]);
    expect(new Set(c.map((x) => x.id)).size).toBe(c.length);
    expect(s.bars).toBe(9);
    expect(s.tracks[0]!.auto!.pan!.map((p) => p.beat)).toEqual([6, 10, 22]);
    expect(s.locators!.map((l) => l.beat)).toEqual([0, 12, 20]);
  });

  it('Cut Time takes a stretch out and Paste Time puts it back in elsewhere, clips and automation with it', () => {
    const s = song();
    const piece = cutTime(s, 16, 20);
    expect(piece).not.toBeNull();
    // Bar 5 (c2 and the pan point at 18) went; the rest closed up.
    expect(s.tracks[0]!.clips.map((x) => x.id)).toEqual(['c1']);
    expect(s.bars).toBe(7);
    expect(s.tracks[0]!.auto!.pan!.map((p) => p.beat)).toEqual([6]);
    // Pasted at bar 1: it plays first and the song moves on by a bar.
    expect(pasteTime(s, piece!, 0)).toBe(true);
    const c = s.tracks[0]!.clips;
    expect(c.map((x) => [x.start, x.length, x.notes.length])).toEqual([[0, 4, 1], [4, 12, 3]]);
    expect(new Set(c.map((x) => x.id)).size).toBe(2);
    expect(s.bars).toBe(8);
    expect(s.tracks[0]!.auto!.pan!.map((p) => [p.beat, p.value])).toEqual([[2, 1], [10, 0]]);
    expect(s.locators!.map((l) => l.beat)).toEqual([4, 12]);
  });

  it('Copy Time leaves the song as it is, cuts clips at its edges, and pastes on tracks still there', () => {
    const s = song();
    const before = structuredClone(s);
    const piece = copyTime(s, 4, 8)!;
    expect(s).toEqual(before);
    expect(piece.beats).toBe(4);
    expect(piece.lanes.t1![0]!.map((x) => [x.start, x.length, x.offset ?? 0])).toEqual([[0, 4, 4]]);
    expect(piece.auto.t1).toEqual({ pan: [{ beat: 2, value: 0 }] });
    expect(piece.auto['']).toEqual({});
    // A track that has gone since is skipped; the time still goes in.
    const other = song();
    other.tracks[0]!.id = 't9';
    expect(pasteTime(other, piece, 32)).toBe(true);
    expect(other.tracks[0]!.clips).toHaveLength(2);
    expect(other.bars).toBe(9);
    expect(copyTime(s, 4, 4)).toBeNull();
  });

  it('keeps the song within its longest', () => {
    const s = song();
    s.bars = 510;
    expect(insertSilence(s, 0, 16)).toBe(false);
    expect(s.bars).toBe(510);
  });
});
