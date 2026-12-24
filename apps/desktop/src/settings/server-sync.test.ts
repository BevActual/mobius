import { describe, expect, it } from 'vitest';
import { codeLeft, foldersLine, keyGroups, syncLine } from './ServerSync';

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
  it('says how long a pairing code still works', () => {
    const now = 1_000_000_000;
    expect(codeLeft(now + 10 * 60_000, now)).toBe('Works once, for 10 more minutes.');
    expect(codeLeft(now + 30_000, now)).toBe('Works once, for 1 more minute.');
    expect(codeLeft(now - 1, now)).toBe('This code has stopped working. Show a new one.');
  });
  it('names the synced folders', () => {
    expect(foldersLine(['docs', 'notes'])).toBe('Docs and Notes');
    expect(foldersLine(['boards', 'cad', 'docs'])).toBe("Every app's files, except Code");
  });
});

describe('Settings › Sync shared folders', () => {
  it('says what a shared folder is to you', async () => {
    const { shareLine, memberLine, shareable } = await import('./ServerSync');
    expect(shareLine({ role: 'owner', from: '' })).toBe('You share it');
    expect(shareLine({ role: 'edit', from: 'Ann' })).toBe('Shared by Ann · can edit');
    expect(shareLine({ role: 'read', from: '' })).toBe('Shared with you · view only');
    expect(memberLine({ id: 'ab', role: 'read' }, 2)).toBe('Person 2 · view only');
    expect(memberLine({ id: 'ab', role: 'edit', name: 'Ben' }, 2)).toBe('Ben · can edit');
    expect(memberLine({ id: 'ab', role: 'edit', name: '  ' }, 3)).toBe('Person 3 · can edit');
    const folders = ['docs', 'photos'];
    expect(shareable('docs/Trip', folders) && shareable('/photos/2026/Summer/', folders)).toBe(true);
    expect(shareable('docs', folders) || shareable('code/x', folders) || shareable('docs/../x', folders) || shareable('docs/.git', folders)).toBe(false);
  });
});

describe('Settings › Sync team', () => {
  it('names people in a team, and you among them', async () => {
    const { personLine } = await import('./ServerSync');
    expect(personLine({ id: 'a', name: 'Ann', email: 'ann@example.com', role: 'admin' }, 'a')).toBe('Ann (you) · admin');
    expect(personLine({ id: 'b', name: ' ', email: 'ben@example.com', role: 'member' }, 'a')).toBe('ben@example.com · member');
  });
});

describe('Settings › Sync sharing with your team', () => {
  it('offers everyone in the team but you', async () => {
    const { shareablePeople } = await import('./ServerSync');
    const people = [{ id: 'a', name: 'Ann', email: 'a@x.co', role: 'admin' as const }, { id: 'b', name: 'Ben', email: 'b@x.co', role: 'member' as const, public: 'ab' }];
    expect(shareablePeople(people, 'a').map((p) => p.id)).toEqual(['b']);
  });
});

describe('Settings › Sync groups', () => {
  it('says who is in a group', async () => {
    const { groupLine } = await import('./ServerSync');
    const people = ['Ann', 'Ben', 'Cy', 'Dee', 'Eve'].map((n) => ({ id: n.toLowerCase(), name: n, email: `${n}@x.co`, role: 'member' as const }));
    expect(groupLine({ id: 'g', name: 'F', members: [] }, people)).toBe('Nobody yet');
    expect(groupLine({ id: 'g', name: 'F', members: ['ann', 'zed'] }, people)).toBe('Ann, Someone');
    expect(groupLine({ id: 'g', name: 'F', members: ['ann', 'ben', 'cy', 'dee', 'eve'] }, people)).toBe('Ann, Ben, Cy and 2 more');
  });
});

describe('Settings › Your computers', () => {
  const home = { first: false, me: 'Laptop', name: 'Studio PC', computers: [], waiting: 0, over: null };
  const on = { on: true, folders: ['docs'] };
  it('says how it is going, and what waits while the first computer is away', async () => {
    const { homeLine } = await import('./YourComputers');
    expect(homeLine({ ...on, state: 'upToDate', home })).toBe('Up to date');
    expect(homeLine({ ...on, state: 'offline', retryIn: 60, home })).toBe("Studio PC can't be reached.");
    expect(homeLine({ ...on, state: 'offline', home: { ...home, waiting: 1 } })).toBe("Studio PC can't be reached. 1 change waits here and goes when it is back.");
    expect(homeLine({ ...on, state: 'offline', home: { ...home, waiting: 3 } })).toBe("Studio PC can't be reached. 3 changes wait here and go when it is back.");
    expect(homeLine({ ...on, state: 'error', message: 'x', home: { ...home, over: 'removed' } })).toBe('Studio PC took this computer off its list.');
    expect(homeLine({ ...on, state: 'error', message: 'x', home: { ...home, over: 'ended' } })).toBe('This was turned off on Studio PC.');
  });
  it('says when a computer was last here', async () => {
    const { seenLine, wholeCode } = await import('./YourComputers');
    const now = 1_800_000_000_000;
    expect(seenLine({ here: true, seen: 0 }, now)).toBe('Connected');
    expect(seenLine({ here: false, seen: now - 1000 }, now)).toBe('Last here 1 minute ago');
    expect(seenLine({ here: false, seen: now - 3 * 3_600_000 }, now)).toBe('Last here 3 hours ago');
    expect(wholeCode('abcd efgh jklm npqr') && wholeCode('ABCD-EFGH-JKLM-NPQR')).toBe(true);
    expect(wholeCode('ABCD-EFGH-JKLM')).toBe(false);
  });
});
