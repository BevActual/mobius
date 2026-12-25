import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { MAIN_BOT_ID, conversationIdFor, isNotesFailure, type DbCell, type DbWork } from '@mobius/shared';
import { Button, ViewSwitch } from '../../ui';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { withoutToolTags } from '../../common/pages/markdown';
import { COND_OPS, showCellIn } from './db-view';
import { dateWords } from './db-look';
import { formulaIn, formulaOf, HOWS, isOp, linksTo, nameFor, ownColumns, partsOf, prettySigns, typedOf, wordsPrompt, type How } from './db-works';
import type { DatabasesState } from './useDatabases';

type Kind = DbWork['kind'];
const KINDS: { id: Kind; name: string }[] = [{ id: 'work', name: 'Work out' }, { id: 'look', name: 'Look up' }, { id: 'add', name: 'Add up' }];

/** A word of the sentence that can be another one. */
function Pick({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return <select className="db-work-pick" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>;
}

/** A formula being typed, each column's name in it tinted. The tint lies behind the words, which stay ordinary text. */
function FormulaField({ value, columns, onChange }: { value: string; columns: readonly string[]; onChange: (v: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const put = (name: string) => {
    const el = field.current;
    const from = el?.selectionStart ?? value.length, to = el?.selectionEnd ?? value.length;
    const before = value.slice(0, from), after = value.slice(to);
    const gap = before && !/[\s([]$/.test(before) ? ' ' : '';
    const next = `${before}${gap}${name}${after}`;
    onChange(next);
    const at = from + gap.length + name.length;
    window.requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at, at); });
  };
  return (
    <>
      <span className="db-formula">
        <span className="db-formula-under" aria-hidden="true">{partsOf(value, columns).map((p, i) => (p.column ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}{'\u200b'}</span>
        <textarea ref={field} rows={1} aria-label="What to work out" placeholder="Qty × Unit price" spellCheck={false} value={value} maxLength={900}
          onChange={(e) => onChange(prettySigns(e.target.value.replace(/\n/g, ' ')))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
      </span>
      <span className="db-work-columns" role="group" aria-label="Put in a column">
        {columns.map((c) => <button key={c} type="button" onClick={() => put(c)}>{c}</button>)}
      </span>
    </>
  );
}

/** A formula said in words: Mobius writes it, and it goes in the field above to be read before it is kept. */
function InWords({ ask, onFormula }: { ask: (words: string) => string; onFormula: (formula: string) => void }) {
  const [words, setWords] = useState('');
  const [state, setState] = useState<'idle' | 'working'>('idle');
  const [problem, setProblem] = useState('');
  const chat = useRef<string | null>(null);
  const stop = () => { const c = chat.current; chat.current = null; if (c) void window.mobius.agent.cancel(c); };
  useEffect(() => {
    const off = window.mobius.agent.onNotification((n) => {
      const mine = chat.current;
      if (!mine || n.method !== 'agent.event' || n.params.conversation !== mine) return;
      const kind = n.params.event.kind;
      if (kind !== 'done' && kind !== 'failed' && kind !== 'cancelled') return;
      chat.current = null;
      setState('idle');
      if (kind !== 'done') { setProblem('Mobius could not answer that. Try again, or write it above.'); return; }
      void window.mobius.agent.history(mine).then((messages) => {
        const last = [...messages].reverse().find((m) => m.role === 'assistant' && m.text);
        const formula = last && last.role === 'assistant' ? formulaIn(withoutToolTags(last.text)) : null;
        if (formula) onFormula(formula); else setProblem('Mobius did not find a formula for that. Say it another way, or write it above.');
        // Only the formula was wanted, so no chat is left behind.
        void window.mobius.agent.deleteConversation(mine);
      }).catch(() => setProblem('Mobius could not answer that. Try again, or write it above.'));
    });
    return () => { off(); stop(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => {
    if (!words.trim() || state === 'working') return;
    const id = conversationIdFor(MAIN_BOT_ID, crypto.randomUUID());
    chat.current = id;
    setProblem('');
    setState('working');
    const sent = await window.mobius.agent.send(id, ask(words), [], { ask: true, app: 'database' }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    if (!sent.ok && chat.current === id) { chat.current = null; setState('idle'); setProblem(sent.error); }
  };
  return (
    <div className="db-work-words">
      <label htmlFor="db-work-words">Or say it in words, and Mobius fills it in</label>
      <span className="db-work-ask" data-working={state === 'working' || undefined}>
        <input id="db-work-words" type="text" placeholder="What each line costs" value={words} maxLength={300} onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void go(); } }} />
        {state === 'working'
          ? <button type="button" className="strip-btn" aria-label="Stop" title="Stop" onClick={() => { stop(); setState('idle'); }}><MobiusMark size={16} turning /></button>
          : <button type="button" className="strip-btn" aria-label="Fill it in" title="Fill it in" disabled={!words.trim()} onClick={() => void go()}><MobiusMark size={16} /></button>}
      </span>
      {problem && <p className="db-work-problem" role="alert">{problem}</p>}
    </div>
  );
}

/**
 * A column that works itself out, made or changed on a card beside the rows: a formula, a column of the row a link points
 * at, or the rows of another table that link here. What it comes to for the first rows shows before it is kept.
 */
export function WorkCard({ db, was, onClose }: { db: DatabasesState; /** The column being changed, or '' for a new one. */ was: string; onClose: () => void }) {
  const tables = useMemo(() => db.list.find((d) => d.name === db.open)?.tables ?? [], [db.list, db.open]);
  const table = db.table ?? '';
  const here = tables.find((t) => t.name === table)?.columns ?? [];
  const [start] = useState(() => here.find((c) => c.name === was)?.works);
  const others = here.filter((c) => c.name !== was);
  const names = others.map((c) => c.name);
  const links = others.filter((c) => c.link);
  const into = linksTo(tables, table);
  const [kind, setKind] = useState<Kind>(start?.kind ?? 'work');
  const [name, setName] = useState(start?.name ?? '');
  const [typed, setTyped] = useState(() => (start?.kind === 'work' ? prettySigns(typedOf(start.formula ?? '', names)) : ''));
  const columnsOf = (t: string) => tables.find((x) => x.name === t)?.columns ?? [];
  const isNumber = (t: string) => /int|real|floa|doub|num|dec/i.test(t);
  // Look up: which link, and which column of the row it points at.
  const [link, setLink] = useState(start?.kind === 'look' ? start.link ?? '' : links[0]?.name ?? '');
  const target = links.find((l) => l.name === link)?.link ?? '';
  const lookable = columnsOf(target);
  const [seen, setSeen] = useState(start?.kind === 'look' ? start.column ?? '' : '');
  const look = lookable.some((c) => c.name === seen) ? seen : (lookable.find((c, i) => i > 0 && !/^id$/i.test(c.name)) ?? lookable[0])?.name ?? '';
  // Add up: whose rows, which column of theirs, and which of them.
  const [from, setFrom] = useState(() => { const at = into.findIndex((l) => l.table === start?.table && l.link === start?.link); return String(Math.max(0, start?.kind === 'add' ? at : 0)); });
  const source = into[Number(from)];
  const [how, setHow] = useState<How>(start?.how ?? 'sum');
  const [added, setAdded] = useState(start?.kind === 'add' ? start.column ?? '' : '');
  const addable = columnsOf(source?.table ?? '').filter((c) => !(c.name === was && source?.table === table));
  const numbers = addable.filter((c) => isNumber(c.type) && !c.link && !/^id$/i.test(c.name));
  const sum = addable.some((c) => c.name === added) ? added : (numbers[numbers.length - 1] ?? addable[0])?.name ?? '';
  const [where, setWhere] = useState<{ column: string; op: string; value: string } | null>(start?.where ?? null);
  const needs = where ? COND_OPS.find((o) => o.op === where.op)?.needsValue ?? true : false;
  const choices = where ? addable.find((c) => c.name === where.column)?.choices : undefined;

  const asked: DbWork | null = kind === 'work' ? (typed.trim() ? { name: '', kind, formula: formulaOf(typed, names) } : null)
    : kind === 'look' ? (target && look ? { name: '', kind, link, column: look } : null)
    : source && (how === 'count' || sum) && !(where && needs && !where.value.trim()) ? { name: '', kind, table: source.table, link: source.link, how, ...(how === 'count' ? {} : { column: sum }), where } : null;
  const called = name.trim() || (asked ? nameFor(asked, names) : '');
  const [now, setNow] = useState<{ rows: [DbCell, DbCell][] } | null>(null);
  const [problem, setProblem] = useState('');
  const key = JSON.stringify(asked);
  // Typing settles for a moment before it is worked out for the first rows.
  useEffect(() => {
    if (!asked || !db.open) { setNow(null); setProblem(''); return undefined; }
    let live = true;
    const t = window.setTimeout(() => {
      void window.mobius.databases?.tryWork?.(db.open!, table, was, asked).then((got) => {
        if (!live) return;
        if (isNotesFailure(got)) { setNow(null); setProblem(got.message); } else { setNow(got); setProblem(''); }
      });
    }, 250);
    return () => { live = false; window.clearTimeout(t); };
  }, [key, db.open, table, db.rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const [refused, setRefused] = useState('');
  const [keeping, setKeeping] = useState(false);
  useEffect(() => { setRefused(''); }, [key, name]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!asked || !called || keeping) return;
    setKeeping(true);
    void db.setWork(was, { ...asked, name: called }).then((why) => { setKeeping(false); if (why) setRefused(why); else onClose(); });
  };
  const decimals = now ? Math.min(2, Math.max(0, ...now.rows.map(([, v]) => (typeof v === 'number' && !Number.isInteger(v) ? 2 : 0)))) : 0;
  const said = (v: DbCell) => (v === null || v === '' ? 'Empty' : dateWords(v) ?? showCellIn(v, decimals));
  const wrong = refused || problem;
  return (
    <form className="db-work" role="dialog" aria-label={was ? `Change ${was}` : 'New column'} onSubmit={submit}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <h2>{was || 'New column'}</h2>
      <ViewSwitch label="Kind of column" views={KINDS} value={kind} onChange={setKind} />
      <input className="db-work-name" autoFocus={!was} type="text" aria-label="Column name" placeholder={called || 'Name'} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      {kind === 'work' && <>
        <FormulaField value={typed} columns={names} onChange={setTyped} />
        <InWords ask={(words) => wordsPrompt(words, table, others)} onFormula={(f) => setTyped(prettySigns(typedOf(f, names)))} />
      </>}
      {kind === 'look' && (links.length > 0
        ? <p className="db-work-says">Show <Pick label="Column to show" value={look} onChange={setSeen}>{lookable.map((c) => <option key={c.name}>{c.name}</option>)}</Pick> of each row’s <Pick label="Link" value={link} onChange={setLink}>{links.map((c) => <option key={c.name}>{c.name}</option>)}</Pick></p>
        : <p className="db-work-says">No column of {table} links to another table yet. Right-click a column’s name and choose “Link to a table…”, then look things up through it.</p>)}
      {kind === 'add' && (source
        ? <p className="db-work-says">
          <Pick label="What to do" value={how} onChange={(v) => setHow(v as How)}>{HOWS.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</Pick>{' '}
          {how !== 'count' && <><Pick label="Column to add up" value={sum} onChange={setAdded}>{addable.map((c) => <option key={c.name}>{c.name}</option>)}</Pick> of </>}the{' '}
          <Pick label="Rows of" value={from} onChange={setFrom}>{into.map((l, i) => <option key={i} value={i}>{into.filter((x) => x.table === l.table).length > 1 ? `${l.table} (${l.link})` : l.table}</option>)}</Pick> that link to each row
          {where && <>, where <Pick label="Only where" value={where.column} onChange={(column) => setWhere({ ...where, column })}>{addable.map((c) => <option key={c.name}>{c.name}</option>)}</Pick>{' '}
            <Pick label="Test" value={where.op} onChange={(op) => { if (isOp(op)) setWhere({ ...where, op }); }}>{COND_OPS.map((o) => <option key={o.op} value={o.op}>{o.name}</option>)}</Pick>{' '}
            {needs && (choices?.length
              ? <Pick label="Value" value={where.value} onChange={(value) => setWhere({ ...where, value })}><option value="">Choose…</option>{choices.map((c) => <option key={c.name}>{c.name}</option>)}</Pick>
              : <input className="db-work-pick" aria-label="Value" placeholder="Value" value={where.value} size={Math.max(6, where.value.length)} onChange={(e) => setWhere({ ...where, value: e.target.value })} />)}</>}
          {' '}<button type="button" className="db-work-more" onClick={() => setWhere(where ? null : { column: (ownColumns(addable).find((c) => c.choices?.length) ?? addable.find((c) => /status|state|stage/i.test(c.name)) ?? addable[0])?.name ?? '', op: 'is', value: '' })}>{where ? 'All of them' : 'Only some…'}</button>
        </p>
        : <p className="db-work-says">No other table links to {table} yet. In the table to add up, right-click a column’s name, choose “Link to a table…” and pick {table}.</p>)}
      {wrong ? <p className="db-work-problem" role="alert">{wrong}</p> : now && now.rows.length > 0 && (
        <div className="db-work-now" role="status" aria-label="What it comes to now">
          <p>Now</p>
          <dl>{now.rows.map(([label, v], i) => <div key={i}><dt>{label === null || label === '' ? 'Untitled' : String(label)}</dt><dd data-empty={v === null || v === '' || undefined}>{said(v)}</dd></div>)}</dl>
        </div>
      )}
      <div className="db-work-foot">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" kind="primary" disabled={!asked || !called || Boolean(problem) || keeping}>{was ? 'Save' : 'Add column'}</Button>
      </div>
    </form>
  );
}
