import { useCallback, useEffect, useState } from 'react';
import type { SharedFolder } from '@mobius/shared';
import { InviteDialog, PeopleDialog, shareable } from './settings/ServerSync';
import type { MenuEntry } from './ui';

/** What Files needs to offer sharing on a folder: the synced app folders and the folders already shared. */
export interface Sharing { folders: string[]; shares: SharedFolder[] }

type Open = { invite: SharedFolder } | { people: SharedFolder } | null;

/**
 * What a folder's menu offers: `share` for a folder that can be shared, `manage` (Invite People…, People…) for one
 * this person shares already, nothing otherwise (a folder shared with them, one inside a shared folder, an app's
 * own folder, or anything outside the synced folders).
 */
export function shareChoice(folder: string, sharing: Sharing): { kind: 'share' } | { kind: 'manage'; share: SharedFolder } | null {
  const shared = sharing.shares.find((s) => s.folder === folder);
  if (shared) return shared.role === 'owner' ? { kind: 'manage', share: shared } : null;
  if (sharing.shares.some((s) => folder.startsWith(`${s.folder}/`))) return null;
  return shareable(folder, sharing.folders) ? { kind: 'share' } : null;
}

/**
 * Share… on a folder in Files, as Settings › Sync › Shared folders does it: only with a Mobius server set up, and
 * only for a folder inside an app's folder. A folder shared already offers Invite People… and People… instead.
 */
export function useFolderSharing() {
  const api = window.mobius.serverSync;
  const [sharing, setSharing] = useState<Sharing | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!api) return;
    const status = await api.status().catch(() => null);
    if (!status?.on) { setSharing(null); return; }
    const got = await api.shares().catch(() => null);
    setSharing({ folders: status.folders, shares: got && 'shares' in got ? got.shares : [] });
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  const share = async (folder: string) => {
    if (!api) return;
    const got = await api.shareFolder(folder);
    if (!('id' in got)) { setProblem(got.message); return; }
    const name = got.folder.split('/').pop() ?? got.folder;
    setOpen({ invite: { id: got.id, folder: got.folder, name, role: 'owner', from: '', server: '' } });
    void load();
  };

  /** The menu entries for one folder (a workspace path such as `docs/Trip`). */
  const entries = (folder: string): MenuEntry[] => {
    const choice = sharing && shareChoice(folder, sharing);
    if (!choice) return [];
    if (choice.kind === 'share') return [{ label: 'Share…', separated: true, run: () => void share(folder) }];
    return [
      { label: 'Invite People…', separated: true, run: () => setOpen({ invite: choice.share }) },
      { label: 'People…', run: () => setOpen({ people: choice.share }) },
    ];
  };

  const dialogs = (
    <>
      {open && 'invite' in open && <InviteDialog share={open.invite} onClose={() => setOpen(null)} />}
      {open && 'people' in open && <PeopleDialog share={open.people} onClose={() => setOpen(null)} />}
    </>
  );
  return { entries, dialogs, problem, clearProblem: () => setProblem(null), reload: load };
}
