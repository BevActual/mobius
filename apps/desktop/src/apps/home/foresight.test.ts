import { describe, expect, it } from 'vitest';
import { asPage, asPlain, discard, edited, EMPTY, kept, leave, leftOut, putBack, readState, reasons, room, unleave, type ForesightState, type Ready } from './foresight';

const NOW = new Date(2026, 11, 23, 9);
const thing = (id: string, over: Partial<Ready> = {}): Ready => ({ id, key: id, kind: 'rose', about: 'veltro', aboutLabel: 'Veltro', title: 'Note', why: 'It went up', until: NOW.getTime() + 1e9, ref: {}, source: '', from: 'From your payments', work: { type: 'mail', to: '', cc: '', subject: 'x', replyTo: null, body: 'Hello there' }, written: 'Hello there', at: 1, ...over });
const holding = (...ready: Ready[]): ForesightState => ({ ...EMPTY, ready });

describe('what Foresight holds', () => {
  it('shows no more than the day’s number, counting what is still on the Desk', () => {
    expect(room(EMPTY, 3, NOW)).toBe(3);
    expect(room({ ...EMPTY, made: { day: '2026-12-23', count: 2 } }, 3, NOW)).toBe(1);
    expect(room({ ...EMPTY, made: { day: '2026-12-22', count: 3 } }, 3, NOW)).toBe(3);
    expect(room({ ...holding(thing('a'), thing('b')), made: { day: '2026-12-22', count: 3 } }, 3, NOW)).toBe(1);
  });

  it('brings back the person’s own words when a discard is undone, in the same place', () => {
    const s = edited(holding(thing('a'), thing('b'), thing('c')), 'b', 'My own words');
    const mine = s.ready[1]!;
    const { state } = discard(s, 'b', 5);
    expect(state.ready.map((r) => r.id)).toEqual(['a', 'c']);
    const back = putBack(state, mine, 1, null);
    expect(back.ready.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(back.ready[1]!.work.body).toBe('My own words');
    expect(back.discards).toEqual([]);
  });

  it('leaves out a kind after three discards in a row, and only the one thing when all three were about it', () => {
    let s = holding(thing('a', { about: 'x' }), thing('b', { about: 'y' }), thing('c', { about: 'z' }), thing('d', { kind: 'twice' }));
    s = discard(s, 'a', 1).state;
    s = discard(s, 'b', 2).state;
    const { state, learned } = discard(s, 'c', 3);
    expect(learned).toMatchObject({ by: 'kind', kind: 'rose', label: 'Price rises' });
    expect(leftOut(state.leaves, { kind: 'rose', about: 'new' })).toBe(true);
    expect(leftOut(state.leaves, { kind: 'twice', about: 'new' })).toBe(false);
    let one = holding(thing('a'), thing('b'), thing('c'));
    one = discard(discard(one, 'a', 1).state, 'b', 2).state;
    const about = discard(one, 'c', 3);
    expect(about.learned).toMatchObject({ by: 'about', about: 'veltro', label: 'Price rises: Veltro' });
    expect(leftOut(about.state.leaves, { kind: 'rose', about: 'other' })).toBe(false);
  });

  it('starts counting again once one of the kind is kept', () => {
    let s = holding(thing('a'), thing('b'), thing('k'), thing('c'));
    s = discard(discard(s, 'a', 1).state, 'b', 2).state;
    s = kept(s, s.ready.find((r) => r.id === 'k')!, 3);
    expect(discard(s, 'c', 4).learned).toBeNull();
  });

  it('takes away what else is ready of a kind it is told to leave out, and Undo brings all of it back', () => {
    const s = holding(thing('a'), thing('b', { kind: 'twice' }), thing('c', { kind: 'brief' }));
    const after = discard(s, 'a', 1).state, anything = reasons(thing('a'), 2)[1]!;
    expect(anything.label).toBe('Anything from Finance');
    const less = leave(after, anything);
    expect(less.ready.map((r) => r.id)).toEqual(['c']);
    const back = putBack(less, s.ready[0]!, 0, anything, [s.ready[1]!]);
    expect(back.ready.map((r) => r.id).sort()).toEqual(['a', 'b', 'c']);
    expect(back.leaves).toEqual([]);
    expect(unleave(less, anything).leaves).toEqual([]);
  });

  it('remembers how the person writes only when they changed something', () => {
    const s = holding(thing('a'));
    expect(kept(s, s.ready[0]!, 1).rewrites).toEqual([]);
    const changed = edited(s, 'a', 'Hiya');
    expect(kept(changed, changed.ready[0]!, 1).rewrites).toEqual([{ was: 'Hello there', now: 'Hiya', at: 1 }]);
  });

  it('reads back what it kept, and nothing that is broken', () => {
    const s = holding(thing('a'));
    expect(readState(JSON.stringify(s))).toEqual(s);
    expect(readState('{')).toEqual(EMPTY);
    expect(readState(JSON.stringify({ ready: [{ id: 'x' }, null], looked: [1, 'a'], leaves: 'no' }))).toEqual({ ...EMPTY, looked: ['a'] });
  });

  it('shows a brief as plain words and keeps it as a page with headings', () => {
    const plain = asPlain('## Where it stands:\n\n* **Packs** are late\n* Sled is `booked`\n\n## To settle\n- Dates');
    expect(plain).toBe('Where it stands\n\n- Packs are late\n- Sled is booked\n\nTo settle\n- Dates');
    expect(asPage(plain)).toBe('## Where it stands\n\n- Packs are late\n- Sled is booked\n\n## To settle\n\n- Dates');
    expect(asPage('A sentence stays as it is.\n- one')).toBe('A sentence stays as it is.\n- one');
  });
});
