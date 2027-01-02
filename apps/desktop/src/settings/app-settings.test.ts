import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APP_SETTINGS, appSettings, count, line, part } from './app-settings';
import { UNDO_SEND_KEY, undoSendMs } from '../apps/mail/mail-prefs';
import { readExportSettings } from '../apps/photo/photo-view';

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  (globalThis as unknown as { window: unknown }).window = { localStorage: storage, dispatchEvent: () => true };
  (globalThis as unknown as { CustomEvent: unknown }).CustomEvent = class { constructor(public type: string, public init?: unknown) {} };
});
afterEach(() => { delete (globalThis as { window?: unknown }).window; });

describe("apps' own options", () => {
  it('reads one field of a JSON setting the way the app does, and keeps the other fields when it changes', () => {
    const format = part('mobius.photos.export', readExportSettings, 'format', [{ value: 'same', label: 'Same as the photo' }, { value: 'jpg', label: 'JPEG' }, { value: 'png', label: 'PNG' }], 'f', { label: 'Export as', description: '' });
    expect(format.get()).toBe('same');
    kept.set('mobius.photos.export', JSON.stringify({ format: 'jpg', quality: 80, watermark: '© Andrew' }));
    format.set('png');
    const now = JSON.parse(kept.get('mobius.photos.export')!);
    expect(now).toMatchObject({ format: 'png', quality: 80, watermark: '© Andrew' });
    format.set('gif');
    expect(JSON.parse(kept.get('mobius.photos.export')!).format).toBe('png');
    kept.set('mobius.photos.export', 'not json');
    expect(format.get()).toBe('same');
  });

  it('gives Photo, Music, Sheets, Docs (with its PDFs and page layouts) and CAD options whose kept value is one of their choices', () => {
    for (const app of ['photo', 'studio', 'sheets', 'docs', 'cad'] as const) {
      const options = APP_SETTINGS[app]!.options;
      expect(options.length).toBeGreaterThan(0);
      expect(new Set(options.map((o) => o.id)).size).toBe(options.length);
      for (const o of options) if (o.kind === 'choice') expect(o.choices.map((c) => c.id)).toContain(o.get());
    }
    expect(APP_SETTINGS.studio!.options.find((o) => o.id === 'count-in')!.get()).toBe(true);
  });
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
    kept.set('k', 'lots');
    expect(n.get()).toBe(5);
    kept.set('k', '2');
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
    expect(kept.get(UNDO_SEND_KEY)).toBe('20');
    expect(undoSendMs()).toBe(20000);
    kept.set(UNDO_SEND_KEY, '600');
    expect(undoSendMs()).toBe(5000);
  });
});
