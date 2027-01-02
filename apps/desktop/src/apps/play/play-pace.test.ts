import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// The page a game is drawn in is a file of its own (crates/mobius-play/web/play.js), which begins as soon as it is read: only this part of it is tried.
type Then = (now: number) => void;
const page = readFileSync(new URL('../../../../../crates/mobius-play/web/play.js', import.meta.url), 'utf8');
const paced = new Function(`${/function paced\(native\) \{[\s\S]*?\n\}/.exec(page)![0]}\nreturn paced;`)() as (native: (then: Then) => void) => { ask: (then: Then) => number; leave: (id: number) => void };

/** A screen that shows so many a second, and a game that asks for the next one each time. `busy` makes a tick late by that many. */
function screen() {
  let due: Then[] = [], now = 1000;
  const pace = paced((then) => { due.push(then); }), drawn: number[] = [];
  const draw = (t: number) => { drawn.push(t); pace.ask(draw); };
  pace.ask(draw);
  return { pace, shows: (hz: number, seconds: number, busy = () => 0) => {
    drawn.length = 0;
    for (const end = now + seconds * 1000; now < end;) { now += (1000 / hz) * (1 + busy()); const all = due; due = []; for (const then of all) then(now); }
    return { each: drawn.length / seconds, apart: new Set(drawn.slice(1).map((t, i) => Math.round(t - drawn[i]!))) };
  } };
}

it('draws at most about as many as one sees, each as far from the last as the others', () => {
  for (const [hz, each] of [[30, 30], [60, 60], [120, 120], [144, 144], [165, 165], [240, 120], [360, 120]] as const) {
    const s = screen();
    s.shows(hz, 2);
    const then = s.shows(hz, 4);
    expect(Math.abs(then.each - each), `${hz}`).toBeLessThan(2);
    expect([...then.apart].every((a) => Math.abs(a - 1000 / each) < 1.01), `${hz}`).toBe(true);
  }
});
it('keeps to it while pictures come late, and goes along to another screen', () => {
  const s = screen();
  s.shows(240, 2);
  let n = 0;
  const late = s.shows(240, 10, () => (++n % 8 === 0 ? 0 : 3));
  expect(late.each).toBeLessThan(50);
  expect(s.shows(240, 1).each).toBeLessThan(122);
  s.shows(60, 4);
  expect(Math.round(s.shows(60, 4).each)).toBe(60);
  s.shows(240, 2);
  expect(Math.abs(s.shows(240, 4).each - 120)).toBeLessThan(2);
});
it('draws nothing that was taken back', () => {
  let due: Then[] = [], drew = 0;
  const pace = paced((then) => { due.push(then); });
  pace.leave(pace.ask(() => { drew += 1; }));
  for (let t = 1; t < 5; t++) { const all = due; due = []; for (const then of all) then(t * 16); }
  expect(drew).toBe(0);
  expect(due).toHaveLength(0);
});
