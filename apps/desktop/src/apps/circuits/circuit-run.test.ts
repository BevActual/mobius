import { describe, expect, it } from 'vitest';
import { inWords, parseCircuit, readValue, writeCircuit } from './circuit-format';
import { Runner, litOf, measure, measureWords, netWords, oftenWords, shapeOf, speedFor, speedWords, type CircuitHost, type Stretch } from './circuit-run';
import { gridStep } from './CircuitScope';
import { usual } from './CircuitPanels';
import { partsRows } from './circuit-picture';
import { CIRCUIT_STARTS } from './circuit-starts';

describe('values as people write them', () => {
  it('reads and says them', () => {
    expect(['10k', '4k7', '4.7 uF', '2R2', '1meg', '100n', '1M', '33', '0,5', '1e3', '10 kΩ', '2.2 µF'].map(readValue)).toEqual([1e4, 4700, 4.7e-6, 2.2, 1e6, 1e-7, 1e6, 33, 0.5, 1000, 1e4, 2.2e-6]);
    expect(['', 'ten', 'k'].map(readValue)).toEqual([null, null, null]);
    expect([inWords(68_000, 'Ω'), inWords(1e-5, 'F'), inWords(0.0056, 'A', 2), inWords(0, 'V'), inWords(25, '°C'), inWords(1e6, 'Hz')]).toEqual(['68 kΩ', '10 µF', '5.6 mA', '0 V', '25 °C', '1 MHz']);
  });
  it('goes through the values parts are sold in', () => {
    expect([usual(68_000, 1), usual(68_000, -1), usual(100, -1), usual(8200, 1), usual(5000, 0)]).toEqual([82_000, 56_000, 82, 10_000, 4700]);
  });
});

describe('the file', () => {
  it('keeps what it does not know, and is read back as it was written', () => {
    const text = writeCircuit({ parts: [{ id: 'R1', kind: 'resistor', at: [2, 3], turn: 90, value: 330, maker: 'Yageo' }], joints: [], wires: [], rest: { board: { width: 40 } } });
    const got = parseCircuit(text);
    expect('circuit' in got && writeCircuit(got.circuit)).toBe(text);
    expect(text).toContain('"maker":"Yageo"');
    expect(text).toContain('"board"');
  });
  it('says so when it is not one', () => {
    expect(parseCircuit('{')).toHaveProperty('problem');
    expect(parseCircuit('[]')).toHaveProperty('problem');
  });
  it('lists what to buy, the same parts together', () => {
    const c = CIRCUIT_STARTS.find((s) => s.id === 'amplifier')!.circuit;
    expect(partsRows(c)).toEqual([['Part', 'Value', 'How many', 'Where'], ['Op amp', '', '1', 'U1'], ['Resistor', '1 kΩ, 250 mW', '1', 'R1'], ['Resistor', '10 kΩ, 250 mW', '2', 'R2, R3'], ['Power supply', '9 V', '1', 'J1']]);
  });
});

describe('how fast it is shown', () => {
  it('as it is while the eye can follow, else so that a turn takes one to two seconds', () => {
    expect([null, 1, 0.3, 0.001, 0.0021, 1 / 440, 2e-6, 60].map(speedFor)).toEqual([1, 1, 1, 0.001, 0.002, 0.002, 2e-6, 50]);
    expect([speedWords(1), speedWords(0.001), speedWords(50)]).toEqual(['As fast as it really is', 'Slowed 1,000 times', 'Sped up 50 times']);
    expect(gridStep(5)).toEqual({ step: 1, words: 'A line each second' });
    expect(gridStep(0.005).words).toBe('A line each 1 ms');
  });
});

describe('what a wire does, from its samples', () => {
  const at = Array.from({ length: 500 }, (_, i) => i / 100);
  it('a square wave: its period, how long it is on, and that it switches', () => {
    const m = measure(at, at.map((t) => ((t + 0.1) % 1 < 0.3 ? 5 : 0)));
    expect(m.period).toBeCloseTo(1, 1);
    expect(m.on).toBeCloseTo(0.3, 1);
    expect(m.switches).toBe(true);
    expect(measureWords(m, 'V')).toBe('0 to 5 V');
    expect(oftenWords(m.period!)).toBe('1 times a second');
  });
  it('a sine goes round without switching; a steady one does neither', () => {
    const m = measure(at, at.map((t) => 2 + Math.sin(t * 2 * Math.PI * 2)));
    expect(m.period).toBeCloseTo(0.5, 2);
    expect(m.switches).toBe(false);
    const still = measure(at, at.map(() => 3.3));
    expect([still.period, still.switches, measureWords(still, 'V')]).toEqual([null, false, '3.3 V']);
    expect(measure([], [])).toMatchObject({ mean: 0, period: null });
  });
});

it('a wire is called by its name, its supply, its chip’s leg, or the parts on it', () => {
  const net = (name: string, pins: string[], ground = false) => ({ name, pins, ground, wires: [], joints: [] });
  const c = { parts: [{ id: 'J1', kind: 'supply', at: [0, 0] as [number, number], turn: 0 as const }] };
  expect([net('Ground', ['J1.-'], true), net('9V', ['J1.+']), net('J1.+', ['J1.+', 'R1.1', 'R2.1']), net('U1.OUT', ['U1.OUT', 'R3.1']), net('R3.2', ['R3.2', 'D1.A']), net('R3.2', ['R3.2', 'D1.A', 'D2.A', 'C1.1'])].map((n) => netWords(n, c)))
    .toEqual(['Ground', '9V', 'J1 +', 'U1 OUT', 'R3, D1', 'R3, D1 and 2 more']);
});
it('a light is lit by its current, and only the parts and what joins them make it start again', () => {
  const led = { id: 'D1', kind: 'led', at: [0, 0] as [number, number], turn: 0 as const };
  expect([litOf(led, 0), litOf(led, 0.02)]).toEqual([0, 1]);
  expect(litOf(led, 0.003)).toBeCloseTo(0.5);
  const c = CIRCUIT_STARTS[0]!.circuit, changed = structuredClone(c);
  changed.parts.find((p) => p.id === 'R2')!.value = 1;
  changed.parts[0]!.at = [9, 9];
  expect(shapeOf(changed)).toBe(shapeOf(c));
  changed.wires.pop();
  expect(shapeOf(changed)).not.toBe(shapeOf(c));
});

describe('running it', () => {
  const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
  /** One net at `volts`, as told by the text; the state is the time it got to. */
  const host = (fails?: (seconds: number) => boolean): CircuitHost & { asked: { text: string; from: number; seconds: number }[] } => {
    const asked: { text: string; from: number; seconds: number }[] = [];
    return {
      asked,
      pace: () => Promise.resolve({ ok: true, period: null }),
      run: (text, state, seconds, samples) => {
        const from = (state as number | null) ?? 0;
        asked.push({ text, from, seconds });
        if (fails?.(seconds)) return Promise.resolve({ ok: false, message: 'It changes too fast to show at this speed: slow it down.' });
        const stretch: Stretch = { from, to: from + seconds, samples, volts: [Array.from({ length: samples }, () => Number(text))], amps: {}, warnings: [], state: from + seconds };
        return Promise.resolve({ ok: true, ...stretch });
      },
    };
  };
  it('stays a little ahead of the time shown, and a changed value is taken up from where it was', async () => {
    const h = host(), r = new Runner(h, () => undefined);
    r.load('5', true);
    await settle();
    for (let i = 0; i < 20; i++) { r.tick(0.05); await settle(); }
    expect(r.at).toBeCloseTo(1);
    expect(r.volts(0)).toBe(5);
    expect(h.asked.at(-1)!.from).toBeLessThanOrEqual(1.35);
    r.load('3', false);
    await settle();
    const first = h.asked.find((a) => a.text === '3')!;
    expect(first.from).toBeGreaterThan(0.9);
    for (let i = 0; i < 8; i++) { r.tick(0.05); await settle(); }
    expect(r.volts(0)).toBe(3);
    expect(r.past({ net: 0 }, 5).v[0]).toBe(5);
    r.paused = true;
    const was = r.at;
    r.tick(0.05);
    expect(r.at).toBe(was);
  });
  it('slows itself down when too much happens, and says what is wrong when that is no help', async () => {
    const r = new Runner(host((s) => s > 0.01), () => undefined);
    r.load('5', true);
    await settle(); await settle(); await settle();
    expect(r.speed).toBeLessThan(0.05);
    expect(r.problem).toBeNull();
    const bad = new Runner({ run: () => Promise.resolve({ ok: false, message: 'It could not be worked out.' }) }, () => undefined);
    bad.load('5', true);
    await settle();
    expect(bad.problem).toBe('It could not be worked out.');
  });
});
