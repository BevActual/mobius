import { barBeats, freshEffectId, newEffect, parseSong, writeSong, type EffectKind, type Song } from './song-format';
import { dropLibraryItem, libraryItem, setEffect } from './studio-device-drops';

/**
 * Song templates: starting points for a new song, built from the Browser's starter clips (studio-clips.ts) and its
 * sounds, in the song's own key (Live 12 keeps a Templates label in the Browser for the same job). Each fills eight
 * bars with its parts going round, at its tempo, ready to change.
 */
export interface SongTemplate {
  id: string;
  name: string;
  /** One line on what it is, for the button's tooltip. */
  line: string;
  tempo: number;
  /** Starter clips by id, each on a track of its own, with the effects it gets. */
  parts: { clip: string; fx?: EffectKind[]; /** How loud it is (0.8 when left out). */ volume?: number; /** How deep it ducks to the first part's kick (Pump's amount). */ pump?: number }[];
  /** Main's effects. */
  main?: { kind: EffectKind; set: Record<string, number | string | boolean> }[];
}

export const TEMPLATES: readonly SongTemplate[] = [
  { id: 'band', name: 'Band', line: 'Drums, walking bass, four chords and a hook at 108', tempo: 108, parts: [{ clip: 'backbeat' }, { clip: 'walking' }, { clip: 'four-chord' }, { clip: 'hook', fx: ['reverb'] }] },
  { id: 'beat', name: 'Beat', line: 'A breakbeat, an off-beat bass and soft keys at 92', tempo: 92, parts: [{ clip: 'breakbeat', fx: ['compressor'] }, { clip: 'off-beat' }, { clip: 'circle', fx: ['reverb'] }] },
  { id: 'dance', name: 'Dance', line: 'Four on the floor, an octave bass, a dark pad and an arpeggio at 124', tempo: 124, parts: [{ clip: 'four-floor' }, { clip: 'octave-bounce' }, { clip: 'night-drive', fx: ['reverb'] }, { clip: 'arp-rise', fx: ['delay'] }] },
  { id: 'french-house', name: 'French house', line: 'A hard kick, a funk bass, a filtered disco loop and a robot that talks, all breathing with the kick, at 123', tempo: 123,
    parts: [{ clip: 'house' }, { clip: 'funk-line', volume: 0.16, pump: 0.6 }, { clip: 'filter-disco', volume: 0.32, pump: 0.8 }, { clip: 'robot-hook', volume: 0.8, pump: 0.35 }],
    main: [{ kind: 'compressor', set: { threshold: -16, ratio: 2, attack: 0.02, release: 0.12 } }, { kind: 'eq', set: { low: -1, lowFreq: 90, high: 2.5, highFreq: 5000 } }, { kind: 'limiter', set: { gain: 3, ceiling: -1, release: 0.08 } }] },
  { id: 'ambient', name: 'Ambient', line: 'A slow pad, a falling arpeggio with echoes and a half-time beat at 76', tempo: 76, parts: [{ clip: 'slow-lift', fx: ['reverb'] }, { clip: 'arp-fall', fx: ['delay', 'reverb'] }, { clip: 'half-time' }] },
];

/** The bars a template fills. */
export const TEMPLATE_BARS = 8;

/**
 * Fills `song` from template `id`: its tempo, eight bars, and a track for each part, its clip going round them, with
 * its effects. The song keeps its key and signature. Only for a song with no tracks; returns whether it was filled.
 */
export function applyTemplate(song: Song, id: string): boolean {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t || song.tracks.length) return false;
  song.tempo = t.tempo;
  song.bars = TEMPLATE_BARS;
  const length = TEMPLATE_BARS * barBeats(song);
  let first = '';
  for (const part of t.parts) {
    const item = libraryItem(`clip:${part.clip}`);
    const trackId = item ? dropLibraryItem(song, item, null) : null;
    const track = song.tracks.find((x) => x.id === trackId);
    const clip = track?.clips[0];
    if (!track || !clip) continue;
    // Round its loop for the whole song.
    clip.length = length;
    first ||= track.id;
    if (part.volume !== undefined) track.volume = part.volume;
    if (part.pump !== undefined) track.fx = [...(track.fx ?? []), setEffect('pump', { amount: part.pump, sidechain: { track: first } }, freshEffectId(track))];
    for (const kind of part.fx ?? []) track.fx = [...(track.fx ?? []), newEffect(kind, freshEffectId(track))];
  }
  song.bars = TEMPLATE_BARS;
  if (t.main) song.main = { volume: 1, ...song.main, fx: t.main.map((e, i) => setEffect(e.kind, e.set, `fx${i + 1}`)) };
  return song.tracks.length > 0;
}

/* --------------------------------------------------------------------------------------------- Your own templates */

/**
 * Your own templates (Live 12's Save Live Set As Template), kept on this computer as your presets are: a song saved
 * as it is, to start new songs from. Sounds from files stay with the song they came from, so a template keeps no
 * audio clips, frozen renders, take lanes or samples (its sampler tracks and pads are kept, empty).
 */
export interface OwnTemplate { name: string; song: string }
export const OWN_TEMPLATES_KEY = 'mobius.music.templates';
const MAX_TEMPLATES = 40;
/** The most a template's song may hold, in characters (storage on this computer is small). */
export const MAX_TEMPLATE_SIZE = 600_000;

/** The song as a template keeps it: everything but what plays from files. */
export function templateOf(song: Song): Song {
  const s = structuredClone(song);
  for (const t of s.tracks) {
    t.clips = t.clips.filter((c) => !c.audio);
    if (t.slots) t.slots = t.slots.map((c) => (c?.audio ? null : c));
    delete t.frozen;
    delete t.takes;
    delete t.takesShown;
    delete t.sampler;
    delete (t as { userTable?: unknown }).userTable;
    if (t.pads) for (const p of Object.values(t.pads)) delete p.sample;
  }
  return s;
}

/** Your templates from storage: each with a name and a song that reads. */
export function readOwnTemplates(v: unknown): OwnTemplate[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((x): OwnTemplate[] => {
    if (!x || typeof x !== 'object') return [];
    const { name, song } = x as Record<string, unknown>;
    const n = typeof name === 'string' ? name.trim().slice(0, 60) : '';
    return n && typeof song === 'string' && song.length <= MAX_TEMPLATE_SIZE && 'song' in parseSong(song) ? [{ name: n, song }] : [];
  }).slice(0, MAX_TEMPLATES);
}

/** Keeps the song as a template under a name; the same name again replaces it. A song too big to keep is refused. */
export function saveOwnTemplate(list: readonly OwnTemplate[], name: string, song: Song): OwnTemplate[] | 'too big' {
  const n = name.trim().slice(0, 60) || 'Template';
  const text = writeSong(templateOf(song));
  if (text.length > MAX_TEMPLATE_SIZE) return 'too big';
  return [...list.filter((t) => t.name.toLowerCase() !== n.toLowerCase()), { name: n, song: text }].slice(-MAX_TEMPLATES);
}

export const deleteOwnTemplate = (list: readonly OwnTemplate[], name: string): OwnTemplate[] => list.filter((t) => t.name !== name);

/** Fills an empty song from one of your templates: it becomes the song as saved. Returns whether it was filled. */
export function applyOwnTemplate(song: Song, template: OwnTemplate): boolean {
  if (song.tracks.length) return false;
  const read = parseSong(template.song);
  if (!('song' in read)) return false;
  for (const k of Object.keys(song)) delete (song as unknown as Record<string, unknown>)[k];
  Object.assign(song, read.song);
  return true;
}
