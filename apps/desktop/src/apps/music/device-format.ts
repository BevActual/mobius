/**
 * A device: a small file of parts and cables that a track's sound goes through, and the knobs it shows on the track.
 * Music's four effects are built-in devices (`builtinDevice`); a song can also carry its own, as an effect of kind
 * `device` with the whole definition copied in. The plan is docs/reference/workbench-plan.md.
 *
 * - **parts**: Web Audio building blocks of fixed kinds (`PART_KINDS`), each with its own settings and ranges.
 * - **cables**: `[from, to]`. `from` is a part (its sound out). `to` is a part (its sound in), one of its inputs
 *   (`mix.wet`), or one of its settings (`tone.cutoff`), which is how an LFO moves a filter.
 * - **controls**: the knobs the device shows on the track, each a part's setting with a name.
 */

/** One setting of a part: a number in a range, or one of a few words. */
/** `step` 1 keeps a number whole (semitones, repeats, MIDI notes). */
export type PartSetting = { lo: number; hi: number; start: number; unit?: string; step?: number } | { choices: readonly string[]; start: string; /** Any setting of the track (a map's target), by its automation name. */ anyTarget?: true };

/** What a part of a kind has: its settings, its inputs (none for a source), and which settings a cable can move. */
export interface PartKind {
  /** What it does, for the agent guide and the parts list. */
  about: string;
  settings: Record<string, PartSetting>;
  /** Its inputs: `['in']` for one, named ones (`dry`, `wet`) for more, none for a part that makes its own signal. */
  inputs: readonly string[];
  /** Whether it sends sound (or movement) on; only `output` doesn't. */
  sends: boolean;
  /** The settings a cable can move, as they are heard (a filter's cutoff in Hz, a delay's time in seconds). */
  moves: readonly string[];
}

export const FILTER_TYPES = ['lowpass', 'highpass', 'bandpass', 'lowshelf', 'highshelf', 'peaking', 'notch', 'allpass'] as const;
export const LFO_SHAPES = ['sine', 'triangle', 'square', 'sawtooth'] as const;
/** The shapes of a notes device's wave, and the scales its scale part keeps notes in (notedev.rs has the same). */
export const WAVE_SHAPES = ['sine', 'triangle', 'square', 'saw', 'random'] as const;
/** The shapes of a control device's cycle (render.rs has the same). */
export const CYCLE_SHAPES = ['sine', 'triangle', 'square', 'saw', 'ramp'] as const;
/** The waves of an instrument device's oscillator (patch.rs has the same). */
export const OSC_WAVES = ['sine', 'triangle', 'square', 'saw'] as const;
export const NOTE_SCALES = ['major', 'minor', 'dorian', 'mixolydian', 'pentatonic', 'minorPentatonic', 'blues', 'harmonic'] as const;

export const PART_KINDS = {
  input: { about: 'What comes into the device: the track’s sound, or for a notes device its notes.', settings: {}, inputs: [], sends: true, moves: [] },
  output: { about: 'Where the device’s sound or notes go on to the track.', settings: {}, inputs: ['in'], sends: false, moves: [] },
  gain: { about: 'Louder or quieter: 1 leaves it as it is.', settings: { gain: { lo: 0, hi: 16, start: 1 } }, inputs: ['in'], sends: true, moves: ['gain'] },
  filter: {
    about: 'Shapes the tone: lowpass keeps the lows, highpass the highs; shelves and peaking lift or cut by gain dB.',
    settings: { type: { choices: FILTER_TYPES, start: 'lowpass' }, cutoff: { lo: 20, hi: 20000, start: 1000, unit: 'Hz' }, resonance: { lo: 0.1, hi: 20, start: 0.7 }, gain: { lo: -24, hi: 24, start: 0, unit: 'dB' } },
    inputs: ['in'], sends: true, moves: ['cutoff', 'resonance', 'gain'],
  },
  delay: { about: 'Holds the sound back by time beats. A loop of cables must pass through one.', settings: { time: { lo: 0.01, hi: 4, start: 0.75, unit: 'beats' } }, inputs: ['in'], sends: true, moves: ['time'] },
  lfo: { about: 'A slow wave that moves a setting it is cabled to, by depth in that setting’s units, rate times a second.', settings: { rate: { lo: 0.01, hi: 40, start: 1, unit: 'Hz' }, depth: { lo: 0, hi: 20000, start: 0 }, shape: { choices: LFO_SHAPES, start: 'sine' } }, inputs: [], sends: true, moves: [] },
  drive: { about: 'Grit: soft clipping, more as amount goes up.', settings: { amount: { lo: 0, hi: 1, start: 0.3 } }, inputs: ['in'], sends: true, moves: [] },
  compressor: {
    about: 'Turns loud parts down: above threshold dB by ratio to 1, reacting in attack, letting go in release seconds.',
    settings: { threshold: { lo: -60, hi: 0, start: -18, unit: 'dB' }, ratio: { lo: 1, hi: 20, start: 4 }, attack: { lo: 0.001, hi: 0.5, start: 0.01, unit: 's' }, release: { lo: 0.02, hi: 1, start: 0.2, unit: 's' }, knee: { lo: 0, hi: 40, start: 6, unit: 'dB' } },
    inputs: ['in'], sends: true, moves: [],
  },
  reverb: { about: 'A room that rings for size seconds, its highs softened by damp.', settings: { size: { lo: 0.3, hi: 8, start: 2, unit: 's' }, damp: { lo: 0, hi: 1, start: 0.4 } }, inputs: ['in'], sends: true, moves: [] },
  pan: { about: 'Left (-1) to right (1).', settings: { pan: { lo: -1, hi: 1, start: 0 } }, inputs: ['in'], sends: true, moves: ['pan'] },
  mix: { about: 'Blends dry and wet: all dry at 0, all wet at 1.', settings: { amount: { lo: 0, hi: 1, start: 0.25 } }, inputs: ['dry', 'wet'], sends: true, moves: [] },
  // Notes devices: each note goes through on its own; cables from one part to two layer what comes out of both.
  transpose: { about: 'Moves each note up or down by shift semitones.', settings: { shift: { lo: -48, hi: 48, start: 12, unit: 'st', step: 1 } }, inputs: ['in'], sends: true, moves: ['shift'] },
  velocity: { about: 'How hard each note plays: times scale, plus add (0 to 1). A note brought to 0 is left out.', settings: { scale: { lo: 0, hi: 4, start: 1 }, add: { lo: -1, hi: 1, start: 0 } }, inputs: ['in'], sends: true, moves: ['scale', 'add'] },
  length: { about: 'How long each note lasts: times scale.', settings: { scale: { lo: 0.05, hi: 8, start: 0.5 } }, inputs: ['in'], sends: true, moves: ['scale'] },
  later: { about: 'Plays each note time beats later.', settings: { time: { lo: 0, hi: 8, start: 0.5, unit: 'beats' } }, inputs: ['in'], sends: true, moves: ['time'] },
  echo: {
    about: 'Plays each note, then repeats more of it every time beats, each decay as loud and shift semitones on.',
    settings: { repeats: { lo: 1, hi: 16, start: 3, step: 1 }, time: { lo: 0.0625, hi: 4, start: 0.5, unit: 'beats' }, decay: { lo: 0, hi: 1, start: 0.6 }, shift: { lo: -24, hi: 24, start: 0, unit: 'st', step: 1 } },
    inputs: ['in'], sends: true, moves: ['time', 'decay'],
  },
  chance: { about: 'Lets each note through by chance (0 to 1), the same notes each time the song plays.', settings: { chance: { lo: 0, hi: 1, start: 0.5 } }, inputs: ['in'], sends: true, moves: ['chance'] },
  keep: {
    about: 'Keeps the notes from lowest to highest (MIDI 0 to 127) played from softest to loudest; leaves out the rest.',
    settings: { lowest: { lo: 0, hi: 127, start: 0, step: 1 }, highest: { lo: 0, hi: 127, start: 127, step: 1 }, softest: { lo: 0, hi: 1, start: 0 }, loudest: { lo: 0, hi: 1, start: 1 } },
    inputs: ['in'], sends: true, moves: [],
  },
  scale: { about: 'Moves each note down to the scale’s note at or below it; base is its first note (0 C to 11 B).', settings: { base: { lo: 0, hi: 11, start: 0, step: 1 }, scale: { choices: NOTE_SCALES, start: 'major' } }, inputs: ['in'], sends: true, moves: [] },
  random: { about: 'Moves a note by chance up or down by up to amount semitones, the same way each time the song plays.', settings: { amount: { lo: 0, hi: 24, start: 2, unit: 'st', step: 1 }, chance: { lo: 0, hi: 1, start: 0.5 } }, inputs: ['in'], sends: true, moves: ['amount', 'chance'] },
  wave: {
    about: 'Moves a setting it is cabled to along the song: by up to depth in that setting’s units, once every rate beats.',
    settings: { rate: { lo: 0.25, hi: 64, start: 4, unit: 'beats' }, depth: { lo: 0, hi: 48, start: 0 }, shape: { choices: WAVE_SHAPES, start: 'sine' } }, inputs: [], sends: true, moves: [],
  },
  // Control devices: slow signals (-1 to 1; follow 0 to 1) that move the track's settings through map parts.
  cycle: {
    about: 'A wave going round once every rate beats, from phase (0 to 1) of the way round.',
    settings: { rate: { lo: 0.0625, hi: 64, start: 4, unit: 'beats' }, shape: { choices: CYCLE_SHAPES, start: 'sine' }, phase: { lo: 0, hi: 1, start: 0 } }, inputs: [], sends: true, moves: ['phase'],
  },
  steps: {
    about: 'Steps through count values (s1 to s8, -1 to 1), one every rate beats, and round again.',
    settings: { rate: { lo: 0.0625, hi: 16, start: 1, unit: 'beats' }, count: { lo: 1, hi: 8, start: 4, step: 1 }, s1: { lo: -1, hi: 1, start: 1 }, s2: { lo: -1, hi: 1, start: 0 }, s3: { lo: -1, hi: 1, start: -1 }, s4: { lo: -1, hi: 1, start: 0 }, s5: { lo: -1, hi: 1, start: 0 }, s6: { lo: -1, hi: 1, start: 0 }, s7: { lo: -1, hi: 1, start: 0 }, s8: { lo: -1, hi: 1, start: 0 } },
    inputs: [], sends: true, moves: [],
  },
  drift: { about: 'Wanders to a new place by chance every rate beats, gliding there over glide (0 to 1) of the time; the same each time the song plays.', settings: { rate: { lo: 0.0625, hi: 64, start: 1, unit: 'beats' }, glide: { lo: 0, hi: 1, start: 0.5 } }, inputs: [], sends: true, moves: [] },
  follow: { about: 'Follows how loud the track is (0 to 1): rising in attack, falling in release seconds.', settings: { attack: { lo: 0.001, hi: 1, start: 0.01, unit: 's' }, release: { lo: 0.01, hi: 4, start: 0.3, unit: 's' } }, inputs: [], sends: true, moves: [] },
  adjust: { about: 'What comes in times times, plus plus: turns a signal down, upside down or to one side.', settings: { times: { lo: -2, hi: 2, start: 1 }, plus: { lo: -1, hi: 1, start: 0 } }, inputs: ['in'], sends: true, moves: ['times', 'plus'] },
  smooth: { about: 'Takes the edges off what comes in, over time seconds.', settings: { time: { lo: 0, hi: 2, start: 0.1, unit: 's' } }, inputs: ['in'], sends: true, moves: ['time'] },
  // Instrument devices: each note runs the parts on its own; envelopes and LFOs move settings, never into a sound.
  osc: {
    about: 'A wave at the note’s pitch, octave and pitch semitones away and detune cents off; what is cabled in bends it (FM) by fm.',
    settings: { wave: { choices: OSC_WAVES, start: 'saw' }, octave: { lo: -3, hi: 3, start: 0, step: 1 }, pitch: { lo: -48, hi: 48, start: 0, unit: 'st' }, detune: { lo: -100, hi: 100, start: 0, unit: 'ct' }, level: { lo: 0, hi: 1, start: 0.8 }, fm: { lo: 0, hi: 8, start: 1 } },
    inputs: ['in'], sends: true, moves: ['pitch', 'detune', 'level', 'fm'],
  },
  noise: { about: 'A hiss, at level.', settings: { level: { lo: 0, hi: 1, start: 0.3 } }, inputs: [], sends: true, moves: ['level'] },
  env: {
    about: 'Each note’s shape: up over attack, down to sustain (0 to 1) over decay, away over release once let go. Moves a setting it is cabled to by depth in that setting’s units; on a gain at 0 with depth 1 it is the note’s loudness.',
    settings: { attack: { lo: 0, hi: 10, start: 0.01, unit: 's' }, decay: { lo: 0, hi: 10, start: 0.3, unit: 's' }, sustain: { lo: 0, hi: 1, start: 0.7 }, release: { lo: 0, hi: 10, start: 0.3, unit: 's' }, depth: { lo: -20000, hi: 20000, start: 1 } },
    inputs: [], sends: true, moves: ['depth'],
  },
  map: {
    about: 'Moves one of the track’s settings by up to amount, in that setting’s units, as what comes in goes from -1 to 1.',
    settings: { target: { choices: [], start: 'volume', anyTarget: true }, amount: { lo: -20000, hi: 20000, start: 0.25 } }, inputs: ['in'], sends: false, moves: [],
  },
} satisfies Record<string, PartKind>;

export type PartKindName = keyof typeof PART_KINDS;
export const PART_KIND_NAMES = Object.keys(PART_KINDS) as PartKindName[];
/** The parts a notes device is made of; a sound device takes the rest. Input and output are in both. */
export const NOTE_KIND_NAMES: readonly PartKindName[] = ['input', 'output', 'transpose', 'velocity', 'length', 'later', 'echo', 'chance', 'keep', 'scale', 'random', 'wave'];
/** The parts a control device is made of: it has no input or output, and moves settings through its maps. */
export const CONTROL_KIND_NAMES: readonly PartKindName[] = ['cycle', 'steps', 'drift', 'follow', 'adjust', 'smooth', 'map'];
/** The parts an instrument device is made of: no input, as it makes its own sound from each note. */
export const INSTRUMENT_KIND_NAMES: readonly PartKindName[] = ['output', 'osc', 'noise', 'env', 'lfo', 'gain', 'filter', 'drive', 'mix'];
const ONLY_INSTRUMENT: readonly PartKindName[] = ['osc', 'noise', 'env'];
export const SOUND_KIND_NAMES: readonly PartKindName[] = PART_KIND_NAMES.filter((k) => k === 'input' || k === 'output' || (!NOTE_KIND_NAMES.includes(k) && !CONTROL_KIND_NAMES.includes(k) && !ONLY_INSTRUMENT.includes(k)));
/** The kinds of part a device can hold. */
export const kindsFor = (device: { for?: DeviceFor }): readonly PartKindName[] => (device.for === 'notes' ? NOTE_KIND_NAMES : device.for === 'control' ? CONTROL_KIND_NAMES : device.for === 'instrument' ? INSTRUMENT_KIND_NAMES : SOUND_KIND_NAMES);
/** The most settings one control device moves (control.rs `MAX_MAPS`). */
export const MAX_MAPS = 8;
/** A track setting's automation name, as a map's target. */
const TARGET_NAME = /^(volume|pan|send:[\w-]{1,40}|fx:[\w-]{1,20}:[\w-]{1,40}(\.[\w-]{1,40})?)$/;

/** A part: its id, its kind and its settings (every one, after reading). */
export interface DevicePart { id: string; kind: PartKindName; [setting: string]: string | number }
export interface DeviceControl { label: string; part: string; param: string; min?: number; max?: number }
/**
 * `for: 'notes'` makes a notes device, which a track's notes go through before its instrument (a MIDI effect);
 * `for: 'control'` a control device, which moves the track's settings (a modulator); `for: 'instrument'` an
 * instrument device, which plays the track's notes (its instrument).
 */
export type DeviceFor = 'notes' | 'control' | 'instrument';
export interface Device { name: string; about?: string; for?: DeviceFor; parts: DevicePart[]; cables: [string, string][]; controls: DeviceControl[] }

export const MAX_PARTS = 24;
export const MAX_CABLES = 48;
export const MAX_CONTROLS = 12;

/** A new control device: a slow cycle on the volume, for parts to be added in the Workbench. */
export const newControlDevice = (name = 'Control Device'): Device => ({
  name, for: 'control',
  parts: [{ id: 'cycle', kind: 'cycle', rate: 4, shape: 'sine', phase: 0 }, { id: 'map', kind: 'map', target: 'volume', amount: 0.25 }],
  cables: [['cycle', 'map']], controls: [],
});
/** A new instrument device: a saw through a low-pass filter, an envelope on its loudness and another opening the filter. */
export const newInstrumentDevice = (name = 'Instrument Device'): Device => ({
  name, for: 'instrument',
  parts: [
    { id: 'osc', kind: 'osc', wave: 'saw', octave: 0, pitch: 0, detune: 0, level: 0.8, fm: 1 },
    { id: 'tone', kind: 'filter', type: 'lowpass', cutoff: 900, resonance: 3, gain: 0 },
    { id: 'amp', kind: 'gain', gain: 0 },
    { id: 'out', kind: 'output' },
    { id: 'shape', kind: 'env', attack: 0.005, decay: 0.4, sustain: 0.6, release: 0.3, depth: 1 },
    { id: 'sweep', kind: 'env', attack: 0.005, decay: 0.3, sustain: 0.2, release: 0.3, depth: 2400 },
  ],
  cables: [['osc', 'tone'], ['tone', 'amp'], ['amp', 'out'], ['shape', 'amp.gain'], ['sweep', 'tone.cutoff']],
  controls: [{ label: 'Cutoff', part: 'tone', param: 'cutoff' }, { label: 'Resonance', part: 'tone', param: 'resonance' }, { label: 'Sweep', part: 'sweep', param: 'depth', min: 0, max: 8000 }, { label: 'Attack', part: 'shape', param: 'attack', max: 2 }, { label: 'Release', part: 'shape', param: 'release', max: 4 }],
});
export const newNotesDevice = (name = 'Notes Device'): Device => ({ name, for: 'notes', parts: [{ id: 'in', kind: 'input' }, { id: 'out', kind: 'output' }], cables: [['in', 'out']], controls: [] });

/** Where a cable ends: a part's sound in (`port` is its input's name), or one of its settings. */
export type CableEnd = { part: string; port: string } | { part: string; param: string };

/** Where a cable's `to` goes on its part, or why it can't. */
export function cableEnd(to: string, parts: ReadonlyMap<string, DevicePart>): CableEnd | string {
  const [id, rest, more] = to.split('.');
  const part = id ? parts.get(id) : undefined;
  if (!part || more !== undefined) return `a cable goes to “${to}”, which is not a part`;
  const kind = PART_KINDS[part.kind];
  if (rest === undefined) {
    if (kind.inputs.length === 1) return { part: part.id, port: kind.inputs[0]! };
    return kind.inputs.length === 0 ? `a cable goes into “${id}”, a ${part.kind}, which takes no sound in` : `a cable goes into “${id}”: say which input, ${kind.inputs.map((p) => `${id}.${p}`).join(' or ')}`;
  }
  if ((kind.inputs as readonly string[]).includes(rest) && kind.inputs.length > 1) return { part: part.id, port: rest };
  if ((kind.moves as readonly string[]).includes(rest)) return { part: part.id, param: rest };
  return `a cable goes to “${to}”, but a ${part.kind}’s ${rest} can’t be moved by a cable`;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const clamp = (v: unknown, r: { lo: number; hi: number; start: number; step?: number }) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(r.hi, Math.max(r.lo, r.step ? Math.round(v / r.step) * r.step : v)) : r.start);

/**
 * A device from a file, or the first rule it breaks, said in a line. Settings out of range are brought in, and missing
 * ones get their start; anything that would make it not play (an unknown part, a cable to nowhere, a loop with no
 * delay in it) is refused.
 */
export function parseDevice(raw: unknown): { device: Device } | { error: string } {
  const o = obj(raw);
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 40) : 'Device';
  const notes = o.for === 'notes';
  const control = o.for === 'control';
  const instrument = o.for === 'instrument';
  const kindOf: DeviceFor | undefined = notes ? 'notes' : control ? 'control' : instrument ? 'instrument' : undefined;
  const allowed = kindsFor({ for: kindOf });
  const list = Array.isArray(o.parts) ? o.parts : [];
  if (list.length > MAX_PARTS) return { error: `${name} has ${list.length} parts; at most ${MAX_PARTS}` };
  const parts: DevicePart[] = [];
  const byId = new Map<string, DevicePart>();
  for (const p of list) {
    const po = obj(p);
    const id = typeof po.id === 'string' ? po.id.trim() : '';
    if (!/^[A-Za-z][\w-]{0,23}$/.test(id)) return { error: `${name} has a part without an id of letters and numbers` };
    if (byId.has(id)) return { error: `${name} has two parts called “${id}”` };
    const kind = PART_KIND_NAMES.includes(po.kind as PartKindName) ? (po.kind as PartKindName) : null;
    if (!kind || !allowed.includes(kind)) return { error: `${name}’s part “${id}” is a “${String(po.kind)}”, which is not a kind of part ${notes ? 'for notes ' : instrument ? 'for an instrument ' : ''}(${allowed.join(', ')})` };
    const part: DevicePart = { id, kind };
    for (const [k, s] of Object.entries(PART_KINDS[kind].settings) as [string, PartSetting][]) {
      if ('choices' in s && s.anyTarget) {
        if (typeof po[k] !== 'string' || !TARGET_NAME.test(po[k] as string)) return { error: `${name}’s part “${id}” moves “${String(po[k])}”, which is not a setting of a track (volume, pan, send:<return>, fx:<effect>:<setting>)` };
        part[k] = po[k] as string;
        continue;
      }
      part[k] = 'choices' in s ? (s.choices.includes(po[k] as string) ? (po[k] as string) : s.start) : clamp(po[k], s);
    }
    parts.push(part);
    byId.set(id, part);
  }
  const ins = parts.filter((p) => p.kind === 'input'), outs = parts.filter((p) => p.kind === 'output');
  const maps = parts.filter((p) => p.kind === 'map');
  if (control && maps.length === 0) return { error: `${name} needs a map part, to say which setting it moves` };
  if (control && maps.length > MAX_MAPS) return { error: `${name} has ${maps.length} map parts; at most ${MAX_MAPS}` };
  if (instrument && outs.length !== 1) return { error: `${name} needs one output part, where its sound goes to the track` };
  if (!control && !instrument && (ins.length !== 1 || outs.length !== 1)) return { error: `${name} needs one input part and one output part` };
  const cl = Array.isArray(o.cables) ? o.cables : [];
  if (cl.length > MAX_CABLES) return { error: `${name} has ${cl.length} cables; at most ${MAX_CABLES}` };
  const cables: [string, string][] = [];
  for (const c of cl) {
    if (!Array.isArray(c) || c.length !== 2 || typeof c[0] !== 'string' || typeof c[1] !== 'string') return { error: `${name} has a cable that is not ["from", "to"]` };
    const [from, to] = c as [string, string];
    const src = byId.get(from);
    if (!src) return { error: `${name} has a cable from “${from}”, which is not a part` };
    if (!PART_KINDS[src.kind].sends) return { error: `${name} has a cable from “${from}”, the output, which sends nothing on` };
    const end = cableEnd(to, byId);
    if (typeof end === 'string') return { error: `${name}: ${end}` };
    if (src.kind === 'wave' && !('param' in end)) return { error: `${name}: the wave “${from}” goes to a setting, such as ${to.split('.')[0]}.shift, not into a part’s notes` };
    if (src.kind === 'env' && !('param' in end)) return { error: `${name}: the envelope “${from}” goes to a setting, such as ${to.split('.')[0]}.gain, not into a part’s sound` };
    if (src.kind === 'lfo' && !('param' in end)) return { error: `${name}: the LFO “${from}” goes to a setting, such as ${to.split('.')[0]}.cutoff, not into a part’s sound` };
    if (cables.some(([f, t]) => f === from && t === to)) continue;
    cables.push([from, to]);
  }
  const loop = loopWithoutDelay(parts, cables, notes || control || instrument ? null : 'delay');
  if (loop && instrument) return { error: `${name} has a loop (${loop.join(' → ')}); each note’s sound can’t go round` };
  if (loop && control) return { error: `${name} has a loop (${loop.join(' → ')}); a control signal can’t go round` };
  if (loop && notes) return { error: `${name} has a loop (${loop.join(' → ')}); notes can’t go round, so use an echo part to repeat them` };
  if (loop) return { error: `${name} has a loop with no delay in it (${loop.join(' → ')}); a loop must pass through a delay` };
  const ctl = Array.isArray(o.controls) ? o.controls.slice(0, MAX_CONTROLS) : [];
  const controls: DeviceControl[] = [];
  for (const c of ctl) {
    const co = obj(c);
    const part = typeof co.part === 'string' ? byId.get(co.part) : undefined;
    const param = typeof co.param === 'string' ? co.param : '';
    const s = part ? (PART_KINDS[part.kind].settings as Record<string, PartSetting>)[param] : undefined;
    if (!part || !s || 'choices' in s) return { error: `${name} has a control on “${String(co.part)}.${param}”, which is not a number setting of a part` };
    const control: DeviceControl = { label: typeof co.label === 'string' && co.label.trim() ? co.label.trim().slice(0, 16) : param, part: part.id, param };
    const min = typeof co.min === 'number' ? clamp(co.min, s) : s.lo, max = typeof co.max === 'number' ? clamp(co.max, s) : s.hi;
    if (min > s.lo) control.min = min;
    if (max < s.hi && max > min) control.max = max;
    controls.push(control);
  }
  const device: Device = { name, ...(kindOf ? { for: kindOf } : {}), parts, cables, controls };
  if (typeof o.about === 'string' && o.about.trim()) device.about = o.about.trim().slice(0, 200);
  return { device };
}

/** The parts of a loop of cables that has no `breaker` (a delay) in it, or null when every loop passes through one. */
function loopWithoutDelay(parts: readonly DevicePart[], cables: readonly [string, string][], breaker: PartKindName | null): string[] | null {
  const kinds = new Map(parts.map((p) => [p.id, p.kind]));
  // A delay breaks every loop through it, so leave its way out of the graph and look for any loop that is left.
  const next = new Map<string, string[]>();
  for (const [from, to] of cables) {
    if (breaker && kinds.get(from) === breaker) continue;
    const target = to.split('.')[0]!;
    next.set(from, [...(next.get(from) ?? []), target]);
  }
  const state = new Map<string, 'open' | 'done'>();
  const path: string[] = [];
  const visit = (id: string): string[] | null => {
    if (state.get(id) === 'done') return null;
    if (state.get(id) === 'open') return [...path.slice(path.indexOf(id)), id];
    state.set(id, 'open');
    path.push(id);
    for (const n of next.get(id) ?? []) {
      const found = visit(n);
      if (found) return found;
    }
    path.pop();
    state.set(id, 'done');
    return null;
  };
  for (const p of parts) {
    const found = visit(p.id);
    if (found) return found;
  }
  return null;
}

/** A control's range: its own, within its setting's. */
export function controlRange(device: Device, c: DeviceControl): { lo: number; hi: number; start: number; unit?: string; step?: number } | null {
  const part = device.parts.find((p) => p.id === c.part);
  const s = part ? (PART_KINDS[part.kind].settings as Record<string, PartSetting>)[c.param] : undefined;
  if (!s || 'choices' in s) return null;
  return { ...s, lo: c.min ?? s.lo, hi: c.max ?? s.hi };
}

/** The value a control shows: its part's setting. */
export function controlValue(device: Device, c: DeviceControl): number {
  const v = device.parts.find((p) => p.id === c.part)?.[c.param];
  return typeof v === 'number' ? v : 0;
}
