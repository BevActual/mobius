import type { ReactNode } from 'react';
import { EqGraph, Knob, ParamGrid, Segmented, Select, Switch, type Moved } from '../../ui';
import {
  type ChorusMode, type EchoFlag, EFFECT_NAMES, EFFECT_PARAMS, EFFECT_WORDS, type Effect, type EffectKind, newEffect, type Sidechain, SIDECHAIN_GAIN, type SideEq, SIDE_EQ_RANGE, VIBRATO_START,
} from './song-format';
import { effectHelp } from './studio-help';
import { effectText, type EqEffect, eqBands, eqFromBand } from './studio-view';
import { CardGroup, SoundCard, type RingProps } from './StudioCard';
import {
  bussFace, compressorOut, copiesFace, driveFace, echoFace, filterFace, levelFace, notchFace, pumpFace, repeatFace, roomFace, vowelFace, type Axis, type Face,
} from './StudioFaces';
import { ShaperBand, ShaperPanel, shaperIdle } from './StudioShaper';

/**
 * Each effect's card in the Device view: a picture of what it does to the sound, its three or four main settings, and the
 * rest in groups one press deeper (docs/design/looks 96-music, 3-faces).
 */

/** How an effect's setting reads: "+3.0 dB", "1.2 kHz", "4:1", "12 ms", "35%", "2.0 s". */
const EFFECT_CELLS: { [K in EffectKind]: readonly { k: string; name: string; step: number; log?: boolean; origin?: number }[] } = {
  eq: [],
  compressor: [{ k: 'threshold', name: 'Threshold', step: 1, origin: 0 }, { k: 'ratio', name: 'Ratio', step: 0.1, log: true }, { k: 'attack', name: 'Attack', step: 0.001, log: true }, { k: 'release', name: 'Release', step: 0.01, log: true }, { k: 'makeup', name: 'Makeup', step: 0.5 }],
  delay: [{ k: 'feedback', name: 'Repeats', step: 0.01 }, { k: 'mix', name: 'Mix', step: 0.01 }],
  reverb: [{ k: 'size', name: 'Size', step: 0.1, log: true }, { k: 'damp', name: 'Damp', step: 0.01 }, { k: 'mix', name: 'Mix', step: 0.01 }],
  gate: [{ k: 'threshold', name: 'Threshold', step: 1, origin: 0 }, { k: 'return', name: 'Return', step: 0.5 }, { k: 'floor', name: 'Floor', step: 1, origin: 0 }, { k: 'attack', name: 'Attack', step: 0.0001, log: true }, { k: 'hold', name: 'Hold', step: 0.001, log: true }, { k: 'release', name: 'Release', step: 0.001, log: true }],
  limiter: [{ k: 'gain', name: 'Gain', step: 0.5, origin: 0 }, { k: 'ceiling', name: 'Ceiling', step: 0.1, origin: 0 }, { k: 'release', name: 'Release', step: 0.001, log: true }],
  saturator: [{ k: 'drive', name: 'Drive', step: 0.5, origin: 0 }, { k: 'shape', name: 'Shape', step: 0.01 }, { k: 'output', name: 'Output', step: 0.5, origin: 0 }, { k: 'mix', name: 'Mix', step: 0.01 }],
  autofilter: [{ k: 'cutoff', name: 'Frequency', step: 1, log: true }, { k: 'resonance', name: 'Resonance', step: 0.1, log: true }, { k: 'drive', name: 'Drive', step: 0.5 }, { k: 'rate', name: 'Rate', step: 0.01, log: true }, { k: 'depth', name: 'Amount', step: 1 }],
  // Live 12's Chorus-Ensemble (29.8): Rate, Amount, Feedback and Dry/Wet, with the delay the voice moves around. The
  // high-pass is a switch and its frequency, drawn beside the mode.
  chorus: [{ k: 'delay', name: 'Delay', step: 0.0005 }, { k: 'rate', name: 'Rate', step: 0.01, log: true }, { k: 'depth', name: 'Amount', step: 0.0001 }, { k: 'feedback', name: 'Feedback', step: 0.01 }, { k: 'mix', name: 'Mix', step: 0.01 }],
  phaser: [{ k: 'center', name: 'Frequency', step: 1, log: true }, { k: 'rate', name: 'Rate', step: 0.01, log: true }, { k: 'depth', name: 'Amount', step: 1 }, { k: 'mix', name: 'Mix', step: 0.01 }],
  // Live 12's Drum Buss (29.12): the distortion's type and the Comp and Force To Note switches sit above the knobs.
  drumbuss: [{ k: 'trim', name: 'Trim', step: 0.5, origin: 0 }, { k: 'drive', name: 'Drive', step: 0.01 }, { k: 'crunch', name: 'Crunch', step: 0.01 }, { k: 'damp', name: 'Damp', step: 10, log: true },
    { k: 'transients', name: 'Transients', step: 0.01, origin: 0 }, { k: 'boom', name: 'Boom', step: 0.01 }, { k: 'freq', name: 'Freq', step: 0.5 }, { k: 'decay', name: 'Decay', step: 0.01 },
    { k: 'output', name: 'Output', step: 0.5, origin: 0 }, { k: 'mix', name: 'Mix', step: 0.01 }],
  // Live 12's Echo (29.14): its times are chosen from note values (or set in ms with Sync off) above the knobs; the
  // switches (Link, Sync, Filter, Gate, Ducking and the rest) sit under them, and knobs a switch leaves idle are dimmed.
  echo: [{ k: 'leftMs', name: 'Left ms', step: 1, log: true }, { k: 'rightMs', name: 'Right ms', step: 1, log: true }, { k: 'leftOffset', name: 'Left shift', step: 0.01, origin: 0 }, { k: 'rightOffset', name: 'Right shift', step: 0.01, origin: 0 },
    { k: 'input', name: 'Input', step: 0.5, origin: 0 }, { k: 'feedback', name: 'Repeats', step: 0.01 }, { k: 'hp', name: 'Lows cut', step: 1, log: true }, { k: 'hpRes', name: 'Cut rings', step: 0.01 },
    { k: 'lp', name: 'Tone', step: 1, log: true }, { k: 'lpRes', name: 'Tone rings', step: 0.01 }, { k: 'freq', name: 'Speed', step: 0.01, log: true }, { k: 'rate', name: 'Rate', step: 0.25, log: true },
    { k: 'phase', name: 'Phase', step: 1 }, { k: 'modDelay', name: 'Moves time', step: 0.01 }, { k: 'modFilter', name: 'Moves tone', step: 0.01 }, { k: 'envMix', name: 'Follows level', step: 0.01 },
    { k: 'gateThreshold', name: 'Gate at', step: 1, origin: 0 }, { k: 'gateRelease', name: 'Gate release', step: 0.001, log: true }, { k: 'duckThreshold', name: 'Duck at', step: 1, origin: 0 }, { k: 'duckRelease', name: 'Duck release', step: 0.001, log: true },
    { k: 'noise', name: 'Noise', step: 0.01 }, { k: 'noiseMorph', name: 'Noise kind', step: 0.01 }, { k: 'wobble', name: 'Wobble', step: 0.01 }, { k: 'wobbleMorph', name: 'Wobble kind', step: 0.01 },
    { k: 'reverb', name: 'Reverb', step: 0.01 }, { k: 'decay', name: 'Decay', step: 0.01 }, { k: 'stereo', name: 'Stereo', step: 0.01, origin: 1 }, { k: 'output', name: 'Output', step: 0.5, origin: 0 },
    { k: 'mix', name: 'Mix', step: 0.01 }],
  // Interval and Grid are chosen from note values above the knobs, as Live 12's Beat Repeat (29.5) has them.
  // How often it ducks, and what it follows, are chosen above the knobs.
  pump: [{ k: 'amount', name: 'Depth', step: 0.01 }, { k: 'length', name: 'Length', step: 0.01 }],
  // What the curves move, how often they go round and which part of the sound are chosen in its own panel (StudioShaper.tsx).
  beatshaper: [{ k: 'amount', name: 'Amount', step: 0.01 }, { k: 'smooth', name: 'Smooth', step: 0.01 }, { k: 'resonance', name: 'Resonance', step: 0.01 }, { k: 'lowFreq', name: 'Lows to', step: 1, log: true }, { k: 'highFreq', name: 'Highs from', step: 1, log: true }],
  talkbox: [{ k: 'mouth', name: 'Mouth', step: 0.01 }, { k: 'tone', name: 'Tone', step: 0.1, origin: 0 }, { k: 'sharp', name: 'Sharp', step: 0.01 }, { k: 'drive', name: 'Drive', step: 0.01 }, { k: 'mix', name: 'Mix', step: 0.01 }],
  beatrepeat: [{ k: 'offset', name: 'Offset', step: 1 }, { k: 'chance', name: 'Chance', step: 0.01 }, { k: 'gate', name: 'Gate', step: 1 }, { k: 'volume', name: 'Volume', step: 0.5, origin: 0 }, { k: 'decay', name: 'Decay', step: 0.01 }],
};
/** The words an effect's choices read as. */
const WORD_NAMES: Record<string, string> = { filter: 'Filter', circuit: 'Circuit', clean: 'Clean', warm: 'Warm', shape: 'Shape', lowpass: 'Low-pass', highpass: 'High-pass', bandpass: 'Band-pass', notch: 'Notch', sine: 'Sine', triangle: 'Triangle', square: 'Square', sawtooth: 'Saw', type: 'Drive type', soft: 'Soft', medium: 'Medium', hard: 'Hard', mode: 'Channels', stereo: 'Stereo', pingpong: 'Ping Pong', midside: 'Mid/Side', wave: 'Waveform', sawup: 'Saw up', sawdown: 'Saw down', noise: 'Noise', reverbAt: 'Reverb', pre: 'Pre', post: 'Post', feedback: 'Feedback' };
/** Which EQ setting each band's handle moves, low to high: what Mobius changed shows on the band it belongs to. */
const EQ_FIELDS: readonly Partial<Record<'freq' | 'gain' | 'q', string>>[] = [
  { freq: 'lowFreq', gain: 'low' }, { freq: 'midFreq', gain: 'mid', q: 'midQ' }, { freq: 'highFreq', gain: 'high' },
];
/** A delay's echo time, in beats, as note values (a beat is a quarter note). */
export const EFFECT_DETAILS: { [K in EffectKind]: string } = {
  eq: 'Lifts or cuts the lows, mids and highs',
  compressor: 'Evens out loud and quiet notes',
  delay: 'Echoes that fade, in time with the song',
  reverb: 'Puts the track in a room or hall',
  gate: 'Silences the track below a level',
  limiter: 'Keeps the loudest peaks under a ceiling',
  saturator: 'Warmth and grit from driving it hard',
  autofilter: 'A filter that sweeps up and down by itself',
  chorus: 'Thickens with a slightly detuned copy, spreads it wide, or wobbles in pitch',
  phaser: 'A sweeping, swirling notch',
  beatrepeat: 'Stutters: repeats a slice of the beat',
  pump: 'Ducks on the beat and swells back, as house music breathes',
  beatshaper: 'Draw how its volume, filter, place, width, drive or time move with the beat',
  talkbox: 'Makes a synth say vowels, or what another track sings',
  drumbuss: 'Glues drums together: drive, punch and a tuned low boom',
  echo: 'Two echoes, ping-pong or wide, with filters, wobble and a room',
};
/** Beat Repeat's Interval (how often it takes a slice) and Grid (how long the slice is), in sixteenths (Live 12, 29.5). */
const REPEAT_INTERVALS = [{ value: '0.5', label: '1/32' }, { value: '1', label: '1/16' }, { value: '2', label: '1/8' }, { value: '4', label: '1/4' }, { value: '8', label: '1/2' }, { value: '16', label: '1 Bar' }, { value: '32', label: '2 Bars' }, { value: '64', label: '4 Bars' }];
const REPEAT_GRIDS = [{ value: '16', label: '1 Bar' }, { value: '8', label: '1/2' }, { value: '4', label: '1/4' }, { value: String(8 / 3), label: '1/6' }, { value: '2', label: '1/8' }, { value: String(4 / 3), label: '1/12' }, { value: '1', label: '1/16' }, { value: String(2 / 3), label: '1/24' }, { value: '0.5', label: '1/32' }];
const REPEAT_MIXES = [{ value: 'mix', label: 'Mix' }, { value: 'insert', label: 'Insert' }, { value: 'gate', label: 'Gate' }] as const;
/** A note value among `choices` for a length in sixteenths, or the sixteenths themselves when a file gave another. */
const sixteenthChoices = (choices: readonly { value: string; label: string }[], v: number) => {
  const near = choices.find((c) => Math.abs(Number(c.value) - v) < 1e-3);
  return { value: near?.value ?? String(v), choices: near ? choices : [...choices, { value: String(v), label: `${Number(v.toFixed(2))}/16` }] };
};
const CHORUS_MODES_SHOWN = [{ value: 'chorus', label: 'Chorus' }, { value: 'ensemble', label: 'Ensemble' }, { value: 'vibrato', label: 'Vibrato' }] as const;
/** The high-pass a Chorus-Ensemble's switch turns on at, and its frequency knob's range (Live 12, 29.8: 20 Hz to 2 kHz). */
const CHORUS_HIGHPASS = { on: 200, lo: 20, hi: 2000 } as const;
/** Settings that do nothing in a mode, drawn dimmed as Live draws them: Vibrato has no Feedback or Dry/Wet. */
const idleIn = (e: Effect, k: string) => (e.kind === 'beatshaper' && shaperIdle(e, k)) || (e.kind === 'autofilter' && k === 'drive' && e.circuit === 'clean') || (e.kind === 'talkbox' && k === 'mouth' && (e.moves !== 'hand' || !!e.sidechain?.track)) || (e.kind === 'chorus' && ((e.mode === 'vibrato' && (k === 'feedback' || k === 'mix')) || (e.mode === 'ensemble' && k === 'feedback'))) || (e.kind === 'echo' && echoIdle(e, k));
/** Echo's knobs that a switch leaves idle: the ms times when synced, the right side's when linked, the filter's when it is off, and so on. */
function echoIdle(e: Extract<Effect, { kind: 'echo' }>, k: string): boolean {
  if (k === 'leftMs' || k === 'rightMs') return e.sync || (k === 'rightMs' && e.link);
  if (k === 'hp' || k === 'hpRes' || k === 'lp' || k === 'lpRes') return !e.filter;
  if (k === 'freq') return e.modSync;
  if (k === 'rate') return !e.modSync;
  if (k === 'gateThreshold' || k === 'gateRelease') return !e.gate;
  if (k === 'duckThreshold' || k === 'duckRelease') return !e.duck;
  if (k === 'decay') return e.reverb <= 0;
  return false;
}
/** Echo's synced times as note values, in sixteenths: straight, dotted and triplet (Live 12's Notes, Dotted, Triplet). */
const ECHO_TIMES = [
  { value: '0.5', label: '1/32' }, { value: String(2 / 3), label: '1/16 T' }, { value: '0.75', label: '1/32 D' }, { value: '1', label: '1/16' }, { value: String(4 / 3), label: '1/8 T' }, { value: '1.5', label: '1/16 D' },
  { value: '2', label: '1/8' }, { value: String(8 / 3), label: '1/4 T' }, { value: '3', label: '1/8 D' }, { value: '4', label: '1/4' }, { value: String(16 / 3), label: '1/2 T' }, { value: '6', label: '1/4 D' },
  { value: '8', label: '1/2' }, { value: '12', label: '1/2 D' }, { value: '16', label: '1 Bar' }, { value: '32', label: '2 Bars' },
];
const ECHO_SWITCHES: readonly { k: EchoFlag; name: string }[] = [
  { k: 'sync', name: 'Sync' }, { k: 'link', name: 'Link' }, { k: 'distort', name: 'Input drive' }, { k: 'invert', name: 'Invert feedback' }, { k: 'filter', name: 'Filter' },
  { k: 'modSync', name: 'Mod sync' }, { k: 'x4', name: 'Mod ×4' }, { k: 'gate', name: 'Gate' }, { k: 'duck', name: 'Ducking' }, { k: 'repitch', name: 'Repitch' },
];
type Chorus = Extract<Effect, { kind: 'chorus' }>;
/** A mode change; a Chorus still where it started moves to where a Vibrato starts, and back, as Live's modes do. */
function setChorusMode(e: Chorus, mode: ChorusMode) {
  const from = mode === 'vibrato' ? CHORUS_START : VIBRATO_START, to = mode === 'vibrato' ? VIBRATO_START : CHORUS_START;
  if ((['delay', 'rate', 'depth'] as const).every((k) => Math.abs(e[k] - from[k]) < 1e-9)) Object.assign(e, to);
  e.mode = mode;
}
const CHORUS_START = { delay: EFFECT_PARAMS.chorus.delay!.start, rate: EFFECT_PARAMS.chorus.rate!.start, depth: EFFECT_PARAMS.chorus.depth!.start } as const;
const DELAY_TIMES = [{ value: '0.25', label: '1/16' }, { value: '0.5', label: '1/8' }, { value: '0.75', label: '3/16' }, { value: '1', label: '1/4' }, { value: '1.5', label: '3/8' }, { value: '2', label: '1/2' }] as const;

/** A track that can key a compressor: any other track, by id and name. */
export type SideSource = { id: string; name: string };
const NO_SIDECHAIN = ' none';
/** The track Pump ducks to, Beat Shaper starts with, or Talk Box says the words of: heard before its volume and effects, so it can be turned all the way down. */
function FollowTrack({ effect, label, none, sources, onChange }: { effect: Extract<Effect, { kind: 'pump' | 'beatshaper' | 'talkbox' }>; label: string; none: string; sources: readonly SideSource[]; onChange: (fn: (e: Effect) => void, tag?: string) => void }) {
  const track = effect.sidechain?.track;
  const choices = [{ value: NO_SIDECHAIN, label: none }, ...sources.map((t) => ({ value: t.id, label: t.name || 'Untitled track' }))];
  if (track !== undefined && !sources.some((t) => t.id === track)) choices.push({ value: track, label: 'A track no longer in the song' });
  return <Select label={label} value={track ?? NO_SIDECHAIN} choices={choices}
    onChange={(id) => onChange((e) => { const x = e as { sidechain?: Sidechain }; if (id === NO_SIDECHAIN) delete x.sidechain; else x.sidechain = { track: id }; }, 'fx:side')} />;
}
/** How often Pump ducks, and how long Talk Box's mouth takes, in sixteenths. */
const PUMP_RATES = [{ value: '2', label: '1/8' }, { value: '4', label: '1/4' }, { value: '8', label: '1/2' }, { value: '16', label: '1 Bar' }];
const MOUTH_TIMES = [{ value: '0.5', label: '1/32' }, { value: '1', label: '1/16' }, { value: '2', label: '1/8' }, { value: '3', label: '3/16' }, { value: '4', label: '1/4' }, { value: '8', label: '1/2' }, { value: '16', label: '1 Bar' }];
const VOWEL_CHOICES = [{ value: 'ah', label: 'Ah' }, { value: 'eh', label: 'Eh' }, { value: 'ee', label: 'Ee' }, { value: 'oh', label: 'Oh' }, { value: 'oo', label: 'Oo' }] as const;
const MOUTH_CHOICES = [{ value: 'note', label: 'Each note' }, { value: 'beat', label: 'The beat' }, { value: 'hand', label: 'By hand' }] as const;
/**
 * The compressor's Sidechain section (Live 12 manual, 29.9.1): Audio From picks the track whose level triggers it, Gain
 * raises or lowers that level, and Mix blends the keyed compression with its own.
 */
export function SidechainSection({ effect, name, sources, onChange }: { effect: Extract<Effect, { kind: 'compressor' | 'gate' | 'device' }>; name: string; sources: readonly SideSource[]; onChange: (fn: (e: Effect) => void, tag?: string) => void }) {
  const side = effect.sidechain;
  const put = (fn: (s: Sidechain) => void, tag: string) => onChange((e) => { const x = e as { sidechain?: Sidechain }; if (x.sidechain) fn(x.sidechain); }, tag);
  /** Changes the sidechain, which goes once it has neither a track nor an EQ. */
  const edit = (fn: (s: Sidechain) => void, tag: string) => onChange((e) => { const x = e as { sidechain?: Sidechain }; const s = { ...(x.sidechain ?? {}) }; fn(s); if (s.track !== undefined || s.eq) x.sidechain = s; else delete x.sidechain; }, tag);
  const choices = [{ value: NO_SIDECHAIN, label: 'None' }, ...sources.map((t) => ({ value: t.id, label: t.name || 'Untitled track' }))];
  if (side?.track !== undefined && !sources.some((t) => t.id === side.track)) choices.push({ value: side.track, label: 'A track no longer in the song' });
  const eq = side?.eq;
  const shapes = eq && (eq.type === 'peaking' || eq.type === 'lowshelf' || eq.type === 'highshelf');
  const putEq = (fn: (q: SideEq) => void, tag: string) => put((s) => { if (s.eq) fn(s.eq); }, tag);
  const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`);
  return (
    <section className="studio-fx-side" aria-label={`${name} sidechain`}>
      <h4 className="studio-dev-head">Sidechain</h4>
      <Select label="Audio from" value={side?.track ?? NO_SIDECHAIN} choices={choices}
        onChange={(id) => edit((s) => { if (id === NO_SIDECHAIN) { delete s.track; delete s.pre; delete s.gain; delete s.mix; } else s.track = id; }, 'fx:side')} />
      {side?.track !== undefined && <ParamGrid label={`${name} sidechain settings`} columns={2}>
        <Knob label="Gain" value={side.gain ?? 0} min={SIDECHAIN_GAIN.lo} max={SIDECHAIN_GAIN.hi} step={0.5} origin={0} reset={0} format={(v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`}
          onChange={(v) => put((s) => { const g = Math.round(v * 10) / 10; if (g === 0) delete s.gain; else s.gain = g; }, 'fx:side-gain')} />
        <Knob label="Mix" value={side.mix ?? 1} min={0} max={1} step={0.01} reset={1} format={(v) => `${Math.round(v * 100)}%`}
          onChange={(v) => put((s) => { const m = Math.round(v * 100) / 100; if (m === 1) delete s.mix; else s.mix = m; }, 'fx:side-mix')} />
      </ParamGrid>}
      {side?.track !== undefined && <Switch label="Before its volume" detail="Hears the other track before its volume and effects, so it can be turned down and still be followed" checked={!!side.pre} onChange={(on) => put((s) => { if (on) s.pre = true; else delete s.pre; }, 'fx:side-pre')} />}
      {side?.track !== undefined && <p className="studio-dev-note">Ducks under the other track's level. Automatic makeup is off while keyed.</p>}
      {/* The sidechain EQ (Live 12, 29.9.1): only its band of what triggers it counts, with or without another track. */}
      <Switch label="Sidechain EQ" checked={!!eq && eq.on !== false}
        onChange={(on) => edit((s) => { if (on) { s.eq = s.eq ? { ...s.eq } : { type: 'highpass', freq: SIDE_EQ_RANGE.freq.start }; delete s.eq.on; } else if (s.eq) s.eq = { ...s.eq, on: false }; }, 'fx:side-eq')} />
      {eq && eq.on !== false && <>
        <Select label="EQ type" value={eq.type} choices={SIDE_EQ_TYPES} onChange={(v) => putEq((q) => { q.type = v as SideEq['type']; if (!(v === 'peaking' || v === 'lowshelf' || v === 'highshelf')) delete q.gain; }, 'fx:side-eq-type')} />
        <ParamGrid label={`${name} sidechain EQ`} columns={shapes ? 3 : 2}>
          <Knob label="Frequency" value={eq.freq} min={SIDE_EQ_RANGE.freq.lo} max={SIDE_EQ_RANGE.freq.hi} step={1} scale="log" reset={SIDE_EQ_RANGE.freq.start} format={hz} onChange={(v) => putEq((q) => { q.freq = Math.round(v); }, 'fx:side-eq-freq')} />
          <Knob label="Q" value={eq.q ?? SIDE_EQ_RANGE.q.start} min={SIDE_EQ_RANGE.q.lo} max={SIDE_EQ_RANGE.q.hi} step={0.01} scale="log" reset={SIDE_EQ_RANGE.q.start} format={(v) => v.toFixed(2)}
            onChange={(v) => putEq((q) => { const r = Math.round(v * 100) / 100; if (r === SIDE_EQ_RANGE.q.start) delete q.q; else q.q = r; }, 'fx:side-eq-q')} />
          {shapes && <Knob label="EQ gain" value={eq.gain ?? 0} min={SIDE_EQ_RANGE.gain.lo} max={SIDE_EQ_RANGE.gain.hi} step={0.5} origin={0} reset={0} format={(v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`}
            onChange={(v) => putEq((q) => { const g = Math.round(v * 10) / 10; if (g === 0) delete q.gain; else q.gain = g; }, 'fx:side-eq-gain')} />}
        </ParamGrid>
      </>}
    </section>
  );
}
/** The sidechain EQ's filter types, named as Live's. */
const SIDE_EQ_TYPES = [{ value: 'lowpass', label: 'Low-pass' }, { value: 'highpass', label: 'High-pass' }, { value: 'bandpass', label: 'Band-pass' }, { value: 'notch', label: 'Notch' }, { value: 'peaking', label: 'Bell' }, { value: 'lowshelf', label: 'Low shelf' }, { value: 'highshelf', label: 'High shelf' }];

type Of<K extends EffectKind> = Extract<Effect, { kind: K }>;
type BuiltIn = Of<EffectKind>;
type Change = (fn: (e: Effect) => void, tag?: string) => void;

/** The settings in front, by effect; everything else its table names is one press deeper. */
const FRONT: { [K in EffectKind]: readonly string[] } = {
  eq: ['low', 'mid', 'high'], compressor: ['threshold', 'ratio', 'attack', 'release'], delay: ['time', 'feedback', 'mix'], reverb: ['size', 'damp', 'mix'], gate: ['threshold', 'floor', 'hold', 'release'],
  limiter: ['gain', 'ceiling', 'release'], saturator: ['drive', 'shape', 'output', 'mix'], autofilter: ['cutoff', 'resonance', 'rate', 'depth'], chorus: ['rate', 'depth', 'feedback', 'mix'], phaser: ['center', 'rate', 'depth', 'mix'],
  drumbuss: ['drive', 'crunch', 'transients', 'boom'], echo: ['left', 'feedback', 'lp', 'mix'], beatrepeat: ['grid', 'gate', 'decay', 'chance'], pump: ['amount', 'length', 'rate'], beatshaper: ['amount', 'smooth', 'resonance'], talkbox: ['mouth', 'tone', 'sharp', 'mix'],
};
/** Echo has the most settings of all: they are kept in groups named for what they do. */
const ECHO_GROUPS: readonly { name: string; cells: readonly string[]; words?: readonly string[]; flags?: readonly EchoFlag[] }[] = [
  { name: 'When the echoes come', cells: ['leftMs', 'rightMs', 'leftOffset', 'rightOffset'], words: ['mode'], flags: ['sync', 'link', 'repitch'] },
  { name: 'How they sound', cells: ['input', 'hp', 'hpRes', 'lpRes', 'stereo', 'output'], flags: ['filter', 'distort', 'invert'] },
  { name: 'What moves by itself', cells: ['freq', 'rate', 'phase', 'modDelay', 'modFilter', 'envMix'], words: ['wave'], flags: ['modSync', 'x4'] },
  { name: 'Worn tape', cells: ['noise', 'noiseMorph', 'wobble', 'wobbleMorph'] },
  { name: 'Room', cells: ['reverb', 'decay'], words: ['reverbAt'] },
  { name: 'Making way', cells: ['gateThreshold', 'gateRelease', 'duckThreshold', 'duckRelease'], flags: ['gate', 'duck'] },
];
/** Settings heard in steps (note values), which a ring turns through one at a time. */
const STEPPED: Partial<Record<EffectKind, Record<string, { name: string; help: string; choices: (v: number) => { value: string; choices: readonly { value: string; label: string }[] } }>>> = {
  delay: { time: { name: 'Time', help: 'How long after the sound each echo comes.', choices: (v) => ({ value: String(v), choices: DELAY_TIMES.some((c) => c.value === String(v)) ? DELAY_TIMES : [...DELAY_TIMES, { value: String(v), label: `${v} beats` }] }) } },
  echo: { left: { name: 'Time', help: 'How long after the sound each echo comes.', choices: (v) => sixteenthChoices(ECHO_TIMES, v) } },
  beatrepeat: { grid: { name: 'Slice', help: 'How long the slice it repeats is.', choices: (v) => sixteenthChoices(REPEAT_GRIDS, v) } },
  pump: { rate: { name: 'Every', help: 'How often it ducks.', choices: (v) => sixteenthChoices(PUMP_RATES, v) } },
};
const inOrder = (choices: readonly { value: string; label: string }[]) => [...choices].sort((a, b) => Number(a.value) - Number(b.value));

/** What an effect is drawn as; an EQ and a Beat Shaper are drawn by their own graphs instead. */
function faceOf(e: BuiltIn, waits: (...k: string[]) => boolean): Face | null {
  const all = EFFECT_PARAMS[e.kind], values = e as unknown as Record<string, number>;
  const axis = (k: string, log?: boolean): Axis => { const r = all[k]!, cell = EFFECT_CELLS[e.kind].find((c) => c.k === k); return { k, value: values[k]!, min: r.lo, max: r.hi, reset: r.start, step: cell?.step ?? 0.01, ...(log ?? cell?.log ? { scale: 'log' as const } : {}) }; };
  switch (e.kind) {
    case 'compressor': return levelFace({ label: 'What it holds down', name: 'Threshold', threshold: axis('threshold'), out: compressorOut(e.threshold, e.ratio, e.makeup), proposed: waits('threshold') });
    case 'limiter': return levelFace({ label: 'The ceiling nothing goes over', name: 'Ceiling', threshold: axis('ceiling'), gain: e.gain, out: compressorOut(e.ceiling, 1000, 0), proposed: waits('ceiling') });
    case 'gate': return levelFace({ label: 'What it lets through', name: 'Threshold', threshold: axis('threshold'), below: true, out: (db) => (db < e.threshold ? Math.max(-60, db + e.floor) : db), proposed: waits('threshold') });
    case 'delay': return echoFace({ left: e.time, right: e.time, feedback: axis('feedback'), pingpong: false, mix: e.mix, proposed: waits('feedback') });
    case 'echo': {
      const beats = (sixteenths: number, ms: number, offset: number) => (e.sync ? (sixteenths / 4) * (1 + offset) : ms / 500);
      const left = beats(e.left, e.leftMs, e.leftOffset);
      return echoFace({ left, right: e.link ? left : beats(e.right, e.rightMs, e.rightOffset), feedback: axis('feedback'), pingpong: e.mode === 'pingpong', mix: e.mix, proposed: waits('feedback') });
    }
    case 'reverb': return roomFace({ size: axis('size', true), damp: e.damp, mix: e.mix, proposed: waits('size') });
    case 'saturator': return driveFace({ drive: axis('drive'), shape: e.shape, mix: e.mix, proposed: waits('drive') });
    case 'autofilter': return filterFace({ label: 'The filter, and how far it sweeps', name: 'Frequency and resonance', waves: [{ wave: 'saw', level: 1 }], kind: e.filter, steep: e.circuit === 'warm' ? 2 : 1, cutoff: axis('cutoff', true), ring: axis('resonance', true), sweep: Math.min(3, Math.log2(1 + e.depth / Math.max(20, e.cutoff))), proposed: waits('cutoff', 'resonance') });
    case 'chorus': return copiesFace({ depth: axis('depth'), voices: e.mode === 'ensemble' ? 4 : e.mode === 'vibrato' ? 1 : 3, wide: e.mode === 'ensemble', mix: e.mode === 'vibrato' ? 1 : e.mix, proposed: waits('depth') });
    case 'phaser': return notchFace({ center: axis('center', true), depth: axis('depth'), mix: e.mix, proposed: waits('center', 'depth') });
    case 'drumbuss': return bussFace({ transients: axis('transients'), drive: e.drive, boom: e.boom, decay: e.decay, proposed: waits('transients') });
    case 'beatrepeat': return repeatFace({ offset: axis('offset'), gate: e.gate, grid: e.grid, interval: e.interval, decay: e.decay, chance: e.chance, proposed: waits('offset') });
    case 'pump': return pumpFace({ amount: axis('amount'), length: axis('length'), rate: e.rate, proposed: waits('amount', 'length') });
    case 'talkbox': return vowelFace({ from: e.from, to: e.to, mouth: e.mouth, tone: axis('tone'), sharp: axis('sharp'), moves: e.moves !== 'hand', proposed: waits('tone', 'sharp') });
    default: return null;
  }
}

export function EffectCard({ effect, sources, moved, proposed, onChange }: { effect: BuiltIn; sources: readonly SideSource[]; moved?: ReadonlyMap<string, Moved>; proposed?: ReadonlySet<string>; onChange: Change }) {
  const kind = effect.kind, name = EFFECT_NAMES[kind], values = effect as unknown as Record<string, number>;
  const key = (k: string) => `fx:${effect.id}:${k}`;
  const waits = (...ks: string[]) => ks.some((k) => proposed?.has(key(k)));
  const setNumber = (k: string, v: number) => onChange((e) => { (e as unknown as Record<string, number>)[k] = v; }, `fx:${k}`);
  const cells = EFFECT_CELLS[kind];
  const knob = (k: string): RingProps => {
    const stepped = STEPPED[kind]?.[k], r = EFFECT_PARAMS[kind][k]!;
    // Echo's times are note values only while it keeps to the beat; else its first ring is in milliseconds.
    if (kind === 'echo' && k === 'left' && !(effect as Of<'echo'>).sync) return { ...knob('leftMs'), label: 'Time' };
    if (stepped) {
      const { value, choices } = stepped.choices(values[k]!), list = inOrder(choices), start = inOrder(stepped.choices(r.start).choices).findIndex((c) => Math.abs(Number(c.value) - r.start) < 1e-3);
      const name = kind === 'pump' && (effect as Of<'pump'>).sidechain?.track ? 'Swells within' : stepped.name;
      return { label: name, help: stepped.help, value: Math.max(0, list.findIndex((c) => c.value === value)), min: 0, max: list.length - 1, step: 1, reset: Math.max(0, start), format: (i) => list[Math.round(i)]?.label ?? '', moved: moved?.get(key(k)), proposed: waits(k), onChange: (i) => setNumber(k, Number(list[Math.round(i)]!.value)) };
    }
    const cell = kind === 'eq' ? { low: 'Lows', mid: 'Middle', high: 'Highs' }[k] : undefined, c = cells.find((x) => x.k === k);
    return {
      label: cell ?? c!.name, value: values[k]!, min: r.lo, max: r.hi, step: c?.step ?? 0.5, scale: c?.log ? 'log' : 'linear', origin: c?.origin ?? (r.lo < 0 && r.hi > 0 ? 0 : undefined), reset: r.start, disabled: idleIn(effect, k),
      format: (v) => effectText(kind, k, v), help: effectHelp(kind, k), moved: moved?.get(key(k)), proposed: waits(k), onChange: (v) => setNumber(k, v),
    };
  };
  const small = (k: string) => { const { label, ...rest } = knob(k); return <Knob key={k} label={label} {...rest} />; };
  const word = (k: string, bare?: boolean) => {
    const w = EFFECT_WORDS[kind]![k]!;
    return <Select key={k} hideLabel={bare} label={WORD_NAMES[k] ?? k} value={(effect as unknown as Record<string, string>)[k] ?? w.start} choices={w.choices.map((c) => ({ value: c, label: WORD_NAMES[c] ?? c }))} onChange={(v) => onChange((e) => { (e as unknown as Record<string, string>)[k] = v; }, `fx:${k}`)} />;
  };
  const front = FRONT[kind], deeper = cells.filter((c) => !front.includes(c.k)).map((c) => c.k);
  const flag = (k: string, label: string, detail?: string, disabled?: boolean) => (
    <Switch key={k} label={label} detail={detail} disabled={disabled} checked={!!(effect as unknown as Record<string, boolean>)[k]} onChange={(on) => onChange((e) => { (e as unknown as Record<string, boolean>)[k] = on; }, `fx:${k}`)} />
  );

  // Everything else, by effect; what is left of its settings leads.
  const rest: ReactNode[] = [];
  const more = (title: string, before?: ReactNode, after?: ReactNode, keys: readonly string[] = deeper) => rest.push(
    <CardGroup key={title} name={title}>
      {before}
      {keys.length > 0 && <ParamGrid label={title} columns={3}>{keys.map(small)}{kind === 'chorus' && chorusCut()}</ParamGrid>}
      {after}
    </CardGroup>);
  function chorusCut() {
    const c = effect as Chorus;
    return <Knob key="highpass" label="High-pass" value={Math.max(CHORUS_HIGHPASS.lo, c.highpass)} min={CHORUS_HIGHPASS.lo} max={CHORUS_HIGHPASS.hi} step={1} scale="log" reset={CHORUS_HIGHPASS.on}
      disabled={c.highpass < CHORUS_HIGHPASS.lo} format={(v) => effectText('chorus', 'highpass', v)} help={effectHelp('chorus', 'highpass')} moved={moved?.get(key('highpass'))} proposed={waits('highpass')} onChange={(v) => setNumber('highpass', Math.round(v))} />;
  }
  let kinds: ReactNode, picture: ReactNode;
  switch (effect.kind) {
    case 'eq':
      picture = <EqGraph label="EQ bands" bands={eqBands(effect)} reset={eqBands(newEffect('eq', effect.id) as EqEffect)}
        proposed={proposed && EQ_FIELDS.map((band) => { const on = Object.fromEntries(Object.entries(band).map(([field, k]) => [field, waits(k)])); return Object.values(on).some(Boolean) ? on : undefined; })}
        onChange={(i, band) => onChange((e) => { Object.assign(e, eqFromBand(i, band)); }, `fx:band${i}`)} />;
      break;
    case 'beatshaper':
      picture = <div className="studio-card-shaper"><ShaperPanel effect={effect} onChange={onChange} /></div>;
      more('Where it acts', <><ShaperBand effect={effect} onChange={onChange} /><FollowTrack effect={effect} label="Starts with" none="The beat" sources={sources} onChange={onChange} /></>);
      break;
    case 'compressor': case 'gate':
      more('More');
      rest.push(<div key="side" className="studio-card-group"><SidechainSection effect={effect} name={name} sources={sources} onChange={onChange} /></div>);
      break;
    case 'limiter':
      more('How it holds', undefined, <div className="studio-fx-switches">{flag('truePeak', 'True peak', 'Holds the wave between samples too, and eases into each peak')}{flag('softClip', 'Soft clip', 'Rounds the sharpest peaks off, so a beat gets louder before it gets flat')}</div>);
      break;
    case 'saturator':
      more('How loud it comes out', undefined, <div className="studio-fx-switches">{flag('keepLevel', 'Keep the level', 'However hard it is driven, it comes out as loud as it went in')}</div>);
      break;
    case 'autofilter':
      kinds = word('filter', true);
      more('The filter and its sweep', <>{word('circuit')}{word('shape')}</>);
      break;
    case 'chorus':
      kinds = <Segmented label="Mode" value={effect.mode} choices={CHORUS_MODES_SHOWN} onChange={(v) => onChange((e) => { setChorusMode(e as Chorus, v); }, 'fx:mode')} />;
      more('More', undefined, <div className="studio-fx-switches">
        <Switch label="High-pass filter" checked={effect.highpass >= CHORUS_HIGHPASS.lo} onChange={(on) => onChange((e) => { (e as Chorus).highpass = on ? CHORUS_HIGHPASS.on : 0; }, 'fx:highpass')} />
        {flag('invert', 'Invert feedback', undefined, idleIn(effect, 'feedback'))}
      </div>);
      break;
    case 'drumbuss':
      more('The drive', word('type'), <div className="studio-fx-switches">{flag('comp', 'Comp')}</div>, ['trim', 'damp']);
      more('The boom', undefined, <div className="studio-fx-switches">{flag('force', 'Force to note')}</div>, ['freq', 'decay']);
      more('Out', undefined, undefined, ['output', 'mix']);
      break;
    case 'beatrepeat': {
      const interval = sixteenthChoices(REPEAT_INTERVALS, effect.interval);
      more('More', <>
        <Select label="Interval" value={interval.value} choices={interval.choices} onChange={(v) => setNumber('interval', Number(v))} />
        <Segmented label="Mix mode" value={effect.mix} choices={REPEAT_MIXES} onChange={(v) => onChange((e) => { (e as Of<'beatrepeat'>).mix = v; }, 'fx:mix')} />
      </>);
      break;
    }
    case 'pump':
      more('What it follows', <FollowTrack effect={effect} label="Ducks to" none="The beat" sources={sources} onChange={onChange} />);
      break;
    case 'talkbox': {
      const time = sixteenthChoices(MOUTH_TIMES, effect.time);
      more('What it says', <>
        <FollowTrack effect={effect} label="Says" none="Vowels" sources={sources} onChange={onChange} />
        {!effect.sidechain?.track && <>
          <Segmented label="From" value={effect.from} choices={VOWEL_CHOICES} onChange={(v) => onChange((e) => { (e as Of<'talkbox'>).from = v; }, 'fx:from')} />
          <Segmented label="To" value={effect.to} choices={VOWEL_CHOICES} onChange={(v) => onChange((e) => { (e as Of<'talkbox'>).to = v; }, 'fx:to')} />
          <Select label="Moves with" value={effect.moves} choices={MOUTH_CHOICES} onChange={(v) => onChange((e) => { (e as Of<'talkbox'>).moves = v as Of<'talkbox'>['moves']; }, 'fx:moves')} />
          {effect.moves !== 'hand' && <Select label="Takes" value={time.value} choices={time.choices} onChange={(v) => setNumber('time', Number(v))} />}
        </>}
      </>);
      break;
    }
    case 'echo': {
      const right = sixteenthChoices(ECHO_TIMES, effect.right);
      for (const g of ECHO_GROUPS) more(g.name, <>
        {g.words?.map((k) => word(k))}
        {g.name === 'When the echoes come' && <Select label="Right" value={right.value} choices={right.choices} disabled={!effect.sync || effect.link} onChange={(v) => setNumber('right', Number(v))} />}
      </>, g.flags && <div className="studio-fx-switches">{g.flags.map((k) => flag(k, ECHO_SWITCHES.find((s) => s.k === k)!.name))}</div>, g.cells);
      break;
    }
    default:
      if (deeper.length > 0) more('More');
  }
  const set = (patch: Record<string, number>, tag: string) => onChange((e) => { Object.assign(e, patch); }, `fx:${tag}`);
  return (
    <SoundCard name={name} id={effect.id} kinds={kinds} face={faceOf(effect, waits)} picture={picture} rings={front.map(knob)} waiting={waits(...deeper)} onSet={set}>
      {rest.length > 0 ? rest : undefined}
    </SoundCard>
  );
}
