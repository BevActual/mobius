import { describe, expect, it } from 'vitest';
import { inWords, KINDS, parseCircuit, pinAt, pinsOf, readValue, writeCircuit, type Circuit, type Part } from './circuit-format';
import { addWire, dots, joinOnto, joined, moveParts, remove, rename, routes, tidy, touch } from './circuit-route';

const part = (id: string, kind: string, at: [number, number], more: Partial<Part> = {}): Part => ({ id, kind, at, turn: 0, ...more });
const make = (parts: Part[], wires: [string, string][] = []): Circuit => { const c: Circuit = { parts, joints: [], wires: [], rest: {} }; for (const [a, b] of wires) addWire(c, a, b); return c; };

describe('circuits', () => {
  it('writes and reads values as people do', () => {
    for (const [text, n] of [['10k', 1e4], ['4k7', 4700], ['4.7uF', 4.7e-6], ['100 nF', 1e-7], ['2R2', 2.2], ['1meg', 1e6], ['1M', 1e6], ['5m', 5e-3], ['330', 330], ['12 V', 12], ['1e-5', 1e-5], ['0,5 A', 0.5]] as const) expect(readValue(text), text).toBeCloseTo(n, 15);
    expect(readValue('lots')).toBeNull();
    expect([inWords(1e4, 'Ω'), inWords(4.7e-6, 'F'), inWords(1e-3, 'F'), inWords(330, 'Ω'), inWords(0.02, 'A'), inWords(1e6, 'Hz'), inWords(0, 'V')]).toEqual(['10 kΩ', '4.7 µF', '1000 µF', '330 Ω', '20 mA', '1 MHz', '0 V']);
  });

  it('reads back what it writes, and keeps what it does not know', () => {
    const c = make([part('R1', 'resistor', [0, 0], { value: 470, turn: 90 }), part('U1', 'chip', [10, 0], { label: 'ATtiny85', pins: ['RST', 'GND', 'VCC'] })], [['R1.1', 'U1.VCC']]);
    c.rest.board = { size: [44, 28] };
    const back = parseCircuit(writeCircuit(c));
    expect('circuit' in back && back.circuit).toEqual(c);
    expect(parseCircuit('{')).toHaveProperty('problem');
  });

  it('has every kind of part with its pins on the grid', () => {
    for (const k of KINDS) for (const p of k.pins) expect(p.at.every(Number.isInteger), k.kind).toBe(true);
    // Turned clockwise, the first leg is on top.
    const r = part('R1', 'resistor', [5, 5], { turn: 90 });
    expect(pinsOf(r).map((q) => pinAt(r, q))).toEqual([[5, 3], [5, 7]]);
  });

  it('runs wires square, out of their pins and round parts', () => {
    const c = make([part('R1', 'resistor', [0, 0]), part('R2', 'resistor', [10, 4]), part('R3', 'resistor', [5, 0])], [['R1.2', 'R2.1'], ['R1.1', 'R3.2']]);
    for (const path of routes(c).values()) for (let i = 1; i < path.length; i++) expect(path[i]![0] === path[i - 1]![0] || path[i]![1] === path[i - 1]![1]).toBe(true);
    const long = routes(c).get('w2')!;
    // Neither back through R1 nor through R3.
    expect(long.some(([, y]) => Math.abs(y) > 0.9)).toBe(true);
  });

  it('joins onto a wire with a dot, and makes one wire of it again', () => {
    const c = make([part('R1', 'resistor', [0, 0]), part('R2', 'resistor', [10, 0]), part('C1', 'capacitor', [5, 6], { turn: 90 })], [['R1.2', 'R2.1']]);
    const j = joinOnto(c, 'w1', [5, 0], routes(c).get('w1')!);
    addWire(c, 'C1.1', j);
    expect(dots(c)).toEqual([{ at: [5, 0], end: 'j1' }]);
    expect(joined(c, 'C1.1', 'R2.1')).toBe(true);
    remove(c, new Set(['C1']));
    expect(c.joints).toEqual([]);
    expect(c.wires).toHaveLength(1);
    expect(joined(c, 'R1.2', 'R2.1')).toBe(true);
  });

  it('keeps a corner that was drawn when a joint goes from it', () => {
    const c = make([part('R1', 'resistor', [0, 0]), part('R2', 'resistor', [10, 6])]);
    addWire(c, 'R1.2', 'R2.1', [[4, 0], [4, 6]]);
    const path = routes(c).get('w1')!;
    expect(path).toEqual([[2, 0], [4, 0], [4, 6], [8, 6]]);
    joinOnto(c, 'w1', [4, 3], path);
    expect(c.wires.map((w) => w.via)).toEqual([[[4, 0]], [[4, 6]]]);
    tidy(c);
    expect(routes(c).get(c.wires[0]!.id)).toEqual(path);
  });

  it('puts a part into the wire it is laid along, and joins pins that touch', () => {
    const c = make([part('R1', 'resistor', [0, 0]), part('R2', 'resistor', [14, 0])], [['R1.2', 'R2.1']]);
    c.parts.push(part('D1', 'led', [7, 0]));
    touch(c, new Set(['D1']));
    expect(c.wires.map((w) => [w.from, w.to])).toEqual([['R1.2', 'D1.A'], ['D1.K', 'R2.1']]);
    c.parts.push(part('R3', 'resistor', [18, 0]));
    touch(c, new Set(['R3']));
    expect(joined(c, 'R3.1', 'R2.2')).toBe(true);
    // Onto the side of a wire.
    c.parts.push(part('C1', 'capacitor', [4, 2], { turn: 90 }));
    touch(c, new Set(['C1']));
    expect(joined(c, 'C1.1', 'D1.A')).toBe(true);
    expect(joined(c, 'C1.2', 'D1.A')).toBe(false);
  });

  it('moves parts with their wires, and renames them', () => {
    const c = make([part('R1', 'resistor', [0, 0]), part('R2', 'resistor', [10, 6])]);
    addWire(c, 'R1.2', 'R2.1', [[4, 0], [4, 6]]);
    moveParts(c, new Set(['R1', 'R2']), [2, 1]);
    expect(c.wires[0]!.via).toEqual([[6, 1], [6, 7]]);
    moveParts(c, new Set(['R1']), [1, 0]);
    expect(c.wires[0]!.via).toBeUndefined();
    expect(rename(c, 'R1', 'R2')).toBe(false);
    expect(rename(c, 'R1', 'Rled')).toBe(true);
    expect(c.wires[0]!.from).toBe('Rled.2');
  });
});
