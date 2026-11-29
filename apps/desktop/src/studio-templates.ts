import { barBeats, freshEffectId, newEffect, type EffectKind, type Song } from './song-format';
import { dropLibraryItem, libraryItem } from './studio-device-drops';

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
  parts: { clip: string; fx?: EffectKind[] }[];
}

export const TEMPLATES: readonly SongTemplate[] = [
  { id: 'band', name: 'Band', line: 'Drums, walking bass, four chords and a hook at 108', tempo: 108, parts: [{ clip: 'backbeat' }, { clip: 'walking' }, { clip: 'four-chord' }, { clip: 'hook', fx: ['reverb'] }] },
  { id: 'beat', name: 'Beat', line: 'A breakbeat, an off-beat bass and soft keys at 92', tempo: 92, parts: [{ clip: 'breakbeat', fx: ['compressor'] }, { clip: 'off-beat' }, { clip: 'circle', fx: ['reverb'] }] },
  { id: 'dance', name: 'Dance', line: 'Four on the floor, an octave bass, a dark pad and an arpeggio at 124', tempo: 124, parts: [{ clip: 'four-floor' }, { clip: 'octave-bounce' }, { clip: 'night-drive', fx: ['reverb'] }, { clip: 'arp-rise', fx: ['delay'] }] },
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
  for (const part of t.parts) {
    const item = libraryItem(`clip:${part.clip}`);
    const trackId = item ? dropLibraryItem(song, item, null) : null;
    const track = song.tracks.find((x) => x.id === trackId);
    const clip = track?.clips[0];
    if (!track || !clip) continue;
    // Round its loop for the whole song.
    clip.length = length;
    for (const kind of part.fx ?? []) track.fx = [...(track.fx ?? []), newEffect(kind, freshEffectId(track))];
  }
  song.bars = TEMPLATE_BARS;
  return song.tracks.length > 0;
}
