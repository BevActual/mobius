import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ServerSyncStatus, ServerTeam, ServerTeamGroup, ServerTeamPerson, SharedFolder, SharedFolderMember } from '@mobius/shared';
import { settingPath } from './manifest';
import { Empty, Row } from './primitives';
import { Choice } from './sections';
import { Phones } from './Phones';

type Failure = { ok: false; message: string };
const failed = (r: unknown): r is Failure => typeof r === 'object' && r !== null && (r as { ok?: unknown }).ok === false;

/** What the status line says. */
export function syncLine(s: ServerSyncStatus, now = Date.now()): string {
  if (!s.on) return 'Off';
  switch (s.state) {
    case 'paused': return 'Paused';
    case 'syncing': return 'Syncing…';
    case 'offline': return s.retryIn != null ? `Can't reach the server. Trying again in ${s.retryIn < 60 ? `${s.retryIn} s` : `${Math.round(s.retryIn / 60)} min`}.` : "Can't reach the server.";
    case 'error': return s.message ?? 'Sync stopped.';
    default: {
      if (!s.lastSync) return 'Up to date';
      const mins = Math.floor((now - s.lastSync) / 60000);
      return mins < 1 ? 'Up to date' : `Up to date · last synced ${mins} min ago`;
    }
  }
}

/** How long a pairing code still works, in words. */
export function codeLeft(until: number, now = Date.now()): string {
  const mins = Math.ceil((until - now) / 60000);
  return mins <= 0 ? 'This code has stopped working. Show a new one.' : `Works once, for ${mins} more minute${mins === 1 ? '' : 's'}.`;
}

/** What the synced folders are, in words. */
export function foldersLine(folders: string[]): string {
  if (folders.length > 2) return "Every app's files, except Code";
  return folders.map((f) => f.charAt(0).toUpperCase() + f.slice(1)).join(' and ');
}

/** Splits a recovery key into its groups of four, for reading it out or writing it down. */
export const keyGroups = (key: string) => key.split('-');

function RecoveryKey({ value, onDone }: { value: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return createPortal(
    <div className="cal-modal-layer">
      <div className="cal-editor-backdrop">
        <div className="cal-editor" role="dialog" aria-modal="true" aria-label="Your recovery key" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone(); } }}>
          <h2 className="cal-editor-heading">Your recovery key</h2>
          <p className="cal-editor-note">Write it down or keep it in Passwords. Type it on another computer to sync it too. The server can't read your files without it, and neither can anyone else: if you lose every computer and this key, your synced files can't be brought back from the server.</p>
          <p className="sync-recovery-key" aria-label="Recovery key">{keyGroups(value).map((g, i) => <code key={i}>{g}</code>)}</p>
          <div className="cal-editor-actions">
            <button type="button" className="btn" onClick={() => { void navigator.clipboard?.writeText(value).then(() => setCopied(true)).catch(() => {}); }}>{copied ? 'Copied' : 'Copy'}</button>
            <span className="spacer" />
            <button type="button" className="btn primary" autoFocus onClick={onDone}>I've kept it</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function PairingCode({ code, until, onDone }: { code: string; until: number; onDone: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(t); }, []);
  return createPortal(
    <div className="cal-modal-layer">
      <div className="cal-editor-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onDone(); }}>
        <div className="cal-editor" role="dialog" aria-modal="true" aria-label="Pairing code" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onDone(); } }}>
          <h2 className="cal-editor-heading">Add a computer</h2>
          <p className="cal-editor-note">On the other computer, open Settings › Sync, choose Set up… and Add this computer, then type this code and the same server address. The code passes this computer's key across sealed, so the server never sees it.</p>
          <p className="sync-recovery-key" aria-label="Pairing code">{keyGroups(code).map((g, i) => <code key={i}>{g}</code>)}</p>
          <p className="cal-editor-note" role="status">{codeLeft(until, now)}</p>
          <div className="cal-editor-actions">
            <span className="spacer" />
            <button type="button" className="btn primary" autoFocus onClick={onDone}>Done</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function SetUpDialog({ onClose, onDone }: { onClose: () => void; onDone: (recoveryKey: string | null) => void }) {
  const api = window.mobius.serverSync;
  const [joining, setJoining] = useState(false);
  const [address, setAddress] = useState('');
  const [invite, setInvite] = useState('');
  const [recovery, setRecovery] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!api) return;
    setBusy(true);
    setProblem(null);
    const r = await api.setUp(address.trim(), joining ? null : invite.trim() || null, joining ? recovery : null);
    setBusy(false);
    if (failed(r)) setProblem(r.message); else onDone(r.recoveryKey);
  };
  return createPortal(
    <div className="cal-modal-layer">
      <div className="cal-editor-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
        <form className="cal-editor" role="dialog" aria-modal="true" aria-label="Sync with a Mobius server" onSubmit={(e) => void submit(e)} onKeyDown={(e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose(); } }}>
          <h2 className="cal-editor-heading">Sync with a Mobius server</h2>
          <Choice label="This computer" name="sync-computer" value={joining ? 'join' : 'first'} options={[{ id: 'first', label: 'First computer' }, { id: 'join', label: 'Add this computer' }]} onChange={(v) => { setJoining(v === 'join'); setProblem(null); }} />
          <input aria-label="Server address" placeholder="https://sync.example.com" value={address} required autoFocus spellCheck={false} onChange={(e) => setAddress(e.target.value)} />
          {joining
            ? <input aria-label="Pairing code or recovery key" placeholder="Pairing code or recovery key (ABCD-EFGH-…)" value={recovery} required spellCheck={false} autoComplete="off" onChange={(e) => setRecovery(e.target.value)} />
            : <input aria-label="Invite code" placeholder="Invite code (from whoever runs the server)" value={invite} spellCheck={false} autoComplete="off" onChange={(e) => setInvite(e.target.value)} />}
          <p className="cal-editor-note">
            {joining
              ? 'Type the pairing code from Settings › Sync on a computer already syncing, or your recovery key. Files already here are kept: any with the same name as one on the server are kept beside it.'
              : 'Mobius makes a new key for your files and shows its recovery key once. Everything is sealed on this computer before it leaves, so the server never sees a name or a word of it.'}
          </p>
          {problem && <p className="tasks-message" role="alert">{problem}</p>}
          <div className="cal-editor-actions">
            <span className="spacer" />
            <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
            <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Connecting…' : 'Turn on sync'}</button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

/** What a shared folder is to this person, in words. */
export function shareLine(s: Pick<SharedFolder, 'role' | 'from'>): string {
  if (s.role === 'owner') return 'You share it';
  const by = s.from.trim() ? `Shared by ${s.from.trim()}` : 'Shared with you';
  return `${by} · ${s.role === 'edit' ? 'can edit' : 'view only'}`;
}

/** A member of a folder you share, in words (the server knows people only by a short id). */
export function memberLine(m: SharedFolderMember, n: number): string {
  return `${m.name?.trim() || `Person ${n}`} · ${m.role === 'edit' ? 'can edit' : m.role === 'read' ? 'view only' : 'owner'}`;
}

/** Whether a folder can be shared: inside an app's synced folder, not the app's folder itself. */
export function shareable(folder: string, folders: string[]): boolean {
  const parts = folder.trim().replace(/^\/+|\/+$/g, '').split('/');
  return parts.length >= 2 && folders.includes(parts[0] ?? '') && parts.every((p) => p !== '' && p !== '.' && p !== '..' && !p.startsWith('.'));
}

function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return createPortal(
    <div className="cal-modal-layer">
      <div className="cal-editor-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="cal-editor" role="dialog" aria-modal="true" aria-label={label} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ShareDialog({ folders, onClose, onDone }: { folders: string[]; onClose: () => void; onDone: () => void }) {
  const api = window.mobius.serverSync;
  const [folder, setFolder] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!api) return;
    if (!shareable(folder, folders)) { setProblem('Choose a folder inside an app\'s folder, such as docs/Trip.'); return; }
    setBusy(true);
    const r = await api.shareFolder(folder.trim());
    setBusy(false);
    if (failed(r)) setProblem(r.message); else onDone();
  };
  return (
    <Dialog label="Share a folder" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <h2 className="cal-editor-heading">Share a folder</h2>
        <input aria-label="Folder" placeholder="docs/Trip" value={folder} autoFocus spellCheck={false} onChange={(e) => { setFolder(e.target.value); setProblem(null); }} />
        <p className="cal-editor-note">The folder gets a key of its own and is kept on your Mobius server. Then invite people one link at a time. They can be on any server or none: the link brings them here.</p>
        {problem && <p className="tasks-message" role="alert">{problem}</p>}
        <div className="cal-editor-actions">
          <span className="spacer" />
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Sharing…' : 'Share'}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Who a folder can be shared with by name: everyone else in the team, ready or not. */
export function shareablePeople(people: ServerTeamPerson[], you: string): ServerTeamPerson[] {
  return people.filter((p) => p.id !== you);
}

export function InviteDialog({ share, onClose }: { share: SharedFolder; onClose: () => void }) {
  const api = window.mobius.serverSync;
  const [role, setRole] = useState<'edit' | 'read'>('edit');
  const [who, setWho] = useState('');
  const [from, setFrom] = useState(() => { try { return localStorage.getItem('mobius.share.from') ?? ''; } catch { return ''; } });
  const [link, setLink] = useState<{ link: string; days: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Signed in to a team: share with someone in it by name, or (for anyone else) make a link as before.
  const [team, setTeam] = useState<{ you: string; people: ServerTeamPerson[]; groups: ServerTeamGroup[] } | null>(null);
  const [byLink, setByLink] = useState(false);
  const [person, setPerson] = useState('');
  const [shared, setShared] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const t = await api?.team?.();
      if (!live || !t || failed(t) || !t.team) return;
      const p = await api?.teamPeople?.();
      if (!live || !p || failed(p)) return;
      const people = shareablePeople(p.people, t.team.you.id);
      const g = await api?.teamGroups?.();
      const groups = g && !failed(g) ? g.groups : [];
      if (!live) return;
      if (people.length > 0 || groups.length > 0) { setTeam({ you: t.team.you.id, people, groups }); setPerson(groups[0] ? `group:${groups[0].id}` : people[0]?.id ?? ''); }
    })();
    return () => { live = false; };
  }, [api]);
  const named = team && !byLink;
  const make = async (e: FormEvent) => {
    e.preventDefault();
    if (!api) return;
    if (named) {
      if (person.startsWith('group:')) {
        const g = team.groups.find((x) => `group:${x.id}` === person);
        const r = await api.teamShareGroup?.(share.id, person.slice(6), role);
        if (!r) return;
        if (failed(r)) setProblem(r.message); else { setProblem(null); setShared(`Everyone in ${g?.name ?? 'the group'}`); }
        return;
      }
      const r = await api.teamShare?.(share.id, person, role);
      if (!r) return;
      const p = team.people.find((x) => x.id === person);
      if (failed(r)) setProblem(r.message); else { setProblem(null); setShared(p?.name.trim() || p?.email || 'They'); }
      return;
    }
    try { localStorage.setItem('mobius.share.from', from.trim()); } catch { /* remembered only as a convenience */ }
    const r = await api.invite(share.id, role, from.trim(), who.trim());
    if (failed(r)) setProblem(r.message); else { setProblem(null); setLink(r); }
  };
  const done = link || shared;
  return (
    <Dialog label={`Invite to ${share.name}`} onClose={onClose}>
      <form onSubmit={(e) => void make(e)}>
        <h2 className="cal-editor-heading">Invite to {share.name}</h2>
        {shared ? (
          <p className="cal-editor-note" role="status">{shared} {shared.startsWith('Everyone in ') ? 'gets it, and so will anyone who joins the group' : 'has it now'}. It comes to each of their computers the next time it syncs.</p>
        ) : !link ? (
          <>
            {team && <Choice label="Share with" name="share-how" value={byLink ? 'link' : 'team'} options={[{ id: 'team', label: 'Someone in your team' }, { id: 'link', label: 'Anyone, with a link' }]} onChange={(v) => { setByLink(v === 'link'); setProblem(null); }} />}
            <Choice label="They" name="share-role" value={role} options={[{ id: 'edit', label: 'Can edit' }, { id: 'read', label: 'Can view' }]} onChange={(v) => setRole(v === 'read' ? 'read' : 'edit')} />
            {named ? (
              <>
                <label className="sync-place">Person or group <select aria-label="Person or group" value={person} autoFocus onChange={(e) => { setPerson(e.target.value); setProblem(null); }}>{team.groups.map((g) => <option key={g.id} value={`group:${g.id}`}>Group: {g.name}</option>)}{team.people.map((p) => <option key={p.id} value={p.id}>{p.name.trim() || p.email}</option>)}</select></label>
                <p className="cal-editor-note">No link to send: the folder comes to them in the same app, sealed to their own key, so the server can't read it.</p>
              </>
            ) : (
              <>
                <input aria-label="Who it's for" placeholder="Who it's for (only you see this)" value={who} autoFocus spellCheck={false} onChange={(e) => setWho(e.target.value)} />
                <input aria-label="Your name" placeholder="Your name, as they'll see it" value={from} spellCheck={false} onChange={(e) => setFrom(e.target.value)} />
                <p className="cal-editor-note">Mobius makes a link for one person. Send it to them in Messages or Mail. The key for the folder travels inside the link, after the #, so the server never sees it.</p>
              </>
            )}
          </>
        ) : (
          <>
            <p className="sync-share-link" aria-label="Share link"><code>{link.link}</code></p>
            <p className="cal-editor-note" role="status">Works once, for {link.days} days. Anyone with it can join, so send it only to the person it's for.</p>
          </>
        )}
        {problem && <p className="tasks-message" role="alert">{problem}</p>}
        <div className="cal-editor-actions">
          {link && <button type="button" className="btn" onClick={() => { void navigator.clipboard?.writeText(link.link).then(() => setCopied(true)).catch(() => {}); }}>{copied ? 'Copied' : 'Copy link'}</button>}
          <span className="spacer" />
          {done ? <button type="button" className="btn primary" autoFocus onClick={onClose}>Done</button> : (
            <>
              <button type="button" className="btn" onClick={onClose}>Cancel</button>
              <button type="submit" className="btn primary" disabled={!!named && !person}>{named ? 'Share' : 'Make link'}</button>
            </>
          )}
        </div>
      </form>
    </Dialog>
  );
}

export function PeopleDialog({ share, onClose }: { share: SharedFolder; onClose: () => void }) {
  const api = window.mobius.serverSync;
  const [members, setMembers] = useState<SharedFolderMember[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api?.members(share.id);
    if (!r) return;
    if (failed(r)) setProblem(r.message); else setMembers(r.members);
  }, [api, share.id]);
  useEffect(() => { void load(); }, [load]);
  const [removed, setRemoved] = useState(false);
  const [changing, setChanging] = useState(false);
  const remove = async (m: SharedFolderMember) => {
    const r = await api?.removeMember(share.id, m.id);
    if (r && failed(r)) setProblem(r.message); else { setRemoved(true); void load(); }
  };
  // Someone removed still knows the folder's key: a new one keeps what comes next from them.
  const changeKey = async () => {
    if (!api?.changeKey) return;
    setChanging(true);
    const r = await api.changeKey(share.id);
    setChanging(false);
    if (failed(r)) setProblem(r.message); else onClose();
  };
  const [naming, setNaming] = useState<{ id: string; name: string } | null>(null);
  const rename = async (e: FormEvent) => {
    e.preventDefault();
    if (!naming || !api?.nameMember) return;
    const r = await api.nameMember(share.id, naming.id, naming.name.trim());
    setNaming(null);
    if (failed(r)) setProblem(r.message); else void load();
  };
  return (
    <Dialog label={`People in ${share.name}`} onClose={onClose}>
      <h2 className="cal-editor-heading">People in {share.name}</h2>
      {members === null ? null : members.length === 0 ? <p className="cal-editor-note">Nobody yet. Links you made and nobody has used yet count here once they're used.</p> : (
        <ul className="sync-members">
          {members.map((m, i) => (
            <li key={m.id}>
              {naming?.id === m.id ? (
                <form className="inline-form" onSubmit={(e) => void rename(e)}>
                  <input aria-label="Name" value={naming.name} autoFocus spellCheck={false} onChange={(e) => setNaming({ id: m.id, name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(null); } }} />
                  <button type="submit" className="btn">Save</button>
                </form>
              ) : <span>{memberLine(m, i + 1)}</span>}
              {api?.nameMember && naming?.id !== m.id && <button type="button" className="btn" onClick={() => setNaming({ id: m.id, name: m.name ?? '' })}>Rename</button>}
              <button type="button" className="btn" onClick={() => void remove(m)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <p className="cal-editor-note">Removing someone stops them getting anything new. What they already have stays on their computer.</p>
      {removed && api?.changeKey && share.role === 'owner' && (
        <p className="cal-editor-note">They still know the folder's key. Change key locks the folder again with a new one; everyone still in it carries on by themselves, and earlier versions are let go.</p>
      )}
      {problem && <p className="tasks-message" role="alert">{problem}</p>}
      <div className="cal-editor-actions">
        {removed && api?.changeKey && share.role === 'owner' && <button type="button" className="btn" disabled={changing} onClick={() => void changeKey()}>{changing ? 'Changing key…' : 'Change key'}</button>}
        <span className="spacer" />
        <button type="button" className="btn primary" autoFocus onClick={onClose}>Done</button>
      </div>
    </Dialog>
  );
}

function JoinDialog({ folders, onClose, onDone }: { folders: string[]; onClose: () => void; onDone: (folder: string) => void }) {
  const api = window.mobius.serverSync;
  const [link, setLink] = useState('');
  const [place, setPlace] = useState(folders.includes('docs') ? 'docs' : folders[0] ?? 'docs');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!api) return;
    setBusy(true);
    const r = await api.accept(link.trim(), place);
    setBusy(false);
    if (failed(r)) setProblem(r.message); else onDone(r.folder);
  };
  return (
    <Dialog label="Open a share link" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)}>
        <h2 className="cal-editor-heading">Open a share link</h2>
        <input aria-label="Share link" placeholder="https://sync.example.com/join#ABCD-…" value={link} required autoFocus spellCheck={false} autoComplete="off" onChange={(e) => { setLink(e.target.value); setProblem(null); }} />
        <label className="sync-place">Put it in <select aria-label="Put it in" value={place} onChange={(e) => setPlace(e.target.value)}>{folders.map((f) => <option key={f} value={f}>{f.charAt(0).toUpperCase() + f.slice(1)}</option>)}</select></label>
        <p className="cal-editor-note">The folder comes in under its own name, and stays in step with everyone it's shared with.</p>
        {problem && <p className="tasks-message" role="alert">{problem}</p>}
        <div className="cal-editor-actions">
          <span className="spacer" />
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Joining…' : 'Join'}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Settings › Sync › Shared folders: share a folder, invite, see who's in it, join from a link, leave. */
function SharedFolders({ folders, highlight }: { folders: string[]; highlight: string | null }) {
  const api = window.mobius.serverSync;
  const [shares, setShares] = useState<SharedFolder[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | 'share' | 'join' | { invite: SharedFolder } | { people: SharedFolder }>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api?.shares();
    if (!r) return;
    if (failed(r)) setProblem(r.message); else setShares(r.shares);
  }, [api]);
  useEffect(() => { void load(); return api?.onChanged(() => void load()); }, [api, load]);
  const leave = async (s: SharedFolder) => {
    setLeaving(null);
    const r = await api?.leave(s.id);
    if (r && failed(r)) setProblem(r.message); else { setNote(`${s.folder} stays on this computer.`); void load(); }
  };
  return (
    <Row path={settingPath('sync', 'server', 'shared-folders')} title="Shared folders" description="Share a folder with other people, each with their own link. Edits made by several people at once are merged. Each folder has its own key: the server can't read it." highlight={highlight === 'shared-folders'}>
      {shares && shares.length > 0 && (
        <ul className="sync-shares">
          {shares.map((s) => (
            <li key={s.id} data-share={s.folder}>
              <span className="srow-text">{s.folder}</span>
              <span className="srow-desc">{shareLine(s)}</span>
              {s.error && <span className="field-error" role="alert">{s.error}</span>}
              {leaving === s.id ? (
                <span className="inline-form">
                  <button type="button" className="btn danger" onClick={() => void leave(s)}>{s.role === 'owner' ? 'Stop sharing' : 'Leave'}</button>
                  <button type="button" className="btn" autoFocus onClick={() => setLeaving(null)}>Cancel</button>
                </span>
              ) : (
                <span className="inline-form">
                  {s.role === 'owner' && <button type="button" className="btn" onClick={() => setDialog({ invite: s })}>Invite…</button>}
                  {s.role === 'owner' && <button type="button" className="btn" onClick={() => setDialog({ people: s })}>People…</button>}
                  <button type="button" className="btn" onClick={() => setLeaving(s.id)}>{s.role === 'owner' ? 'Stop sharing…' : 'Leave…'}</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="inline-form">
        <button type="button" className="btn" onClick={() => setDialog('share')}>Share a folder…</button>
        <button type="button" className="btn" onClick={() => setDialog('join')}>Open a share link…</button>
      </div>
      {note && <p className="srow-desc" role="status">{note}</p>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {dialog === 'share' && <ShareDialog folders={folders} onClose={() => setDialog(null)} onDone={() => { setDialog(null); void load(); }} />}
      {dialog === 'join' && <JoinDialog folders={folders} onClose={() => setDialog(null)} onDone={(f) => { setDialog(null); setNote(`Joined: it's in ${f}.`); void load(); }} />}
      {dialog && typeof dialog === 'object' && 'invite' in dialog && <InviteDialog share={dialog.invite} onClose={() => setDialog(null)} />}
      {dialog && typeof dialog === 'object' && 'people' in dialog && <PeopleDialog share={dialog.people} onClose={() => setDialog(null)} />}
    </Row>
  );
}

/** A person in a team, in words. */
export function personLine(p: ServerTeamPerson, you: string): string {
  const name = p.name.trim() || p.email;
  return `${name}${p.id === you ? ' (you)' : ''} · ${p.role === 'admin' ? 'admin' : 'member'}`;
}

type TeamWay = 'sign-in' | 'join' | 'make';

/** Sign in to a team, join one from an invitation, or make one: one form, three ways. */
export function TeamDialog({ way: first, onClose, onDone }: { way: TeamWay; onClose: () => void; onDone: (team: ServerTeam) => void }) {
  const api = window.mobius.serverSync;
  const [way, setWay] = useState<TeamWay>(first);
  const [address, setAddress] = useState('');
  const [invite, setInvite] = useState('');
  const [teamName, setTeamName] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!api) return;
    if (way !== 'sign-in' && password.length < 10) { setProblem('Use a password of at least 10 characters.'); return; }
    const call = way === 'sign-in' ? api.signInTeam?.(address.trim(), email.trim(), password)
      : way === 'join' ? api.joinTeam?.(address.trim(), name.trim(), email.trim(), password)
      : api.makeTeam?.(address.trim(), invite.trim() || null, teamName.trim(), name.trim(), email.trim(), password);
    if (!call) return;
    setBusy(true);
    setProblem(null);
    const r = await call;
    setBusy(false);
    if (failed(r)) setProblem(r.message); else onDone(r.team);
  };
  const heading = way === 'sign-in' ? 'Sign in to your team' : way === 'join' ? 'Join a team' : 'Make a team';
  return (
    <Dialog label={heading} onClose={() => { if (!busy) onClose(); }}>
      <form onSubmit={(e) => void submit(e)}>
        <h2 className="cal-editor-heading">{heading}</h2>
        <Choice label="I want to" name="team-way" value={way} options={[{ id: 'sign-in', label: 'Sign in' }, { id: 'join', label: 'Join' }, { id: 'make', label: 'Make a team' }]} onChange={(v) => { setWay(v === 'join' ? 'join' : v === 'make' ? 'make' : 'sign-in'); setProblem(null); }} />
        <input aria-label={way === 'make' ? 'Server address' : way === 'join' ? 'Invitation link' : "Team's address"} placeholder={way === 'make' ? 'https://sync.example.com' : way === 'join' ? 'https://sync.example.com/team/…#ABCD-…' : 'https://sync.example.com/team/…'} value={address} required autoFocus spellCheck={false} autoComplete="off" onChange={(e) => setAddress(e.target.value)} />
        {way === 'make' && <input aria-label="Team name" placeholder="Team name" value={teamName} required spellCheck={false} onChange={(e) => setTeamName(e.target.value)} />}
        {way === 'make' && <input aria-label="Invite code" placeholder="Invite code (from whoever runs the server)" value={invite} spellCheck={false} autoComplete="off" onChange={(e) => setInvite(e.target.value)} />}
        {way !== 'sign-in' && <input aria-label="Your name" placeholder="Your name" value={name} required autoComplete="name" onChange={(e) => setName(e.target.value)} />}
        <input aria-label="Email" type="email" placeholder="Email" value={email} required spellCheck={false} autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
        <input aria-label="Password" type="password" placeholder={way === 'sign-in' ? 'Password' : 'Password (at least 10 characters)'} value={password} required autoComplete={way === 'sign-in' ? 'current-password' : 'new-password'} onChange={(e) => setPassword(e.target.value)} />
        <p className="cal-editor-note">
          {way === 'sign-in'
            ? "Your files come to this computer and stay in step. Your password opens your key on this computer: the server never sees it, or your files."
            : way === 'join'
              ? 'Use the link an admin sent you. Your password seals your key on this computer, so the server can keep it without reading it. If you forget the password, your recovery key still opens your files.'
              : "You'll be the team's admin and can invite people from here. Your password seals your key on this computer, so the server can keep it without reading it."}
        </p>
        {problem && <p className="tasks-message" role="alert">{problem}</p>}
        <div className="cal-editor-actions">
          <span className="spacer" />
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Connecting…' : way === 'sign-in' ? 'Sign in' : way === 'join' ? 'Join' : 'Make team'}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Admins: invite people to the team, make someone an admin, remove someone. */
/** Who is in a group, in words. */
export function groupLine(g: ServerTeamGroup, people: ServerTeamPerson[]): string {
  if (g.members.length === 0) return 'Nobody yet';
  const names = g.members.map((id) => { const p = people.find((x) => x.id === id); return p ? p.name.trim() || p.email : 'Someone'; });
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
}

/** The team's groups: a folder shared with a group reaches everyone in it. Admins make them and choose who's in. */
function TeamGroups({ admin, people }: { admin: boolean; people: ServerTeamPerson[] }) {
  const api = window.mobius.serverSync;
  const [groups, setGroups] = useState<ServerTeamGroup[] | null>(null);
  const [name, setName] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api?.teamGroups?.();
    if (!r) return;
    if (failed(r)) setProblem(r.message); else setGroups(r.groups);
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  const done = (r: { ok: true } | Failure | undefined) => { if (r && failed(r)) setProblem(r.message); else { setProblem(null); void load(); } };
  if (!api?.teamGroups) return null;
  const make = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const r = await api.teamMakeGroup?.(name.trim());
    if (r && !failed(r)) setName('');
    done(r && (failed(r) ? r : { ok: true }));
  };
  return (
    <>
      <p className="sync-subheading">Groups</p>
      {groups && groups.length > 0 && (
        <ul className="sync-members">
          {groups.map((g) => (
            <li key={g.id} data-group={g.name}>
              <span>{g.name} · {groupLine(g, people)}</span>
              {admin && <button type="button" className="btn" onClick={() => setOpen(open === g.id ? null : g.id)}>{open === g.id ? 'Done' : 'People…'}</button>}
              {admin && open !== g.id && <button type="button" className="btn" onClick={() => void api.teamDeleteGroup?.(g.id).then(done)}>Delete</button>}
              {open === g.id && (
                <span className="sync-group-people">
                  {people.map((p) => (
                    <label key={p.id}><input type="checkbox" checked={g.members.includes(p.id)} onChange={(e) => void api.teamGroupSet?.(g.id, p.id, e.target.checked).then(done)} /> {p.name.trim() || p.email}</label>
                  ))}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {groups && groups.length === 0 && <p className="cal-editor-note">No groups yet. Share a folder with a group and everyone in it gets it, now and when they join.</p>}
      {admin && (
        <form className="inline-form" onSubmit={(e) => void make(e)}>
          <input aria-label="New group" placeholder="New group, such as Finance" value={name} spellCheck={false} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn" disabled={!name.trim()}>Make group</button>
        </form>
      )}
      {problem && <p className="tasks-message" role="alert">{problem}</p>}
    </>
  );
}

export function TeamPeopleDialog({ team, onClose }: { team: ServerTeam; onClose: () => void }) {
  const api = window.mobius.serverSync;
  const [people, setPeople] = useState<ServerTeamPerson[] | null>(null);
  const [link, setLink] = useState<{ link: string; days: number } | null>(null);
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const admin = team.you.role === 'admin';
  const load = useCallback(async () => {
    const r = await api?.teamPeople?.();
    if (!r) return;
    if (failed(r)) setProblem(r.message); else setPeople(r.people);
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  const done = (r: { ok: true } | Failure | undefined) => { if (r && failed(r)) setProblem(r.message); else { setProblem(null); void load(); } };
  const invite = async () => {
    const r = await api?.teamInvite?.(role);
    if (!r) return;
    if (failed(r)) setProblem(r.message); else { setProblem(null); setCopied(false); setLink(r); }
  };
  return (
    <Dialog label={`People in ${team.name}`} onClose={onClose}>
      <h2 className="cal-editor-heading">People in {team.name}</h2>
      {people && (
        <ul className="sync-members">
          {people.map((p) => (
            <li key={p.id}>
              <span>{personLine(p, team.you.id)}</span>
              {admin && p.id !== team.you.id && (removing === p.id ? (
                <>
                  <button type="button" className="btn danger" onClick={() => { setRemoving(null); void api?.teamRemove?.(p.id).then(done); }}>Remove</button>
                  <button type="button" className="btn" autoFocus onClick={() => setRemoving(null)}>Cancel</button>
                </>
              ) : (
                <>
                  <button type="button" className="btn" onClick={() => void api?.teamRole?.(p.id, p.role === 'admin' ? 'member' : 'admin').then(done)}>{p.role === 'admin' ? 'Make member' : 'Make admin'}</button>
                  <button type="button" className="btn" onClick={() => setRemoving(p.id)}>Remove…</button>
                </>
              ))}
            </li>
          ))}
        </ul>
      )}
      {admin && (link ? (
        <>
          <p className="sync-share-link" aria-label="Invitation link"><code>{link.link}</code></p>
          <p className="cal-editor-note" role="status">Works once, for {link.days} days. Send it to the person it's for; they choose Join a Team in Settings › Sync.</p>
          <div className="inline-form">
            <button type="button" className="btn" onClick={() => { void navigator.clipboard?.writeText(link.link).then(() => setCopied(true)).catch(() => {}); }}>{copied ? 'Copied' : 'Copy link'}</button>
            <button type="button" className="btn" onClick={() => setLink(null)}>Invite someone else</button>
          </div>
        </>
      ) : (
        <div className="inline-form">
          <Choice label="As" name="team-invite-role" value={role} options={[{ id: 'member', label: 'Member' }, { id: 'admin', label: 'Admin' }]} onChange={(v) => setRole(v === 'admin' ? 'admin' : 'member')} />
          <button type="button" className="btn" onClick={() => void invite()}>Make invitation link</button>
        </div>
      ))}
      {people && <TeamGroups admin={admin} people={people} />}
      <p className="cal-editor-note">Removing someone signs them out on every computer. What they already have stays on their computers; use Change key on shared folders to keep new edits from them.</p>
      {problem && <p className="tasks-message" role="alert">{problem}</p>}
      <div className="cal-editor-actions"><span className="spacer" /><button type="button" className="btn primary" autoFocus onClick={onClose}>Done</button></div>
    </Dialog>
  );
}

/** Settings › Sync › Team: who this computer is signed in as, and the team's people. */
function TeamRow({ highlight, onSignedIn }: { highlight: string | null; onSignedIn: () => void }) {
  const api = window.mobius.serverSync;
  const [team, setTeam] = useState<ServerTeam | null | undefined>(undefined);
  const [dialog, setDialog] = useState<null | TeamWay | 'people'>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api?.team?.();
    if (!r) return;
    if (failed(r)) setProblem(r.message); else setTeam(r.team);
  }, [api]);
  useEffect(() => { void load(); return api?.onChanged(() => void load()); }, [api, load]);
  if (!api?.team || team === undefined) return null;
  const signOut = async () => {
    setSigningOut(false);
    const r = await api.teamSignOut?.();
    if (r && failed(r)) setProblem(r.message); else void load();
  };
  return (
    <Row path={settingPath('sync', 'server', 'team')} title="Team" description="Sign in with email and password to your team's Mobius server. Your files come with you to any computer you sign in on; your password opens your key here, so the server never sees either." highlight={highlight === 'team'}>
      {team ? (
        <>
          <div className="inline-form">
            <span className="srow-text" data-team={team.name}>{team.name}</span>
          </div>
          <p className="srow-desc">{team.you.name.trim() || team.you.email} · {team.you.email} · {team.you.role === 'admin' ? 'admin' : 'member'}</p>
          {signingOut ? (
            <div className="inline-form">
              <button type="button" className="btn danger" onClick={() => void signOut()}>Sign out</button>
              <button type="button" className="btn" autoFocus onClick={() => setSigningOut(false)}>Cancel</button>
            </div>
          ) : (
            <div className="inline-form">
              <button type="button" className="btn" onClick={() => setDialog('people')}>People…</button>
              <button type="button" className="btn" onClick={() => { void navigator.clipboard?.writeText(team.link).then(() => setCopied(true)).catch(() => {}); }}>{copied ? 'Copied' : "Copy team's address"}</button>
              <button type="button" className="btn" onClick={() => setSigningOut(true)}>Sign out…</button>
            </div>
          )}
        </>
      ) : (
        <div className="inline-form">
          <button type="button" className="btn" onClick={() => setDialog('sign-in')}>Sign in…</button>
          <button type="button" className="btn" onClick={() => setDialog('join')}>Join a team…</button>
          <button type="button" className="btn" onClick={() => setDialog('make')}>Make a team…</button>
        </div>
      )}
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {dialog === 'people' && team && <TeamPeopleDialog team={team} onClose={() => setDialog(null)} />}
      {dialog && dialog !== 'people' && <TeamDialog way={dialog} onClose={() => setDialog(null)} onDone={(t) => { setDialog(null); setTeam(t); setProblem(null); onSignedIn(); }} />}
    </Row>
  );
}

/** Settings › Sync: every app's files kept the same on every computer through a Mobius server you run. */
export function ServerSyncSettings({ highlight }: { highlight: string | null }) {
  const api = window.mobius.serverSync;
  const [status, setStatus] = useState<ServerSyncStatus | null>(null);
  const [setting, setSetting] = useState(false);
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [pairing, setPairing] = useState<{ code: string; until: number } | null>(null);
  const [turningOff, setTurningOff] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => { const s = await api?.status().catch(() => null); if (s) setStatus(s); }, [api]);
  useEffect(() => { void load(); return api?.onChanged((s) => setStatus(s)); }, [api, load]);
  const act = async (p: Promise<ServerSyncStatus | Failure> | undefined) => {
    const r = await p;
    if (!r) return;
    if (failed(r)) setProblem(r.message); else { setProblem(null); setStatus(r); }
  };
  const showKey = async () => {
    const r = await api?.recoveryKey();
    if (!r) return;
    if (failed(r)) setProblem(r.message); else setShownKey(r.recoveryKey);
  };
  const showCode = async () => {
    const r = await api?.pairCode();
    if (!r) return;
    if (failed(r)) setProblem(r.message); else { setProblem(null); setPairing(r); }
  };
  const on = status?.on === true;
  return (
    <>
      <Row path={settingPath('sync', 'server', 'server-sync')} title="Mobius server" description="Keeps every app's files the same on every computer, through a Mobius server you or someone you trust runs. Edits made on two computers at once are merged, not copied twice; a picture changed on both is kept twice. Code stays on each computer. Everything is sealed before it leaves this computer." highlight={highlight === 'server-sync'}>
        {!api ? <Empty>Sync is not available here.</Empty> : !status ? null : !on ? (
          <div className="inline-form">
            <span className="srow-text" role="status" data-sync-state="off">Off</span>
            <button type="button" className="btn primary" onClick={() => setSetting(true)}>Set up…</button>
          </div>
        ) : (
          <>
            <div className="inline-form">
              <span className="srow-text" role="status" data-sync-state={status.state}>{syncLine(status)}</span>
            </div>
            <p className="srow-desc">{status.address} · {foldersLine(status.folders)}</p>
            <div className="inline-form">
              <button type="button" className="btn" disabled={status.paused || status.state === 'syncing'} onClick={() => void act(api.syncNow())}>Sync now</button>
              <button type="button" className="btn" onClick={() => void act(api.pause(!status.paused))}>{status.paused ? 'Resume' : 'Pause'}</button>
            </div>
          </>
        )}
        {problem && <p className="field-error" role="alert">{problem}</p>}
      </Row>
      {api && <TeamRow highlight={highlight} onSignedIn={() => void load()} />}
      {api && on && (
        <>
          <SharedFolders folders={status.folders} highlight={highlight} />
          <Row path={settingPath('sync', 'server', 'add-computer')} title="Add a computer" description="Shows a short code to type on another computer, so it syncs too without the recovery key." highlight={highlight === 'add-computer'}>
            <button type="button" className="btn" onClick={() => void showCode()}>Show pairing code…</button>
          </Row>
        </>
      )}
      <Phones highlight={highlight === 'phones'} />
      {api && on && (
        <>
          <Row path={settingPath('sync', 'server', 'recovery-key')} title="Recovery key" description="Type it on another computer to sync it too. Keep it somewhere safe: without it, nobody (not even the server) can open your synced files." highlight={highlight === 'recovery-key'}>
            <button type="button" className="btn" onClick={() => void showKey()}>Show recovery key…</button>
          </Row>
          <Row path={settingPath('sync', 'server', 'turn-off')} title="Turn off sync" description="This computer stops syncing and forgets the key. Its files stay, and so do the other computers' and the server's copy." highlight={highlight === 'turn-off'}>
            {turningOff ? (
              <div className="inline-form">
                <button type="button" className="btn danger" onClick={() => { setTurningOff(false); void act(api.turnOff()); }}>Turn off</button>
                <button type="button" className="btn" autoFocus onClick={() => setTurningOff(false)}>Cancel</button>
              </div>
            ) : <button type="button" className="btn" onClick={() => setTurningOff(true)}>Turn off sync…</button>}
          </Row>
        </>
      )}
      {setting && <SetUpDialog onClose={() => setSetting(false)} onDone={(key) => { setSetting(false); void load(); if (key) setShownKey(key); }} />}
      {pairing && <PairingCode code={pairing.code} until={pairing.until} onDone={() => setPairing(null)} />}
      {shownKey && <RecoveryKey value={shownKey} onDone={() => setShownKey(null)} />}
    </>
  );
}
