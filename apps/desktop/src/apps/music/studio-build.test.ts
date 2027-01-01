import { describe, expect, it } from 'vitest';
import { parseSong, trackNotes, writeSong, type Song, type Track } from './song-format';
import { MOST_LOOP, SECTIONS, buildSong, cannotBuild, songBars } from './studio-build';
import { applyBalance, applyFinish, balanceParts, partOf, readyToFinish } from './studio-mix';
import { applyTemplate } from './studio-templates';

const house = (): Song => { const s: Song = { version: 2, tempo: 120, key: 'A minor', bars: 4, tracks: [] }; applyTemplate(s, 'french-house'); return s; };
/** The notes `t` plays from bar `from` to bar `to`, as heard. */
const heard = (t: Track, from: number, to: number) => trackNotes(t, true).filter((n) => n.start >= from * 4 - 1e-6 && n.start < to * 4 - 1e-6);
const named = (s: Song, name: string) => s.tracks.find((t) => t.name === name)!;

describe('French house', () => {
  it('starts with a kit, a bass, a filtered loop and a talking lead that all breathe with the kick', () => {
    const s = house();
    expect(s.tracks.map((t) => [t.name, partOf(t)])).toEqual([['House Beat', 'drums'], ['Funk Line', 'bass'], ['Filtered Disco Loop', 'chords'], ['Robot Hook', 'lead']]);
    for (const t of s.tracks.slice(1)) expect(t.fx!.at(-1)).toMatchObject({ kind: 'pump', sidechain: { track: s.tracks[0]!.id } });
    expect(s.tracks[0]!.pads![36]!.synth).toMatchObject({ type: 'kick' });
    expect(s.tracks[3]!.fx![0]).toMatchObject({ kind: 'talkbox', moves: 'note' });
    const back = parseSong(writeSong(s));
    if (!('song' in back)) throw new Error('unread');
    expect(back.song.tracks.map((t) => t.fx)).toEqual(s.tracks.map((t) => t.fx));
    expect(back.song.main).toEqual(s.main);
  });
});

describe('building a song from a loop', () => {
  it('lays the sections out, with the drums out of the break and every part in the drops', () => {
    const s = house();
    buildSong(s, 'short');
    expect(s.bars).toBe(songBars('short'));
    expect(s.bars).toBe(40);
    expect(s.locators!.map((l) => l.name)).toEqual(SECTIONS.map((x) => x.name));
    const drums = named(s, 'House Beat'), bass = named(s, 'Funk Line'), lead = named(s, 'Robot Hook'), chords = named(s, 'Filtered Disco Loop');
    // Intro: drums and the loop, no bass or lead yet.
    expect(heard(drums, 0, 4).length).toBeGreaterThan(0);
    expect(heard(bass, 0, 4).length + heard(lead, 0, 12).length).toBe(0);
    // The last bar before the drop is the roll's; the drop has them all.
    expect(heard(drums, 11, 12)).toEqual([]);
    for (const t of [drums, bass, lead, chords]) expect(heard(t, 12, 20).length, t.name).toBeGreaterThan(0);
    // The break: no drums or bass.
    expect(heard(drums, 20, 28).length + heard(bass, 20, 28).length).toBe(0);
    expect(heard(lead, 20, 24).length).toBeGreaterThan(0);
    // The same bar of the loop sounds the same in the drop as it did in the loop.
    const was = heard(house().tracks[1]!, 0, 1).map((n) => [n.pitch, n.start]);
    expect(heard(bass, 12, 13).map((n) => [n.pitch, n.start - 48])).toEqual(was);
  });

  it('opens the filter into each drop, rolls and rises up to it, crashes on it, and doubles the lead in the last', () => {
    const s = house();
    buildSong(s, 'full');
    expect(s.bars).toBe(80);
    const chords = named(s, 'Filtered Disco Loop');
    // The loop's own filter moves, not one more.
    const filters = chords.fx!.filter((e) => e.kind === 'autofilter');
    expect(filters).toHaveLength(1);
    const line = chords.auto![`fx:${filters[0]!.id}:cutoff`]!;
    const at = (bar: number) => line.filter((p) => p.beat <= bar * 4 + 1e-6).at(-1)!.value;
    expect(at(24)).toBeGreaterThan(at(16) * 5);
    const rolls = named(s, 'Rolls and crashes'), riser = named(s, 'Riser');
    expect(heard(rolls, 23, 24).length).toBeGreaterThan(heard(rolls, 16, 17).length);
    expect(heard(rolls, 24, 25).map((n) => n.pitch).sort()).toEqual([41, 49]);
    expect(riser.auto!.volume!.find((p) => p.beat === 96)!.value).toBe(0);
    // Only the kick, dull, comes nearer through the second rise, and leaves its last bar.
    const wall = named(s, 'Kick through the wall');
    expect(new Set(heard(wall, 0, 80).map((n) => n.pitch))).toEqual(new Set([36]));
    expect([heard(wall, 0, 48).length, heard(wall, 55, 80).length]).toEqual([0, 0]);
    expect(heard(wall, 48, 49)).toHaveLength(4);
    const dull = wall.auto!['fx:fx1:cutoff']!.map((p) => p.value);
    expect(dull).toEqual([...dull].sort((a, b) => a - b));
    // Each drop is louder than what leads into it, the last the loudest.
    const level = (bar: number) => s.main!.auto!.volume!.filter((p) => p.beat <= bar * 4 + 1e-6).at(-1)!.value;
    expect(level(24)).toBeGreaterThan(level(20));
    expect(level(56)).toBeGreaterThan(level(24));
    const high = named(s, 'Robot Hook high'), lead = named(s, 'Robot Hook');
    expect(heard(high, 0, 56)).toEqual([]);
    expect(heard(high, 56, 57).map((n) => n.pitch - 12)).toEqual(heard(lead, 56, 57).map((n) => n.pitch));
    expect(new Set(s.tracks.map((t) => t.id)).size).toBe(s.tracks.length);
    const back = parseSong(writeSong(s));
    expect('song' in back && back.song.tracks.map((t) => t.clips.length)).toEqual(s.tracks.map((t) => t.clips.length));
  });

  it('says why it can’t', () => {
    expect(cannotBuild(house())).toBeNull();
    const one = house();
    one.tracks.length = 1;
    expect(cannotBuild(one)).toMatch(/two tracks/);
    const long = house();
    long.tracks[0]!.clips[0]!.length = (MOST_LOOP + 1) * 4;
    expect(cannotBuild(long)).toMatch(/longer than a loop/);
    const built = house();
    buildSong(built, 'short');
    expect(cannotBuild(built)).toMatch(/longer than a loop/);
  });
});

describe('balancing and finishing', () => {
  it('asks for each track by its part, and turns faders with their automation, never past the top', () => {
    const s = house();
    expect(balanceParts(s)).toEqual({ t1: 0, t2: -3, t3: -7, t4: -4 });
    s.tracks[1]!.auto = { volume: [{ beat: 0, value: 0.2 }, { beat: 4, value: 0.8 }] };
    const was = s.tracks[1]!.volume;
    expect(applyBalance(s, [{ id: 't1', by: 1, before: -12, after: -12 }, { id: 't2', by: 0.5, before: -9, after: -15 }, { id: 't3', by: 100, before: -60, after: -19 }, { id: 'gone', by: 2, before: 0, after: 0 }])).toBe(2);
    expect(s.tracks[1]!.volume).toBeCloseTo(was / 2, 4);
    expect(s.tracks[1]!.auto!.volume!.map((p) => p.value)).toEqual([0.1, 0.4]);
    expect(s.tracks[2]!.volume).toBe(1);
  });

  it('puts one limiter at the end of Main however many times it is finished', () => {
    const s = house();
    expect(readyToFinish(s).main!.fx!.map((e) => e.kind)).toEqual(['compressor', 'eq']);
    for (const gain of [4, 2]) applyFinish(s, { gain, ceiling: -1.4, before: -16, lufs: -14, true_peak: -1 });
    expect(s.main!.fx!.map((e) => e.kind)).toEqual(['compressor', 'eq', 'limiter']);
    expect(s.main!.fx!.at(-1)).toMatchObject({ gain: 2, ceiling: -1.4 });
    // Sections pushed by their own amounts are a line on the limiter's gain, gone when it is finished evenly again.
    const got = { gain: 6, ceiling: -1, before: -18, lufs: -12, true_peak: -1 };
    applyFinish(s, { ...got, steps: [{ beat: 0, gain: 4 }, { beat: 16, gain: 6 }] });
    expect(s.main!.auto!['fx:finish-limit:gain']).toEqual([{ beat: 0, value: 4 }, { beat: 15.98, value: 4 }, { beat: 16, value: 6 }]);
    expect(s.main!.fx!.at(-1)).toMatchObject({ truePeak: true });
    applyFinish(s, got);
    expect(s.main!.auto).toEqual({});
    // Without a compressor of its own, Main gets a gentle one.
    const bare: Song = { ...house(), main: { volume: 1 } };
    applyFinish(bare, { gain: 1, ceiling: -1, before: -15, lufs: -14, true_peak: -1 });
    applyFinish(bare, { gain: 1, ceiling: -1, before: -15, lufs: -14, true_peak: -1 });
    expect(bare.main!.fx!.map((e) => e.kind)).toEqual(['compressor', 'limiter']);
  });

  it('reads what a track is for from its name and its notes', () => {
    const t = (over: Partial<Track>): Track => ({ id: 'x', name: 'Track', instrument: 'lead', volume: 0.8, pan: 0, muted: false, solo: false, color: 'blue', clips: [], ...over });
    const notes = (list: [number, number, number][]) => [{ id: 'c', start: 0, length: 16, notes: list.map(([pitch, start, length]) => ({ pitch, start, length, velocity: 0.8 })) }];
    expect(partOf(t({ name: 'Main vocal', kind: 'audio' }))).toBe('voice');
    expect(partOf(t({ name: 'Riser' }))).toBe('effect');
    expect(partOf(t({ clips: notes([[33, 0, 1], [36, 1, 1]]) }))).toBe('bass');
    expect(partOf(t({ clips: notes([[60, 0, 1], [64, 0, 1], [67, 0, 1]]) }))).toBe('chords');
    expect(partOf(t({ clips: notes([[60, 0, 4], [64, 0, 4], [67, 0, 4]]) }))).toBe('pad');
    expect(partOf(t({ clips: notes([[60, 0, 0.2], [64, 0.25, 0.2], [67, 0.5, 0.2], [72, 0.75, 0.2]]) }))).toBe('pattern');
    expect(partOf(t({ clips: notes([[60, 0, 1], [64, 1, 1], [67, 2, 1.5]]) }))).toBe('lead');
  });
});
