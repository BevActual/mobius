// What each device setting does, in a sentence, for the info corner under the Devices panel (Live 12's Info View) and
// for screen readers after the setting's value. Written from what the engine does with each one (mobius-audio fx.rs,
// buss.rs, echo.rs), in Live 12's words where Live has the same control (Live 12 manual, 29 "Live Audio Effect Reference").
import type { EffectKind } from './song-format';

/** Settings that mean the same in every effect that has them. */
const SHARED: Record<string, string> = {
  mix: 'How much of the effect you hear against the dry sound.',
  feedback: 'How much of the output goes back in: more repeats and a longer tail.',
  attack: 'How fast it reacts once the level crosses the threshold.',
  release: 'How fast it lets go once the level falls back.',
  output: 'The level after the effect.',
  rate: 'How fast it sweeps.',
};

/** Settings one effect uses in its own way, by effect. */
const OWN: Partial<Record<EffectKind, Record<string, string>>> = {
  eq: {
    low: 'Lifts or cuts everything under Low freq.', lowFreq: 'Where the low shelf starts.',
    mid: 'Lifts or cuts a band around Mid freq.', midFreq: 'The middle of the mid band.', midQ: 'How narrow the mid band is: higher is narrower.',
    high: 'Lifts or cuts everything over High freq.', highFreq: 'Where the high shelf starts.',
  },
  compressor: {
    threshold: 'The level above which it starts turning the sound down.',
    ratio: 'How hard it turns down what goes over the threshold: at 4, 4 dB over comes out 1 dB over.',
    makeup: 'Gain after compressing, to win back what it turned down.',
  },
  delay: { time: 'How far apart the echoes are, as a note value.', mix: 'How loud the echoes are against the dry sound.' },
  reverb: { size: 'How big the room is: larger rooms ring longer.', damp: 'How fast the highs fade in the tail: more is darker.' },
  gate: {
    threshold: 'Below this level the gate closes and the track goes quiet.',
    return: 'How far under the threshold the level must fall before the gate closes again, so it does not chatter.',
    floor: 'How quiet the track gets while the gate is closed.',
    attack: 'How fast the gate opens.', hold: 'How long the gate stays open after the level falls.', release: 'How fast the gate closes after Hold.',
  },
  limiter: { gain: 'Level into the limiter: push it into the ceiling to sound louder.', ceiling: 'The level no peak goes over.', release: 'How fast it lets go after a peak.' },
  saturator: { drive: 'How hard the sound is pushed into the curve: more is warmer, then grittier.', shape: 'Bends the curve from smooth to harder edges.', mix: 'How much of the driven sound you hear.' },
  autofilter: { cutoff: 'Where the filter cuts.', resonance: 'A peak at the cutoff: higher rings more.', drive: 'Pushes the warm circuit: thicker and grittier.', rate: 'How fast the filter sweeps up and down.', depth: 'How far the sweep moves the frequency, in hertz.' },
  chorus: {
    delay: 'The delay the copy moves around: short for chorus, longer for doubling.', depth: 'How far the delay moves: more is a deeper wobble.',
    highpass: 'Keeps the lows out of the effect, so they stay clean.',
  },
  phaser: { center: 'The middle of the sweep.', depth: 'How wide the sweep is, in hertz.' },
  drumbuss: {
    trim: 'Turns the drums down before the drive.', drive: 'How hard the drums are driven into the distortion.', crunch: 'Distortion on the mids and highs.',
    damp: 'A low-pass after the drive: lower it to soften the top.', transients: 'Up sharpens the hits, down softens them.',
    boom: 'A tuned low ring under the kick.', freq: 'The pitch of the boom.', decay: 'How long the boom rings.', mix: 'How much of the processed drums you hear.',
  },
  echo: {
    leftMs: 'Left echo time with Sync off.', rightMs: 'Right echo time with Sync off.',
    leftOffset: 'Nudges the left echo off the grid, for swing.', rightOffset: 'Nudges the right echo off the grid, for swing.',
    input: 'Level into the echoes.', hp: 'A high-pass on the echoes: they thin out as they repeat.', hpRes: 'A peak at the high-pass.',
    lp: 'A low-pass on the echoes: they darken as they repeat.', lpRes: 'A peak at the low-pass.',
    freq: 'How fast the modulation moves, in hertz.', rate: 'How fast the modulation moves, in sixteenths, with Mod Sync on.',
    phase: 'How far apart the left and right modulation run: wider at 180°.', modDelay: 'How much the modulation moves the echo time.',
    modFilter: 'How much the modulation moves the filters.', envMix: 'Blends the modulation from the LFO to the input’s level.',
    gateThreshold: 'With Gate on, input under this level does not reach the echoes.', gateRelease: 'How fast the gate closes.',
    duckThreshold: 'With Ducking on, the echoes dip while the input is over this level.', duckRelease: 'How fast the echoes come back after ducking.',
    noise: 'Adds hiss and crackle to the echoes.', noiseMorph: 'The color of the noise.', wobble: 'Uneven pitch, as a worn tape.', wobbleMorph: 'The character of the wobble.',
    reverb: 'A room after the echoes.', decay: 'How long the room rings.', stereo: 'How wide the echoes are: 0% mono, 100% as is, 200% wider.',
  },
  beatrepeat: {
    offset: 'Where in the interval the slice starts, in sixteenths.', chance: 'How likely each interval is to repeat.',
    gate: 'How long the repeats go on, in sixteenths.', volume: 'How loud the repeats are.', decay: 'Each repeat a little quieter than the last.',
  },
  pump: { amount: 'How far the track ducks: at 100% it is silent on the beat.', length: 'How long it takes to swell back, as a share of the time between ducks.', rate: 'How often it ducks.' },
  beatshaper: {
    amount: 'How far the curves move the sound: at 0% it passes as it came.', smooth: 'Softens the steps in the curves: more glides, less clicks.', resonance: 'How sharply the filter sings where it cuts.',
    lowFreq: 'Where the lows end.', highFreq: 'Where the highs begin.',
  },
  talkbox: {
    time: 'How long the mouth takes to move.', mouth: 'Where the mouth is between the two vowels, when it moves by hand. Draw it along the song to make words.',
    tone: 'A smaller head, higher, or a bigger one, lower.', sharp: 'How clearly the vowels stand out.', drive: 'Pushes the sound first, so the mouth has more to shape.',
  },
};

/** What a built-in effect's setting does, or nothing for one without a sentence yet. */
export function effectHelp(kind: EffectKind, setting: string): string | undefined {
  return OWN[kind]?.[setting] ?? SHARED[setting];
}

/** The track's own settings and a drum pad's. */
export const TRACK_HELP = {
  volume: 'The track’s level into its group or Main.',
  pan: 'Where the track sits from left to right.',
} as const;
export const PAD_HELP: Record<string, string> = {
  tune: 'Raises or lowers this pad, in semitones.',
  decay: 'How long this pad rings.',
  level: 'This pad’s level in the kit.',
  pan: 'Where this pad sits from left to right.',
};
