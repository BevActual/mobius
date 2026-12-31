import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Segmented } from '../../../ui';
import { timeWords, columnsOf, optionsOf, answersWhere, filterable, summarise, type Form, type Question, type Summary, type Table } from './forms-format';

/** What came back: summed up, one by one, as a table, and big for a room. */
export function AnswersView({ form, table: all, loading, onSend, onFill, onSave, onPresent, onAddEvent, onDelete, first = 'summary' }: { form: Form; table: Table; loading: boolean; /** How they show to start with. */ first?: 'summary' | 'each'; onSend: () => void; onFill: () => void; onSave: () => void; onPresent: () => void; onAddEvent: (q: Question, time: string) => void; onDelete: (row: string[]) => void }) {
  const [show, setShow] = useState<'summary' | 'one' | 'each'>(first);
  const [where, setWhere] = useState('');
  const [at, setAt] = useState(0);
  const narrowers = filterable(form);
  const [whereQ, whereChoice] = where ? [where.slice(0, where.indexOf('\n')), where.slice(where.indexOf('\n') + 1)] : ['', ''];
  const table = whereQ && narrowers.some((q) => q.id === whereQ) ? answersWhere(form, all, whereQ, whereChoice) : all;
  if (loading) return null;
  const goes = form.send ? ('sheet' in form.send ? `Each answer also goes to Sheets: ${form.send.sheet.workbook} › ${form.send.sheet.sheet}.` : `Each answer also goes to the database ${form.send.database.name}, table ${form.send.database.table}.`) : 'Answers are kept beside the form as a CSV.';
  if (!all.rows.length) {
    return (
      <div className="forms-page forms-welcome">
        <h2>No answers yet</h2>
        <p>Fill the form in here, or save it as a web page and send it to people: their answers come back as small files you bring in. {goes}</p>
        <div className="forms-welcome-actions"><Button kind="primary" onClick={onFill}>Fill it in</Button><Button onClick={onSave}>Save as a web page</Button><Button kind="quiet" onClick={onSend}>Send answers to…</Button></div>
      </div>
    );
  }
  const scores = form.quiz ? table.rows.map((r) => r[table.columns.indexOf('Score')] ?? '').map((s) => s.split('/').map(Number)).filter((p) => p.length === 2 && p[1]! > 0) : [];
  const mean = scores.length ? scores.reduce((a, [g, o]) => a + g! / o!, 0) / scores.length : 0;
  return (
    <div className="forms-page forms-answers">
      <div className="forms-answers-head">
        <h2>{table === all ? '' : `${table.rows.length} of `}{all.rows.length} answer{all.rows.length === 1 ? '' : 's'}</h2>
        <Segmented label="Answers as" value={show} onChange={setShow} choices={[{ value: 'summary', label: 'Summary' }, { value: 'one', label: 'One by one' }, { value: 'each', label: 'Table' }]} />
        {narrowers.length > 0 && (
          <select className="forms-select forms-where-pick" aria-label="Only answers where" value={where} onChange={(e) => { setWhere(e.target.value); setAt(0); }}>
            <option value="">All answers</option>
            {narrowers.map((q) => <optgroup key={q.id} label={q.title || 'Untitled question'}>{optionsOf(q).map((o) => <option key={o} value={`${q.id}\n${o}`}>{`${q.title || 'Untitled question'}: ${o}`}</option>)}</optgroup>)}
          </select>
        )}
        <Button onClick={onPresent} title="Show the results big, one question at a time, for a room or a call">Present</Button>
      </div>
      <p className="forms-where">{goes} <Button kind="quiet" onClick={onSend}>Change…</Button></p>
      {form.quiz && scores.length > 0 && <p className="forms-score">Average score {Math.round(mean * 100)}%</p>}
      {table.rows.length === 0 ? <p className="forms-where">No answers match.</p> : show === 'one' ? (
        <OneAnswer form={form} table={table} at={Math.min(at, table.rows.length - 1)} onAt={setAt} onDelete={onDelete} />
      ) : show === 'summary' ? (
        <div className="forms-summary">
          {summarise(form, table).map(({ question, summary }) => <SummaryCard key={question.id} q={question} s={summary} onAddEvent={onAddEvent} />)}
        </div>
      ) : (
        <div className="forms-table-wrap">
          <table className="forms-table" aria-label="Answers">
            <thead><tr>{table.columns.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr></thead>
            <tbody>{[...table.rows].reverse().map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} title={c}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** The answers one person gave, newest first, with a way to delete one (a test answer, a double). */
function OneAnswer({ form, table, at, onAt, onDelete }: { form: Form; table: Table; at: number; onAt: (i: number) => void; onDelete: (row: string[]) => void }) {
  const newest = [...table.rows].reverse();
  const row = newest[at]!;
  const titles = columnsOf(form).slice(form.quiz ? 2 : 1);
  const asked = form.questions.filter((q) => q.kind !== 'section');
  const cell = (name: string) => { const i = table.columns.indexOf(name); return i < 0 ? '' : row[i] ?? ''; };
  // Columns the form no longer asks (a question renamed or taken out) still show, after the rest.
  const gone = table.columns.filter((c) => c !== 'Submitted' && c !== 'Score' && !titles.includes(c) && cell(c));
  return (
    <div className="forms-one">
      <div className="forms-one-head">
        <Button kind="quiet" disabled={at === 0} onClick={() => onAt(at - 1)} title="A newer answer">‹ Newer</Button>
        <span className="forms-one-n" role="status">Answer {at + 1} of {newest.length} · {cell('Submitted')}{form.quiz && cell('Score') ? ` · score ${cell('Score')}` : ''}</span>
        <Button kind="quiet" disabled={at >= newest.length - 1} onClick={() => onAt(at + 1)} title="An older answer">Older ›</Button>
        <Button kind="quiet" onClick={() => onDelete(row)} title="Take this answer out of the form's answers">Delete answer</Button>
      </div>
      <dl className="forms-one-list" aria-label="This answer">
        {asked.map((q, i) => <div key={q.id} className="forms-one-row"><dt>{titles[i]}</dt><dd>{cell(titles[i]!) || <span className="forms-faint">No answer</span>}</dd></div>)}
        {gone.map((c) => <div key={c} className="forms-one-row"><dt>{c}</dt><dd>{cell(c)}</dd></div>)}
      </dl>
    </div>
  );
}

/** Who can make each time of a meeting, the best one marked, and that one put in Calendar. */
export function TimesSum({ q, s, onAddEvent }: { q: Question; s: Extract<Summary, { kind: 'times' }>; onAddEvent?: (q: Question, time: string) => void }) {
  return (
    <>
      <ul className="forms-times-sum" aria-label="Who can make each time">
        {s.times.map((t) => (
          <li key={t.time} data-best={t.time === s.best || undefined}>
            <span className="forms-time-when">{timeWords(t.time)}</span>
            <span className="forms-time-count" aria-label={`${t.yes} yes, ${t.maybe} if need be`}><span data-say="yes">{t.yes} yes</span>{t.maybe > 0 && <span data-say="maybe"> · {t.maybe} if need be</span>}</span>
            {t.time === s.best && <span className="forms-best">Best</span>}
          </li>
        ))}
      </ul>
      {s.best && onAddEvent && <Button onClick={() => onAddEvent(q, s.best!)}>Add {timeWords(s.best)} to Calendar</Button>}
    </>
  );
}

export function SummaryCard({ q, s, onAddEvent }: { q: Question; s: Summary; onAddEvent?: (q: Question, time: string) => void }) {
  const counts = s.kind === 'counts' ? s.counts : s.kind === 'numbers' ? s.counts : s.kind === 'ranks' ? s.ranks.map((r) => ({ label: r.label, n: r.points })) : undefined;
  const top = counts ? Math.max(1, ...counts.map((c) => c.n)) : 1;
  return (
    <section className="forms-sum" aria-label={q.title || 'Untitled question'}>
      <h3>{q.title || 'Untitled question'}</h3>
      <p className="forms-sum-n">{s.answered} answered{s.kind === 'numbers' && s.answered ? ` · average ${Math.round(s.mean * 10) / 10}${q.kind === 'number' ? ` · ${s.min} to ${s.max}` : ''}` : ''}</p>
      {counts && (
        <ul className="forms-bars">
          {counts.map((c) => (
            <li key={c.label}><span className="forms-bar-label">{c.label}</span><span className="forms-bar" role="meter" aria-label={`${c.label}`} aria-valuemin={0} aria-valuemax={top} aria-valuenow={c.n}><span style={{ width: `${(c.n / top) * 100}%` }} /></span><span className="forms-bar-n">{c.n}</span></li>
          ))}
        </ul>
      )}
      {s.kind === 'ranks' && s.answered > 0 && <p className="forms-sum-n">{s.ranks[0]?.label} leads with {s.ranks[0]?.points} points. A first place is worth {Math.max(0, (q.choices?.length ?? 1) - 1)}, the next one less.</p>}
      {s.kind === 'times' && <TimesSum q={q} s={s} onAddEvent={onAddEvent} />}
      {s.kind === 'words' && (s.latest.length ? <ul className="forms-latest">{s.latest.map((w, i) => <li key={i}>{w}</li>)}</ul> : null)}
    </section>
  );
}

/** The results big, one question at a time, for a room or a call; they change as answers come in. */
export function Present({ form, title, table, onClose }: { form: Form; title: string; table: Table; onClose: () => void }) {
  const all = summarise(form, table).filter(({ question }) => question.kind !== 'file');
  const [at, setAt] = useState(0);
  const here = all[Math.min(at, all.length - 1)];
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  return createPortal(
    <div ref={box} className="forms-present" role="dialog" aria-modal="true" aria-label={`Results of ${title}`} tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
        else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); setAt((n) => Math.min(all.length - 1, n + 1)); }
        else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); setAt((n) => Math.max(0, n - 1)); }
      }}>
      <header className="forms-present-head">
        <span>{title} · {table.rows.length} answer{table.rows.length === 1 ? '' : 's'}</span>
        <span className="forms-present-nav">
          <Button kind="quiet" disabled={at <= 0} onClick={() => setAt(at - 1)} aria-label="Previous question">‹</Button>
          <span>{Math.min(at, all.length - 1) + 1} of {all.length}</span>
          <Button kind="quiet" disabled={at >= all.length - 1} onClick={() => setAt(at + 1)} aria-label="Next question">›</Button>
          <Button kind="quiet" onClick={onClose}>Close</Button>
        </span>
      </header>
      {here ? <SummaryCard q={here.question} s={here.summary} /> : <p>No questions.</p>}
    </div>,
    document.body,
  );
}
