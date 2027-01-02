import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { evened, finer, hemmed, type Cloth } from './scene-finer';
import { NEW_PERSON, WORN, bodyFor, setPart } from './scene-people';
import { WEAVES, clothBumps } from './scene-weave';

/** A flat sheet of `n` by `n` squares a centimetre wide, facing up. */
const sheet = (n: number, z = 0): Cloth => {
  const at: number[] = [], tri: number[] = [], m = n + 1;
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) at.push(x * 0.01, y * 0.01, z);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = y * m + x; tri.push(a, a + 1, a + m, a + 1, a + m + 1, a + m); }
  return { at: Float32Array.from(at), of: Uint32Array.from({ length: m * m }, (_, i) => i), uv: new Float32Array(m * m * 2), tri, bone: new Uint8Array(m * m * 4), hold: Float32Array.from({ length: m * m * 4 }, (_, i) => (i % 4 ? 0 : 1)) };
};
const up = () => [0, 0, 1];
const file = (name: string) => { const b = readFileSync(new URL(`../../assets/people/${name}.bin`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer; };

describe('clothes finished off', () => {
  it('have edges as thick as cloth, turned in under it', () => {
    const was = sheet(20), now = hemmed(was, up), N = was.at.length / 3, rim = 80;
    expect(now.at.length / 3).toBe(N + rim * 2); expect(now.tri.length / 3).toBe(was.tri.length / 3 + rim * 4);
    for (let i = N; i < now.at.length / 3; i++) { const [x, y, z] = [0, 1, 2].map((k) => now.at[i * 3 + k]!) as [number, number, number]; expect(z).toBeLessThan(-0.002); expect(z).toBeGreaterThan(-0.004); for (const v of [x, y]) { expect(v).toBeGreaterThan(-1e-6); expect(v).toBeLessThan(0.2 + 1e-6); } }
    // An edge that faces the skin is turned in already.
    expect(hemmed(was, () => [0, 0, -1]).tri.length).toBe(was.tri.length);
  });
  it('end in an even line, with the corners that were cut', () => {
    const was = sheet(20); was.at[10 * 3 + 1] = 0.004; const now = evened(was);
    expect(Math.abs(now.at[10 * 3 + 1]!)).toBeLessThan(0.002);
    for (const i of [0, 20, 21 * 20, 21 * 21 - 1, 21 * 10 + 10]) for (let k = 0; k < 3; k++) expect(now.at[i * 3 + k]).toBe(was.at[i * 3 + k]);
  });
  it('have round buttons where small pieces lie on them', () => {
    const big = sheet(20), b = sheet(1, 0.001), N = big.at.length / 3, both: Cloth = { at: Float32Array.from([...big.at, ...b.at]), of: Uint32Array.from({ length: N + 4 }, (_, i) => i), uv: new Float32Array((N + 4) * 2), tri: [...Array.from(big.tri), ...Array.from(b.tri, (i) => i + N)], bone: new Uint8Array((N + 4) * 4), hold: new Float32Array((N + 4) * 4).fill(0.25) };
    const now = hemmed(both, up), plain = hemmed(big, up), more = (now.tri.length - plain.tri.length) / 3, high: number[] = [];
    expect(more).toBe(20 * 2 * 4 + 20);
    for (const i of Array.from(now.tri).slice(big.tri.length)) { const c = now.of[i]! * 3, z = now.at[c + 2]!; if (z > 0.0005) high.push(Math.hypot(now.at[c]! - 0.005, now.at[c + 1]! - 0.005)); }
    expect(Math.max(...high)).toBeLessThan(0.0072); expect(Math.max(...high)).toBeGreaterThan(0.005);
  });
  it('are made of a cloth each, and every one of them can be worn', () => {
    for (const name of ['body', 'shapes', ...Object.keys(WORN)]) setPart(name, file(name));
    for (const [k, w] of Object.entries(WORN)) { const cloth = ['top', 'bottom', 'outfit'].includes(w.kind); expect(!!WEAVES[k], k).toBe(cloth); if (!cloth) continue; expect(w.across, k).toBeGreaterThan(0.5); const m = bodyFor({ ...NEW_PERSON, wear: [{ what: k }] })!.parts.get(k)!.mesh; expect(m.positions.every(Number.isFinite), k).toBe(true); expect(Math.max(...m.indices.slice(0, 9000)), k).toBeLessThan(m.positions.length / 3); }
  }, 20_000);
  it('feel flat where there is no fold, but for their threads', () => {
    const [d, size] = clothBumps({ of: 'tee', weave: 'jersey', across: 1 }, new Uint8Array(2048 * 2048 * 4).fill(128)); let least = 255; for (let i = 2; i < d.length; i += 4 * 97) least = Math.min(least, d[i]!);
    expect(size).toBe(2048); expect(least).toBeGreaterThan(235); expect(finer(sheet(2)).tri.length).toBe(sheet(2).tri.length * 4);
  });
});
