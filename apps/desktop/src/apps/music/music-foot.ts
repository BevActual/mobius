/** What the foot of the song works out (MusicFoot.tsx): the notes sounding now, where its keyboard starts, and how much room a track has around it. */
import { freshEffectId, newEffect, noteName, playedNotes, type Effect, type SongNote, type Track } from './song-format';
import { override } from './music-auto';

type Reverb = Extract<Effect, { kind: 'reverb' }>;

/** The pitches a track plays at a beat of the song, for the keys that light as it plays. */
export function soundingAt(track: Pick<Track, 'clips'>, beat: number): Set<number> {
  const now = new Set<number>();
  for (const c of track.clips) {
    if (c.muted || c.audio || beat < c.start || beat >= c.start + c.length) continue;
    for (const n of playedNotes(c)) if (beat >= n.start && beat < n.start + n.length) now.add(n.pitch);
  }
  return now;
}

/** The C the keyboard starts from, so what the track plays is in sight: three octaves round the middle of its notes. */
export function keysFrom(notes: readonly Pick<SongNote, 'pitch'>[], octaves = 3): number {
  if (notes.length === 0) return 48;
  const pitches = notes.map((n) => n.pitch).sort((a, b) => a - b);
  const middle = pitches[Math.floor(pitches.length / 2)]!;
  return Math.max(0, Math.min(108 - octaves * 12 + 12, Math.round((middle - octaves * 6) / 12) * 12));
}

/** The keys of a keyboard from a pitch up: each white key, with the black one after it. */
export function keyboardOf(from: number, octaves = 3): { pitch: number; name: string; black?: { pitch: number; name: string } }[] {
  return Array.from({ length: octaves }, (_, o) => [0, 2, 4, 5, 7, 9, 11].map((step) => {
    const pitch = from + o * 12 + step;
    return { pitch, name: noteName(pitch), ...(step === 4 || step === 11 ? {} : { black: { pitch: pitch + 1, name: noteName(pitch + 1) } }) };
  })).flat();
}

/** The reverb the Space knob turns: the track's last one, as that is the room everything before it is in. */
const reverbOf = (t: Pick<Track, 'fx'>): Reverb | undefined => [...(t.fx ?? [])].reverse().find((e): e is Reverb => e.kind === 'reverb');

/** How much room is around a track, 0 to 1: none without a reverb, or with it switched off. */
export function spaceOf(t: Pick<Track, 'fx'>): number { const r = reverbOf(t); return r && r.on ? r.mix : 0; }

/** Turns a track's room up or down. The first turn up puts a reverb at the end of its effects; nothing is added before that. */
export function setSpace(t: Track, amount: number): void {
  const r = reverbOf(t);
  if (r) { if (amount > 0) r.on = true; r.mix = amount; override(t, `fx:${r.id}:mix`); return; }
  if (amount <= 0) return;
  t.fx = [...(t.fx ?? []), { ...newEffect('reverb', freshEffectId(t)), mix: amount } as Reverb];
}
