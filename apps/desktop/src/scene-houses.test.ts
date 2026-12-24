import { describe, expect, it } from 'vitest';
import { STYLES, houseParts, housesMade, type House } from './scene-houses';

const house = (chance: number, more: Partial<House> = {}): House => ({ id: `houses_${chance}`, at: [0, 0, 0], turn: 0, wide: 8.4, deep: 6.2, floors: 1 + (chance % 2), chance, byHand: false, ...more });
const chances = Array.from({ length: 24 }, (_, i) => Math.imul(i + 1, 2654435761) >>> 0);

describe('the houses of a village', () => {
  it('are built the same every time, and no two alike', () => {
    for (const style of Object.values(STYLES)) {
      const shapes = chances.map((c) => JSON.stringify([...housesMade([house(c)], style)]));
      expect(new Set(shapes).size).toBe(chances.length);
      expect(JSON.stringify([...housesMade([house(chances[3]!)], style)])).toBe(shapes[3]);
    }
  });
  it('are whole shapes of what they are made of: on the ground, no larger than their plot and what stands out from it, no side without a size', () => {
    for (const style of Object.values(STYLES)) for (const c of chances) {
      const h = house(c), parts = housesMade([h], style), known = new Set(houseParts(style).map((p) => p.part));
      let tris = 0, top = 0;
      for (const [part, m] of parts) {
        expect(known.has(part)).toBe(true);
        tris += m.indices.length / 3;
        for (let i = 0; i < m.positions.length; i++) if (!Number.isFinite(m.positions[i])) throw new Error(`${part}: no number at ${i}`);
        const most = (k: number) => m.positions.reduce((n, v, i) => (i % 3 === k ? Math.max(n, k < 2 ? Math.abs(v) : v) : n), 0);
        expect(most(0)).toBeLessThan(h.wide / 2 + 2.7);
        expect(most(1)).toBeLessThan(h.deep / 2 + 2.7);
        top = Math.max(top, most(2));
        for (let t = 0; t < m.indices.length; t += 3) {
          const [p, q, r] = [0, 1, 2].map((k) => m.positions.slice(m.indices[t + k]! * 3, m.indices[t + k]! * 3 + 3)) as [number[], number[], number[]], a = q.map((v, k) => v - p[k]!), b = r.map((v, k) => v - p[k]!);
          // A hipped roof comes to a point: there, a side may close.
          if (!part.startsWith('roofs') && Math.hypot(a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!) < 1e-6) throw new Error(`${part}: a side without a size`);
        }
      }
      expect(top).toBeGreaterThan(3);
      expect(top).toBeLessThan(15);
      expect(tris).toBeLessThan(4000);
    }
  });
  it('look the way they are turned', () => {
    const door = (turn: number) => { const m = [...housesMade([house(chances[0]!, { turn })], STYLES.desert)].find(([k]) => k.startsWith('paint'))![1]; let x = 0, y = 0; for (let i = 0; i < m.positions.length; i += 3) { x += m.positions[i]!; y += m.positions[i + 1]!; } return Math.atan2(y, x); };
    const by = door(Math.PI / 2) - door(0);
    expect(Math.cos(by)).toBeCloseTo(0, 5);
    expect(Math.sin(by)).toBeCloseTo(1, 5);
  });
});
