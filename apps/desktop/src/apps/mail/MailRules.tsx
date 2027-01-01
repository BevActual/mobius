import { useEffect, useState } from 'react';
import { isNotesFailure, type MailCategory, type MailRule } from '@mobius/shared';
import { Button, Dialog, Segmented, Switch, TextField } from '../../ui';

/** A rule being written: what it looks for and what it does, as the form holds it. */
export interface RuleDraft { id?: string; name: string; on: boolean; from: string; to: string; subject: string; words: string; list: boolean; category: MailCategory | ''; read: boolean; flag: boolean; archive: boolean; trash: boolean }

const CATEGORY_NAMES: Record<MailCategory, string> = { primary: 'Primary', transactions: 'Transactions', updates: 'Updates' };
export const emptyRule = (start: Partial<RuleDraft> = {}): RuleDraft => ({ name: '', on: true, from: '', to: '', subject: '', words: '', list: false, category: '', read: false, flag: false, archive: false, trash: false, ...start });

export const draftOf = (r: MailRule): RuleDraft => emptyRule({
  id: r.id, name: r.name, on: r.on, from: r.when.from ?? '', to: r.when.to ?? '', subject: r.when.subject ?? '', words: r.when.words ?? '', list: !!r.when.list,
  category: r.then.category ?? '', read: !!r.then.read, flag: !!r.then.flag, archive: !!r.then.archive, trash: !!r.then.trash,
});

export const ruleOf = (d: RuleDraft): Partial<MailRule> => ({
  ...(d.id ? { id: d.id } : {}), name: d.name.trim(), on: d.on,
  when: { from: d.from.trim(), to: d.to.trim(), subject: d.subject.trim(), words: d.words.trim(), list: d.list },
  then: { ...(d.category ? { category: d.category } : {}), read: d.read, flag: d.flag, archive: d.archive && !d.trash, trash: d.trash },
});

/** Something to look for and something to do: a rule that can be kept. */
export const ruleReady = (d: RuleDraft) => Boolean((d.from.trim() || d.to.trim() || d.subject.trim() || d.words.trim() || d.list) && (d.category || d.read || d.flag || d.archive || d.trash));

/** A rule in a line, as the list shows it: what it looks for, then what it does. */
export function ruleLine(r: MailRule): string {
  const when = [r.when.from && `from ${r.when.from}`, r.when.to && `to ${r.when.to}`, r.when.subject && `subject has “${r.when.subject}”`, r.when.words && `mentions “${r.when.words}”`, r.when.list && 'from a mailing list'].filter(Boolean).join(', ');
  const then = [r.then.category && `to ${CATEGORY_NAMES[r.then.category]}`, r.then.read && 'mark read', r.then.flag && 'flag', r.then.archive && 'archive', r.then.trash && 'delete'].filter(Boolean).join(', ');
  return `${when.charAt(0).toUpperCase()}${when.slice(1)}: ${then}`;
}

/**
 * Mail's rules: the list on the left, the chosen one (or a new one) on the right. Rules run on new mail as it comes;
 * "Run on the inbox now" runs one on what is already there. They file and mark mail; they never send or delete for good.
 */
export function RulesDialog({ start, onClose, onRan }: { /** A new rule to begin with (Make a rule from a message). */ start?: Partial<RuleDraft>; onClose: () => void; onRan?: () => void }) {
  const api = window.mobius.mail;
  const [list, setList] = useState<MailRule[]>([]);
  const [d, setD] = useState<RuleDraft>(() => emptyRule(start));
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void api?.rules?.().then((got) => { if (live && !isNotesFailure(got)) setList(got); });
    return () => { live = false; };
  }, [api]);
  const set = (patch: Partial<RuleDraft>) => { setD((was) => ({ ...was, ...patch })); setNote(null); };
  const save = async (): Promise<MailRule | null> => {
    const kept = await api?.saveRule?.(ruleOf(d));
    if (!kept || isNotesFailure(kept)) { setNote(kept && isNotesFailure(kept) ? kept.message : 'The rule could not be kept.'); return null; }
    setList((was) => (was.some((r) => r.id === kept.id) ? was.map((r) => (r.id === kept.id ? kept : r)) : [...was, kept]));
    setD(draftOf(kept));
    setNote('Kept. It runs on new mail as it comes.');
    return kept;
  };
  const runNow = async () => {
    const kept = await save();
    if (!kept) return;
    const ran = await api?.applyRule?.(kept.id);
    if (!ran || isNotesFailure(ran)) { setNote('The rule could not be run.'); return; }
    setNote(ran.count === 0 ? 'Nothing in the inbox matches it.' : `Done to ${ran.count} message${ran.count === 1 ? '' : 's'} in the inbox.`);
    onRan?.();
  };
  const remove = async () => {
    if (!d.id) return;
    const gone = await api?.deleteRule?.(d.id);
    if (gone && !isNotesFailure(gone)) { setList((was) => was.filter((r) => r.id !== d.id)); setD(emptyRule()); setNote(null); }
  };
  const ready = ruleReady(d);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Rules" wide className="mail-rules-dialog"
      description="When new mail comes, each rule that matches it files it, marks it or moves it. Rules never send mail or delete it for good."
      actions={<>
        {d.id && <Button kind="quiet" onClick={() => void remove()}>Delete rule</Button>}
        <Button disabled={!ready} onClick={() => void runNow()}>Run on the inbox now</Button>
        <Button disabled={!ready} onClick={() => void save()}>{d.id ? 'Save' : 'Add rule'}</Button>
        <Button kind="primary" onClick={onClose}>Done</Button>
      </>}>
      <div className="mail-rules">
        <div className="mail-rules-list">
          <ul aria-label="Rules">
            {list.map((r) => (
              <li key={r.id} data-on={r.id === d.id || undefined} data-off={!r.on || undefined}>
                <button type="button" className="mail-rule-row" onClick={() => { setD(draftOf(r)); setNote(null); }}>
                  <span className="mail-rule-name">{r.name}</span>
                  <span className="mail-rule-line">{r.on ? ruleLine(r) : 'Off'}</span>
                </button>
              </li>
            ))}
          </ul>
          {list.length === 0 && <p className="mail-rules-none">No rules yet.</p>}
          <Button kind="quiet" onClick={() => { setD(emptyRule()); setNote(null); }}>New rule</Button>
        </div>
        <div className="mail-rules-edit">
          <TextField label="Name" placeholder="Made from what it looks for" value={d.name} maxLength={80} onChange={(name) => set({ name })} />
          <fieldset className="mail-rule-part">
            <legend>When mail…</legend>
            <div className="mail-rule-fields">
              <TextField label="From" placeholder="Address, @domain or name" value={d.from} maxLength={200} onChange={(from) => set({ from })} />
              <TextField label="To" placeholder="An address of yours" value={d.to} maxLength={200} onChange={(to) => set({ to })} />
              <TextField label="Subject has" value={d.subject} maxLength={200} onChange={(subject) => set({ subject })} />
              <TextField label="Mentions" placeholder="In the subject or message" value={d.words} maxLength={200} onChange={(words) => set({ words })} />
            </div>
            <Switch label="Only from a mailing list" detail="Newsletters and other mail with an unsubscribe link." checked={d.list} onChange={(list) => set({ list })} />
          </fieldset>
          <fieldset className="mail-rule-part">
            <legend>…do this</legend>
            <Segmented label="Category" value={d.category || 'keep'} onChange={(c) => set({ category: c === 'keep' ? '' : c })}
              choices={[{ value: 'keep', label: 'As it is' }, { value: 'primary', label: 'Primary' }, { value: 'transactions', label: 'Transactions' }, { value: 'updates', label: 'Updates' }]} />
            <Switch label="Mark as read" checked={d.read} onChange={(read) => set({ read })} />
            <Switch label="Flag" checked={d.flag} onChange={(flag) => set({ flag })} />
            <Switch label="Archive (out of the inbox)" checked={d.archive && !d.trash} disabled={d.trash} onChange={(archive) => set({ archive })} />
            <Switch label="Delete (to Trash)" detail="Put back from Trash as ever." checked={d.trash} onChange={(trash) => set({ trash })} />
          </fieldset>
          <Switch label="On" detail="An off rule is kept but does nothing." checked={d.on} onChange={(on) => set({ on })} />
          {note && <p className="mail-rules-note" role="status">{note}</p>}
        </div>
      </div>
    </Dialog>
  );
}
