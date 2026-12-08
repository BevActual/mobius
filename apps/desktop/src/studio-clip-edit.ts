/**
 * Arrangement edits from Live 12 that Music lacked: Split (Ctrl+E) cuts a clip in two at the playhead, Crop Clip
 * (Ctrl+Shift+J) keeps only what a MIDI clip plays, Duplicate Loop doubles a MIDI clip's loop with its notes copied
 * into the new half, and Flatten turns a frozen track into an audio track playing its freeze file.
 */
import { recordOver } from './studio-view';
import { barBeats, type ArrangeClip, type Automation, type Song, type SongNote, type Track } from './song-format';

const beat4 = (v: number) => Math.round(v * 1e4) / 1e4;

/**
 * The clip with id `id` cut in two at song beat `at` (Live 12, 6.4 "Split"): the later part keeps playing from the
 * same place in its notes or sound, and gets id `newId`. Null when `at` is not inside the clip.
 */
export function splitClip(clips: readonly ArrangeClip[], id: string, at: number, tempo: number, newId: string): ArrangeClip[] | null {
  const c = clips.find((x) => x.id === id);
  if (!c || at <= c.start + 1e-6 || at >= c.start + c.length - 1e-6) return null;
  const others = clips.filter((x) => x.id !== id);
  const cut = recordOver([c], at, at, tempo, () => newId);
  // recordOver keeps the first piece's id for the earlier part when the cut is inside it.
  return [...others, ...cut].sort((a, b) => a.start - b.start);
}

/**
 * Crop Clip: a MIDI clip keeps only the notes it plays, moved so its own time starts at 0. A looped one keeps its
 * loop's notes (the loop then runs from 0, and its start marker keeps its place in it); a plain one keeps those from its
 * start marker for its length. Null when there is nothing to take away (an audio clip, or one already cropped).
 */
export function cropClip(c: ArrangeClip): ArrangeClip | null {
  if (c.audio) return null;
  const from = c.loop ? c.loop.start : c.offset ?? 0;
  const to = c.loop ? c.loop.end : (c.offset ?? 0) + c.length;
  const kept = c.notes.filter((n) => n.start >= from - 1e-9 && n.start < to - 1e-9);
  if (from === 0 && kept.length === c.notes.length && (c.loop || !c.offset)) return null;
  const notes: SongNote[] = kept.map((n) => ({ ...n, start: beat4(n.start - from), length: Math.min(n.length, beat4(to - n.start)) }));
  const out: ArrangeClip = { ...c, notes };
  if (c.loop) {
    out.loop = { start: 0, end: beat4(to - from) };
    const offset = beat4((c.offset ?? from) - from);
    if (offset > 0) out.offset = offset; else delete out.offset;
  } else delete out.offset;
  return out;
}

/** Duplicate Loop: a looped MIDI clip's loop made twice as long, its notes copied into the new half. */
export function duplicateLoop(c: ArrangeClip): ArrangeClip | null {
  if (c.audio || !c.loop) return null;
  const { start, end } = c.loop;
  const len = end - start;
  if (len <= 0 || end + len > 4096) return null;
  const inLoop = c.notes.filter((n) => n.start >= start - 1e-9 && n.start < end - 1e-9);
  // Notes past the loop's end were silent; they would land in the new half, so they go.
  const before = c.notes.filter((n) => n.start < end - 1e-9);
  const copies = inLoop.map((n) => ({ ...n, start: beat4(n.start + len) }));
  return { ...c, loop: { start, end: beat4(end + len) }, notes: [...before, ...copies].sort((a, b) => a.start - b.start || a.pitch - b.pitch) };
}

/** Automation a flattened track keeps: its mixer's (volume, pan and sends); the rest moved what is now in the sound. */
const MIXER = (name: string) => name === 'volume' || name === 'pan' || name.startsWith('send:');

/**
 * Flatten (Live 12, 38.1.4): a frozen track becomes an audio track playing its freeze file from the song's start, as
 * the file was rendered (not warped), `seconds` long. Its instrument, clips, effects and their automation are in the
 * sound now, so they go; its name, colour, mixer, sends, group and mixer automation stay. Null when it is not frozen
 * or the file's length is not known.
 */
export function flattenTrack(song: Song, trackId: string): Track | null {
  const t = song.tracks.find((x) => x.id === trackId);
  const fz = t?.frozen;
  if (!t || !fz || !fz.seconds || fz.seconds <= 0) return null;
  const length = beat4((fz.seconds * song.tempo) / 60);
  const clip: ArrangeClip = { id: 'c1', start: 0, length, name: `${t.name} Flattened`.slice(0, 60), notes: [], audio: { file: fz.file, warp: false } };
  const auto: Automation | undefined = t.auto ? Object.fromEntries(Object.entries(t.auto).filter(([k]) => MIXER(k))) as Automation : undefined;
  const autoOff = t.autoOff?.filter(MIXER);
  const flat: Track = {
    id: t.id, name: t.name, kind: 'audio', instrument: t.instrument, volume: t.volume, pan: t.pan, muted: t.muted, solo: t.solo, color: t.color, clips: [clip],
    ...(t.sends ? { sends: t.sends } : {}), ...(t.group ? { group: t.group } : {}),
    ...(auto && Object.keys(auto).length ? { auto } : {}), ...(autoOff?.length ? { autoOff } : {}),
  };
  const at = song.tracks.indexOf(t);
  song.tracks[at] = flat;
  // The render runs past the song's end by its echo and reverb tail: the song grows to hold it, or the tail is cut off.
  const need = Math.ceil(length / barBeats(song) - 1e-9);
  if (need > song.bars) song.bars = Math.min(512, need);
  return flat;
}
