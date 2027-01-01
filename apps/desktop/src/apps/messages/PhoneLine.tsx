import { useState } from 'react';
import { isNotesFailure } from '@mobius/shared';

const FIELDS = [
  { key: 'name', label: 'What Mobius calls you', type: 'text', placeholder: 'Ana', autoComplete: 'given-name' },
  { key: 'server', label: 'Phone service’s server', type: 'text', placeholder: 'sip.example.com', autoComplete: 'off' },
  { key: 'user', label: 'Phone user name', type: 'text', placeholder: undefined, autoComplete: 'off' },
  { key: 'password', label: 'Phone password', type: 'password', placeholder: undefined, autoComplete: 'off' },
] as const;
const EMPTY = { name: '', server: '', user: '', password: '' };

/** Connecting a phone line (SIP) for Mobius to answer calls on: what the phone service gave the person, typed once. */
export function PhoneLine({ onDone }: { onDone: () => void }) {
  const api = window.mobius.messages;
  const [open, setOpen] = useState(false);
  const [line, setLine] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!open) return <button type="button" className="btn" onClick={() => setOpen(true)}>Connect a phone line…</button>;
  const connect = async () => {
    setBusy(true);
    setProblem(null);
    const got = await api?.phoneConnect?.(line).catch(() => null);
    setBusy(false);
    if (!got || isNotesFailure(got)) { setProblem(got ? got.message : 'A phone line can’t be connected here.'); return; }
    setLine(EMPTY);
    setOpen(false);
    onDone();
  };
  return (
    <form className="messages-matrix" aria-label="Connect a phone line" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
      <span className="slist-sub">Mobius answers the calls that reach this line, says that it is Mobius and writes down what the caller says. It needs a number from a phone service that gives you a SIP account, and your own carrier set to forward calls you miss to that number. Mobius listens and speaks with the voice chosen in Settings, Voice, while this computer is on.</span>
      {FIELDS.map((f, i) => (
        <label key={f.key} className="field compact wide">
          <span>{f.label}</span>
          <input type={f.type} value={line[f.key]} placeholder={f.placeholder} autoComplete={f.autoComplete} autoFocus={i === 0} spellCheck={false} maxLength={200} onChange={(e) => { const { value } = e.target; setLine((l) => ({ ...l, [f.key]: value })); }} />
        </label>
      ))}
      <button type="submit" className="btn" disabled={busy || FIELDS.some((f) => !line[f.key].trim())}>{busy ? 'Connecting…' : 'Connect'}</button>
      <button type="button" className="btn link" onClick={() => { setOpen(false); setProblem(null); }}>Cancel</button>
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </form>
  );
}
