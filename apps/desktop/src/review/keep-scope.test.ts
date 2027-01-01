import { beforeEach, describe, expect, it } from 'vitest';
import { appsOf, fileKept, followKept, keepTurn, keptTurns } from './ReviewStrip';

// A window with storage, as the app has (the tests run without one).
beforeEach(() => {
  const store = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
    dispatchEvent: () => true,
  };
  (globalThis as { CustomEvent?: unknown }).CustomEvent ??= class { constructor(public type: string) {} };
});

describe('Keep tells the host, so sync sends what was kept', () => {
  it('names the turn and, for an app\'s own Keep, its folder', () => {
    const calls: unknown[][] = [];
    (window as unknown as { mobius: unknown }).mobius = { changes: { kept: (...a: unknown[]) => { calls.push(a); return Promise.resolve({ ok: true }); } } };
    keepTurn('c1:abc', 'tasks');
    keepTurn('c1:abc');
    expect(calls).toEqual([['c1', 'abc', 'tasks/'], ['c1', 'abc', '']]);
  });
});

describe('Keep on an app bar keeps only that app\'s changes', () => {
  // What is kept stays kept, so each test has a turn of its own.
  let n = 0, turn = '';
  beforeEach(() => { turn = `c2:${++n}`; });
  const files = ['tasks/P2 build.md', 'calendar/Work.ics', 'sheets/Kestrel/Costs.csv'];
  it('Tasks keeps the tasks; the calendar and the sheet are still to be reviewed', () => {
    keepTurn(turn, 'tasks');
    expect(files.map((f) => fileKept(turn, f))).toEqual([true, false, false]);
    expect(keptTurns('tasks')).toContain(turn);
    expect(keptTurns('slides')).not.toContain(turn);
    expect(keptTurns()).not.toContain(turn);
  });
  it('Slides keeping its slides leaves the Docs bar alone', () => {
    keepTurn(turn, 'slides');
    expect(keptTurns('docs')).not.toContain(turn);
    expect(fileKept(turn, 'docs/P2.md')).toBe(false);
  });
  it('keeping the whole turn keeps everything, for every app', () => {
    keepTurn(turn);
    expect(files.every((f) => fileKept(turn, f))).toBe(true);
    expect(keptTurns('docs')).toContain(turn);
  });
  it('a whole-turn Keep names the apps it covers', () => {
    expect(appsOf(files)).toEqual(['Tasks', 'Calendar', 'Sheets']);
  });
});

describe('what was kept comes from the engine', () => {
  it('as Mobius opens, with what an older version left in this window told to it once', async () => {
    const told: unknown[][] = [];
    window.localStorage.setItem('mobius.keptTurns', JSON.stringify(['old:1', 'old:2|tasks']));
    (window as unknown as { mobius: unknown }).mobius = { changes: {
      kept: (...a: unknown[]) => { told.push(a); return Promise.resolve({ ok: true }); },
      keptTurns: () => Promise.resolve({ ok: true, turns: [{ conversation: 'c3', start: '1', kept: ['docs/Work/B.md'] }] }),
    } };
    await followKept();
    expect(told).toEqual([['old', '1', ''], ['old', '2', 'tasks/']]);
    expect(window.localStorage.getItem('mobius.keptTurns')).toBeNull();
    expect([fileKept('old:1', 'docs/A.md'), fileKept('old:2', 'tasks/A.md'), fileKept('old:2', 'docs/A.md')]).toEqual([true, true, false]);
    expect([fileKept('c3:1', 'docs/Work/B.md'), fileKept('c3:1', 'docs/Work/B.md.bak')]).toEqual([true, false]);
  });
  it('and hears what another window keeps', async () => {
    let hear: (k: { conversation: string; start: string; kept: string }) => void = () => undefined;
    const said: unknown[] = [];
    window.dispatchEvent = (e) => { said.push(e.type); return true; };
    (window as unknown as { mobius: unknown }).mobius = { changes: { onKept: (l: typeof hear) => { hear = l; return () => undefined; } } };
    await followKept();
    hear({ conversation: 'c4', start: '1', kept: 'slides/' });
    hear({ conversation: 'c4', start: '1', kept: 'slides/' });
    expect(said).toEqual(['mobius:kept']);
    expect(keptTurns('slides')).toContain('c4:1');
  });
});

import { scopeOf } from './ReviewStrip';
describe('a file belongs to the app that shows it', () => {
  it('by its folder', () => {
    expect(['tasks/P2 build.md', 'docs/P2.md', 'boards/Plan.json', 'drafts/x.txt'].map(scopeOf)).toEqual(['tasks', 'docs', 'board', 'all']);
  });
});
