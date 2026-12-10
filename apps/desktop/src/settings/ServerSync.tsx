import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import type { ServerSyncStatus } from '@mobius/shared';
import { settingPath } from './manifest';
import { Empty, Row } from './primitives';
import { Choice } from './sections';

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
  if (folders.length > 2) return "Every app's files, except Code, Photos, Video and Media";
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
          <p className="cal-editor-note">On the other computer, open Settings › Sync, choose Set Up… and Add this computer, then type this code and the same server address. The code passes this computer's key across sealed, so the server never sees it.</p>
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
            <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Connecting…' : 'Turn On Sync'}</button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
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
      <Row path={settingPath('sync', 'server', 'server-sync')} title="Mobius server" description="Keeps every app's files the same on every computer, through a Mobius server you or someone you trust runs. Edits made on two computers at once are merged, not copied twice. Code, Photos, Video and Media stay on each computer for now. Everything is sealed before it leaves this computer." highlight={highlight === 'server-sync'}>
        {!api ? <Empty>Sync is not available here.</Empty> : !status ? null : !on ? (
          <div className="inline-form">
            <span className="srow-text" role="status" data-sync-state="off">Off</span>
            <button type="button" className="btn primary" onClick={() => setSetting(true)}>Set Up…</button>
          </div>
        ) : (
          <>
            <div className="inline-form">
              <span className="srow-text" role="status" data-sync-state={status.state}>{syncLine(status)}</span>
            </div>
            <p className="srow-desc">{status.address} · {foldersLine(status.folders)}</p>
            <div className="inline-form">
              <button type="button" className="btn" disabled={status.paused || status.state === 'syncing'} onClick={() => void act(api.syncNow())}>Sync Now</button>
              <button type="button" className="btn" onClick={() => void act(api.pause(!status.paused))}>{status.paused ? 'Resume' : 'Pause'}</button>
            </div>
          </>
        )}
        {problem && <p className="field-error" role="alert">{problem}</p>}
      </Row>
      {api && on && (
        <>
          <Row path={settingPath('sync', 'server', 'add-computer')} title="Add a computer" description="Shows a short code to type on another computer, so it syncs too without the recovery key." highlight={highlight === 'add-computer'}>
            <button type="button" className="btn" onClick={() => void showCode()}>Show Pairing Code…</button>
          </Row>
          <Row path={settingPath('sync', 'server', 'recovery-key')} title="Recovery key" description="Type it on another computer to sync it too. Keep it somewhere safe: without it, nobody (not even the server) can open your synced files." highlight={highlight === 'recovery-key'}>
            <button type="button" className="btn" onClick={() => void showKey()}>Show Recovery Key…</button>
          </Row>
          <Row path={settingPath('sync', 'server', 'turn-off')} title="Turn off sync" description="This computer stops syncing and forgets the key. Its files stay, and so do the other computers' and the server's copy." highlight={highlight === 'turn-off'}>
            {turningOff ? (
              <div className="inline-form">
                <button type="button" className="btn danger" onClick={() => { setTurningOff(false); void act(api.turnOff()); }}>Turn Off</button>
                <button type="button" className="btn" autoFocus onClick={() => setTurningOff(false)}>Cancel</button>
              </div>
            ) : <button type="button" className="btn" onClick={() => setTurningOff(true)}>Turn Off Sync…</button>}
          </Row>
        </>
      )}
      {setting && <SetUpDialog onClose={() => setSetting(false)} onDone={(key) => { setSetting(false); void load(); if (key) setShownKey(key); }} />}
      {pairing && <PairingCode code={pairing.code} until={pairing.until} onDone={() => setPairing(null)} />}
      {shownKey && <RecoveryKey value={shownKey} onDone={() => setShownKey(null)} />}
    </>
  );
}
