/** The boxes over the text: help, completions, renaming, the change asked for in place. */
import { IS_MAC } from '../code-edit';
import { showsColours, coloursIn, pickedText } from '../code-colour';
import { colourLines, langOf } from '../code-view';
import { lineOf, cursor, visualCol, replaceSpans, single, lineEnd } from '../code-doc';
import { nextPlaces } from '../code-next-edit';
import { codeFromAnswer } from '../code-mobius';
import { MobiusMark } from '../../../common/basics/MobiusMark';
import { relativeTime } from '../../../common/time/relative-time';
import { HoverText, wordStartBefore, KIND_MARK, PAD_LEFT } from './parts';
import type { WithDrawnLines } from './drawnLines';

export function drawnBoxes(w: WithDrawnLines) {
  const {
    changes, first, last, shown, yOf, yEnd, setPeek, peek, defPeek, lines, LINE, setDefPeek, lsp, input, revertChange,
    lang, hover, starts, text, view, xOf, onFix, smart, setHover, place, doc, quickFix, sig, caretLine, caretCol,
    primary, setSig, choices, complete, acceptCompletion, rename, doRename, setRename, inline, inlineCmd, inlineField,
    askInline, nextEdit, nextPlace, TAB, cw, path, inView, picking, picker, history, apply, ghostShown, caretAt,
    lenses, blame, findReferences, onHistory,
  } = w;
  // What the pointer rests on, the completion list and a rename being typed: placed at their words.
  let hoverBox: React.ReactNode = null;
  const changeBars: React.ReactNode[] = [];
  changes.forEach((m, k) => {
    if (m.last < first || m.first > last) return;
    const a = Math.max(m.first, first);
    let b = Math.min(m.last, last);
    while (b > a && !shown(b)) b -= 1;
    if (!shown(a) && !shown(b)) return;
    const what = m.kind === 'add' ? 'added' : m.kind === 'change' ? 'changed' : 'deleted';
    const label = m.kind === 'delete' ? `${m.removed.length} line${m.removed.length === 1 ? '' : 's'} deleted here since the last commit` : `Lines ${m.first + 1} to ${m.last + 1} ${what} since the last commit`;
    changeBars.push(
      <button key={`m${k}`} type="button" tabIndex={-1} className="ed-change" data-kind={m.kind} aria-label={label} title={label} style={{ top: yOf(a), height: m.kind === 'delete' ? undefined : yEnd(b) - yOf(a) }} onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); setPeek(peek === k ? null : k); }} />,
    );
  });
  let peekBox: React.ReactNode = null;
  if (defPeek && shown(Math.min(defPeek.line, lines.length - 1))) {
    const here = defPeek.place.line - defPeek.from;
    const shownName = `${defPeek.place.project ? `${defPeek.place.project}/` : ''}${defPeek.place.path}:${defPeek.place.line + 1}`;
    peekBox = (
      <div className="ed-peek ed-peek-def" role="dialog" aria-label={`Definition of ${defPeek.word || 'this'}`} style={{ top: yOf(defPeek.line) + LINE + 2 }}>
        <div className="ed-peek-head">
          <span>{shownName}</span>
          <button type="button" className="btn" onMouseDown={(e) => e.preventDefault()} onClick={() => { const place = defPeek.place; setDefPeek(null); void lsp?.goTo(place); }}>Open</button>
          <button type="button" className="ed-peek-close" aria-label="Close" onMouseDown={(e) => e.preventDefault()} onClick={() => { setDefPeek(null); input.current?.focus({ preventScroll: true }); }}>×</button>
        </div>
        <pre className="ed-peek-code" aria-label={`Lines of ${shownName}`}>{colourLines(defPeek.lines, langOf(defPeek.place.path)).map((toks, i) => <div key={i} data-here={i === here || undefined}><span className="ed-peek-num">{defPeek.from + i + 1}</span>{toks.map((t, k) => <span key={k} className={`tok-${t.k}`}>{t.t}</span>)}{defPeek.lines[i] === '' ? '\u200b' : null}</div>)}</pre>
      </div>
    );
  }
  const peeked = peek !== null && !defPeek ? changes[peek] : undefined;
  if (peeked && shown(Math.min(peeked.last, lines.length - 1))) {
    const l = Math.min(peeked.last, lines.length - 1);
    peekBox = (
      <div className="ed-peek" role="dialog" aria-label="Change since the last commit" style={{ top: yOf(l) + LINE + 2 }}>
        <div className="ed-peek-head">
          <span>{peeked.kind === 'add' ? 'Added since the last commit' : peeked.kind === 'delete' ? 'Deleted since the last commit' : 'Changed since the last commit'}</span>
          <button type="button" className="btn" onMouseDown={(e) => e.preventDefault()} onClick={() => revertChange(peeked)}>Revert this change</button>
          <button type="button" className="ed-peek-close" aria-label="Close" onMouseDown={(e) => e.preventDefault()} onClick={() => { setPeek(null); input.current?.focus({ preventScroll: true }); }}>×</button>
        </div>
        {peeked.removed.length > 0 && (
          <pre className="ed-peek-was" aria-label="What was there">{colourLines(peeked.removed, lang).map((toks, i) => <div key={i}>{toks.map((t, k) => <span key={k} className={`tok-${t.k}`}>{t.t}</span>)}{peeked.removed[i] === '' ? '\u200b' : null}</div>)}</pre>
        )}
      </div>
    );
  }
  if (hover && (hover.text || hover.problems.length > 0)) {
    const l = lineOf(starts, Math.min(hover.at, text.length));
    if (shown(l)) {
      const below = yOf(l) - view.top < 140;
      hoverBox = (
        <div className="ed-hover" role="status" data-below={below || undefined} style={{ top: below ? yOf(l, hover.at - starts[l]!) + LINE + 2 : yOf(l, hover.at - starts[l]!) - 2, left: Math.max(view.left + 4, xOf(l, hover.at - starts[l]!)) }}>
          {hover.problems.map((p, i) => (
            <p key={i} className="ed-hover-problem" data-severity={p.severity}><span className="ed-hover-mark" aria-hidden="true" />{p.message}{p.source ? <span className="ed-hover-source"> {p.source}{p.code != null ? `(${p.code})` : ''}</span> : null}</p>
          ))}
          {(onFix || smart) && hover.problems[0] && (
            <p className="ed-hover-actions">
              {smart && <button type="button" className="btn" title={`The language server's fixes for this (${IS_MAC ? '⌘' : 'Ctrl+'}.)`} onMouseDown={(e) => e.preventDefault()} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); const at = hover.at; setHover(null); place({ ...doc.current, sels: [cursor(at)], primary: 0 }); void quickFix({ x: r.left, y: r.bottom + 2 }); }}>Quick fix…</button>}
              {onFix && <button type="button" className="btn" title={`Mobius reads the file and fixes it (${IS_MAC ? '⌘' : 'Ctrl+'}.)`} onMouseDown={(e) => e.preventDefault()} onClick={() => { const first = hover.problems[0]!; setHover(null); onFix(first); }}>Fix with Mobius</button>}
            </p>
          )}
          {hover.text && <HoverText text={hover.text} lang={lang} />}
        </div>
      );
    }
  }
  let sigBox: React.ReactNode = null;
  if (sig && shown(caretLine)) {
    const one = sig.signatures[Math.min(sig.index, sig.signatures.length - 1)]!;
    const span = one.parameter != null ? one.params[one.parameter] : undefined;
    const [a, b] = span && span[1] > span[0] ? span : [0, 0];
    const below = yOf(caretLine) - view.top < 90;
    sigBox = (
      <div className="ed-hover ed-signature" role="status" aria-label="Signature" data-below={below || undefined} style={{ top: below ? yOf(caretLine, caretCol) + LINE + 2 : yOf(caretLine, caretCol) - 2, left: Math.max(view.left + 4, xOf(caretLine, primary.head - starts[caretLine]!) - 40) }}>
        <div className="ed-signature-head">
          {sig.signatures.length > 1 && (
            <span className="ed-signature-count">
              <button type="button" aria-label="Previous signature" onMouseDown={(e) => e.preventDefault()} onClick={() => setSig({ ...sig, index: (sig.index - 1 + sig.signatures.length) % sig.signatures.length })}>‹</button>
              {sig.index + 1}/{sig.signatures.length}{sig.more > 0 ? '+' : ''}
              <button type="button" aria-label="Next signature" onMouseDown={(e) => e.preventDefault()} onClick={() => setSig({ ...sig, index: (sig.index + 1) % sig.signatures.length })}>›</button>
            </span>
          )}
          <code className="ed-signature-label">{one.label.slice(0, a)}{b > a && <strong>{one.label.slice(a, b)}</strong>}{one.label.slice(b)}</code>
        </div>
        {one.parameterDoc && <div className="ed-signature-param"><HoverText text={one.parameterDoc} lang={lang} /></div>}
        {one.doc && <div className="ed-signature-doc"><HoverText text={one.doc} lang={lang} /></div>}
      </div>
    );
  }
  let completeBox: React.ReactNode = null;
  if (choices.length > 0 && complete) {
    const at = Math.min(complete.index, choices.length - 1);
    const from = wordStartBefore(text, primary.head);
    const chosen = choices[at]!;
    completeBox = (
      <div className="ed-complete" style={{ top: yOf(caretLine, caretCol) + LINE + 2, left: xOf(caretLine, from - starts[caretLine]!) - 22 }}>
        <ul id="ed-complete-list" role="listbox" aria-label="Completions">
          {choices.map((c, i) => (
            <li
              key={`${c.label}-${i}`}
              id={`ed-complete-${i}`}
              role="option"
              aria-selected={i === at}
              ref={i === at ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              onMouseDown={(e) => { e.preventDefault(); acceptCompletion(c); }}
            >
              <span className="ed-complete-kind" data-kind={c.kind} aria-hidden="true">{KIND_MARK[c.kind] ?? '·'}</span>
              <span className="ed-complete-label">{c.label}</span>
              {i === at && c.detail && <span className="ed-complete-detail">{c.detail}</span>}
            </li>
          ))}
        </ul>
        {chosen.documentation && <div className="ed-complete-doc">{chosen.documentation}</div>}
      </div>
    );
  }
  let renameBox: React.ReactNode = null;
  if (rename) {
    const l = lineOf(starts, rename.from);
    renameBox = (
      <input
        className="ed-rename"
        aria-label="New name"
        autoFocus
        defaultValue={text.slice(rename.from, rename.to)}
        spellCheck={false}
        style={{ top: yOf(l, rename.from - starts[l]!) + LINE + 2, left: xOf(l, rename.from - starts[l]!) }}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') { e.preventDefault(); void doRename(e.currentTarget.value); }
          if (e.key === 'Escape') { e.preventDefault(); setRename(null); input.current?.focus({ preventScroll: true }); }
        }}
        onBlur={() => setRename(null)}
      />
    );
  }
  // Edit with Mobius: the box above the lines (below them near the top), and Mobius's lines marked dashed until kept.
  let inlineBox: React.ReactNode = null;
  let inlineMark: React.ReactNode = null;
  if (inline) {
    const made = inline.state === 'shown' && inline.made && inline.made.text === text ? inline.made : null;
    const a = lineOf(starts, made ? made.from : Math.min(inline.span.from, text.length));
    const b = made ? lineOf(starts, Math.max(made.from, made.to - (made.to > made.from && text[made.to - 1] === '\n' ? 1 : 0))) : lineOf(starts, Math.min(inline.span.to, text.length));
    if (made && made.to > made.from) inlineMark = <div className="ed-mobius-lines" aria-hidden="true" style={{ top: yOf(a), height: yEnd(b) - yOf(a) }} />;
    const above = yOf(a) - view.top > 150;
    const lineWord = (x: number, y: number) => (x === y ? `line ${x + 1}` : `lines ${x + 1} to ${y + 1}`);
    const working = inline.state === 'working';
    const wasLines = inline.was.split('\n');
    inlineBox = (
      <div className="ed-inline" role="dialog" aria-label="Edit with Mobius" data-above={above || undefined} style={{ top: above ? yOf(a) - 4 : yEnd(b) + 4, left: view.left + 8 }}
        onKeyDown={(e) => {
          e.stopPropagation();
          const mod = IS_MAC ? e.metaKey : e.ctrlKey;
          if (e.key === 'Escape') { e.preventDefault(); inlineCmd.discard(); }
          else if (e.key === 'Enter' && mod && made) { e.preventDefault(); inlineCmd.keep(); }
        }}>
        <form className="ed-inline-ask" onSubmit={(e) => { e.preventDefault(); const f = inlineField.current; if (f && f.value.trim() && !working) { void askInline(f.value); f.value = ''; } }}>
          <MobiusMark size={14} turning={working} />
          <input ref={inlineField} autoFocus aria-label="Describe the change" spellCheck={false} readOnly={working} aria-busy={working || undefined}
            placeholder={made ? 'Ask for more, or keep it' : inline.span.blank ? 'Describe the code to write' : `Describe the change to ${lineWord(inline.span.first, inline.span.last)}`} />
          {working
            ? <button type="button" className="btn" onMouseDown={(e) => e.preventDefault()} onClick={inlineCmd.stop}>Stop</button>
            : <button type="button" className="ed-peek-close" aria-label="Close" title="Close (Esc)" onMouseDown={(e) => e.preventDefault()} onClick={inlineCmd.discard}>×</button>}
        </form>
        {(working || inline.problem) && (
          <p className="ed-inline-status" role="status">{working ? (inline.answer ? `Writing… ${codeFromAnswer(inline.answer).split('\n').length} lines` : 'Thinking…') : inline.problem}</p>
        )}
        {made && (
          <>
            <div className="ed-inline-bar">
              <span role="status">{inline.span.blank ? `Mobius wrote ${lineWord(a, b)}` : `Mobius changed ${lineWord(a, b)}`}</span>
              <button type="button" className="btn" onMouseDown={(e) => e.preventDefault()} onClick={inlineCmd.discard} title="Discard (Esc)">Discard</button>
              <button type="button" className="btn" onMouseDown={(e) => e.preventDefault()} onClick={inlineCmd.another}>Try another</button>
              <button type="button" className="btn primary" onMouseDown={(e) => e.preventDefault()} onClick={inlineCmd.keep} title={`Keep (${IS_MAC ? '⌘' : 'Ctrl+'}Enter)`}>Keep</button>
            </div>
            {!inline.span.blank && (
              <pre className="ed-peek-was ed-inline-was" aria-label="What was there">{colourLines(wasLines, lang).map((toks, i) => <div key={i}>{toks.map((t, k) => <span key={k} className={`tok-${t.k}`}>{t.t}</span>)}{wasLines[i] === '' ? '​' : null}</div>)}</pre>
            )}
          </>
        )}
      </div>
    );
  }
  // The suggestion: its first line at the cursor (what the line already has after the cursor moved along after it),
  // and its other lines below, over the lines there until it is taken or put away.
  let nextBox: React.ReactNode = null;
  if (nextEdit && nextPlace !== null) {
    const nl = lineOf(starts, nextPlace);
    const nc = nextPlace - starts[nl]!;
    if (shown(nl)) nextBox = <span className="ed-next-mark" aria-hidden="true" style={{ top: yOf(nl, nc), left: xOf(nl, nc), width: visualCol(nextEdit.old, nextEdit.old.length, TAB) * cw }} />;
  }
  // Colours in a style sheet: a bar in each one's colour under it; a click opens the colour picker.
  const swatches: React.ReactNode[] = [];
  if (path && showsColours(path)) {
    for (const l of inView) {
      for (const c of coloursIn(lines[l] ?? '')) {
        swatches.push(
          <button key={`sw${l}:${c.from}`} type="button" tabIndex={-1} className="ed-swatch" aria-label={`Color ${c.text}, line ${l + 1}: change it`} title="Change this color" style={{ top: yOf(l) + LINE - 4, left: xOf(l, c.from), width: Math.max(cw * 2, xOf(l, c.to) - xOf(l, c.from)), background: c.css }}
            onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); picking.current = { colour: c, at: starts[l]! + c.from }; if (picker.current) { picker.current.value = c.hex; picker.current.click(); } }} />,
        );
      }
    }
  }
  const pickColour = (value: string) => {
    const p = picking.current;
    picking.current = null;
    if (!p || doc.current.text.slice(p.at, p.at + p.colour.text.length) !== p.colour.text) return;
    const step = replaceSpans(single(doc.current), [[p.at, p.at + p.colour.text.length]], [pickedText(p.colour, value)]);
    history.current.seal();
    apply(step, 'colour');
    history.current.seal();
    input.current?.focus({ preventScroll: true });
  };
  const nextCount = nextEdit && nextPlace !== null ? nextPlaces(text, nextEdit.old, 0).length : 0;
  let ghostBox: React.ReactNode = null;
  if (ghostShown && shown(caretLine)) {
    const [first, ...more] = ghostShown.text.split('\n');
    const after = text.slice(caretAt, lineEnd(text, starts, caretLine));
    ghostBox = (
      <>
        <span className="ed-ghost" aria-hidden="true" data-cover={after ? true : undefined} style={{ top: yOf(caretLine, caretCol), left: xOf(caretLine, caretCol) }}>{first}{after && <span className="ed-ghost-after">{after}</span>}</span>
        {more.length > 0 && <div className="ed-ghost ed-ghost-more" data-cover aria-hidden="true" style={{ top: yOf(caretLine, caretCol) + LINE, left: PAD_LEFT }}>{more.join('\n')}</div>}
        <span className="sr-only" role="status">{`Suggestion: ${ghostShown.text.split('\n').length > 1 ? `${ghostShown.text.split('\n').length} lines` : first}. Tab to take it.`}</span>
      </>
    );
  }
  // Reference counts at the ends of definitions' lines (from the last count; a line whose name moved waits for the next).
  const lensBoxes: React.ReactNode[] = [];
  if (lenses && lenses.path === path && !inline) {
    for (const [l, c] of lenses.counts) {
      if (l < first || l > last || !shown(l) || (l === caretLine && blame) || !(lines[l] ?? '').startsWith(c.name, c.at)) continue;
      const said = c.n === 0 ? 'No references' : c.n === 1 ? '1 reference' : `${c.n} references`;
      const at = starts[l]! + c.at;
      lensBoxes.push(
        <button key={`lens${l}`} type="button" tabIndex={-1} className="ed-lens" data-none={c.n === 0 || undefined} style={{ top: yOf(l, (lines[l] ?? '').length), left: xOf(l, (lines[l] ?? '').length) + 3 * cw }}
          title={c.n === 0 ? 'Nothing else in the project uses this' : 'List the places that use this (Shift+F12)'}
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); if (c.n > 0) void findReferences(at); }}>
          {said}
        </button>,
      );
    }
  }
  // The caret line's blame, after its text: hidden while a suggestion or Mobius's edit is there, or the blame is old.
  let blameBox: React.ReactNode = null;
  if (blame && blame.path === path && blame.text === text && caretAt >= 0 && !ghostShown && !inline && shown(caretLine)) {
    const id = blame.data.lines[caretLine];
    const commit = id ? blame.data.commits[id] : undefined;
    if (id !== undefined) {
      const said = commit ? `${commit.author}, ${relativeTime(commit.when * 1000, Date.now()).replace(/^Just/, 'just')} · ${commit.subject}` : 'Not committed yet';
      blameBox = (
        <button type="button" tabIndex={-1} className="ed-blame" style={{ top: yOf(caretLine, (lines[caretLine] ?? '').length), left: xOf(caretLine, (lines[caretLine] ?? '').length) + 3 * cw }}
          title={commit ? `${id} · ${commit.author} · ${new Date(commit.when * 1000).toLocaleString()}\n${commit.subject}${onHistory ? '\nClick for the file’s history' : ''}` : 'This line changed since the last commit'}
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); if (onHistory) onHistory(id || undefined); }}>
          {said}
        </button>
      );
    }
  }
  return {
    hoverBox, changeBars, peekBox, sigBox, completeBox, renameBox, inlineBox, inlineMark, nextBox, swatches,
    pickColour, nextCount, ghostBox, lensBoxes, blameBox,
  };
}

export type WithDrawnBoxes = WithDrawnLines & ReturnType<typeof drawnBoxes>;
