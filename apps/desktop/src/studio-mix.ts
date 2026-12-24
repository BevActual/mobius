import { barBeats, isSynth, newEffect, trackNotes, type Effect, type Song, type Track } from './song-format';

/**
 * Balancing and finishing a mix. What each track is for is read from what it plays; how loud it is, the engine measures
 * (mobius-audio mix.rs). Both change only faders and Main's effects, in one step each, so one Undo puts them back.
 */
export type Part = 'drums' | 'bass' | 'lead' | 'voice' | 'chords' | 'pad' | 'pattern' | 'effect';

const NAMED: readonly [RegExp, Part][] = [
  [/\b(vocals?|vox|voice|singer|sing|choir)\b/i, 'voice'], [/\b(rise|riser|splash|crash|crashes|impact|sweep|noise|fx|rolls?)\b/i, 'effect'],
  [/\b(drums?|beat|kit|kick|perc\w*|hats?|claps?)\b/i, 'drums'], [/\b(bass|sub|808)\b/i, 'bass'], [/\b(arp\w*|sequence|seq|pluck)\b/i, 'pattern'],
  [/\b(pads?|strings|drone|atmos\w*)\b/i, 'pad'], [/\b(lead|hook|melody|solo|riff)\b/i, 'lead'], [/\b(chords?|keys|piano|chops?|stabs?|loop|guitar)\b/i, 'chords'],
];

/** What a track is for: by its instrument where that says, by its name, then by its notes. */
export function partOf(t: Track): Part {
  if (t.instrument === 'drums' && t.kind !== 'audio') return NAMED.find(([r]) => r.test(t.name))?.[1] === 'effect' ? 'effect' : 'drums';
  if (t.kind === undefined && t.instrument === 'bass') return 'bass';
  const named = NAMED.find(([r]) => r.test(t.name))?.[1];
  if (named) return named;
  if (t.kind === undefined && t.instrument === 'pad') return 'pad';
  const notes = trackNotes(t);
  if (!notes.length) return 'chords';
  const mean = notes.reduce((a, n) => a + n.pitch, 0) / notes.length;
  if (mean < 45) return 'bass';
  // Notes that start together: chords. Many short ones: a pattern. Else a tune.
  const starts = new Map<number, number>();
  for (const n of notes) starts.set(n.start, (starts.get(n.start) ?? 0) + 1);
  if (notes.length / starts.size > 1.8) return notes.reduce((a, n) => a + n.length, 0) / notes.length > 2 ? 'pad' : 'chords';
  const span = Math.max(...notes.map((n) => n.start + n.length)) - Math.min(...notes.map((n) => n.start));
  return starts.size / Math.max(1, span) > 2.5 ? 'pattern' : t.kind === undefined && !isSynth(t.instrument) ? 'chords' : 'lead';
}

/** How loud each part sits against the drums, in LU: about where finished dance and pop records have them. */
export const PART_LEVELS: Record<Part, number> = { drums: 0, voice: 0, bass: -3, lead: -4, chords: -7, pad: -12, pattern: -11, effect: -13 };

/** What the engine is asked to balance to: every track that can be heard, by id. */
export const balanceParts = (song: Song): Record<string, number> => Object.fromEntries(song.tracks.filter((t) => !t.frozen || t.frozen.file).map((t) => [t.id, PART_LEVELS[partOf(t)]]));

/** One track as the engine set it: what its fader is turned by, and how loud it was and is (LUFS). */
export interface TrackSet { id: string; by: number; before: number; after: number }

/** Turns the faders as the engine found, with any volume automation; says how many moved by enough to hear. */
export function applyBalance(song: Song, sets: readonly TrackSet[]): number {
  let moved = 0;
  const r = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 1e5) / 1e5;
  for (const s of sets) {
    const t = song.tracks.find((x) => x.id === s.id);
    if (!t || !(s.by > 0)) continue;
    t.volume = r(t.volume * s.by);
    const line = t.auto?.volume;
    if (line) t.auto = { ...t.auto, volume: line.map((p) => ({ ...p, value: r(p.value * s.by) })) };
    if (Math.abs(20 * Math.log10(s.by)) >= 0.5) moved += 1;
  }
  return moved;
}

/** How loud a finished song is. Streaming services turn songs to about -14 LUFS; club records are far louder. */
export const FINISHES = [
  { id: 'streaming', name: 'Finish for streaming', line: 'As loud as streaming services play songs: −14 LUFS, no peak over −1 dB', lufs: -14 },
  { id: 'loud', name: 'Finish loud', line: 'As loud as club records: −9 LUFS, no peak over −1 dB', lufs: -9 },
] as const;
export const FINISH_PEAK = -1;
export const FINISH_RELEASE = 0.08;
const GLUE = 'finish-glue', LIMIT = 'finish-limit';

/** Main's effects ready to be finished: any limiter at their end taken off, and a gentle compressor to hold the mix together unless Main has one. */
function readyFx(fx: readonly Effect[]): Effect[] {
  const kept = [...fx];
  while (kept.at(-1)?.kind === 'limiter') kept.pop();
  if (!kept.some((e) => e.kind === 'compressor' && e.on)) kept.push({ ...newEffect('compressor', GLUE), threshold: -16, ratio: 2, attack: 0.03, release: 0.15 } as Effect);
  return kept;
}
/** The song as the engine listens to it for finishing: without the limiter it is about to be given. */
export const readyToFinish = (song: Song): Song => { const main = { volume: 0.8, ...song.main, fx: readyFx(song.main?.fx ?? []) }; return { ...song, main: { ...main, ...withoutLines(main) } }; };
/** Main's automation less the lines of effects it no longer has (the limiter of the last time it was finished). */
function withoutLines(main: NonNullable<Song['main']>): Pick<NonNullable<Song['main']>, 'auto'> {
  if (!main.auto) return {};
  const has = new Set((main.fx ?? []).map((e) => e.id));
  return { auto: Object.fromEntries(Object.entries(main.auto).filter(([k]) => !k.startsWith('fx:') || has.has(k.split(':')[1]!))) };
}

/** What the engine found: how far to push the limiter, its ceiling, and how loud that makes the song. */
export interface Finished { gain: number; ceiling: number; /** Whether peaks are clipped softly, for a loud song. */ soft?: boolean; /** How far each section is pushed, where they are not pushed alike. */ steps?: { beat: number; gain: number }[]; before: number; lufs: number; true_peak: number }
export function applyFinish(song: Song, got: Finished): void {
  const main = readyToFinish(song).main!;
  song.main = { ...main, fx: [...main.fx!, { ...newEffect('limiter', LIMIT), gain: got.gain, ceiling: got.ceiling, release: FINISH_RELEASE, truePeak: true, softClip: got.soft === true } as Effect] };
  const steps = got.steps ?? [];
  // Held through each section, and at the next one's just as it starts (mobius-audio mix.rs STEP_BEATS).
  if (steps.length) song.main.auto = { ...song.main.auto, [`fx:${LIMIT}:gain`]: steps.flatMap((s, i) => [{ beat: s.beat, value: s.gain }, ...(steps[i + 1] ? [{ beat: Math.round((steps[i + 1]!.beat - 0.02) * 1e4) / 1e4, value: s.gain }] : [])]) };
}

/** How loud, in words: "−14.0 LUFS". */
export const lufsText = (v: number): string => `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} LUFS`;
/** How many bars of a song have something in them. */
export const barsUsed = (song: Song): number => Math.ceil(Math.max(0, ...song.tracks.flatMap((t) => t.clips.filter((c) => !c.muted).map((c) => c.start + c.length))) / barBeats(song) - 1e-6);
