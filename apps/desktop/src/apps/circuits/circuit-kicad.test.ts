import { describe, expect, it } from 'vitest';
import { kindOf, parseCircuit, pinsOf, type Circuit } from './circuit-format';
import { kicadProject } from './circuit-kicad';
import { fromKicad, readBrackets } from './circuit-kicad-in';
import type { Look } from './circuit-run';
import { CIRCUIT_STARTS } from './circuit-starts';

/** What is joined to what, by the wires, the grounds and the names: each net's pins, in order. */
function nets(c: Circuit): string[][] {
  const root = new Map<string, string>();
  const top = (x: string): string => { const up = root.get(x) ?? x; return up === x ? x : top(up); };
  const join = (a: string, b: string) => root.set(top(a), top(b));
  for (const w of c.wires) join(w.from, w.to);
  for (const p of c.parts) { if (p.kind === 'ground') join(`${p.id}.1`, 'ground'); if (p.kind === 'label') join(`${p.id}.1`, `net ${p.net}`); }
  const out = new Map<string, string[]>();
  for (const p of c.parts) if (!kindOf(p.kind)?.quiet) for (const x of pinsOf(p)) { const t = top(`${p.id}.${x.id}`); out.set(t, [...(out.get(t) ?? []), `${p.id}.${x.id}`].sort()); }
  return [...out.values()].filter((n) => n.length > 1).sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
}
/** The same as the window gets it from crates/mobius-circuit. */
function lookOf(c: Circuit): Look {
  const grounds = new Set(c.wires.flatMap((w) => [w.from, w.to]).filter((e) => c.parts.some((p) => p.kind === 'ground' && e === `${p.id}.1`)));
  return { problems: [], nets: nets(c).map((pins) => {
    const ends = new Set(pins);
    for (let more = true; more;) { more = false; for (const w of c.wires) if (ends.has(w.from) !== ends.has(w.to)) { ends.add(w.from).add(w.to); more = true; } }
    const wires = c.wires.filter((w) => ends.has(w.from)).map((w) => w.id);
    return { name: pins[0]!, pins: [...ends].filter((e) => e.includes('.')), wires, joints: [], ground: [...grounds].some((g) => ends.has(g)) };
  }) } as Look;
}
const brought = (text: string) => { const got = fromKicad(text); if ('problem' in got) throw new Error(got.problem); const read = parseCircuit(got.text); if (!('circuit' in read)) throw new Error('not a circuit'); return { ...got, c: read.circuit }; };

const pin = (n: string, name: string, x: number, y: number, type = 'passive', more = '') => `(pin ${type} line (at ${x} ${y} 0) (length 0) ${more} (name "${name}" (effects (font (size 1.27 1.27)))) (number "${n}" (effects (font (size 1.27 1.27)))))`;
const lib = (name: string, ...pins: string[]) => `(symbol "${name}" (symbol "${name.split(':')[1]}_1_1" ${pins.join(' ')}))`;
const LIBS = [lib('Device:R', pin('1', '~', 0, 3.81), pin('2', '~', 0, -3.81)), lib('Device:LED', pin('1', 'K', -3.81, 0), pin('2', 'A', 3.81, 0)),
  lib('MCU:Tiny', pin('1', '~{RESET}', -7.62, 2.54), pin('2', 'PB1', -7.62, 0), pin('3', 'GND', 0, -7.62, 'power_in', 'hide'), pin('4', 'VCC', 0, 7.62, 'power_in')),
  lib('power:GND', pin('1', 'GND', 0, 0)).replace('(symbol "power:GND"', '(symbol "power:GND" (power)'), lib('power:+5V', pin('1', '+5V', 0, 0)).replace('(symbol "power:+5V"', '(symbol "power:+5V" (power)')];
const part = (kind: string, ref: string, value: string, x: number, y: number, more = '') => `(symbol (lib_id "${kind}") (at ${x} ${y} 0) ${more} (unit 1) (property "Reference" "${ref}" (at 0 0 0)) (property "Value" "${value}" (at 0 0 0)))`;
const line = (...p: number[]) => `(wire (pts (xy ${p[0]} ${p[1]}) (xy ${p[2]} ${p[3]})))`;
const sheet = (...x: string[]) => `(kicad_sch (version 20230121) (generator eeschema) (lib_symbols ${LIBS.join('\n')}) ${x.join('\n')})`;

describe('KiCad files', () => {
  it('reads brackets, quotes and what is escaped in them, and nothing cut short', () => {
    expect(readBrackets('(a "b \\"c\\" (d)" (e 1.5) f)')).toEqual(['a', 'b "c" (d)', ['e', '1.5'], 'f']);
    expect(readBrackets('(a (b)')).toBeNull();
  });

  it.each(CIRCUIT_STARTS.map((s) => [s.name, s.circuit] as const))('%s goes out and comes back the same circuit', (name, c) => {
    const files = kicadProject(c, lookOf(c), null, name);
    expect(files.map((f) => f.name)).toEqual(expect.arrayContaining([`${name}.kicad_pro`, `${name}.kicad_sch`, 'Mobius.kicad_sym', 'sym-lib-table']));
    for (const f of files.filter((x) => /\.kicad_s/.test(x.name))) expect(readBrackets(f.text), f.name).not.toBeNull();
    const back = brought(files.find((f) => f.name.endsWith('.kicad_sch'))!.text);
    const kinds = (x: Circuit) => x.parts.filter((p) => !kindOf(p.kind)?.quiet).map((p) => [p.id, p.kind, kindOf(p.kind)!.settings.map((s) => p[s.key] ?? s.default), p.turn, !!p.flip]).sort();
    expect(kinds(back.c)).toEqual(kinds(c));
    expect(nets(back.c)).toEqual(nets(c));
    // A value changed in KiCad comes in as it is there.
    if (name === 'Blinker') expect(brought(files.find((f) => f.name.endsWith('.kicad_sch'))!.text.replace('"10 kΩ"', '"22k"')).c.parts.find((p) => p.id === 'R1')).toMatchObject({ value: 22000 });
    // Saved again, it is the same file: a project in Git shows only what changed.
    expect(kicadProject(c, lookOf(c), null, name)).toEqual(files);
  });

  it('joins what KiCad joins: ends, dots, pins that touch and names, and not wires that only cross', () => {
    const { c, notes } = brought(sheet(
      part('power:+5V', '#PWR1', '+5V', 0, 0), part('Device:R', 'R1', '4k7', 0, 3.81), line(0, 7.62, 0, 12.7), part('MCU:Tiny', 'U1', 'Tiny', 7.62, 15.24, ''),
      // R1's foot to RESET, with R2 on a dot in the middle of it.
      line(0, 12.7, 0, 20.32), part('Device:R', 'R2', '10k', -10.16, 8.89), line(-10.16, 12.7, 0, 12.7), '(junction (at 0 12.7))',
      // A wire over it with no dot.
      line(-5.08, 17.78, 20.32, 17.78), '(label "out" (at -5.08 17.78 0))', part('Device:LED', 'D1', 'green', 24.13, 17.78),
      part('power:GND', '#PWR2', 'GND', 27.94, 17.78),
    ));
    expect(nets(c)).toEqual([['D1.A', 'U1.GND'], ['R1.2', 'R2.2', 'U1.PB1', 'U1.RESET']]);
    expect(c.parts.filter((p) => p.kind === 'label').map((p) => p.net).sort()).toEqual(['+5V', 'out']);
    expect(c.parts.find((p) => p.id === 'R1')).toMatchObject({ kind: 'resistor', value: 4700 });
    expect(c.parts.find((p) => p.id === 'U1')).toMatchObject({ kind: 'chip', label: 'Tiny', pins: ['RESET', 'PB1', 'GND', 'VCC'] });
    expect(notes).toEqual(['U1 came in as a plain chip: drawn, but not worked out in Try it.']);
  });

  it('keeps a ground, wired or not', () => {
    const c: Circuit = { parts: [{ id: 'J1', kind: 'supply', at: [0, 0], turn: 0, value: 5 }, { id: 'R1', kind: 'resistor', at: [8, -4], turn: 0 }, { id: 'GND1', kind: 'ground', at: [0, 6], turn: 0 }, { id: 'GND2', kind: 'ground', at: [12, 6], turn: 0 }], joints: [], wires: [{ id: 'w1', from: 'J1.-', to: 'GND1.1' }], rest: {} };
    const back = brought(kicadProject(c, lookOf(c), null, 'Grounds').find((f) => f.name.endsWith('.kicad_sch'))!.text).c;
    expect(back.parts.filter((p) => p.kind === 'ground')).toHaveLength(2);
    expect(back.wires).toHaveLength(1);
  });

  it('says what a file it cannot open is', () => {
    const says = (t: string) => { const got = fromKicad(t); return 'problem' in got ? got.problem : null; };
    expect(says('EESchema Schematic File Version 4')).toContain('KiCad 5');
    expect(says('(kicad_pcb (version 1))')).toContain('board');
    expect(says('hello')).toContain('not a KiCad schematic');
    expect(says('(kicad_sch (version 1) (sheet (at 0 0)))')).toContain('other sheets');
    expect(says('(kicad_sch (version 1))')).toContain('no parts');
  });
});
