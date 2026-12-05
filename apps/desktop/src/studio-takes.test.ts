import { describe, expect, it } from 'vitest';
import { addTake, compFrom, forEngine, keepTake, nextTakeName, removeTake, renameTake, swapComp, takeStretch } from './studio-takes';
import { loopPasses } from './studio-takes';
import { duplicateTime, insertSilence } from './studio-time';
import { parseSong, writeSong, MAX_TAKES, fitFades, type ArrangeClip, type Song, type Track } from './song-format';
import { resizeClip, setClipFades } from './studio-view';

const note = (start: number, pitch = 60) => ({ pitch, start, length: 1, velocity: 0.8 });
const clip = (id: string, start: number, length: number, pitch: number): ArrangeClip => ({ id, start, length, notes: Array.from({ length }, (_, i) => note(i, pitch)) });
const track = (): Track => ({ id: 't1', name: 'Keys', instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [] } as unknown as Track);
const song = (t: Track): Song => ({ version: 2, tempo: 120, key: 'C major', bars: 8, tracks: [t] } as unknown as Song);

/** Three passes over bars 1 and 2 (beats 0 to 8), each playing its own pitch, kept as takes. */
function recorded(): Track {
  const t = track();
  for (const pitch of [60, 62, 64]) {
    const c = clip(`r${pitch}`, 0, 8, pitch);
    t.clips = [c];
    keepTake(t, c);
  }
  return t;
}

describe('take lanes', () => {
  it('keeps each recording as a numbered take, marks the main clip and shows the lanes from the second', () => {
    const t = track();
    const c = clip('c1', 0, 8, 60);
    t.clips = [c];
    keepTake(t, c);
    expect(t.takes!.map((k) => k.name)).toEqual(['Take 1']);
    expect(t.clips[0]!.take).toBe(t.takes![0]!.id);
    expect(t.takesShown).toBeUndefined();
    const again = clip('c2', 0, 8, 62);
    t.clips = [again];
    keepTake(t, again);
    expect(t.takes!.map((k) => k.name)).toEqual(['Take 1', 'Take 2']);
    expect(t.takesShown).toBe(true);
    // A take is a copy: editing the main lane leaves it as recorded.
    t.clips[0]!.notes[0]!.pitch = 99;
    expect(t.takes![1]!.clips[0]!.notes[0]!.pitch).toBe(62);
  });

  it('names a new lane after the highest take, and keeps at most a set number', () => {
    const t = track();
    addTake(t);
    addTake(t, [], 'Good one');
    expect(nextTakeName(t)).toBe('Take 2');
    for (let i = 0; i < MAX_TAKES; i++) addTake(t);
    expect(t.takes!.length).toBe(MAX_TAKES);
    expect(t.takes![0]!.name).not.toBe('Take 1');
  });

  it('comps a stretch of a take into the main lane in place of what was there', () => {
    const t = recorded();
    const [, second, third] = t.takes!;
    // The main lane plays Take 3. Comp bar 2 (beats 4 to 8) from Take 2.
    expect(compFrom(t, second!.id, 4, 8, 120)).toBe(true);
    expect(t.clips.map((c) => [c.start, c.length, c.take])).toEqual([[0, 4, third!.id], [4, 4, second!.id]]);
    // The comped piece plays Take 2 from its bar 2 on.
    expect(t.clips[1]!.notes[0]!.pitch).toBe(62);
    expect(t.clips[1]!.offset).toBe(4);
    // The take lanes are as they were.
    expect(second!.clips.map((c) => [c.start, c.length])).toEqual([[0, 8]]);
    // Ids stay unique.
    expect(new Set(t.clips.map((c) => c.id)).size).toBe(t.clips.length);
  });

  it('comps silence from where a take has nothing', () => {
    const t = recorded();
    addTake(t, [clip('x', 2, 2, 70)]);
    const sparse = t.takes![3]!;
    compFrom(t, sparse.id, 0, 8, 120);
    expect(t.clips.map((c) => [c.start, c.length, c.notes[0]!.pitch])).toEqual([[2, 2, 70]]);
  });

  it('swaps a comped stretch for the take before or after it, going round', () => {
    const t = recorded();
    const ids = t.takes!.map((k) => k.id);
    compFrom(t, ids[0]!, 4, 8, 120);
    const piece = () => t.clips.find((c) => c.start === 4)!;
    expect(swapComp(t, piece().id, 1, 120)?.id).toBe(ids[1]);
    expect(piece().notes[0]!.pitch).toBe(62);
    expect(swapComp(t, piece().id, -1, 120)?.id).toBe(ids[0]);
    expect(swapComp(t, piece().id, -1, 120)?.id).toBe(ids[2]);
    expect(t.clips.map((c) => [c.start, c.length])).toEqual([[0, 4], [4, 4]]);
  });

  it('cuts a take to a stretch, renames and removes lanes, leaving what was comped', () => {
    const t = recorded();
    const first = t.takes![0]!;
    expect(takeStretch(first, 2, 6, 120).map((c) => [c.start, c.length])).toEqual([[2, 4]]);
    renameTake(t, first.id, '  Best  ');
    expect(t.takes![0]!.name).toBe('Best');
    compFrom(t, first.id, 0, 8, 120);
    removeTake(t, first.id);
    expect(t.takes!.length).toBe(2);
    expect(t.clips[0]!.take).toBeUndefined();
    expect(t.clips[0]!.notes[0]!.pitch).toBe(60);
    for (const k of [...t.takes!]) removeTake(t, k.id);
    expect(t.takes).toBeUndefined();
    expect(t.takesShown).toBeUndefined();
  });

  it('sends the engine no take lanes, and an auditioned lane in place of its main lane', () => {
    const t = recorded();
    const s = song(t);
    expect(forEngine(s, null).tracks[0]!.takes).toBeUndefined();
    expect(forEngine(s, null).tracks[0]!.clips[0]!.notes[0]!.pitch).toBe(64);
    const heard = forEngine(s, { track: 't1', take: t.takes![0]!.id });
    expect(heard.tracks[0]!.clips[0]!.notes[0]!.pitch).toBe(60);
    expect(s.tracks[0]!.takes!.length).toBe(3);
  });

  it('is kept in the song file', () => {
    const t = recorded();
    compFrom(t, t.takes![1]!.id, 4, 8, 120);
    const back = parseSong(writeSong(song(t)));
    if (!('song' in back)) throw new Error(back.error);
    const k = back.song.tracks[0]!;
    expect(k.takes!.map((x) => x.name)).toEqual(['Take 1', 'Take 2', 'Take 3']);
    expect(k.takes![1]!.clips[0]!.notes.length).toBe(8);
    expect(k.takesShown).toBe(true);
    expect(k.clips.map((c) => c.take)).toEqual([t.takes![2]!.id, t.takes![1]!.id]);
  });

  it('moves with Insert Silence and Duplicate Time', () => {
    const t = recorded();
    const s = song(t);
    insertSilence(s, 4, 4);
    expect(s.tracks[0]!.takes![0]!.clips.map((c) => [c.start, c.length])).toEqual([[0, 4], [8, 4]]);
    duplicateTime(s, 0, 4);
    expect(s.tracks[0]!.takes![0]!.clips.map((c) => [c.start, c.length])).toEqual([[0, 4], [4, 4], [12, 4]]);
  });
});

describe('loopPasses', () => {
  it('cuts a take made while the loop played into one pass per time round, the last stopping where it did', () => {
    // Loop over beats 4 to 12; started at beat 6, recorded for 21 beats: 6, then 8, then 7.
    expect(loopPasses(6, 21, { from: 4, to: 12 })).toEqual([
      { start: 6, length: 6, skip: 0 },
      { start: 4, length: 8, skip: 6 },
      { start: 4, length: 7, skip: 14 },
    ]);
  });

  it('keeps a take whole without a loop, when it started outside it, or never went round; and lets slivers go', () => {
    expect(loopPasses(6, 21, null)).toEqual([{ start: 6, length: 21, skip: 0 }]);
    expect(loopPasses(14, 4, { from: 4, to: 12 })).toEqual([{ start: 14, length: 4, skip: 0 }]);
    expect(loopPasses(5, 6, { from: 4, to: 12 })).toEqual([{ start: 5, length: 6, skip: 0 }]);
    expect(loopPasses(4, 8.01, { from: 4, to: 12 })).toEqual([{ start: 4, length: 8, skip: 0 }]);
  });
});

describe('audio clip fades', () => {
  const audio = (id: string, start: number, length: number, fades: Partial<ArrangeClip> = {}): ArrangeClip => ({ id, start, length, notes: [], audio: { file: 'Samples/take.wav' }, ...fades });

  it('sets a fade, keeps the other, and never lets the two pass the clip', () => {
    let cs = setClipFades([audio('a', 0, 4)], 'a', { fadeIn: 1 });
    expect(cs[0]).toMatchObject({ fadeIn: 1 });
    cs = setClipFades(cs, 'a', { fadeOut: 10 });
    expect(cs[0]).toMatchObject({ fadeIn: 1, fadeOut: 3 });
    cs = setClipFades(cs, 'a', { fadeIn: 0 });
    expect(cs[0]!.fadeIn).toBeUndefined();
    // A MIDI clip has no fades.
    expect(setClipFades([{ id: 'm', start: 0, length: 4, notes: [] }], 'm', { fadeIn: 1 })[0]!.fadeIn).toBeUndefined();
  });

  it('a cut leaves no fade where it cuts, so the engine crossfades there', () => {
    const t = track();
    t.kind = 'audio';
    t.clips = [audio('c1', 0, 8, { fadeIn: 1, fadeOut: 1 })];
    addTake(t, [audio('x', 0, 8)]);
    expect(compFrom(t, t.takes![0]!.id, 2, 4, 120)).toBe(true);
    const [before, comped, after] = t.clips;
    expect(before).toMatchObject({ start: 0, length: 2, fadeIn: 1 });
    expect(before!.fadeOut).toBeUndefined();
    expect(comped!.fadeIn).toBeUndefined();
    expect(after).toMatchObject({ start: 4, length: 4, fadeOut: 1 });
    expect(after!.fadeIn).toBeUndefined();
    // Shortened, fades shrink alike to fit.
    expect(resizeClip([audio('a', 0, 4, { fadeIn: 3, fadeOut: 1 })], 'a', 2, 64)[0]).toMatchObject({ fadeIn: 1.5, fadeOut: 0.5 });
  });

  it('fades are saved and read back on audio clips only', () => {
    const t = track();
    t.kind = 'audio';
    t.clips = [audio('a', 0, 4, { fadeIn: 0.5, fadeOut: 0.25 })];
    const read = parseSong(writeSong(song(t)));
    const back = 'song' in read ? read.song.tracks[0]!.clips[0]! : null;
    expect(back).toMatchObject({ fadeIn: 0.5, fadeOut: 0.25 });
    expect(fitFades(3, 3, 4)).toEqual({ fadeIn: 2, fadeOut: 2 });
    expect(fitFades(-1, 'x', 4)).toEqual({});
  });
});
