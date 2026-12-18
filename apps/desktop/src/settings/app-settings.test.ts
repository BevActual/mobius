import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APP_SETTINGS, part } from './app-settings';
import { readExportSettings } from '../photo-view';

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
    const format = part('mobius.photos.export', readExportSettings, 'format', [{ value: 'jpg', label: 'JPEG' }, { value: 'png', label: 'PNG' }], 'f', { label: 'Export as', description: '' });
    expect(format.get()).toBe('jpg');
    kept.set('mobius.photos.export', JSON.stringify({ format: 'jpg', quality: 80, watermark: '© Andrew' }));
    format.set('png');
    const now = JSON.parse(kept.get('mobius.photos.export')!);
    expect(now).toMatchObject({ format: 'png', quality: 80, watermark: '© Andrew' });
    format.set('gif');
    expect(JSON.parse(kept.get('mobius.photos.export')!).format).toBe('png');
    kept.set('mobius.photos.export', 'not json');
    expect(format.get()).toBe('jpg');
  });

  it('gives Photo, Music, Sheets, PDF, Publish and CAD options whose kept value is one of their choices', () => {
    for (const app of ['photo', 'studio', 'sheets', 'pdf', 'publish', 'cad'] as const) {
      const options = APP_SETTINGS[app]!.options;
      expect(options.length).toBeGreaterThan(0);
      expect(new Set(options.map((o) => o.id)).size).toBe(options.length);
      for (const o of options) if (o.kind === 'choice') expect(o.choices.map((c) => c.id)).toContain(o.get());
    }
    expect(APP_SETTINGS.studio!.options.find((o) => o.id === 'count-in')!.get()).toBe(true);
  });
});
