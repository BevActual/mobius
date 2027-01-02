// Short sounds for games, each a small song of Music's own instruments, so a person can open one and change it.
//   node crates/mobius-audio/game-sounds/make.mjs
//   cargo run --release -p mobius-audio --example render -- --once crates/mobius-audio/game-sounds/songs crates/mobius-audio/game-sounds
// The second line makes an Ogg of every song, from the first thing heard until it has rung out. One beat is one second.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const to = join(dirname(fileURLToPath(import.meta.url)), "songs");
const COLORS = ["blue", "amber", "green", "violet", "teal"];
/** A note, and how its pitch moves: [seconds from its start, semitones] as often as it turns. */
const n = (pitch, start, length, velocity = 0.8, bend) => ({ pitch, start, length, velocity, ...(bend ? { bend: bend.map(([beat, value]) => ({ beat, value })) } : {}) });
const track = (name, instrument, set, volume, notes, fx) => ({ name, instrument, ...(set ? { [instrument === "drums" ? "pads" : instrument]: set } : {}), volume, notes, ...(fx ? { fx } : {}) });
/** A sound: its name, how much its Main limiter turns it up in dB (so the set sits together: steps and clicks under what is found and hit), and its tracks. */
const song = (name, gain, ...tracks) => {
  const made = { version: 2, tempo: 60, key: "C major", bars: 1, main: { volume: 1, fx: [{ id: "m", kind: "limiter", on: true, gain, ceiling: -1, release: 0.05, truePeak: true, softClip: false }] },
    tracks: tracks.map(({ notes, ...t }, i) => ({ id: `t${i + 1}`, color: COLORS[i], pan: 0, muted: false, solo: false, ...t, clips: [{ id: `c${i + 1}`, start: 0, length: 4, name: t.name, notes }] })) };
  writeFileSync(join(to, `${name}.json`), `${JSON.stringify(made, null, 1)}\n`);
};
const room = (size, mix) => [{ id: "r", kind: "reverb", on: true, size, damp: 0.5, mix }];
// Air: noise through a filter that opens and closes. The synth always has a wave under its noise, so these notes play it
// far above the filter and above what people hear (`hiss`).
const hiss = (start, length, velocity) => n(127, start, length, velocity, [[0, 7]]);
const air = (cutoff, env, attack, decay, more = {}) => ({ wave1: "triangle", wave2: "triangle", second: 0, sub: 0, noise: 1, drift: 0, level: 11, cutoff, resonance: 0.15, drive: 0, filterEnv: env, filterAttack: attack, filterDecay: decay, filterSustain: 0, track: 0, attack, decay, sustain: 0, release: 0.06, detune: 0, ...more });
const struck = (resonator, decay, material, hardness, more = {}) => ({ resonator, decay, material, hardness, position: 0.3, noise: 0, noiseTone: 0.5, noiseLength: 0.05, vary: 0, ...more });
const pad = (synth) => ({ 36: { tune: 0, decay: 1, level: 1, pan: 0, synth } });
const tone = (wave1, cutoff, decay, more = {}) => ({ wave1, wave2: wave1, second: 0, sub: 0, noise: 0, cutoff, resonance: 0.1, drive: 0.1, filterEnv: 0, filterAttack: 0.001, filterDecay: 0.2, filterSustain: 1, track: 0.3, attack: 0.002, decay, sustain: 0, release: 0.08, detune: 0, ...more });

mkdirSync(to, { recursive: true });

// What is found.
song("coin", 0, track("Bell", "mallet", struck("bell", 0.5, 0.75, 0.85), 0.8, [n(95, 0, 0.08, 0.7), n(100, 0.075, 0.4, 0.85)]));
song("gem", 0, track("Bell", "mallet", struck("bell", 1.1, 0.8, 0.7), 0.7, [n(96, 0, 0.3, 0.6), n(100, 0.06, 0.3, 0.65), n(103, 0.12, 0.3, 0.7), n(108, 0.18, 0.6, 0.8)], room(1.2, 0.18)));
song("pick-up", 3, track("Marimba", "mallet", struck("marimba", 0.35, 0.6, 0.6), 0.9, [n(67, 0, 0.1, 0.75), n(74, 0.07, 0.3, 0.85)]));
song("power-up", 4, track("Synth", "analog", tone("pulse", 2600, 0.14, { width: 0.3, sustain: 0.1 }), 0.6, [60, 64, 67, 72, 76, 79].map((p, i) => n(p, i * 0.065, 0.1, 0.6 + i * 0.05)), room(0.8, 0.15)),
  track("Bell", "mallet", struck("bell", 0.9, 0.8, 0.7), 0.55, [n(84, 0.39, 0.7, 0.8)], room(1, 0.2)));
song("checkpoint", 2, track("Bell", "mallet", struck("bell", 1.4, 0.7, 0.45), 0.7, [n(74, 0, 0.5, 0.7), n(81, 0.14, 1, 0.8)], room(1.6, 0.25)));
song("win", -3, track("Electric piano", "electric", { fork: "tine", decay: 2.5, hardness: 0.55, bell: 0.6, drive: 0.2 }, 0.7, [n(60, 0, 0.14, 0.75), n(64, 0.13, 0.14, 0.75), n(67, 0.26, 0.14, 0.8), n(72, 0.39, 1.1, 0.9), n(64, 0.39, 1.1, 0.6), n(67, 0.39, 1.1, 0.6)], room(1.5, 0.2)),
  track("Bell", "mallet", struck("bell", 1.3, 0.8, 0.6), 0.5, [n(84, 0.39, 0.5, 0.7), n(88, 0.5, 0.5, 0.65), n(91, 0.61, 0.8, 0.7)], room(1.5, 0.25)));
song("lose", 3, track("Electric piano", "electric", { fork: "reed", decay: 1.5, hardness: 0.35, bell: 0.2, drive: 0.3 }, 0.8, [n(67, 0, 0.2, 0.75), n(63, 0.2, 0.2, 0.7), n(60, 0.4, 0.2, 0.65), n(55, 0.6, 0.8, 0.7)], room(1.2, 0.15)));

// How a person moves.
song("jump", 1, track("Synth", "analog", tone("triangle", 3200, 0.4), 0.8, [n(60, 0, 0.18, 0.8, [[0, 0], [0.16, 12]])]), track("Air", "analog", air(900, 0.5, 0.02, 0.14), 0.4, [hiss(0, 0.16, 0.7)]));
song("land", 1, track("Thump", "drums", pad({ type: "kick", pitch: 58, env: 0.25, drive: 0.1, ot: 0.1, attack: 0, click: false, decay: 0.16, volume: 0.9 }), 0.35, [n(36, 0, 0.1, 0.8)]), track("Ground", "analog", air(700, 0.2, 0.002, 0.09), 1, [hiss(0, 0.08, 0.7)]));
song("step-wood", 2, track("Board", "mallet", struck("beam", 0.09, 0.35, 0.35, { noise: 0.3, noiseTone: 0.25, noiseLength: 0.02 }), 0.9, [n(50, 0, 0.05, 0.75), n(57, 0.035, 0.04, 0.35)]), track("Shoe", "analog", air(1500, 0.1, 0.001, 0.03), 0.35, [hiss(0, 0.03, 0.6)]));
song("step-grass", -2, track("Blades", "analog", air(2600, 0.35, 0.012, 0.08, { resonance: 0.05 }), 1, [hiss(0, 0.05, 0.6), hiss(0.055, 0.06, 0.45)]), track("Earth", "analog", air(260, 0, 0.004, 0.06), 0.9, [hiss(0, 0.05, 0.7)]));
// Snow gives way in many small grains under a soft, low press.
song("step-snow", -2, track("Grains", "analog", air(1500, 0.3, 0.006, 0.03, { resonance: 0.1 }), 1, [0, 0.022, 0.041, 0.067, 0.088, 0.117, 0.142].map((at, i) => hiss(at, 0.02, [0.45, 0.7, 0.55, 0.75, 0.5, 0.45, 0.3][i]))), track("Press", "analog", air(420, 0.1, 0.03, 0.13), 1, [hiss(0, 0.14, 0.6)]));
song("step-stone", 2, track("Heel", "mallet", struck("plate", 0.06, 0.15, 0.8, { noise: 0.35, noiseTone: 0.7, noiseLength: 0.012 }), 0.8, [n(76, 0, 0.03, 0.75)]), track("Sole", "analog", air(3800, 0, 0.001, 0.025), 0.4, [hiss(0.02, 0.03, 0.5)]));

// What is fought, hit and broken.
song("swing", -1, track("Air", "analog", air(500, 0.75, 0.09, 0.16, { resonance: 0.35 }), 0.9, [hiss(0, 0.22, 0.85)]));
song("hit", 1, track("Thump", "drums", pad({ type: "kick", pitch: 70, env: 0.5, drive: 0.4, ot: 0.3, attack: 0, click: true, decay: 0.18, volume: 0.9 }), 0.4, [n(36, 0, 0.1, 1)]), track("Smack", "analog", air(3200, 0.3, 0.001, 0.06, { drive: 0.4 }), 1, [hiss(0, 0.05, 0.9)]));
song("hurt", 3, track("Synth", "analog", tone("saw", 1500, 0.28, { drive: 0.4 }), 0.7, [n(58, 0, 0.24, 0.85, [[0, 0], [0.22, -9]])]), track("Smack", "analog", air(1800, 0.2, 0.001, 0.05), 0.5, [hiss(0, 0.05, 0.8)]));
song("break", 0, track("Shards", "mallet", struck("plate", 0.3, 0.6, 0.9, { noise: 0.4, noiseTone: 0.8, noiseLength: 0.05 }), 0.6, [n(79, 0, 0.1, 0.9), n(86, 0.03, 0.1, 0.7), n(91, 0.07, 0.1, 0.6), n(83, 0.13, 0.1, 0.5), n(94, 0.19, 0.1, 0.4)]), track("Crack", "analog", air(4200, 0.3, 0.001, 0.12), 0.7, [hiss(0, 0.1, 0.9)]));
song("explosion", 1, track("Boom", "drums", pad({ type: "kick", pitch: 38, env: 0.6, drive: 0.7, ot: 0.4, attack: 0, click: true, decay: 1.1, volume: 0.9 }), 0.4, [n(36, 0, 0.5, 1)]), track("Blast", "analog", air(900, 0.6, 0.003, 1.2, { drive: 0.6, resonance: 0.05 }), 0.9, [hiss(0, 0.9, 1)], room(1.8, 0.2)));
song("splash", 2, track("Water", "analog", air(1400, 0.5, 0.015, 0.4, { resonance: 0.2 }), 0.7, [hiss(0, 0.35, 0.85)], room(0.7, 0.15)), track("Drops", "mallet", struck("membrane", 0.12, 0.5, 0.3), 0.45, [n(64, 0.1, 0.05, 0.6, [[0, 0], [0.05, 9]]), n(71, 0.2, 0.05, 0.5, [[0, 0], [0.05, 8]]), n(67, 0.31, 0.05, 0.4, [[0, 0], [0.05, 9]])]));

// What is opened and pressed.
song("door-open", 2, track("Hinge", "string", { exciter: "bow", decay: 0.6, damping: 0.5, position: 0.08, tone: 0.5, body: "cello", bodyAmount: 0.8, bodySize: 1.4, grip: 0.85, vibrato: 0, shape: 0.2, vary: 0.4 }, 0.5, [n(45, 0.05, 0.5, 0.45, [[0, 0], [0.2, 4], [0.35, 2], [0.5, 6]])]), track("Latch", "mallet", struck("beam", 0.06, 0.3, 0.8, { noise: 0.4, noiseTone: 0.6, noiseLength: 0.01 }), 0.8, [n(69, 0, 0.03, 0.7)]));
song("door-close", 4, track("Door", "mallet", struck("plate", 0.28, 0.2, 0.3, { noise: 0.3, noiseTone: 0.2, noiseLength: 0.04 }), 0.9, [n(38, 0, 0.1, 0.95)], room(0.5, 0.15)), track("Thump", "drums", pad({ type: "kick", pitch: 62, env: 0.2, drive: 0.2, ot: 0.2, attack: 0, click: false, decay: 0.2, volume: 0.9 }), 0.3, [n(36, 0, 0.1, 0.9)]), track("Latch", "mallet", struck("beam", 0.05, 0.3, 0.8), 0.6, [n(72, 0.09, 0.03, 0.6)]));
song("locked", 5, track("Latch", "mallet", struck("beam", 0.07, 0.25, 0.7, { noise: 0.4, noiseTone: 0.4, noiseLength: 0.015 }), 0.9, [n(57, 0, 0.03, 0.8), n(53, 0.09, 0.03, 0.75), n(57, 0.18, 0.03, 0.55)]));
song("button", 6, track("Click", "mallet", struck("beam", 0.05, 0.5, 0.7), 0.8, [n(79, 0, 0.03, 0.7)]));
