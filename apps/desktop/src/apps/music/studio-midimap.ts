// MIDI mapping (Live 12's MIDI Map Mode and its Mappings browser): a controller's knob, fader or button (a control
// change: channel and controller number) moves one of a track's settings: Volume, Pan, a send, a built-in effect's
// setting or a stack's macro (the same settings an automation lane can show, studio-auto.ts). Each mapping has a Min
// and Max within the setting's range, swapped to turn the knob the other way. The mappings are kept in the song.
import { autoChoices, type AutoChoice } from './studio-auto';
import type { Effect, MidiMapping, Song, Track } from './song-format';
import { MAX_MAPPINGS, SOUND_DEFAULTS, WAVETABLE_DEFAULTS, analogOf, fmOf, isSynth } from './song-format';
export { readMidiMap, MAX_MAPPINGS, type MidiMapping } from './song-format';

/** What a control is called: "CC 74" on channel 1, "CC 7 (ch 2)" on another. */
export function controlName(m: { channel: number; number: number }): string {
  return `CC ${m.number}${m.channel ? ` (ch ${m.channel + 1})` : ''}`;
}

/** The setting a mapping moves, as the track's lane chooser names it, or null when the track or setting is gone. */
export function mappedChoice(song: Song, m: MidiMapping): { track: Track; choice: AutoChoice } | null {
  const track = song.tracks.find((t) => t.id === m.track);
  const choice = track ? autoChoices(track, song.returns ?? []).find((c) => c.name === m.name) : undefined;
  return track && choice ? { track, choice } : null;
}

/** An effect by id, in the track's chain or a stack's chains. */
function effectOf(list: readonly Effect[], id: string): Effect | undefined {
  for (const e of list) {
    if (e.id === id) return e;
    if (e.kind === 'stack') for (const c of e.chains) { const found = effectOf(c.fx, id); if (found) return found; }
  }
  return undefined;
}

/** Sets a track's setting, by its automation name, to `value` in the setting's own units. */
export function setSetting(track: Track, name: string, value: number): void {
  if (name === 'volume') { track.volume = value; return; }
  if (name === 'pan') { track.pan = value; return; }
  if (name.startsWith('send:')) { track.sends = { ...track.sends, [name.slice(5)]: value }; return; }
  // The instrument's own filter.
  if (name === 'synth:cutoff' || name === 'synth:resonance') {
    const k = name === 'synth:cutoff' ? 'cutoff' : 'resonance';
    if (track.instrument === 'wavetable') track.wavetable = { ...WAVETABLE_DEFAULTS, ...track.wavetable, [k]: value };
    else if (track.instrument === 'analog') track.analog = { ...analogOf(track)!, [k]: value };
    else if (track.instrument === 'fm') track.fm = { ...fmOf(track)!, [k]: value };
    else if (isSynth(track.instrument)) track.sound = { ...(track.sound ?? SOUND_DEFAULTS[track.instrument]), [k]: value };
    return;
  }
  // A plug-in instrument's parameter.
  if (name.startsWith('plugin:p')) { if (track.plugin && /^\d+$/.test(name.slice(8))) track.plugin.params[name.slice(8)] = value; return; }
  const [, id, key] = name.split(':');
  if (!id || !key) return;
  const e = effectOf(track.fx ?? [], id);
  if (!e) return;
  const macro = /^macro(\d+)$/.exec(key);
  if (e.kind === 'stack' && macro) { const m = e.macros[Number(macro[1]) - 1]; if (m) m.value = value; return; }
  // A plug-in's parameter: `p<param id>`.
  if (e.kind === 'plugin') { if (/^p\d+$/.test(key)) e.params[key.slice(1)] = value; return; }
  if (e.kind !== 'stack' && e.kind !== 'device') (e as unknown as Record<string, number>)[key] = value;
}

/** Applies a control change to the song: every mapping on that control moves its setting, from `value` (0 to 127)
 *  through Min and Max. Answers how many settings moved. */
export function applyControl(song: Song, channel: number, number: number, value: number): number {
  let moved = 0;
  for (const m of song.midiMap ?? []) {
    if (m.channel !== channel || m.number !== number) continue;
    const found = mappedChoice(song, m);
    if (!found) continue;
    const { choice } = found;
    const at = m.min + (m.max - m.min) * Math.min(1, Math.max(0, value / 127));
    const v = Math.round((choice.lo + (choice.hi - choice.lo) * at) * 1e4) / 1e4;
    setSetting(found.track, m.name, v);
    moved++;
  }
  return moved;
}

/** Maps a control to a setting; mapping it again to the same setting changes nothing. */
export function addMapping(song: Song, m: Omit<MidiMapping, 'min' | 'max'>): void {
  const map = song.midiMap ?? [];
  if (map.some((x) => x.channel === m.channel && x.number === m.number && x.track === m.track && x.name === m.name)) return;
  if (map.length >= MAX_MAPPINGS) return;
  song.midiMap = [...map, { ...m, min: 0, max: 1 }];
}

/** Takes the mapping at `index` out; the song keeps no empty list. */
export function removeMapping(song: Song, index: number): void {
  const map = (song.midiMap ?? []).filter((_, i) => i !== index);
  if (map.length > 0) song.midiMap = map; else delete song.midiMap;
}

/** Mappings whose track or setting is gone are dropped (after a track or effect is deleted). */
export function pruneMidiMap(song: Song): void {
  if (!song.midiMap) return;
  const kept = song.midiMap.filter((m) => mappedChoice(song, m));
  if (kept.length > 0) song.midiMap = kept; else delete song.midiMap;
}
