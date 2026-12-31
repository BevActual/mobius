import { describe, expect, it } from 'vitest';
import type { Circuit, Part } from './circuit-format';
import { measure, type Look, type Net } from './circuit-run';
import { foundParts } from './CircuitFind';
import { batteryWords, doesWords, howOften, netAt, whatMatters, whereWords } from './circuit-says';

const part = (id: string, kind: string, more: Partial<Part> = {}): Part => ({ id, kind, at: [0, 0], turn: 0, ...more });
const net = (name: string, pins: string[], ground = false): Net => ({ name, ground, pins, wires: [], joints: [] });
/** Five seconds of a run in which each part's current and each wire's voltage follows its own line. */
function ran(amps: Record<string, (t: number) => number>, volts: ((t: number) => number)[] = [], seconds = 5) {
  const all = Array.from({ length: seconds * 200 }, (_, i) => i / 200);
  return { at: seconds, since: 0, speed: 1, window: () => 5, past: (of: { net: number } | { part: string }, back: number) => { const t = all.filter((x) => x >= seconds - back), f = 'net' in of ? volts[of.net] : amps[of.part]; return { t, v: t.map(f ?? (() => 0)) }; } };
}
const square = (period: number, high: number, low = 0) => (t: number) => ((t + 0.07) % period < period / 2 ? high : low);
const none: Look = { nets: [], problems: [] };
const says = (parts: Part[], amps: Record<string, (t: number) => number>, seconds = 5) => doesWords({ parts }, none, ran(amps, [], seconds));

describe('what a running circuit does, in a sentence', () => {
  it('how often, as people say it', () => {
    expect([1, 0.5, 0.51, 1 / 3, 0.7, 1.5, 8, 0.001, 120].map(howOften)).toEqual(['once a second', 'twice a second', 'twice a second', 'three times a second', '1.4 times a second', 'every 1.5 seconds', 'every 8 seconds', '1,000 times a second', 'every 2 minutes']);
  });
  const led = part('D1', 'led');
  it('one light', () => {
    expect(says([led], { D1: square(0.5, 0.01) })).toBe('It blinks twice a second');
    expect(says([led], { D1: square(1, 0.01, 0.002) })).toBe('It goes dim and bright once a second');
    expect(says([led], { D1: square(0.02, 0.01) })).toBe('It flickers 50 times a second, too fast to see');
    expect(says([led], { D1: () => 0.01 })).toBe('The light is on');
    expect(says([led], { D1: () => 0.0003 })).toBe('The light is on, dimly');
    expect(says([led], {})).toBe('The light is off');
  });
  it('a slow one is looked back at for longer, and never guessed', () => {
    expect(says([led], { D1: square(8, 0.01) }, 5)).toBe('It changes');
    expect(says([led], { D1: square(8, 0.01) }, 25)).toBe('It blinks every 8 seconds');
  });
  it('several lights, together, apart, and still', () => {
    const two = [led, part('D2', 'led', { name: 'Green' })];
    expect(says(two, { D1: square(1, 0.01), D2: square(1, 0.01) })).toBe('The lights blink once a second');
    expect(says(two, { D2: square(1, 0.01) })).toBe('Green blinks once a second');
    expect(says(two, { D2: () => 0.01 })).toBe('1 of 2 lights is on');
    expect(says(two, { D1: () => 0.01, D2: () => 0.01 })).toBe('Both lights are on');
  });
  it('a buzzer, and a circuit with nothing to see', () => {
    expect(says([part('B1', 'buzzer')], { B1: square(0.5, 0.01) })).toBe('It beeps twice a second');
    expect(says([part('B1', 'buzzer')], {})).toBe('It is silent');
    const look = { nets: [net('0', ['R1.2'], true), net('U1.OUT', ['U1.OUT', 'R1.1'])], problems: [] };
    expect(doesWords({ parts: [part('R1', 'resistor')] }, look, ran({}, [() => 0, square(0.2, 5)]))).toBe('It goes up and down five times a second');
    expect(doesWords({ parts: [part('R1', 'resistor')] }, look, ran({}, []))).toBe('Nothing in it changes');
  });
});

describe('what of it is shown', () => {
  const c: Pick<Circuit, 'parts'> = { parts: [part('J1', 'supply'), part('R1', 'resistor'), part('R2', 'resistor'), part('R3', 'resistor'), part('C1', 'electrolytic'), part('D1', 'led'), part('U1', 'timer')] };
  const look: Look = { problems: [], nets: [net('0', ['J1.-', 'C1.-', 'D1.K'], true), net('J1.+', ['J1.+', 'R1.1', 'U1.VCC']), net('R1.2', ['R1.2', 'R2.1', 'U1.DIS']), net('C1.+', ['R2.2', 'C1.+', 'U1.THR']), net('U1.OUT', ['U1.OUT', 'R3.1']), net('D1.A', ['R3.2', 'D1.A'])] };
  const saw = (t: number) => 1.7 + 1.6 * Math.abs(((t % 1) * 2) - 1), r = ran({}, [() => 0, () => 5, square(1, 4), saw, square(1, 5), square(1, 1.9)]);
  const of = (i: number) => { const got = r.past({ net: i }, 5); return measure(got.t, got.v); };
  it('the voltage at the light, and what sets the time', () => {
    expect(netAt(look, c, 'D1', of)).toBe(5);
    expect(whereWords(look, c, 5)).toBe('Voltage at the light');
    expect(whereWords(look, c, 4)).toBe('Voltage at U1 OUT');
    expect(whatMatters(look, c, of)).toEqual(['R2', 'C1']);
  });
  it('what is turned by hand comes first, and without a rhythm what is in line with the light', () => {
    const still = () => measure([0, 1], [1, 1]);
    expect(whatMatters(look, c, still)).toEqual(['R3']);
    expect(whatMatters(look, { parts: [...c.parts, part('RV1', 'pot')] }, still)).toEqual(['RV1', 'R3']);
  });
});

describe('how long the battery lasts', () => {
  it('is said only when what it holds is known, from what really runs out of it', () => {
    const r = ran({ J1: () => 0.004 }), with_ = (holds?: number) => batteryWords({ parts: [part('J1', 'supply', holds === undefined ? {} : { holds })] }, r);
    expect(with_()).toBeNull();
    expect([with_(0.55), with_(0.02), with_(2.5), with_(100)]).toEqual(['About 6 days on one battery', 'About 5 hours on one battery', 'About 26 days on one battery', 'About 3 years on one battery']);
    expect(batteryWords({ parts: [part('J1', 'supply', { holds: 1 })] }, ran({ J1: () => 0 }))).toBeNull();
  });
});

it('a part is found by its name, then by what it is for', () => {
  const names = (words: string) => foundParts(words).map((k) => k.kind);
  expect(names('555')[0]).toBe('timer');
  expect(names('buz')).toEqual(['buzzer']);
  expect(names('battery')).toContain('supply');
  expect(names('light').slice(0, 2).sort()).toEqual(['led', 'light-sensor']);
  expect(names('tractor')).toEqual([]);
});
