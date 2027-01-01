/** The track and clip that are open, and their notes as the notes editor shows them. */
import { barBeats, type Effect, type StackEffect, type PluginEffect, builtinDevice, type Clip, keyPitches, drumRows, trackNotes, noteName, firstPass, playedNotes, type SongNote, type Track, putNotes, type Song } from '../song-format';
import type { Device } from '../device-format';
import { sungClip } from '../studio-singer';
import { loopedNotes, MAX_SHOWN, focusOn } from '../studio-multiclip';
import { DEVICES_CHANGED } from '../studio-library';
import { isBlack, spellIn, stepOctave, scaleRows, moveNotes } from '../studio-view';
import { foldedRows } from '../studio-fold';
import { DRUM_ROW_H, VEL_H, ENV_H, ROW_H, DRUM_KEYS_W, KEYS_W, MELODY_TOP, MELODY_BOTTOM, ROLL_BEAT_W, HEAD_W, BEAT_MIN } from './parts';
import type { WithSongInEngine } from './useSongInEngine';

type Before = Omit<WithSongInEngine, 'song'> & { song: Song };

export function notesInView(w: Before) {
  const {
    song, selected, change, bench, view, clipAt, sessionNow, beat, openClip, editorH, fold, zoom, laneW, beatW, held,
    stepOct, picked, shownWith, setShownWith, setSelected, setPicked,
  } = w;
  const track = song.tracks.find((t) => t.id === selected) ?? song.tracks[0] ?? null;
  const perBar = barBeats(song);
  const total = song.bars * perBar;
  /** A new time signature: lengths in beats stay as they are, so notes keep their places; 4/4 is written as none. */
  const setSignature = (beats: number, unit: number) => change((s) => { if (beats === 4 && unit === 4) delete s.signature; else s.signature = [beats, unit]; }, 'signature');
  // The Workbench shows its effect while that track stays chosen and the effect is still on it.
  const benchFx = bench && track && bench.track === track.id ? track.fx?.find((e): e is Exclude<Effect, StackEffect | PluginEffect> => e.id === bench.fx && e.kind !== 'stack' && e.kind !== 'plugin') ?? null : null;
  // A notes device in the track's MIDI effects, opened as `midi:<place in the chain>`, or a control device among its
  // modulators, as `mod:<place>`.
  const benchMidi = (() => {
    if (!bench || !track || bench.track !== track.id) return null;
    const [where, place] = bench.fx.split(':');
    const at = Number(place);
    const e = where === 'midi' ? track.midiFx?.[at] : where === 'mod' ? track.mods?.[at] : undefined;
    return e?.kind === 'device' ? { at, where: where as 'midi' | 'mod', effect: e } : null;
  })();
  // Save to library: a copy kept in Devices for the Browser to put on any track.
  const saveDevice = async (d: Device): Promise<string> => {
    const api = window.mobius.songs;
    if (!api?.saveDevice) return 'The library needs Music’s own engine.';
    const r = await api.saveDevice(JSON.stringify(d));
    if (!('ok' in r) || !r.ok) return `Couldn’t save it: ${'message' in r ? r.message : 'unknown'}`;
    window.dispatchEvent(new Event(DEVICES_CHANGED));
    return `Saved to the library as ${r.file.replace(/\.json$/, '')}`;
  };
  // The track's instrument device, opened as `instrument`.
  const benchInstrument = bench && track && bench.track === track.id && bench.fx === 'instrument' && track.instrument === 'device' && track.kind !== 'plugin' ? track.device ?? null : null;
  // The device the Workbench draws: the song's own, or the parts a built-in effect is made of (none for those it can't draw yet).
  const benchDevice = benchFx ? (benchFx.kind === 'device' ? benchFx.device : builtinDevice(benchFx)) : null;
  // In the Session view the bottom area edits the chosen clip, which goes round on its own length.
  const clip: Clip | null = view === 'session' && track && clipAt !== null ? (track.slots?.[clipAt] ?? null) : null;
  const span = clip ? clip.bars * perBar : total;
  const spanBars = Math.round(span / perBar);
  // Where the playhead is in what the bottom area shows: the clip's own time round, or nowhere when it is not playing.
  const clipPlaying = clip && track ? sessionNow.playing[track.id] : undefined;
  const rollBeat = view === 'arrange' ? beat : clip && clipPlaying && clipPlaying.slot === clipAt ? (((beat - clipPlaying.start) % span) + span) % span : -1;
  /** The sung clip the track's Singer card is about. */
  const sungHere = view === 'arrange' && track?.kind === 'audio' && !track.frozen ? sungClip(track.clips, openClip) : null;
  const arrClip = !clip && view === 'arrange' && track ? track.clips.find((c) => c.id === openClip) ?? null : null;
  const inKey = keyPitches(song.key);
  const drums = track?.instrument === 'drums';
  // The drums in use (the kit's six, and any other pad played or given a sound), top to bottom.
  const drumList = drums ? drumRows(track, clip ? clip.notes : track ? trackNotes(track) : []) : [];
  // Drum rows grow to fill the editor (there are only a few), up to a comfortable pad size.
  // The list fits its tracks and the row for adding one after them.
  const rowH = drums ? Math.max(DRUM_ROW_H, Math.min(40, Math.floor((editorH - 38 - VEL_H - ((clip ?? arrClip) ? ENV_H : 0) - 2) / drumList.length))) : ROW_H;
  const keysW = drums ? DRUM_KEYS_W : KEYS_W;
  const melodyRows = foldedRows(MELODY_TOP, MELODY_BOTTOM, fold, inKey, (clip ? clip.notes : track ? trackNotes(track) : []).map((n) => n.pitch));
  const rows = drums ? drumList.map((d) => ({ pitch: d.pitch, label: d.name, shade: false, black: false, c: true })) : melodyRows.map((p) => ({ pitch: p, label: noteName(p), shade: !inKey.has(p % 12), black: isBlack(p), c: p % 12 === 0 }));
  const rowOf = (pitch: number) => rows.findIndex((r) => r.pitch === pitch);
  // A clip's notes fill the editor's width, so a one-bar clip is not a strip at the left; the song's notes keep their scale.
  const rbw = clip ? Math.max(ROLL_BEAT_W * zoom, (laneW + HEAD_W - keysW) / span) : ROLL_BEAT_W * zoom;
  // The arrangement fits the whole song across the window, then zooms in from there.
  const bw = Math.max(BEAT_MIN, laneW / total) * zoom;
  beatW.current = view === 'arrange' ? bw : 0;
  // Worked out on each render: this is after the early returns above, where no hook may be.
  const notes = clip ? clip.notes : track ? trackNotes(track) : [];
  // The Arrange clip opened from its block, while it's still there and the notes editor shows Arrange.
  // A looped clip's later passes, drawn faintly after its first: they play what the first pass holds, and change with it.
  const echoes = !clip && track ? track.clips.flatMap((c) => {
    if (!c.loop) return [];
    const pass = firstPass(c);
    const edge = c.start + pass.to - pass.from;
    return playedNotes(c).filter((n) => n.start >= edge - 1e-9);
  }) : [];
  const heldPitches = new Set(held.values());
  const lastHeld = [...held.values()].at(-1);
  const heldName = lastHeld === undefined ? null : spellIn(lastHeld, song.key);
  // Steps: a row per drum, or for a melody a row per note of the key across two octaves, from the octave picked.
  const octave = track ? (stepOct[track.id] ?? stepOctave(notes, track.instrument === 'bass' ? 2 : 4)) : 4;
  const stepRows = drums ? drumList.map((d) => ({ id: String(d.pitch), name: d.name })) : scaleRows(inKey, octave).map((p) => ({ id: String(p), name: spellIn(p, song.key) }));
  const pickedNotes = notes.filter((_, i) => picked.has(i));
  // The other tracks shown with this one (10.8): in Arrange their notes where they play; in Session the clip in the same
  // scene, going round until it lines up with this one. Audio tracks have no notes to show.
  const others = track && (view === 'arrange' || clip) ? shownWith.filter((id) => id !== track.id).flatMap((id) => {
    const t = song.tracks.find((x) => x.id === id);
    if (!t || t.kind === 'audio') return [];
    if (view === 'arrange') return [{ track: t, notes: trackNotes(t) }];
    const c = clipAt !== null ? t.slots?.[clipAt] : null;
    return c ? [{ track: t, notes: loopedNotes(c.notes, c.bars * perBar, span) }] : [];
  }).slice(0, MAX_SHOWN - 1) : [];
  /** Edits `id`'s notes from now on, the track edited until now staying in view. */
  const editOther = (id: string) => { if (!track) return; setShownWith((s) => focusOn(s, track.id, id)); setSelected(id); setPicked(new Set()); };

  const setNotes = (fn: (n: SongNote[]) => { notes: SongNote[]; picked: Set<number> } | SongNote[], tag = '', also?: (t: Track) => void) => {
    if (!track) return;
    const after: { picked: Set<number> | null } = { picked: null };
    change((s) => {
      const t = s.tracks.find((x) => x.id === track.id);
      if (!t) return;
      const c = clip && clipAt !== null ? t.slots?.[clipAt] : null;
      const out = fn(c ? c.notes : trackNotes(t));
      // Arrange's notes go back into the track's clips: each into the clip it starts in, new clips for the rest.
      const put = (v: SongNote[]) => { if (c) c.notes = v; else t.clips = putNotes(t.clips, v, s.bars); };
      if (Array.isArray(out)) put(out); else { put(out.notes); after.picked = out.picked; }
      also?.(t);
    }, tag);
    if (after.picked) setPicked(after.picked);
  };
  /** Moves by rows rather than semitones, so drums step from one drum to the next. */
  const moveByRows = (db: number, dr: number) => setNotes((n) => {
    const moved = moveNotes(n, picked, db, 0, span);
    if (dr === 0) return moved;
    const can = moved.notes.every((x, i) => !moved.picked.has(i) || (rowOf(x.pitch) + dr >= 0 && rowOf(x.pitch) + dr < rows.length));
    if (!can) return moved;
    return { notes: moved.notes.map((x, i) => (moved.picked.has(i) ? { ...x, pitch: rows[rowOf(x.pitch) + dr]!.pitch } : x)), picked: moved.picked };
  });
  return {
    track, perBar, total, setSignature, benchFx, benchMidi, saveDevice, benchInstrument, benchDevice, clip, span,
    spanBars, rollBeat, sungHere, arrClip, drums, rowH, keysW, rows, rowOf, rbw, bw, notes, echoes, heldPitches,
    heldName, octave, stepRows, pickedNotes, others, editOther, setNotes, moveByRows,
  };
}

export type WithNotesInView = Before & ReturnType<typeof notesInView>;
