import { LIBRARY } from './studio-library';
import { READY_CURVES } from './studio-shaper';
import {
  ANALOG_DEFAULTS, ANALOG_RANGE, ANALOG_WAVES, EFFECT_CURVES, EFFECT_FLAGS, EFFECT_PARAMS, EFFECT_WORDS, ELECTRIC_DEFAULTS, ELECTRIC_RANGE, FORKS, MALLET_DEFAULTS, MALLET_RANGE, RESONATORS,
  SOUND_DEFAULTS, SOUND_RANGE, STRING_DEFAULTS, STRING_RANGE, EXCITERS, WOODS, SECOND_BODIES, BREATH_DEFAULTS, BREATH_RANGE, PIPES, TABLES, WAVETABLE_DEFAULTS, WAVETABLE_RANGE, FM_DEFAULTS, RECORDED, RECORDED_DEFAULTS, RECORDED_RANGE, RECORDED_RELEASE, recordedOf, readCurves, readFm, fmOf, isSynth, newEffect,
  type Effect, type EffectKind, type ShaperCurves, type Instrument, type Track,
} from './song-format';
import { hasAb, settingsOf } from './studio-ab';
import { MIDI_EFFECT_KINDS, SCALES, newMidiEffect, readMidiEffects, type BuiltinMidiEffect, type MidiEffectKind } from './midi-effects';

/**
 * Device presets (Live 12 manual, 5.1 "Using the Browser" and 23.2 "Using the Device View": a device's presets are
 * listed under it in the Browser, and "Save Preset" keeps its settings under a name). Every built-in effect and
 * instrument comes with factory presets made for Mobius, and so does every MIDI effect (Live 12 manual, 30: its MIDI
 * effects have presets in the Browser too); your own are kept on this computer, by device.
 */

/** A device's settings: numbers, words and switches, and for a MIDI effect its lists (a Chord's notes, a Scale's steps). */
export type Settings = Record<string, number | string | boolean | readonly unknown[] | ShaperCurves>;
export interface Preset { name: string; settings: Settings; own?: true }

const fx = (name: string, settings: Settings): Preset => ({ name, settings });

/** Each effect's factory presets: settings left out stay at the effect's defaults. */
export const FX_PRESETS: { [K in EffectKind]: Preset[] } = {
  eq: [
    fx('Warm Lift', { low: 3, lowFreq: 110, mid: -2, midFreq: 400, midQ: 0.8, high: 2, highFreq: 9000 }),
    fx('Vocal Presence', { low: -4, lowFreq: 150, mid: 3, midFreq: 3000, midQ: 1.2, high: 2.5, highFreq: 10000 }),
    fx('Clear the Mud', { low: -2, lowFreq: 90, mid: -4, midFreq: 300, midQ: 1.4 }),
    fx('Air', { high: 5, highFreq: 12000 }),
    fx('Telephone', { low: -18, lowFreq: 400, mid: 6, midFreq: 1500, midQ: 1.5, high: -18, highFreq: 3500 }),
  ],
  compressor: [
    fx('Gentle Glue', { threshold: -14, ratio: 2, attack: 0.03, release: 0.3, makeup: 2 }),
    fx('Vocal Level', { threshold: -22, ratio: 4, attack: 0.005, release: 0.12, makeup: 5 }),
    fx('Punchy Drums', { threshold: -20, ratio: 4, attack: 0.03, release: 0.08, makeup: 4 }),
    fx('Bass Even', { threshold: -24, ratio: 6, attack: 0.01, release: 0.15, makeup: 6 }),
    fx('Squash', { threshold: -36, ratio: 20, attack: 0.001, release: 0.05, makeup: 14 }),
  ],
  gate: [
    fx('Tight Drums', { threshold: -30, return: 4, attack: 0.0005, hold: 0.02, release: 0.06, floor: -90 }),
    fx('Noise Floor', { threshold: -55, return: 3, attack: 0.002, hold: 0.05, release: 0.25, floor: -30 }),
    fx('Chopped', { threshold: -20, return: 2, attack: 0.0001, hold: 0.001, release: 0.01, floor: -90 }),
  ],
  limiter: [
    fx('Safety', { gain: 0, ceiling: -1, release: 0.1 }),
    fx('Loud', { gain: 6, ceiling: -0.3, release: 0.05 }),
    fx('Brick Wall', { gain: 10, ceiling: -0.1, release: 0.01 }),
  ],
  saturator: [
    fx('Tape Warmth', { drive: 4, shape: 0.2, output: -2, mix: 1 }),
    fx('Crunch', { drive: 14, shape: 0.6, output: -8, mix: 1 }),
    fx('Parallel Grit', { drive: 20, shape: 0.8, output: -10, mix: 0.35 }),
    fx('Fuzz', { drive: 30, shape: 1, output: -14, mix: 1 }),
  ],
  drumbuss: [
    fx('Glue Kit', { drive: 0.25, type: 'soft', comp: true, transients: 0.2, mix: 1 }),
    fx('Big Boom', { drive: 0.3, boom: 0.6, freq: 50, decay: 0.6, transients: 0.1 }),
    fx('Crunchy Breaks', { drive: 0.6, type: 'hard', crunch: 0.5, damp: 9000, transients: 0.4 }),
    fx('Soft Room', { drive: 0.1, transients: -0.4, damp: 6000, mix: 0.7 }),
  ],
  autofilter: [
    fx('Slow Sweep', { filter: 'lowpass', cutoff: 800, resonance: 4, rate: 0.12, depth: 2500, shape: 'sine' }),
    fx('Wah', { filter: 'bandpass', cutoff: 900, resonance: 8, rate: 2, depth: 1500, shape: 'triangle' }),
    fx('Disco Sweep', { filter: 'lowpass', circuit: 'warm', cutoff: 1800, resonance: 6, drive: 8, rate: 0.06, depth: 1500, shape: 'sine' }),
    fx('Squelch', { filter: 'lowpass', circuit: 'warm', cutoff: 700, resonance: 14, drive: 12, rate: 1, depth: 0 }),
    fx('Thin Out', { filter: 'highpass', cutoff: 400, resonance: 1, rate: 0.5, depth: 0 }),
    fx('Dark', { filter: 'lowpass', cutoff: 500, resonance: 1.5, rate: 0.5, depth: 0 }),
  ],
  chorus: [
    fx('Wide Ensemble', { mode: 'ensemble', delay: 0.012, rate: 0.5, depth: 0.003, mix: 0.6 }),
    fx('Wide Chorus', { mode: 'chorus', delay: 0.015, rate: 0.6, depth: 0.004, mix: 0.5 }),
    fx('Subtle Double', { mode: 'chorus', delay: 0.02, rate: 0.3, depth: 0.0015, mix: 0.35 }),
    fx('Flange', { mode: 'chorus', delay: 0.002, rate: 0.25, depth: 0.0018, feedback: 0.7, mix: 0.5 }),
    fx('Vibrato', { mode: 'vibrato', rate: 5.5, depth: 0.002, mix: 1 }),
  ],
  phaser: [
    fx('Slow Phase', { center: 900, rate: 0.2, depth: 700, mix: 0.5 }),
    fx('Fast Swirl', { center: 1500, rate: 3, depth: 1200, mix: 0.6 }),
    fx('Gentle Motion', { center: 600, rate: 0.5, depth: 300, mix: 0.3 }),
  ],
  beatrepeat: [
    fx('Stutter', { interval: 16, gate: 4, grid: 1, chance: 0.5, decay: 0.2, mix: 'insert' }),
    fx('Fill', { interval: 64, offset: 12, gate: 4, grid: 0.5, chance: 1, decay: 0.4, mix: 'insert' }),
    fx('Glitch Layer', { interval: 8, gate: 2, grid: 0.5, chance: 0.3, mix: 'mix' }),
  ],
  pump: [
    fx('Breathe', { amount: 0.35, length: 0.7, rate: 4 }),
    fx('House Pump', { amount: 0.75, length: 0.6, rate: 4 }),
    fx('Hard Duck', { amount: 1, length: 0.45, rate: 4 }),
    fx('Off-Beat Chop', { amount: 1, length: 0.95, rate: 2 }),
    fx('Slow Swell', { amount: 0.9, length: 1, rate: 16 }),
  ],
  beatshaper: [
    fx('Breathe', { rate: 4, curves: { volume: READY_CURVES.volume.Duck } }),
    fx('Trance Gate', { rate: 16, smooth: 0.05, curves: { volume: READY_CURVES.volume.Gate } }),
    fx('Stutter', { rate: 16, curves: { time: READY_CURVES.time.Stutter } }),
    fx('Tape Stop', { rate: 16, curves: { time: READY_CURVES.time['Slow stop'], filter: [{ beat: 0, value: 0.5 }, { beat: 0.5, value: 0.45 }, { beat: 1, value: 0.2 }] } }),
    fx('Turn Back', { rate: 8, curves: { time: READY_CURVES.time['Turn back'] } }),
    fx('Opening Filter', { rate: 32, resonance: 0.5, curves: { filter: READY_CURVES.filter['Open up'] } }),
    fx('Side to Side', { rate: 16, smooth: 0.3, curves: { pan: READY_CURVES.pan['Side to side'] } }),
    fx('Dancing Highs', { rate: 4, band: 'high', curves: { volume: READY_CURVES.volume.Duck, width: [{ beat: 0, value: 1 }] } }),
  ],
  talkbox: [
    fx('Robot Yeah', { from: 'ee', to: 'ah', moves: 'note', time: 2, sharp: 0.6, drive: 0.5 }),
    fx('Wow', { from: 'oo', to: 'ah', moves: 'note', time: 3, sharp: 0.6, drive: 0.4 }),
    fx('Oh', { from: 'ah', to: 'oh', moves: 'note', time: 4, sharp: 0.5, drive: 0.3 }),
    fx('Yoi Yoi', { from: 'oh', to: 'ee', moves: 'beat', time: 2, sharp: 0.7, drive: 0.6 }),
    fx('Small Robot', { from: 'oh', to: 'eh', moves: 'note', time: 2, tone: 5, sharp: 0.7, drive: 0.5 }),
  ],
  delay: [
    fx('Slapback', { time: 0.25, feedback: 0.1, mix: 0.3 }),
    fx('Eighths', { time: 0.5, feedback: 0.35, mix: 0.25 }),
    fx('Dotted Eighth', { time: 0.75, feedback: 0.45, mix: 0.3 }),
    fx('Long Tail', { time: 2, feedback: 0.7, mix: 0.2 }),
  ],
  echo: [
    fx('Tape Echo', { mode: 'stereo', left: 3, right: 3, feedback: 0.55, lp: 4500, hp: 150, wobble: 0.3, noise: 0.15, mix: 0.35 }),
    fx('Ping Pong', { mode: 'pingpong', left: 2, right: 2, feedback: 0.5, mix: 0.3 }),
    fx('Dub Space', { mode: 'stereo', left: 6, right: 4, feedback: 0.75, lp: 2500, hp: 300, reverb: 0.3, mix: 0.4 }),
    fx('Ducked Echo', { left: 4, right: 4, feedback: 0.5, duck: true, duckThreshold: -30, mix: 0.35 }),
  ],
  reverb: [
    fx('Small Room', { size: 0.6, damp: 0.5, mix: 0.2 }),
    fx('Plate', { size: 1.6, damp: 0.25, mix: 0.25 }),
    fx('Hall', { size: 3.5, damp: 0.4, mix: 0.3 }),
    fx('Huge Space', { size: 8, damp: 0.3, mix: 0.45 }),
    fx('Dark Wash', { size: 5, damp: 0.85, mix: 0.5 }),
  ],
};

/** Each modelled instrument's factory presets; a synth's are the Library's sounds made with it. */
/** An FM preset: its algorithm, feedback, cutoff, and each operator as [ratio, level, attack, decay, sustain, release]. */
function fmPreset(name: string, algorithm: number, feedback: number, cutoff: number, ops: number[][]): Preset {
  const operators = ops.map(([ratio, level, attack, decay, sustain, release]) => ({ ratio, level, attack, decay, sustain, release }));
  return fx(name, { algorithm, feedback, cutoff, operators });
}

const MODELLED_PRESETS: Partial<Record<Instrument, Preset[]>> = {
  string: [
    fx('Nylon Guitar', { exciter: 'pluck', decay: 2.5, damping: 0.55, position: 0.15, tone: 0.45 }),
    fx('Steel Guitar', { exciter: 'pluck', decay: 4, damping: 0.25, position: 0.12, tone: 0.8 }),
    fx('Dulcimer', { exciter: 'hammer', decay: 5, damping: 0.3, position: 0.1, tone: 0.7 }),
    fx('Bowed Cello', { exciter: 'bow', decay: 6, damping: 0.5, position: 0.12, tone: 0.5 }),
    fx('Solo Cello', { exciter: 'bow', decay: 6, damping: 0.35, position: 0.1, tone: 0.5, grip: 0.85, body: 'cello', bodyAmount: 0.7, vibrato: 0.4, slide: 0.07, shape: 0.65, vary: 0.4 }),
    fx('Solo Violin', { exciter: 'bow', decay: 5, damping: 0.25, position: 0.1, tone: 0.6, grip: 0.85, body: 'violin', bodyAmount: 0.7, vibrato: 0.45, slide: 0.05, shape: 0.6, vary: 0.4 }),
    fx('Parlor Guitar', { exciter: 'pluck', decay: 3.5, damping: 0.35, position: 0.13, tone: 0.6, body: 'guitar', bodyAmount: 0.65, vary: 0.35 }),
    fx('Twelve String', { exciter: 'pluck', decay: 4, damping: 0.2, position: 0.1, tone: 0.8, pair: 9, body: 'guitar', bodyAmount: 0.5, vary: 0.35 }),
    fx('Old Upright', { exciter: 'hammer', decay: 6, damping: 0.4, position: 0.12, tone: 0.5, pair: 5, body: 'piano', bodyAmount: 0.6, vary: 0.25 }),
  ],
  mallet: [
    fx('Marimba', { resonator: 'marimba', decay: 1.2, material: 0.7, hardness: 0.45, position: 0.2 }),
    fx('Vibes', { resonator: 'beam', decay: 3, material: 0.15, hardness: 0.5, position: 0.25 }),
    fx('Tuned Drum', { resonator: 'membrane', decay: 0.8, material: 0.8, hardness: 0.3, position: 0.3 }),
    fx('Glass Bell', { resonator: 'bell', decay: 6, material: 0, hardness: 0.8, position: 0.15 }),
    fx('Kalimba', { resonator: 'beam', decay: 1.4, material: 0.55, hardness: 0.35, position: 0.12, second: 'plate', tune: -12, secondDecay: 0.6, secondMaterial: 0.8, join: 0.35, balance: 0.25, vary: 0.3 }),
    fx('Skin and Tube', { resonator: 'membrane', decay: 0.7, material: 0.6, hardness: 0.35, position: 0.35, second: 'pipe', tune: 0, secondDecay: 1.6, secondMaterial: 0.35, join: 0.6, balance: 0.6, vary: 0.35 }),
    fx('Rubbed Bowl', { resonator: 'bell', decay: 9, material: 0.05, hardness: 0.1, position: 0.2, second: 'plate', tune: 7, secondDecay: 6, secondMaterial: 0.1, join: 0.3, balance: 0.35, noise: 0.7, noiseTone: 0.25, noiseLength: 3, vary: 0.4 }),
    fx('Steel Plate', { resonator: 'plate', decay: 4, material: 0.1, hardness: 0.7, position: 0.35 }),
  ],
  breath: [
    fx('Warm Clarinet', { pipe: 'clarinet', blow: 0.45, bright: 0.35, air: 0.15, vibrato: 0.1, shape: 0.55 }),
    fx('Night Saxophone', { pipe: 'saxophone', blow: 0.5, bright: 0.45, air: 0.45, vibrato: 0.4, vibratoRate: 4.8, scoop: 0.45, attack: 0.07, slide: 0.08, shape: 0.75, vary: 0.5 }),
    fx('Honking Saxophone', { pipe: 'saxophone', blow: 0.85, bright: 0.8, air: 0.2, vibrato: 0.2, scoop: 0.25, growl: 0.6, attack: 0.02, shape: 0.35 }),
    fx('Breathy Flute', { pipe: 'flute', blow: 0.45, bright: 0.45, air: 0.6, vibrato: 0.45, vibratoRate: 5, shape: 0.65, vary: 0.5 }),
    fx('Far Horn', { pipe: 'horn', blow: 0.35, bright: 0.3, air: 0.1, vibrato: 0.05, attack: 0.12, release: 0.3, shape: 0.6 }),
    fx('Bold Brass', { pipe: 'horn', blow: 0.8, bright: 0.8, air: 0.1, vibrato: 0.15, attack: 0.03, shape: 0.35 }),
  ],
  recorded: [
    fx('Orchestra Strings', { name: 'strings', attack: 0, release: 0.5, tone: 1, dynamics: 0.8 }),
    fx('Distant Strings', { name: 'strings', attack: 0.5, release: 1.4, tone: 0.55, dynamics: 0.6 }),
    fx('Solo Horn Call', { name: 'horns', attack: 0, release: 0.4, tone: 0.8, dynamics: 0.7 }),
    fx('Full Brass', { name: 'brass', attack: 0, release: 0.3, tone: 1, dynamics: 0.9 }),
    fx('Felt Piano', { name: 'piano', attack: 0.01, release: 0.4, tone: 0.45, dynamics: 0.7 }),
  ],
  electric: [
    fx('Classic Tine', { fork: 'tine', decay: 4, hardness: 0.5, bell: 0.45, drive: 0.35 }),
    fx('Bark', { fork: 'tine', decay: 3.5, hardness: 0.85, bell: 0.3, drive: 0.8 }),
    fx('Mellow', { fork: 'tine', decay: 5, hardness: 0.2, bell: 0.15, drive: 0.15 }),
    fx('Reed Keys', { fork: 'reed', decay: 3, hardness: 0.6, bell: 0.3, drive: 0.5 }),
  ],
  wavetable: [
    fx('Supersaw', { table1: 'basic', position1: 0.66, unison: 7, spread: 0.6, cutoff: 9000, attack: 0.01, release: 0.4 }),
    fx('Glass Pad', { table1: 'harmonics', position1: 0.6, level2: 0.4, table2: 'formant', position2: 0.4, attack: 0.8, release: 1.6, lfoPosition: 0.3, lfoRate: 0.2, cutoff: 7000 }),
    fx('Sync Lead', { table1: 'sync', position1: 0.3, envPosition: 0.6, modDecay: 0.4, cutoff: 10000, resonance: 0.2 }),
    fx('Sub Bass', { table1: 'basic', position1: 0, sub: 0.8, cutoff: 600, decay: 0.3, sustain: 0.9, release: 0.1 }),
    fx('Fold Pluck', { table1: 'fold', position1: 0.2, envPosition: 0.8, modDecay: 0.25, attack: 0.002, decay: 0.35, sustain: 0, release: 0.3, cutoff: 6000, filterEnv: 0.4 }),
  ],
  analog: [
    fx('Warm Bass', { second: 0.6, interval: -12, detune: 6, sub: 0.5, cutoff: 320, resonance: 0.3, drive: 0.45, filterEnv: 0.35, filterDecay: 0.25, filterSustain: 0.15, sustain: 0.7, release: 0.12, mono: true, glide: 0.04 }),
    fx('Robot Lead', { wave2: 'pulse', width: 0.3, second: 0.9, detune: 14, sub: 0.2, cutoff: 1400, resonance: 0.35, drive: 0.6, filterEnv: 0.4, filterDecay: 0.3, filterSustain: 0.45, sustain: 0.9, release: 0.15, glide: 0.09, mono: true }),
    fx('Slow Strings', { second: 1, detune: 16, sub: 0, cutoff: 1500, resonance: 0.1, drive: 0.15, filterEnv: 0.15, filterAttack: 0.9, filterDecay: 2, filterSustain: 0.7, attack: 0.7, decay: 1, sustain: 0.9, release: 1.4, drift: 0.5 }),
    fx('Brass Stab', { second: 1, detune: 12, sub: 0.15, cutoff: 500, resonance: 0.15, drive: 0.35, filterEnv: 0.55, filterAttack: 0.05, filterDecay: 0.35, filterSustain: 0.45, attack: 0.02, sustain: 0.85, release: 0.2 }),
    fx('Funk Pluck', { wave1: 'pulse', width: 0.35, second: 0.4, detune: 8, cutoff: 500, resonance: 0.5, drive: 0.4, filterEnv: 0.55, filterDecay: 0.16, filterSustain: 0, decay: 0.3, sustain: 0, release: 0.15, level: 3 }),
    fx('Squelch', { second: 0, sub: 0, cutoff: 260, resonance: 0.85, drive: 0.7, filterEnv: 0.6, filterDecay: 0.2, filterSustain: 0.05, sustain: 0.6, release: 0.08, glide: 0.06, mono: true, drift: 0.15, level: 7 }),
    fx('Worn Keys', { wave1: 'triangle', wave2: 'pulse', second: 0.35, width: 0.25, detune: 9, sub: 0, cutoff: 1800, resonance: 0.1, drive: 0.25, filterEnv: 0.2, filterDecay: 0.8, decay: 1.6, sustain: 0.25, release: 0.5, drift: 0.8 }),
  ],
  // Operators: ratio, level, attack, decay, sustain, release.
  fm: [
    fmPreset('Tine Piano', FM_DEFAULTS.algorithm, 0, FM_DEFAULTS.cutoff, FM_DEFAULTS.operators.map((o) => [o.ratio, o.level, o.attack, o.decay, o.sustain, o.release])),
    fmPreset('Bell', 5, 0, 14000, [[1, 1, 0.001, 5, 0, 2.5], [3.5, 0.55, 0.001, 4, 0, 2], [1, 0.6, 0.001, 3, 0, 1.5], [5.19, 0.3, 0.001, 1.5, 0, 1]]),
    fmPreset('Punch Bass', 1, 0.3, 3000, [[1, 1, 0.002, 0.4, 0.7, 0.1], [1, 0.7, 0.001, 0.25, 0.3, 0.1], [0.5, 0, 0.005, 0.5, 0.6, 0.3], [1, 0, 0.005, 0.5, 0.6, 0.3]]),
    fmPreset('Brass', 1, 0.2, 8000, [[1, 1, 0.06, 0.3, 0.8, 0.2], [1, 0.65, 0.08, 0.4, 0.6, 0.2], [1, 0, 0.005, 0.5, 0.6, 0.3], [1, 0, 0.005, 0.5, 0.6, 0.3]]),
    fmPreset('Sine Organ', 8, 0, 12000, [[0.5, 0.7, 0.005, 1, 1, 0.08], [1, 0.8, 0.005, 1, 1, 0.08], [2, 0.5, 0.005, 1, 1, 0.08], [3, 0.35, 0.005, 1, 1, 0.08]]),
    fmPreset('Metal Pluck', 2, 0.4, 10000, [[1, 1, 0.001, 0.5, 0, 0.3], [1.41, 0.6, 0.001, 0.3, 0, 0.2], [3.73, 0.4, 0.001, 0.2, 0, 0.1], [7, 0.3, 0.001, 0.1, 0, 0.1]]),
  ],
};

/** The factory presets for a track's instrument (none for drums or a sampler). */
export function instrumentPresets(instrument: Instrument): Preset[] {
  if (isSynth(instrument)) return LIBRARY.filter((it) => it.category === 'sounds' && it.instrument === instrument && it.sound).map((it) => ({ name: it.name, settings: { ...it.sound! } }));
  return MODELLED_PRESETS[instrument] ?? [];
}

/* -------------------------------------------------------------------------------------------- MIDI effect presets */

const chord = (name: string, shifts: number[], more: Settings = {}): Preset => fx(name, { shifts: shifts.map((shift) => ({ shift, velocity: 1 })), ...more });

/** Each MIDI effect's factory presets, made for Mobius. A Scale's presets keep its base note: they change the scale, not the key. */
export const MIDI_PRESETS: { [K in MidiEffectKind]: Preset[] } = {
  arp: [
    fx('Up Sixteenths', { style: 'up', rate: 0.25 }),
    fx('Down Eighths', { style: 'down', rate: 0.5 }),
    fx('UpDown Triplets', { style: 'upDown', rate: 1 / 6 }),
    fx('Octave Climb', { style: 'up', rate: 0.25, steps: 2, distance: 12 }),
    fx('Short Stabs', { style: 'chordTrigger', rate: 0.25, gate: 0.4 }),
    fx('Random Sparkle', { style: 'random', rate: 0.125, gate: 0.6, steps: 1, distance: 12 }),
  ],
  chord: [
    chord('Major Triad', [4, 7]),
    chord('Minor Triad', [3, 7]),
    chord('Power Fifth', [7, 12]),
    chord('Major Seventh', [4, 7, 11]),
    chord('Minor Seventh', [3, 7, 10]),
    chord('Sus Four', [5, 7]),
    chord('Octaves', [-12, 12]),
    chord('Strummed Major', [4, 7, 12], { strum: 40, crescendo: 0.3 }),
  ],
  noteEcho: [
    fx('Sixteenth Trail', { steps: 1, velocity: 0.8, feedback: 0.6 }),
    fx('Dotted Eighth', { steps: 3, feedback: 0.4 }),
    fx('Quarter Repeats', { steps: 4, feedback: 0.5 }),
    fx('Rising Fifths', { steps: 2, pitch: 7, feedback: 0.5 }),
    fx('Echoes Only', { steps: 2, mute: true, feedback: 0.6 }),
  ],
  length: [
    fx('Staccato', { length: 0.125 }),
    fx('Sixteenths', { length: 0.25 }),
    fx('Legato', { length: 1, gate: 1.5 }),
    fx('Long Drones', { length: 8 }),
  ],
  pitch: [
    fx('Octave Up', { pitch: 12 }),
    fx('Octave Down', { pitch: -12 }),
    fx('Fifth Up', { pitch: 7 }),
    fx('Fold into Two Octaves', { pitch: 0, lowest: 48, range: 24, mode: 'fold' }),
  ],
  random: [
    fx('Octave Flicker', { chance: 0.3, interval: 12, sign: 'bi' }),
    fx('Scale Wander', { chance: 0.5, choices: 3, interval: 2, sign: 'bi' }),
    fx('Alternate Fifths', { chance: 1, interval: 7, alt: true }),
  ],
  scale: Object.values(SCALES).map((sc) => fx(sc.name, { notes: [...sc.notes] })),
  velocity: [
    fx('Fixed 100', { outHi: 100, mode: 'fixed' }),
    fx('Softer', { outHi: 96 }),
    fx('Louder', { outLo: 64 }),
    fx('Humanize', { random: 12 }),
    fx('Gate Quiet Notes', { lowest: 40, range: 87, mode: 'gate' }),
  ],
};

/** Settings a MIDI effect's presets leave alone: its switch, and a Scale's base note (the song's key). */
const MIDI_KEPT = new Set(['kind', 'on']);
const midiKept = (kind: MidiEffectKind, k: string) => MIDI_KEPT.has(k) || (kind === 'scale' && k === 'base');
const midiKind = (device: string): MidiEffectKind | null => {
  const kind = device.startsWith('midi:') ? device.slice(5) as MidiEffectKind : null;
  return kind && MIDI_EFFECT_KINDS.includes(kind) ? kind : null;
};

export const midiDevice = (kind: MidiEffectKind) => `midi:${kind}`;

/** A MIDI effect's settings, as its presets keep them. */
export function midiSettings(e: BuiltinMidiEffect): Settings {
  return Object.fromEntries(Object.entries(e).filter(([k]) => !midiKept(e.kind, k)).map(([k, v]) => [k, Array.isArray(v) ? v.map((x: unknown) => (x && typeof x === 'object' ? { ...x } : x)) : v])) as Settings;
}

/** Puts a preset on a MIDI effect, from its defaults; its switch (and a Scale's base note) stay. */
export function applyMidiPreset(e: BuiltinMidiEffect, settings: Settings): void {
  Object.assign(e, defaultsOf(midiDevice(e.kind)), readSettings(midiDevice(e.kind), settings));
}

/** An instrument's settings, as its presets keep them. */
export function instrumentSettings(t: Track): Settings | null {
  if (t.kind === 'sampler' || t.kind === 'audio' || t.kind === 'plugin') return null;
  if (isSynth(t.instrument)) return { ...SOUND_DEFAULTS[t.instrument], ...t.sound };
  if (t.instrument === 'string') return { ...STRING_DEFAULTS, ...t.string };
  if (t.instrument === 'mallet') return { ...MALLET_DEFAULTS, ...t.mallet };
  if (t.instrument === 'breath') return { ...BREATH_DEFAULTS, ...t.breath };
  if (t.instrument === 'electric') return { ...ELECTRIC_DEFAULTS, ...t.electric };
  if (t.instrument === 'wavetable') return { ...WAVETABLE_DEFAULTS, ...t.wavetable };
  if (t.instrument === 'analog') return { ...ANALOG_DEFAULTS, ...t.analog };
  if (t.instrument === 'recorded') { const r = recordedOf(t)!; return { ...r, release: r.release ?? RECORDED_RELEASE[r.name] }; }
  if (t.instrument === 'fm') return { ...fmOf(t)! } as unknown as Settings;
  return null;
}

type Shape = Record<string, { lo: number; hi: number } | readonly string[] | 'flag' | 'curves'>;
const range = (r: Record<string, { lo: number; hi: number }>, words: Record<string, readonly string[]> = {}): Shape => ({ ...r, ...words });
const SOUND_SHAPE: Shape = { ...SOUND_RANGE };
const INSTRUMENT_SHAPES: Partial<Record<Instrument, Shape>> = {
  string: range(STRING_RANGE, { exciter: EXCITERS, body: WOODS }),
  mallet: { ...range(MALLET_RANGE, { resonator: RESONATORS, second: SECOND_BODIES }), both: 'flag' },
  breath: range(BREATH_RANGE, { pipe: PIPES }),
  electric: range(ELECTRIC_RANGE, { fork: FORKS }),
  analog: { ...range(ANALOG_RANGE, { wave1: ANALOG_WAVES, wave2: ANALOG_WAVES }), mono: 'flag' },
  recorded: range(RECORDED_RANGE, { name: RECORDED }),
  wavetable: { ...range(WAVETABLE_RANGE, { table1: TABLES, table2: TABLES }), subOctave: { lo: -2, hi: -1 } },
};

/** What a device's settings may be: each number's range, each word's choices, and its switches. */
export function shapeOf(device: string): Shape | null {
  if (device.startsWith('fx:')) {
    const kind = device.slice(3) as EffectKind;
    if (!(kind in EFFECT_PARAMS)) return null;
    return { ...EFFECT_PARAMS[kind], ...Object.fromEntries(Object.entries(EFFECT_WORDS[kind] ?? {}).map(([k, w]) => [k, w.choices])), ...Object.fromEntries(Object.keys(EFFECT_FLAGS[kind] ?? {}).map((k) => [k, 'flag' as const])), ...(EFFECT_CURVES[kind] ? { curves: 'curves' as const } : {}) };
  }
  if (device.startsWith('instrument:')) {
    const inst = device.slice(11) as Instrument;
    return isSynth(inst) ? SOUND_SHAPE : INSTRUMENT_SHAPES[inst] ?? null;
  }
  return null;
}

/** Whether presets can be kept for a device key. */
const knownDevice = (device: string) => !!midiKind(device) || !!shapeOf(device);

/** A preset's settings kept to what the device takes, each in range; unknown ones are left out. */
export function readSettings(device: string, v: unknown): Settings {
  const at = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const kind = midiKind(device);
  if (kind) {
    // A MIDI effect reads its settings as a song file does (midi-effects.ts), then keeps the ones the preset names.
    const read = readMidiEffects([{ ...at, kind }])?.[0];
    return read && read.kind !== 'device' ? Object.fromEntries(Object.entries(midiSettings(read)).filter(([k]) => k in at)) : {};
  }
  // FM's operators are a list, read as a song file reads them; then the settings the preset names are kept.
  if (device === instrumentDevice('fm')) return Object.fromEntries(Object.entries(readFm(at)).filter(([k]) => k in at)) as Settings;
  const shape = shapeOf(device);
  const out: Settings = {};
  if (!shape) return out;
  for (const [k, s] of Object.entries(shape)) {
    const x = at[k];
    if (s === 'flag') { if (typeof x === 'boolean') out[k] = x; }
    else if (s === 'curves') { if (x && typeof x === 'object') out[k] = readCurves(x); }
    else if (Array.isArray(s)) { if (typeof x === 'string' && s.includes(x)) out[k] = x; }
    else if (typeof x === 'number' && Number.isFinite(x)) { const r = s as { lo: number; hi: number }; out[k] = Math.min(r.hi, Math.max(r.lo, x)); }
  }
  return out;
}

/** The device key presets are kept by: `fx:<kind>`, `instrument:<instrument>` or `midi:<kind>`. */
export const effectDevice = (kind: EffectKind) => `fx:${kind}`;
export const instrumentDevice = (instrument: Instrument) => `instrument:${instrument}`;

/** Puts a preset on an effect: it starts from the effect's defaults, so a preset sounds the same on any copy of it. */
export function applyEffectPreset(e: Effect, settings: Settings): void {
  if (!hasAb(e)) return;
  Object.assign(e, defaultsOf(effectDevice(e.kind)), readSettings(effectDevice(e.kind), settings));
}

/** Puts a preset on a track's instrument, from its defaults. */
export function applyInstrumentPreset(t: Track, settings: Settings): void {
  const read = readSettings(instrumentDevice(t.instrument), settings);
  if (isSynth(t.instrument)) t.sound = { ...SOUND_DEFAULTS[t.instrument], ...read };
  else if (t.instrument === 'string') t.string = { ...STRING_DEFAULTS, ...read };
  else if (t.instrument === 'mallet') t.mallet = { ...MALLET_DEFAULTS, ...read };
  else if (t.instrument === 'breath') t.breath = { ...BREATH_DEFAULTS, ...read };
  else if (t.instrument === 'recorded') t.recorded = { ...RECORDED_DEFAULTS, ...read };
  else if (t.instrument === 'electric') t.electric = { ...ELECTRIC_DEFAULTS, ...read };
  else if (t.instrument === 'wavetable') t.wavetable = { ...WAVETABLE_DEFAULTS, ...read };
  else if (t.instrument === 'analog') t.analog = { ...ANALOG_DEFAULTS, ...read };
  else if (t.instrument === 'fm') t.fm = readFm({ ...FM_DEFAULTS, ...read });
}

/** Whether a device's settings are a preset's: every setting the preset names, and the rest at the device's defaults. */
export function matches(current: Settings, preset: Preset, defaults: Settings): boolean {
  const close = (a: unknown, b: unknown): boolean => {
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-4);
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const ka = Object.keys(a), kb = Object.keys(b);
      return ka.length === kb.length && ka.every((k) => close((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
    }
    return a === b;
  };
  return Object.keys(current).every((k) => close(current[k], k in preset.settings ? preset.settings[k] : defaults[k]));
}

/** The default settings of an effect, instrument or MIDI effect, to compare presets with. */
export function defaultsOf(device: string): Settings {
  const kind = midiKind(device);
  if (kind) return midiSettings(newMidiEffect(kind));
  if (device.startsWith('fx:')) {
    const e = newEffect(device.slice(3) as EffectKind, 'x');
    return hasAb(e) ? settingsOf(e) : {};
  }
  const inst = device.slice(11) as Instrument;
  if (isSynth(inst)) return { ...SOUND_DEFAULTS[inst] };
  const modelled: Partial<Record<Instrument, object>> = { string: STRING_DEFAULTS, mallet: MALLET_DEFAULTS, breath: BREATH_DEFAULTS, electric: ELECTRIC_DEFAULTS, wavetable: WAVETABLE_DEFAULTS, fm: FM_DEFAULTS, analog: ANALOG_DEFAULTS, recorded: { ...RECORDED_DEFAULTS, release: RECORDED_RELEASE.strings } };
  return { ...(modelled[inst] as Settings | undefined) };
}

/* ------------------------------------------------------------------------------------------------- Your own presets */

/** Your presets by device key, kept on this computer (as the Library's collections are). */
export type OwnPresets = Record<string, Preset[]>;
export const OWN_PRESETS_KEY = 'mobius.music.presets';
const MAX_OWN = 200;

/** Your presets from storage, each kept to what its device takes. */
export function readOwnPresets(v: unknown): OwnPresets {
  const out: OwnPresets = {};
  if (!v || typeof v !== 'object') return out;
  for (const [device, list] of Object.entries(v as Record<string, unknown>)) {
    if (!knownDevice(device) || !Array.isArray(list)) continue;
    const kept = list.flatMap((p): Preset[] => {
      const name = p && typeof p === 'object' && typeof (p as Preset).name === 'string' ? (p as Preset).name.trim().slice(0, 60) : '';
      return name ? [{ name, settings: readSettings(device, (p as Preset).settings), own: true }] : [];
    }).slice(0, MAX_OWN);
    if (kept.length) out[device] = kept;
  }
  return out;
}

/** Keeps the settings as a preset of yours under a name; the same name again replaces it. */
export function saveOwnPreset(own: OwnPresets, device: string, name: string, settings: Settings): OwnPresets {
  const n = name.trim().slice(0, 60);
  if (!n || !knownDevice(device)) return own;
  const list = (own[device] ?? []).filter((p) => p.name.toLowerCase() !== n.toLowerCase());
  return { ...own, [device]: [...list, { name: n, settings: readSettings(device, settings), own: true as const }].slice(-MAX_OWN) };
}

export function deleteOwnPreset(own: OwnPresets, device: string, name: string): OwnPresets {
  const list = (own[device] ?? []).filter((p) => p.name !== name);
  const next = { ...own };
  if (list.length) next[device] = list; else delete next[device];
  return next;
}
