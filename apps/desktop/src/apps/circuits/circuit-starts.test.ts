import { describe, expect, it } from 'vitest';
import { CIRCUIT_STARTS, startText } from './circuit-starts';
import { bodyOf, kindOf, parseCircuit, pinAt, pinsOf, placed, same, writeCircuit } from './circuit-format';
import { fromLine, routes } from './circuit-route';

describe('what a new circuit can start from', () => {
  for (const s of CIRCUIT_STARTS) it(`${s.name}: read back as written, every pin wired, no wire through a part or over another's pin`, () => {
    const read = parseCircuit(startText(s));
    if (!('circuit' in read)) throw new Error('not read');
    const c = read.circuit;
    expect(writeCircuit(c)).toBe(startText(s));
    expect(c.wires).toHaveLength(s.circuit.wires.length);
    const on = new Set(c.wires.flatMap((w) => [w.from, w.to]));
    expect(c.parts.flatMap((p) => pinsOf(p).map((q) => `${p.id}.${q.id}`)).filter((e) => !on.has(e))).toEqual([]);
    const wrong: string[] = [];
    for (const [id, way] of routes(c)) {
      const w = c.wires.find((x) => x.id === id)!;
      way.slice(1).forEach((b, i) => {
        const a = way[i]!;
        for (const p of c.parts.filter((x) => !kindOf(x.kind)?.quiet)) {
          const [bx, by] = bodyOf(p), m = placed(p, [-bx, -by]), n = placed(p, [bx, by]);
          if (Math.max(a[0], b[0]) > Math.min(m[0], n[0]) + 0.01 && Math.min(a[0], b[0]) < Math.max(m[0], n[0]) - 0.01 && Math.max(a[1], b[1]) > Math.min(m[1], n[1]) + 0.01 && Math.min(a[1], b[1]) < Math.max(m[1], n[1]) - 0.01) wrong.push(`${w.from}–${w.to} through ${p.id}`);
          for (const q of pinsOf(p)) { const at = pinAt(p, q), end = `${p.id}.${q.id}`; if (end !== w.from && end !== w.to && !same(at, way[0]!) && !same(at, way.at(-1)!) && fromLine(at, a, b).d < 0.1) wrong.push(`${w.from}–${w.to} over ${end}`); }
        }
      });
    }
    expect(wrong).toEqual([]);
  });
});
