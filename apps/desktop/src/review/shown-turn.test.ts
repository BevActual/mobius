import { afterEach, expect, it, vi } from 'vitest';
import { turnRead, turnShown } from './shown-turn';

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
