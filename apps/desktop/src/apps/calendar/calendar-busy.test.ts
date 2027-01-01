import { describe, expect, it } from 'vitest';
import { busyBetween, busyNames, freeStarts, teamInvited } from './calendar-busy';

const people = [
  { id: 'a', name: 'Ann Lee', email: 'ann@example.com', role: 'admin' as const },
  { id: 'b', name: 'Ben Okafor', email: 'Ben@Example.com', role: 'member' as const },
  { id: 'c', name: 'Ada Wu', email: 'ada@example.com', role: 'member' as const },
];
const h = (n: number) => n * 3600_000;

describe('free/busy', () => {
  it('takes this person and the team people invited by address, in any case', () => {
    expect(teamInvited({ people, me: 'a' }, ['ben@example.com', 'someone@else.org']).map((p) => p.id)).toEqual(['a', 'b']);
    expect(teamInvited({ people, me: 'a' }, []).map((p) => p.id)).toEqual(['a']);
  });
  it('counts a clash only where times overlap, not where they touch', () => {
    const busy = [{ start: h(10), end: h(11) }];
    expect(busyBetween(busy, h(11), h(12))).toBe(false);
    expect(busyBetween(busy, h(10.5), h(11.5))).toBe(true);
    expect(busyBetween(busy, h(9), h(10))).toBe(false);
  });
  it('offers only the starts where everyone is free for the whole length', () => {
    const all = [{ account: 'a', busy: [{ start: h(9), end: h(10) }] }, { account: 'b', busy: [{ start: h(11), end: h(12) }] }];
    expect(freeStarts(all, h(9), h(13), h(1)).map((t) => t / 3600_000)).toEqual([10, 12]);
    expect(freeStarts(all, h(9), h(13), h(0.5)).map((t) => t / 3600_000)).toEqual([10, 10.5, 12, 12.5]);
  });
  it('names who is busy, the person as You', () => {
    const all = [{ account: 'a', busy: [{ start: h(9), end: h(10) }] }, { account: 'c', busy: [{ start: h(9.5), end: h(10.5) }] }];
    expect(busyNames(people, all, h(9), h(10), 'a')).toEqual(['You', 'Ada Wu']);
  });
});
