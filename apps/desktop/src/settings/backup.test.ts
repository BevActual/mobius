import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES } from '@mobius/shared';
import { APP_SETTINGS, type AppOption } from './app-settings';
import { BACKUP_FORMAT, applyOptions, backupName, makeBackup, readBackup, resetOptions, resetPreferences } from './backup';

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  (globalThis as unknown as { window: unknown }).window = { localStorage: storage, dispatchEvent: () => true };
  (globalThis as unknown as { CustomEvent: unknown }).CustomEvent = class { constructor(public type: string, public init?: unknown) {} };
});
afterEach(() => { delete (globalThis as { window?: unknown }).window; });

const firstSwitch = (): [string, AppOption & { kind: 'switch' }] => {
  for (const [app, s] of Object.entries(APP_SETTINGS)) for (const o of s?.options ?? []) if (o.kind === 'switch') return [app, o];
  throw new Error('no switch option');
};

describe('settings backups', () => {
  it('holds the preferences and every app option, and a backup read back puts them in place', () => {
    const [app, option] = firstSwitch();
    option.set(!option.get());
    const was = option.get();
    const backup = makeBackup({ ...DEFAULT_PREFERENCES, muteSounds: true, quietFrom: '22:00' }, new Date(2026, 11, 18));
    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.apps[app]?.[option.id]).toBe(was);
    option.reset?.();
    expect(option.get()).not.toBe(was);
    const read = readBackup(JSON.stringify(backup));
    if ('error' in read) throw new Error(read.error);
    expect(read.preferences).toMatchObject({ muteSounds: true, quietFrom: '22:00' });
    expect(read.skipped).toBe(0);
    applyOptions(read);
    expect(option.get()).toBe(was);
    expect(backupName(new Date(2026, 0, 5))).toBe('Mobius settings 2026-01-05');
  });

  it('keeps only what it recognizes: unknown or invalid values are counted and left out', () => {
    const [app, option] = firstSwitch();
    const read = readBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, preferences: { muteSounds: 'yes', keepAwake: true, notASetting: 1 }, apps: { [app]: { [option.id]: 'on', nope: true }, nowhere: { x: 1 } } }));
    if ('error' in read) throw new Error(read.error);
    expect(read.preferences).toEqual({ stayAwake: 'always' });
    expect(read.options).toEqual([]);
    expect(read.skipped).toBe(5);
  });

  it('refuses files that are not a backup, or that come from a newer Mobius', () => {
    expect(readBackup('not json')).toEqual({ error: expect.stringContaining('not a Mobius settings backup') });
    expect(readBackup(JSON.stringify({ format: 'other' }))).toEqual({ error: expect.stringContaining('not a Mobius settings backup') });
    expect(readBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 99 }))).toEqual({ error: expect.stringContaining('newer Mobius') });
  });

  it('resets settings but keeps what is the person\'s own: installed apps and mail signatures', () => {
    const reset = resetPreferences();
    expect(reset.muteSounds).toBe(DEFAULT_PREFERENCES.muteSounds);
    expect('installedApps' in reset).toBe(false);
    expect('mailSignatures' in reset).toBe(false);
    const all = Object.values(APP_SETTINGS).flatMap((a) => a?.options ?? []);
    expect(all.every((o) => typeof o.reset === 'function')).toBe(true);
    resetOptions();
    const fresh = all.map((o) => o.get());
    const [, option] = firstSwitch();
    option.set(!option.get());
    resetOptions();
    expect(all.map((o) => o.get())).toEqual(fresh);
  });
});
