import { useEffect, useMemo, useState } from 'react';
import { mathMarkup } from '../../../common/pages/math';
import { RichText, WordsAs } from '../../../mobius/RichText';
import { Button } from '../../../ui/Button';
import { checkSteps, type StepState } from './math-steps';
import { piecesOf, setAside } from './math-text';
import './notebook-math.css';

/** One equation, drawn. Its LaTeX shows until it is, and where it can't be. */
function Equation({ tex, display = false }: { tex: string; display?: boolean }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => { let live = true; mathMarkup(tex, display).then((h) => { if (live) setHtml(h); }, () => undefined); return () => { live = false; }; }, [tex, display]);
  const said = { role: 'img', 'aria-label': `Equation: ${tex}`, title: tex };
  return html === null ? <span className="nb-eq" {...said}>{tex}</span> : <span className="nb-eq" {...said} dangerouslySetInnerHTML={{ __html: html }} />;
}

const SAYS: Record<StepState, string> = { start: 'Where it starts', follows: 'Follows', rounded: 'Right, rounded', always: 'Always true', new: 'New here', given: 'Given', wrong: 'Doesn’t follow', unread: 'Not checked', after: 'Not checked yet' };
const RIGHT: ReadonlySet<StepState> = new Set(['follows', 'rounded', 'always']);

/** Equations under one another: each line with whether it follows from the ones above it (math-steps.ts). */
function Steps({ tex, given, onGiven, onEdit }: { tex: string; given: ReadonlySet<string>; onGiven: (line: string) => void; onEdit: () => void }) {
  const steps = useMemo(() => checkSteps(tex, given), [tex, given]);
  // One line, or none that could be checked, is only an equation.
  if (!steps || (steps.length < 2 && steps[0]?.state !== 'wrong') || steps.every((s) => s.state === 'unread')) return <div className="nb-eq-block"><Equation tex={tex} display /></div>;
  return (
    <ol className="nb-steps" aria-label="Steps, checked">
      {steps.map((s, i) => (
        <li key={i} data-state={s.state}>
          <span className="nb-step-mark" aria-hidden="true">{RIGHT.has(s.state) ? <svg viewBox="0 0 16 16"><path d="m3.500 8.500 3 3 6-7" /></svg> : s.state === 'wrong' ? '!' : null}</span>
          <Equation tex={s.tex.startsWith('=') ? `\\phantom{=}${s.tex}` : s.tex} display />
          <span className="nb-step-says">{SAYS[s.state]}</span>
          {s.why && (
            <div className="nb-step-why">
              <p>{s.why}</p>
              <Button onClick={onEdit}>Correct it</Button>
              <Button kind="quiet" title="This line is a fact you start from, not a step from the lines above" onClick={() => onGiven(s.tex)}>It’s a new fact</Button>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

function Words({ text }: { text: string }) {
  const put = useMemo(() => setAside(text), [text]);
  const draw = useMemo(() => (put.aside.length ? (t: string) => t.split(/\uE000(\d+)\uE001/).map((p, i) => (i % 2 ? <Equation key={i} tex={put.aside[Number(p)] ?? ''} /> : p)) : null), [put]);
  return <WordsAs.Provider value={draw}><RichText text={put.text} /></WordsAs.Provider>;
}

/** A notebook's text: Markdown, with its equations drawn and the steps between them checked. */
export function NotebookText({ source, given, onGiven, onEdit }: { source: string; given: readonly string[]; onGiven: (line: string) => void; onEdit: () => void }) {
  const pieces = useMemo(() => piecesOf(source), [source]);
  const facts = useMemo(() => new Set(given), [given.join('\n')]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>{pieces.map((p, i) => ('tex' in p ? <Steps key={i} tex={p.tex} given={facts} onGiven={onGiven} onEdit={onEdit} /> : <Words key={i} text={p.text} />))}</>;
}
