import { CLIP_BARS, MAX_SCENES, barBeats, type Clip, type Song, type SongNote } from './song-format';

/**
 * Recording into Session slots, as Live does (Live 12 manual, 19.3.2 "Recording Into Session Slots" and 19.3.3
 * "Overdub Recording MIDI Patterns"): an armed track's empty slot gets a Clip Record button; recording runs until the
 * clip's Launch button is pressed, when it goes straight into loop playback. Session Record records into a slot of the
 * armed track, or, on a clip it is playing, overdubs: what is played is added into the looping clip, and pressing it
 * again goes back to playback. An armed audio track records its input into a slot the same way (19.3.2): the take
 * becomes an audio clip there, warped at the song's tempo, and loops from when its slot was launched.
 */

/** A take going into a Session slot: a new clip growing as it records, or notes added into a playing clip. */
export interface SessionTake { trackId: string; slot: number; overdub: boolean }

/** The longest a clip records for before it stops by itself: the longest clip there is. */
export const RECORD_BARS = CLIP_BARS[CLIP_BARS.length - 1]!;

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** Whether a track can record notes into its slots: a MIDI track that is not frozen. */
export const recordsNotes = (t: { kind?: string; frozen?: unknown } | undefined): boolean => !!t && !t.kind && !t.frozen;
/** Whether a track records its sound input into its slots: an audio track that is not frozen. */
export const recordsAudio = (t: { kind?: string; frozen?: unknown } | undefined): boolean => !!t && t.kind === 'audio' && !t.frozen;
/** Whether a track can record into its slots at all. */
export const recordsIntoSlots = (t: { kind?: string; frozen?: unknown } | undefined): boolean => recordsNotes(t) || recordsAudio(t);

/**
 * Puts a new clip in an empty slot for a take: empty, as long as the longest clip while it records. Returns false when
 * the slot is taken or the track can't record notes.
 */
export function startSessionTake(song: Song, trackId: string, slot: number): boolean {
  const t = song.tracks.find((x) => x.id === trackId);
  if (!recordsIntoSlots(t) || slot < 0) return false;
  const slots = t!.slots ?? [];
  if (slots[slot]) return false;
  while (slots.length <= slot) slots.push(null);
  slots[slot] = { name: t!.name.slice(0, 60), bars: RECORD_BARS, notes: [] };
  t!.slots = slots;
  return true;
}

/**
 * A note played into a take, in the clip's own beats: `held` from `start` to `end` in beats of the Session's clock,
 * the clip going round from `from` every `length` beats. Overdubbing, it lands where it was heard in the loop;
 * a new clip's notes run on from its start (a key pressed before it started counts from its start).
 */
export function takeNote(held: { pitch: number; start: number; velocity: number }, end: number, from: number, length: number, overdub: boolean): SongNote | null {
  if (length <= 0 || end < from) return null;
  let start = held.start - from;
  if (overdub) start = ((start % length) + length) % length;
  else start = Math.max(0, start);
  if (start >= length) return null;
  const heard = Math.max(1 / 16, end - Math.max(held.start, from));
  return { pitch: held.pitch, start: r4(start), length: r4(Math.min(heard, length - start)), velocity: r4(Math.max(0, Math.min(1, held.velocity))) };
}

/**
 * Ends a new clip's take after `played` beats: it keeps the bars it recorded, made up to the next clip length there is
 * (1, 2, 4, 8 or 16 bars), and the notes in them. An overdub's clip keeps its length.
 */
export function finishSessionTake(song: Song, take: SessionTake, played: number): void {
  if (take.overdub) return;
  const c = song.tracks.find((t) => t.id === take.trackId)?.slots?.[take.slot];
  if (!c) return;
  const per = barBeats(song);
  const lastNote = c.notes.reduce((m, n) => Math.max(m, n.start + 1e-6), 0);
  const want = Math.max(1, Math.ceil((Math.max(played, lastNote) - 1e-6) / per));
  c.bars = CLIP_BARS.find((b) => b >= want) ?? RECORD_BARS;
  c.notes = c.notes.filter((n) => n.start < c.bars * per).map((n) => ({ ...n, length: r4(Math.min(n.length, c.bars * per - n.start)) }));
}

/**
 * Where Session Record records (19.3.2, 19.3.3) on the armed track: overdubbing the clip it is playing, else into the
 * chosen slot when empty, else its first empty slot (a new scene's when every scene has a clip). Null when the track
 * can't record notes, or every scene there can be is full.
 */
export function sessionRecordTarget(song: Song, trackId: string, playingSlot: number | null, chosen: number | null, scenes: number): { slot: number; overdub: boolean } | null {
  const t = song.tracks.find((x) => x.id === trackId);
  if (!recordsIntoSlots(t)) return null;
  // Audio is never overdubbed (19.3.3 is for MIDI): it goes into an empty slot.
  if (recordsNotes(t) && playingSlot !== null && t!.slots?.[playingSlot]) return { slot: playingSlot, overdub: true };
  if (chosen !== null && chosen < scenes && !t!.slots?.[chosen]) return { slot: chosen, overdub: false };
  for (let i = 0; i < scenes; i++) if (!t!.slots?.[i]) return { slot: i, overdub: false };
  return scenes < MAX_SCENES ? { slot: scenes, overdub: false } : null;
}

/** A take of an audio track's input as the engine saved it: the file, the beat it started at, how far into the file
 *  that beat is (seconds), and how long it is (seconds). */
export interface InputTake { file: string; start: number; offset: number; seconds: number }

/**
 * The clip an audio take makes in its slot (19.3.2): it plays the file from the beat its slot was launched (`launch`, on
 * the Session's clock), for whole bars made up to the next clip length there is (1, 2, 4, 8 or 16 bars), warped at the
 * song's tempo (Beats, Live's mode for rhythm and most recordings, 9.3.1) so it keeps time if the tempo changes. Null
 * when nothing was recorded after the launch.
 */
export function audioTakeClip(take: InputTake, launch: number, tempo: number, perBar: number, name: string): Clip | null {
  if (!(tempo > 0) || !(perBar > 0)) return null;
  const offset = take.offset + Math.max(0, launch - take.start) * (60 / tempo);
  const heard = take.offset + take.seconds - offset;
  if (!(heard > 0.01)) return null;
  const want = Math.max(1, Math.ceil((heard * tempo) / 60 / perBar - 1e-6));
  const bars = CLIP_BARS.find((b) => b >= want) ?? RECORD_BARS;
  return { name: name.slice(0, 60), bars, notes: [], audio: { file: take.file, ...(offset > 1e-4 ? { offset: Math.round(offset * 1e4) / 1e4 } : {}), warp: true, mode: 'beats', bpm: tempo } };
}
