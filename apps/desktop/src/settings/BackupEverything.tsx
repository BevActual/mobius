import { useCallback, useEffect, useState } from 'react';
import type { BackupMade, BackupState, PreferencesSettings } from '@mobius/shared';
import { Button, Dialog, Select } from '../ui';
import { settingPath } from './manifest';
import { formatBytes } from './models-format';
import { Row } from './primitives';

const WHEN: { value: PreferencesSettings['backupWhen']; label: string }[] = [{ value: 'night', label: 'Every night' }, { value: 'week', label: 'Every week' }, { value: '', label: 'Off' }];

/** When a backup was made, as people say it: Today at 2:10 AM, Yesterday at…, Friday, January 1 at…. */
export function whenMade(ms: number, now = new Date()): string {
  const at = new Date(ms);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  const name = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : at.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
  return `${name} at ${at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

const files = (n: number) => `${n.toLocaleString()} file${n === 1 ? '' : 's'}`;

/** What the Where row says: the place, then how the last one went. */
export function whereItIs(s: BackupState, now = new Date()): string {
  if (!s.to) return 'Choose another drive, so a copy is left if this one breaks.';
  if (s.running) return `${s.to}. Backing up now.`;
  const last = s.made ? `Last one: ${whenMade(s.made, now)}${s.missed ? `, without ${files(s.missed)} that could not be read` : ''}.` : 'None made yet.';
  const wrong = !s.there ? 'It is not connected now.' : s.error ? `The last try did not work: ${s.error}` : '';
  return [`${s.to}.`, last, wrong].filter(Boolean).join(' ');
}

/** Settings › Storage and backup › Backup: a copy of everything on another drive, and the way back from it. */
export function BackupEverything({ highlight, preferences, onPreferences }: { highlight: string | null | undefined; preferences: PreferencesSettings; onPreferences: (change: Partial<PreferencesSettings>) => Promise<void> }) {
  const [state, setState] = useState<BackupState | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [went, setWent] = useState<{ ok: boolean; text: string } | null>(null);
  const look = useCallback(() => void window.mobius.backup?.state().then(setState), []);
  useEffect(() => { look(); return window.mobius.backup?.onChange(look); }, [look]);
  useEffect(() => {
    void window.mobius.backup?.went().then((w) => {
      if (w) setWent('error' in w ? { ok: false, text: w.error } : { ok: true, text: `Mobius went back to ${whenMade(w.made).replace(/^(Today|Yesterday)/, (d) => d.toLowerCase())}. ${w.files === 0 ? 'Your files were the same.' : `${files(w.files)} changed back; what was there is in backups, in the data folder.`}` });
    });
  }, []);
  const choose = async () => { const next = await window.mobius.backup?.choose(); if (next) setState(next); };
  const when = async (backupWhen: PreferencesSettings['backupWhen']) => {
    // Turned on with nowhere to put it: that is asked next.
    if (backupWhen && !state?.to) { await choose(); if (backupWhen === 'week') await onPreferences({ backupWhen }); } else await onPreferences({ backupWhen });
  };
  return (
    <>
      <Row path={settingPath('storage', 'everything', 'back-up-all')} title="Back up everything" description="Files, threads, accounts’ settings and what Mobius remembers. Never passwords or keys." highlight={highlight === 'back-up-all'}>
        <Select label="Back up everything" hideLabel value={preferences.backupWhen ?? ''} choices={WHEN} onChange={(v) => void when(v as PreferencesSettings['backupWhen'])} />
      </Row>
      <Row path={settingPath('storage', 'everything', 'back-up-to')} title="Where" description={state ? whereItIs(state) : ''} highlight={highlight === 'back-up-to'}>
        <span className="field-inline">
          {state?.to && <Button disabled={state.running || !state.there} onClick={() => void window.mobius.backup?.now().then(setState)}>{state.running ? 'Backing up…' : 'Back up now'}</Button>}
          <Button disabled={state?.running} onClick={() => void choose()}>{state?.to ? 'Change…' : 'Choose…'}</Button>
        </span>
      </Row>
      <Row path={settingPath('storage', 'everything', 'go-back')} title="Go back to a backup" description="See what is in it first. Nothing is replaced until you say so." highlight={highlight === 'go-back'}>
        <Button onClick={() => setChoosing(true)}>Choose…</Button>
        {went && <span className={went.ok ? 'field-ok' : 'field-error'} role={went.ok ? 'status' : 'alert'}>{went.text}</span>}
      </Row>
      {choosing && <GoBack own={state?.root ?? null} onClose={() => setChoosing(false)} />}
    </>
  );
}

/** Which backup, what is in it, and then the one button that goes back. */
function GoBack({ own, onClose }: { /** Where this computer's own backups are. */ own: string | null; onClose: () => void }) {
  const [all, setAll] = useState<BackupMade[] | null>(null);
  const [picked, setPicked] = useState<BackupMade | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void window.mobius.backup?.list().then((found) => { setAll(found); setPicked(found[0] ?? null); }); }, []);
  const elsewhere = async () => {
    const found = await window.mobius.backup?.look();
    if (!found) return;
    setProblem(found.ok ? '' : found.message);
    if (found.ok) { setAll(found.backups); setPicked(found.backups[0] ?? null); }
  };
  const go = async () => {
    if (!picked) return;
    setBusy(true);
    setProblem('');
    const ready = await window.mobius.backup?.goBack(picked.root, picked.id);
    if (ready?.ok) {
      await window.mobius.backup?.restart().catch(() => setProblem('Close Mobius and open it again to go back.'));
      return;
    }
    setBusy(false);
    setProblem(ready?.message ?? 'Going back is not available.');
  };
  const several = new Set(all?.map((b) => b.computer)).size > 1;
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }} title="Go back to a backup" className="go-back"
      description={`Your files, threads and settings become what they were then. Files made since stay, and ${!picked || picked.root === own ? 'what is here now is backed up first, so you can come back to it.' : 'what is replaced is kept in the backups folder of Mobius’s data.'}`}
      actions={<>
        <Button onClick={() => void elsewhere()} disabled={busy}>Look in another folder…</Button>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button kind="primary" disabled={!picked || busy} onClick={() => void go()}>{busy ? 'Getting ready…' : 'Go back and restart'}</Button>
      </>}>
      {all?.length === 0 && <p className="srow-text">There is no backup here. If you have one on another drive, connect it and look there.</p>}
      {!!all?.length && (
        <div className="go-back-list" role="radiogroup" aria-label="Backups">
          {all.map((b) => (
            <label key={b.root + b.id} className="go-back-row">
              <input type="radio" name="go-back" checked={picked === b} disabled={busy} onChange={() => setPicked(b)} />
              <span className="go-back-when">{whenMade(b.made)}{several && <span className="go-back-pc">{b.computer}</span>}</span>
              <span className="go-back-size">{files(b.files)}, {formatBytes(b.bytes)}</span>
            </label>
          ))}
        </div>
      )}
      {picked && <Button kind="quiet" onClick={() => void window.mobius.backup?.open(picked.root)}>Open its folder</Button>}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </Dialog>
  );
}
