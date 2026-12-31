import { useMemo, useState } from 'react';
import { Button } from '../../../ui';
import { SummaryCard } from './FormAnswers';
import { sayOn, timeWords, withSay, type Say, isRight, optionsOf, pathOf, problems, scaleEnds, score, shuffled, summarise, type Answers, type Form, type Question, type Table } from './forms-format';

/** Filling a form in, as the people it is sent to see it. */
export function Fill({ form, title, onSubmit, results, onAddEvent }: { form: Form; title: string; onSubmit: (a: Answers, files: Record<string, File>) => Promise<void>; results: Table; onAddEvent: (q: Question, time: string) => void }) {
  const [answers, setAnswers] = useState<Answers>({});
  const [files, setFiles] = useState<Record<string, File>>({});
  const [tried, setTried] = useState(false);
  const [done, setDone] = useState<{ got: number; of: number; right: Set<string>; given: Answers } | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = pathOf(form, answers);
  const wrong = tried ? problems(form, answers) : {};
  const set = (id: string, v: string | string[]) => setAnswers((a) => ({ ...a, [id]: v }));
  const send = async () => {
    setTried(true);
    // A ranking left as it came is still an answer: that order.
    const ranked: Answers = { ...answers };
    for (const q of shown) if (q.kind === 'rank' && !(Array.isArray(ranked[q.id]) && ranked[q.id]!.length)) ranked[q.id] = [...(q.choices ?? [])];
    if (Object.keys(problems(form, ranked)).length) {
      requestAnimationFrame(() => document.querySelector('.forms-fill .forms-wrong')?.closest('.forms-fill-q')?.scrollIntoView({ block: 'center' }));
      return;
    }
    setBusy(true);
    try { await onSubmit(ranked, files); } finally { setBusy(false); }
    const s = score(form, ranked);
    setDone({ ...s, right: new Set(shown.filter((q) => isRight(q, ranked[q.id])).map((q) => q.id)), given: ranked });
  };
  const again = () => { setAnswers({}); setFiles({}); setTried(false); setDone(null); };
  if (done) {
    return (
      <div className="forms-page forms-fill forms-done" role="region" aria-label="Sent">
        <h1 className="forms-title">{title}</h1>
        <p className="forms-thanks">{form.thanks?.trim() || 'Thank you. The answer is saved.'}</p>
        {form.quiz && done.of > 0 && (
          <>
            <p className="forms-score" role="status">Score: {done.got} of {done.of}</p>
            <ul className="forms-marked" aria-label="Marked">
              {form.questions.filter((q) => q.answer !== undefined && q.kind !== 'section' && pathOf(form, done.given).includes(q)).map((q) => (
                <li key={q.id} data-right={done.right.has(q.id) || undefined}>
                  <span className="forms-tick" aria-label={done.right.has(q.id) ? 'right' : 'wrong'}>{done.right.has(q.id) ? '✓' : '✗'}</span>
                  {q.title}{!done.right.has(q.id) && <small>Answer: {Array.isArray(q.answer) ? q.answer.join(', ') : q.answer}</small>}
                </li>
              ))}
            </ul>
          </>
        )}
        {form.poll && results.rows.length > 0 && (
          <div className="forms-summary forms-poll-results" aria-label="Results so far">
            <h2 className="forms-section-title">Results so far · {results.rows.length} answer{results.rows.length === 1 ? '' : 's'}</h2>
            {summarise(form, results).filter(({ question }) => question.kind !== 'text' && question.kind !== 'long' && question.kind !== 'file').map(({ question, summary }) => <SummaryCard key={question.id} q={question} s={summary} onAddEvent={onAddEvent} />)}
          </div>
        )}
        <Button kind="primary" onClick={again}>Fill in again</Button>
      </div>
    );
  }
  return (
    <form className="forms-page forms-fill" aria-label={`Fill in ${title}`} onSubmit={(e) => { e.preventDefault(); void send(); }} noValidate>
      <header className="forms-head">
        <h1 className="forms-title">{title}</h1>
        {form.description && <p className="forms-about-text">{form.description}</p>}
      </header>
      {shown.map((q) => q.kind === 'section' ? (
        <div key={q.id} className="forms-fill-section"><h2 className="forms-section-title">{q.title}</h2>{q.help && <p className="forms-help">{q.help}</p>}</div>
      ) : (
        <fieldset key={q.id} className="forms-fill-q" data-wrong={wrong[q.id] ? true : undefined}>
          <legend className="forms-fill-title">{q.title || 'Untitled question'}{q.required && <span className="forms-req" aria-hidden="true"> *</span>}</legend>
          {q.help && <p className="forms-help">{q.help}</p>}
          <Field q={q} value={answers[q.id]} file={files[q.id]} onValue={(v) => set(q.id, v)} onFile={(f) => { setFiles((x) => { const n = { ...x }; if (f) n[q.id] = f; else delete n[q.id]; return n; }); set(q.id, f?.name ?? ''); }} />
          {wrong[q.id] && <p className="forms-wrong" role="alert">{wrong[q.id]}</p>}
        </fieldset>
      ))}
      <div className="forms-fill-end">
        <Button kind="primary" onClick={() => void send()} disabled={busy || !shown.some((q) => q.kind !== 'section')}>Submit</Button>
        <Button kind="quiet" onClick={again}>Clear</Button>
      </div>
    </form>
  );
}

export function Field({ q, value, file, empty, onValue, onFile }: { q: Question; /** What an empty field for words says. */ empty?: string; value: string | string[] | undefined; file?: File; onValue: (v: string | string[]) => void; onFile: (f: File | null) => void }) {
  const one = typeof value === 'string' ? value : '';
  const label = q.title || 'Untitled question';
  const choiceKey = (q.choices ?? []).join('\n');
  // A shuffling question keeps one order while it is being filled in.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = useMemo(() => (q.shuffle ? shuffled(optionsOf(q)) : optionsOf(q)), [q.kind, q.shuffle, choiceKey]);
  switch (q.kind) {
    case 'long': return <textarea className="forms-input" rows={4} aria-label={label} placeholder={empty} value={one} onChange={(e) => onValue(e.target.value)} />;
    case 'one': case 'yesno': return (
      <div className="forms-options" role="radiogroup" aria-label={label}>
        {shown.map((o) => <label key={o} className="forms-option"><input type="radio" name={q.id} checked={one === o} onChange={() => onValue(o)} /><span>{o}</span></label>)}
      </div>
    );
    case 'many': {
      const list = Array.isArray(value) ? value : [];
      const opts = optionsOf(q);
      return (
        <div className="forms-options">
          {shown.map((o) => <label key={o} className="forms-option"><input type="checkbox" checked={list.includes(o)} onChange={(e) => onValue(opts.filter((x) => (x === o ? e.target.checked : list.includes(x))))} /><span>{o}</span></label>)}
        </div>
      );
    }
    case 'scale': {
      const [lo, hi] = scaleEnds(q);
      return (
        <div className="forms-scale" role="radiogroup" aria-label={label}>
          {q.low && <span className="forms-scale-end">{q.low}</span>}
          {Array.from({ length: hi - lo + 1 }, (_, i) => String(lo + i)).map((v) => (
            <label key={v} className="forms-scale-step"><input type="radio" name={q.id} aria-label={v} checked={one === v} onChange={() => onValue(v)} /><span aria-hidden="true">{v}</span></label>
          ))}
          {q.high && <span className="forms-scale-end">{q.high}</span>}
        </div>
      );
    }
    case 'rank': {
      const order = Array.isArray(value) && value.length ? value : q.choices ?? [];
      const move = (i: number, by: number) => { const next = [...order]; const [c] = next.splice(i, 1); next.splice(i + by, 0, c!); onValue(next); };
      return (
        <ol className="forms-rank" aria-label={label}>
          {order.map((c, i) => (
            <li key={c}>
              <span className="forms-rank-n" aria-hidden="true">{i + 1}</span><span className="forms-rank-label">{c}</span>
              <button type="button" className="forms-x" aria-label={`Move ${c} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="forms-x" aria-label={`Move ${c} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)}>↓</button>
            </li>
          ))}
        </ol>
      );
    }
    case 'times': {
      const list = Array.isArray(value) ? value : [];
      const says: [Say, string][] = [['yes', 'Yes'], ['maybe', 'If need be'], ['no', 'No']];
      return (
        <div className="forms-times" role="group" aria-label={label}>
          {(q.choices ?? []).map((t) => (
            <div key={t} className="forms-time" role="radiogroup" aria-label={timeWords(t)}>
              <span className="forms-time-when">{timeWords(t)}</span>
              {says.map(([say, words]) => (
                <label key={say} className="forms-time-say" data-say={say}><input type="radio" name={`${q.id}-${t}`} checked={sayOn(list, t) === say} onChange={() => onValue(withSay(list, t, say, q.choices ?? []))} /><span>{words}</span></label>
              ))}
            </div>
          ))}
        </div>
      );
    }
    case 'file': return (
      <label className="forms-file">
        <input type="file" aria-label={label} onChange={(e) => { const f = e.target.files?.[0] ?? null; onFile(f && f.size <= 20 * 1024 * 1024 ? f : null); }} />
        <span>{file ? file.name : 'Choose a file (20 MB at most)'}</span>
      </label>
    );
    default: return <input className="forms-input" type={q.kind === 'date' ? 'date' : q.kind === 'number' ? 'number' : 'text'} inputMode={q.check?.kind === 'email' ? 'email' : q.check?.kind === 'link' ? 'url' : undefined} placeholder={empty} step={q.kind === 'number' ? 'any' : undefined} aria-label={label} value={one} onChange={(e) => onValue(e.target.value)} />;
  }
}
