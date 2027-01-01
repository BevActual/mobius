import type { ReactNode } from 'react';
import { Button, Checkbox, Menu } from '../../../ui';
import { KIND_WORDS, KINDS, TIME, blankQuestion, timeOf, timeWords, optionsOf, CHECK_WORDS, checksFor, scaleEnds, type Check, type CheckKind, type Form, type Kind, type Question } from './forms-format';

/** Building a form: its questions, and each one opened to change it. */
const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;

/** What is done to a form's questions, each as one change to the form. */
export function questionEdits(form: Form, onChange: (f: Form, typing?: string) => void, onChoose: (id: string | null) => void) {
  const set = (q: Question, typing?: string) => onChange({ ...form, questions: form.questions.map((x) => (x.id === q.id ? q : x)) }, typing ? `${q.id}:${typing}` : undefined);
  const move = (q: Question, by: number) => {
    const i = form.questions.indexOf(q); const j = i + by;
    if (j < 0 || j >= form.questions.length) return;
    const questions = [...form.questions];
    [questions[i], questions[j]] = [questions[j]!, questions[i]!];
    onChange({ ...form, questions });
  };
  const remove = (q: Question) => {
    // Jumps to it go on to the next question instead.
    const questions = form.questions.filter((x) => x.id !== q.id).map((x) => {
      if (!x.go || !Object.values(x.go).includes(q.id)) return x;
      const go = Object.fromEntries(Object.entries(x.go).filter(([, to]) => to !== q.id));
      const { go: _g, ...rest } = x;
      return Object.keys(go).length ? { ...rest, go } : rest;
    });
    onChange({ ...form, questions });
    onChoose(null);
  };
  const copy = (q: Question) => {
    const i = form.questions.indexOf(q);
    const dup = { ...structuredClone(q), id: blankQuestion(form, 'text').id };
    delete dup.go;
    const questions = [...form.questions];
    questions.splice(i + 1, 0, dup);
    onChange({ ...form, questions });
    onChoose(dup.id);
  };
  return { set, move, remove, copy };
}
export type QuestionEdits = ReturnType<typeof questionEdits>;

/** Under an open question: its place, a copy of it, and whether it must be answered. */
export function QuestionFoot({ form, q, edits }: { form: Form; q: Question; edits: QuestionEdits }) {
  const i = form.questions.indexOf(q);
  return (
    <div className="forms-card-foot">
      <Button kind="quiet" disabled={i === 0} onClick={() => edits.move(q, -1)}>Move up</Button>
      <Button kind="quiet" disabled={i === form.questions.length - 1} onClick={() => edits.move(q, 1)}>Move down</Button>
      <Button kind="quiet" onClick={() => edits.copy(q)}>Duplicate</Button>
      <Button kind="quiet" onClick={() => edits.remove(q)}>Delete</Button>
      {q.kind !== 'section' && <span className="forms-card-end"><Checkbox label="Required" checked={!!q.required} onChange={(on) => { const { required: _r, ...rest } = q; edits.set(on ? { ...rest, required: true } : rest); }} /></span>}
    </div>
  );
}

export function Editor({ form, title, chosen, onChoose, onChange, onAdd }: { form: Form; title: string; chosen: string | null; onChoose: (id: string | null) => void; onChange: (f: Form, typing?: string) => void; onAdd: (k: Kind) => void }) {
  const edits = questionEdits(form, onChange, onChoose);
  let n = 0;
  return (
    <div className="forms-page">
      <header className="forms-head">
        <h1 className="forms-title">{title}</h1>
        <textarea className="forms-about" aria-label="What the form is for" rows={2} placeholder="What the form is for (shown under its title)" value={form.description ?? ''}
          onChange={(e) => { const { description: _d, ...rest } = form; onChange(e.target.value ? { ...rest, description: e.target.value } : rest, 'description'); }} />
        {form.quiz && <p className="forms-quiz-line">This form is a quiz: give each question its right answer, and each answer gets a score.</p>}
      </header>
      <ol className="forms-questions" aria-label="Questions">
        {form.questions.map((q) => {
          if (q.kind !== 'section') n += 1;
          const open = chosen === q.id;
          return (
            <li key={q.id} className="forms-card" data-open={open || undefined} data-section={q.kind === 'section' || undefined}
              aria-label={q.title || (q.kind === 'section' ? 'Untitled section' : `Question ${n}`)}
              onFocusCapture={() => { if (!open) onChoose(q.id); }} onClick={() => { if (!open) onChoose(q.id); }}>
              {open ? <QuestionEdit form={form} q={q} number={q.kind === 'section' ? null : n} onSet={edits.set} />
                : <QuestionGlance form={form} q={q} number={q.kind === 'section' ? null : n} />}
              {open && <QuestionFoot form={form} q={q} edits={edits} />}
            </li>
          );
        })}
      </ol>
      <div className="forms-add-row">
        <Menu label="Add a question" entries={KINDS.map((k) => ({ label: KIND_WORDS[k], run: () => onAdd(k), separated: k === 'section' }))}
          trigger={<button type="button" className="forms-add"><Icon><path d="M10 4v12M4 10h12" /></Icon>Add a question</button>} />
      </div>
    </div>
  );
}

/** What a question does that its look doesn't show: where an answer leads, and a quiz's right answer. */
export function QuestionNotes({ form, q }: { form: Form; q: Question }) {
  const jumps = q.go ? Object.entries(q.go) : [];
  const name = (id: string) => (id === 'end' ? 'the end' : form.questions.find((x) => x.id === id)?.title || 'a later question');
  return (
    <>
      {jumps.length > 0 && <p className="forms-glance-kind">{jumps.map(([a, to]) => `If ${a}, go to ${name(to)}`).join(' · ')}</p>}
      {form.quiz && q.answer !== undefined && <p className="forms-glance-kind">Answer: {Array.isArray(q.answer) ? q.answer.join(', ') : q.answer}{q.points !== undefined ? ` · ${q.points} points` : ''}</p>}
    </>
  );
}

function QuestionGlance({ form, q, number }: { form: Form; q: Question; number: number | null }) {
  if (q.kind === 'section') return <div className="forms-glance"><h2 className="forms-section-title">{q.title || 'Untitled section'}</h2>{q.help && <p className="forms-help">{q.help}</p>}</div>;
  return (
    <div className="forms-glance">
      <p className="forms-glance-title"><span className="forms-num">{number}.</span> {q.title || <em className="forms-faint">Untitled question</em>}{q.required && <span className="forms-req" aria-label="required"> *</span>}</p>
      <p className="forms-glance-kind">{KIND_WORDS[q.kind]}{q.choices?.length ? ` · ${(q.kind === 'times' ? q.choices.map(timeWords) : q.choices).join(q.kind === 'rank' ? ' · ' : ', ')}` : ''}{q.kind === 'times' ? ` · ${q.minutes ?? 60} minutes` : ''}{q.kind === 'scale' ? ` · ${scaleEnds(q).join(' to ')}` : ''}</p>
      <QuestionNotes form={form} q={q} />
    </div>
  );
}

export function QuestionEdit({ form, q, number, onSet }: { form: Form; q: Question; number: number | null; onSet: (q: Question, typing?: string) => void }) {
  const later = form.questions.slice(form.questions.indexOf(q) + 1);
  const setKind = (kind: Kind) => {
    const fresh = blankQuestion(form, kind);
    const next: Question = { ...fresh, id: q.id, title: q.title, ...(q.help ? { help: q.help } : {}), ...(q.required && kind !== 'section' ? { required: true } : {}) };
    if ((kind === 'one' || kind === 'many' || kind === 'rank') && q.kind !== 'times' && q.choices?.length) next.choices = q.choices;
    onSet(next);
  };
  const opts = optionsOf(q);
  return (
    <div className="forms-edit">
      <div className="forms-edit-top">
        {number !== null && <span className="forms-num">{number}.</span>}
        <input className="forms-q-title" aria-label={q.kind === 'section' ? "Section's title" : 'Question'} placeholder={q.kind === 'section' ? 'Section title' : 'Question'} autoFocus={!q.title}
          value={q.title} onChange={(e) => onSet({ ...q, title: e.target.value }, 'title')} />
        <select className="forms-select" aria-label="Kind of question" value={q.kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {KINDS.map((k) => <option key={k} value={k}>{KIND_WORDS[k]}</option>)}
        </select>
      </div>
      <input className="forms-q-help" aria-label="Help under the question" placeholder="Help text (optional)" value={q.help ?? ''}
        onChange={(e) => { const { help: _h, ...rest } = q; onSet(e.target.value ? { ...rest, help: e.target.value } : rest, 'help'); }} />
      {q.kind === 'times' && <TimesEdit q={q} onSet={onSet} />}
      {(q.kind === 'one' || q.kind === 'many' || q.kind === 'rank') && (
        <div className="forms-choices" role="group" aria-label="Choices">
          {(q.choices ?? []).map((c, i) => (
            <div key={i} className="forms-choice-edit">
              <span className="forms-mark" data-kind={q.kind} aria-hidden="true" />
              <input aria-label={`Choice ${i + 1}`} value={c} onChange={(e) => onSet({ ...q, choices: (q.choices ?? []).map((x, j) => (j === i ? e.target.value : x)) }, `choice${i}`)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSet({ ...q, choices: [...(q.choices ?? []).slice(0, i + 1), '', ...(q.choices ?? []).slice(i + 1)] }); requestAnimationFrame(() => (e.currentTarget.parentElement?.nextElementSibling?.querySelector('input') as HTMLInputElement | null)?.focus()); } }} />
              <button type="button" className="forms-x" aria-label={`Remove choice ${i + 1}`} title="Remove" onClick={() => onSet({ ...q, choices: (q.choices ?? []).filter((_, j) => j !== i) })}>×</button>
            </div>
          ))}
          <Button kind="quiet" onClick={() => onSet({ ...q, choices: [...(q.choices ?? []), `Option ${(q.choices?.length ?? 0) + 1}`] })}>+ Choice</Button>
          {(q.kind === 'one' || q.kind === 'many') && <Checkbox label="Shuffle the choices for each person" checked={!!q.shuffle} onChange={(on) => { const { shuffle: _s, ...rest } = q; onSet(on ? { ...rest, shuffle: true } : rest); }} />}
        </div>
      )}
      {checksFor(q.kind).length > 0 && <CheckEdit q={q} onSet={onSet} />}
      {q.kind === 'scale' && (
        <div className="forms-scale-edit">
          <label>From <select className="forms-select" aria-label="Scale from" value={scaleEnds(q)[0]} onChange={(e) => onSet({ ...q, min: +e.target.value, max: Math.max(+e.target.value + 1, scaleEnds(q)[1]) })}>{[0, 1].map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
          <label>to <select className="forms-select" aria-label="Scale to" value={scaleEnds(q)[1]} onChange={(e) => onSet({ ...q, max: +e.target.value })}>{[3, 4, 5, 6, 7, 8, 9, 10].map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
          <input aria-label="Word for the low end" placeholder="Low end, like Not likely" value={q.low ?? ''} onChange={(e) => { const { low: _l, ...rest } = q; onSet(e.target.value ? { ...rest, low: e.target.value } : rest, 'low'); }} />
          <input aria-label="Word for the high end" placeholder="High end, like Very likely" value={q.high ?? ''} onChange={(e) => { const { high: _h, ...rest } = q; onSet(e.target.value ? { ...rest, high: e.target.value } : rest, 'high'); }} />
        </div>
      )}
      {(q.kind === 'one' || q.kind === 'yesno') && opts.length > 0 && (
        <details className="forms-branch" open={!!q.go}>
          <summary>Go to a question by answer</summary>
          {opts.map((o) => (
            <label key={o} className="forms-branch-row">
              <span>If <strong>{o || '(empty)'}</strong>, go to</span>
              <select className="forms-select" aria-label={`After ${o}`} value={q.go?.[o] ?? ''} onChange={(e) => {
                const go = { ...(q.go ?? {}) };
                if (e.target.value) go[o] = e.target.value; else delete go[o];
                const { go: _g, ...rest } = q;
                onSet(Object.keys(go).length ? { ...rest, go } : rest);
              }}>
                <option value="">The next question</option>
                {later.map((x) => <option key={x.id} value={x.id}>{x.kind === 'section' ? `Section: ${x.title || 'Untitled'}` : x.title || 'Untitled question'}</option>)}
                <option value="end">The end of the form</option>
              </select>
            </label>
          ))}
        </details>
      )}
      {form.quiz && q.kind !== 'section' && q.kind !== 'file' && q.kind !== 'rank' && q.kind !== 'times' && (
        <div className="forms-key">
          <span className="forms-key-label">Right answer</span>
          {q.kind === 'many' ? (
            <div className="forms-key-many">
              {opts.map((o) => {
                const want = Array.isArray(q.answer) ? q.answer : q.answer ? [q.answer] : [];
                return <Checkbox key={o} label={o} checked={want.includes(o)} onChange={(on) => { const list = on ? [...want, o] : want.filter((x) => x !== o); const { answer: _a, ...rest } = q; onSet(list.length ? { ...rest, answer: opts.filter((x) => list.includes(x)) } : rest); }} />;
              })}
            </div>
          ) : opts.length ? (
            <select className="forms-select" aria-label="Right answer" value={typeof q.answer === 'string' ? q.answer : ''} onChange={(e) => { const { answer: _a, ...rest } = q; onSet(e.target.value ? { ...rest, answer: e.target.value } : rest); }}>
              <option value="">None</option>
              {opts.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : (
            <input aria-label="Right answer" placeholder="The right answer" value={typeof q.answer === 'string' ? q.answer : ''} onChange={(e) => { const { answer: _a, ...rest } = q; onSet(e.target.value ? { ...rest, answer: e.target.value } : rest, 'answer'); }} />
          )}
          <label className="forms-points">Points <input type="number" min={0} aria-label="Points" value={q.points ?? 1} onChange={(e) => { const p = Math.max(0, Number(e.target.value) || 0); const { points: _p, ...rest } = q; onSet(p === 1 ? rest : { ...rest, points: p }, 'points'); }} /></label>
        </div>
      )}
    </div>
  );
}

/** What a good answer looks like: an email, a web address, a length, a range of numbers, or a pattern. */
function CheckEdit({ q, onSet }: { q: Question; onSet: (q: Question, typing?: string) => void }) {
  const c = q.check;
  const set = (next: Check | undefined, typing?: string) => { const { check: _c, ...rest } = q; onSet(next ? { ...rest, check: next } : rest, typing); };
  const bound = (key: 'min' | 'max', raw: string) => {
    if (!c) return;
    const { [key]: _old, ...rest } = c;
    const n = Number(raw);
    set(raw.trim() !== '' && Number.isFinite(n) ? { ...rest, [key]: n } : rest, `check-${key}`);
  };
  let bad = '';
  if (c?.kind === 'pattern' && c.pattern) { try { new RegExp(c.pattern, 'u'); } catch { bad = 'That pattern cannot be read.'; } }
  return (
    <details className="forms-branch forms-check" open={!!c}>
      <summary>Check answers</summary>
      <div className="forms-check-row">
        <select className="forms-select" aria-label="Answers must be" value={c?.kind ?? ''} onChange={(e) => set(e.target.value ? { kind: e.target.value as CheckKind, ...(e.target.value === 'pattern' ? { pattern: '' } : {}) } : undefined)}>
          <option value="">Anything</option>
          {checksFor(q.kind).map((k) => <option key={k} value={k}>{CHECK_WORDS[k]}</option>)}
        </select>
        {(c?.kind === 'length' || c?.kind === 'range') && <>
          <label>{c.kind === 'length' ? 'At least' : 'From'} <input type="number" aria-label={c.kind === 'length' ? 'Fewest characters' : 'Lowest number'} value={c.min ?? ''} onChange={(e) => bound('min', e.target.value)} /></label>
          <label>{c.kind === 'length' ? 'at most' : 'to'} <input type="number" aria-label={c.kind === 'length' ? 'Most characters' : 'Highest number'} value={c.max ?? ''} onChange={(e) => bound('max', e.target.value)} /></label>
        </>}
        {c?.kind === 'pattern' && <input className="forms-check-pattern" aria-label="Pattern" placeholder="A regular expression, like [A-Z]{2}\d{4}" value={c.pattern ?? ''} onChange={(e) => set({ ...c, pattern: e.target.value }, 'check-pattern')} />}
      </div>
      {c && <input className="forms-check-message" aria-label="Message when an answer does not pass" placeholder="Message when it does not pass (optional)" value={c.message ?? ''} onChange={(e) => { const { message: _m, ...rest } = c; set(e.target.value ? { ...rest, message: e.target.value } : rest, 'check-message'); }} />}
      {bad && <p className="forms-check-bad" role="alert">{bad}</p>}
    </details>
  );
}

/** The times a meeting-times question offers: each a date and time, and how long the meeting is. */
function TimesEdit({ q, onSet }: { q: Question; onSet: (q: Question, typing?: string) => void }) {
  const times = q.choices ?? [];
  const after = (t: string | undefined) => {
    if (!t || !TIME.test(t)) return timeOf(new Date(Date.now() + 86_400_000)).slice(0, 11) + '10:00';
    const d = new Date(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1, Number(t.slice(8, 10)) + 1, Number(t.slice(11, 13)), Number(t.slice(14, 16)));
    return timeOf(d);
  };
  return (
    <div className="forms-choices" role="group" aria-label="Times">
      {times.map((t, i) => (
        <div key={i} className="forms-choice-edit">
          <input type="datetime-local" aria-label={`Time ${i + 1}`} value={t} onChange={(e) => { if (TIME.test(e.target.value)) onSet({ ...q, choices: times.map((x, j) => (j === i ? e.target.value : x)) }); }} />
          <button type="button" className="forms-x" aria-label={`Remove time ${i + 1}`} title="Remove" onClick={() => onSet({ ...q, choices: times.filter((_, j) => j !== i) })}>×</button>
        </div>
      ))}
      <div className="forms-times-foot">
        <Button kind="quiet" onClick={() => onSet({ ...q, choices: [...times, after(times[times.length - 1])] })}>+ Time</Button>
        <label>Meeting length <select className="forms-select" aria-label="Meeting length" value={q.minutes ?? 60} onChange={(e) => { const m = Number(e.target.value); const { minutes: _m, ...rest } = q; onSet(m === 60 ? rest : { ...rest, minutes: m }); }}>
          {[15, 30, 45, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m} minutes` : `${m / 60} hour${m === 60 ? '' : 's'}`}</option>)}
        </select></label>
      </div>
    </div>
  );
}
