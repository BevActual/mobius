import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PreferencesSettings } from '@mobius/shared';
import { APP_ICONS } from './Rail';
import type { AppId } from './apps';
import type { HubTarget } from './search-hub';
import { FORESIGHT, KIND_APP, changeForesight, discard, edited, foresightState, kept, leave, putBack, reasons, useForesightState, type Leave, type Ready } from './foresight';
import { keepWork, type KeptWork } from './foresight-keep';
import { useForesightModels, usualOf } from './foresight-models';
import './foresight.css';

export interface ForesightOnHome {
  preferences: Pick<PreferencesSettings, 'foresight' | 'foresightModel' | 'foresightWriter' | 'quickModel' | 'foresightMost'>;
  onPreferences: (change: Partial<PreferencesSettings>) => void;
  onOpenTarget: (target: HubTarget) => void;
  onOpenDrafts: () => void;
  /** Something was put in Drafts or Docs, or taken out again: their lists are read anew. */
  onMoved: (to: Ready['work']['type']) => void;
  /** Settings, at its models. */
  onChooseModel: () => void;
  /** Whether there is anything to look at yet: not before mail, a calendar or money is there. */
  offer: boolean;
}

/** What became of one, held in its place until the person leaves Home, so it can be taken back. */
interface After { item: Ready; at: number; state: 'discarded' | 'left' | 'kept'; learned: Leave | null; others: Ready[]; kept?: KeptWork }

const Icon = ({ app }: { app: AppId }) => <svg viewBox="0 0 20 20" aria-hidden="true" className="desk-glyph" data-app={app}>{APP_ICONS[app]}</svg>;
const iconOf = (r: Ready): AppId => (r.work.type === 'doc' ? 'docs' : KIND_APP[r.kind]);

/** What Keep does, said before it is pressed. */
function keepSays(r: Ready): string {
  if (r.work.type === 'doc') return 'Keep saves it in Docs, in Meetings, and puts it with the event.';
  if (r.work.type === 'message') return `Keep puts it in your chat with ${r.work.name}. Only you can send it.`;
  return r.work.to ? 'Keep puts it in Drafts. Only you can send it.' : 'Keep puts it in Drafts, where you add who it goes to. Only you can send it.';
}

/** The work itself, always the person's to change: what is typed is kept as it is typed. */
function Paper({ item, write }: { item: Ready; write: (el: HTMLTextAreaElement | null) => void }) {
  const { work } = item;
  return (
    <div className="fs-body">
      <div className="fs-paper">
        {work.type === 'mail' && <div className="fs-to"><span><b>To</b> {work.replyTo ? item.aboutLabel : <i>Not filled in yet</i>}</span>{work.subject && <span className="fs-subject">{work.subject}</span>}</div>}
        {work.type === 'doc' && <div className="fs-to"><b>{work.title}</b></div>}
        {work.type === 'message' && <div className="fs-to"><span><b>To</b> {work.name}</span></div>}
        <textarea ref={write} className="fs-text" aria-label={item.title} value={work.body} spellCheck onChange={(e) => { const body = e.target.value; changeForesight((s) => edited(s, item.id, body)); }} />
      </div>
      <div className="fs-foot"><span>{item.from}</span><span>{keepSays(item)}</span></div>
    </div>
  );
}

function Offer({ preferences, onPreferences, onChooseModel }: ForesightOnHome) {
  const models = useForesightModels(preferences);
  const choice = models && (models.chosen(preferences) ?? usualOf(models.choices));
  return (
    <li className="desk-row fs" data-offer>
      <div className="fs-offer">
        <b>Let Mobius get things ready before you ask</b>
        <p>It looks at new mail, today’s meetings and your bills, and puts up to three finished things here each day. You edit, keep or discard them. It never sends, pays or deletes.</p>
        <div className="fs-cost">
          <span>{choice ? `With ${choice.id === 'here' ? choice.label.replace(/^On this computer, /, '').concat(', on this computer') : choice.label}` : models ? 'It needs a model to work with' : 'With your model'}</span>
          {choice && <b>{choice.cost}</b>}
          <button type="button" className="desk-act" onClick={onChooseModel}>{choice || !models ? 'Change…' : 'Choose…'}</button>
        </div>
        <div className="fs-acts">
          <button type="button" className="desk-act" onClick={() => onPreferences({ foresight: 'off' })}>Not now</button>
          <button type="button" className="desk-act" data-primary disabled={!choice} onClick={() => { if (choice) onPreferences({ foresight: 'on', foresightModel: choice.look, foresightWriter: choice.write }); }}>Turn on</button>
        </div>
      </div>
    </li>
  );
}

/**
 * Foresight on Home (docs/design/foresight.md): what Mobius has ready before being asked, right under the greeting. A
 * row opens in place, with the cursor in its words when Edit opens it. Nothing here is anywhere else until it is kept.
 */
export function Foresight(props: ForesightOnHome) {
  const { preferences, onOpenTarget, onOpenDrafts, onMoved } = props;
  const { ready } = useForesightState();
  const [open, setOpen] = useState<string | null>(null);
  const [after, setAfter] = useState<readonly After[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ id: string; words: string } | null>(null);
  const [said, setSaid] = useState('');
  const text = useRef<HTMLTextAreaElement | null>(null);
  const list = useRef<HTMLUListElement>(null);
  // Edit, pressed on a closed row: the cursor goes in once its words are on the page.
  const writing = useRef(false);
  useEffect(() => { if (open && writing.current) { writing.current = false; text.current?.focus(); } }, [open]);
  /** The keyboard goes on from the row that was acted on, not from the top of the page. */
  const focusRow = (id: string, pick = 'button') => requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`li[data-id="${CSS.escape(id)}"] ${pick}`)?.focus());

  if (preferences.foresight === '') return props.offer ? <Shell><Offer {...props} /></Shell> : null;
  // What is ready, with those just kept or discarded held where they were.
  const rows: (Ready | After)[] = preferences.foresight === 'on' ? [...ready] : [];
  for (const a of [...after].sort((x, y) => x.at - y.at)) rows.splice(Math.min(a.at, rows.length), 0, a);
  if (rows.length === 0) return null;

  const edit = (r: Ready) => { if (open === r.id) text.current?.focus(); else { writing.current = true; setOpen(r.id); } };
  const place = (id: string) => rows.findIndex((x) => 'id' in x && x.id === id);
  const settle = (a: After) => { setOpen((o) => (o === a.item.id ? null : o)); setAfter((all) => [...all.filter((x) => x.item.id !== a.item.id), a]); };
  const drop = (id: string) => setAfter((all) => all.filter((x) => x.item.id !== id));

  const doDiscard = (id: string) => {
    const was = foresightState(), item = was.ready.find((r) => r.id === id), at = place(id);
    if (!item) return;
    const { state, learned } = discard(was, id, Date.now());
    changeForesight(() => state);
    settle({ item, at, state: learned ? 'left' : 'discarded', learned, others: was.ready.filter((r) => r.id !== id && !state.ready.includes(r)) });
    setSaid(learned ? `Discarded. Mobius will leave out ${learned.label} from now on` : `Discarded ${item.title}`);
    focusRow(id);
  };
  const less = (a: After, l: Leave) => {
    const was = foresightState(), next = leave(was, l);
    changeForesight(() => next);
    settle({ ...a, state: 'left', learned: l, others: was.ready.filter((r) => !next.ready.includes(r)) });
    setSaid(`Mobius will leave out ${l.label} from now on`);
    focusRow(a.item.id);
  };
  const undo = async (a: After) => {
    setBusy(a.item.id);
    try { await a.kept?.undo(); } catch { setSaid('It could not be taken back'); setBusy(null); return; }
    if (a.kept) onMoved(a.item.work.type);
    changeForesight((s) => putBack(s, a.item, a.at, a.learned, a.others));
    drop(a.item.id);
    setBusy(null);
    setSaid(`${a.item.title} is back`);
    focusRow(a.item.id);
  };
  const doKeep = async (id: string) => {
    // As it is now, with what was typed a moment ago.
    const item = foresightState().ready.find((r) => r.id === id), at = place(id);
    if (!item || busy) return;
    setBusy(id);
    setProblem(null);
    const result = await keepWork(item, window.mobius).catch(() => ({ error: 'It could not be kept.' }));
    setBusy(null);
    if ('error' in result) { setProblem({ id, words: result.error }); return; }
    onMoved(item.work.type);
    changeForesight((s) => kept(s, item, Date.now()));
    settle({ item, at, state: 'kept', learned: null, others: [], kept: result });
    setSaid(`${item.title}: ${result.said}`);
    focusRow(id);
  };

  const gone = (a: After) => (
    <li key={a.item.id} data-id={a.item.id} className="desk-row fs" aria-label={a.item.title}>
      <div className="fs-why">
        <span className="fs-said">{a.state === 'kept' ? <><b>{a.item.title}</b> {a.kept!.said}</> : a.state === 'left' ? `Mobius will leave out “${a.learned!.label}” from now on` : 'Discarded. Less of this?'}</span>
        {a.state === 'discarded' && <>
          <button type="button" className="desk-act" onClick={() => { drop(a.item.id); setSaid('Discarded'); }}>Just this one</button>
          {reasons(a.item, Date.now()).map((l) => <button key={l.by} type="button" className="desk-act" onClick={() => less(a, l)}>{l.label}</button>)}
        </>}
        {a.kept && <button type="button" className="desk-act" aria-label={`Open ${a.item.title}`} onClick={() => (a.kept!.open === 'drafts' ? onOpenDrafts() : onOpenTarget(a.kept!.open))}>Open</button>}
        <button type="button" className="desk-act fs-quiet" disabled={busy === a.item.id} aria-label={`Undo ${a.state === 'kept' ? 'keeping' : 'discarding'} ${a.item.title}`} onClick={() => void undo(a)}>Undo</button>
      </div>
    </li>
  );
  const row = (r: Ready) => {
    const shown = open === r.id;
    return (
      <li key={r.id} data-id={r.id} className="desk-row fs" data-open={shown || undefined} onKeyDown={(e) => { if (e.key === 'Escape' && shown) { e.stopPropagation(); setOpen(null); focusRow(r.id); } }}>
        <div className="fs-top">
          <button type="button" className="desk-open" aria-expanded={shown} aria-label={`${r.title}: ${r.why}`} title={shown ? undefined : r.why} onClick={() => setOpen(shown ? null : r.id)}>
            <Icon app={iconOf(r)} />
            <span className="desk-name">{r.title}</span>
            <span className="desk-text">{r.why}</span>
          </button>
          <button type="button" className="desk-act" aria-label={`Edit ${r.title}`} onClick={() => edit(r)}>Edit</button>
          <button type="button" className="desk-act" disabled={busy === r.id} aria-label={`Discard ${r.title}`} onClick={() => doDiscard(r.id)}>Discard</button>
          <button type="button" className="desk-act" data-primary={shown || undefined} disabled={busy === r.id || !r.work.body.trim()} aria-label={`Keep ${r.title}`} title={keepSays(r)} onClick={() => void doKeep(r.id)}>Keep</button>
        </div>
        {shown && <Paper item={r} write={(el) => { text.current = el; }} />}
        {problem?.id === r.id && <p className="fs-problem" role="alert">{problem.words}</p>}
      </li>
    );
  };
  return <Shell note={rows.some((r) => 'id' in r) ? 'Ready for you' : undefined} said={said} list={list}>{rows.map((r) => ('id' in r ? row(r) : gone(r)))}</Shell>;
}

function Shell({ note, said, list, children }: { note?: string | undefined; said?: string; list?: React.Ref<HTMLUListElement>; children: ReactNode }) {
  return (
    <div className="desk-group desk-foresight" role="group" aria-label={FORESIGHT}>
      <h3 className="desk-head">{FORESIGHT}{note && <span className="fs-n">{note}</span>}</h3>
      <span className="sr-only" role="status">{said}</span>
      <ul ref={list} className="desk-rows">{children}</ul>
    </div>
  );
}
