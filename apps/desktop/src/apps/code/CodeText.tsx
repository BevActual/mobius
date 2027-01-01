import { keepView } from '../../common/pages/doc-places';
import { useAtRest } from '../../common/pages/useKeptPlace';
import { keepStop } from '../../common/pages/where-stopped';
import { CodeMinimap } from './CodeMinimap';
import { type MutableRefObject, useState, useRef, useEffect, useMemo } from 'react';
import { langName, type FindOptions, findAll, findPattern, IS_MAC, fileScore } from './code-edit';
import type { Breakpoint } from './code-debug';
import { type Lang, codeOutline } from './code-view';
import { lineOf, lineStarts } from './code-doc';
import type { CodeProblem, CodeAnswer, CodePlace, CodeSymbol } from '@mobius/shared';
import { ContextMenu } from '../../common/basics/ContextMenu';
import type { LanguageState } from './code-lsp';
import type { TestResult, CodeState } from './useCode';
import type { TestMark } from './code-run';
import type { FileCoverage } from './code-coverage';
import { vimStatus } from './code-vim';
import type { BarMode, CodeReference } from './text/parts';
import { useTextState } from './text/useTextState';
import { useTextLayout } from './text/useTextLayout';
import { useSuggestions } from './text/useSuggestions';
import { useTyping } from './text/useTyping';
import { usePointing } from './text/usePointing';
import { languageActions } from './text/languageActions';
import { textMenus } from './text/textMenus';
import { useInlineEdit } from './text/useInlineEdit';
import { textCommands } from './text/textCommands';
import { drawnLines } from './text/drawnLines';
import { drawnBoxes } from './text/drawnBoxes';
import { drawnEdges } from './text/drawnEdges';
import type { Later } from './text/later';
import { EditorUndo } from './text/EditorUndo';

interface FindProps {
  mode: BarMode;
  text: string;
  onClose: () => void;
  onFind: (query: string, opts: FindOptions, at: number) => void;
  onLine: (line: number) => void;
  onReplace: (query: string, opts: FindOptions, withText: string, at: number) => void;
  onReplaceAll: (query: string, opts: FindOptions, withText: string) => void;
  onSelectAll: (query: string, opts: FindOptions) => void;
}

const Glyph = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;

/**
 * Find (Ctrl+F), find and replace (Ctrl+H) or go to a line (Ctrl+G), in a bar above the text, as VS Code's: match
 * case, whole word and regular expression toggles; Enter steps through the matches, Alt+Enter selects them all as
 * cursors; Replace changes the current match and steps on, Replace all changes them all as one undo step.
 */
export function EditorBar({ mode, text, onClose, onFind, onLine, onReplace, onReplaceAll, onSelectAll }: FindProps) {
  const [query, setQuery] = useState('');
  const [withText, setWithText] = useState('');
  const [replacing, setReplacing] = useState(mode === 'replace');
  const [opts, setOpts] = useState<FindOptions>({ matchCase: false, word: false, regex: false });
  const [at, setAt] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { field.current?.focus(); field.current?.select(); }, [mode]);
  const finding = mode !== 'line';
  const count = useMemo(() => (finding ? findAll(text, query, opts).length : 0), [finding, text, query, opts]);
  const bad = finding && opts.regex && query !== '' && findPattern(query, opts) === null;
  useEffect(() => { if (finding) onFind(query, opts, count === 0 ? 0 : Math.min(at, count - 1)); }, [query, opts, at, count, finding]); // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useMemo(() => lineStarts(text).length, [text]);
  if (mode === 'line') {
    return (
      <form className="code-bar" role="search" aria-label="Go to line" onSubmit={(e) => { e.preventDefault(); const n = Number.parseInt(query, 10); if (n > 0) onLine(Math.min(n, lines)); }}>
        <input ref={field} aria-label="Line number" inputMode="numeric" placeholder={`Line, 1 to ${lines}`} value={query} onChange={(e) => setQuery(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }} />
        <button type="submit" className="btn" title="Go (Enter)">Go</button>
        <button type="button" className="strip-btn" aria-label="Close" title="Close (Esc)" onClick={onClose}><Glyph d="m6 6 8 8M14 6l-8 8" /></button>
      </form>
    );
  }
  const step = (by: number) => { if (count > 0) setAt((i) => (i + by + count) % count); };
  const toggle = (key: keyof FindOptions) => { setOpts((o) => ({ ...o, [key]: !o[key] })); setAt(0); };
  const current = count === 0 ? 0 : Math.min(at, count - 1);
  const keys = (e: React.KeyboardEvent<HTMLInputElement>, replace: boolean) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
    if (e.key === 'Enter' && e.altKey && !replace) { e.preventDefault(); if (count > 0) onSelectAll(query, opts); return; }
    if (e.key === 'Enter' && replace && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (count > 0) onReplaceAll(query, opts, withText); return; }
    if (e.key === 'Enter' && replace) { e.preventDefault(); if (count > 0) onReplace(query, opts, withText, current); return; }
    if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
  };
  return (
    <div className="code-bar code-find" role="search" aria-label="Find in file" data-replacing={replacing || undefined}>
      <button type="button" className="strip-btn code-find-more" aria-expanded={replacing} aria-label={replacing ? 'Hide replace' : 'Show replace'} title={replacing ? 'Hide replace' : 'Replace (Ctrl+H)'} onClick={() => setReplacing((r) => !r)}><Glyph d={replacing ? 'm6 8 4 4 4-4' : 'm8 6 4 4-4 4'} /></button>
      <div className="code-find-rows">
        <div className="code-find-row">
          <input ref={field} aria-label="Find in file" aria-invalid={bad || undefined} placeholder="Find" value={query} spellCheck={false} onChange={(e) => { setQuery(e.target.value); setAt(0); }} onKeyDown={(e) => keys(e, false)} />
          <button type="button" className="code-bar-case" aria-pressed={!!opts.matchCase} aria-label="Match case" title="Match case" onClick={() => toggle('matchCase')}>Aa</button>
          <button type="button" className="code-bar-case" aria-pressed={!!opts.word} aria-label="Whole word" title="Whole word" onClick={() => toggle('word')}><u>ab</u></button>
          <button type="button" className="code-bar-case" aria-pressed={!!opts.regex} aria-label="Regular expression" title="Regular expression" onClick={() => toggle('regex')}>.*</button>
          <span className="code-bar-count" aria-live="polite">{bad ? 'Not a pattern' : query ? (count === 0 ? 'No matches' : `${current + 1} of ${count}`) : ''}</span>
          <button type="button" className="strip-btn" aria-label="Previous match" title="Previous match (Shift+Enter)" disabled={count === 0} onClick={() => step(-1)}><Glyph d="m5 12 5-5 5 5" /></button>
          <button type="button" className="strip-btn" aria-label="Next match" title="Next match (Enter)" disabled={count === 0} onClick={() => step(1)}><Glyph d="m5 8 5 5 5-5" /></button>
          <button type="button" className="strip-btn" aria-label="Select all matches" title="Select all matches (Alt+Enter)" disabled={count === 0} onClick={() => onSelectAll(query, opts)}><Glyph d="M4 6h12M4 10h12M4 14h12" /></button>
          <button type="button" className="strip-btn" aria-label="Close find" title="Close (Esc)" onClick={onClose}><Glyph d="m6 6 8 8M14 6l-8 8" /></button>
        </div>
        {replacing && (
          <div className="code-find-row">
            <input aria-label="Replace with" placeholder="Replace" value={withText} spellCheck={false} onChange={(e) => setWithText(e.target.value)} onKeyDown={(e) => keys(e, true)} autoFocus={mode === 'replace' && query !== ''} />
            <button type="button" className="btn" title="Replace (Enter)" disabled={count === 0} onClick={() => onReplace(query, opts, withText, current)}>Replace</button>
            <button type="button" className="btn" title={`Replace all (${IS_MAC ? '⌘⏎' : 'Ctrl+Enter'})`} disabled={count === 0} onClick={() => onReplaceAll(query, opts, withText)}>Replace all</button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Go to a symbol in the file (Ctrl+Shift+O): what the file defines, narrowed as you type; Enter goes to it. */
function SymbolPicker({ text, lang, onGo, onClose }: { text: string; lang: Lang; onGo: (line: number) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [lit, setLit] = useState(0);
  const all = useMemo(() => codeOutline(text, lang), [text, lang]);
  const found = useMemo(() => (query ? all.map((e) => ({ e, score: fileScore(query, e.name) })).filter((r): r is { e: typeof all[number]; score: number } => r.score !== null).sort((a, b) => b.score - a.score).map((r) => r.e) : all).slice(0, 200), [all, query]);
  const choose = (i: number) => { const e = found[i]; if (e) onGo(e.line); onClose(); };
  return (
    <div className="code-quick-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="code-quick" role="dialog" aria-label="Go to a symbol">
        <input
          autoFocus
          aria-label="Symbol to go to"
          placeholder="Go to a function, class or heading"
          value={query}
          spellCheck={false}
          role="combobox"
          aria-expanded
          aria-controls="code-symbol-list"
          aria-activedescendant={found[lit] ? `code-symbol-${lit}` : undefined}
          onChange={(e) => { setQuery(e.target.value); setLit(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setLit((i) => Math.min(found.length - 1, i + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setLit((i) => Math.max(0, i - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); choose(lit); }
            else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          }}
        />
        <ul id="code-symbol-list" role="listbox" aria-label="Symbols">
          {found.map((e, i) => (
            <li key={`${e.line}-${e.name}`} id={`code-symbol-${i}`} role="option" aria-selected={i === lit} onMouseEnter={() => setLit(i)} onMouseDown={(ev) => ev.preventDefault()} onClick={() => choose(i)} style={{ paddingLeft: `calc(var(--sp-3) + ${e.depth * 12}px)` }}>
              <span className="code-quick-name">{e.name}</span>
              <span className="code-quick-where">{e.kind} · line {e.line}</span>
            </li>
          ))}
          {found.length === 0 && <li className="code-quick-none" role="presentation">{all.length === 0 ? 'This file defines nothing Mobius can list.' : `Nothing matches “${query}”.`}</li>}
        </ul>
      </div>
    </div>
  );
}

/** Go to symbol in project (Ctrl+T): the language server's symbols for what is typed, from every file; Enter goes there. */
function ProjectSymbolPicker({ ask, onGo, onClose }: { ask: (query: string) => Promise<CodeAnswer>; onGo: (place: CodePlace) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [lit, setLit] = useState(0);
  const [found, setFound] = useState<{ query: string; symbols: CodeSymbol[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(0);
  const enterWaiting = useRef(false);
  // Asked a moment after typing rests; an answer to older words is dropped.
  useEffect(() => {
    const n = (asked.current += 1);
    const t = window.setTimeout(() => {
      void ask(query.trim()).then((a) => {
        if (n !== asked.current) return;
        if (!a.ok) { setProblem(a.message ?? 'The language server could not search the project.'); return; }
        setProblem(null);
        setFound({ query, symbols: a.symbols ?? [] });
        setLit(0);
        // Enter pressed before these words were answered goes to the first answer to them.
        if (enterWaiting.current) { enterWaiting.current = false; const p = a.symbols?.[0]; if (p) { onClose(); onGo(p); } }
      });
    }, query ? 150 : 0);
    return () => window.clearTimeout(t);
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = found?.symbols ?? [];
  const choose = (i: number) => { const p = list[i]; onClose(); if (p) onGo(p); };
  return (
    <div className="code-quick-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="code-quick" role="dialog" aria-label="Go to a symbol in the project">
        <input
          autoFocus
          aria-label="Symbol in the project"
          placeholder="Go to a function, class or type in any file"
          value={query}
          spellCheck={false}
          role="combobox"
          aria-expanded
          aria-controls="code-project-symbols"
          aria-activedescendant={list[lit] ? `code-project-symbol-${lit}` : undefined}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setLit((i) => Math.min(list.length - 1, i + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setLit((i) => Math.max(0, i - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); if (found?.query === query) choose(lit); else enterWaiting.current = true; }
            else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          }}
        />
        <ul id="code-project-symbols" role="listbox" aria-label="Symbols in the project">
          {list.map((p, i) => (
            <li key={`${p.path}:${p.line}:${p.character}:${p.name}`} id={`code-project-symbol-${i}`} role="option" aria-selected={i === lit} onMouseEnter={() => setLit(i)} onMouseDown={(ev) => ev.preventDefault()} onClick={() => choose(i)}>
              <span className="code-quick-name">{p.name}{p.container && <span className="code-refs-folder"> {p.container}</span>}</span>
              <span className="code-quick-where">{p.kind} · {p.path}:{p.line + 1}</span>
            </li>
          ))}
          {problem && <li className="code-quick-none" role="presentation">{problem}</li>}
          {!problem && found && list.length === 0 && <li className="code-quick-none" role="presentation">{found.query.trim() ? `Nothing in the project matches “${found.query.trim()}”.` : 'Type part of a name.'}</li>}
        </ul>
      </div>
    </div>
  );
}

/** Find references (Shift+F12): every place the word is used, file by file, narrowed as you type; Enter goes there. */
function ReferencesPicker({ word, places, here, onGo, onClose, kind = 'References' }: { word: string; places: readonly CodeReference[]; here: string; onGo: (place: CodePlace) => void; onClose: () => void; /** What the places are: References, or Implementations. */ kind?: string }) {
  const [query, setQuery] = useState('');
  const [lit, setLit] = useState(0);
  // The open file's uses first, then the project's others by name, then other folders', each in line order.
  const rank = (p: CodePlace) => (p.project ? 2 : p.path === here ? 0 : 1);
  const fileOf = (p: CodePlace) => `${p.project ?? ''}/${p.path}`;
  const sorted = useMemo(() => [...places].sort((a, b) => rank(a) - rank(b) || (a.project ?? '').localeCompare(b.project ?? '') || a.path.localeCompare(b.path) || a.line - b.line || a.character - b.character), [places, here]);
  const found = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? sorted.filter((p) => p.path.toLowerCase().includes(q) || (p.text ?? '').toLowerCase().includes(q)) : sorted).slice(0, 300);
  }, [sorted, query]);
  const files = new Set(places.map(fileOf)).size;
  const choose = (i: number) => { const p = found[i]; onClose(); if (p) onGo(p); };
  return (
    <div className="code-quick-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="code-quick code-refs" role="dialog" aria-label={`${kind} ${kind === 'References' ? 'to' : 'of'} ${word}`}>
        <div className="code-refs-head">
          <span className="code-refs-word">{word}</span>
          <span className="code-refs-count">{places.length === 1 ? '1 place' : `${places.length} places`}{files > 1 ? ` in ${files} files` : ''}</span>
        </div>
        <input
          autoFocus
          aria-label="Narrow the references"
          placeholder="Narrow by file or text"
          value={query}
          spellCheck={false}
          role="combobox"
          aria-expanded
          aria-controls="code-ref-list"
          aria-activedescendant={found[lit] ? `code-ref-${lit}` : undefined}
          onChange={(e) => { setQuery(e.target.value); setLit(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setLit((i) => Math.min(found.length - 1, i + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setLit((i) => Math.max(0, i - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); choose(lit); }
            else if (e.key === 'Escape') { e.preventDefault(); onClose(); }
          }}
        />
        <ul id="code-ref-list" role="listbox" aria-label="References">
          {found.map((p, i) => {
            const name = p.path.split('/').pop() ?? p.path;
            const folder = `${p.project ? `${p.project}/` : ''}${p.path.slice(0, p.path.length - name.length)}`.replace(/\/$/, '');
            const head = i === 0 || fileOf(found[i - 1]!) !== fileOf(p);
            return (
              <li key={`${fileOf(p)}:${p.line}:${p.character}`} id={`code-ref-${i}`} role="option" aria-selected={i === lit} data-first={head || undefined} onMouseEnter={() => setLit(i)} onMouseDown={(ev) => ev.preventDefault()} onClick={() => choose(i)}>
                <span className="code-refs-file" aria-hidden={!head || undefined}>{head ? <>{name}{folder && <span className="code-refs-folder"> {folder}</span>}</> : null}</span>
                <span className="code-refs-text">{p.text || `${name}, line ${p.line + 1}`}</span>
                <span className="code-quick-where">line {p.line + 1}</span>
              </li>
            );
          })}
          {found.length === 0 && <li className="code-quick-none" role="presentation">Nothing matches “{query}”.</li>}
        </ul>
      </div>
    </div>
  );
}

export { type BarMode } from './text/parts';

export function CodeText({ code, lang, bar, setBar, jump, lsp, onShowProblems, onShowTools, base, runner, onFix, debug, canEdit = false, onHistory, onLocalHistory, coverage, first = false }: { /** The first editor: the bar's Undo and Redo are its until one beside it is typed in. */ first?: boolean; /** Shows the open file's saved versions (Local history). */ onLocalHistory?: () => void; /** The lines the last run with coverage ran and missed (from 0), marked in the margin. */ coverage?: FileCoverage | null; /** Shows the file's history (from the blame at the caret: with that commit open). */ onHistory?: (commit?: string) => void; /** Edit with Mobius (Ctrl+I) is offered: a model is set up and the file is in a project. */ canEdit?: boolean; /** Shows Language tools, where a missing server is added. */ onShowTools?: () => void; /** Breakpoints in the gutter (lines from 0; a click on a line's number sets or clears one), and the line a stopped program is at. */ debug?: { breakpoints: readonly Breakpoint[]; at: number | null; toggle: (line: number) => void; /** Opens a breakpoint's condition and message (a right-click on the line's number). */ edit: (line: number) => void }; /** Asks Mobius to fix a problem (the hover's Fix with Mobius, Ctrl+.); left out while Mobius is busy. */ onFix?: (problem: CodeProblem) => void; /** Run buttons beside the file's tests. */ runner?: { results: ReadonlyMap<string, TestResult>; running: boolean; keyOf: (mark: TestMark) => string; run: (mark: TestMark) => void; label: (mark: TestMark) => string }; code: CodeState; lang: Lang; bar: BarMode | null; setBar: (bar: BarMode | null) => void; /** Set to Go to line, for the Outline panel. */ jump?: MutableRefObject<((line: number) => void) | null>; /** Language smarts, when the project has them. */ lsp?: LanguageState; onShowProblems?: () => void; /** The file as the last commit has it, for the change marks; undefined when there is none. */ base?: string }) {
  const later = {} as Later;
  const before1 = { code, lang, bar, setBar, jump, lsp, onShowProblems, onShowTools, base, runner, onFix, debug, canEdit, onHistory, onLocalHistory, coverage };
  const w1 = { ...before1, ...useTextState(before1) };
  const w2 = { ...w1, ...useTextLayout(w1) };
  const w3 = { ...w2, ...useSuggestions(w2, later) };
  const w4 = { ...w3, ...useTyping(w3, later) };
  const w5 = { ...w4, ...usePointing(w4, later) };
  const w6 = { ...w5, ...languageActions(w5, later) };
  const w7 = { ...w6, ...textMenus(w6, later) };
  const w8 = { ...w7, ...useInlineEdit(w7) };
  const w9 = { ...w8, ...textCommands(w8) };
  const w10 = { ...w9, ...drawnLines(w9) };
  const w11 = { ...w10, ...drawnBoxes(w10) };
  const w = { ...w11, ...drawnEdges(w11) };
  Object.assign(later, w);
  const {
    text, closeBar, onFind, goLine, onReplace, onReplaceAll, onSelectAll, refs, path, setRefs, input, menu,
    setMenuState, projectSymbols, setProjectSymbols, symbols, setSymbols, focused, vimOn, vimMode, fontSize, cw, LINE,
    gutterWidth, height, view, changeBars, inView, yOf, caretLine, bps, bpTitle, bpName, testMarks, regions,
    foldedLines, foldAt, sticky, scroller, setView, tokens, content, width, onMouseDown, openMenu, onMouseMove,
    hoverTimer, setHover, measure, guides, inlineMark, useMarks, marks, selRects, boxes, visible, squiggles, cursors,
    hoverBox, sigBox, completeBox, renameBox, peekBox, inlineBox, ghostBox, nextBox, swatches, picker, pickColour,
    blameBox, lensBoxes, caretCol, xOf, completes, choices, complete, onKey, setFocused, mapShown, rows, mapColour,
    TAB, foundLines, rulerClick, rulerMarks, picked, multi, state, vimPending, note, nextEdit, nextPlace, starts,
    nextCount, grammar, extras, openOptions, putBack, history, doc,
  } = w;
  // Where this file is left, for when it is opened again; the first editor's is said on the project's card on the Desk.
  useAtRest(path ? `${code.project}/${path}` : null, `${caretLine}:${caretCol}`, () => {
    keepView(`code:${code.project}/${path}`, [caretLine, caretCol]);
    if (first) keepStop(`code/${code.project}`, `${path.slice(path.lastIndexOf('/') + 1)}${caretLine > 0 ? `, line ${caretLine + 1}` : ''}`);
  });
  return (
    <div className="code-editor">
      <EditorUndo first={first} focused={focused} undo={() => putBack(history.current.undo(doc.current))} redo={() => putBack(history.current.redo(doc.current))} canUndo={history.current.canUndo} canRedo={history.current.canRedo} />
      {bar && <EditorBar key={bar} mode={bar} text={text} onClose={closeBar} onFind={onFind} onLine={goLine} onReplace={onReplace} onReplaceAll={onReplaceAll} onSelectAll={onSelectAll} />}
      {refs && <ReferencesPicker word={refs.word} places={refs.places} kind={refs.kind} here={path} onGo={(p) => void lsp?.goTo(p)} onClose={() => { setRefs(null); requestAnimationFrame(() => input.current?.focus({ preventScroll: true })); }} />}
      {menu && <ContextMenu key={menu.id} x={menu.x} y={menu.y} label={menu.label} items={menu.items} onClose={() => { const id = menu.id; setMenuState((m) => (m?.id === id ? null : m)); }} />}
      {projectSymbols && lsp && <ProjectSymbolPicker ask={(q) => lsp.ask('symbols', 0, 0, q)} onGo={(p) => void lsp.goTo(p)} onClose={() => { setProjectSymbols(false); requestAnimationFrame(() => input.current?.focus({ preventScroll: true })); }} />}
      {symbols && <SymbolPicker text={text} lang={lang} onGo={goLine} onClose={() => { setSymbols(false); requestAnimationFrame(() => input.current?.focus({ preventScroll: true })); }} />}
      <div className="ed" data-focused={focused || undefined} data-vim={vimOn ? vimMode : undefined} data-font={fontSize} style={{ ['--cw' as string]: `${cw}px`, ['--code-line' as string]: `${LINE}px`, ['--code-font' as string]: `${fontSize}px/${LINE}px var(--font-mono)` }}>
        <div className="ed-gutter" style={{ width: gutterWidth }}>
          <div style={{ height, transform: `translateY(${-view.top}px)` }}>
            {changeBars}
            {inView.map((i) => (
              <span key={i} className="ed-n" style={{ top: yOf(i) }} data-cov={coverage?.ran.has(i) ? 'ran' : coverage?.missed.has(i) ? 'missed' : undefined} data-current={i === caretLine || undefined} data-debug={debug ? '' : undefined} data-break={bps.has(i) ? (bps.get(i)!.log ? 'log' : bps.get(i)!.condition ? 'condition' : 'plain') : undefined} data-paused={debug?.at === i || undefined} title={debug ? bpTitle(i) : undefined} onMouseDown={debug ? (e) => { if ((e.target as HTMLElement).closest('button')) return; e.preventDefault(); if (e.button === 0) debug.toggle(i); } : undefined} onContextMenu={debug ? (e) => { e.preventDefault(); debug.edit(i); } : undefined}>
                {debug && (bps.has(i) || debug.at === i) && <span className="ed-bp" aria-label={debug.at === i ? `Paused at line ${i + 1}` : `${bpName(bps.get(i)!)} at line ${i + 1}`} />}
                <span aria-hidden="true">{i + 1}</span>
                {runner && testMarks.has(i) && (() => {
                  const m = testMarks.get(i)!;
                  const result = runner.results.get(runner.keyOf(m));
                  const label = runner.label(m);
                  return (
                    <button type="button" tabIndex={-1} className="ed-run" data-result={result} aria-label={label} title={label} disabled={runner.running && result !== 'running'} onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }} onClick={() => runner.run(m)}>
                      <svg viewBox="0 0 20 20" aria-hidden="true">{result === 'passed' ? <path d="m5 10.5 3.2 3L15 6.5" /> : result === 'failed' ? <path d="m6 6 8 8m0-8-8 8" /> : result === 'running' ? <circle cx="10" cy="10" r="5" /> : <path d="M7 5.5v9l7.5-4.5z" />}</svg>
                    </button>
                  );
                })()}
                {regions.has(i) && (
                  <button
                    type="button"
                    tabIndex={-1}
                    className="ed-fold"
                    data-folded={foldedLines.has(i) || undefined}
                    aria-label={foldedLines.has(i) ? `Open lines ${i + 2} to ${(regions.get(i) ?? i) + 1}` : `Fold lines ${i + 2} to ${(regions.get(i) ?? i) + 1}`}
                    onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); foldAt(i, !foldedLines.has(i)); }}
                  >
                    <svg viewBox="0 0 20 20" aria-hidden="true"><path d={foldedLines.has(i) ? 'm8 6 4 4-4 4' : 'm6 8 4 4 4-4'} /></svg>
                  </button>
                )}
              </span>
            ))}
          </div>
          {sticky.length > 0 && (
            <div className="ed-gutter-sticky" aria-hidden="true">
              {sticky.map((l, k) => <span key={l} className="ed-n" style={{ top: k * LINE }}>{l + 1}</span>)}
            </div>
          )}
        </div>
        <div className="ed-scroll" ref={scroller} onScroll={(e) => { const t = e.currentTarget; setView((v) => ({ ...v, top: t.scrollTop, left: t.scrollLeft })); }}>
          {sticky.length > 0 && (
            <div className="ed-sticky" style={{ width: view.width }} aria-hidden="true">
              {sticky.map((l, k) => (
                <div key={l} className="ed-sticky-line" style={{ top: k * LINE }} onMouseDown={(e) => { e.preventDefault(); goLine(l + 1); }}>
                  {(tokens[l] ?? []).map((t, n) => <span key={n} className={`tok-${t.k}`}>{t.t}</span>)}
                </div>
              ))}
            </div>
          )}
          <div className="ed-content" ref={content} style={{ height, width }} onMouseDown={onMouseDown} onContextMenu={openMenu} onMouseMove={onMouseMove} onMouseLeave={() => { window.clearTimeout(hoverTimer.current); setHover(null); }}>
            <span className="ed-measure" ref={measure} aria-hidden="true">{'M'.repeat(20)}</span>
            {debug?.at != null && <div className="ed-paused-line" style={{ top: yOf(debug.at) }} aria-hidden="true" />}
            {guides}
            {inlineMark}
            {useMarks}
            {marks}
            {selRects}
            {boxes}
            {visible}
            {squiggles}
            {focused && cursors}
            {hoverBox}
            {sigBox}
            {completeBox}
            {renameBox}
            {peekBox}
            {inlineBox}
            {ghostBox}
            {nextBox}
            {swatches}
            <input ref={picker} type="color" className="ed-colour-input" aria-label="Pick a color" tabIndex={-1} onChange={(e) => pickColour(e.target.value)} />
            {blameBox}
            {lensBoxes}
            <textarea
              ref={input}
              className="ed-input"
              style={{ top: yOf(caretLine, caretCol), left: xOf(caretLine, caretCol) }}
              aria-label={`Contents of ${path || 'the file'}`}
              aria-multiline="true"
              aria-autocomplete={completes ? 'list' : undefined}
              aria-expanded={completes ? choices.length > 0 : undefined}
              aria-controls={choices.length > 0 ? 'ed-complete-list' : undefined}
              aria-activedescendant={choices.length > 0 && complete ? `ed-complete-${Math.min(complete.index, choices.length - 1)}` : undefined}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              wrap="off"
              defaultValue=""
              onKeyDown={onKey}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
            />
          </div>
        </div>
        {mapShown && <CodeMinimap view={{ top: view.top, height: view.height, content: height, line: LINE, rows: rows.length }} rows={rows} colour={mapColour} tab={TAB} found={foundLines} onScroll={(top) => { if (scroller.current) scroller.current.scrollTop = top; }} />}
        <div className="ed-ruler" role="presentation" title="Overview: problems, found words, changes and the cursor (click to go there)" onMouseDown={rulerClick}>{rulerMarks}</div>
      </div>
      <footer className="code-status" aria-label="Where the cursor is" data-formats={lsp?.canFormat || undefined}>
        <span>Ln {caretLine + 1}, Col {caretCol + 1}{picked > 0 ? ` (${picked} selected)` : ''}{multi ? ` · ${state.sels.length} cursors` : ''}</span>
        {vimOn && <span className="code-status-vim" role="status" aria-label="Vim mode">{vimStatus(vimMode, vimPending)}</span>}
        {note && <span role="status" className="code-status-note">{note}</span>}
        {nextEdit && nextPlace !== null && <span role="status" className="code-status-next" aria-label="Next edit">Tab: {nextEdit.old} → {nextEdit.now}, line {lineOf(starts, nextPlace) + 1}{nextCount > 1 ? ` (${nextCount} left)` : ''} · Esc</span>}
        {lsp?.status.kind === 'server' && (
          <button type="button" className="code-status-btn" aria-label={`Problems: ${lsp.counts.errors} errors, ${lsp.counts.warnings} warnings`} title="Problems (F8 goes to the next one in this file)" onClick={onShowProblems}>
            <span className="code-status-err" aria-hidden="true" />{lsp.counts.errors}
            <span className="code-status-warn" aria-hidden="true" />{lsp.counts.warnings}
          </button>
        )}
        {lsp?.status.kind === 'failed' && (
          <span className="code-status-missing" title={`${lsp.status.program} would not start: ${lsp.status.message}`}>
            {lsp.status.language} server would not start
            <button type="button" className="code-status-btn" onClick={() => void lsp.retry()}>Retry</button>
          </span>
        )}
        {lsp?.status.kind === 'missing' && (
          onShowTools
            ? <button type="button" className="code-status-btn code-status-missing" title={`${lsp.status.program ? `Install ${lsp.status.program} on this computer (or in this project), or add your own` : 'Add a language server'} for completions, problems and go to definition in ${lsp.status.language}. Opens Language tools.`} onClick={onShowTools}>No {lsp.status.language} server</button>
            : <span className="code-status-missing" title={lsp.status.program ? `Install ${lsp.status.program} on this computer (or in this project) for completions, problems and go to definition in ${lsp.status.language}.` : undefined}>No {lsp.status.language} server</span>
        )}
        <span title={lsp?.status.kind === 'server' ? `Language smarts from ${lsp.status.server}` : grammar ? `Colors from ${grammar.extension}` : undefined}>{langName(path) === 'Plain text' && extras ? extras.language.charAt(0).toUpperCase() + extras.language.slice(1) : langName(path)}</span>
        <span title={code.style.tabs || code.style.size !== 2 || code.style.trimTrailing || code.style.finalNewline !== null ? 'From the project’s .editorconfig' : undefined}>{code.style.tabs ? 'Tab size' : 'Spaces'}: {TAB}</span>
        <button type="button" className="code-status-btn code-status-options" aria-haspopup="menu" title="Vim keys, suggestions, word wrap, line blame and the editor's other switches" onClick={openOptions}>Options</button>
      </footer>
    </div>
  );
}
