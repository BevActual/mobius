// Lantern Island's song, "Evening": writes maker/music/evening.song.json, which Mobius's Music plays and changes.
// Render it with Music's own engine, twice round so that the end's echoes are under the beginning, then keep the second:
//   node maker/evening.mjs && cargo run --release -p mobius-audio --example render -- crates/mobius-play/maker/music/evening.song.json out.wav
//   ffmpeg -ss 48 -t 48 -i out.wav -af loudnorm=I=-19:TP=-2:linear=true -ar 44100 -c:a libvorbis -q:a 4 world/games/lantern-island/sounds/evening.ogg
import { writeFileSync } from "node:fs";
const BARS = 16, ROUNDS = 2, BEATS = 4;
const names = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (n) => { const [, l, s, o] = /^([A-G])(#|b)?(-?\d)$/.exec(n); return names[l] + (s === "#" ? 1 : s === "b" ? -1 : 0) + (Number(o) + 1) * 12; };
// D major, going to its sixth and fourth: warm, and it never quite comes to rest until the last bar.
const chords = [
  ["D3 A3 E4 F#4", "D2"], ["B2 F#3 D4 A4", "B1"], ["G2 D3 B3 F#4", "G1"], ["A2 E3 B3 D4", "A1"],
  ["D3 A3 E4 F#4", "D2"], ["B2 F#3 C#4 D4", "B1"], ["E3 G3 B3 D4", "E2"], ["A2 E3 C#4 G4", "A1"],
  ["G2 D3 B3 F#4", "G1"], ["A2 E3 C#4 E4", "A1"], ["F#2 C#3 A3 E4", "F#1"], ["B2 F#3 D4 A4", "B1"],
  ["G2 D3 B3 F#4", "G1"], ["E3 G3 B3 F#4", "E2"], ["A2 E3 B3 D4", "A1"], ["A2 E3 C#4 G4", "A1"],
];
// [bar, beat, note, length, how hard]
const tune = [
  [0, 0, "F#5", 1.5, 0.62], [0, 1.5, "E5", 0.5, 0.5], [0, 2, "A5", 2, 0.66], [1, 0.5, "F#5", 1, 0.52], [1, 1.5, "D5", 2, 0.5],
  [2, 0, "B4", 1, 0.5], [2, 1, "D5", 1, 0.55], [2, 2, "F#5", 1.5, 0.62], [2, 3.5, "E5", 2.5, 0.52],
  [4, 0, "F#5", 1.5, 0.62], [4, 1.5, "E5", 0.5, 0.5], [4, 2, "A5", 1, 0.66], [4, 3, "B5", 1, 0.68], [5, 0, "D6", 1.5, 0.72], [5, 1.5, "C#6", 0.5, 0.56], [5, 2, "A5", 2, 0.58],
  [6, 0, "G5", 1, 0.56], [6, 1, "F#5", 0.5, 0.5], [6, 1.5, "E5", 1.5, 0.54], [6, 3, "B4", 1, 0.45], [7, 0, "E5", 3, 0.52],
  [8, 0, "B5", 1.5, 0.7], [8, 1.5, "A5", 0.5, 0.55], [8, 2, "F#5", 2, 0.6], [9, 0, "E5", 1, 0.55], [9, 1, "F#5", 1, 0.58], [9, 2, "A5", 2, 0.64],
  [10, 0, "C#6", 1.5, 0.72], [10, 1.5, "A5", 0.5, 0.56], [10, 2, "E5", 2, 0.55], [11, 0, "F#5", 3, 0.6],
  [12, 0, "D5", 1, 0.52], [12, 1, "F#5", 1, 0.56], [12, 2, "B5", 1.5, 0.66], [12, 3.5, "A5", 0.5, 0.52], [13, 0, "G5", 1, 0.56], [13, 1, "F#5", 1, 0.52], [13, 2, "D5", 2, 0.48],
  [14, 0, "E5", 3, 0.5], [15, 1, "A4", 1, 0.4], [15, 2, "C#5", 1, 0.44], [15, 3, "E5", 1, 0.5],
];
// A hand is never exactly on the beat; the same each time it is made.
let seed = 11;
const near = (by) => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * by;
const note = (at, name, length, velocity, loose = 0.012) => ({ pitch: pitch(name), start: Math.max(0, Math.round((at + near(loose)) * 1000) / 1000), length, velocity: Math.round((velocity + near(0.04)) * 1000) / 1000 });
const parts = { piano: [], warm: [], low: [], bells: [], high: [] };
for (let round = 0; round < ROUNDS; round++) {
  const from = round * BARS * BEATS;
  chords.forEach(([notes, bass], bar) => {
    const at = from + bar * BEATS, four = notes.split(" ");
    // Up and part of the way back, quietly.
    [0, 1, 2, 3, 2, 1, 2, 3].forEach((n, i) => { if (!(bar % 4 === 3 && i > 5)) parts.piano.push(note(at + i * 0.5, four[n], i === 0 ? 3.5 : 1.4, (i === 0 ? 0.42 : 0.3) + (n === 3 ? 0.05 : 0))); });
    for (const n of four.slice(1)) parts.warm.push(note(at, n, 4.1, 0.34 + (bar >= 8 && bar < 12 ? 0.12 : 0), 0));
    parts.low.push(note(at, bass.replace(/\d/, (o) => String(Number(o) + 1)), 3.9, 0.42));
    if (bar >= 8 && bar < 14) parts.high.push(note(at, four[3].replace(/\d/, (o) => String(Number(o) + 1)), 4.05, 0.3, 0));
    if (bar % 2 === 1) [["A6", 2.5], ["E6", 3]].forEach(([n, b]) => parts.bells.push(note(at + b, n, 1, 0.24)));
  });
  for (const [bar, beat, n, length, hard] of tune) parts.bells.push(note(from + bar * BEATS + beat, n, length, hard));
}
const clip = (id, name, notes) => [{ id, start: 0, length: BARS * BEATS * ROUNDS, name, notes: notes.sort((a, b) => a.start - b.start) }];
const recorded = (id, name, color, of, volume, pan, hall, notes, more = {}) => ({ id, name, instrument: "recorded", color, volume, pan, recorded: { name: of, attack: 0, tone: 1, dynamics: 0.8, release: 0.8, ...more }, sends: { hall }, clips: clip(`${id}c`, "Evening", notes) });
const song = {
  version: 2, tempo: 80, key: "D major", bars: BARS * ROUNDS,
  returns: [{ id: "hall", name: "Hall", volume: 0.9, pan: 0, fx: [{ id: "fx1", kind: "reverb", on: true, size: 3, damp: 0.5, mix: 1 }, { id: "fx2", kind: "eq", on: true, low: -8, lowFreq: 200, mid: -1, midFreq: 400, midQ: 0.8, high: -3, highFreq: 6500 }] }],
  main: { volume: 0.8, fx: [{ id: "fx1", kind: "compressor", on: true, threshold: -18, ratio: 1.6, attack: 0.03, release: 0.25, knee: 12, makeup: 0 }] },
  tracks: [
    { id: "t1", name: "Tune", instrument: "recorded", color: "yellow", volume: 0.8, pan: 0.06, recorded: { name: "piano", attack: 0, tone: 1, dynamics: 0.7, release: 0.9 }, sends: { hall: 0.42 }, clips: clip("t1c", "Tune", parts.bells) },
    recorded("t2", "Piano", "amber", "piano", 0.5, -0.12, 0.3, parts.piano, { tone: 0.7 }),
    recorded("t3", "Strings", "pink", "strings", 0.5, 0.05, 0.45, parts.warm, { attack: 0.35, tone: 0.75 }),
    recorded("t4", "Cellos", "coral", "cellos", 0.5, 0.18, 0.3, parts.low, { attack: 0.08 }),
    recorded("t5", "Violins", "violet", "violins", 0.42, -0.2, 0.5, parts.high, { attack: 0.3, tone: 0.8 }),
  ],
};
writeFileSync(new URL("./music/evening.song.json", import.meta.url), `${JSON.stringify(song, null, 1)}\n`);
