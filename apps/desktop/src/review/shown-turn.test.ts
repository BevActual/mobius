import { afterEach, expect, it, vi } from 'vitest';
import { fileKept } from './ReviewStrip';
import { keepShown, turnRead, turnShown } from './shown-turn';

afterEach(() => { vi.unstubAllGlobals(); });

it('keeps the turn whose changes were shown, not one that began since', async () => {
  const lastTurn = vi.fn(async () => ({ checkpoint: 'second', files: [] }));
  vi.stubGlobal('window', Object.assign(new EventTarget(), { mobius: { changes: { lastTurn } } }));
  turnRead('chat', 'first', ['databases/Data.works.json', 'notes/Notes/Plan.md']);
  // The next turn runs, and has changed a note so far: only Notes shows that one.
  turnRead('chat', 'second', ['notes/Notes/Plan.md']);
  expect(await turnShown('chat', 'database')).toBe('chat:first');
  expect(await turnShown('chat', 'notes')).toBe('chat:second');
  expect(lastTurn).not.toHaveBeenCalled();
  // One never read here is asked for.
  expect(await turnShown('other', 'database')).toBe('other:second');
});

it('Keep on one page keeps it and what is beside it, and leaves the turn’s other pages waiting', async () => {
  vi.stubGlobal('window', new EventTarget());
  turnRead('two', 'now', ['docs/Work/Plan.md', 'docs/Work/Plan files/a.png', 'docs/Work/.comments/Plan.json', 'docs/Work/Plan B.md', 'docs/Work/Plan B files/b.png', 'notes/Home/Plan.md']);
  await keepShown('two', 'docs/Work/Plan.md');
  const waits = (files: string[]) => files.filter((f) => !fileKept('two:now', f));
  expect(waits(['docs/Work/Plan.md', 'docs/Work/Plan files/a.png', 'docs/Work/.comments/Plan.json'])).toEqual([]);
  expect(waits(['docs/Work/Plan B.md', 'docs/Work/Plan B files/b.png', 'notes/Home/Plan.md'])).toHaveLength(3);
  // A film is its folder; a sheet goes with what its workbook keeps for all its sheets, and not with the next sheet.
  turnRead('film', 'now', ['video/Trip/cut.json', 'video/Trip/media/a.mp4', 'video/Other/cut.json']);
  await keepShown('film', 'video/Trip/cut.json');
  expect(['video/Trip/media/a.mp4', 'video/Other/cut.json'].map((f) => fileKept('film:now', f))).toEqual([true, false]);
  turnRead('book', 'now', ['sheets/P2/Costs.csv', 'sheets/P2/.charts.json', 'sheets/P2/Time.csv', 'sheets/P2/.comments/Time.json']);
  await keepShown('book', 'sheets/P2/Costs.csv', (f) => /^sheets\/P2\/\.[^/]+$/.test(f));
  expect(['sheets/P2/Costs.csv', 'sheets/P2/.charts.json', 'sheets/P2/Time.csv'].map((f) => fileKept('book:now', f))).toEqual([true, true, false]);
});
