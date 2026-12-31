import { useEffect, useMemo, useRef, useState } from 'react';
import { useDictation } from '../../composer/useDictation';
import { FootField } from '../../ui';
import { columnsOf, readLabels } from './DbParts';
import { condWords, exampleFor, findIn, knownOf, type Known } from './db-find';
import { COND_OPS, pageQuery, type Cond } from './db-view';
import type { DatabasesState } from './useDatabases';
import './db-desk.css';

const MIC = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.5" y="3" width="5" height="8.5" rx="2.5" /><path d="M4.8 9.5a5.2 5.2 0 0 0 10.4 0M10 14.7V17" /></svg>;
const X = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6.5 6.5 7 7M13.500 6.500l-7 7" /></svg>;
/** Typing settles for a moment before the rows are read again. */
const SETTLE_MS = 200;

/**
 * Find rows in words, at the table's foot. What was understood stands over the field while it is typed and the rows
 * follow; Enter keeps it as the table's conditions, each of which can be taken away again.
 */
export function DbFind({ db, onEdit }: { db: DatabasesState; onEdit: () => void }) {
  const [typed, setTyped] = useState('');
  const [known, setKnown] = useState<Known | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const { state, problem, toggle } = useDictation((said) => { setTyped((t) => (t.trim() ? `${t.trimEnd()} ${said}` : said).trim()); field.current?.focus(); });
  // What the table holds, from its first thousand rows: read when it opens, and again when someone comes to find.
  const columns = columnsOf(db);
  const read = async () => {
    const api = window.mobius.databases;
    const name = db.open, table = db.table;
    if (!api || !name || !table) return;
    const got = await api.query(name, pageQuery({ name: table, columns }, 0));
    if (!got.ok) return;
    const labels = await readLabels(name, got.columns.map((c) => columns.find((x) => x.name === c)?.link), got.rows);
    if (live.current) setKnown(knownOf(table, got.columns, columns, got.rows, labels));
  };
  const live = useRef(true);
  const shape = columns.map((c) => `${c.name}:${c.type}:${c.link ?? ''}`).join();
  useEffect(() => { live.current = true; void read(); return () => { live.current = false; }; }, [shape]); // eslint-disable-line react-hooks/exhaustive-deps
  const found = useMemo(() => (typed.trim() && known ? findIn(typed, known) : null), [typed, known]);

  // The rows follow what is typed, over what the table already shows by; leaving it unfinished puts that back.
  const kept = useRef<string | null>(null);
  const back = () => { if (kept.current === null) return; const filter = kept.current; kept.current = null; now.current.setBrowse({ filter, where: now.current.prefs.where }); };
  const now = useRef(db);
  now.current = db;
  useEffect(() => {
    if (!typed.trim()) { back(); return undefined; }
    if (!found) return undefined;
    const t = window.setTimeout(() => {
      kept.current ??= db.browse.filter;
      db.setBrowse({ filter: found.text || kept.current, where: [...db.prefs.where, ...found.where] });
    }, SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [found]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => back, []); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = () => {
    if (!found) return;
    const same = (a: Cond, b: Cond) => a.column === b.column && a.op === b.op && a.value === b.value;
    const filter = found.text || (kept.current ?? db.browse.filter);
    kept.current = null;
    setTyped('');
    db.setWhere([...db.prefs.where, ...found.where.filter((c) => !db.prefs.where.some((w) => same(w, c)))]);
    db.setBrowse({ filter });
  };

  const on = db.prefs.where.filter((c) => columns.some((x) => x.name === c.column) && (!COND_OPS.find((o) => o.op === c.op)?.needsValue || c.value.trim() !== ''));
  const words = found ? found.text || kept.current || '' : db.browse.filter;
  const chip = (key: string, says: string, away?: () => void) => (
    <li key={key} data-new={!away || undefined}>{says}{away && <button type="button" aria-label={`Take away: ${says}`} title="Take away" onClick={away}>{X}</button>}</li>
  );
  const shows = on.length > 0 || words !== '' || (found?.where.length ?? 0) > 0;
  const above = shows || problem ? (
    <>
      {problem && <p className="db-find-problem" role="alert">{problem}</p>}
      {shows && <div className="db-find-now">
        <ul aria-label="Showing rows where">
          {on.map((c, i) => chip(`on${i}`, condWords(c, known), () => db.setWhere(db.prefs.where.filter((w) => w !== c))))}
          {found?.where.map((c, i) => chip(`new${i}`, condWords(c, known)))}
          {words && chip('words', `“${words}”`, found ? undefined : () => db.setBrowse({ filter: '' }))}
        </ul>
        {db.total !== null && <span role="status">{db.total === 1 ? '1 row' : `${db.total.toLocaleString()} rows`}</span>}
        <button type="button" className="db-find-edit" onClick={onEdit}>Edit</button>
      </div>}
    </>
  ) : undefined;
  return (
    <FootField label="Find rows" icon="find" example={state === 'recording' ? 'Listening…' : state === 'transcribing' ? 'Writing down what you said…' : exampleFor(known)} value={typed} onChange={setTyped} onEnter={keep} inputRef={field} above={above}
      end={<button type="button" className="db-find-mic" aria-pressed={state === 'recording'} aria-label={state === 'recording' ? 'Stop listening' : 'Say it'} title={state === 'recording' ? 'Stop listening' : 'Say it instead of typing'} disabled={state === 'transcribing'} onClick={toggle}>{MIC}</button>} />
  );
}
