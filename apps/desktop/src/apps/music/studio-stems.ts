/**
 * Separate Stems to New Audio Tracks (Live 12 manual, ch. 22 "Stem Separation"): an audio clip's sound split by Demucs
 * on this computer (crates/mobius-host/src/apps/music/stems.rs) into vocals, drums, bass and the rest, each a clip on a new audio
 * track in a new group in the source track's colour, the source clip switched off (Live: "the source clip is
 * deactivated to avoid doubled output").
 */
import { groupTracks } from './studio-groups';
import { freshTrackId, ownLength, type ArrangeClip, type ClipAudio, type Song, type Track } from './song-format';

export type Stem = 'vocals' | 'drums' | 'bass' | 'other';
/** The stems, as Live names and orders them. */
export const STEM_NAMES: { stem: Stem; name: string }[] = [
  { stem: 'vocals', name: 'Vocals' },
  { stem: 'drums', name: 'Drums' },
  { stem: 'bass', name: 'Bass' },
  { stem: 'other', name: 'Others' },
];
export interface MadeStem { stem: Stem; name: string; file: string }

/**
 * The stretch of the clip's file it plays, in seconds: from its offset, for its own length in beats (to the end of its
 * loop) at the file's tempo when warped by one, else the song's. Only this is split, as Live splits only what is
 * between the clip's markers.
 */
export function stretchOf(clip: Pick<ArrangeClip, 'length' | 'loop' | 'offset'> & { audio: ClipAudio }, tempo: number): { start: number; seconds: number } {
  const a = clip.audio;
  const beat = 60 / (a.warp && a.bpm ? a.bpm : tempo);
  return { start: Math.max(0, a.offset ?? 0), seconds: ownLength(clip) * beat };
}

/**
 * Puts the stems on new audio tracks after the source track, each with a clip where the source clip is and as it
 * plays (its loop, markers in beats, gain, transpose and warp by tempo), sounding its stem from the start. Warp markers
 * and pitch-editor moves are of the whole file, so they are left off. Two or more stems go in a new group named after
 * the clip, in the source track's colour; the source clip is muted. Returns the new tracks' ids, or [] when the clip
 * is gone.
 */
export function addStemTracks(song: Song, trackId: string, clipId: string, stems: readonly MadeStem[]): string[] {
  const at = song.tracks.findIndex((t) => t.id === trackId);
  const source = song.tracks[at];
  const clip = source?.clips.find((c) => c.id === clipId);
  if (!source || !clip?.audio || stems.length === 0) return [];
  const { markers: _m, tune: _t, offset: _o, ...keep } = clip.audio;
  const label = clip.name ?? source.name;
  const made: Track[] = [];
  for (const s of stems) {
    const id = freshTrackId({ ...song, tracks: [...song.tracks, ...made] });
    const own: ArrangeClip = { ...structuredClone(clip), id: 'c1', name: `${label} ${s.name}`.slice(0, 60), audio: { ...keep, file: s.file } };
    delete own.muted;
    made.push({ id, name: `${s.name}`.slice(0, 60), kind: 'audio', instrument: source.instrument, volume: 0.8, pan: 0, muted: false, solo: false, color: source.color, clips: [own], ...(source.group ? { group: source.group } : {}) });
  }
  song.tracks.splice(at + 1, 0, ...made);
  clip.muted = true;
  if (made.length > 1) {
    const group = groupTracks(song, made.map((t) => t.id));
    const g = song.groups?.find((x) => x.id === group);
    if (g) { g.name = `${label} Stems`.slice(0, 60); g.color = source.color; }
  }
  return made.map((t) => t.id);
}
