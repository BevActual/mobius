import { describe, expect, it } from 'vitest';
import type { SharedFolder } from '@mobius/shared';
import { shareChoice } from './folder-sharing';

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
