import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SharedPresence } from '@mobius/shared';
import { Room, peopleIn, readPlace, writePlace, PeopleOnCanvas } from './shared-people';

const at = (session: string, place: object, more: Partial<SharedPresence> = {}): SharedPresence => ({ session, name: session, color: '#4fb7a8', path: 'boards/Team/Ideas.json', folder: 'boards/Team', from: 0, to: 0, place: JSON.stringify(place), at: Date.now(), ...more });
const present = vi.fn((..._: unknown[]) => Promise.resolve({ shared: true }));
let hear: (p: SharedPresence) => void = () => undefined;

beforeEach(() => {
  vi.useFakeTimers();
  present.mockClear();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('mobius', { serverSync: { present, onPresence: (f: typeof hear) => { hear = f; return () => { hear = () => undefined; }; } } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const said = () => present.mock.calls.map((c) => [c[0], c[4]]);

describe('a place', () => {
  it('goes there and back, a long choice cut to what is passed on', () => {
    const p = { on: 'p1', ids: ['a', 'b'], cells: [0, 1, 2, 3] as const, at: [10, 20] as const };
    expect(readPlace(writePlace(p))).toEqual(p);
    const long = writePlace({ ids: Array.from({ length: 200 }, (_, i) => `${'é'.repeat(40)}${i}`), at: [1.4, 2.6] });
    expect(new TextEncoder().encode(long).length).toBeLessThanOrEqual(800);
    expect(readPlace(long).at).toEqual([1, 3]);
  });
  it('from another computer is taken only in the right shape', () => {
    for (const bad of [null, undefined, 'x', '3', '[]', '{"at":[1]}', '{"cells":"no","ids":5,"on":7}', '{"at":[1,"2"]}']) expect(readPlace(bad)).toEqual({});
    expect(readPlace('{"ids":["a",3,"b"]}')).toEqual({ ids: ['a', 'b'] });
  });
});

it('shows each person once, in this file, until they go quiet', () => {
  const now = Date.now();
  const heard = [at('Ben', { ids: ['a'] }), at('Ben', { ids: ['b'] }), at('Cy', {}, { path: 'boards/Team/Other.json' }), at('Di', {}, { at: now - 60_000 })];
  expect(peopleIn(heard, 'boards/Team/Ideas.json', now).map((p) => [p.name, p.ids])).toEqual([['Ben', ['b']]]);
});

describe('a room', () => {
  it('sends no pointer while alone, answers who comes, and tells the others when it is left', async () => {
    const room = new Room('boards/Team/Ideas.json');
    room.put({ ids: ['s1'] });
    const leave = room.enter();
    room.move(5, 5);
    await vi.advanceTimersByTimeAsync(1000);
    expect(said()).toEqual([['boards/Team/Ideas.json', '{"ids":["s1"]}']]);
    hear(at('Ben', {}));
    await vi.advanceTimersByTimeAsync(1000);
    expect(said().slice(1)).toEqual([['boards/Team/Ideas.json', '{"ids":["s1"],"at":[5,5]}']]);
    // Hearing them again is no reason to speak: two rooms would never stop.
    hear(at('Ben', { ids: ['x'] }));
    for (let i = 0; i < 50; i++) { room.move(i, i); await vi.advanceTimersByTimeAsync(10); }
    await vi.advanceTimersByTimeAsync(1000);
    expect(said().length).toBeLessThanOrEqual(9);
    expect(said().at(-1)![1]).toContain('[49,49]');
    leave();
    expect(present.mock.calls.at(-1)!.slice(0, 1)).toEqual(['boards/Team']);
    expect(room.people).toEqual([]);
  });
  it('is quiet in a folder that is not shared, but for asking again now and then', async () => {
    present.mockImplementation(() => Promise.resolve({ shared: false }));
    const room = new Room('boards/Mine.json');
    const leave = room.enter();
    await vi.advanceTimersByTimeAsync(500);
    for (const id of ['a', 'b', 'c']) { room.put({ ids: [id] }); await vi.advanceTimersByTimeAsync(500); }
    expect(present).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(present).toHaveBeenCalledTimes(2);
    leave();
    expect(present).toHaveBeenCalledTimes(2);
    present.mockImplementation(() => Promise.resolve({ shared: true }));
  });
  it('keeps someone whose clock is wrong', () => {
    const room = new Room('boards/Team/Ideas.json');
    const leave = room.enter();
    hear(at('Ben', {}, { at: 1 }));
    expect(room.people.map((p) => p.name)).toEqual(['Ben']);
    leave();
  });
});

it('draws only who is on the page shown, and nothing for a thing that is gone', () => {
  const room = new Room('boards/Team/Ideas.json');
  const leave = room.enter();
  const drawn = () => renderToStaticMarkup(<PeopleOnCanvas room={room} zoom={2} on="p1" boxOf={(id) => (id === 'a' ? { x: 1, y: 2, w: 3, h: 4 } : null)} />);
  expect(drawn()).toBe('');
  hear(at('Ben', { on: 'p1', ids: ['a', 'gone'], at: [7, 8] }));
  hear(at('Cy', { on: 'p2', at: [1, 1] }));
  expect(drawn().match(/class="who-box"/g)).toHaveLength(1);
  expect(drawn()).toContain('translate(7px, 8px)');
  expect(drawn()).not.toContain('Cy');
  leave();
});
