import { beforeEach, describe, expect, it } from 'vitest';
import { appSettings, count, line } from './app-settings';
import { UNDO_SEND_KEY, undoSendMs } from '../mail-prefs';

// A window with storage, as the app has (the tests run without one).
let store: Map<string, string>;
beforeEach(() => {
  store = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) },
    dispatchEvent: () => true,
  };
  (globalThis as { CustomEvent?: unknown }).CustomEvent ??= class { constructor(public type: string) {} };
});

describe('number and text options', () => {
  it('a number is kept within its range and anything else reads as the first value', () => {
    const n = count('k', { min: 5, max: 30, unit: 'seconds' }, 5, 'n', { label: 'N', description: '' });
    expect(n.get()).toBe(5);
    n.set(12.4);
    expect(n.get()).toBe(12);
    n.set(99);
    expect(n.get()).toBe(30);
    n.set(Number.NaN);
    expect(n.get()).toBe(30);
    store.set('k', 'lots');
    expect(n.get()).toBe(5);
    store.set('k', '2');
    expect(n.get()).toBe(5);
  });

  it('a line of text is trimmed, cut to length and has no control characters', () => {
    const t = line('t', 5, 'x', 't', { label: 'T', description: '' });
    expect(t.get()).toBe('x');
    t.set('  ab\ncdefg  ');
    expect(t.get()).toBe('abcde');
    t.set('');
    expect(t.get()).toBe('');
  });
});

describe('Mail undo send', () => {
  it('is set in Settings and read by Mail, 5 seconds until changed', () => {
    expect(undoSendMs()).toBe(5000);
    const option = appSettings('mail').options.find((o) => o.id === 'undo-send');
    expect(option?.kind).toBe('number');
    if (option?.kind === 'number') option.set(20);
    expect(store.get(UNDO_SEND_KEY)).toBe('20');
    expect(undoSendMs()).toBe(20000);
    store.set(UNDO_SEND_KEY, '600');
    expect(undoSendMs()).toBe(5000);
  });
});
