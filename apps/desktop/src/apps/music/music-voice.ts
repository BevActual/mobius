/**
 * Change voice (docs/design/voice-designer.md, "Where it shows"): an audio clip's take sung again in the voice of
 * another stretch of sound, by SoulX-Singer on this computer (crates/mobius-host/src/apps/music/change_voice.rs). The new take
 * goes on a new audio track under the source, the source clip muted, as Separate Stems does. Works best on a voice on
 * its own, such as a Vocals stem.
 */
import { stretchOf } from './studio-stems';
import { freshTrackId, type ArrangeClip, type ClipAudio, type Song, type Track } from './song-format';

/** A stretch of sound to take a voice from: another audio clip of the song's, by what it plays. */
/** `short` is its track's name, for naming what is made from it. */
export interface VoiceSource { id: string; label: string; short: string; file: string; start: number; seconds: number }

/** The song's other audio clips, each a voice to sing in, named by track and clip. */
export function voiceSources(song: Song, trackId: string, clipId: string): VoiceSource[] {
  const out: VoiceSource[] = [];
  for (const t of song.tracks) {
    for (const c of t.clips) {
      if (!c.audio || (t.id === trackId && c.id === clipId)) continue;
      const span = stretchOf(c as ArrangeClip & { audio: ClipAudio }, song.tempo);
      out.push({ id: `${t.id}/${c.id}`, label: c.name && c.name !== t.name ? `${t.name}: ${c.name}` : t.name, short: t.name, file: c.audio.file, ...span });
    }
  }
  return out;
}

/**
 * Puts the changed take on a new audio track after the source track: a clip where the source clip is and as it plays
 * (loop, gain, transpose, warp by tempo), sounding the new file from its start; warp markers and pitch-editor moves are
 * of the old file, so they are left off. The source clip is muted. Returns the new track's id, or null when the clip is
 * gone.
 */
export function addVoiceTrack(song: Song, trackId: string, clipId: string, file: string, voice: string): string | null {
  const at = song.tracks.findIndex((t) => t.id === trackId);
  const source = song.tracks[at];
  const clip = source?.clips.find((c) => c.id === clipId);
  if (!source || !clip?.audio) return null;
  const { markers: _m, tune: _t, offset: _o, ...keep } = clip.audio;
  const label = clip.name ?? source.name;
  const id = freshTrackId(song);
  const own: ArrangeClip = { ...structuredClone(clip), id: 'c1', name: `${label} (${voice})`.slice(0, 60), audio: { ...keep, file } };
  delete own.muted;
  const track: Track = { id, name: `${source.name} (${voice})`.slice(0, 60), kind: 'audio', instrument: source.instrument, volume: source.volume, pan: source.pan, muted: false, solo: false, color: source.color, clips: [own], ...(source.group ? { group: source.group } : {}) };
  song.tracks.splice(at + 1, 0, track);
  clip.muted = true;
  return id;
}
