import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOT_DISCARDED, discardFiles } from './discard-file';

const win = new EventTarget() as EventTarget & { mobius?: unknown };
vi.stubGlobal('window', win);
const said: string[] = [];
const hear = (e: Event) => said.push((e as CustomEvent<string>).detail);
const withChanges = (undoFiles: () => Promise<unknown>) => { win.mobius = { changes: { undoFiles } }; win.addEventListener(NOT_DISCARDED, hear); };
afterEach(() => { win.removeEventListener(NOT_DISCARDED, hear); said.length = 0; });

describe('Discard', () => {
  it('says nothing when the file went back', async () => {
    withChanges(vi.fn().mockResolvedValue({ ok: true }));
    expect(await discardFiles('c', ['design/Logo.json'])).toBe(true);
    expect(said).toEqual([]);
  });
  it('says which stayed because they were changed again since', async () => {
    withChanges(vi.fn().mockResolvedValue({ ok: true, kept: ['design/Logo.json'] }));
    expect(await discardFiles('c', ['design/Logo.json'])).toBe(false);
    expect(said.at(-1)).toBe('Not discarded. This changed again after that turn. Putting it back would lose those changes too.');
    expect(await discardFiles('c', ['design/Logo.json', 'design/Card.json', 'design/Sign.json'])).toBe(false);
    expect(said.at(-1)).toBe('1 of 3 files changed again after that turn, so it stays as it is. The rest went back.');
  });
  it('says that a renamed file stays because its old name is taken', async () => {
    const why = '“Trip R” keeps its new name, because something else is called “Trip” now.';
    withChanges(vi.fn().mockResolvedValue({ ok: true, kept: ['notes/Work/Trip.md', 'notes/Work/Trip R.md'], said: why }));
    expect(await discardFiles('c', ['notes/Work/Trip R.md'])).toBe(false);
    expect(said.at(-1)).toBe(`Not discarded. ${why}`);
  });
  it('says why when the file stays as it is, refused or failed', async () => {
    withChanges(vi.fn().mockResolvedValue({ ok: false, error: 'This changed again after that turn.' }));
    expect(await discardFiles('c', ['design/Logo.json'])).toBe(false);
    withChanges(vi.fn().mockRejectedValue(new Error('gone')));
    expect(await discardFiles('c', ['design/Logo.json'])).toBe(false);
    expect(said).toContain('Not discarded. This changed again after that turn.');
    expect(said.at(-1)).toBe('Not discarded. That could not be undone.');
  });
});
