/** A rule's code, to write in: colored, with the lines that last had their turn marked, and the words it can use beside it. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { indentLines, newLine, typePair, type Edit } from '../code/code-edit';
import { pieces, SAYS, stepsOf } from './play-code';

export function PlayCode({ text, lines, problem, onText }: {
  text: string;
  /** The lines that had their turn the last time. */
  lines: readonly number[];
  /** What the game says is wrong with it. */
  problem: string | null;
  onText: (text: string) => void;
}) {
  const [draft, setDraft] = useState(text);
  const field = useRef<HTMLTextAreaElement>(null), wait = useRef(0);
  const now = useRef({ draft, text, onText });
  now.current = { draft, text, onText };
  // What is written goes into the game once one stops for a moment, and at once when one goes.
  const give = () => { window.clearTimeout(wait.current); const { draft: d, text: t, onText: to } = now.current; if (d !== t) to(d); };
  useEffect(() => () => give(), []);
  // Somebody else's change, or a step back.
  const mine = useRef(text);
  useEffect(() => {
    if (text === mine.current) return;
    // The same steps, written a little differently, stay as they were written.
    const steps = stepsOf(text), same = steps && JSON.stringify(steps) === JSON.stringify(stepsOf(now.current.draft));
    mine.current = text;
    if (!same) setDraft(text);
  }, [text]);
  const write = (to: string) => { setDraft(to); mine.current = to; now.current.draft = to; window.clearTimeout(wait.current); wait.current = window.setTimeout(give, 700); };
  const edit = (e: Edit | null): boolean => {
    const el = field.current;
    if (!e || !el) return false;
    // Through the browser's own editing, so that its steps back have it too.
    el.setSelectionRange(e.from, e.to);
    if ((e.insert || e.from !== e.to) && !document.execCommand(e.insert ? 'insertText' : 'delete', false, e.insert)) write(draft.slice(0, e.from) + e.insert + draft.slice(e.to));
    el.setSelectionRange(...e.select);
    return true;
  };
  const shown = useMemo(() => pieces(draft), [draft]), count = draft.split('\n').length, on = new Set(lines);
  const bad = Number(/, line (\d+):/.exec(problem ?? '')?.[1] ?? 0);
  const insert = (code: string) => { const el = field.current; if (!el) return; el.focus(); edit({ from: el.selectionStart, to: el.selectionEnd, insert: code, select: [el.selectionStart + code.length, el.selectionStart + code.length] }); };
  return (
    <div className="play-code" style={{ height: count * 20 + 40 }}>
      <div className="play-code-page">
        <div className="play-code-lines" aria-hidden="true">{Array.from({ length: count }, (_, i) => <i key={i} data-went={on.has(i + 1) || undefined} data-bad={bad === i + 1 || undefined}>{i + 1}</i>)}</div>
        <div className="play-code-text">
          <pre aria-hidden="true">{shown.map((p, i) => (p.look ? <span key={i} data-look={p.look}>{p.text}</span> : p.text))}{'\n'}</pre>
          <textarea ref={field} aria-label="Code" spellCheck={false} autoCapitalize="off" autoComplete="off" wrap="off" rows={count} value={draft} onChange={(e) => write(e.target.value)} onBlur={give}
            onKeyDown={(e) => {
              const el = e.currentTarget, [a, b] = [el.selectionStart, el.selectionEnd];
              if (e.key === 'Escape') { e.stopPropagation(); el.blur(); return; }
              if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
              if (e.key === 'Tab') { e.preventDefault(); edit(indentLines(draft, a, b, e.shiftKey)); }
              else if (e.key === 'Enter') { e.preventDefault(); edit(newLine(draft, a, b)); }
              else if (e.key.length === 1 && edit(typePair(draft, a, b, e.key))) e.preventDefault();
            }} />
        </div>
      </div>
      <div className="play-code-words" role="group" aria-label="Words for the game">{SAYS.map((s) => (
        <section key={s.group}><h3>{s.group}</h3>{s.all.map(([code, what]) => <button key={code} type="button" title={what || undefined} onClick={() => insert(code)}>{code}</button>)}</section>
      ))}</div>
    </div>
  );
}
