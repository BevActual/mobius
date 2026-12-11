import { describe, expect, it } from 'vitest';
import type { SharedFolder } from '@mobius/shared';
import { activityLines, keepsVersions, lastChanges, shareChoice, shareOf, whenWords } from './folder-sharing';

const share = (folder: string, role: SharedFolder['role']): SharedFolder => ({ id: `id-${folder}`, folder, name: folder.split('/').pop()!, role, from: role === 'owner' ? '' : 'Ann', server: 'https://sync.example' });
const sharing = { folders: ['docs', 'notes'], shares: [share('docs/Trip', 'owner'), share('notes/Ann', 'edit')] };

describe('Share… on a folder in Files', () => {
  it('offers Share… for a folder inside a synced app folder', () => {
    expect(shareChoice('docs/Plans', sharing)).toEqual({ kind: 'share' });
    expect(shareChoice('notes/Work/Meetings', sharing)).toEqual({ kind: 'share' });
  });

  it('offers Invite People… and People… for a folder this person shares', () => {
    expect(shareChoice('docs/Trip', sharing)).toEqual({ kind: 'manage', share: sharing.shares[0] });
  });

  it('offers nothing for an app folder, an unsynced folder, a folder shared with them, or one inside a shared folder', () => {
    expect(shareChoice('docs', sharing)).toBeNull();
    expect(shareChoice('code/app', sharing)).toBeNull();
    expect(shareChoice('notes/Ann', sharing)).toBeNull();
    expect(shareChoice('docs/Trip/Days', sharing)).toBeNull();
    expect(shareChoice('notes/.hidden', sharing)).toBeNull();
  });
});

describe('version history and activity in a shared folder', () => {
  it('finds the shared folder a path is in, and which files keep versions', () => {
    expect(shareOf('docs/Trip/Days/One.md', sharing.shares)).toBe(sharing.shares[0]);
    expect(shareOf('docs/Trip', sharing.shares)).toBe(sharing.shares[0]);
    expect(shareOf('docs/Tripod/One.md', sharing.shares)).toBeNull();
    expect(keepsVersions('docs/Trip/One.md')).toBe(true);
    expect(keepsVersions('docs/Trip/photo.png')).toBe(false);
    expect(keepsVersions('sheets/Budget/Sheet 1.csv')).toBe(true);
    expect(keepsVersions('calendar/Team.ics')).toBe(true);
    expect(keepsVersions('sheets/Budget/.styles.json')).toBe(false);
  });

  it('reads one person\'s run of changes to a file as one line', () => {
    const at = (min: number) => 1_800_000_000_000 - min * 60_000;
    const lines = activityLines([
      { path: 'docs/Trip/One.md', gone: false, n: 5, at: at(0), by: 'a', name: 'Ann' },
      { path: 'docs/Trip/One.md', gone: false, n: 4, at: at(6), by: 'a', name: 'Ann' },
      { path: 'docs/Trip/One.md', gone: false, n: 3, at: at(12), by: 'a', name: 'Ann' },
      { path: 'docs/Trip/One.md', gone: false, n: 2, at: at(90), by: 'a', name: 'Ann' },
      { path: 'docs/Trip/Two.md', gone: true, n: 1, at: at(95), by: 'y', name: 'You' },
    ]);
    expect(lines).toEqual([
      { path: 'docs/Trip/One.md', name: 'Ann', at: at(0), gone: false, times: 3 },
      { path: 'docs/Trip/One.md', name: 'Ann', at: at(90), gone: false, times: 1 },
      { path: 'docs/Trip/Two.md', name: 'You', at: at(95), gone: true, times: 1 },
    ]);
  });

  it('says when in words', () => {
    const now = new Date(2026, 11, 10, 15, 0).getTime();
    expect(whenWords(new Date(2026, 11, 10, 9, 5).getTime(), now)).toMatch(/^Today, /);
    expect(whenWords(new Date(2026, 11, 9, 23, 50).getTime(), now)).toMatch(/^Yesterday, /);
    expect(whenWords(new Date(2026, 11, 3, 9, 5).getTime(), now)).toMatch(/^Dec 3, /);
    expect(whenWords(new Date(2025, 11, 3, 9, 5).getTime(), now)).toMatch(/2025/);
  });
});

describe('who changed a shared page last', () => {
  it('keeps the newest change to each file that is still there, in any order', () => {
    const a = (path: string, at: number, name: string, gone = false) => ({ path, at, name, gone, n: at, by: name.toLowerCase() });
    const last = lastChanges([a('wiki/Team/Guide.md', 5, 'Ann'), a('wiki/Team/Guide.md', 9, 'You'), a('wiki/Team/Old.md', 8, 'Ann', true), a('wiki/Team/Old.md', 3, 'You'), a('wiki/Team/Back.md', 2, 'Ann', true), a('wiki/Team/Back.md', 4, 'Ben')]);
    expect([...last]).toEqual([['wiki/Team/Guide.md', { name: 'You', at: 9 }], ['wiki/Team/Back.md', { name: 'Ben', at: 4 }]]);
  });
});
