import { EFFECT_KINDS, EFFECT_NAMES, type DrumPad, INSTRUMENT_NAMES, KIT_DEFAULTS, RECORDED, RECORDED_DEFAULTS, RECORDED_NAMES, SOUND_DEFAULTS, type RecordedName, type RecordedSound, type EffectKind, type Instrument, type SynthInstrument, type KitSound, type Sound } from './song-format';
import type { TagPicks } from '../../ui';
import { MIDI_EFFECT_KINDS, MIDI_EFFECT_NAMES, type MidiEffectKind } from './midi-effects';
import { STARTER_CLIPS, STARTER_TYPE, starterNotes, type StarterClip } from './studio-clips';
import { parseDevice, type Device } from './device-format';

/**
 * Music's Library: what can be put on a track, modelled on Live 12's Browser (docs/reference/music-parity.md, "The
 * Library panel"). Kept apart from the screen so search, tags and collections can be tested.
 */
export type LibraryCategory = 'all' | 'sounds' | 'drums' | 'instruments' | 'clips' | 'midi' | 'effects' | 'devices';
export const CATEGORIES: { id: LibraryCategory; name: string }[] = [
  { id: 'all', name: 'All' }, { id: 'sounds', name: 'Sounds' }, { id: 'drums', name: 'Drums' },
  { id: 'instruments', name: 'Instruments' }, { id: 'clips', name: 'Clips' }, { id: 'midi', name: 'MIDI Effects' }, { id: 'effects', name: 'Audio Effects' },
  { id: 'devices', name: 'Devices' },
];

export interface LibraryItem {
  id: string;
  name: string;
  category: Exclude<LibraryCategory, 'all'>;
  /** What it puts on a track: an instrument with a sound or a kit, or an effect. */
  instrument?: Instrument;
  sound?: Sound;
  kit?: KitSound;
  /** A kit's own drums, by pad, over the kit's. */
  pads?: Record<number, DrumPad>;
  /** The effects that make the sound what it is, with the settings that differ from where each starts: they come with it, and go when another sound takes its place. */
  fx?: readonly SoundEffect[];
  /** Which recorded instrument it is, and how it is set. */
  recorded?: RecordedSound;
  effect?: EffectKind;
  /** A starter clip (studio-clips.ts): its notes, made in the song's key, go on a track that plays them. */
  clip?: StarterClip;
  /** A MIDI effect (Live 12, 30): it goes before the track's instrument. */
  midiEffect?: MidiEffectKind;
  /** A device saved from the Workbench (`studio/Devices/<file>`): it goes where its kind goes on a track. */
  device?: Device;
  file?: string;
  /** Tags by group id (see TAG_GROUPS). */
  tags: Record<string, string[]>;
}

/** An effect that comes with a sound: its kind, and the settings it doesn't start with. */
export interface SoundEffect { kind: EffectKind; set: Record<string, number | string | boolean> }
const fx = (kind: EffectKind, set: SoundEffect['set'] = {}): SoundEffect => ({ kind, set });

/** What a saved device is, by what it is for, as the Browser's Type column says. */
export const DEVICE_KIND = (d: Device): string => (d.for === 'instrument' ? 'Instrument Device' : d.for === 'notes' ? 'Notes Device' : d.for === 'control' ? 'Control Device' : 'Audio Device');
/** Said when the library's devices change (one saved from the Workbench), so the Browser lists them again. */
export const DEVICES_CHANGED = 'mobius:studio-devices-changed';

/** The library's saved devices as Browser items: those that read as devices Music can play; the rest are left out. */
export function deviceItems(rows: readonly { file: string; device?: unknown }[]): LibraryItem[] {
  return rows.flatMap((r) => {
    const read = r.device === undefined ? null : parseDevice(r.device);
    return read && 'device' in read ? [{ id: `device:${r.file}`, name: read.device.name, category: 'devices' as const, device: read.device, file: r.file, tags: {} }] : [];
  });
}
// The saved devices last read, so a drop from the Browser finds them as it finds the built-in items.
let saved: LibraryItem[] = [];
export const savedDevices = (): readonly LibraryItem[] => saved;
/** Reads the library's devices again (Music's engine keeps them); none without it. */
export async function loadSavedDevices(): Promise<LibraryItem[]> {
  const api = typeof window === 'undefined' ? undefined : window.mobius?.songs;
  if (!api?.devices) return (saved = []);
  const r = await api.devices();
  saved = 'ok' in r && r.ok ? deviceItems(r.devices) : [];
  return saved;
}

/** The filter bar's groups, as Live's Sounds label shows them: what a sound is, and how it sounds. */
export const TAG_GROUPS = [
  { id: 'type', name: 'Type', tags: ['Bass', 'Keys', 'Pad', 'Lead', 'Pluck', 'Drums', 'Strings', 'Brass'] },
  { id: 'character', name: 'Character', tags: ['Warm', 'Bright', 'Dark', 'Soft', 'Hard', 'Wide'] },
] as const;

const sound = (base: SynthInstrument, over: Partial<Sound>): Sound => ({ ...SOUND_DEFAULTS[base], ...over });
const preset = (id: string, name: string, instrument: SynthInstrument, over: Partial<Sound>, type: string, character: string[]): LibraryItem =>
  ({ id: `sound:${id}`, name, category: 'sounds', instrument, sound: sound(instrument, over), tags: { type: [type], character } });
const madeSound = (id: string, name: string, instrument: SynthInstrument, over: Partial<Sound>, effects: readonly SoundEffect[], type: string, character: string[]): LibraryItem =>
  ({ ...preset(id, name, instrument, over, type, character), fx: effects });
const kit = (id: string, name: string, k: Partial<KitSound>, character: string[]): LibraryItem =>
  ({ id: `drums:${id}`, name, category: 'drums', instrument: 'drums', kit: { ...KIT_DEFAULTS, ...k }, tags: { type: ['Drums'], character } });

/** House Kit's drums: a tuned, driven kick, a wide clap, and hats that choke each other. */
const HOUSE_PADS: Record<number, DrumPad> = {
  36: { tune: 0, decay: 0.8, level: 1, pan: 0, synth: { type: 'kick', pitch: 49, env: 0.55, drive: 0.45, ot: 0.15, attack: 0.05, click: true, decay: 0.3, volume: 1 } },
  38: { tune: 1, decay: 0.7, level: 0.7, pan: 0 },
  39: { tune: 0, decay: 1, level: 0.8, pan: 0, synth: { type: 'clap', tune: 0.5, sloppy: 0.25, tail: 0.3, spread: 0.6, tone: 0.6, decay: 0.25, volume: 0.9 } },
  42: { tune: 3, decay: 0.45, level: 0.5, pan: 0.12, choke: 1 },
  46: { tune: 2, decay: 0.55, level: 0.6, pan: 0.08, choke: 1 },
};

/** What each recorded instrument is and sounds like, for the filter bar. */
const RECORDED_TAGS: Record<RecordedName, [string, string[]]> = {
  strings: ['Strings', ['Warm', 'Wide']], violins: ['Strings', ['Bright', 'Wide']], cellos: ['Strings', ['Warm', 'Dark']], 'short-strings': ['Strings', ['Hard']],
  brass: ['Brass', ['Bright', 'Hard']], horns: ['Brass', ['Warm']], trombones: ['Brass', ['Hard']], tuba: ['Brass', ['Dark']],
  piano: ['Keys', ['Warm']], 'concert-drums': ['Drums', ['Dark']],
};

export const LIBRARY: readonly LibraryItem[] = [
  preset('sub-bass', 'Sub Bass', 'bass', { shape: 0, sub: 0.8, cutoff: 400 }, 'Bass', ['Dark', 'Soft']),
  preset('saw-bass', 'Saw Bass', 'bass', { shape: 1, cutoff: 1400, resonance: 0.3, envAmount: 0.4, drive: 0.3 }, 'Bass', ['Bright', 'Hard']),
  preset('round-bass', 'Round Bass', 'bass', { shape: 0.4, sub: 0.4, cutoff: 600 }, 'Bass', ['Warm']),
  preset('electric-keys', 'Electric Keys', 'piano', { shape: 0.1, vibrato: 6, rate: 4.5, cutoff: 3500 }, 'Keys', ['Warm', 'Soft']),
  preset('glass-keys', 'Glass Keys', 'piano', { shape: 0.5, cutoff: 9000, decay: 1.4, sustain: 0.1 }, 'Keys', ['Bright']),
  preset('felt-keys', 'Felt Keys', 'piano', { shape: 0, cutoff: 1800, attack: 0.01 }, 'Keys', ['Dark', 'Soft']),
  preset('string-pad', 'String Pad', 'pad', { detune: 20, attack: 0.6, release: 1.2, cutoff: 2500 }, 'Pad', ['Warm', 'Wide']),
  preset('dark-pad', 'Dark Pad', 'pad', { detune: 10, cutoff: 700, attack: 0.9, release: 1.8 }, 'Pad', ['Dark', 'Soft', 'Wide']),
  preset('shimmer-pad', 'Shimmer Pad', 'pad', { detune: 30, cutoff: 8000, vibrato: 8, rate: 5.5 }, 'Pad', ['Bright', 'Wide']),
  preset('square-lead', 'Square Lead', 'lead', { shape: 0.5, cutoff: 4000, vibrato: 10, rate: 5 }, 'Lead', ['Bright']),
  preset('soft-lead', 'Soft Lead', 'lead', { shape: 0.2, cutoff: 2500, attack: 0.04 }, 'Lead', ['Soft', 'Warm']),
  preset('acid-lead', 'Acid Lead', 'lead', { shape: 1, cutoff: 900, resonance: 0.8, envAmount: 0.8, drive: 0.4 }, 'Lead', ['Hard', 'Bright']),
  preset('pluck', 'Pluck', 'lead', { shape: 0.8, cutoff: 1200, envAmount: 0.7, decay: 0.2, sustain: 0, release: 0.15 }, 'Pluck', ['Bright']),
  preset('mallet', 'Mallet', 'piano', { shape: 0, decay: 0.35, sustain: 0, cutoff: 4000 }, 'Pluck', ['Soft']),
  // French house: a funk bass, a robot that talks, a disco loop heard through a filter, and a kit with a hard kick.
  madeSound('funk-bass', 'Funk Bass', 'bass', { shape: 0.85, detune: 4, sub: 0.45, drive: 0.45, cutoff: 420, resonance: 0.42, envAmount: 0.55, attack: 0.003, decay: 0.16, sustain: 0.35, release: 0.05, vibrato: 0 },
    [fx('saturator', { keepLevel: false, drive: 8, shape: 0.3, output: -5, mix: 0.7 }), fx('eq', { low: 1, lowFreq: 90, mid: 2, midFreq: 900, midQ: 0.8 })], 'Bass', ['Warm', 'Hard']),
  madeSound('robot-lead', 'Robot Lead', 'lead', { shape: 1, detune: 6, sub: 0.25, drive: 0.4, cutoff: 9000, resonance: 0.1, envAmount: 0.1, attack: 0.004, decay: 0.3, sustain: 0.85, release: 0.05, vibrato: 0 },
    [fx('talkbox', { from: 'ee', to: 'ah', moves: 'note', time: 2, sharp: 0.6, drive: 0.5 }), fx('eq', { low: -8, lowFreq: 180, high: 2, highFreq: 4000 }), fx('chorus', { mode: 'ensemble', delay: 0.01, rate: 0.6, depth: 0.0015, mix: 0.4 })], 'Lead', ['Hard', 'Bright']),
  madeSound('filter-disco', 'Filtered Disco', 'lead', { shape: 1, detune: 14, sub: 0, drive: 0.15, cutoff: 5200, resonance: 0.15, envAmount: 0.3, attack: 0.003, decay: 0.2, sustain: 0.55, release: 0.05, vibrato: 0 },
    [fx('phaser', { rate: 0.35, depth: 650, center: 900, mix: 0.45 }), fx('autofilter', { circuit: 'warm', cutoff: 2400, resonance: 4, drive: 6 }), fx('saturator', { keepLevel: false, drive: 7, shape: 0.25, output: -5, mix: 0.6 }), fx('eq', { low: -14, lowFreq: 190, mid: 1.5, midFreq: 1500, midQ: 0.8, high: 2, highFreq: 7500 }), fx('chorus', { mode: 'ensemble', delay: 0.014, rate: 0.5, depth: 0.003, mix: 0.6 })], 'Keys', ['Warm', 'Wide']),
  { ...kit('house', 'House Kit', { decay: 0.9, tone: 0.6 }, ['Hard', 'Bright']), pads: HOUSE_PADS, fx: [fx('drumbuss', { comp: true, type: 'medium', drive: 0.3, crunch: 0.16, damp: 16000, transients: 0.2, boom: 0.1, freq: 52, decay: 0.25, mix: 0.85 })] },
  kit('classic', 'Classic Kit', {}, ['Warm']),
  kit('tight', 'Tight Kit', { decay: 0.6, tone: 0.7 }, ['Bright', 'Hard']),
  kit('deep', 'Deep Kit', { tune: -4, decay: 1.6, tone: 0.3 }, ['Dark']),
  ...RECORDED.map((n): LibraryItem => ({ id: `recorded:${n}`, name: RECORDED_NAMES[n], category: 'instruments', instrument: 'recorded', recorded: { ...RECORDED_DEFAULTS, name: n }, tags: { type: [RECORDED_TAGS[n][0]], character: RECORDED_TAGS[n][1] } })),
  ...(Object.keys(INSTRUMENT_NAMES) as Instrument[]).filter((i) => i !== 'recorded').map((i): LibraryItem => ({ id: `instrument:${i}`, name: INSTRUMENT_NAMES[i], category: 'instruments', instrument: i, tags: { type: [i === 'piano' ? 'Keys' : INSTRUMENT_NAMES[i]] } })),
  ...STARTER_CLIPS.map((c): LibraryItem => ({ id: `clip:${c.id}`, name: c.name, category: 'clips', clip: c, tags: { type: [STARTER_TYPE[c.kind]], character: c.character } })),
  ...MIDI_EFFECT_KINDS.map((e): LibraryItem => ({ id: `midi:${e}`, name: MIDI_EFFECT_NAMES[e], category: 'midi', midiEffect: e, tags: {} })),
  ...EFFECT_KINDS.map((e): LibraryItem => ({ id: `effect:${e}`, name: EFFECT_NAMES[e], category: 'effects', effect: e, tags: {} })),
];

/**
 * The results for a category, search and tag picks. Every word of the search must match the name or a tag, and a
 * word starting with # matches tags only (as in Live). Within a tag group any picked tag matches; across groups all
 * must. Sorted by name.
 */
export function search(items: readonly LibraryItem[], category: LibraryCategory, query: string, picks: TagPicks): LibraryItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((it) => {
    if (category !== 'all' && it.category !== category) return false;
    const tags = Object.values(it.tags).flat().map((t) => t.toLowerCase());
    for (const w of words) {
      if (w.startsWith('#')) { if (!tags.some((t) => t.startsWith(w.slice(1)))) return false; }
      else if (!it.name.toLowerCase().includes(w) && !tags.some((t) => t.startsWith(w))) return false;
    }
    for (const [group, picked] of Object.entries(picks)) {
      if (picked.length && !picked.some((p) => it.tags[group]?.includes(p))) return false;
    }
    return true;
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/** Collections: up to seven colours per item, kept by item id. Keys 1 to 7 toggle a colour, 0 clears them. */
export type Collections = Record<string, number[]>;
export function collect(all: Collections, id: string, key: number): Collections {
  const next = { ...all };
  if (key === 0) { delete next[id]; return next; }
  const have = next[id] ?? [];
  const list = have.includes(key) ? have.filter((k) => k !== key) : [...have, key].sort((a, b) => a - b);
  if (list.length) next[id] = list; else delete next[id];
  return next;
}

/**
 * The preview's shape: what the audition plays (three notes 180 ms apart, or four drum hits), drawn from the sound's
 * envelope as peaks for the preview strip, with its length in seconds. Nothing for an effect.
 */
export function previewShape(item: LibraryItem, slices = 64): { peaks: number[]; seconds: number } | null {
  if (item.clip) {
    // A clip's first bar at 120 (two seconds): a peak where each note starts, louder for more at once.
    const notes = starterNotes(item.clip.id, 'C major').filter((n) => n.start < 4);
    const peaks = Array.from({ length: slices }, (_, i) => {
      const beat = (i / slices) * 4;
      const sum = notes.reduce((a, n) => a + (beat >= n.start && beat < n.start + Math.max(0.1, Math.min(n.length, 0.5)) ? n.velocity * (1 - (beat - n.start) / Math.max(0.1, Math.min(n.length, 0.5)) * 0.6) : 0), 0);
      return Math.min(1, sum * 0.6);
    });
    return { peaks, seconds: 2 };
  }
  if (!item.instrument) return null;
  const drums = item.instrument === 'drums';
  const gap = 0.18;
  const hold = item.instrument === 'pad' ? 0.6 : 0.3;
  const env = item.sound ?? { attack: 0.005, decay: 0.15 * (item.kit?.decay ?? 1), sustain: 0, release: 0.08 };
  const count = drums ? 4 : 3;
  const seconds = (count - 1) * gap + hold + env.release;
  const level = (t: number) => {
    if (t < 0) return 0;
    if (t < env.attack) return t / Math.max(env.attack, 1e-3);
    if (t < hold) return Math.max(env.sustain, 1 - ((t - env.attack) / Math.max(env.decay, 1e-3)) * (1 - env.sustain));
    return Math.max(0, Math.max(env.sustain, drums ? 0 : 0.2) * (1 - (t - hold) / Math.max(env.release, 1e-3)));
  };
  const peaks = Array.from({ length: slices }, (_, i) => {
    const t = (i / (slices - 1)) * seconds;
    let sum = 0;
    for (let n = 0; n < count; n++) sum += level(t - n * gap);
    return Math.min(1, sum * 0.8);
  });
  return { peaks, seconds };
}
