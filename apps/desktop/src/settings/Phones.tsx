import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { renderSVG } from 'uqr';
import type { PhoneDevice, PhoneFailure, PhoneInvite } from '@mobius/shared';
import { settingPath } from './manifest';
import { Row } from './primitives';
import './phones.css';

/** The page a phone puts on its Home Screen. What a code holds is after the #, which is never sent to whoever serves it. */
export const PHONE_PAGE = 'https://mobiusworkspace.com/phone/';
export const inviteLink = (i: Pick<PhoneInvite, 'computer' | 'relay' | 'code'>) => `${PHONE_PAGE}#${new URLSearchParams({ c: i.computer, w: i.code, r: i.relay }).toString()}`;

const failed = (r: unknown): r is PhoneFailure => typeof r === 'object' && r !== null && (r as { ok?: unknown }).ok === false;
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });

/** One after another: a new code ends the one before, so the code shown must be the one asked for last. */
let turn: Promise<unknown> = Promise.resolve();
const inTurn = <T,>(run: () => Promise<T>): Promise<T> => { const now = turn.then(run); turn = now.catch(() => undefined); return now; };

/** The code, in a sheet of its own. It closes by itself once a phone has used it. */
function ConnectPhone({ known, onClose }: { known: readonly string[]; onClose: (connected?: PhoneDevice) => void }) {
  const phone = window.mobius.phone;
  const [invite, setInvite] = useState<PhoneInvite | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [copied, setCopied] = useState(false);
  const asked = useRef(0);
  const show = useCallback(async () => {
    const n = ++asked.current;
    setProblem(null); setOver(false); setInvite(null); setCopied(false);
    const r = phone ? await inTurn(() => phone.invite()).catch(() => null) : null;
    if (n !== asked.current) return;
    if (!r || failed(r)) setProblem(r?.message ?? 'A code could not be made.'); else setInvite(r);
  }, [phone]);
  useEffect(() => { void show(); return () => { asked.current += 1; if (phone) void inTurn(() => phone.cancelInvite()).catch(() => undefined); }; }, [phone, show]);
  useEffect(() => {
    if (!invite) return undefined;
    const end = window.setTimeout(() => setOver(true), invite.minutes * 60_000);
    const look = window.setInterval(() => {
      void phone?.phones().then((now) => { const one = failed(now) ? undefined : now.find((p) => !known.includes(p.id)); if (one) onClose(one); }).catch(() => undefined);
    }, 1500);
    return () => { window.clearTimeout(end); window.clearInterval(look); };
  }, [phone, invite, known, onClose]);
  const link = invite && inviteLink(invite);
  const picture = useMemo(() => (link ? `data:image/svg+xml,${encodeURIComponent(renderSVG(link, { border: 2 }))}` : ''), [link]);
  return createPortal(
    <div className="cal-modal-layer">
      <div className="cal-editor-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <div className="cal-editor" role="dialog" aria-modal="true" aria-label="Connect a phone" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
          <h2 className="cal-editor-heading">Connect a phone</h2>
          <p className="cal-editor-note">Point the phone’s camera at this and open the link. The page says how to put Mobius on the Home Screen.</p>
          {!problem && <div className="phone-code" aria-busy={!invite}>
            {picture && !over && <img src={picture} alt="A code for the phone to scan" />}
            {over && <button type="button" className="btn" onClick={() => void show()}>Show a new code</button>}
          </div>}
          {!problem && <p className="cal-editor-note" role="status">{over ? 'This code has stopped working.' : invite ? `It works for one phone, for ${invite.minutes} minutes. Don’t show it to anyone else.` : 'Making a code…'}</p>}
          {problem && <p className="field-error" role="alert">{problem}</p>}
          <div className="cal-editor-actions">
            {link && !over && <button type="button" className="btn" onClick={() => { void navigator.clipboard?.writeText(link).then(() => setCopied(true)).catch(() => undefined); }}>{copied ? 'Copied' : 'Copy link'}</button>}
            {problem && <button type="button" className="btn" onClick={() => void show()}>Try again</button>}
            <span className="spacer" />
            <button type="button" className="btn primary" autoFocus onClick={() => onClose()}>Cancel</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Settings › Computers and phones › Phones: connect one, and those connected with Remove (docs/design/phone.md). */
export function Phones({ highlight }: { highlight: boolean }) {
  const phone = window.mobius.phone;
  const [phones, setPhones] = useState<PhoneDevice[]>([]);
  const [connecting, setConnecting] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await phone?.phones().catch(() => null);
    if (!r) return;
    if (failed(r)) setProblem(r.message); else setPhones(r);
  }, [phone]);
  useEffect(() => { void load(); }, [load]);
  const known = useMemo(() => phones.map((p) => p.id), [phones]);
  const close = useCallback((one?: PhoneDevice) => { setConnecting(false); if (one) { setSaid(`${one.name} is connected.`); void load(); } }, [load]);
  if (!phone) return null;
  const remove = async (p: PhoneDevice) => {
    setRemoving(null);
    const r = await phone.remove(p.id).catch(() => null);
    if (!r || failed(r)) setProblem(r?.message ?? 'It could not be removed.'); else { setProblem(null); setSaid(`${p.name} was removed.`); }
    void load();
  };
  return (
    <>
      <Row path={settingPath('sync', 'computers', 'phones')} title="Phones" description="See what waits, ask Mobius, and send it a photo or a voice note from your phone. It needs no account and no server, only this computer on." highlight={highlight}>
        <button type="button" className="btn" onClick={() => { setSaid(''); setConnecting(true); }}>Connect a phone…</button>
        {problem && <p className="field-error" role="alert">{problem}</p>}
        {connecting && <ConnectPhone known={known} onClose={close} />}
      </Row>
      {phones.map((p) => (
        <Row key={p.id} path={`${settingPath('sync', 'computers', 'phones')}/${p.id}`} title={p.name} description={`Connected ${day(p.added)}`}>
          {removing === p.id ? (
            <div className="inline-form">
              <button type="button" className="btn danger" onClick={() => void remove(p)}>Remove</button>
              <button type="button" className="btn" autoFocus onClick={() => setRemoving(null)}>Cancel</button>
            </div>
          ) : <button type="button" className="btn" aria-label={`Remove ${p.name}`} onClick={() => setRemoving(p.id)}>Remove…</button>}
        </Row>
      ))}
      <span className="sr-only" role="status">{said}</span>
    </>
  );
}
