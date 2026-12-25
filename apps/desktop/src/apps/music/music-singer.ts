/**
 * The Singer card of a sung clip (docs/design/voice-designer.md, "Singers"): who can sing and how each is drawn, where
 * each sings best, singing the part again or only a few of its words, and the tries to choose between. The screen is
 * StudioSinger.tsx; the singing is crates/mobius-host/src/apps/music/sing.rs.
 */
import { MOBIUS_VOICE, type MyVoice, type SpeakTune } from '@mobius/shared';
import { noteName, type ArrangeClip, type Song, type Sung, type TrackColour } from './song-format';
import { movedBy, noteLyrics, singers } from './studio-sing';
import { VOICE_PRINTS } from './studio-voice-prints';

/** How loud each of 48 bands of a voice is, 90 Hz to 9 kHz (`0` to `z`), and the MIDI note it talks around. */
export interface VoicePrint { bands: string; at: number }
/** A singer in the row. `voice` is left out for the example singer that comes with the model. */
export interface SingerCard { id: string; name: string; trait: string; color: TrackColour; print?: VoicePrint; voice?: string; tune?: SpeakTune }

export const BANDS = 48;
const LOW = 90;
const HIGH = 9000;
/** The example singer's id in the row. */
export const EXAMPLE = 'example';

/** The singers the row starts with, each with its color and what it is like in a word or two. */
const FIRST: Readonly<Record<string, { color: TrackColour; trait: string }>> = {
  zoe: { color: 'amber', trait: 'bright' }, rose: { color: 'pink', trait: 'warm' }, luna: { color: 'violet', trait: 'almost a whisper' },
  victor: { color: 'blue', trait: 'deep' }, ben: { color: 'green', trait: 'light' }, miles: { color: 'coral', trait: 'smooth' }, pip: { color: 'yellow', trait: 'playful' },
};
const REST: readonly TrackColour[] = ['teal', 'amber', 'violet', 'green', 'coral', 'blue', 'pink', 'yellow'];
/** "Heart (woman, warm)" as "warm". */
const traitOf = (label: string) => /\(([^)]*)\)$/.exec(label)?.[1]?.split(', ').filter((w) => w !== 'woman' && w !== 'man').slice(0, 2).join(', ') ?? '';

/** Everyone who can sing, in the order shown: the ones made here (newest first), then Mobius's own, then the example singer. */
export function singerCards(mine: readonly MyVoice[], prints: Readonly<Record<string, VoicePrint>> = {}): SingerCard[] {
  const all = singers(mine);
  const own = all.filter((s) => s.id.startsWith('mine:'));
  const first = Object.keys(FIRST);
  const place = (id: string) => { const i = first.indexOf(id); return i < 0 ? first.length : i; };
  const base = all.filter((s) => s.id.startsWith('nano:')).map((s) => ({ s, id: s.id.slice(5) })).sort((a, b) => place(a.id) - place(b.id));
  const madeColor = (i: number) => REST[(own.length - 1 - i) % REST.length]!;
  const baseOf = (voice: string) => VOICE_PRINTS[voice.replace(/^nano:/, '')];
  return [
    ...own.map((s, i): SingerCard => {
      const print = blended(prints[s.singer.voice] ?? baseOf(s.singer.voice), s.singer.tune);
      return { id: s.id, name: s.short, trait: 'made by you', color: madeColor(i), voice: s.singer.voice, tune: s.singer.tune, ...(print ? { print } : {}) };
    }),
    ...base.map(({ s, id }, i): SingerCard => ({ id: s.id, name: s.short, trait: FIRST[id]?.trait ?? traitOf(s.label), color: FIRST[id]?.color ?? REST[i % REST.length]!, voice: s.singer.voice, tune: {}, ...(VOICE_PRINTS[id] ? { print: VOICE_PRINTS[id] } : {}) })),
    { id: MOBIUS_VOICE, name: 'Mobius', trait: 'as it talks', color: 'teal', voice: MOBIUS_VOICE, tune: {}, ...(VOICE_PRINTS.mobius ? { print: VOICE_PRINTS.mobius } : {}) },
    { id: EXAMPLE, name: 'Example', trait: 'comes with singing', color: 'stone' },
  ];
}

/** The singer a sung clip has, by its voice and voice box; null when that voice is no longer among them. */
export function singerOf(cards: readonly SingerCard[], sung: Pick<Sung, 'voice' | 'tune' | 'name'>): SingerCard | null {
  const box = (t: SpeakTune | undefined) => JSON.stringify(Object.entries(t ?? {}).sort());
  const same = cards.filter((c) => c.voice === sung.voice && box(c.tune) === box(sung.tune));
  return same.find((c) => c.name === sung.name) ?? same[0] ?? null;
}

const levels = (p: VoicePrint) => Array.from({ length: BANDS }, (_, i) => (parseInt(p.bands[i] ?? '0', 36) || 0) / 35);
const packed = (bands: readonly number[]) => bands.map((b) => Math.round(Math.min(1, Math.max(0, b)) * 35).toString(36)).join('');

/** The rays of a singer's picture: how far each reaches, 0 to 1. A voice not measured yet has short, even ones. */
export const rays = (print: VoicePrint | undefined): number[] => (print ? levels(print) : Array.from({ length: BANDS }, () => 0.18));

/** Two voices' pictures mixed, `amount` of the second (0 to 1). */
export function mixPrints(a: VoicePrint, b: VoicePrint, amount: number): VoicePrint {
  const y = levels(b);
  return { bands: packed(levels(a).map((v, i) => v + (y[i]! - v) * amount)), at: a.at + (b.at - a.at) * amount };
}
function blended(print: VoicePrint | undefined, tune: SpeakTune): VoicePrint | undefined {
  const other = tune.blend && VOICE_PRINTS[tune.blend.with];
  return print && other && tune.blend ? mixPrints(print, other, tune.blend.amount) : print;
}

/** Where a singer sings best, as crates/mobius-host/src/apps/music/singer.rs has it (a little over where it talks); null when not known. */
export function reachOf(card: Pick<SingerCard, 'print' | 'tune'> | null): { from: number; to: number } | null {
  if (!card?.print) return null;
  const middle = card.print.at + (card.tune?.pitch ?? 0) + 6;
  return { from: Math.round(middle - 9), to: Math.round(middle + 9) };
}
export const reachWords = (reach: { from: number; to: number }): string => `Sings best from ${noteName(reach.from).replace('#', '♯')} to ${noteName(reach.to).replace('#', '♯')}`;

/* ------------------------------------------------------------------------------------- Drawing a new voice */

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const turn = (-2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(turn * k), s = Math.sin(turn * k);
      for (let i = k; i < n; i += len) {
        const j = i + len / 2;
        const x = re[j]! * c - im[j]! * s, y = re[j]! * s + im[j]! * c;
        re[j] = re[i]! - x; im[j] = im[i]! - y;
        re[i] = re[i]! + x; im[i] = im[i]! + y;
      }
    }
  }
}

/** A voice's picture from a recording of it talking, and the note it talks around; null when it is too short or silent. */
export function printOf(samples: Float32Array, rate: number): VoicePrint | null {
  const size = 2048, hop = 1024;
  const power = new Float64Array(size / 2);
  const pitches: number[] = [];
  for (let at = 0; at + size <= samples.length; at += hop) {
    const re = new Float64Array(size), im = new Float64Array(size);
    let sum = 0;
    for (let i = 0; i < size; i++) { const v = samples[at + i]!; sum += v * v; re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size)); }
    if (Math.sqrt(sum / size) < 0.005) continue;
    const frame = re.slice();
    fft(re, im);
    for (let i = 0; i < size / 2; i++) power[i]! += re[i]! ** 2 + im[i]! ** 2;
    const pitch = pitchOf(frame, rate);
    if (pitch) pitches.push(pitch);
  }
  if (!pitches.length) return null;
  const db = Array.from({ length: BANDS }, (_, b) => {
    const from = LOW * (HIGH / LOW) ** (b / BANDS), to = LOW * (HIGH / LOW) ** ((b + 1) / BANDS);
    const lo = Math.min(size / 2 - 1, Math.floor((from * size) / rate)), hi = Math.min(size / 2, Math.max(lo + 1, Math.ceil((to * size) / rate)));
    let sum = 0;
    for (let i = lo; i < hi; i++) sum += power[i]!;
    return 10 * Math.log10(sum / (hi - lo) + 1e-12);
  });
  const top = Math.max(...db), bottom = Math.max(Math.min(...db), top - 60);
  pitches.sort((a, b) => a - b);
  return { bands: packed(db.map((v) => (v - bottom) / Math.max(1e-6, top - bottom))), at: Math.round((69 + 12 * Math.log2(pitches[pitches.length >> 1]! / 440)) * 10) / 10 };
}

/** The pitch of a stretch of sound by how well it lines up with itself, 60 to 450 Hz; null when it does not. */
function pitchOf(x: Float64Array, rate: number): number | null {
  const shortest = Math.floor(rate / 450), longest = Math.min(x.length - 1, Math.ceil(rate / 60));
  let whole = 0;
  for (const v of x) whole += v * v;
  let best = 0, at = 0;
  for (let lag = shortest; lag <= longest; lag++) {
    let sum = 0;
    for (let i = lag; i < x.length; i++) sum += x[i]! * x[i - lag]!;
    if (sum > best) { best = sum; at = lag; }
  }
  return whole > 0 && best / whole > 0.45 ? rate / at : null;
}

const KEPT = 'mobius.music.voicePrints';
/** The pictures of voices made here, kept on this computer. */
export function keptPrints(): Record<string, VoicePrint> {
  try {
    const all = JSON.parse(window.localStorage.getItem(KEPT) ?? '{}') as Record<string, Partial<VoicePrint>>;
    return Object.fromEntries(Object.entries(all).filter((e): e is [string, VoicePrint] => typeof e[1]?.bands === 'string' && /^[0-9a-z]{48}$/.test(e[1].bands) && typeof e[1].at === 'number'));
  } catch { return {}; }
}
export function keepPrint(voice: string, print: VoicePrint): void {
  try { window.localStorage.setItem(KEPT, JSON.stringify(Object.fromEntries([...Object.entries(keptPrints()).slice(-99), [voice, print]]))); } catch { /* drawn plainly */ }
}

/* ---------------------------------------------------------------------------------- The words on their notes */

/** Some of a part's notes, first to last. */
export interface Words { from: number; to: number }

/** A note taken to the whole word it belongs to: back to the note the word starts on, on over the ones it is held into. */
export function wholeWord(notes: Sung['notes'], at: number): Words {
  const worded = notes.some((n) => n.word);
  let from = at, to = at;
  if (worded) {
    while (from > 0 && !notes[from]!.word) from--;
    while (to + 1 < notes.length && !notes[to + 1]!.word) to++;
  }
  return { from, to };
}
/** Two choices as one stretch, for a drag or Shift+click. */
export const stretchTo = (a: Words, b: Words): Words => ({ from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) });
/** When the chosen notes sound, in seconds. */
export function timeOfWords(notes: Sung['notes'], words: Words): { from: number; to: number } {
  const last = notes[words.to]!;
  const next = notes[words.to + 1];
  const end = last.start + last.length;
  return { from: notes[words.from]!.start, to: next ? Math.min(Math.max(end, next.start - 0.12), next.start) : end + 0.25 };
}

/** The notes as sung (moved with the take), with the rows and seconds to show them in. */
export function sungView(sung: Pick<Sung, 'notes' | 'octaves'>): { notes: Sung['notes']; range: { lo: number; hi: number }; seconds: number } {
  const notes = sung.notes.map((n) => ({ ...n, pitch: n.pitch + 12 * (sung.octaves ?? 0) }));
  let lo = Math.min(...notes.map((n) => n.pitch)) - 3, hi = Math.max(...notes.map((n) => n.pitch)) + 3;
  while (hi - lo < 13) { lo--; hi++; }
  return { notes, range: { lo: Math.floor(lo), hi: Math.ceil(hi) }, seconds: notes.reduce((m, n) => Math.max(m, n.start + n.length), 0) + 0.15 };
}

/** A drawn line kept in order of time, one point for each hundredth of a second: a stroke over an older one takes its place. */
export function drawOver(line: readonly { at: number; pitch: number }[], stroke: readonly { at: number; pitch: number }[]): { at: number; pitch: number }[] {
  if (!stroke.length) return [...line];
  const from = Math.min(...stroke.map((p) => p.at)), to = Math.max(...stroke.map((p) => p.at));
  const own = new Map(stroke.map((p) => [Math.round(p.at * 100), p]));
  return [...line.filter((p) => p.at < from || p.at > to), ...own.values()].sort((a, b) => a.at - b.at);
}

/* ------------------------------------------------------------------------------------------ Singing it again */

/** One go at the chosen words. The first in a list is the take as it was. */
export interface Try { file: string; seed: number; drawn?: boolean }
/** What is going on with one sung clip, kept while other tracks are looked at. */
export interface Going { singer?: string; working?: string; problem?: string; words?: Words; tries: Try[]; chosen: number; arrived?: Sung }
const QUIET: Going = { tries: [], chosen: 0 };
export const clipKey = (songPath: string, track: string, clip: string): string => `${songPath}#${track}/${clip}`;

type Sing = NonNullable<NonNullable<typeof window.mobius>['music']>['sing'];

/** Every sung clip's goings-on, by `clipKey`. Singing takes minutes, so it outlives the card that asked for it. */
export function goings(sing: () => Sing) {
  let all: ReadonlyMap<string, Going> = new Map();
  const listeners = new Set<() => void>();
  const get = (key: string): Going => all.get(key) ?? QUIET;
  const set = (key: string, change: Partial<Going>) => { all = new Map(all).set(key, { ...get(key), ...change }); listeners.forEach((l) => l()); };
  const ask = async (key: string, songPath: string, what: Parameters<NonNullable<Sing>>[1], says: string) => {
    if (get(key).working) return null;
    const call = sing();
    if (!call) { set(key, { problem: 'Singing needs the Mobius desktop app.' }); return null; }
    set(key, { working: says, problem: undefined });
    const got = await call(songPath, what).catch((e: unknown) => ({ ok: false as const, message: e instanceof Error ? e.message : String(e) }));
    set(key, { working: undefined, ...(got.ok ? {} : { problem: got.message }) });
    return got.ok ? got : null;
  };
  return {
    get, set,
    all: () => all,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    /** The whole part sung, by `card`. What comes back waits in `arrived` for the song to take it. */
    async whole(key: string, songPath: string, sung: Sung, card: SingerCard, name: string) {
      const seed = card.voice === sung.voice && card.name === sung.name ? nextSeed(sung.seed) : sung.seed;
      const singer = card.voice ? { voice: card.voice, tune: card.tune ?? {} } : undefined;
      const got = await ask(key, songPath, { notes: plain(sung.notes), lyrics: noteLyrics(sung.notes), name, seed, ...(singer ? { singer } : {}) }, `${card.name} is singing…`);
      if (!got) return;
      const { voice: _v, tune: _t, octaves: _o, ...rest } = sung;
      set(key, { singer: undefined, words: undefined, tries: [], chosen: 0, arrived: { ...rest, file: got.file, name: card.name, seed, ...(singer ?? {}), ...(got.octaves ? { octaves: got.octaves } : {}) } });
    },
    /** The chosen words sung again, to a drawn line if there is one, as one more try. The other tries stay. */
    async words(key: string, songPath: string, sung: Sung, words: Words, name: string, line?: { at: number; pitch: number }[]) {
      const now = get(key);
      const tries = now.tries.length ? now.tries : [{ file: sung.file, seed: sung.seed }];
      const seed = nextSeed(tries[tries.length - 1]!.seed);
      set(key, { words, tries });
      const singer = sung.voice ? { voice: sung.voice, tune: sung.tune ?? {} } : undefined;
      const got = await ask(key, songPath, { notes: plain(sung.notes), lyrics: noteLyrics(sung.notes), name, seed, octaves: sung.octaves ?? 0, ...(singer ? { singer } : {}), again: { file: tries[0]!.file, ...timeOfWords(sung.notes, words), ...(line?.length ? { line } : {}) } }, `${sung.name || 'The singer'} is singing those words…`);
      if (!got) return;
      const list = [...get(key).tries, { file: got.file, seed, ...(line?.length ? { drawn: true } : {}) }];
      set(key, { tries: list, chosen: list.length - 1, arrived: { ...sung, file: got.file } });
    },
  };
}
export const singing = goings(() => (typeof window === 'undefined' ? undefined : window.mobius?.music?.sing));

const plain = (notes: Sung['notes']) => notes.map(({ start, length, pitch }) => ({ start, length, pitch }));
export const nextSeed = (seed: number): number => Number((BigInt(seed) * 1103515245n + 12345n) % 2147483647n);
export const tryName = (i: number): string => ['As it was', 'Second try', 'Third try', 'Fourth try', 'Fifth try', 'Sixth try'][i] ?? `Try ${i + 1}`;

/** Gives a sung clip its new take. When someone else sings it, the clip and a track named for the old singer are named for the new one. */
export function putSung(song: Song, trackId: string, clipId: string, sung: Sung): void {
  const track = song.tracks.find((t) => t.id === trackId);
  const clip = track?.clips.find((c) => c.id === clipId);
  if (!track || !clip?.audio || !clip.sung) return;
  const was = clip.sung;
  clip.audio = { ...clip.audio, file: sung.file };
  clip.sung = sung;
  const said = (s: Sung) => `(${s.name}${movedBy(s.octaves ?? 0)})`;
  const renamed = (name: string) => name.replace(said(was), () => said(sung)).slice(0, 60);
  if (clip.name) clip.name = renamed(clip.name);
  track.name = renamed(track.name);
}

/** The sung clip a track's Singer card is about: the chosen one, else its first; null when nothing on it is singing. */
export function sungClip(clips: readonly ArrangeClip[], chosen?: string | null): (ArrangeClip & { sung: Sung }) | null {
  const all = clips.filter((c): c is ArrangeClip & { sung: Sung } => !!c.sung && c.sung.file === c.audio?.file);
  return all.find((c) => c.id === chosen) ?? all[0] ?? null;
}
