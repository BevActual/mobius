// Lantern Island's small sounds, made from nothing but sums: node maker/sounds.mjs <folder>, then each to Ogg.
import { writeFileSync } from "node:fs";
const RATE = 44100, out = process.argv[2];
let seed = 7;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const make = (name, seconds, at, loud) => {
  const n = Math.round(seconds * RATE), v = new Float64Array(n);
  for (let i = 0; i < n; i++) v[i] = at(i / RATE);
  let most = 0; for (const x of v) most = Math.max(most, Math.abs(x));
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round((v[i] / most) * loud * Math.min(1, (n - i) / (RATE * 0.03)) * 32767), 44 + i * 2);
  writeFileSync(`${out}/${name}.wav`, b);
};
const sine = (f, t) => Math.sin(2 * Math.PI * f * t);
const up = (t, over) => Math.min(1, t / over);
/** A low-pass, one pole, that keeps its own place. */
const soft = (hz) => { let y = 0; const k = 1 - Math.exp((-2 * Math.PI * hz) / RATE); return (x) => (y += k * (x - y)); };
// A struck bar of metal: its overtones are not whole numbers, and the high ones go first.
const bell = (f, t, long) => (t < 0 ? 0 : up(t, 0.002) * (sine(f, t) * Math.exp(-t / long) + 0.45 * sine(f * 2.0, t + 0.001) * Math.exp((-t / long) * 1.7) + 0.28 * sine(f * 2.76, t) * Math.exp((-t / long) * 3) + 0.14 * sine(f * 5.4, t) * Math.exp((-t / long) * 7)));
const D5 = 587.33;
{ const air = soft(2600); // A flame catching, then two notes, the fifth above.
  make("chime", 2.2, (t) => bell(D5, t - 0.02, 0.55) + 0.7 * bell(D5 * 1.5, t - 0.11, 0.6) + 0.16 * air(noise()) * up(t, 0.03) * Math.exp(-t / 0.09), 0.8); }
{ const air = soft(900); // The lighthouse: a chord coming up, wide and warm, and bells over it.
  const notes = [146.83, 220, 293.66, 369.99, 440, 587.33];
  make("shine", 5.5, (t) => notes.reduce((s, f, i) => { const u = t - i * 0.07; return u < 0 ? s : s + (0.5 / (1 + i * 0.25)) * up(u, 0.35) * Math.exp(-u / 1.9) * [1, 2, 3, 4].reduce((q, h) => q + sine(f * h * (1 + h * 0.0006), u) / h ** 1.9, 0); }, 0) + [1, 1.25, 1.5, 2].reduce((s, r, i) => s + 0.32 * bell(D5 * 2 * r, t - 0.35 - i * 0.13, 0.9), 0) + 0.5 * air(noise()) * up(t, 0.5) * Math.exp(-t / 0.9), 0.85); }
{ const a = soft(1200); make("back", 0.7, (t) => sine(520 * Math.exp(-t * 2.2), t) * up(t, 0.01) * Math.exp(-t / 0.2) + 0.5 * a(noise()) * up(t, 0.08) * Math.exp(-t / 0.13), 0.5); }
{ const a = soft(1500); make("jump", 0.22, (t) => a(noise()) * up(t, 0.02) * Math.exp(-t / 0.05) + 0.25 * sine(190 + 900 * t, t) * up(t, 0.01) * Math.exp(-t / 0.05), 0.5); }
{ const a = soft(420), g = soft(2600); make("land", 0.3, (t) => 1.6 * sine(95 * Math.exp(-t * 6), t) * up(t, 0.003) * Math.exp(-t / 0.05) + 1.4 * a(noise()) * Math.exp(-t / 0.05) + 0.3 * g(noise()) * Math.exp(-t / 0.03), 0.7); }
{ const a = soft(700), g = soft(3800); make("step", 0.16, (t) => a(noise()) * up(t, 0.003) * Math.exp(-t / 0.025) + 0.35 * g(noise()) * up(t, 0.012) * Math.exp(-t / 0.03), 0.5); }
