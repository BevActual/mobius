import { barBeats, freshEffectId, freshTrackId, newDrumSynth, newEffect, trackNotes, type ArrangeClip, type AutoPoint, type Effect, type Song, type SongNote, type Track } from './song-format';
import { barsUsed, partOf, type Part } from './studio-mix';

/**
 * Build a song from a loop: the loop laid out as dance records are, so it rises, drops, rests and drops harder. The
 * tracks, sounds and notes stay as they are; what is added is where each one plays, a filter opening and closing on the
 * parts that carry the harmony, drum rolls, risers and crashes into each drop, the kick through a wall before the last, and the lead an octave up in the last one.
 */
interface Section { name: string; /** In lengths of four bars (short) or eight (full). */ size: number; parts: readonly Part[]; /** How open the filter is as it starts and as it ends, 0 to 1. */ open: readonly [number, number]; /** A roll and a riser through it, up to the next section. */ rise?: true; /** A crash and a boom on its first beat. */ drop?: true; /** The lead doubled an octave up. */ high?: true; /** The kick heard as through a wall, coming nearer. */ wall?: true; /** How loud it is as it starts and as it ends, against the last drop (dB). */ level: readonly [number, number] }
const ALL: readonly Part[] = ['drums', 'bass', 'lead', 'voice', 'chords', 'pad', 'pattern', 'effect'];
export const SECTIONS: readonly Section[] = [
  { name: 'Intro', size: 1, parts: ['drums', 'chords', 'effect'], open: [0.12, 0.4], level: [-3.5, -3] },
  { name: 'Groove', size: 1, parts: ['drums', 'bass', 'chords', 'effect'], open: [0.45, 0.65], level: [-2.5, -2.5] },
  { name: 'Rise', size: 1, parts: ['drums', 'bass', 'chords', 'pattern'], open: [0.3, 1], rise: true, level: [-2.5, -4] },
  { name: 'Drop', size: 2, parts: ALL, open: [1, 1], drop: true, level: [-1, -1] },
  { name: 'Break', size: 1, parts: ['lead', 'voice', 'pad', 'chords'], open: [0.75, 0.2], level: [-2, -2] },
  { name: 'Second rise', size: 1, parts: ['lead', 'voice', 'pad', 'chords', 'pattern'], open: [0.2, 1], rise: true, level: [-2, -4], wall: true },
  { name: 'Big drop', size: 2, parts: ALL, open: [1, 1], drop: true, high: true, level: [0, 0] },
  { name: 'Outro', size: 1, parts: ['drums', 'bass', 'chords'], open: [0.8, 0.12], level: [-1.5, -3] },
];
export type SongSize = 'short' | 'full';
/** How many bars a song of a size has. */
export const songBars = (size: SongSize): number => SECTIONS.reduce((a, s) => a + s.size, 0) * (size === 'short' ? 4 : 8);
/** The longest loop it builds from, in bars. */
export const MOST_LOOP = 16;

/** Why a song can't be built from what is there, or null. */
export function cannotBuild(song: Song): string | null {
  const used = song.tracks.filter((t) => t.clips.some((c) => !c.muted));
  if (used.length < 2) return 'Make a loop first: at least two tracks that play something.';
  if (used.some((t) => t.frozen)) return 'Unfreeze the frozen tracks first.';
  if (barsUsed(song) > MOST_LOOP) return `This is longer than a loop: it builds from up to ${MOST_LOOP} bars.`;
  return null;
}

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
/** The filter from nearly shut to open, evenly by ear. */
const SHUT = 260, OPEN = 16000;
const hz = (open: number) => Math.round(SHUT * (OPEN / SHUT) ** open);
/** The parts the filter opens and closes on. */
const FILTERED: readonly Part[] = ['chords', 'pad', 'pattern'];

/** A track's clips from the loop, going round from `at` for `length` beats. */
function lay(clips: readonly ArrangeClip[], loop: number, at: number, length: number, id: () => string): ArrangeClip[] {
  // One looping clip over the whole loop just goes on; anything else is set down again each time round.
  const only = clips.length === 1 ? clips[0]! : null;
  const round = only?.loop && only.start < 1e-6 && only.length >= loop - 1e-6 && Math.abs(loop % (only.loop.end - only.loop.start)) < 1e-6;
  if (only && round) return [{ ...structuredClone(only), id: id(), start: r4(at), length: r4(length) }];
  const out: ArrangeClip[] = [];
  for (let from = 0; from < length - 1e-6; from += loop) {
    for (const c of clips) {
      const start = from + c.start, end = Math.min(length, start + c.length);
      if (end - start > 1e-3) out.push({ ...structuredClone(c), id: id(), start: r4(at + start), length: r4(end - start) });
    }
  }
  return out;
}

/** The snare roll into a drop: quarters, then eighths, then sixteenths, louder all the way. */
function roll(beats: number): SongNote[] {
  const out: SongNote[] = [];
  for (let at = 0; at < beats - 1e-6;) {
    const left = beats - at, step = left > beats / 2 ? 1 : left > beats / 4 ? 0.5 : 0.25;
    out.push({ pitch: 38, start: r4(at), length: 0.2, velocity: Math.round((0.3 + 0.6 * (at / beats)) * 100) / 100 });
    at += step;
  }
  return out;
}

/** Builds the song in place. Call only when `cannotBuild` says nothing. */
export function buildSong(song: Song, size: SongSize): void {
  const perBar = barBeats(song), unit = (size === 'short' ? 4 : 8) * perBar;
  const loop = Math.max(1, barsUsed(song)) * perBar;
  let at = 0;
  const plan = SECTIONS.map((s) => { const start = at; at += s.size * unit; return { ...s, start, length: s.size * unit }; });
  const total = at;
  const playing = song.tracks.filter((t) => t.clips.some((c) => !c.muted));
  const drums = playing.find((t) => t.instrument === 'drums' && t.kind === undefined);
  const drumLoop = structuredClone(drums?.clips.filter((c) => !c.muted && c.start < loop - 1e-6) ?? []);
  const parts = new Map(playing.map((t) => [t.id, partOf(t)]));
  // A loop with nothing the breaks are made for keeps its harmony, or whatever it has but the drums, playing through them.
  const has = (p: Part) => [...parts.values()].includes(p);
  const plays = (s: Section, p: Part) => s.parts.includes(p) || (!has('chords') && !s.parts.includes('drums') && p !== 'drums' && p !== 'effect') || (!has('chords') && (p === 'pad' || p === 'lead') && s.name === 'Intro');
  // The tune worth hearing an octave up: the lead's, where there is one.
  const lead = playing.find((t) => parts.get(t.id) === 'lead' && t.kind === undefined);

  for (const t of playing) {
    const part = parts.get(t.id)!;
    const source = t.clips.filter((c) => !c.muted && c.start < loop - 1e-6);
    const used = new Set<string>();
    let n = 1;
    const id = () => { while (used.has(`c${n}`)) n += 1; used.add(`c${n}`); return `c${n}`; };
    // Its automation goes round with it, wherever it plays.
    if (t.auto) t.auto = Object.fromEntries(Object.entries(t.auto).map(([k, points]) => [k, plan.flatMap((s) => { const out: AutoPoint[] = []; for (let from = 0; from < s.length - 1e-6; from += loop) for (const p of points) if (p.beat < loop && from + p.beat < s.length) out.push({ ...p, beat: r4(s.start + from + p.beat) }); return out; })]));
    t.clips = plan.flatMap((s) => {
      if (!plays(s, part)) return [];
      // The kick and the bass leave the last bar before a drop to the roll.
      const length = s.rise && (part === 'drums' || part === 'bass') ? s.length - perBar : s.length;
      return length > 0 ? lay(source, loop, s.start, length, id) : [];
    });
    if (FILTERED.includes(part)) {
      // Its own low-pass where it has one resting; else one put on the end.
      let filter = (t.fx ?? []).find((e): e is Extract<Effect, { kind: 'autofilter' }> => e.kind === 'autofilter' && e.on && e.filter === 'lowpass' && !t.auto?.[`fx:${e.id}:cutoff`]?.length);
      if (!filter) {
        filter = { ...newEffect('autofilter', freshEffectId(t)), filter: 'lowpass', circuit: 'warm', resonance: 3, depth: 0 } as Extract<Effect, { kind: 'autofilter' }>;
        t.fx = [...(t.fx ?? []), filter];
      }
      const line: AutoPoint[] = plan.flatMap((s) => [{ beat: s.start, value: hz(s.open[0]) }, { beat: r4(s.start + s.length - 0.01), value: hz(s.open[1]) }]);
      t.auto = { ...t.auto, [`fx:${filter.id}:cutoff`]: line };
    }
  }

  if (lead) {
    const big = plan.find((s) => s.high)!;
    const high: Track = { ...structuredClone(lead), id: freshTrackId(song), name: `${lead.name} high`.slice(0, 60), volume: r4(lead.volume * 0.45) };
    high.clips = high.clips.filter((c) => c.start >= big.start - 1e-6 && c.start < big.start + big.length - 1e-6).map((c) => ({ ...c, notes: c.notes.map((x) => ({ ...x, pitch: x.pitch <= 115 ? x.pitch + 12 : x.pitch })) }));
    delete high.slots;
    delete high.takes;
    if (high.auto?.volume) high.auto.volume = high.auto.volume.map((p) => ({ ...p, value: r4(p.value * 0.45) }));
    song.tracks.splice(song.tracks.indexOf(lead) + 1, 0, high);
  }

  // Rolls into the drops, and a crash and a boom on them.
  const rolls: Track = {
    id: freshTrackId(song), name: 'Rolls and crashes', instrument: 'drums', volume: r4((drums?.volume ?? 0.8) * 0.6), pan: 0, muted: false, solo: false, color: 'stone', clips: [],
    ...(drums?.kit ? { kit: { ...drums.kit } } : {}),
    pads: {
      49: { tune: 0, decay: 1, level: 0.8, pan: 0, synth: { ...newDrumSynth('cymbal'), decay: 3.5, tone: 0.6 } },
      41: { tune: 0, decay: 1, level: 1, pan: 0, synth: { ...newDrumSynth('kick'), pitch: 38, env: 0.8, decay: 2.2, drive: 0.3 } },
    },
    fx: [{ ...newEffect('reverb', 'fx1'), size: 1.8, mix: 0.18 } as Effect],
  };
  for (const s of plan) {
    if (s.rise) rolls.clips.push({ id: `c${rolls.clips.length + 1}`, name: 'Roll', start: s.start, length: s.length, notes: roll(s.length) });
    if (s.drop) rolls.clips.push({ id: `c${rolls.clips.length + 1}`, name: 'Crash', start: s.start, length: 2 * perBar, notes: [{ pitch: 49, start: 0, length: 1, velocity: 0.9 }, { pitch: 41, start: 0, length: 1, velocity: 1 }] });
  }
  song.tracks.push(rolls);
  // The kick through the wall: only the kick, dull and far off, opening up as the drop comes.
  const kicks = drums ? lay(drumLoop, loop, 0, loop, (() => { let n = 0; return () => `k${n += 1}`; })()).flatMap((c) => trackNotes({ ...drums, clips: [c] }, true)).filter((x) => (x.pitch === 36 || x.pitch === 35) && x.start < loop - 1e-6) : [];
  const walled = plan.filter((s) => s.wall);
  if (drums && kicks.length && walled.length) {
    const wall: Track = {
      id: freshTrackId(song), name: 'Kick through the wall', instrument: 'drums', volume: r4(drums.volume * 0.9), pan: 0, muted: false, solo: false, color: 'stone', clips: [],
      ...(drums.kit ? { kit: { ...drums.kit } } : {}), ...(drums.pads ? { pads: Object.fromEntries(Object.entries(drums.pads).filter(([k]) => k === '36' || k === '35').map(([k, v]) => [k, structuredClone(v)])) } : {}),
      fx: [{ ...newEffect('autofilter', 'fx1'), filter: 'lowpass', cutoff: 150, resonance: 1.2, depth: 0 } as Effect, { ...newEffect('reverb', 'fx2'), size: 1.2, mix: 0.12 } as Effect],
      auto: { 'fx:fx1:cutoff': walled.flatMap((s) => [{ beat: s.start, value: 150 }, { beat: r4(s.start + s.length / 2), value: 260 }, { beat: r4(s.start + s.length - perBar), value: 1400 }]) },
    };
    for (const s of walled) {
      // It leaves the last bar to the roll, as the drums do.
      const length = s.length - perBar, notes: SongNote[] = [];
      for (let from = 0; from < length - 1e-6; from += loop) for (const x of kicks) if (from + x.start < length - 1e-6) notes.push({ pitch: x.pitch, start: r4(from + x.start), length: x.length, velocity: x.velocity });
      wall.clips.push({ id: `c${wall.clips.length + 1}`, name: 'Kick', start: s.start, length, notes });
    }
    song.tracks.push(wall);
  }
  // Each section a step louder or quieter than the last, so the drops land; Main's own line is kept where it has one.
  const main = { volume: 0.8, ...song.main };
  if (!main.auto?.volume?.length) {
    const at = (db: number) => r4(main.volume * 10 ** (db / 20));
    song.main = { ...main, auto: { ...main.auto, volume: plan.flatMap((s) => [{ beat: s.start, value: at(s.level[0]) }, { beat: r4(s.start + s.length - 0.02), value: at(s.level[1]) }]) } };
  }
  // The riser: noise through a filter that climbs, from nothing to its loudest as the drop lands.
  const riser: Track = {
    id: '', name: 'Riser', instrument: 'device', volume: 0, pan: 0, muted: false, solo: false, color: 'stone', clips: [],
    device: { name: 'Riser', about: 'Noise', for: 'instrument', parts: [{ id: 'z', kind: 'noise', level: 1 }, { id: 'out', kind: 'output' }], cables: [['z', 'out']], controls: [] },
    fx: [{ ...newEffect('autofilter', 'fx1'), filter: 'bandpass', cutoff: 400, resonance: 3, depth: 0 } as Effect, { ...newEffect('chorus', 'fx2'), mode: 'ensemble', mix: 0.6 } as Effect],
    auto: { volume: [{ beat: 0, value: 0 }], 'fx:fx1:cutoff': [{ beat: 0, value: 400 }] },
  };
  const loud = r4((drums?.volume ?? 0.8) * 0.4);
  for (const s of plan.filter((x) => x.rise)) {
    const end = s.start + s.length;
    riser.clips.push({ id: `c${riser.clips.length + 1}`, name: 'Riser', start: s.start, length: s.length, notes: [{ pitch: 60, start: 0, length: s.length, velocity: 1 }] });
    riser.auto!.volume!.push({ beat: s.start, value: 0 }, { beat: r4(s.start + s.length / 2), value: r4(loud * 0.25) }, { beat: r4(end - 0.02), value: loud }, { beat: end, value: 0 });
    riser.auto!['fx:fx1:cutoff']!.push({ beat: s.start, value: 400 }, { beat: r4(end - 0.02), value: 9000 }, { beat: end, value: 400 });
  }
  riser.id = freshTrackId(song);
  song.tracks.push(riser);
  song.bars = Math.round(total / perBar);
  song.locators = plan.map((s) => ({ beat: s.start, name: s.name }));
}
