import { afterEach, describe, expect, it, vi } from 'vitest';
import { engineOf, restoreFromOtherEngine, restoreIfEmpty, saveViewStateNow, snapshot } from './view-state-carry';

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
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Chrome/141.0 Safari/537.36 Edg/141.0' });
    const first = saveViewStateNow();
    // Asked again while the first write is still going: it waits for that write too.
    await saveViewStateNow();
    expect(done).toBe(1);
    await first;
    expect(save).toHaveBeenCalledWith({ 'mobius.work.tabs': '[1]', __engine: 'webview2' });
    await saveViewStateNow();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('switching back to an engine brings the other engine\'s newer tabs, and its own copy changes nothing', () => {
    expect(engineOf('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/141.0 Safari/537.36 Edg/141.0')).toBe('webview2');
    expect(engineOf('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/141.0 Safari/537.36')).toBe('chromium');
    const old = memory({ 'mobius.work.tabs': '[old]', 'mobius.gone': 'x', other: 'kept' });
    expect(restoreFromOtherEngine(old, { 'mobius.work.tabs': '[new]', __engine: 'chromium' }, 'webview2')).toBe(true);
    expect(old.getItem('mobius.work.tabs')).toBe('[new]');
    expect(old.getItem('mobius.gone')).toBeNull();
    expect(old.getItem('other')).toBe('kept');
    expect(old.getItem('__engine')).toBeNull();
    const same = memory({ 'mobius.work.tabs': '[mine]' });
    expect(restoreFromOtherEngine(same, { 'mobius.work.tabs': '[copy]', __engine: 'webview2' }, 'webview2')).toBe(false);
    expect(same.getItem('mobius.work.tabs')).toBe('[mine]');
    expect(restoreFromOtherEngine(same, { 'mobius.work.tabs': '[copy]' }, 'webview2')).toBe(false);
  });
});
