import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Dialog, TextField } from '../../ui';

const LOCK_ICON = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4.5" y="9" width="11" height="8" rx="1.8" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></svg>;

/** A locked note in place of its page: its title, and the password to open it (as Apple Notes shows one). */
export function LockedNote({ title, onUnlock }: { title: string; onUnlock: (password: string) => Promise<boolean> }) {
  const [password, setPassword] = useState('');
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    const ok = await onUnlock(password);
    setBusy(false);
    if (!ok) { setWrong(true); setPassword(''); field.current?.focus(); }
  };
  return (
    <form className="note-locked" aria-label="Locked note" onSubmit={(e) => void submit(e)}>
      <span className="note-locked-icon">{LOCK_ICON}</span>
      <h1 className="note-locked-title">{title || 'Locked note'}</h1>
      <p className="note-locked-line">This note is locked. Enter its password to read it.</p>
      <TextField ref={field} type="password" className="note-locked-field" label="Password" hideLabel placeholder="Password" autoComplete="current-password"
        value={password} error={wrong ? "That password isn't right." : undefined} onChange={(v) => { setPassword(v); setWrong(false); }} />
      <Button kind="primary" type="submit" disabled={!password || busy}>{busy ? 'Opening…' : 'Open note'}</Button>
    </form>
  );
}

/** The password a note is locked with, typed twice; forgotten, the note cannot be read by anyone. */
export function LockDialog({ open, onClose, onLock }: { open: boolean; onClose: () => void; onLock: (password: string) => Promise<void> }) {
  const [first, setFirst] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setFirst(''); setAgain(''); setBusy(false); } }, [open]);
  const differ = again.length > 0 && again !== first;
  const ready = first.length >= 4 && again === first && !busy;
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!ready) return;
    setBusy(true);
    await onLock(first);
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }} title="Lock this note"
      description="Only this password opens it. If it is forgotten, nobody can read the note, Mobius included. Earlier versions of the note are removed."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ready} onClick={() => void submit()}>{busy ? 'Locking…' : 'Lock note'}</Button></>}>
      <form className="note-lock-form" onSubmit={(e) => void submit(e)}>
        <TextField type="password" label="Password" autoComplete="new-password" value={first} onChange={setFirst} autoFocus
          unit={first.length > 0 && first.length < 4 ? 'At least 4' : undefined} />
        <TextField type="password" label="Password again" autoComplete="new-password" value={again} onChange={setAgain}
          error={differ ? 'The two passwords are not the same.' : undefined} />
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
