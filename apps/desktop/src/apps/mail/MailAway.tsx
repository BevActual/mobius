import { useEffect, useId, useState } from 'react';
import { isNotesFailure, type MailAccount, type MailAway, type MailAwayState } from '@mobius/shared';
import { Button, DateField, Dialog, Select, Switch, TextField } from '../../ui';

/** A day as the mail server keeps it (YYYY-MM-DD, this computer's calendar), and back. */
export const dayText = (d: Date | null): string | null => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null);
export const dayOf = (s: string | null): Date | null => {
  const m = s ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
};

/** The away reply in one line, for the toolbar's tooltip and the window's status: on, and until when. */
export function awayLine(a: MailAway): string {
  if (!a.on) return 'Off';
  const day = (s: string | null) => dayOf(s)?.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const from = day(a.start);
  const to = day(a.end);
  return from && to ? `On from ${from} to ${to}` : to ? `On until ${to}` : from ? `On from ${from}` : 'On';
}

const ONCE_EVERY = [{ value: '1', label: 'Every day' }, { value: '3', label: 'Every 3 days' }, { value: '7', label: 'Every week' }, { value: '14', label: 'Every 2 weeks' }];

/**
 * The away reply ("Vacation responder"), set on the account's own mail server, which answers while you're away, with
 * Mobius open or not. Mobius never sends mail itself: it only writes the server the reply and when to send it. A
 * service that keeps its away reply in its own web settings (Gmail, iCloud) is told where to go instead.
 */
export function AwayDialog({ accounts, onClose }: { accounts: readonly MailAccount[]; onClose: () => void }) {
  const api = window.mobius.mail;
  const [account, setAccount] = useState(accounts[0]?.id ?? '');
  const [state, setState] = useState<MailAwayState | null>(null);
  const [d, setD] = useState<MailAway | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const bodyId = useId();

  useEffect(() => {
    let live = true;
    setState(null);
    setD(null);
    setNote(null);
    const read = api?.away;
    if (!account || !read) return undefined;
    void read(account).then((r) => {
      if (!live) return;
      if (isNotesFailure(r)) { setState({ available: false, why: r.message, dates: false, away: { on: false, subject: '', body: '', start: null, end: null, days: 1 } }); return; }
      setState(r);
      setD(r.away);
    });
    return () => { live = false; };
  }, [account, api]);

  const set = (p: Partial<MailAway>) => setD((x) => (x ? { ...x, ...p } : x));
  const changed = !!d && !!state && JSON.stringify(d) !== JSON.stringify(state.away);
  const save = async () => {
    const write = api?.setAway;
    if (!d || !write) return;
    if (d.on && !d.body.trim()) { setNote('Write the reply first.'); return; }
    setWorking(true);
    const r = await write(account, d);
    setWorking(false);
    if (isNotesFailure(r)) { setNote(r.message); return; }
    setState(r);
    setD(r.away);
    setNote(r.away.on ? `Kept on your mail server. ${awayLine(r.away)}.` : 'Off. Your mail server stops answering.');
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Away reply" className="mail-away-dialog"
      description="Your mail server answers mail while you're away, even with Mobius closed."
      actions={<>
        {state?.available && <Button disabled={!changed || working} onClick={() => void save()}>{working ? 'Saving…' : 'Save'}</Button>}
        <Button kind="primary" onClick={onClose}>Done</Button>
      </>}>
      <div className="mail-away">
        {accounts.length > 1 && <Select label="Account" value={account} choices={accounts.map((a) => ({ value: a.id, label: a.email }))} onChange={setAccount} />}
        {!state && <p className="mail-away-note" role="status">Asking your mail server…</p>}
        {state && !state.available && <p className="mail-away-note" role="status">{state.why}</p>}
        {state?.available && d && (
          <>
            <Switch label="Send an away reply" checked={d.on} onChange={(on) => set({ on })} />
            <TextField label="Subject" placeholder="Away until Monday" maxLength={200} value={d.subject} onChange={(subject) => set({ subject })} />
            <div className="ui-field mail-away-message">
              <label className="ui-field-label" htmlFor={bodyId}>Message</label>
              <div className="ui-field-box">
                <textarea id={bodyId} className="ui-field-input mail-away-body" rows={6} maxLength={4000} spellCheck value={d.body} placeholder="I'm away until Monday and reading mail now and then." onChange={(e) => set({ body: e.target.value })} />
              </div>
            </div>
            {state.dates && (
              <div className="mail-away-days">
                <DateField label="First day" placeholder="From now" value={dayOf(d.start)} onChange={(day) => set({ start: dayText(day) })} />
                <DateField label="Last day" placeholder="Until turned off" value={dayOf(d.end)} onChange={(day) => set({ end: dayText(day) })} />
              </div>
            )}
            <Select label="Answer each sender" value={String(d.days)} choices={ONCE_EVERY.some((c) => c.value === String(d.days)) ? ONCE_EVERY : [...ONCE_EVERY, { value: String(d.days), label: `Every ${d.days} days` }]} onChange={(v) => set({ days: Number(v) })} />
          </>
        )}
        {note && <p className="mail-away-note" role="status">{note}</p>}
      </div>
    </Dialog>
  );
}
