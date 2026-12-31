/**
 * What a running circuit does, in a sentence, and what of it is worth showing and turning (docs/design/circuits.md, The
 * card beside it). Everything said is read off the run itself; what could not be measured yet is not said.
 */
import { numberOf, type Circuit, type Part } from './circuit-format';
import { KEPT, WINDOW, litOf, measure, netWords, soundsAt, type Look, type Measure, type Runner } from './circuit-run';

type Ran = Pick<Runner, 'past' | 'window' | 'at' | 'since' | 'speed'>;
const LIGHTS = new Set(['led', 'lamp']);
/** What a hand or the room changes while it runs. */
const TURNED = new Set(['pot', 'light-sensor', 'temperature-sensor', 'switch', 'button']);
const TIMES = ['', 'once', 'twice', 'three times', 'four times', 'five times', 'six times', 'seven times', 'eight times', 'nine times', 'ten times'];

/** "twice a second", "every 1.5 seconds", "1.4 times a second". */
export function howOften(period: number): string {
  const often = 1 / period, whole = Math.round(often);
  if (often < 0.95) return period >= 90 ? `every ${Number((period / 60).toPrecision(2))} minutes` : `every ${Number(period.toPrecision(2))} seconds`;
  if (whole <= 10 && Math.abs(often - whole) / often < 0.05) return `${TIMES[whole]} a second`;
  return `${(often < 10 ? Number(often.toPrecision(2)) : Number(often.toPrecision(3))).toLocaleString('en-US')} times a second`;
}

/** What went through a part since the last change: over the last moments, and further back for what comes round slowly. */
function through(r: Ran, id: string): Measure {
  const near = r.past({ part: id }, r.window()), now = measure(near.t, near.v);
  if (now.period !== null) return now;
  const all = r.past({ part: id }, Math.min(KEPT * r.speed, Math.max(r.window(), r.at - r.since))), far = measure(all.t, all.v);
  return far.period !== null ? far : now;
}

/** "It blinks twice a second", "2 of 3 lights are on": what someone looking at it would say. Null when there is nothing to go by yet. */
export function doesWords(c: Pick<Circuit, 'parts'>, look: Look, r: Ran): string | null {
  if (r.at - r.since < 0.2 * r.speed && !(r.since > 0)) return null;
  const lights = c.parts.filter((p) => LIGHTS.has(p.kind)).map((p) => {
    const m = through(r, p.id), [most, least] = [litOf(p, m.most), litOf(p, m.least)], now = litOf(p, r.past({ part: p.id }, 0.1 * r.speed).v.at(-1) ?? 0);
    return { p, m, most, least, now, moves: most > 0.05 && most - least > 0.15 };
  });
  const moving = lights.filter((l) => l.moves);
  if (moving.length) {
    const timed = moving.filter((l) => l.m.period !== null), [first] = timed.length ? timed : moving;
    const together = moving.length > 1 && timed.length === moving.length && timed.every((l) => Math.abs(l.m.period! / first!.m.period! - 1) < 0.05);
    const who = lights.length === 1 ? 'It' : together ? moving.length === lights.length ? 'The lights' : `${moving.length} lights` : first!.p.name ?? first!.p.id;
    const they = who.endsWith('lights') ? '' : 's', { period } = first!.m;
    if (period === null) return `${who} change${they}`;
    // Faster than an eye can follow, and no light looks as if it blinks.
    if (period < 1 / 25) return `${who} flicker${they} ${howOften(period)}, too fast to see`;
    return `${who} ${first!.least > 0.1 ? `go${they && 'es'} dim and bright` : `blink${they}`} ${howOften(period)}`;
  }
  const sounds = c.parts.filter((p) => p.kind === 'buzzer').map((p) => ({ p, m: through(r, p.id) })).find(({ p, m }) => soundsAt(p, Math.max(Math.abs(m.most), Math.abs(m.least))));
  if (sounds) return sounds.m.period !== null && sounds.m.period > 0.05 ? `It beeps ${howOften(sounds.m.period)}` : 'It makes a sound';
  if (lights.length) {
    const on = lights.filter((l) => l.now > 0.02);
    if (lights.length === 1) return !on.length ? 'The light is off' : on[0]!.now < 0.3 ? 'The light is on, dimly' : 'The light is on';
    return !on.length ? 'The lights are off' : on.length === lights.length ? (on.length === 2 ? 'Both lights are on' : `All ${on.length} lights are on`) : `${on.length} of ${lights.length} lights ${on.length === 1 ? 'is' : 'are'} on`;
  }
  if (c.parts.some((p) => p.kind === 'buzzer')) return 'It is silent';
  const beats = look.nets.map((n, i) => { const got = r.past({ net: i }, r.window()); return { n, m: measure(got.t, got.v) }; }).filter(({ n, m }) => !n.ground && m.period !== null && m.most - m.least > 0.02).sort((a, b) => b.m.most - b.m.least - (a.m.most - a.m.least))[0];
  return beats ? `It goes up and down ${howOften(beats.m.period!)}` : 'Nothing in it changes';
}

const joins = (look: Look, net: number, id: string) => look.nets[net]!.pins.some((p) => p.startsWith(`${id}.`));
/** The wire that tells the most of a part: the one on it that moves the most, and never ground or what a supply holds still if it has another. */
export function netAt(look: Look, c: Pick<Circuit, 'parts'>, id: string, of: (net: number) => Measure): number | null {
  const supplied = (i: number) => c.parts.some((s) => s.kind === 'supply' && look.nets[i]!.pins.includes(`${s.id}.+`));
  const all = look.nets.map((n, i) => ({ n, i })).filter(({ n, i }) => !n.ground && joins(look, i, id)).map(({ i }) => { const m = of(i); return { i, span: m.most - m.least, held: supplied(i) }; });
  return all.sort((a, b) => Number(a.held) - Number(b.held) || b.span - a.span)[0]?.i ?? null;
}
/** The light, or what sounds, that the card shows the voltage of when nothing is chosen. */
export const shownPart = (c: Pick<Circuit, 'parts'>): Part | undefined => c.parts.find((p) => LIGHTS.has(p.kind)) ?? c.parts.find((p) => p.kind === 'buzzer');
/** "Voltage at the light", "Voltage at U1 OUT". */
export function whereWords(look: Look, c: Pick<Circuit, 'parts'>, net: number): string {
  const there = (kinds: (p: Part) => boolean) => { const all = c.parts.filter(kinds); return all.length === 1 && joins(look, net, all[0]!.id); };
  const name = there((p) => LIGHTS.has(p.kind)) ? 'the light' : there((p) => p.kind === 'buzzer') ? 'the buzzer' : netWords(look.nets[net]!, c);
  return `Voltage at ${name}`;
}

/**
 * The parts whose values make it do what it does, at most two (four, when they are there to be turned by hand): knobs, sensors
 * and switches first; then the resistors and capacitors on the wire that charges and empties, which set how fast it goes
 * round; then what is in line with the light.
 */
export function whatMatters(look: Look, c: Pick<Circuit, 'parts'>, of: (net: number) => Measure): string[] {
  const byHand = c.parts.filter((p) => TURNED.has(p.kind)).slice(0, 4);
  const sets = (kinds: readonly string[], net: number) => c.parts.filter((p) => kinds.includes(p.kind) && joins(look, net, p.id));
  const smooth = look.nets.map((n, i) => ({ n, i, m: of(i) })).filter(({ n, m }) => !n.ground && m.period !== null && !m.switches && m.most - m.least > 0.05).sort((a, b) => b.m.most - b.m.least - (a.m.most - a.m.least));
  const timing = smooth.map(({ i }) => [...sets(['resistor'], i), ...sets(['capacitor', 'electrolytic'], i)]).find((all) => all.some((p) => p.kind === 'resistor') && all.length > 1) ?? [];
  const light = shownPart(c), beside = light ? look.nets.flatMap((n, i) => (!n.ground && joins(look, i, light.id) ? sets(['resistor'], i) : [])) : [];
  const rest = timing.length ? timing : [...beside, ...(light ? [] : c.parts.filter((p) => p.kind === 'resistor'))];
  return [...new Set([...byHand, ...rest].map((p) => p.id))].slice(0, Math.max(2, byHand.length));
}

/** How long the battery lasts, when what it holds is known: "About 6 days on one battery". Null when it is not, or nothing much runs out of it. */
export function batteryWords(c: Pick<Circuit, 'parts'>, r: Ran): string | null {
  const lasts = c.parts.filter((p) => p.kind === 'supply' && numberOf(p, 'holds') > 0).map((p) => {
    const got = r.past({ part: p.id }, r.window()), amps = measure(got.t, got.v).mean;
    return amps > 1e-9 ? (numberOf(p, 'holds') / amps) : Infinity;
  });
  const hours = Math.min(...lasts);
  if (!lasts.length || !Number.isFinite(hours) || r.at - r.since < Math.min(1, WINDOW / 5) * r.speed) return null;
  const say = (n: number, unit: string) => { const x = n < 10 ? Math.max(1, Math.round(n)) : Number(n.toPrecision(2)); return `About ${x} ${unit}${x === 1 ? '' : 's'} on one battery`; };
  if (hours < 1) return say(hours * 60, 'minute');
  if (hours < 48) return say(hours, 'hour');
  if (hours < 24 * 60) return say(hours / 24, 'day');
  // Left alone, a battery runs down by itself in some years: more than that cannot be promised.
  return hours > 24 * 365 * 5 ? 'More than 5 years on one battery' : hours < 24 * 365 * 2 ? say(hours / 24 / 30.4, 'month') : say(hours / 24 / 365, 'year');
}
