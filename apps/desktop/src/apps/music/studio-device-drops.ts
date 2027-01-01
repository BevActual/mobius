import { INSTRUMENT_NAMES, KIT_DEFAULTS, EFFECT_NAMES, allEffects, type EffectKind, barBeats, freshEffectId, freshTrackId, newEffect, nextColour, type Effect, type Song, type Track } from './song-format';
import { LIBRARY, savedDevices, type LibraryItem } from './studio-library';
import { newInstrumentDevice, type Device } from './device-format';
import { MAX_MIDI_EFFECTS, MIDI_EFFECT_NAMES, newMidiEffect } from './midi-effects';
import { starterNotes } from './studio-clips';
import { placeInArrange } from './studio-moves';

/**
 * Dragging devices about, as Live does (Live 12 manual, 23.2 "Using Devices", and 18.2 "Audio and MIDI Tracks"):
 * - from the Browser onto a track (its title bar or its Device View) adds an effect to the end of its chain, or puts the
 *   instrument or sound on it in place of the one it has;
 * - from the Browser into the space after the tracks makes a new track for it;
 * - a device dragged by its title bar from the Device View onto another track moves it there (Ctrl copies, as it does
 *   for clips), or into the space after the tracks onto a new track.
 * Each is one change to the song, so one Undo.
 */

/** The data type a Browser item carries while dragged: its id. */
export const LIBRARY_DRAG = 'application/x-mobius-library-item';
/** The data type a device carries while dragged from the Device View: `trackId` and `effectId`, as JSON. */
export const DEVICE_DRAG = 'application/x-mobius-device';

export const libraryItem = (id: string): LibraryItem | undefined => LIBRARY.find((it) => it.id === id) ?? savedDevices().find((it) => it.id === id);

/** A dragged device's data, or null when it is not one. */
export function readDeviceDrag(raw: string): { trackId: string; effectId: string } | null {
  try {
    const v = JSON.parse(raw) as { trackId?: unknown; effectId?: unknown };
    return typeof v.trackId === 'string' && typeof v.effectId === 'string' ? { trackId: v.trackId, effectId: v.effectId } : null;
  } catch { return null; }
}

/** Whether an instrument can go on this track: not on an audio track (it plays sounds, not notes), nor a frozen one. */
const takesInstrument = (t: Track) => !t.kind && !t.frozen;

function newTrack(song: Song, name: string, over: Partial<Track> = {}): Track {
  const t: Track = { id: freshTrackId(song), name: name.slice(0, 60), instrument: 'piano', volume: 0.8, pan: 0, muted: false, solo: false, color: nextColour(song.tracks), clips: [], ...over };
  song.tracks.push(t);
  return t;
}

/** How the ids of effects that came with a sound start, so they go when another takes its place. */
const WITH_SOUND = 'sound-';
/** An effect of `kind` as a sound or template sets it, under `id`. */
export const setEffect = (kind: EffectKind, set: Record<string, unknown>, id: string): Effect => ({ ...newEffect(kind, id), ...set } as Effect);

/** Puts an instrument or sound from the Browser on a track, in place of what it played (its notes stay). A sound's own effects come first in the track's, in place of the last sound's. */
export function putInstrument(t: Track, it: LibraryItem) {
  const instrument = it.instrument!;
  t.instrument = instrument;
  if (it.sound) t.sound = { ...it.sound }; else delete t.sound;
  // An instrument device plays its own parts: the one saved, or a new one.
  if (instrument === 'device') t.device = it.device ? structuredClone(it.device) : t.device ?? newInstrumentDevice(); else delete t.device;
  delete t.string; delete t.mallet; delete t.breath; delete t.electric; delete t.wavetable; delete t.fm; delete t.analog;
  if (it.recorded) t.recorded = { ...it.recorded }; else delete t.recorded;
  if (it.kit) t.kit = { ...it.kit }; else if (instrument === 'drums') t.kit = t.kit ?? { ...KIT_DEFAULTS }; else delete t.kit;
  if (it.pads) t.pads = structuredClone(it.pads); else if (instrument !== 'drums') delete t.pads;
  delete t.stack;
  delete t.instrumentOn;
  const others = (t.fx ?? []).filter((e) => !e.id.startsWith(WITH_SOUND));
  const own = (it.fx ?? []).map((e, i) => setEffect(e.kind, e.set, `${WITH_SOUND}${i + 1}`));
  if (own.length || others.length !== (t.fx?.length ?? 0)) t.fx = [...own, ...others];
}

/**
 * Drops a Browser item on track `trackId`, or after the tracks (null) for a new one. An instrument dropped on an audio
 * track makes a new track instead, as it can't play there. Returns the track it went on, or null when nothing changed.
 */
export function dropLibraryItem(song: Song, it: LibraryItem, trackId: string | null): string | null {
  const at = trackId ? song.tracks.find((t) => t.id === trackId) : undefined;
  if (trackId && !at) return null;
  if (it.effect) {
    // An effect after the tracks gets an audio track of its own (Live: "tracks of the appropriate type").
    const t = at ?? newTrack(song, EFFECT_NAMES[it.effect], { kind: 'audio' });
    if (t.frozen) return null;
    t.fx = [...(t.fx ?? []), newEffect(it.effect, freshEffectId(t))];
    return t.id;
  }
  if (it.midiEffect) {
    // A MIDI effect goes before the instrument of a track that plays notes; anywhere else, on a new one (18.2).
    const t = at && takesInstrument(at) ? at : newTrack(song, MIDI_EFFECT_NAMES[it.midiEffect]);
    if ((t.midiFx?.length ?? 0) >= MAX_MIDI_EFFECTS) return null;
    t.midiFx = [...(t.midiFx ?? []), newMidiEffect(it.midiEffect, song.key)];
    return t.id;
  }
  if (it.clip) return dropStarterClip(song, it, at);
  if (it.device) return dropDevice(song, it.device, at);
  if (!it.instrument) return null;
  const t = at && takesInstrument(at) ? at : newTrack(song, it.category === 'instruments' && !it.recorded ? INSTRUMENT_NAMES[it.instrument] : it.name);
  putInstrument(t, it);
  return t.id;
}

/**
 * A saved device from the Browser, where its kind goes: an instrument device plays the track (or a new one), a notes
 * device joins its MIDI effects, a control device its modulators, and a sound device its effects (an audio track of its
 * own after the tracks).
 */
function dropDevice(song: Song, device: Device, at: Track | undefined): string | null {
  const copy = structuredClone(device);
  if (device.for === undefined) {
    const t = at ?? newTrack(song, device.name, { kind: 'audio' });
    if (t.frozen) return null;
    t.fx = [...(t.fx ?? []), { id: freshEffectId(t), kind: 'device', on: true, device: copy }];
    return t.id;
  }
  const t = at && takesInstrument(at) ? at : newTrack(song, device.name);
  if (device.for === 'instrument') {
    putInstrument(t, { id: '', name: device.name, category: 'devices', instrument: 'device', device: copy, tags: {} });
    return t.id;
  }
  if (device.for === 'notes') {
    if ((t.midiFx?.length ?? 0) >= MAX_MIDI_EFFECTS) return null;
    t.midiFx = [...(t.midiFx ?? []), { kind: 'device', on: true, device: copy }];
    return t.id;
  }
  t.mods = [...(t.mods ?? []), { kind: 'device', device: copy }];
  return t.id;
}

/**
 * A starter clip from the Browser, made in the song's key: on `at` when it plays that kind (a beat on a drums track,
 * notes on any other that plays notes), else on a new track with the clip's instrument and sound. It goes after the
 * track's last clip, in whole bars, so what is there stays.
 */
function dropStarterClip(song: Song, it: LibraryItem, at: Track | undefined): string | null {
  const c = it.clip!;
  const drums = c.instrument === 'drums';
  const fits = at && takesInstrument(at) && (at.instrument === 'drums') === drums;
  let t = fits ? at : undefined;
  if (!t) {
    t = newTrack(song, it.name, { instrument: c.instrument });
    const sound = c.sound ? libraryItem(c.sound) : undefined;
    if (sound) putInstrument(t, sound);
    else if (drums) t.kit = { ...KIT_DEFAULTS };
  }
  const perBar = barBeats(song);
  const end = Math.max(0, ...t.clips.map((x) => x.start + x.length));
  const start = Math.ceil(end / perBar - 1e-9) * perBar;
  const bars = Math.max(1, Math.ceil((c.bars * 4) / perBar - 1e-9));
  return placeInArrange(song, t.id, { name: it.name, bars, notes: starterNotes(c.id, song.key) }, start) ? t.id : null;
}

/** A device's name, as its title bar shows it. */
const deviceName = (e: Effect) => (e.kind === 'stack' ? 'Stack' : e.kind === 'device' ? e.device.name : e.kind === 'plugin' ? e.plugin.name : EFFECT_NAMES[e.kind]);

/** A copy of `effect` (a stack with its chains) with ids not yet on `onto`, and what each id became. */
function adopt(effect: Effect, onto: Track): { effect: Effect; ids: Map<string, string> } {
  const copy = structuredClone(effect);
  const ids = new Map<string, string>();
  const scratch: { fx: Effect[] } = { fx: [...(onto.fx ?? [])] };
  for (const e of allEffects([copy])) {
    const id = freshEffectId(scratch);
    ids.set(e.id, id);
    e.id = id;
    scratch.fx.push({ ...e, kind: 'eq' } as Effect);
  }
  return { effect: copy, ids };
}

/**
 * Moves (or with `copy`, copies) a device from one track to another (`to`, or null for a new audio track after the
 * others), at the end of its chain or before index `before`. Its automation goes with it, so it sounds as it did.
 * Dropped back on its own track, a move does nothing; a copy goes in after it. Returns the track it went to, or null.
 */
export function moveDevice(song: Song, from: { trackId: string; effectId: string }, to: string | null, copy: boolean, before?: number): string | null {
  const src = song.tracks.find((t) => t.id === from.trackId);
  const at = src?.fx?.findIndex((e) => e.id === from.effectId) ?? -1;
  if (!src || at < 0 || src.frozen) return null;
  if (to === src.id && !copy) return null;
  const dest = to ? song.tracks.find((t) => t.id === to) : newTrack(song, deviceName(src.fx![at]!), { kind: 'audio' });
  if (!dest || dest.frozen) return null;
  const effect = src.fx![at]!;
  const { effect: placed, ids } = adopt(effect, dest);
  // Automation lines and hand overrides of the device, renamed for its new ids.
  const rename = (name: string) => { const m = /^fx:([^:]+):(.*)$/.exec(name); const id = m && ids.get(m[1]!); return id ? `fx:${id}:${m![2]}` : null; };
  for (const [name, points] of Object.entries(src.auto ?? {})) {
    const next = rename(name);
    if (next && points) dest.auto = { ...(dest.auto ?? {}), [next]: structuredClone(points) };
  }
  const offs = (src.autoOff ?? []).map(rename).filter((n): n is string => !!n);
  if (offs.length) dest.autoOff = [...(dest.autoOff ?? []), ...offs];
  const list = dest.fx ?? [];
  const where = dest === src ? at + 1 : before === undefined ? list.length : Math.max(0, Math.min(list.length, before));
  list.splice(where, 0, placed);
  dest.fx = list;
  if (!copy) {
    src.fx = src.fx!.filter((e) => e !== effect);
    if (src.fx.length === 0) delete src.fx;
    const gone = new Set(allEffects([effect]).map((e) => e.id));
    const mine = (name: string) => { const m = /^fx:([^:]+):/.exec(name); return !!m && gone.has(m[1]!); };
    if (src.auto) { for (const name of Object.keys(src.auto)) if (mine(name)) delete src.auto[name]; if (Object.keys(src.auto).length === 0) delete src.auto; }
    if (src.autoOff) { src.autoOff = src.autoOff.filter((n) => !mine(n)); if (src.autoOff.length === 0) delete src.autoOff; }
  }
  return dest.id;
}

/**
 * Puts a copy of `effect` (from the device clipboard, or one being duplicated) on track `t` after index `after` (at the
 * end when left out), with ids of its own there (Live 12, 23.2: devices cut, copied, pasted and duplicated as other
 * things are). Returns the new device's id.
 */
export function pasteEffect(t: Track, effect: Effect, after?: number): string {
  const { effect: placed } = adopt(effect, t);
  const list = t.fx ?? [];
  list.splice(after === undefined ? list.length : Math.max(0, Math.min(list.length, after + 1)), 0, placed);
  t.fx = list;
  return placed.id;
}

/** The device clipboard: the last device copied or cut, for pasting onto any track's chain. */
let clipped: Effect | null = null;
const watchers = new Set<() => void>();
export const deviceClipboard = {
  get: (): Effect | null => clipped,
  set(e: Effect | null) { clipped = e && structuredClone(e); for (const w of watchers) w(); },
  subscribe(w: () => void) { watchers.add(w); return () => { watchers.delete(w); }; },
};
