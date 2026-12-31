/**
 * Sing (docs/design/voice-designer.md, "Voice instrument in Music"): a MIDI clip's notes sung to a line of lyrics by
 * SoulX-Singer on this computer (crates/mobius-host/src/apps/music/sing.rs), one word a note. The sung part goes on a new audio
 * track under the clip's, where the clip is, and the clip is muted, as Change voice does.
 */
import { MOBIUS_VOICE, NANO_BASE_VOICES, type MyVoice, type SpeakTune } from '@mobius/shared';
import { freshTrackId, playedNotes, type ArrangeClip, type Song, type Sung, type Track } from './song-format';

/** A note to sing, in seconds from the clip's start. */
export interface SungNote { start: number; length: number; pitch: number; /** The word written on the note, if any. */ word?: string }

/**
 * The notes a clip plays (round its loop, cut at its end), in seconds from its start at `tempo`: one line, so of notes
 * starting together only the highest is sung.
 */
export function singNotes(clip: ArrangeClip, tempo: number): SungNote[] {
  const beat = 60 / (tempo > 0 ? tempo : 120);
  const top = new Map<number, SungNote>();
  for (const n of playedNotes(clip)) {
    if (n.length <= 0) continue;
    const at = Math.round((n.start - clip.start) * 1e6) / 1e6;
    const had = top.get(at);
    if (!had || n.pitch > had.pitch) top.set(at, { start: at * beat, length: n.length * beat, pitch: n.pitch, ...(n.word ? { word: n.word } : {}) });
  }
  return [...top.values()].sort((a, b) => a.start - b.start);
}

/**
 * The lyrics written on the notes themselves, one a note in the order they're sung, a note with none holding the word
 * before (`-`); empty when no note has a word.
 */
export function noteLyrics(notes: readonly SungNote[]): string {
  if (!notes.some((n) => n.word)) return '';
  return notes.map((n) => n.word ?? '-').join(' ').replace(/(\s-)+$/, '');
}

/** The notes with the lyrics written on them, one word a note in order: a dash, or no word left, holds the one before. */
export function wordsOnNotes(notes: readonly SungNote[], lyrics: string): SungNote[] {
  const words = lyrics.split(/\s+/).filter(Boolean);
  return notes.map(({ start, length, pitch }, i) => ({ start, length, pitch, ...(words[i] && !/^[-_]+$/.test(words[i]) ? { word: words[i].slice(0, 40) } : {}) }));
}

/** How many words the lyrics give: one a note, `-` or `_` holding the word before. */
export const lyricWords = (lyrics: string): number => lyrics.split(/\s+/).filter(Boolean).length;

/** A voice Mobius speaks in, made a singer (crates/mobius-host/src/apps/music/singer.rs). `label` is said in the list, `short` in names. */
export interface Singer { id: string; label: string; short: string; singer: { voice: string; tune: SpeakTune } }

/** Every voice that can sing: the ones made here first, newest first, then Mobius's own. Only its own voice family can, so another service's voice is left out. */
export function singers(mine: readonly MyVoice[]): Singer[] {
  return [
    ...mine.filter((v) => v.voice === MOBIUS_VOICE || v.voice.startsWith('nano:')).map((v) => ({ id: `mine:${v.name}`, label: `${v.name} (yours)`, short: v.name, singer: { voice: v.voice, tune: v.tune } })).reverse(),
    { id: MOBIUS_VOICE, label: 'Mobius', short: 'Mobius', singer: { voice: MOBIUS_VOICE, tune: {} } },
    ...NANO_BASE_VOICES.map((v) => ({ id: `nano:${v.id}`, label: v.label, short: v.label.replace(/ \(.*$/, ''), singer: { voice: `nano:${v.id}`, tune: {} } })),
  ];
}

/** How a take moved to where its singer sings easily is told, after the singer's name: nothing when it is as written. */
export const movedBy = (octaves: number): string =>
  octaves === 0 ? '' : `, ${Math.abs(octaves) === 1 ? 'an octave' : `${Math.abs(octaves)} octaves`} ${octaves < 0 ? 'lower' : 'higher'}`;

/**
 * Puts the sung part on a new audio track after the clip's track: one clip where the MIDI clip is and as long,
 * sounding the new file from its start. The MIDI clip is muted. Returns the new track's id, or null when the clip is
 * gone. With `sung`, what it sings is kept on the clip, so it can be sung again from its Singer card.
 */
export function addSungTrack(song: Song, trackId: string, clipId: string, file: string, name: string, sung?: Omit<Sung, 'file' | 'from'>): string | null {
  const at = song.tracks.findIndex((t) => t.id === trackId);
  const source = song.tracks[at];
  const clip = source?.clips.find((c) => c.id === clipId);
  if (!source || !clip || clip.audio) return null;
  const id = freshTrackId(song);
  const own: ArrangeClip = { id: 'c1', start: clip.start, length: clip.length, name: name.slice(0, 60), notes: [], audio: { file }, ...(sung ? { sung: { ...sung, file, from: { track: trackId, clip: clipId } } } : {}) };
  const track: Track = { id, name: name.slice(0, 60), kind: 'audio', instrument: source.instrument, volume: source.volume, pan: source.pan, muted: false, solo: false, color: source.color, clips: [own], ...(source.group ? { group: source.group } : {}) };
  song.tracks.splice(at + 1, 0, track);
  clip.muted = true;
  return id;
}
