import { describe, expect, it } from 'vitest';
import { keyGroups, syncLine } from './ServerSync';

describe('Settings › Sync status line', () => {
  const on = { on: true, folders: ['docs', 'notes'] };
  it('says off, paused, syncing and offline plainly', () => {
    expect(syncLine({ on: false, folders: [] })).toBe('Off');
    expect(syncLine({ ...on, state: 'paused' })).toBe('Paused');
    expect(syncLine({ ...on, state: 'syncing' })).toBe('Syncing…');
    expect(syncLine({ ...on, state: 'offline', retryIn: 30 })).toBe("Can't reach the server. Trying again in 30 s.");
    expect(syncLine({ ...on, state: 'offline', retryIn: 300 })).toBe("Can't reach the server. Trying again in 5 min.");
    expect(syncLine({ ...on, state: 'error', message: 'The server said no.' })).toBe('The server said no.');
  });
  it('says how long ago it last synced', () => {
    const now = 1_000_000_000;
    expect(syncLine({ ...on, state: 'upToDate', lastSync: now - 10_000 }, now)).toBe('Up to date');
    expect(syncLine({ ...on, state: 'upToDate', lastSync: now - 5 * 60_000 }, now)).toBe('Up to date · last synced 5 min ago');
  });
  it('shows the recovery key in its groups', () => {
    expect(keyGroups('ABCD-EFGH-IJKL')).toEqual(['ABCD', 'EFGH', 'IJKL']);
  });
});
