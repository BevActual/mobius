import { useCallback, useEffect, useState } from 'react';
import type { SharedFileVersion, SharedFolder, SharedFolderActivity } from '@mobius/shared';
import { InviteDialog, PeopleDialog, shareable } from '../../settings/ServerSync';
import { Button, Dialog, type MenuEntry } from '../../ui';

/** The mark beside a folder shared with people: two heads, named for screen readers by who shares it. */
export function SharedMark({ share }: { share: SharedFolder }) {
  const label = share.role === 'owner' ? 'Shared with people' : share.from ? `Shared by ${share.from}` : 'Shared with you';
  return (
    <span className="shared-mark" role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="7.5" cy="7.5" r="2.5" /><path d="M3 15.5c.4-2.4 2.2-3.8 4.5-3.8s4.1 1.4 4.5 3.8" /><circle cx="13.5" cy="8" r="2" /><path d="M13.5 11.8c1.800.1 3.100 1.300 3.500 3.200" /></svg>
    </span>
  );
}

/** What Files needs to offer sharing on a folder: the synced app folders and the folders already shared. */
export interface Sharing { folders: string[]; shares: SharedFolder[] }

type Open = { invite: SharedFolder } | { people: SharedFolder } | { history: string; share: SharedFolder } | { activity: SharedFolder } | null;

/** The shared folder a workspace path is in (or is), if any. */
export function shareOf(path: string, shares: readonly SharedFolder[]): SharedFolder | null {
  return shares.find((s) => path === s.folder || path.startsWith(`${s.folder}/`)) ?? null;
}

/** Files that keep versions on the folder's server: JSON and every text kind the sync engine merges as text
 *  (TEXT in crates/mobius-sync/src/doc.rs). Dot-named files are the apps' own and are not offered. */
export const keepsVersions = (path: string) => !(path.split('/').pop() ?? '').startsWith('.') && /\.(json|md|markdown|txt|csv|tsv|ics|vcf|html|htm|css|svg|xml|yaml|yml|toml)$/i.test(path);

/** "Today, 2:14 PM", "Yesterday, 9:02 AM", then "Dec 3, 4:40 PM". */
export function whenWords(at: number, now = Date.now()): string {
  const d = new Date(at);
  const day = (t: number) => { const x = new Date(t); return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })}, ${time}`;
}

/** "1.2 KB" and the like. */
const sizeWords = (bytes: number) => (bytes < 1024 ? `${bytes} bytes` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Activity as lines to read: changes one person made to one file within ten minutes are one line. */
export function activityLines(list: readonly SharedFolderActivity[]): { path: string; name: string; at: number; gone: boolean; times: number }[] {
  const out: { path: string; name: string; at: number; gone: boolean; times: number; last: number }[] = [];
  for (const a of list) {
    const before = out[out.length - 1];
    if (before && before.path === a.path && before.name === a.name && before.gone === a.gone && before.last - a.at < 10 * 60_000) { before.times += 1; before.last = a.at; continue; }
    out.push({ path: a.path, name: a.name, at: a.at, gone: a.gone, times: 1, last: a.at });
  }
  return out.map(({ last: _last, ...line }) => line);
}

/** A file's earlier versions in a shared folder: who changed it and when, what it said, and Restore. */
export function HistoryDialog({ path, share, onClose, onRestored }: { path: string; share: SharedFolder; onClose: () => void; onRestored?: () => void }) {
  const api = window.mobius.serverSync;
  const name = path.split('/').pop() ?? path;
  const [versions, setVersions] = useState<SharedFileVersion[] | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api?.versions?.(path).then((r) => {
      if ('versions' in r) { setVersions(r.versions); setChosen(r.versions[0]?.n ?? null); } else { setVersions([]); setProblem(r.message); }
    }).catch(() => { setVersions([]); setProblem('The versions could not be read.'); });
  }, [api, path]);
  useEffect(() => {
    setText(null);
    if (chosen === null) return;
    let stale = false;
    void api?.version?.(path, chosen).then((r) => { if (!stale) { if ('text' in r) setText(r.text); else setProblem(r.message); } }).catch(() => undefined);
    return () => { stale = true; };
  }, [api, path, chosen]);
  const restore = async () => {
    if (chosen === null || !api?.restoreVersion) return;
    setBusy(true);
    const r = await api.restoreVersion(path, chosen).catch(() => ({ ok: false as const, message: 'That version could not be put back.' }));
    setBusy(false);
    if ('message' in r) { setProblem(r.message); return; }
    onRestored?.();
    onClose();
  };
  const latest = versions?.[0]?.n ?? null;
  return (
    <Dialog open onOpenChange={(on) => { if (!on) onClose(); }} title={`Version history of ${name}`} wide className="share-history"
      description={share.role !== 'read' ? `Restoring keeps today's version in the history, and everyone in ${share.name} gets the restored one.` : undefined}
      actions={<>
        {share.role !== 'read' && chosen !== null && chosen !== latest && <Button kind="primary" disabled={busy} onClick={() => void restore()}>Restore this version</Button>}
        <Button onClick={onClose}>Done</Button>
      </>}
    >
      {versions !== null && versions.length === 0 && !problem && <p className="cal-editor-note">No earlier versions yet. One is kept when someone changes this file.</p>}
      {versions !== null && versions.length > 0 && (
        <div className="share-history-cols">
          <ul className="share-history-list" role="listbox" aria-label="Versions">
            {versions.map((v) => (
              <li key={v.n} role="option" aria-selected={v.n === chosen} tabIndex={0} data-chosen={v.n === chosen || undefined} onClick={() => setChosen(v.n)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChosen(v.n); } }}>
                <span className="share-history-when">{whenWords(v.at)}{v.n === latest ? ' · Now' : ''}</span>
                <span className="share-history-who">{v.name} · {sizeWords(v.bytes)}</span>
              </li>
            ))}
          </ul>
          <pre className="share-history-text" aria-label="This version" tabIndex={0}>{text ?? ''}</pre>
        </div>
      )}
      {problem && <p className="tasks-message" role="alert">{problem}</p>}
    </Dialog>
  );
}

const SINCE_DAYS = 30;

/** What changed lately in a shared folder: who, which file, when. A line opens that file's history. */
export function ActivityDialog({ share, onClose, onHistory }: { share: SharedFolder; onClose: () => void; onHistory: (path: string) => void }) {
  const api = window.mobius.serverSync;
  const [lines, setLines] = useState<ReturnType<typeof activityLines> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    void api?.activity?.(share.folder, Date.now() - SINCE_DAYS * 86_400_000).then((r) => {
      if ('activity' in r) setLines(activityLines(r.activity)); else { setLines([]); setProblem(r.message); }
    }).catch(() => { setLines([]); setProblem('The activity could not be read.'); });
  }, [api, share.folder]);
  const short = (path: string) => (path.startsWith(`${share.folder}/`) ? path.slice(share.folder.length + 1) : path);
  return (
    <Dialog open onOpenChange={(on) => { if (!on) onClose(); }} title={`Activity in ${share.name}`} className="share-activity" actions={<Button onClick={onClose}>Done</Button>}>
      {lines !== null && lines.length === 0 && !problem && <p className="cal-editor-note">Nothing has changed in the last {SINCE_DAYS} days.</p>}
      {lines !== null && lines.length > 0 && (
        <ul className="share-activity-list" aria-label="Changes">
          {lines.map((a, i) => (
            <li key={i}>
              <span className="share-activity-what"><strong>{a.name}</strong> {a.gone ? 'removed' : 'changed'} {a.gone ? <span>{short(a.path)}</span> : <button type="button" className="link-btn" title="See this file's versions" onClick={() => onHistory(a.path)}>{short(a.path)}</button>}{a.times > 1 ? ` (${a.times} times)` : ''}</span>
              <span className="share-activity-when">{whenWords(a.at)}</span>
            </li>
          ))}
        </ul>
      )}
      {problem && <p className="tasks-message" role="alert">{problem}</p>}
    </Dialog>
  );
}

/**
 * What a folder's menu offers: `share` for a folder that can be shared, `manage` (Invite people…, People…) for one
 * this person shares already, nothing otherwise (a folder shared with them, one inside a shared folder, an app's
 * own folder, or anything outside the synced folders).
 */
export function shareChoice(folder: string, sharing: Sharing): { kind: 'share' } | { kind: 'manage'; share: SharedFolder } | null {
  const shared = sharing.shares.find((s) => s.folder === folder);
  if (shared) return shared.role === 'owner' ? { kind: 'manage', share: shared } : null;
  if (sharing.shares.some((s) => folder.startsWith(`${s.folder}/`))) return null;
  return shareable(folder, sharing.folders) ? { kind: 'share' } : null;
}

/** Who last changed each file that is still there, from a shared folder's activity: the newest change per path. */
export function lastChanges(list: readonly SharedFolderActivity[]): Map<string, { name: string; at: number }> {
  const latest = new Map<string, SharedFolderActivity>();
  for (const a of list) if ((latest.get(a.path)?.at ?? -1) < a.at) latest.set(a.path, a);
  const out = new Map<string, { name: string; at: number }>();
  for (const [path, a] of latest) if (!a.gone) out.set(path, { name: a.name, at: a.at });
  return out;
}

/**
 * Who last changed each file in an app's shared folders (by path from the workspace, as `wiki/Team/Guide.md`), from
 * the last 30 days of their activity. Empty with no server, and for files outside shared folders.
 */
export function useSharedChanges(app: string): Map<string, { name: string; at: number }> {
  const api = window.mobius.serverSync;
  const [changes, setChanges] = useState<Map<string, { name: string; at: number }>>(() => new Map());
  const load = useCallback(async () => {
    if (!api?.activity) return;
    const status = await api.status().catch(() => null);
    const got = status?.on ? await api.shares().catch(() => null) : null;
    const shares = (got && 'shares' in got ? got.shares : []).filter((s) => s.folder === app || s.folder.startsWith(`${app}/`));
    const all: SharedFolderActivity[] = [];
    for (const share of shares) {
      const r = await api.activity(share.folder, Date.now() - SINCE_DAYS * 86_400_000).catch(() => null);
      if (r && 'activity' in r) all.push(...r.activity);
    }
    setChanges(lastChanges(all));
  }, [api, app]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let last = 0;
    return api?.onChanged?.(() => { if (Date.now() - last > 5000) { last = Date.now(); void load(); } });
  }, [api, load]);
  return changes;
}

/**
 * Share… on a folder in Files, as Settings › Sync › Shared folders does it: only with a Mobius server set up, and
 * only for a folder inside an app's folder. A folder shared already offers Invite people… and People… instead.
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
    // Computers kept in step by the switch have no server other people could reach.
    setSharing({ folders: status.home ? [] : status.folders, shares: got && 'shares' in got ? got.shares : [] });
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  // Sync turned on, or a folder shared or joined since: read again (at most every few seconds; a round reports often).
  useEffect(() => {
    let last = 0;
    return api?.onChanged?.(() => { if (Date.now() - last > 5000) { last = Date.now(); void load(); } });
  }, [api, load]);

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
    // Activity is for everyone in the folder, on the shared folder itself; the rest is its owner's.
    const whole = sharing?.shares.find((s) => s.folder === folder);
    const activity: MenuEntry[] = whole && api?.activity ? [{ label: 'Activity…', separated: !choice, run: () => setOpen({ activity: whole }) }] : [];
    if (!choice) return activity;
    if (choice.kind === 'share') return [{ label: 'Share…', separated: true, run: () => void share(folder) }];
    return [
      { label: 'Invite people…', separated: true, run: () => setOpen({ invite: choice.share }) },
      { label: 'People…', run: () => setOpen({ people: choice.share }) },
      ...activity,
    ];
  };

  /** The menu entries for one file: Version history… when it is in a shared folder and of a kind that keeps versions. */
  const fileEntries = (path: string): MenuEntry[] => {
    const within = sharing && api?.versions && keepsVersions(path) ? shareOf(path, sharing.shares) : null;
    return within ? [{ label: 'Version history…', separated: true, run: () => setOpen({ history: path, share: within }) }] : [];
  };

  const dialogs = (
    <>
      {open && 'invite' in open && <InviteDialog share={open.invite} onClose={() => setOpen(null)} />}
      {open && 'people' in open && <PeopleDialog share={open.people} onClose={() => setOpen(null)} />}
      {open && 'history' in open && <HistoryDialog path={open.history} share={open.share} onClose={() => setOpen(null)} />}
      {open && 'activity' in open && <ActivityDialog share={open.activity} onClose={() => setOpen(null)} onHistory={(path) => setOpen({ history: path, share: open.activity })} />}
    </>
  );
  /** The share a folder is (shared by this person, or with them), for a mark beside its name. */
  const sharedAt = (folder: string): SharedFolder | null => sharing?.shares.find((s) => s.folder === folder) ?? null;
  return { entries, fileEntries, sharedAt, dialogs, problem, clearProblem: () => setProblem(null), reload: load };
}
