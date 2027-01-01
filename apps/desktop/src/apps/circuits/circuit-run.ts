/**
 * Trying a circuit (docs/design/circuits.md): its voltages and currents are worked out a stretch at a time a little
 * ahead of what is shown (crates/mobius-circuit), so a value changed while it runs is heard within a quarter of a
 * second, and it goes on from just where it was.
 */
import { inWords, type Circuit, type Part, numberOf } from './circuit-format';

export interface Net { name: string; ground: boolean; pins: string[]; wires: string[]; joints: string[] }
export interface Problem { part?: string | null; wire?: string | null; joint?: string | null; says: string; /** It cannot work like this. */ stops?: boolean }
export interface Look { nets: Net[]; problems: Problem[] }
export interface Stretch { from: number; to: number; samples: number; /** By net, as `Look.nets`. */ volts: number[][]; amps: Record<string, number[]>; warnings: Problem[]; state: unknown }
type Failed = { ok: false; message: string };
/** The part of the bridge this uses. */
export interface CircuitHost {
  look?: (text: string) => Promise<({ ok: true } & Look) | Failed>;
  pace?: (text: string) => Promise<{ ok: true; period: number | null } | Failed>;
  run?: (text: string, state: unknown, seconds: number, samples: number) => Promise<({ ok: true } & Stretch) | Failed>;
}

/** Real seconds in one stretch, how many of them stay worked out ahead, and how many the scope shows. */
const PIECE = 0.25, AHEAD = 0.3, SAMPLES = 120;
export const WINDOW = 5;
/** How many stay to be looked back at: long enough to see something slow come round twice. */
export const KEPT = 25;

/** How fast to show a circuit that repeats every `period` seconds: as it is when that can be followed by eye, else so that a turn takes one to two seconds. */
export function speedFor(period: number | null): number {
  if (!period || !(period > 0) || (period >= 0.25 && period <= 10)) return 1;
  // 1 kHz, a turn in 1 ms: a thousandth of its speed. 1, 2 and 5 only, so it can be said in words.
  const exact = period, ten = 10 ** Math.floor(Math.log10(exact) + 1e-9), k = exact / ten;
  return Number(((k >= 5 ? 5 : k >= 2 ? 2 : 1) * ten).toPrecision(1));
}
export function speedWords(speed: number): string {
  if (speed === 1) return 'As fast as it really is';
  const n = Math.round(speed < 1 ? 1 / speed : speed).toLocaleString('en-US');
  return speed < 1 ? `Slowed ${n} times` : `Sped up ${n} times`;
}

/** One circuit running. `tell` is called when something other than the time changed. */
export class Runner {
  /** The moment shown, in the circuit's own seconds. */
  at = 0;
  speed = 1;
  /** The speed was not chosen by the person. */
  auto = true;
  paused = false;
  /** When the circuit was last changed, in its own time: what it does now is what it did since. */
  since = 0;
  stretches: Stretch[] = [];
  problem: string | null = null;
  private text: string | null = null;
  private turn = 0;
  private asked = false;
  private over = false;
  constructor(private readonly host: CircuitHost, private readonly tell: () => void) {}

  /** The circuit to run. `again` starts from the moment it is switched on; else it goes on with the changed values. */
  load(text: string, again: boolean): void {
    if (text === this.text && !again) return;
    this.text = text;
    this.problem = null;
    if (again) {
      this.at = 0;
      this.since = 0;
      this.stretches = [];
      if (this.auto) {
        this.asked = true;
        const turn = ++this.turn;
        void (this.host.pace?.(text) ?? Promise.resolve(null)).catch(() => null).then((got) => {
          if (turn !== this.turn || this.over) return;
          this.asked = false;
          this.speed = speedFor(got && got.ok ? got.period : null);
          this.tell();
          this.ask();
        });
        return;
      }
    }
    this.since = this.at;
    // What was worked out ahead with the old values goes; the stretch now shown stays, and the new one follows it.
    this.stretches = this.stretches.filter((s) => s.from <= this.at);
    this.turn++;
    this.asked = false;
    this.ask();
  }
  setSpeed(speed: number, auto = false): void {
    this.auto = auto;
    if (speed === this.speed) return;
    this.speed = speed;
    this.stretches = this.stretches.filter((s) => s.from <= this.at);
    this.turn++;
    this.asked = false;
    this.problem = null;
    this.tell();
    this.ask();
  }
  /** `seconds` went by on the clock. */
  tick(seconds: number): void {
    if (this.paused || this.over) return;
    const end = this.stretches.at(-1)?.to ?? 0;
    // A window that was away comes back to where it was, not to all that would have happened.
    this.at = Math.min(end, this.at + Math.min(seconds, 0.1) * this.speed);
    const first = this.stretches.findIndex((s) => s.to >= this.at - KEPT * 1.05 * this.speed);
    if (first > 0) this.stretches.splice(0, first);
    this.ask();
  }
  stop(): void { this.over = true; this.turn++; }

  private ask(): void {
    if (this.asked || this.over || this.problem || this.text === null || !this.host.run) return;
    const last = this.stretches.at(-1);
    if (last && last.to - this.at > AHEAD * this.speed) return;
    this.asked = true;
    const turn = this.turn;
    void this.host.run(this.text, last?.state ?? null, PIECE * this.speed, SAMPLES).catch((): Failed => ({ ok: false, message: 'The circuit could not be worked out just now.' })).then((got) => {
      if (turn !== this.turn || this.over) return;
      this.asked = false;
      if (got.ok) { this.stretches.push(got); if (this.stretches.length === 1 || got.warnings.length || last?.warnings.length) this.tell(); this.ask(); return; }
      // Too much happens in a stretch of this length: a tenth of the speed shows it.
      if (this.auto && /too fast/.test(got.message) && this.speed > 1e-9) { this.speed = Number((this.speed / 10).toPrecision(1)); this.tell(); this.ask(); return; }
      this.problem = got.message;
      this.tell();
    });
  }

  private now(): { s: Stretch; i: number } | null {
    const s = this.stretches.find((x) => x.to >= this.at) ?? this.stretches.at(-1);
    if (!s) return null;
    return { s, i: Math.max(0, Math.min(s.samples - 1, Math.round(((this.at - s.from) / (s.to - s.from || 1)) * (s.samples - 1)))) };
  }
  volts(net: number): number { const n = this.now(); return n?.s.volts[net]?.[n.i] ?? 0; }
  amps(part: string): number { const n = this.now(); return n?.s.amps[part]?.[n.i] ?? 0; }
  /** How far back what it does now can be read from: the window, but not before the last change. A quarter second at least. */
  window(): number { return Math.min(WINDOW, Math.max(0.25, (this.at - this.since) / this.speed - 0.25)) * this.speed; }
  /** What was, up to now, for the last `seconds` of the circuit's time. */
  past(of: { net: number } | { part: string }, seconds: number): { t: number[]; v: number[] } {
    const t: number[] = [], v: number[] = [];
    for (const s of this.stretches) {
      if (s.to < this.at - seconds) continue;
      const list = 'net' in of ? s.volts[of.net] : s.amps[of.part];
      if (!list) continue;
      const every = s.samples > 1 ? (s.to - s.from) / (s.samples - 1) : 0;
      for (let i = 0; i < list.length; i++) {
        const at = s.from + every * i;
        if (at > this.at || at < this.at - seconds) continue;
        t.push(at); v.push(list[i]!);
      }
    }
    return { t, v };
  }
}

/** What a voltage or current did: between what and what, how often it came round, and how long it was up each time. */
export interface Measure { least: number; most: number; mean: number; period: number | null; on: number | null; /** It is nearly always at one end or the other. */ switches: boolean }
export function measure(t: readonly number[], v: readonly number[]): Measure {
  let least = Infinity, most = -Infinity, sum = 0;
  for (const x of v) { least = Math.min(least, x); most = Math.max(most, x); sum += x; }
  if (!v.length) return { least: 0, most: 0, mean: 0, period: null, on: null, switches: false };
  const span = most - least, low = least + span * 0.3, high = least + span * 0.7, middle = least + span / 2;
  const ups: number[] = [], downs: number[] = [];
  let up: boolean | null = null, ends = 0;
  // Where it went through the middle, told once it is well past it, so a wobble does not count.
  let crossed = t[0] ?? 0;
  for (let i = 0; i < v.length; i++) {
    const x = v[i]!;
    if (x - least < span * 0.1 || most - x < span * 0.1) ends++;
    if (i > 0 && (v[i - 1]! < middle) !== (x < middle)) crossed = t[i - 1]! + (t[i]! - t[i - 1]!) * ((middle - v[i - 1]!) / (x - v[i - 1]! || 1));
    if (x > high && up !== true) { if (up === false) ups.push(crossed); up = true; } else if (x < low && up !== false) { if (up === true) downs.push(crossed); up = false; }
  }
  const moves = span > 1e-9 && span > Math.max(Math.abs(least), Math.abs(most)) * 0.01;
  const period = moves && ups.length >= 2 ? (ups.at(-1)! - ups[0]!) / (ups.length - 1) : null;
  const on = period ? (() => { const long = ups.flatMap((a) => { const d = downs.find((x) => x > a); return d ? [d - a] : []; }); return long.length ? long.reduce((a, b) => a + b, 0) / long.length : null; })() : null;
  return { least, most, mean: sum / v.length, period, on, switches: moves && ends / v.length > 0.85 };
}
/** A voltage or a current that may move, in a few words. */
export function measureWords(m: Measure, unit: string): string {
  const span = m.most - m.least, big = Math.max(Math.abs(m.least), Math.abs(m.most));
  if (span < 0.005 * (unit === 'V' ? 1 : 0.001) || span < big * 0.02) return inWords(Math.abs(m.mean) < (unit === 'V' ? 5e-4 : 5e-8) ? 0 : m.mean, unit, 2);
  // "0 to 5 V": nothing to speak of beside the other end is nothing.
  const least = Math.abs(m.least) < big * 0.02 ? 0 : m.least, most = Math.abs(m.most) < big * 0.02 ? 0 : m.most;
  const [a, b] = [inWords(least, unit, 2), inWords(most, unit, 2)];
  const [na, ua] = a.split(' '), ub = b.split(' ')[1];
  return least === 0 || ua === ub ? `${na} to ${b}` : `${a} to ${b}`;
}
/** "0.54 s", "12 ms". */
export const lastsWords = (seconds: number): string => (seconds >= 0.1 ? `${Number(seconds.toPrecision(2))} s` : inWords(seconds, 's', 2));
/** "0.99 times a second", "1.2 kHz". */
export const oftenWords = (period: number): string => (period > 0.05 ? `${Number((1 / period).toPrecision(2))} times a second` : inWords(1 / period, 'Hz', 3));

/** How brightly something glows for the current through it, 0 to 1. */
export function litOf(p: Part, amps: number): number {
  if (p.kind === 'led') return amps < 2e-5 ? 0 : Math.min(1, Math.sqrt(amps / 0.012));
  if (p.kind !== 'lamp') return 0;
  const watts = numberOf(p, 'watts'), full = watts / numberOf(p, 'value');
  return Math.min(1, Math.max(0, (amps / full) ** 2 - 0.05) / 0.95);
}
export const soundsAt = (p: Part, amps: number): boolean => p.kind === 'buzzer' && amps > 0.002;

/** What the scope shows before a wire was pressed: the one that rises and falls the most smoothly, then the one that goes on and off. */
export function firstTraces(look: Look, c: Pick<Circuit, 'parts'>, of: (net: number) => Measure): string[] {
  const moving = look.nets.map((n, i) => ({ n, m: of(i) })).filter(({ n, m }) => !n.ground && m.most - m.least > 0.05).sort((a, b) => b.m.most - b.m.least - (a.m.most - a.m.least));
  const smooth = moving.find(({ m }) => !m.switches), switching = moving.filter(({ m }) => m.switches);
  // Of several, the one a chip gives out.
  const jumps = switching.find(({ n }) => n.pins.some((p) => /\.(OUT|Y)$/.test(p))) ?? switching[0];
  // Nothing moves: the wire to the first light, if it has one of its own.
  if (!moving.length) return c.parts.filter((p) => ['led', 'lamp', 'buzzer'].includes(p.kind)).flatMap((p) => look.nets.filter((n) => !n.ground && n.pins.some((x) => x.startsWith(`${p.id}.`)) && !c.parts.some((s) => s.kind === 'supply' && n.pins.includes(`${s.id}.+`)))).map((n) => n.name).slice(0, 1);
  const other = moving.filter((x) => x !== smooth && x !== jumps);
  return [smooth, jumps, ...other].flatMap((x) => (x ? [x.n.name] : [])).slice(0, 2);
}
/** What a wire is called: the name it was given, the chip's leg it is on, else the parts it joins. */
export function netWords(n: Net, c: Pick<Circuit, 'parts'>): string {
  const supply = c.parts.find((p) => p.kind === 'supply' && n.pins.includes(`${p.id}.+`));
  if (supply && n.name.includes('.')) return `${supply.id} +`;
  if (n.ground || !n.name.includes('.')) return n.name;
  if (/\.\w{2,}$/.test(n.name) && n.pins.includes(n.name)) return n.name.replace('.', ' ');
  const ids = [...new Set(n.pins.map((p) => p.slice(0, p.indexOf('.'))))];
  return ids.length > 3 ? `${ids.slice(0, 2).join(', ')} and ${ids.length - 2} more` : ids.join(', ');
}
/** What must stay the same for a run to go on where it was: the parts and what joins them. */
export const shapeOf = (c: Circuit): string => JSON.stringify([c.parts.map((p) => [p.id, p.kind]), c.wires.map((w) => [w.from, w.to]), c.parts.filter((p) => p.kind === 'label').map((p) => p.net)]);
