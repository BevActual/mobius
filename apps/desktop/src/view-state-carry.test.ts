import { afterEach, describe, expect, it, vi } from 'vitest';
import { restoreIfEmpty, saveViewStateNow, snapshot } from './view-state-carry';

function memory(start: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(start));
  return {
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => map.clear(),
  };
}

describe('view state carried to another web engine', () => {
  it('copies only Mobius keys, including other profiles filed away', () => {
    const storage = memory({ 'mobius.tabs': '[1]', 'mobius@work': '{}', 'other': 'x' });
    expect(snapshot(storage)).toEqual({ 'mobius.tabs': '[1]', 'mobius@work': '{}' });
  });

  it('brings a copy back only into storage that has none of its own', () => {
    const empty = memory({ unrelated: '1' });
    expect(restoreIfEmpty(empty, { 'mobius.tabs': '[1,2]', 'evil': 'no' })).toBe(true);
    expect(empty.getItem('mobius.tabs')).toBe('[1,2]');
    expect(empty.getItem('evil')).toBeNull();
    const used = memory({ 'mobius.tabs': '[3]' });
    expect(restoreIfEmpty(used, { 'mobius.tabs': '[1,2]' })).toBe(false);
    expect(used.getItem('mobius.tabs')).toBe('[3]');
    expect(restoreIfEmpty(memory(), null)).toBe(false);
  });

  afterEach(() => { vi.unstubAllGlobals(); });

  it('quitting can wait for the copy to be written, and an unchanged state is not written twice', async () => {
    let done = 0;
    const save = vi.fn(async () => { await new Promise((r) => setTimeout(r, 5)); done++; });
    vi.stubGlobal('window', { mobius: { uiState: { save, load: async () => null } }, localStorage: memory({ 'mobius.work.tabs': '[1]' }) });
    await saveViewStateNow();
    expect(done).toBe(1);
    expect(save).toHaveBeenCalledWith({ 'mobius.work.tabs': '[1]' });
    await saveViewStateNow();
    expect(save).toHaveBeenCalledTimes(1);
  });
});
