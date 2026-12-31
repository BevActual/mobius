import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { MobiusMark } from '../../../common/basics/MobiusMark';
import { dayLabel } from '../../../common/time/dates';
import { TimesSum } from './FormAnswers';
import { QuestionEdit, QuestionFoot, QuestionNotes, questionEdits } from './FormEdit';
import { Field } from './FormFill';
import { lastCame, scaleEnds, summarise, type Form, type Question, type Summary, type Table } from './forms-format';
import './forms-desk.css';

const dayOf = (w: string) => { const at = new Date(`${w}T00:00`); return Number.isNaN(at.getTime()) ? w : dayLabel(at, { weekday: 'short' }); };
const round = (n: number) => String(Math.round(n * 10) / 10);
const people = (n: number) => `${n} answer${n === 1 ? '' : 's'}`;

/**
 * A form with the Desk on (docs/design/apps-and-the-desk.md): the form in the middle as people see it, and what they
 * answered beside each question. The chosen question is changed where it stands.
 */
export function FormsDesk({ form, title, chosen, table, onChoose, onChange, onAnswers, onAddEvent, onSumUp }: {
  form: Form;
  title: string;
  chosen: string | null;
  /** Null while the answers are read. */
  table: Table | null;
  onChoose: (id: string | null) => void;
  onChange: (f: Form, typing?: string) => void;
  onAnswers: () => void;
  onAddEvent: (q: Question, time: string) => void;
  /** Asks Mobius what the written answers to a question say. Only ever from its button. */
  onSumUp?: (q: Question) => void;
}) {
  const edits = questionEdits(form, onChange, onChoose);
  const total = table?.rows.length ?? 0;
  const sums = new Map(table && total ? summarise(form, table).map((s) => [s.question.id, s.summary]) : []);
  const last = table ? lastCame(table) : '';
  // The question pressed stays under the pointer while the one open above it closes.
  const list = useRef<HTMLOListElement>(null);
  const was = useRef<{ id: string; top: number } | null>(null);
  const card = (id: string) => list.current?.querySelector<HTMLElement>(`[data-question="${CSS.escape(id)}"]`);
  const choose = (id: string) => {
    if (id === chosen) return;
    const top = card(id)?.getBoundingClientRect().top;
    if (top !== undefined) was.current = { id, top };
    onChoose(id);
  };
  useLayoutEffect(() => {
    const held = was.current;
    was.current = null;
    const now = held && held.id === chosen ? card(held.id)?.getBoundingClientRect().top : undefined;
    if (held && now !== undefined) list.current?.closest('.forms-main')?.scrollBy({ top: now - held.top, behavior: 'instant' });
  }, [chosen]);
  const keys = (e: KeyboardEvent<HTMLElement>, id: string) => {
    if (e.key === 'Escape' && chosen === id && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); e.currentTarget.focus(); onChoose(null); }
    else if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); choose(id); }
  };
  return (
    <div className="forms-sheet" data-answers={total > 0 || undefined} onClick={(e) => { if (!(e.target as Element).closest('.forms-ask, .forms-back, .forms-top')) onChoose(null); }}>
      <div className="forms-pair forms-top">
        <header className="forms-head">
          <h1 className="forms-title">{title}</h1>
          <textarea className="forms-about" aria-label="What the form is for" rows={1} placeholder="What the form is for" value={form.description ?? ''}
            onChange={(e) => { const { description: _d, ...rest } = form; onChange(e.target.value ? { ...rest, description: e.target.value } : rest, 'description'); }} />
          {form.quiz && <p className="forms-quiz-line">A quiz: each answer gets a score.</p>}
          {total > 0 && <button type="button" className="forms-to-answers" onClick={onAnswers}>{people(total)}</button>}
        </header>
        {table && <div className="forms-count">
          <strong>{total ? people(total) : 'No answers yet'}</strong>
          <span>{total ? last && `The last came ${last}` : 'Share it, or fill it in yourself.'}</span>
        </div>}
      </div>
      <ol className="forms-asks" aria-label="Questions" ref={list}>
        {form.questions.map((q, i) => {
          const open = chosen === q.id, sum = sums.get(q.id), name = q.title || (q.kind === 'section' ? 'Untitled section' : `Question ${i + 1}`);
          return (
            <li key={q.id} className="forms-pair" aria-label={name}>
              <div className="forms-ask" data-question={q.id} data-chosen={open || undefined} data-section={q.kind === 'section' || undefined} role="group" aria-label={open ? `Changing ${name}` : `Change ${name}`}
                tabIndex={0} onClick={() => choose(q.id)} onKeyDown={(e) => keys(e, q.id)}>
                {open ? <><QuestionEdit form={form} q={q} number={null} onSet={edits.set} /><QuestionFoot form={form} q={q} edits={edits} /></> : <Asked form={form} q={q} />}
              </div>
              {sum && <section className="forms-back" aria-label={`Answers to ${name}`}><Back q={q} s={sum} total={total} onAddEvent={onAddEvent} onSumUp={onSumUp} /></section>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** A question as whoever fills the form in sees it; it is not answered here. */
function Asked({ form, q }: { form: Form; q: Question }) {
  if (q.kind === 'section') return <><h2 className="forms-section-title">{q.title || 'Untitled section'}</h2>{q.help && <p className="forms-help">{q.help}</p>}</>;
  return (
    <>
      <p className="forms-ask-title">{q.title || <span className="forms-faint">Untitled question</span>}{q.required && <span className="forms-req" aria-label="required"> *</span>}</p>
      {q.help && <p className="forms-help">{q.help}</p>}
      <div className="forms-ask-field" inert><Field empty="Their answer" q={{ ...q, shuffle: false }} value={undefined} onValue={() => {}} onFile={() => {}} /></div>
      <QuestionNotes form={form} q={q} />
    </>
  );
}

/** What came back for one question: counts, an average or the latest words, all from the answers themselves. */
function Back({ q, s, total, onAddEvent, onSumUp }: { q: Question; s: Summary; total: number; onAddEvent: (q: Question, time: string) => void; onSumUp?: (q: Question) => void }) {
  if (!s.answered) return <p className="forms-back-few">Nobody answered this yet.</p>;
  const some = s.answered < total ? <p className="forms-back-few">{s.answered} of {total} answered this.</p> : null;
  if (s.kind === 'times') return <><TimesSum q={q} s={s} onAddEvent={onAddEvent} />{some}</>;
  if (s.kind === 'counts' || s.kind === 'ranks') {
    const bars = s.kind === 'counts' ? [...s.counts].sort((a, b) => b.n - a.n) : s.ranks.map((r) => ({ label: r.label, n: r.points }));
    const top = Math.max(1, ...bars.map((b) => b.n));
    return (
      <>
        <ul className="forms-back-bars">
          {bars.map((b) => <li key={b.label}><span title={b.label}>{b.label}</span><i role="meter" aria-label={b.label} aria-valuemin={0} aria-valuemax={top} aria-valuenow={b.n}><b style={{ width: `${(b.n / top) * 100}%` }} /></i><span>{b.n}</span></li>)}
        </ul>
        {s.kind === 'ranks' && <p className="forms-back-few">Points: a first place is worth {Math.max(0, (q.choices?.length ?? 1) - 1)}, the next one less.</p>}
        {some}
      </>
    );
  }
  if (s.kind === 'numbers') {
    const scale = q.kind === 'scale';
    return (
      <>
        <p className="forms-back-mean"><strong>{round(s.mean)}</strong><span>
          {scale ? `out of ${scaleEnds(q)[1]}.` : 'on average.'}<br />
          {s.min === s.max ? (s.answered > 1 ? `Everybody gave ${s.min}.` : 'From one answer.') : scale ? `Nobody gave less than ${s.min}.` : `From ${s.min} to ${s.max}.`}
        </span></p>
        {some}
      </>
    );
  }
  return (
    <>
      <ul className="forms-back-words">{s.latest.slice(0, 3).map((w, i) => <li key={i} title={w}>{q.kind === 'long' ? `“${w}”` : q.kind === 'date' ? dayOf(w) : w}</li>)}</ul>
      {s.answered > 3 ? <p className="forms-back-few">The latest of {s.answered}.</p> : some}
      {q.kind === 'long' && s.answered > 2 && onSumUp && <button type="button" className="forms-sum-up" onClick={() => onSumUp(q)}><MobiusMark size={14} />Ask what they say</button>}
    </>
  );
}
