import { useState, type FormEvent } from 'react';
import { Button, TextField, ToolbarControls } from '../../../ui';
import { aboutOf, inCell, linesOf, linesText, lookWider, nearest, READ_ALL, survey, surveyText, wrongWith, type Look, type Placed, type Plan, type Survey } from './survey';
import './survey.css';

const look: Look = async (query, most, wide) => (await window.mobius.papers?.search(query, most, wide)) ?? { ok: false, message: 'Papers are not available here.' };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const papersOf = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'paper' : 'papers'}`;
const open = (p: Placed) => void window.mobius.browser.open(p.url);

/** What to look for: the subject, and the words that stand for each row and column. */
export function SurveyForm({ plan, busy, onChoose, onDone, onCancel }: {
  /** What to begin with: a report's own words, to change them. */
  plan?: Plan | undefined;
  /** Mobius is working on something now. */
  busy: boolean;
  /** Mobius is to choose the rows and columns. */
  onChoose?: (about: string) => void;
  /** The papers, looked up and sorted, as the report's text. */
  onDone: (title: string, text: string) => Promise<void> | void;
  onCancel?: (() => void) | undefined;
}) {
  const [about, setAbout] = useState(plan?.about.join(', ') ?? '');
  const [rows, setRows] = useState(linesText(plan?.rows ?? []));
  const [cols, setCols] = useState(linesText(plan?.cols ?? []));
  const [at, setAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (at) return;
    const words = aboutOf(about), next: Plan = { title: plan?.title || `What has been studied: ${words[0] ?? ''}`, about: words, rows: linesOf(rows), cols: linesOf(cols) };
    const wrong = wrongWith(next);
    if (wrong) { setError(wrong); return; }
    setError(null); setAt('Looking for papers…');
    const got = await survey(next, today(), look, setAt);
    setAt(null);
    if ('error' in got) setError(`${got.error}.`);
    else if (!got.total) setError('No paper has these words. Try fewer, or more usual ones, for what they are about.');
    else await onDone(got.title, surveyText(got));
  };
  const lines = (label: string, value: string, set: (v: string) => void, hint: string) => (
    <label className="survey-lines"><span>{label}</span><textarea value={value} rows={5} spellCheck={false} placeholder={hint} onChange={(e) => set(e.target.value)} /></label>
  );
  return (
    <form className="survey-form" aria-label="What has been studied" onSubmit={(e) => void start(e)}>
      <TextField label="What the papers are about" value={about} onChange={setAbout} placeholder="simple pendulum, physical pendulum" />
      <div className="survey-sides">
        {lines('Down the side', rows, setRows, 'On a string: string, cord\nOn a stiff rod: rod, rigid\nWith air resistance: drag, damping')}
        {lines('Across the top', cols, setCols, 'Small swings: small angle\nLarge swings: large amplitude\nFull circles: rotation, inverted')}
      </div>
      <p className="survey-hint">One to a line: a name, then the words papers use for it. A paper belongs where its title or abstract has any of them.</p>
      {error && <p className="survey-error" role="alert">{error}</p>}
      <div className="survey-do">
        <span role="status">{at}</span>
        {onCancel && <Button kind="quiet" onClick={onCancel}>Cancel</Button>}
        {onChoose && <Button kind="quiet" disabled={!about.trim() || busy || at !== null} onClick={() => onChoose(about.trim())}>Let Mobius choose the words</Button>}
        <Button kind="primary" type="submit" disabled={!about.trim() || at !== null}>Look them up</Button>
      </div>
    </form>
  );
}

function PaperList({ papers }: { papers: readonly Placed[] }) {
  return (
    <ul className="survey-papers">
      {papers.map((p) => <li key={p.url}><a href={p.url} title={p.url} onClick={(e) => { e.preventDefault(); open(p); }}>{p.title}</a>{p.year && <span>{p.year}</span>}</li>)}
    </ul>
  );
}

/** The grid: how many papers each row and column share, and beside it the papers of the one chosen. */
export function SurveyPage({ survey: s, busy, onText }: { survey: Survey; busy: boolean; onText: (text: string) => void }) {
  // An empty cell first: it is what this is for.
  const [at, setAt] = useState(() => { for (let r = 0; r < s.rows.length; r++) for (let c = 0; c < s.cols.length; c++) if (!s.counts[r]![c]) return { r, c }; return { r: 0, c: 0 }; });
  const [changing, setChanging] = useState(false);
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const r = Math.min(at.r, s.rows.length - 1), c = Math.min(at.c, s.cols.length - 1), count = s.counts[r]![c]!;
  const here = inCell(s, r, c), wide = s.wider.find((w) => w.row === r && w.col === c), more = inCell(s, r, c, true), near = count ? [] : nearest(s, r, c);
  const wider = async () => {
    setLooking(true); setError(null);
    const got = await lookWider(s, r, c, look);
    setLooking(false);
    if ('error' in got) setError(`${got.error}.`); else onText(surveyText(got));
  };
  const choose = (r: number, c: number) => { setAt({ r, c }); setError(null); };
  return (
    <>
      <ToolbarControls label="Report"><span className="spacer" />{!changing && <button type="button" className="btn" onClick={() => setChanging(true)}>Change the words</button>}</ToolbarControls>
      <article className="survey" aria-label="Report">
        <h1>{s.title}</h1>
        {changing ? <SurveyForm plan={s} busy={busy} onCancel={() => setChanging(false)} onDone={(_t, text) => { onText(text); setChanging(false); }} /> : (
          <>
            <p className="survey-from">
              {s.read >= s.total ? `${papersOf(s.total)} on OpenAlex` : s.total > READ_ALL ? `${papersOf(s.total)} on OpenAlex, too many to read, so each box was asked for on its own` : `${papersOf(s.read)} on OpenAlex, without ${s.total - s.read} withdrawn`}, sorted by the words in their titles and abstracts. Looked up {day(s.on)}.
              {s.bare > 0 && ` ${s.bare.toLocaleString()} of the ${s.read.toLocaleString()} read ${s.bare === 1 ? 'has' : 'have'} no abstract there, so only ${s.bare === 1 ? 'its title' : 'their titles'} could be read.`}
            </p>
            <div className="survey-body">
              <table className="survey-grid">
                <thead><tr><td />{s.cols.map((x) => <th key={x.name} scope="col" title={x.words.join(', ')}>{x.name}</th>)}</tr></thead>
                <tbody>
                  {s.rows.map((x, i) => (
                    <tr key={x.name}><th scope="row" title={x.words.join(', ')}>{x.name}</th>
                      {s.cols.map((y, j) => { const n = s.counts[i]![j]!; return (
                        <td key={y.name}><button type="button" data-none={!n || undefined} aria-pressed={i === r && j === c} aria-label={`${x.name}, ${y.name}: ${n ? papersOf(n) : 'none found'}`} onClick={() => choose(i, j)}>{n ? n.toLocaleString() : 'None found'}</button></td>
                      ); })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <section className="survey-cell" aria-label="The papers here" aria-live="polite">
                <h2>{s.rows[r]!.name}, {s.cols[c]!.name}</h2>
                {count > 0 ? <>
                  {here.length < count && <p>The closest {here.length} of {count.toLocaleString()}.</p>}
                  <PaperList papers={here} />
                </> : <>
                  <p>{!wide ? 'No title or abstract has the words for both. A search like this misses papers, so look once more before calling it new.'
                    : wide.count ? `${wide.count === 1 ? '1 paper mentions' : `${wide.count.toLocaleString()} papers mention`} both in the full text. That can be in passing, so read before you decide.`
                      : 'No full text has them either. OpenAlex has the full text of some papers only, so ask someone who knows the subject before calling it new.'}</p>
                  {more.length > 0 && <PaperList papers={more} />}
                  {error && <p className="survey-error" role="alert">{error}</p>}
                  {!wide && <Button kind="primary" disabled={looking} onClick={() => void wider()}>{looking ? 'Looking…' : 'Search wider'}</Button>}
                  {near.length > 0 && <><h3>{near.length === 1 ? 'The nearest paper' : `The nearest ${near.length} papers`}</h3><PaperList papers={near} /></>}
                </>}
              </section>
            </div>
          </>
        )}
      </article>
    </>
  );
}
