import { expandAbbreviation } from './code-emmet';
import { CODE_FONT_DEFAULT, CODE_FONT_KEY, lineFor, readCodeFont, stepCodeFont } from './code-font';
import { CodeMinimap } from './CodeMinimap';
import { MAP_MIN_EDITOR, MINIMAP_KEY, keepMinimap, readMinimap } from './code-minimap';
import { WRAP_KEY, keepWrap, moveRows, readWrap, segmentOf, segmentStart, sliceTokens, wrapBreaks, type RowLayout } from './code-wrap';
import { APP_SETTING_EVENT } from './settings/app-settings';
import { KEYS_EVENT, mapKeyEvent, readKeyMap, type KeyMap } from './code-keys';
import { useCallback, type MutableRefObject, type MouseEvent as ReactMouseEvent, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { IS_MAC, fileScore, findAll, findPattern, indentLines, langName, newLine, pasteIndented, replacement, toggleComment, typePair, type FindOptions } from './code-edit';
import { grammarLines, useGrammar } from './code-grammar';
import type { Breakpoint } from './code-debug';
import { coloursIn, pickedText, showsColours, type ColourAt } from './code-colour';
import { changeMarks, codeOutline, colourLines, langOf, definitionsIn, nameColumn, lineDiff, pairColours, semanticKind, withSemantic, type ChangeMark, type Lang, type Token, type TokenKind } from './code-view';
import {
  History, addCursorV, addNextMatch, applyChanges, foldRegions, foldsHiding, mapPos, matchBracket, replaceSpans, stickyScopes, visibleRows, colAt, copyLines, cursor, deleteBy, deleteLines, docOf, editEach, end, home, insertText, lineEnd, lineOf, lineStarts,
  moveH, moveLines, moveV, normalize, selFrom, selTo, selectAll, selectLine, single, visualCol, wordAt, wordUses, type Cells, type DocState, type Step,
} from './code-doc';
import type { CodeBlame, CodeInlayHint, CodeAction, CodeAnswer, CodeCompletion, CodePlace, CodeProblem, CodeSignature, CodeSymbol } from '@mobius/shared';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { fitting, offsetOf, spansOf, type LanguageState } from './code-lsp';
import type { CodeState, TestResult } from './useCode';
import { testsIn, type TestMark } from './code-run';
import type { FileCoverage } from './code-coverage';
import { vimKey, vimStatus, type VimMode, type VimReg } from './code-vim';
import { afterTyping, ghostFrom, nextWord, suggestsHere } from './code-suggest';
import { editedWord, nextPlaces, type WordEdit } from './code-next-edit';
import { boxSels } from './code-box';
import { formatLines } from './code-format-range';
import { codeFromAnswer, fitIndent, indentAt, inlinePrompt, inlineSpan, problemAt, type InlineSpan } from './code-mobius';
import { MAIN_BOT_ID, MAX_CONTEXT_ITEM_CHARS, conversationIdFor, isNotesFailure } from '@mobius/shared';
import { MobiusMark } from './MobiusMark';
import { relativeTime } from './relative-time';

const PAD_TOP = 8;
const PAD_LEFT = 8;
const PAD_BOTTOM = 40;
/** Lines drawn past each edge of the view, so a quick scroll never shows a gap. */
const OVERSCAN = 30;
const NO_PROBLEMS: CodeProblem[] = [];
/** How long the pointer rests on a word before what the language server says about it shows. */
const HOVER_DELAY = 450;
const COMPLETE_DELAY = 120;
/** How long the caret rests before its word's uses are marked. */
const USES_DELAY = 250;
const wordStartBefore = (t: string, at: number): number => { let a = at; while (a > 0 && /[\p{L}\p{N}_$]/u.test(t[a - 1]!)) a -= 1; return a; };
const KIND_MARK: Record<string, string> = { method: 'm', function: 'f', constructor: 'c', field: 'p', variable: 'v', class: 'C', interface: 'I', module: 'M', property: 'p', enum: 'E', keyword: 'k', snippet: 's', constant: 'K', struct: 'S', type: 'T', file: 'F', folder: 'F' };

/** Hover text from a language server: its code blocks coloured as code, the rest as written. */
function HoverText({ text, lang }: { text: string; lang: Lang }) {
  const parts: React.ReactNode[] = [];
  const re = /```[^\n]*\n([\s\S]*?)```/g;
  let at = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const before = text.slice(at, m.index).trim();
    if (before) parts.push(<p key={`t${at}`}>{before}</p>);
    const lines = m[1]!.replace(/\n$/, '').split('\n');
    const toks = colourLines(lines, lang);
    parts.push(<pre key={`c${m.index}`} className="ed-hover-code">{lines.map((_, i) => <div key={i}>{(toks[i] ?? []).map((t, k) => <span key={k} className={`tok-${t.k}`}>{t.t}</span>)}</div>)}</pre>);
    at = m.index + m[0].length;
  }
  const rest = text.slice(at).trim();
  if (rest) parts.push(<p key="rest">{rest}</p>);
  return <>{parts}</>;
}

export type BarMode = 'find' | 'replace' | 'line';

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

type CodeReference = CodePlace & { text?: string };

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

/** The span where two texts differ, for input the editor did not make itself (a word chosen in an input method, a fill). */
function diffSpan(before: string, after: string): { from: number; to: number; insert: string } | null {
  if (before === after) return null;
  let a = 0;
  while (a < before.length && a < after.length && before[a] === after[a]) a += 1;
  let b = 0;
  while (b < before.length - a && b < after.length - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b += 1;
  return { from: a, to: before.length - b, insert: after.slice(a, after.length - b) };
}

/**
 * The Code editor: it draws its own text, cursors and selections, so it can have many cursors at once and stays quick
 * in long files (only the lines in view are drawn). Keys go to a hidden text field that holds the whole text, so
 * input methods, screen readers and the clipboard work as in any text field; every change is made by the editor
 * itself, at every cursor, and kept for its own undo. Keys follow VS Code: Ctrl+D adds the next match, Alt+click
 * and Ctrl+Alt+Up or Down add cursors, Alt+Up or Down move lines, Shift+Alt+Up or Down copy them, Ctrl+Shift+K
 * deletes them, Ctrl+L selects a line, Esc goes back to one cursor.
 */
/** Inline blame is on unless the person turned it off. */
const BLAME_KEY = 'mobius.code.blame';
/** How long typing rests before the blame is read again. */
/** A line's tokens with its inlay hints between them, each in the cells it takes. */
function withHints(toks: readonly Token[], hints: readonly (Cells & { label: string; kind: number })[], cw: number): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let at = 0;
  let h = 0;
  const hint = (x: Cells & { label: string; kind: number }) => out.push(<span key={`h${h}`} className="ed-hint" data-kind={x.kind === 2 ? 'param' : x.kind === 1 ? 'type' : undefined} style={{ width: x.w * cw }} aria-hidden="true">{x.label.trim()}</span>);
  toks.forEach((t, k) => {
    let rest = t.t;
    let part = 0;
    while (h < hints.length && hints[h]!.col < at + rest.length) {
      const cut = hints[h]!.col - at;
      if (cut > 0) out.push(<span key={`${k}.${part++}`} className={`tok-${t.k}`}>{rest.slice(0, cut)}</span>);
      rest = rest.slice(Math.max(0, cut));
      at += Math.max(0, cut);
      hint(hints[h]!);
      h += 1;
    }
    if (rest) out.push(<span key={`${k}.${part}`} className={`tok-${t.k}`}>{rest}</span>);
    at += rest.length;
  });
  while (h < hints.length) { hint(hints[h]!); h += 1; }
  return out;
}

const BLAME_DELAY = 700;
const LENS_KEY = 'mobius.code.references';
const HINTS_KEY = 'mobius.code.inlayHints';
const SEMANTIC_KEY = 'mobius.code.semantic';
const EMMET_KEY = 'mobius.code.emmet';
const PASTE_FIT_KEY = 'mobius.code.pasteIndent';
const VIM_KEY = 'mobius.code.vim';
/** How long typing rests before reference counts are asked again, and the most definitions counted in a file. */
const LENS_DELAY = 1200;
const LENS_MAX = 40;

/** How long typing rests before a suggestion is asked for. */
const SUGGEST_DELAY = 350;
/** How long typing rests before a word just changed is looked for elsewhere (next edit). */
const NEXT_EDIT_DELAY = 500;

/** Edit with Mobius: the lines, what they were, and where the asking is. */
interface InlineEdit {
  span: InlineSpan;
  was: string;
  chat: string;
  state: 'asking' | 'working' | 'shown' | 'failed';
  /** How many times it was asked: the first ask carries the lines, the rest follow on in the same chat. */
  asks: number;
  /** The answer as it streams. */
  answer: string;
  last?: string;
  problem?: string | undefined;
  /** Mobius's change in the file: where its lines are, and the file's text with it. */
  made?: { from: number; to: number; text: string } | undefined;
}

export function CodeText({ code, lang, bar, setBar, jump, lsp, onShowProblems, onShowTools, base, runner, onFix, debug, canEdit = false, onHistory, onLocalHistory, coverage }: { /** Shows the open file's saved versions (Local history). */ onLocalHistory?: () => void; /** The lines the last run with coverage ran and missed (from 0), marked in the margin. */ coverage?: FileCoverage | null; /** Shows the file's history (from the blame at the caret: with that commit open). */ onHistory?: (commit?: string) => void; /** Edit with Mobius (Ctrl+I) is offered: a model is set up and the file is in a project. */ canEdit?: boolean; /** Shows Language tools, where a missing server is added. */ onShowTools?: () => void; /** Breakpoints in the gutter (lines from 0; a click on a line's number sets or clears one), and the line a stopped program is at. */ debug?: { breakpoints: readonly Breakpoint[]; at: number | null; toggle: (line: number) => void; /** Opens a breakpoint's condition and message (a right-click on the line's number). */ edit: (line: number) => void }; /** Asks Mobius to fix a problem (the hover's Fix with Mobius, Ctrl+.); left out while Mobius is busy. */ onFix?: (problem: CodeProblem) => void; /** Run buttons beside the file's tests. */ runner?: { results: ReadonlyMap<string, TestResult>; running: boolean; keyOf: (mark: TestMark) => string; run: (mark: TestMark) => void; label: (mark: TestMark) => string }; code: CodeState; lang: Lang; bar: BarMode | null; setBar: (bar: BarMode | null) => void; /** Set to Go to line, for the Outline panel. */ jump?: MutableRefObject<((line: number) => void) | null>; /** Language smarts, when the project has them. */ lsp?: LanguageState; onShowProblems?: () => void; /** The file as the last commit has it, for the change marks; undefined when there is none. */ base?: string }) {
  // Indents as the project's .editorconfig asks (two spaces when it says nothing).
  const TAB = code.style.size;
  const UNIT = code.style.tabs ? '\t' : ' '.repeat(TAB);
  const [keyMap, setKeyMap] = useState<KeyMap>(readKeyMap);
  const [emmetOn, setEmmetOnState] = useState<boolean>(() => { try { return window.localStorage.getItem(EMMET_KEY) !== '0'; } catch { return true; } });
  const setEmmetOn = (on: boolean) => { setEmmetOnState(on); try { window.localStorage.setItem(EMMET_KEY, on ? '1' : '0'); } catch { /* Not kept. */ } };
  const [pasteFit, setPasteFitState] = useState<boolean>(() => { try { return window.localStorage.getItem(PASTE_FIT_KEY) !== '0'; } catch { return true; } });
  const setPasteFit = (on: boolean) => { setPasteFitState(on); try { window.localStorage.setItem(PASTE_FIT_KEY, on ? '1' : '0'); } catch { /* Not kept. */ } };
  const pasteFitRef = useRef(pasteFit);
  pasteFitRef.current = pasteFit;
  const emmetMode: 'html' | 'jsx' | 'css' | null = /\.(html?|vue|svelte|astro)$/i.test(code.open?.path ?? '') ? 'html' : /\.(jsx|tsx)$/i.test(code.open?.path ?? '') ? 'jsx' : /\.(css|scss|less)$/i.test(code.open?.path ?? '') ? 'css' : null;
  useEffect(() => { const take = () => setKeyMap(readKeyMap()); window.addEventListener(KEYS_EVENT, take); return () => window.removeEventListener(KEYS_EVENT, take); }, []);
  const path = code.open?.path ?? '';
  const doc = useRef<DocState>(docOf(code.draft));
  const history = useRef(new History());
  const goals = useRef<number[] | null>(null);
  const shownPath = useRef(path);
  const folds = useRef<Set<number>>(new Set());
  const [, setVersion] = useState(0);
  const redraw = () => setVersion((v) => v + 1);
  // Another file, or the text changed outside the editor (Revert, a change kept from Mobius): start from it.
  if (shownPath.current !== path) {
    shownPath.current = path;
    doc.current = docOf(code.draft);
    history.current.clear();
    folds.current = new Set();
  } else if (doc.current.text !== code.draft) {
    // Changed outside the editor (Revert, a change kept from Mobius, a reload): kept as a step of its own, so undo
    // stays exact and can take it back too, with the cursors moved along with it.
    const was = doc.current;
    const span = diffSpan(was.text, code.draft);
    if (span) {
      const changes = [span];
      const n = normalize(was.sels.map((s) => ({ anchor: mapPos(s.anchor, changes), head: mapPos(s.head, changes) })), was.primary);
      const step = { state: { text: code.draft, sels: n.sels, primary: n.primary }, changes };
      history.current.seal();
      history.current.record(was, step, 'outside');
      history.current.seal();
      if (folds.current.size > 0) folds.current = new Set([...folds.current].map((p) => mapPos(p, changes, false)));
      doc.current = step.state;
    }
  }
  const state = doc.current;
  const text = state.text;

  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const measure = useRef<HTMLSpanElement>(null);
  // The text size (code-font.ts), the same in every editor: a change in one, or in Settings, reaches them all.
  const [fontSize, setFontSizeState] = useState(readCodeFont);
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<string>).detail === CODE_FONT_KEY) setFontSizeState(readCodeFont()); };
    window.addEventListener(APP_SETTING_EVENT, on);
    return () => window.removeEventListener(APP_SETTING_EVENT, on);
  }, []);
  const setFontSize = (size: number) => {
    try { window.localStorage.setItem(CODE_FONT_KEY, String(size)); } catch { /* Not kept. */ }
    setFontSizeState(size);
    window.dispatchEvent(new CustomEvent(APP_SETTING_EVENT, { detail: CODE_FONT_KEY }));
  };
  const LINE = lineFor(fontSize);
  // Word wrap (Alt+Z, the editor's menu, Settings › Code): the same in every editor, as the text size is.
  const [wrapOn, setWrapOnState] = useState(readWrap);
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<string>).detail === WRAP_KEY) setWrapOnState(readWrap()); };
    window.addEventListener(APP_SETTING_EVENT, on);
    return () => window.removeEventListener(APP_SETTING_EVENT, on);
  }, []);
  const setWrapOn = (on: boolean) => {
    keepWrap(on);
    setWrapOnState(on);
    window.dispatchEvent(new CustomEvent(APP_SETTING_EVENT, { detail: WRAP_KEY }));
  };
  const [mapOn, setMapOnState] = useState(readMinimap);
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<string>).detail === MINIMAP_KEY) setMapOnState(readMinimap()); };
    window.addEventListener(APP_SETTING_EVENT, on);
    return () => window.removeEventListener(APP_SETTING_EVENT, on);
  }, []);
  const setMapOn = (on: boolean) => {
    keepMinimap(on);
    setMapOnState(on);
    window.dispatchEvent(new CustomEvent(APP_SETTING_EVENT, { detail: MINIMAP_KEY }));
  };
  const composing = useRef(false);
  const [view, setView] = useState({ top: 0, left: 0, height: 600, width: 800 });
  const [cw, setCw] = useState(8);
  const [focused, setFocused] = useState(false);
  const [found, setFound] = useState<{ marks: [number, number][]; at: number }>({ marks: [], at: 0 });
  useEffect(() => { setFound({ marks: [], at: 0 }); }, [path]);
  // Language smarts: completions, what the pointer rests on, a rename being typed, and a passing note.
  const [complete, setComplete] = useState<{ items: CodeCompletion[]; line: number; min: number; index: number } | null>(null);
  const [hover, setHover] = useState<{ at: number; text: string; problems: CodeProblem[] } | null>(null);
  const [rename, setRename] = useState<{ from: number; to: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /** A menu at a point: the quick fixes, or the editor's own right-click menu. */
  const [menu, setMenuState] = useState<{ id: number; x: number; y: number; label: string; items: ContextMenuItem[] } | null>(null);
  const menuId = useRef(0);
  // Each menu is new, so one opened while the last is still fading out is not closed with it.
  const setMenu = (m: { x: number; y: number; label: string; items: ContextMenuItem[] } | null) => setMenuState(m ? { ...m, id: (menuId.current += 1) } : null);
  const [refs, setRefs] = useState<{ word: string; places: CodeReference[]; kind?: string } | null>(null);
  // The uses of the symbol at the caret, marked as it rests (from the language server, or the word's own uses), for
  // the text they were found in.
  const [uses, setUses] = useState<{ text: string; ranges: [number, number, number][] } | null>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const completeTimer = useRef<number | undefined>(undefined);
  const completeAsk = useRef(0);
  // Signature help: the call the caret is in, shown above it while its arguments are typed.
  const [sig, setSig] = useState<{ signatures: CodeSignature[]; index: number; more: number } | null>(null);
  const sigAsk = useRef(0);
  const sigTimer = useRef<number | undefined>(undefined);
  // Edit with Mobius (Ctrl+I): a change asked for in words, made in place and marked as Mobius's until it is kept.
  // Each edit asks in a chat of its own, so a follow-up ("and add a test") knows what came before.
  const [inline, setInline] = useState<InlineEdit | null>(null);
  const inlineNow = useRef(inline);
  inlineNow.current = inline;
  const inlineField = useRef<HTMLInputElement>(null);
  useEffect(() => { setComplete(null); setHover(null); setRename(null); setNote(null); setMenu(null); setRefs(null); sigAsk.current += 1; setSig(null); setInline((was) => { if (was?.state === 'working') void window.mobius.agent.cancel(was.chat); return null; }); }, [path]);
  useEffect(() => () => { window.clearTimeout(hoverTimer.current); window.clearTimeout(completeTimer.current); window.clearTimeout(sigTimer.current); }, []);
  const fileProblems = lsp?.problems.get(path) ?? NO_PROBLEMS;
  // Change marks against the last commit, worked out a moment behind the typing; one open shows what was there.
  const [peek, setPeek] = useState<number | null>(null);
  useEffect(() => { setPeek(null); }, [path]);
  /** Peek definition (Alt+F12): the definition's lines shown under the caret's line, without leaving the file. */
  // The colour picker for a colour in a style sheet: which colour it is changing, and where.
  const picking = useRef<{ colour: ColourAt; at: number } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [defPeek, setDefPeek] = useState<{ line: number; word: string; place: CodePlace; from: number; lines: string[] } | null>(null);
  useEffect(() => { setDefPeek(null); }, [path]);
  const smart = lsp?.status.kind === 'server';
  /** Completions come from the server, or from installed snippets alone. */
  const completes = smart || lsp?.snippets === true;

  const lines = useMemo(() => text.split('\n'), [text]);
  const settled = useDeferredValue(text);
  const changes = useMemo<ChangeMark[]>(() => (base === undefined || settled.length > 2_000_000 ? [] : changeMarks(lineDiff(base, settled))), [base, settled]);
  const starts = useMemo(() => lineStarts(text), [text]);
  // Folding: closed regions kept as the places their first lines start, so they move with changes above them.
  const [foldsVersion, setFoldsVersion] = useState(0);
  const [symbols, setSymbols] = useState(false);
  const [projectSymbols, setProjectSymbols] = useState(false);
  const regions = useMemo(() => foldRegions(lines, TAB), [lines, TAB]);
  const testMarks = useMemo(() => (runner ? new Map(testsIn(text, lang, path).map((m) => [m.line, m])) : new Map<number, TestMark>()), [runner !== undefined, text, lang, path]); // eslint-disable-line react-hooks/exhaustive-deps
  const foldedLines = useMemo(() => {
    const out = new Set<number>();
    for (const p of folds.current) {
      if (p > text.length) continue;
      const l = lineOf(starts, p);
      if (starts[l] === p && regions.has(l)) out.add(l);
    }
    return out;
  }, [starts, regions, foldsVersion, text.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // With word wrap, the view's width in characters, and where each long line breaks onto its next rows.
  const wrapCap = wrapOn ? Math.max(20, Math.floor((view.width - PAD_LEFT - 2 * cw) / cw)) : Infinity;
  const breaks = useMemo(() => {
    const out = new Map<number, number[]>();
    if (!Number.isFinite(wrapCap)) return out;
    lines.forEach((l, i) => { if (l.length > wrapCap || l.includes('\t')) { const b = wrapBreaks(l, wrapCap, TAB); if (b.length) out.set(i, b); } });
    return out;
  }, [lines, wrapCap, TAB]);
  const { rows, rowOf } = useMemo(() => {
    const plain = visibleRows(lines.length, regions, foldedLines);
    if (breaks.size === 0) return plain;
    // A wrapped line takes a row for each of its parts; rowOf is its first.
    const out: number[] = [];
    const at = new Int32Array(lines.length).fill(-1);
    for (const l of plain.rows) { at[l] = out.length; for (let k = 0; k <= (breaks.get(l)?.length ?? 0); k += 1) out.push(l); }
    return { rows: out, rowOf: at };
  }, [lines.length, regions, foldedLines, breaks]);
  const geo = useRef({ rows, rowOf, regions, foldedLines, starts, breaks });
  geo.current = { rows, rowOf, regions, foldedLines, starts, breaks };
  /** The top of a line's row that holds place `col` (its first row when not given). */
  const yOf = (line: number, col = 0) => PAD_TOP + (Math.max(0, rowOf[line] ?? line) + segmentOf(breaks.get(line), col)) * LINE;
  /** The bottom of a line's last row. */
  const yEnd = (line: number) => PAD_TOP + (Math.max(0, rowOf[line] ?? line) + (breaks.get(line)?.length ?? 0) + 1) * LINE;
  /** The rows of the view as moving up and down by rows reads them (word wrap). */
  const rowLayout = (): RowLayout => {
    const g = geo.current;
    const t = doc.current.text;
    return {
      count: g.rows.length,
      rowOf: (pos) => {
        let l = lineOf(g.starts, pos);
        while (l > 0 && (g.rowOf[l] ?? 0) < 0) l -= 1;
        return Math.max(0, g.rowOf[l] ?? 0) + segmentOf(g.breaks.get(l), pos - g.starts[l]!);
      },
      row: (r) => {
        const l = g.rows[r];
        if (l === undefined) return null;
        const b = g.breaks.get(l);
        const seg = r - (g.rowOf[l] ?? 0);
        const ls = g.starts[l]!;
        const le = lineEnd(t, g.starts, l);
        const last = !b || seg >= b.length;
        return { from: ls + segmentStart(b, seg), to: last ? le : ls + b[seg]!, last };
      },
    };
  };
  const shown = (line: number) => (rowOf[line] ?? -1) >= 0;
  const setFolds = (next: Set<number>) => { folds.current = next; setFoldsVersion((v) => v + 1); };
  /** Opens the folds that hide `line`, so a cursor sent there is seen. */
  const openAround = (line: number) => {
    const g = geo.current;
    const hiding = foldsHiding(line, g.regions, g.foldedLines);
    if (hiding.length === 0) return;
    const next = new Set(folds.current);
    for (const l of hiding) next.delete(g.starts[l]!);
    setFolds(next);
  };
  /** Ctrl+Shift+[ closes the innermost open region around a line, Ctrl+Shift+] opens the innermost closed one. */
  const foldAt = (line: number, close: boolean) => {
    const g = geo.current;
    const around = [...g.regions].filter(([a, b]) => a <= line && line <= b).sort((x, y) => y[0] - x[0]);
    const pick = close ? around.find(([a]) => !g.foldedLines.has(a)) : around.find(([a]) => g.foldedLines.has(a));
    if (!pick) return;
    const next = new Set(folds.current);
    if (close) next.add(g.starts[pick[0]]!); else next.delete(g.starts[pick[0]]!);
    setFolds(next);
    // A cursor inside a region just closed goes to the end of its first line, as in VS Code.
    if (close) {
      const st = g.starts;
      const moved = doc.current.sels.map((s) => {
        const l = lineOf(st, s.head);
        return l > pick[0] && l <= pick[1] ? cursor(lineEnd(doc.current.text, st, pick[0])) : s;
      });
      const n = normalize(moved, doc.current.primary);
      doc.current = { ...doc.current, sels: n.sels, primary: n.primary };
      redraw();
    }
  };
  const stepLine = (line: number, by: number): number => {
    const g = geo.current;
    let l = line;
    while (l > 0 && (g.rowOf[l] ?? 0) < 0) l -= 1;
    const t = (g.rowOf[l] ?? 0) + by;
    if (t < 0) return -1;
    if (t >= g.rows.length) return g.rowOf.length;
    return g.rows[t]!;
  };
  /** Up or down: by rows when lines wrap, else by lines (skipping folded ones). */
  const moveUpDown = (st: DocState, by: number, extend: boolean) => {
    const g = goals.current ?? st.sels.map(() => null) as (number | null)[];
    return geo.current.breaks.size > 0 ? moveRows(st, by, extend, g, TAB, rowLayout()) : moveV(st, by, extend, g, TAB, stepLine);
  };
  const widest = useMemo(() => lines.reduce((m, l) => Math.max(m, l.includes('\t') ? visualCol(l, l.length, TAB) : l.length), 0), [lines, TAB]);

  // The width of one character, measured in the editor's own font, and the size of the view.
  useLayoutEffect(() => {
    const el = scroller.current;
    const m = measure.current;
    if (!el || !m) return;
    const size = () => {
      const w = m.getBoundingClientRect().width / 20;
      if (w > 0) setCw(w);
      setView((v) => ({ ...v, height: el.clientHeight, width: el.clientWidth }));
      setEdWidth(el.parentElement?.clientWidth ?? 0);
    };
    size();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(size);
    ro.observe(el);
    ro.observe(m);
    return () => ro.disconnect();
  }, []);

  const firstRow = Math.max(0, Math.floor((view.top - PAD_TOP) / LINE) - OVERSCAN);
  const lastRow = Math.max(0, Math.min(rows.length - 1, Math.ceil((view.top + view.height) / LINE) + OVERSCAN));
  const first = rows[firstRow] ?? 0;
  const last = rows[lastRow] ?? 0;
  // An installed extension's grammar colours its language; Code's own colouring otherwise.
  const extras = useGrammar(path);
  const grammar = extras?.grammar ? { ...extras, grammar: extras.grammar } : null;
  const colourTo = useCallback((of: readonly string[], end: number) => {
    const toks = grammar ? grammarLines(grammar.grammar, of.slice(0, end + 1)) : colourLines(of.slice(0, end + 1), lang);
    // Brackets coloured by depth in code; prose (Markdown, plain text) keeps them plain.
    return lang === 'md' || (!grammar && lang === 'plain') ? toks : pairColours(toks);
  }, [lang, grammar?.grammar]); // eslint-disable-line react-hooks/exhaustive-deps
  const tokens = useMemo(() => colourTo(lines, last), [colourTo, lines, last]);
  // The minimap is there for a file longer than its view, in an editor with room for one. It is drawn from the text a
  // moment behind the typing, so a key is never held up by it.
  const mapWanted = mapOn && lines.length * LINE > view.height;
  const [edWidth, setEdWidth] = useState(0);
  const mapShown = mapWanted && edWidth >= MAP_MIN_EDITOR;
  const mapLines = useDeferredValue(lines);
  const mapColour = useCallback((end: number) => colourTo(mapLines, end), [colourTo, mapLines]);
  const foundLines = useMemo(() => new Set(mapShown ? found.marks.slice(0, 5000).map(([a]) => lineOf(starts, a)) : []), [mapShown, found.marks, starts]);

  const primary = state.sels[state.primary] ?? state.sels[0]!;
  // As the caret rests in a word, its uses are asked for (the language server's, else the same word's).
  const usesAsk = useRef(0);
  const caretAt = state.sels.length === 1 && primary.anchor === primary.head ? primary.head : -1;
  useEffect(() => {
    usesAsk.current += 1;
    if (caretAt < 0) { setUses(null); return undefined; }
    const n = usesAsk.current;
    const t = window.setTimeout(() => void (async () => {
      const now = doc.current.text;
      const [a, b] = wordAt(now, caretAt);
      if (a === b) { setUses(null); return; }
      if (smart && lsp) {
        const st = lineStarts(now);
        const l = lineOf(st, caretAt);
        const answer = await lsp.ask('highlights', l, caretAt - st[l]!);
        if (n !== usesAsk.current) return;
        if (answer.ok && answer.ranges) {
          setUses({ text: now, ranges: answer.ranges.map(([sl, sc, el, ec, kind]) => [offsetOf(st, now.length, sl, sc), offsetOf(st, now.length, el, ec), kind]) });
          return;
        }
      }
      setUses({ text: now, ranges: wordUses(now, caretAt).map(([x, y]) => [x, y, 1]) });
    })(), USES_DELAY);
    return () => window.clearTimeout(t);
  }, [text, caretAt, smart]); // eslint-disable-line react-hooks/exhaustive-deps
  // Suggestions as you type (when turned on): a moment after typing stops at the end of a line, the model on this
  // computer is asked what comes next, and its answer shows as grey text at the cursor. Tab takes it, Ctrl+Right a word.
  const [ghost, setGhost] = useState<{ at: number; text: string; doc: string } | null>(null);
  const suggestAsk = useRef(0);
  const suggestTold = useRef(false);
  const suggesting = !!lsp?.suggestOn && focused;
  useEffect(() => {
    if (ghost && (ghost.doc !== text || ghost.at !== caretAt)) setGhost(null);
    if (!suggesting || caretAt < 0 || (ghost && ghost.doc === text && ghost.at === caretAt)) return undefined;
    const ask = (suggestAsk.current += 1);
    const lineAfter = text.slice(caretAt, lineEnd(text, starts, lineOf(starts, caretAt)));
    if (!suggestsHere(lineAfter) || text.slice(0, caretAt).trim() === '') return undefined;
    const t = window.setTimeout(() => {
      void lsp!.suggest(text.slice(0, caretAt), text.slice(caretAt)).then((got) => {
        if (ask !== suggestAsk.current || doc.current.text !== text) return;
        if (!got.ok) {
          // Said once: a model that cannot help is not news on every pause.
          if (got.reason !== 'failed' && !suggestTold.current) { suggestTold.current = true; setNote(got.message); }
          return;
        }
        const shown = ghostFrom(got.text, lineAfter);
        if (shown) setGhost({ at: caretAt, text: shown, doc: text });
      });
    }, SUGGEST_DELAY);
    return () => window.clearTimeout(t);
  }, [text, caretAt, suggesting]); // eslint-disable-line react-hooks/exhaustive-deps
  // Next edit: a word changed into another (a name, mostly) offers the same change at the other places that still have
  // the old word; Tab makes it at the next one and goes there, Esc puts it away (code-next-edit.ts). Worked out a moment
  // after typing rests, from the text before that run of typing.
  const [nextEdit, setNextEdit] = useState<(WordEdit & { doc: string }) | null>(null);
  const typedFrom = useRef<{ base: string; last: string } | null>(null);
  const selfEdit = useRef(false);
  useEffect(() => {
    if (selfEdit.current) { selfEdit.current = false; typedFrom.current = null; return undefined; }
    if (!focused) { typedFrom.current = null; return undefined; }
    const run = typedFrom.current;
    if (!run) { typedFrom.current = { base: text, last: text }; return undefined; }
    if (run.last === text) return undefined;
    run.last = text;
    const t = window.setTimeout(() => {
      const r = typedFrom.current;
      if (!r || doc.current.text !== text) return;
      const found = editedWord(r.base, text);
      typedFrom.current = { base: text, last: text };
      setNextEdit(found && nextPlaces(text, found.old, 0).length > 0 ? { ...found, doc: text } : null);
    }, NEXT_EDIT_DELAY);
    return () => window.clearTimeout(t);
  }, [text, focused]); // eslint-disable-line react-hooks/exhaustive-deps
  // Inline blame (as GitLens shows it): who last changed the caret's line, when, and why, at the line's end. Read again
  // a moment after typing rests, for the text as typed; a line changed since shows as not committed yet.
  const [blameOn, setBlameOnState] = useState<boolean>(() => { try { return window.localStorage.getItem(BLAME_KEY) !== '0'; } catch { return true; } });
  const setBlameOn = (on: boolean) => { setBlameOnState(on); try { window.localStorage.setItem(BLAME_KEY, on ? '1' : '0'); } catch { /* Not kept. */ } };
  const [blame, setBlame] = useState<{ path: string; text: string; data: CodeBlame } | null>(null);
  const tracked = base !== undefined;
  useEffect(() => {
    const api = window.mobius.code;
    const project = code.project;
    if (!blameOn || !tracked || !project || !path || !api?.blame) { setBlame(null); return undefined; }
    let live = true;
    const t = window.setTimeout(() => {
      void api.blame!(project, path, text).then((got) => { if (live && !isNotesFailure(got) && got.ok) setBlame({ path, text, data: got }); }, () => undefined);
    }, blame?.path === path ? BLAME_DELAY : 0);
    return () => { live = false; window.clearTimeout(t); };
  }, [text, path, blameOn, tracked]); // eslint-disable-line react-hooks/exhaustive-deps
  // Reference counts (VS Code's code lens): at the end of each definition's line, how many places use it, from the
  // language server; a click lists them. Asked a moment after typing rests, for definitions the outline finds.
  const [lensOn, setLensOnState] = useState<boolean>(() => { try { return window.localStorage.getItem(LENS_KEY) !== '0'; } catch { return true; } });
  const setLensOn = (on: boolean) => { setLensOnState(on); try { window.localStorage.setItem(LENS_KEY, on ? '1' : '0'); } catch { /* Not kept. */ } };
  const [lenses, setLenses] = useState<{ path: string; text: string; counts: Map<number, { at: number; n: number; name: string }> } | null>(null);
  const lensServer = lsp?.status.kind === 'server';
  useEffect(() => {
    if (!lensOn || !lensServer || !lsp || !path || lang === 'md') { setLenses(null); return undefined; }
    let live = true;
    const t = window.setTimeout(() => void (async () => {
      const rows = text.split('\n');
      const defs = definitionsIn(text, lang).slice(0, LENS_MAX);
      const counts = new Map<number, { at: number; n: number; name: string }>();
      for (const d of defs) {
        const col = nameColumn(rows[d.line] ?? '', d.name);
        if (col < 0) continue;
        const answer = await lsp.ask('references', d.line, col);
        if (!live) return;
        // The definition itself is one of the places.
        if (answer.ok && answer.places) counts.set(d.line, { at: col, n: Math.max(0, answer.places.length - 1), name: d.name });
      }
      if (live) setLenses({ path, text, counts });
    })(), lenses?.path === path ? LENS_DELAY : 300);
    return () => { live = false; window.clearTimeout(t); };
  }, [text, path, lensOn, lensServer]); // eslint-disable-line react-hooks/exhaustive-deps
  // Inlay hints: types and parameter names from the language server, drawn in the line in cells of their own. A line
  // keeps its hints while its text is as it was when they were asked for; typed in, it waits for the next answer.
  const [hintsOn, setHintsOnState] = useState<boolean>(() => { try { return window.localStorage.getItem(HINTS_KEY) !== '0'; } catch { return true; } });
  const setHintsOn = (on: boolean) => { setHintsOnState(on); try { window.localStorage.setItem(HINTS_KEY, on ? '1' : '0'); } catch { /* Not kept. */ } };
  const [hintsGot, setHintsGot] = useState<{ path: string; lines: string[]; hints: CodeInlayHint[] } | null>(null);
  useEffect(() => {
    if (!hintsOn || !lensServer || !lsp || !path || lang === 'md') { setHintsGot(null); return undefined; }
    let live = true;
    const t = window.setTimeout(() => {
      const rows = text.split('\n');
      void lsp.ask('inlayHints', 0, 0, String(Math.min(rows.length, 5000))).then((answer) => { if (live && answer.ok) setHintsGot({ path, lines: rows, hints: answer.hints ?? [] }); });
    }, hintsGot?.path === path ? 400 : 150);
    return () => { live = false; window.clearTimeout(t); };
  }, [text, path, hintsOn, lensServer]); // eslint-disable-line react-hooks/exhaustive-deps
  const hintCells = useMemo(() => {
    const byLine = new Map<number, (Cells & { label: string; kind: number })[]>();
    if (!hintsGot || hintsGot.path !== path || hintsGot.lines.length !== lines.length || wrapOn) return byLine;
    for (const h of hintsGot.hints) {
      const row = lines[h.line];
      // Tabs would move with a hint before them; such lines go without.
      if (row === undefined || row !== hintsGot.lines[h.line] || row.includes('\t') || h.character > row.length) continue;
      const list = byLine.get(h.line) ?? [];
      list.push({ col: h.character, w: h.label.length, label: h.label, kind: h.kind });
      byLine.set(h.line, list);
    }
    for (const list of byLine.values()) list.sort((a, b) => a.col - b.col);
    return byLine;
  }, [hintsGot, lines, path, wrapOn]);
  const hintsRef = useRef(hintCells);
  hintsRef.current = hintCells;
  // Semantic colours: parameters, properties, constants, types and functions as the language server knows them, laid
  // over the text's own colours. A line keeps them while it is as it was when they were asked for.
  const [semanticOn, setSemanticOnState] = useState<boolean>(() => { try { return window.localStorage.getItem(SEMANTIC_KEY) !== '0'; } catch { return true; } });
  const setSemanticOn = (on: boolean) => { setSemanticOnState(on); try { window.localStorage.setItem(SEMANTIC_KEY, on ? '1' : '0'); } catch { /* Not kept. */ } };
  const [semGot, setSemGot] = useState<{ path: string; lines: string[]; tokens: [number, number, number, string, string[]][] } | null>(null);
  useEffect(() => {
    if (!semanticOn || !lensServer || !lsp || !path || lang === 'md') { setSemGot(null); return undefined; }
    let live = true;
    const t = window.setTimeout(() => {
      const rows = text.split('\n');
      void lsp.ask('semanticTokens', 0, 0).then((answer) => { if (live && answer.ok) setSemGot({ path, lines: rows, tokens: answer.tokens ?? [] }); });
    }, semGot?.path === path ? 500 : 150);
    return () => { live = false; window.clearTimeout(t); };
  }, [text, path, semanticOn, lensServer]); // eslint-disable-line react-hooks/exhaustive-deps
  const semLines = useMemo(() => {
    const byLine = new Map<number, { start: number; length: number; k: TokenKind }[]>();
    if (!semGot || semGot.path !== path) return byLine;
    for (const [line, start, length, type, mods] of semGot.tokens) {
      const k = semanticKind(type, mods);
      if (!k || lines[line] === undefined || lines[line] !== semGot.lines[line]) continue;
      const list = byLine.get(line) ?? [];
      list.push({ start, length, k });
      byLine.set(line, list);
    }
    return byLine;
  }, [semGot, lines, path]);
  /** A line's tokens as shown: its own colours, with the server's meanings over them. */
  const shownTokens = (i: number): Token[] => { const sp = semLines.get(i); const own = tokens[i] ?? []; return sp ? withSemantic(own, sp) : own; };
  /** Takes the suggestion, or its next word, as typing. */
  const takeGhost = (word: boolean) => {
    if (!ghost) return;
    const part = word ? nextWord(ghost.text) : ghost.text;
    const rest = ghost.text.slice(part.length);
    suggestAsk.current += 1;
    apply(insertText(single(doc.current), part), 'suggest');
    history.current.seal();
    setGhost(rest.trim() ? { at: ghost.at + part.length, text: rest, doc: doc.current.text } : null);
  };
  const caretLine = lineOf(starts, primary.head);
  const caretCol = primary.head - starts[caretLine]!;
  const xOf = (line: number, col: number) => {
    const b = breaks.get(line);
    const from = b ? segmentStart(b, segmentOf(b, col)) : 0;
    return PAD_LEFT + (visualCol(lines[line] ?? '', col, TAB, hintCells.get(line)) - (from ? visualCol(lines[line] ?? '', from, TAB, hintCells.get(line)) : 0)) * cw;
  };
  // The completions that fit what is typed since the list was asked for; none once the cursor leaves that word.
  const choices: CodeCompletion[] = complete && state.sels.length === 1 && primary.anchor === primary.head && caretLine === complete.line && primary.head >= complete.min
    ? fitting(complete.items, text.slice(wordStartBefore(text, primary.head), primary.head)).slice(0, 60)
    : [];

  /** The next place for the word just changed, while the text is as it was offered and nothing else is offered. */
  const nextPlace = nextEdit && focused && nextEdit.doc === text && choices.length === 0 && !inline && !(ghost && ghost.doc === text && ghost.at === caretAt) && state.sels.length === 1
    ? (nextPlaces(text, nextEdit.old, primary.head)[0] ?? null)
    : null;
  /** Tab on an offered next edit: the same change there, the cursor after it, and the offer moved on. */
  const takeNextEdit = () => {
    if (!nextEdit || nextPlace === null) return;
    selfEdit.current = true;
    const step = replaceSpans(single(doc.current), [[nextPlace, nextPlace + nextEdit.old.length]], [nextEdit.now]);
    const end = nextPlace + nextEdit.now.length;
    apply({ ...step, state: { ...step.state, sels: [{ anchor: end, head: end }], primary: 0 } }, 'next-edit');
    history.current.seal();
    const after = step.state.text;
    setNextEdit(nextPlaces(after, nextEdit.old, 0).length > 0 ? { ...nextEdit, doc: after } : null);
  };
  /** The suggestion, while it still fits where the cursor is and nothing else is offered there. */
  const ghostShown = ghost && focused && ghost.doc === text && ghost.at === caretAt && choices.length === 0 && !inline ? ghost : null;

  // The hidden field holds the whole text with the primary selection, for input methods and screen readers.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el || composing.current) return;
    if (el.value !== text) el.value = text;
    const s = primary;
    if (el.selectionStart !== selFrom(s) || el.selectionEnd !== selTo(s)) el.setSelectionRange(selFrom(s), selTo(s), s.head < s.anchor ? 'backward' : 'forward');
  });

  /** Scrolls so the primary cursor is in view, with a little room around it; `middle` puts its line a third of the way down. */
  const reveal = (middle = false) => {
    const el = scroller.current;
    if (!el) return;
    const s = doc.current.sels[doc.current.primary]!;
    const st = lineStarts(doc.current.text);
    const line = lineOf(st, s.head);
    const top = PAD_TOP + (Math.max(0, geo.current.rowOf[line] ?? line) + segmentOf(geo.current.breaks.get(line), s.head - st[line]!)) * LINE;
    if (middle) { if (top < el.scrollTop + LINE || top > el.scrollTop + el.clientHeight - 3 * LINE) el.scrollTop = Math.max(0, top - el.clientHeight / 3); }
    else if (top < el.scrollTop) el.scrollTop = top - PAD_TOP;
    else if (top + LINE > el.scrollTop + el.clientHeight) el.scrollTop = top + LINE - el.clientHeight + PAD_TOP;
    const lineText = doc.current.text.slice(st[line], lineEnd(doc.current.text, st, line));
    if (geo.current.breaks.size > 0) return;
    const x = PAD_LEFT + visualCol(lineText, s.head - st[line]!, TAB, hintsRef.current.get(line)) * cw;
    if (x < el.scrollLeft + PAD_LEFT) el.scrollLeft = Math.max(0, x - 4 * cw);
    else if (x > el.scrollLeft + el.clientWidth - 4 * cw) el.scrollLeft = x - el.clientWidth + 4 * cw;
  };

  /** Makes a change: kept for undo, written to the file's draft, the cursor kept in view. */
  const apply = (step: Step | null, kind: string) => {
    if (!step || step.changes.length === 0) return;
    history.current.record(doc.current, step, kind);
    if (folds.current.size > 0) folds.current = new Set([...folds.current].map((p) => mapPos(p, step.changes, false)));
    doc.current = step.state;
    openAround(lineOf(lineStarts(step.state.text), step.state.sels[step.state.primary]!.head));
    goals.current = null;
    code.setDraft(step.state.text);
    redraw();
    requestAnimationFrame(() => reveal());
  };
  /** Moves the cursors (no change to the text). */
  const place = (next: DocState, keepGoals = false) => {
    history.current.seal();
    if (!keepGoals) goals.current = null;
    doc.current = next;
    openAround(lineOf(geo.current.starts, next.sels[next.primary]!.head));
    redraw();
    requestAnimationFrame(() => reveal());
  };
  const putBack = (next: DocState | null) => {
    if (!next) return;
    doc.current = next;
    goals.current = null;
    code.setDraft(next.text);
    redraw();
    requestAnimationFrame(() => reveal());
  };

  const typed = (ch: string) => {
    const s = doc.current;
    setHover(null);
    if (completes && ch.length === 1) {
      // A dot starts a new list: the one for the word before it goes at once, so it never shows for a moment.
      if (ch === '.') { completeAsk.current += 1; setComplete(null); laterComplete('.'); }
      else if (/[\p{L}_$]/u.test(ch) && !complete) laterComplete();
      // Any other character ends the word: a list still waiting to be asked for is not asked.
      else if (!/[\p{L}\p{N}_$]/u.test(ch)) { window.clearTimeout(completeTimer.current); completeAsk.current += 1; setComplete(null); }
    }
    // An opening bracket or a comma asks for the call's signature; while it shows, each key asks again, as the
    // parameter moves on or the call closes.
    if (smart && ch.length === 1 && (ch === '(' || ch === ',' || sig)) laterSignature(ch === '(' || ch === ',' ? ch : undefined);
    // Typing what the suggestion says keeps the rest of it showing.
    const left = ghost && ghost.doc === s.text && ghost.at === caretAt ? afterTyping(ghost.text, ch) : null;
    if (ch.length === 1) apply(editEach(s, (sel, t) => typePair(t, selFrom(sel), selTo(sel), ch) ?? { from: selFrom(sel), to: selTo(sel), insert: ch, select: [selFrom(sel) + 1, selFrom(sel) + 1] }), 'type');
    else apply(insertText(s, ch), 'type');
    if (left && ghost) setGhost({ at: ghost.at + ch.length, text: left, doc: doc.current.text });
  };

  // Vim keys (a switch in the status line): the mode and keys typed toward a command show there; what was yanked, the
  // last search and the last change (for .) are kept while the editor is open.
  const [vimOn, setVimOnState] = useState<boolean>(() => { try { return window.localStorage.getItem(VIM_KEY) === '1'; } catch { return false; } });
  const [vimMode, setVimMode] = useState<VimMode>('normal');
  const [vimPending, setVimPending] = useState('');
  const vim = useRef<{ anchor: number; reg: VimReg | null; search: { text: string; back: boolean } | null; goal: number | null; last: string }>({ anchor: 0, reg: null, search: null, goal: null, last: '' });
  const setVimOn = (on: boolean) => { setVimOnState(on); setVimMode('normal'); setVimPending(''); try { window.localStorage.setItem(VIM_KEY, on ? '1' : '0'); } catch { /* Not kept. */ } };
  /** One key in Vim's Normal or Visual mode (or Esc in Insert); false when it is the editor's to handle. */
  const vimStep = (key: string, replay = false): void => {
    const s = doc.current;
    const sel = s.sels[s.primary]!;
    const visual = vimMode === 'visual' || vimMode === 'visual-line';
    // The editor's selection in a Visual mode holds the character under the caret; Vim's caret is on it.
    const head = visual && sel.head > sel.anchor ? sel.head - 1 : sel.head;
    const out = vimKey({ text: s.text, head, anchor: vim.current.anchor, mode: replay ? 'normal' : vimMode, pending: replay ? vimPendingRef.current : vimPending, reg: vim.current.reg, search: vim.current.search, key, indent: UNIT, goal: vim.current.goal });
    if (replay) vimPendingRef.current = out.pending; else setVimPending(out.pending);
    if (out.reg) vim.current.reg = out.reg;
    if (out.search) vim.current.search = out.search;
    vim.current.goal = out.goal !== undefined ? out.goal : null;
    if (out.note) setNote(out.note);
    if (out.repeat && !replay) vim.current.last = out.repeat;
    const mode = out.mode ?? (replay ? 'normal' : vimMode);
    if (out.mode && !replay) setVimMode(out.mode);
    if (out.anchor !== undefined) vim.current.anchor = out.anchor;
    else if (out.mode === 'visual' || out.mode === 'visual-line') vim.current.anchor = head;
    if (out.act === 'undo') { putBack(history.current.undo(doc.current)); return; }
    if (out.act === 'redo') { putBack(history.current.redo(doc.current)); return; }
    if (out.act === 'save') { void (lsp ? lsp.save() : code.save()); return; }
    if (out.act === 'repeat') { const keys = vim.current.last; vimPendingRef.current = ''; for (const k of keys.match(/Ctrl\+.|./gsu) ?? []) vimStep(k, true); return; }
    if (out.edit) {
      const { from, to, insert, caret } = out.edit;
      const step = replaceSpans({ ...doc.current, sels: [{ anchor: from, head: from }], primary: 0 }, [[from, to]], [insert]);
      history.current.seal();
      apply({ ...step, state: { ...step.state, sels: [cursor(caret)], primary: 0 } }, 'vim');
      history.current.seal();
      return;
    }
    if (out.head !== undefined || out.mode) {
      const h = out.head ?? head;
      const a = vim.current.anchor;
      const t = doc.current.text;
      let next = { anchor: h, head: h };
      if (mode === 'visual') next = h >= a ? { anchor: a, head: Math.min(t.length, h + 1) } : { anchor: Math.min(t.length, a + 1), head: h };
      else if (mode === 'visual-line') {
        const st = lineStarts(t);
        const [x, y] = [lineOf(st, Math.min(a, h)), lineOf(st, Math.max(a, h))];
        const end = lineEnd(t, st, y);
        next = h >= a ? { anchor: st[x]!, head: end } : { anchor: end, head: st[x]! };
      }
      place({ ...doc.current, sels: [next], primary: 0 }, out.goal !== undefined && out.goal !== null);
    }
  };
  const vimPendingRef = useRef('');
  const onKey = (given: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (composing.current || given.nativeEvent.isComposing) return;
    // The person's own keys (Keyboard shortcuts) stand for the command's usual ones; its usual ones then do nothing.
    const e = mapKeyEvent(given, keyMap, IS_MAC);
    if (!e) return;
    const mod = IS_MAC ? e.metaKey : e.ctrlKey;
    const wordMod = IS_MAC ? e.altKey : e.ctrlKey;
    const key = e.key;
    const lower = key.toLowerCase();
    const s = doc.current;
    const handled = () => { e.preventDefault(); e.stopPropagation(); };
    if (note) setNote(null);
    // Alt+Z turns word wrap on and off, as in VS Code.
    if (e.altKey && !mod && !e.shiftKey && (lower === 'z' || e.code === 'KeyZ')) { handled(); setWrapOn(!wrapOn); return; }
    // Ctrl+= and Ctrl+- make the text larger and smaller; Ctrl+0 puts it back.
    if (mod && !e.altKey && (key === '=' || key === '+' || key === '-' || (key === '0' && !e.shiftKey))) {
      handled();
      setFontSize(key === '0' ? CODE_FONT_DEFAULT : stepCodeFont(fontSize, key === '-' ? -1 : 1));
      return;
    }
    // Vim's Normal and Visual modes take the keys (Ctrl+R, Ctrl+D and Ctrl+U too); the editor's own shortcuts still work.
    if (vimOn && vimMode !== 'insert' && !e.altKey && !e.metaKey && (!e.ctrlKey || ['r', 'd', 'u'].includes(lower)) && !/^F\d+$/.test(key) && key !== 'Tab') {
      if (key === 'Shift' || key === 'Control') return;
      handled();
      vimStep(e.ctrlKey ? `Ctrl+${lower}` : key);
      return;
    }
    if (hover && key !== 'Shift' && key !== 'Control' && key !== 'Alt' && key !== 'Meta') setHover(null);
    // The completion list, while it shows, takes the arrows, Enter, Tab and Esc.
    if (choices.length > 0 && complete) {
      if (key === 'ArrowDown' || key === 'ArrowUp') { handled(); setComplete({ ...complete, index: (Math.min(complete.index, choices.length - 1) + (key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length }); return; }
      if ((key === 'Enter' || key === 'Tab') && !mod && !e.shiftKey && !e.altKey) { handled(); acceptCompletion(choices[Math.min(complete.index, choices.length - 1)]!); return; }
      if (key === 'Escape') { handled(); completeAsk.current += 1; setComplete(null); return; }
      if (key.length > 1 && key !== 'Backspace' && key !== 'Shift') { completeAsk.current += 1; setComplete(null); }
    }
    // Signature help: Esc puts it away, the arrows step through a call's overloads, and other keys that move the
    // caret ask again. Ctrl+Shift+Space brings it back, as in VS Code.
    if (sig && !complete) {
      if (key === 'Escape') { handled(); sigAsk.current += 1; setSig(null); return; }
      if ((key === 'ArrowDown' || key === 'ArrowUp') && sig.signatures.length > 1 && !mod && !e.altKey && !e.shiftKey) { handled(); setSig({ ...sig, index: (sig.index + (key === 'ArrowDown' ? 1 : -1) + sig.signatures.length) % sig.signatures.length }); return; }
    }
    if (sig && (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End' || key === 'Backspace' || key === 'Delete' || key === 'Enter')) laterSignature();
    // A suggestion showing: Tab takes it, Ctrl+Right (Alt+Right on a Mac) its next word, Esc puts it away.
    if (ghostShown) {
      if (key === 'Tab' && !mod && !e.altKey && !e.shiftKey) { handled(); takeGhost(false); return; }
      if (key === 'ArrowRight' && wordMod && !e.shiftKey) { handled(); takeGhost(true); return; }
      if (key === 'Escape') { handled(); suggestAsk.current += 1; setGhost(null); return; }
    }
    // A next edit offered: Tab makes it, Esc puts it away.
    if (nextPlace !== null && !ghostShown) {
      if (key === 'Tab' && !mod && !e.altKey && !e.shiftKey && primary.anchor === primary.head) { handled(); takeNextEdit(); return; }
      if (key === 'Escape') { handled(); setNextEdit(null); return; }
    }
    if (vimOn && vimMode === 'insert' && key === 'Escape') { handled(); history.current.seal(); vimStep('Escape'); return; }
    if (e.ctrlKey && !e.altKey && e.shiftKey && (key === ' ' || e.code === 'Space') && smart) { handled(); void askSignature(); return; }
    if (e.ctrlKey && !e.altKey && !e.shiftKey && (key === ' ' || e.code === 'Space')) { handled(); void askComplete(); return; }
    if (key === 'F12' && !mod && !e.altKey && !e.shiftKey) { handled(); void goDefinition(primary.head); return; }
    // Alt+F12 peeks at the definition, as in VS Code.
    if (key === 'F12' && !mod && e.altKey && !e.shiftKey && smart) { handled(); void peekDefinition(primary.head); return; }
    if (defPeek && key === 'Escape') { handled(); setDefPeek(null); return; }
    if (key === 'F12' && !mod && !e.altKey && e.shiftKey && smart) { handled(); void findReferences(primary.head); return; }
    // Ctrl+F12 goes to the implementations, as in VS Code.
    if (key === 'F12' && mod && !e.altKey && !e.shiftKey && smart) { handled(); void goImplementation(primary.head); return; }
    if (key === 'F2' && !mod && !e.altKey && !e.shiftKey) { handled(); startRename(); return; }
    // Ctrl+I: Edit with Mobius, as VS Code's inline chat.
    if (mod && !e.altKey && !e.shiftKey && lower === 'i' && canEdit) { handled(); startInline(); return; }
    if (key === 'F5' && e.altKey && !mod) { handled(); nextChange(e.shiftKey ? -1 : 1); return; }
    // F9 sets or clears a breakpoint on the caret's line, as in VS Code.
    if (key === 'F9' && debug && !mod && !e.altKey && !e.shiftKey) { handled(); debug.toggle(lineOf(geo.current.starts, primary.head)); return; }
    if (peek !== null && key === 'Escape') { handled(); setPeek(null); return; }
    if (key === 'F8' && !mod && !e.altKey) { handled(); nextProblem(e.shiftKey ? -1 : 1); return; }
    // Ctrl+. (VS Code's quick fix): the language server's fixes for the cursor's place, and Mobius for its problem.
    // With neither a server nor a problem, the key is left for the app.
    if (mod && !e.altKey && !e.shiftKey && e.code === 'Period') {
      const l = lineOf(starts, primary.head);
      if (smart || (onFix && problemAt(fileProblems, l, primary.head - starts[l]!))) { handled(); setHover(null); void quickFix(); return; }
    }
    if (e.shiftKey && e.altKey && !mod && e.code === 'KeyF') { handled(); void format(primary.anchor !== primary.head); return; }
    if (e.shiftKey && e.altKey && !mod && e.code === 'KeyO') { handled(); void organize(); return; }
    if (mod && !e.altKey && lower === 's') { handled(); void (lsp ? lsp.save() : code.save()); return; }
    if (mod && !e.altKey && !e.shiftKey && lower === 'f') { handled(); setBar('find'); return; }
    if (mod && !e.altKey && !e.shiftKey && lower === 'g') { handled(); setBar('line'); return; }
    if (mod && !e.altKey && !e.shiftKey && lower === 'h') { handled(); setBar('replace'); return; }
    if (mod && e.shiftKey && !e.altKey && lower === 'o') { handled(); setSymbols(true); return; }
    // Ctrl+T: a symbol anywhere in the project; Shift+Alt+H: what calls the function at the cursor (as in VS Code).
    if (mod && !e.shiftKey && !e.altKey && lower === 't' && smart) { handled(); setProjectSymbols(true); return; }
    if (e.shiftKey && e.altKey && !mod && e.code === 'KeyH' && smart) { handled(); void findCallers(primary.head); return; }
    if (mod && e.shiftKey && !e.altKey && (e.code === 'BracketLeft' || e.code === 'BracketRight')) { handled(); foldAt(lineOf(geo.current.starts, primary.head), e.code === 'BracketLeft'); return; }
    if (mod && !e.altKey && ((lower === 'z' && e.shiftKey) || (lower === 'y' && !IS_MAC))) { handled(); putBack(history.current.redo(s)); return; }
    if (mod && !e.altKey && lower === 'z') { handled(); putBack(history.current.undo(s)); return; }
    if (mod && !e.altKey && !e.shiftKey && lower === 'a') { handled(); place(selectAll(s)); return; }
    if (mod && !e.altKey && !e.shiftKey && lower === 'd') { handled(); place(addNextMatch(s)); return; }
    if (mod && !e.altKey && !e.shiftKey && lower === 'l') { handled(); place(selectLine(s)); return; }
    if (mod && e.shiftKey && !e.altKey && lower === 'k') { handled(); apply(deleteLines(s), 'lines'); return; }
    if (mod && !e.altKey && (key === '/' || e.code === 'Slash')) { handled(); apply(editEach(s, (sel, t) => toggleComment(t, selFrom(sel), selTo(sel), lang, extras?.comments ?? undefined)), 'comment'); return; }
    if (mod && !e.altKey && (key === ']' || key === '[')) { handled(); apply(editEach(s, (sel, t) => indentLines(t, selFrom(sel), selTo(sel), key === '[', UNIT)), 'indent'); return; }
    if (key === 'Escape' && s.sels.length > 1) { handled(); place(single(s)); return; }
    if (key === 'Tab' && !mod && !e.altKey && !e.shiftKey && emmetMode && emmetOn && s.sels.length === 1 && s.sels[0]!.anchor === s.sels[0]!.head) {
      // Emmet: an abbreviation right before the caret is written out (ul>li*3, .card, m10); otherwise Tab indents.
      const out = expandAbbreviation(s.text, s.sels[0]!.head, emmetMode, UNIT);
      if (out) { handled(); apply(editEach(s, () => ({ from: out.from, to: out.to, insert: out.insert, select: [out.caret, out.caret] })), 'type'); return; }
    }
    if (key === 'Tab' && !mod && !e.altKey) {
      handled();
      if (e.shiftKey || s.sels.some((x) => x.anchor !== x.head)) apply(editEach(s, (sel, t) => indentLines(t, selFrom(sel), selTo(sel), e.shiftKey, UNIT)), 'indent');
      else apply(insertText(s, UNIT), 'type');
      return;
    }
    if (key === 'Enter' && !mod && !e.altKey) { handled(); apply(editEach(s, (sel, t) => newLine(t, selFrom(sel), selTo(sel), UNIT)), 'enter'); return; }
    if (key === 'Backspace' || key === 'Delete') {
      handled();
      // ⌘⌫ on a Mac deletes back to the start of the line.
      if (IS_MAC && e.metaKey && key === 'Backspace') {
        apply(editEach(s, (sel, t) => {
          if (sel.anchor !== sel.head) return { from: selFrom(sel), to: selTo(sel), insert: '', select: [selFrom(sel), selFrom(sel)] };
          const ls = t.lastIndexOf('\n', sel.head - 1) + 1;
          return ls === sel.head ? null : { from: ls, to: sel.head, insert: '', select: [ls, ls] };
        }), 'delete');
        return;
      }
      apply(deleteBy(s, key === 'Backspace' ? -1 : 1, wordMod), 'delete');
      return;
    }
    const vertical = key === 'ArrowUp' || key === 'ArrowDown';
    const by: 1 | -1 = key === 'ArrowUp' || key === 'ArrowLeft' || key === 'PageUp' ? -1 : 1;
    if (vertical && e.altKey && !mod && e.shiftKey) { handled(); apply(copyLines(s, by), 'lines'); return; }
    if (vertical && e.altKey && !mod) { handled(); apply(moveLines(s, by), 'lines'); return; }
    if (vertical && ((IS_MAC && e.altKey && e.metaKey) || (!IS_MAC && e.ctrlKey && e.altKey))) { handled(); place(addCursorV(s, by, TAB)); return; }
    if (vertical && IS_MAC && e.metaKey) { handled(); place(by < 0 ? { ...s, sels: [e.shiftKey ? { anchor: primary.anchor, head: 0 } : cursor(0)], primary: 0 } : { ...s, sels: [e.shiftKey ? { anchor: primary.anchor, head: s.text.length } : cursor(s.text.length)], primary: 0 }); return; }
    if (vertical && !mod) {
      handled();
      const moved = moveUpDown(s, by, e.shiftKey);
      place(moved.state, true);
      goals.current = moved.goals;
      return;
    }
    if (key === 'PageUp' || key === 'PageDown') {
      handled();
      const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 400) / LINE) - 1);
      const moved = moveUpDown(s, by * page, e.shiftKey);
      if (scroller.current) scroller.current.scrollTop += by * page * LINE;
      place(moved.state, true);
      goals.current = moved.goals;
      return;
    }
    if ((key === 'ArrowLeft' || key === 'ArrowRight') && IS_MAC && e.metaKey) { handled(); place(key === 'ArrowLeft' ? home(s, e.shiftKey) : end(s, e.shiftKey)); return; }
    if (key === 'ArrowLeft' || key === 'ArrowRight') { handled(); place(moveH(s, by, e.shiftKey, wordMod)); return; }
    if ((key === 'Home' || key === 'End') && mod) { handled(); const at = key === 'Home' ? 0 : s.text.length; place({ ...s, sels: [e.shiftKey ? { anchor: primary.anchor, head: at } : cursor(at)], primary: 0 }); return; }
    if (key === 'Home') { handled(); place(home(s, e.shiftKey)); return; }
    if (key === 'End') { handled(); place(end(s, e.shiftKey)); return; }
    // Everything else (letters, numbers, symbols) arrives as input below.
  };

  // Typed characters arrive as input; the editor puts them in itself, at every cursor. Words from an input method,
  // dictation or a fill land in the field first and are read back from it.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const before = (e: InputEvent) => {
      if (e.isComposing || composing.current) return;
      if (e.inputType === 'insertText' && e.data) { e.preventDefault(); typed(e.data); }
      else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') { e.preventDefault(); apply(editEach(doc.current, (sel, t) => newLine(t, selFrom(sel), selTo(sel), UNIT)), 'enter'); }
      else if (e.inputType === 'historyUndo') { e.preventDefault(); putBack(history.current.undo(doc.current)); }
      else if (e.inputType === 'historyRedo') { e.preventDefault(); putBack(history.current.redo(doc.current)); }
    };
    const readBack = () => {
      if (composing.current) return;
      const span = diffSpan(doc.current.text, el.value);
      if (!span) return;
      const at = span.from + span.insert.length;
      apply({ state: { text: el.value, sels: [cursor(at)], primary: 0 }, changes: [span] }, 'type');
    };
    const start = () => { composing.current = true; };
    const done = () => { composing.current = false; readBack(); };
    const paste = (e: ClipboardEvent) => {
      const t = e.clipboardData?.getData('text/plain');
      if (t === undefined) return;
      e.preventDefault();
      // Several lines pasted at one caret fit the indent where they land (Fit indent on paste in the editor's menu).
      if (pasteFitRef.current && t.includes('\n') && doc.current.sels.length === 1) apply(editEach(doc.current, (sel, txt) => pasteIndented(txt, selFrom(sel), selTo(sel), t)), 'paste');
      else apply(insertText(doc.current, t), 'paste');
    };
    const copy = (e: ClipboardEvent, cut: boolean) => {
      const s = doc.current;
      const empty = s.sels.every((x) => x.anchor === x.head);
      const st = lineStarts(s.text);
      // Nothing selected copies the whole line, as in VS Code.
      const parts = s.sels.map((x) => (empty ? `${s.text.slice(st[lineOf(st, x.head)], lineEnd(s.text, st, lineOf(st, x.head)))}\n` : s.text.slice(selFrom(x), selTo(x))));
      e.clipboardData?.setData('text/plain', empty ? parts.join('') : parts.join('\n'));
      e.preventDefault();
      if (cut) apply(empty ? deleteLines(s) : deleteBy(s, -1, false, false), 'cut');
    };
    const onCopy = (e: ClipboardEvent) => copy(e, false);
    const onCut = (e: ClipboardEvent) => copy(e, true);
    el.addEventListener('beforeinput', before);
    el.addEventListener('input', readBack);
    el.addEventListener('compositionstart', start);
    el.addEventListener('compositionend', done);
    el.addEventListener('paste', paste);
    el.addEventListener('copy', onCopy);
    el.addEventListener('cut', onCut);
    return () => {
      el.removeEventListener('beforeinput', before);
      el.removeEventListener('input', readBack);
      el.removeEventListener('compositionstart', start);
      el.removeEventListener('compositionend', done);
      el.removeEventListener('paste', paste);
      el.removeEventListener('copy', onCopy);
      el.removeEventListener('cut', onCut);
    };
  });

  // —— The pointer ——
  const posAt = (clientX: number, clientY: number): number => {
    const el = content.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const st = lineStarts(doc.current.text);
    const g = geo.current;
    const row = Math.max(0, Math.min(g.rows.length - 1, Math.floor((clientY - r.top - PAD_TOP) / LINE)));
    const line = Math.min(st.length - 1, g.rows[row] ?? 0);
    const lineText = doc.current.text.slice(st[line], lineEnd(doc.current.text, st, line));
    const b = g.breaks.get(line);
    if (b) {
      // A wrapped line: the part on the row clicked.
      const seg = Math.max(0, row - (g.rowOf[line] ?? 0));
      const from = segmentStart(b, seg);
      const last = seg >= b.length;
      const part = lineText.slice(from, last ? undefined : b[seg]);
      const col = colAt(part, (clientX - r.left - PAD_LEFT) / cw, TAB);
      return st[line]! + from + (last ? col : Math.min(col, Math.max(0, part.length - 1)));
    }
    return st[line]! + colAt(lineText, (clientX - r.left - PAD_LEFT) / cw, TAB, hintsRef.current.get(line));
  };
  const onMouseDown = (e: ReactMouseEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.ed-hover, .ed-complete, .ed-rename, .ed-peek, .ed-inline')) return;
    e.preventDefault();
    window.clearTimeout(hoverTimer.current);
    setHover(null);
    if (complete) { completeAsk.current += 1; setComplete(null); }
    if (sig) { sigAsk.current += 1; setSig(null); }
    // Ctrl+click (⌘-click on a Mac) goes to where the word is defined, as in VS Code.
    if ((IS_MAC ? e.metaKey : e.ctrlKey) && !e.altKey && !e.shiftKey && smart) { input.current?.focus({ preventScroll: true }); const at = posAt(e.clientX, e.clientY); place({ ...doc.current, sels: [cursor(at)], primary: 0 }); void goDefinition(at); return; }
    const more = (e.target as HTMLElement).closest<HTMLElement>('.ed-fold-more');
    if (more) { foldAt(Number(more.dataset.line), false); return; }
    input.current?.focus({ preventScroll: true });
    // Shift+Alt+drag selects a column (a box): the same screen columns on each line, one selection per line.
    if (e.shiftKey && e.altKey && geo.current.breaks.size === 0 && content.current) {
      const box = content.current.getBoundingClientRect();
      const spot = (x: number, y: number) => {
        const g = geo.current;
        const row = Math.max(0, Math.min(g.rows.length - 1, Math.floor((y - box.top - PAD_TOP) / LINE)));
        return { line: Math.min(lineStarts(doc.current.text).length - 1, g.rows[row] ?? 0), col: Math.max(0, Math.round((x - box.left - PAD_LEFT) / cw)) };
      };
      const from = spot(e.clientX, e.clientY);
      const draw = (x: number, y: number) => {
        const to = spot(x, y);
        const sels = boxSels(doc.current.text, lineStarts(doc.current.text), from.line, from.col, to.line, to.col, TAB);
        if (sels.length > 0) place({ ...doc.current, sels, primary: sels.length - 1 });
      };
      draw(e.clientX, e.clientY);
      const move = (m: MouseEvent) => draw(m.clientX, m.clientY);
      const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      return;
    }
    const at = posAt(e.clientX, e.clientY);
    const s = doc.current;
    const t = s.text;
    let anchorSpan: [number, number] = [at, at];
    if (e.detail === 2) anchorSpan = wordAt(t, at);
    else if (e.detail >= 3) { const st = lineStarts(t); const l = lineOf(st, at); anchorSpan = [st[l]!, st[l + 1] ?? t.length]; }
    const adding = e.altKey && !e.shiftKey;
    const base = adding ? s.sels : [];
    const startAnchor = e.shiftKey && !adding ? primary.anchor : anchorSpan[0];
    const set = (head: number) => {
      const fwd = head >= anchorSpan[0];
      const sel = e.shiftKey && !adding ? { anchor: startAnchor, head } : fwd ? { anchor: anchorSpan[0], head: Math.max(head, anchorSpan[1]) } : { anchor: anchorSpan[1], head };
      const n = normalize([...base, sel], base.length);
      place({ ...doc.current, sels: n.sels, primary: n.primary });
    };
    set(e.detail >= 2 ? anchorSpan[1] : at);
    const move = (m: MouseEvent) => set(posAt(m.clientX, m.clientY));
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  // —— Find and Go to line ——
  const onFind = (query: string, opts: FindOptions, at: number) => {
    const marks = findAll(doc.current.text, query, opts);
    setFound({ marks, at });
    const hit = marks[at];
    if (hit) { doc.current = { ...doc.current, sels: [{ anchor: hit[0], head: hit[1] }], primary: 0 }; redraw(); requestAnimationFrame(() => reveal(true)); }
  };
  const onReplace = (query: string, opts: FindOptions, withText: string, at: number) => {
    const s = doc.current;
    const marks = findAll(s.text, query, opts);
    const hit = marks[at];
    if (!hit) return;
    apply(replaceSpans(s, [hit], [replacement(s.text, hit, query, withText, opts)]), 'replace');
    // The match after it is next: its place shifted by what was put in.
    const next = findAll(doc.current.text, query, opts);
    const from = hit[0] + replacement(s.text, hit, query, withText, opts).length;
    const i = Math.max(0, next.findIndex(([a]) => a >= from));
    setFound({ marks: next, at: i });
    const n = next[i];
    if (n) { doc.current = { ...doc.current, sels: [{ anchor: n[0], head: n[1] }], primary: 0 }; redraw(); requestAnimationFrame(() => reveal(true)); }
  };
  const onReplaceAll = (query: string, opts: FindOptions, withText: string) => {
    const s = doc.current;
    const marks = findAll(s.text, query, opts, 100_000);
    if (marks.length === 0) return;
    apply(replaceSpans(s, marks, marks.map((m) => replacement(s.text, m, query, withText, opts))), 'replace');
    setFound({ marks: [], at: 0 });
  };
  const onSelectAll = (query: string, opts: FindOptions) => {
    const marks = findAll(doc.current.text, query, opts);
    if (marks.length === 0) return;
    setBar(null);
    setFound({ marks: [], at: 0 });
    place({ ...doc.current, sels: marks.map(([a, b]) => ({ anchor: a, head: b })), primary: marks.length - 1 });
    input.current?.focus({ preventScroll: true });
  };
  const closeBar = () => {
    setBar(null);
    setFound({ marks: [], at: 0 });
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  };
  const goLine = (line: number) => {
    const st = lineStarts(doc.current.text);
    const at = st[Math.max(0, Math.min(line - 1, st.length - 1))]!;
    setBar(null);
    history.current.seal();
    doc.current = { ...doc.current, sels: [cursor(at)], primary: 0 };
    openAround(lineOf(st, at));
    redraw();
    input.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => reveal(true));
  };
  if (jump) jump.current = goLine;

  // —— Language smarts ——
  // A place sent from elsewhere (go to definition, the Problems panel): the cursor goes there once its file is open.
  useEffect(() => {
    const p = lsp?.takePending(path);
    if (!p) return;
    const st = lineStarts(doc.current.text);
    const at = offsetOf(st, doc.current.text.length, p.line, p.character);
    history.current.seal();
    doc.current = { ...doc.current, sels: [cursor(at)], primary: 0 };
    openAround(lineOf(st, at));
    redraw();
    input.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => reveal(true));
  }, [path, lsp?.pendingVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const placeOf = (at: number): [number, number] => {
    const st = lineStarts(doc.current.text);
    const l = lineOf(st, at);
    return [l, at - st[l]!];
  };
  const problemsAt = (at: number): CodeProblem[] => {
    const st = lineStarts(doc.current.text);
    const n = doc.current.text.length;
    return fileProblems.filter((p) => {
      const a = offsetOf(st, n, p.line, p.character);
      const b = offsetOf(st, n, p.endLine, p.endCharacter);
      return a <= at && at <= Math.max(b, a + 1);
    });
  };
  const askComplete = async (trigger?: string) => {
    window.clearTimeout(completeTimer.current);
    if (!lsp || !completes) return;
    const s = doc.current;
    if (s.sels.length !== 1 || s.sels[0]!.anchor !== s.sels[0]!.head) return;
    const at = s.sels[0]!.head;
    const [line, character] = placeOf(at);
    const n = ++completeAsk.current;
    const answer = await lsp.ask('complete', line, character, trigger);
    if (n !== completeAsk.current) return;
    if (!answer.ok || !answer.items?.length) { setComplete(null); return; }
    setComplete({ items: answer.items, line, min: wordStartBefore(s.text, at), index: 0 });
  };
  const askSignature = async (trigger?: string) => {
    window.clearTimeout(sigTimer.current);
    if (!lsp || !smart) return;
    const s = doc.current;
    if (s.sels.length !== 1 || s.sels[0]!.anchor !== s.sels[0]!.head) { sigAsk.current += 1; setSig(null); return; }
    const [line, character] = placeOf(s.sels[0]!.head);
    const n = ++sigAsk.current;
    const answer = await lsp.ask('signature', line, character, trigger);
    if (n !== sigAsk.current) return;
    if (!answer.ok || !answer.signatures?.length) { setSig(null); return; }
    const signatures = answer.signatures;
    // The same call keeps the overload stepped to; a new one starts at the server's choice.
    setSig((was) => ({ signatures, more: answer.more ?? 0, index: was && was.signatures.length === signatures.length && was.signatures.every((x, i) => x.label === signatures[i]!.label) ? was.index : Math.min(answer.active ?? 0, signatures.length - 1) }));
  };
  const laterSignature = (trigger?: string) => {
    window.clearTimeout(sigTimer.current);
    sigTimer.current = window.setTimeout(() => void askSignature(trigger), COMPLETE_DELAY);
  };
  const laterComplete = (trigger?: string) => {
    window.clearTimeout(completeTimer.current);
    completeTimer.current = window.setTimeout(() => void askComplete(trigger), COMPLETE_DELAY);
  };
  const acceptCompletion = (item: CodeCompletion) => {
    const s = doc.current;
    const head = s.sels[s.primary]!.head;
    const st = lineStarts(s.text);
    const given = item.from ? offsetOf(st, s.text.length, item.from.line, item.from.character) : wordStartBefore(s.text, head);
    const from = Math.min(given, head);
    const changes = [{ from, to: head, insert: item.insert }];
    const at = from + (item.caret ?? item.insert.length);
    completeAsk.current += 1;
    setComplete(null);
    apply({ state: { text: applyChanges(s.text, changes), sels: [cursor(at)], primary: 0 }, changes }, 'complete');
  };
  const goDefinition = async (at: number) => {
    if (!lsp || !smart) return;
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('definition', line, character);
    const place = answer.ok ? answer.places?.[0] : undefined;
    if (!place) { setNote(answer.ok ? 'No definition found' : answer.message ?? 'No definition found'); return; }
    if (place.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(place.path)) { setNote(`Defined outside this project, in ${place.path.split(/[\\/]/).pop()}`); return; }
    void lsp.goTo(place);
  };
  const peekDefinition = async (at: number) => {
    if (!lsp || !smart) return;
    const [a, b] = wordAt(doc.current.text, at);
    const word = doc.current.text.slice(a, b);
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('definition', line, character);
    const place = answer.ok ? answer.places?.[0] : undefined;
    if (!place) { setNote(answer.ok ? 'No definition found' : answer.message ?? 'No definition found'); return; }
    if (place.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(place.path)) { setNote(`Defined outside this project, in ${place.path.split(/[\\/]/).pop()}`); return; }
    let text = place.path === path && !place.project ? doc.current.text : null;
    if (text === null && code.project) {
      const got = await window.mobius.code?.read(place.project ?? code.project, place.path).catch(() => null);
      text = got && !isNotesFailure(got) ? got.text : null;
    }
    if (text === null) { setNote(`${place.path} could not be read`); return; }
    const from = Math.max(0, place.line - 2);
    setHover(null);
    setDefPeek({ line: lineOf(geo.current.starts, at), word, place, from, lines: text.split('\n').slice(from, from + 12) });
  };
  const goTypeDefinition = async (at: number) => {
    if (!lsp || !smart) return;
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('typeDefinition', line, character);
    const place = answer.ok ? answer.places?.[0] : undefined;
    if (!place) { setNote(answer.ok ? 'No type definition found' : answer.message ?? 'No type definition found'); return; }
    if (place.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(place.path)) { setNote(`The type is outside this project, in ${place.path.split(/[\\/]/).pop()}`); return; }
    void lsp.goTo(place);
  };
  /** One implementation goes straight there; more are listed as references are. */
  const goImplementation = async (at: number) => {
    if (!lsp || !smart) return;
    const [a, b] = wordAt(doc.current.text, at);
    const word = doc.current.text.slice(a, b);
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('implementation', line, character);
    if (!answer.ok) { setNote(answer.message ?? 'No implementations found'); return; }
    const places = (answer.places ?? []).filter((p) => !(p.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p.path)));
    if (places.length === 0) { setNote(word ? `No implementations of ${word}` : 'No implementations found'); return; }
    if (places.length === 1) { void lsp.goTo(places[0]!); return; }
    const now = doc.current.text.split('\n');
    setHover(null);
    setRefs({ word: word || 'this', kind: 'Implementations', places: places.map((p) => (p.path === path && !p.project ? { ...p, text: (now[p.line] ?? '').trim() } : p)) });
  };
  /** Shift+Alt+H: the calls to the function at the cursor, as a list to go through (always a list, even of one). */
  const findCallers = async (at: number) => {
    if (!lsp || !smart) return;
    const [a, b] = wordAt(doc.current.text, at);
    const word = doc.current.text.slice(a, b);
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('callers', line, character);
    if (!answer.ok) { setNote(answer.message ?? 'No calls found'); return; }
    const places = (answer.places ?? []).filter((p) => !(p.path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p.path)));
    if (places.length === 0) { setNote(word ? `Nothing calls ${word}` : 'No calls found'); return; }
    const now = doc.current.text.split('\n');
    setHover(null);
    setRefs({ word: word || 'this', kind: 'Callers', places: places.map((p) => (p.path === path && !p.project ? { ...p, text: (now[p.line] ?? '').trim() } : p)) });
  };
  /** Where a menu opened from the keys goes: just under the cursor. */
  const caretPoint = (): { x: number; y: number } => {
    const r = content.current?.getBoundingClientRect();
    const s = doc.current;
    const st = lineStarts(s.text);
    const h = s.sels[s.primary]!.head;
    const l = lineOf(st, h);
    return { x: (r?.left ?? 0) + xOf(l, h - st[l]!), y: (r?.top ?? 0) + yOf(l) + LINE };
  };
  const findReferences = async (at: number) => {
    if (!lsp || !smart) return;
    const [a, b] = wordAt(doc.current.text, at);
    const word = doc.current.text.slice(a, b);
    const [line, character] = placeOf(at);
    const answer = await lsp.ask('references', line, character);
    if (!answer.ok) { setNote(answer.message ?? 'No references found'); return; }
    // The open file's lines as typed, not as last saved.
    const now = doc.current.text.split('\n');
    const places = (answer.places ?? []).map((p) => (p.path === path && !p.project ? { ...p, text: (now[p.line] ?? '').trim() } : p));
    if (places.length === 0) { setNote(word ? `No references to ${word}` : 'No references found'); return; }
    setHover(null);
    setRefs({ word: word || 'this', places });
  };
  /** A quick fix's changes: this file's as one step to undo, other files' on disk. */
  const applyAction = async (action: CodeAction) => {
    input.current?.focus({ preventScroll: true });
    const here = action.files.filter((f) => f.path === path).flatMap((f) => f.edits);
    if (here.length > 0) {
      const s = doc.current;
      const spans = spansOf(s.text, lineStarts(s.text), here);
      apply(replaceSpans(s, spans.map((x) => [x.from, x.to]), spans.map((x) => x.insert)), 'fix');
    }
    await lsp?.applyElsewhere(action.files.filter((f) => f.path !== path && f.edits.length > 0));
    setNote(action.title);
  };
  /** Ctrl+.: the server's quick fixes for the selection or the cursor's place, with Fix with Mobius last for a problem. */
  const quickFix = async (at?: { x: number; y: number }) => {
    const s = doc.current;
    const sel = s.sels[s.primary]!;
    const st = lineStarts(s.text);
    const l = lineOf(st, sel.head);
    const problem = problemAt(fileProblems, l, sel.head - st[l]!);
    const mobius = onFix && problem ? () => { setHover(null); onFix(problem); } : null;
    let actions: CodeAction[] = [];
    if (lsp && smart) {
      const [line, character] = placeOf(sel.anchor);
      const [endLine, endCharacter] = placeOf(sel.head);
      const answer = await lsp.ask('actions', line, character, `${endLine}:${endCharacter}`);
      if (answer.ok) actions = answer.actions ?? [];
    }
    if (actions.length === 0) {
      if (mobius) mobius();
      else setNote('No quick fixes here');
      return;
    }
    const point = at ?? caretPoint();
    setMenu({
      ...point,
      label: 'Quick fixes',
      items: [
        ...actions.map((a) => ({ label: a.title, run: back(() => void applyAction(a)) })),
        ...(mobius ? [{ label: 'Fix with Mobius', separated: true, run: back(mobius) }] : []),
      ],
    });
  };
  /** A menu row's action, run once the menu has gone, with the keys back in the editor (a rename box then takes them). */
  const back = (run: () => void) => () => requestAnimationFrame(() => { input.current?.focus({ preventScroll: true }); run(); });
  /** The editor's right-click menu: language smarts first, then the clipboard. */
  const openMenu = (e: ReactMouseEvent) => {
    if ((e.target as HTMLElement).closest('.ed-hover, .ed-complete, .ed-rename, .ed-peek, .ed-inline')) return;
    e.preventDefault();
    window.clearTimeout(hoverTimer.current);
    setHover(null);
    input.current?.focus({ preventScroll: true });
    // A click outside the selection moves the cursor there first, as in VS Code.
    const at = posAt(e.clientX, e.clientY);
    const s = doc.current;
    if (!s.sels.some((x) => selFrom(x) <= at && at <= selTo(x))) place({ ...s, sels: [cursor(at)], primary: 0 });
    const head = doc.current.sels[doc.current.primary]!.head;
    const st = lineStarts(doc.current.text);
    const l = lineOf(st, head);
    const problem = problemAt(fileProblems, l, head - st[l]!);
    const mod = IS_MAC ? '⌘' : 'Ctrl+';
    const point = { x: e.clientX, y: e.clientY };
    setMenu({
      ...point,
      label: 'Editor',
      items: [
        { label: 'Go to definition', keys: 'F12', disabled: !smart, run: back(() => void goDefinition(head)) },
        { label: 'Peek definition', keys: 'Alt+F12', disabled: !smart, run: back(() => void peekDefinition(head)) },
        { label: 'Go to type definition', disabled: !smart, run: back(() => void goTypeDefinition(head)) },
        { label: 'Go to implementation', keys: `${mod}F12`, disabled: !smart, run: back(() => void goImplementation(head)) },
        { label: 'Find references', keys: 'Shift+F12', disabled: !smart, run: back(() => void findReferences(head)) },
        { label: 'Find callers', keys: IS_MAC ? '⇧⌥H' : 'Shift+Alt+H', disabled: !smart, run: back(() => void findCallers(head)) },
        { label: 'Go to symbol in project…', keys: `${mod}T`, disabled: !smart, run: back(() => setProjectSymbols(true)) },
        { action: 'rename', label: 'Rename symbol', keys: 'F2', disabled: !smart, run: back(startRename) },
        { label: 'Quick fix…', keys: `${mod}.`, disabled: !smart && !(onFix && problem), run: back(() => void quickFix(point)) },
        ...(onHistory ? [{ label: 'File history', run: back(() => onHistory()) }] : []),
        ...(onLocalHistory ? [{ label: 'Local history', run: back(() => onLocalHistory()) }] : []),
        ...(smart ? [{ label: 'Reference counts', checked: lensOn, run: back(() => setLensOn(!lensOn)) }] : []),
        ...(smart ? [{ label: 'Inlay hints', checked: hintsOn, run: back(() => setHintsOn(!hintsOn)) }] : []),
        ...(smart ? [{ label: 'Semantic colours', checked: semanticOn, run: back(() => setSemanticOn(!semanticOn)) }] : []),
        ...(emmetMode ? [{ label: 'Emmet (Tab expands)', checked: emmetOn, run: back(() => setEmmetOn(!emmetOn)) }] : []),
        { label: 'Fit indent on paste', checked: pasteFit, run: back(() => setPasteFit(!pasteFit)) },
        { label: 'Minimap', checked: mapOn, run: back(() => setMapOn(!mapOn)) },
        { label: 'Word wrap', keys: IS_MAC ? '⌥Z' : 'Alt+Z', checked: wrapOn, run: back(() => setWrapOn(!wrapOn)) },
        { label: `Larger text (${stepCodeFont(fontSize, 1)})`, keys: `${mod}=`, disabled: stepCodeFont(fontSize, 1) === fontSize, run: back(() => setFontSize(stepCodeFont(fontSize, 1))) },
        { label: `Smaller text (${stepCodeFont(fontSize, -1)})`, keys: `${mod}-`, disabled: stepCodeFont(fontSize, -1) === fontSize, run: back(() => setFontSize(stepCodeFont(fontSize, -1))) },
        { label: 'Edit with Mobius…', keys: `${mod}I`, separated: true, disabled: !canEdit, run: back(startInline) },
        { label: 'Format document', keys: IS_MAC ? '⇧⌥F' : 'Shift+Alt+F', disabled: !lsp?.canFormat, run: back(() => void format()) },
        { label: 'Format selection', keys: IS_MAC ? '⇧⌥F' : 'Shift+Alt+F', disabled: !lsp?.canFormat || primary.anchor === primary.head, run: back(() => void format(true)) },
        { label: 'Organize imports', keys: IS_MAC ? '⇧⌥O' : 'Shift+Alt+O', disabled: lsp?.status.kind !== 'server', run: back(() => void organize()) },
        ...(lsp?.status.kind === 'server' ? [{ label: 'Organize imports on save', checked: lsp.organizeOnSave, run: back(() => lsp.setOrganizeOnSave(!lsp.organizeOnSave)) }] : []),
        { action: 'cut', keys: `${mod}X`, separated: true, run: back(() => document.execCommand('cut')) },
        { action: 'copy', keys: `${mod}C`, run: back(() => document.execCommand('copy')) },
        { action: 'paste', keys: `${mod}V`, run: back(() => void navigator.clipboard?.readText().then((t) => { if (t) apply(insertText(doc.current, t), 'paste'); }).catch(() => setNote('Paste with the keys here'))) },
        { label: 'Toggle comment', keys: `${mod}/`, separated: true, run: back(() => apply(editEach(doc.current, (sel, t) => toggleComment(t, selFrom(sel), selTo(sel), lang, extras?.comments ?? undefined)), 'comment')) },
      ],
    });
  };
  /** Ctrl+I: the lines the selection touches (or the caret's line), and a box to say what to change. */
  const startInline = () => {
    if (!canEdit) return;
    const was = inlineNow.current;
    if (was) { inlineField.current?.focus(); return; }
    const s = doc.current;
    const sel = s.sels[s.primary]!;
    const span = inlineSpan(s.text, selFrom(sel), selTo(sel));
    setHover(null);
    setComplete(null);
    setSig(null);
    setInline({ span, was: s.text.slice(span.from, span.to), chat: conversationIdFor(MAIN_BOT_ID, crypto.randomUUID()), state: 'asking', asks: 0, answer: '' });
  };
  /** Puts the lines back as they were before Mobius's change (one undo step, when nothing was typed since). */
  const takeBack = (edit: InlineEdit) => {
    if (!edit.made || doc.current.text !== edit.made.text) return false;
    putBack(history.current.undo(doc.current));
    return doc.current.text.slice(edit.span.from, edit.span.from + edit.was.length) === edit.was;
  };
  const askInline = async (words: string) => {
    const edit = inlineNow.current;
    const ask = words.trim();
    if (!edit || !ask || edit.state === 'working') return;
    if (edit.state === 'shown' && !takeBack(edit)) { setInline(null); return; }
    const project = code.project ?? '';
    const ext = /\.([\w+-]+)$/.exec(path)?.[1] ?? '';
    const prompt = edit.asks === 0
      ? inlinePrompt({ project, path, lang: ext, span: edit.span, was: edit.was, ask })
      : `${ask}\n\nAnswer again with only the new code for the same ${edit.span.blank ? 'place' : 'lines'} (as they were before your last answer), in one block.`;
    const next: InlineEdit = { ...edit, state: 'working', asks: edit.asks + 1, answer: '', last: ask, made: undefined, problem: undefined };
    setInline(next);
    inlineNow.current = next;
    const item = { kind: 'file' as const, title: path, source: `${project} (Code)`, text: doc.current.text.slice(0, MAX_CONTEXT_ITEM_CHARS) };
    const sent = await window.mobius.agent.send(edit.chat, prompt, [item], { ask: true, app: 'code' }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    if (!sent.ok && inlineNow.current?.chat === edit.chat) setInline({ ...next, state: 'failed', problem: sent.error });
  };
  /** The answer, put in place of the lines as one step of its own, marked until it is kept. */
  const showInline = (edit: InlineEdit, answer: string) => {
    const s = doc.current;
    if (s.text.slice(edit.span.from, edit.span.to) !== edit.was) { setInline({ ...edit, state: 'failed', problem: 'The lines changed while Mobius worked. Ask again.' }); return; }
    const made = fitIndent(codeFromAnswer(answer), indentAt(s.text, edit.span));
    if (!made.trim() && edit.span.blank) { setInline({ ...edit, state: 'failed', problem: 'Mobius wrote no code. Try saying it another way.' }); return; }
    history.current.seal();
    apply(insertText({ ...s, sels: [{ anchor: edit.span.from, head: edit.span.to }], primary: 0 }, made), 'mobius');
    history.current.seal();
    setInline({ ...edit, state: 'shown', made: { from: edit.span.from, to: edit.span.from + made.length, text: doc.current.text } });
  };
  const inlineCmd = {
    keep: () => { setInline(null); input.current?.focus({ preventScroll: true }); },
    discard: () => {
      const edit = inlineNow.current;
      if (edit?.state === 'working') void window.mobius.agent.cancel(edit.chat);
      if (edit?.state === 'shown') takeBack(edit);
      setInline(null);
      input.current?.focus({ preventScroll: true });
    },
    another: () => { void askInline('Write it another way.'); },
    stop: () => { const edit = inlineNow.current; if (edit) void window.mobius.agent.cancel(edit.chat); },
  };
  const inlineCmdRef = useRef(inlineCmd);
  inlineCmdRef.current = inlineCmd;
  // The box keeps the keyboard while it is open (its field is read-only while Mobius works, so focus stays in it), and
  // takes it back once the change shows, after that render, so Esc and Ctrl+Enter reach it.
  const inlineState = inline?.state;
  useEffect(() => {
    if (inlineState === 'shown' || inlineState === 'failed') inlineField.current?.focus({ preventScroll: true });
  }, [inlineState]);
  // Esc with the keyboard elsewhere in the page (nothing else open) still discards it.
  useEffect(() => {
    if (!inlineState) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const at = document.activeElement;
      if (at && at !== document.body && !content.current?.contains(at) && at !== input.current) return;
      e.preventDefault();
      inlineCmdRef.current.discard();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inlineState]);
  // The answer as it comes; at the end, what the chat kept when nothing streamed (a model that answers at once).
  const inlineChat = inline?.chat;
  useEffect(() => {
    if (!inlineChat) return undefined;
    return window.mobius.agent.onNotification((n) => {
      const edit = inlineNow.current;
      if (!edit || n.params.conversation !== inlineChat || edit.state !== 'working') return;
      if (n.method === 'agent.delta') { const next = { ...edit, answer: edit.answer + n.params.text }; inlineNow.current = next; setInline(next); return; }
      if (n.method !== 'agent.event') return;
      const kind = n.params.event.kind;
      if (kind === 'done') {
        void window.mobius.agent.history(inlineChat).then((messages) => {
          const last = [...messages].reverse().find((m) => m.role === 'assistant' && m.text);
          const now = inlineNow.current;
          if (now?.chat === inlineChat && now.state === 'working') showInline(now, last && last.role === 'assistant' ? last.text : now.answer);
        }, () => { const now = inlineNow.current; if (now?.chat === inlineChat && now.state === 'working') showInline(now, now.answer); });
      } else if (kind === 'failed' || kind === 'cancelled') {
        setInline({ ...edit, state: kind === 'cancelled' ? 'asking' : 'failed', problem: kind === 'cancelled' ? undefined : 'Mobius could not make that change. Try again.' });
      }
    });
  }, [inlineChat]); // eslint-disable-line react-hooks/exhaustive-deps
  // Typing anywhere after the change keeps it, as going on working does.
  useEffect(() => {
    if (inline?.state === 'shown' && inline.made && text !== inline.made.text) setInline(null);
  }, [text, inline]);
  const startRename = () => {
    const s = doc.current;
    const [a, b] = wordAt(s.text, s.sels[s.primary]!.head);
    if (a === b || !smart) return;
    setHover(null);
    setComplete(null);
    setRename({ from: a, to: b });
  };
  const doRename = async (value: string) => {
    const r = rename;
    setRename(null);
    input.current?.focus({ preventScroll: true });
    const name = value.trim();
    if (!lsp || !r || !name || name === doc.current.text.slice(r.from, r.to)) return;
    const [line, character] = placeOf(r.from);
    const answer = await lsp.ask('rename', line, character, name);
    if (!answer.ok) { setNote(answer.message ?? 'This cannot be renamed'); return; }
    const files = (answer.files ?? []).filter((f) => f.edits.length > 0);
    const here = files.filter((f) => f.path === path).flatMap((f) => f.edits);
    if (here.length > 0) {
      const s = doc.current;
      const spans = spansOf(s.text, lineStarts(s.text), here);
      apply(replaceSpans(s, spans.map((x) => [x.from, x.to]), spans.map((x) => x.insert)), 'rename');
    }
    await lsp.applyElsewhere(files.filter((f) => f.path !== path));
    setNote(files.length > 1 ? `Renamed in ${files.length} files` : 'Renamed');
  };
  /** Formats the file, or with text selected only the selected lines (the rest of the file is left as it was). */
  const format = async (selectionOnly = false) => {
    if (!lsp?.canFormat) return;
    const asked = doc.current;
    const answer = await lsp.ask('format', 0, 0);
    if (!answer.ok) { setNote(answer.message ?? 'This file cannot be formatted'); return; }
    const s = doc.current;
    if (s.text !== asked.text) return; // Typed meanwhile: the answer is about other text.
    const spans = spansOf(s.text, lineStarts(s.text), answer.edits ?? []);
    if (spans.length === 0) { setNote('Already formatted'); return; }
    if (selectionOnly) {
      const st = lineStarts(s.text);
      const p = s.sels[s.primary]!;
      const first = lineOf(st, selFrom(p));
      const to = selTo(p);
      // A selection ending at the start of a line does not take that line.
      const last = Math.max(first, lineOf(st, to) - (to > selFrom(p) && to === st[lineOf(st, to)] ? 1 : 0));
      const whole = applyChanges(s.text, spans.map((x) => ({ from: x.from, to: x.to, insert: x.insert })));
      const next = formatLines(s.text, whole, first, last);
      if (next === s.text) { setNote('The selected lines are already formatted'); return; }
      let a = 0;
      while (a < s.text.length && a < next.length && s.text[a] === next[a]) a++;
      let b = 0;
      while (b < s.text.length - a && b < next.length - a && s.text[s.text.length - 1 - b] === next[next.length - 1 - b]) b++;
      apply(replaceSpans(s, [[a, s.text.length - b]], [next.slice(a, next.length - b)]), 'format');
      setNote(last > first ? `Formatted lines ${first + 1}-${last + 1}` : `Formatted line ${first + 1}`);
      return;
    }
    apply(replaceSpans(s, spans.map((x) => [x.from, x.to]), spans.map((x) => x.insert)), 'format');
  };
  /** Shift+Alt+O: the file's imports sorted and the unused ones taken out, by its language server. */
  const organize = async () => {
    if (lsp?.status.kind !== 'server') { setNote('Organizing imports needs a language server for this file'); return; }
    const s0 = doc.current;
    const answer = await lsp.ask('organize', lineStarts(s0.text).length, 0);
    if (!answer.ok) { setNote(answer.message ?? 'Imports could not be organized'); return; }
    const s = doc.current;
    const spans = spansOf(s.text, lineStarts(s.text), answer.edits ?? []);
    if (spans.length === 0) { setNote('Imports already organized'); return; }
    apply(replaceSpans(s, spans.map((x) => [x.from, x.to]), spans.map((x) => x.insert)), 'organize');
  };
  /** F8 and Shift+F8: the next problem in this file, its message shown where it is. */
  const nextProblem = (dir: 1 | -1) => {
    const s = doc.current;
    const st = lineStarts(s.text);
    const at = [...new Set(fileProblems.map((p) => offsetOf(st, s.text.length, p.line, p.character)))].sort((a, b) => a - b);
    if (at.length === 0) { setNote('No problems in this file'); return; }
    const h = s.sels[s.primary]!.head;
    const t = dir > 0 ? at.find((o) => o > h) ?? at[0]! : [...at].reverse().find((o) => o < h) ?? at[at.length - 1]!;
    place({ ...s, sels: [cursor(t)], primary: 0 });
    setHover({ at: t, text: '', problems: problemsAt(t) });
  };
  /** Puts one change back as the last commit had it, as a step of its own. */
  const revertChange = (m: ChangeMark) => {
    const s = doc.current;
    const t = s.text;
    const st = lineStarts(t);
    setPeek(null);
    input.current?.focus({ preventScroll: true });
    let from: number;
    let to: number;
    let insert: string;
    if (m.kind === 'delete' && m.atEnd) {
      from = to = t.length;
      const nl = t.endsWith('\n');
      insert = `${nl || t === '' ? '' : '\n'}${m.removed.join('\n')}${nl ? '\n' : ''}`;
    } else if (m.kind === 'delete') {
      from = to = st[Math.min(m.first, st.length - 1)]!;
      insert = m.removed.map((l) => `${l}\n`).join('');
    } else {
      from = st[m.first] ?? t.length;
      to = m.last + 1 < st.length ? st[m.last + 1]! : t.length;
      insert = m.removed.map((l) => `${l}\n`).join('');
      if (to === t.length && !t.endsWith('\n')) insert = insert.replace(/\n$/, '');
      if (m.removed.length === 0 && to === t.length && from > 0 && !t.endsWith('\n')) from -= 1;
    }
    apply(replaceSpans(s, [[from, to]], [insert]), 'revert');
  };
  /** Alt+F5 and Shift+Alt+F5: the next change since the last commit, shown with what was there. */
  const nextChange = (dir: 1 | -1) => {
    if (changes.length === 0) { setNote('No changes since the last commit'); return; }
    const line = lineOf(lineStarts(doc.current.text), doc.current.sels[doc.current.primary]!.head);
    const i = dir > 0 ? changes.findIndex((c) => c.first > line) : changes.map((c) => c.last < line).lastIndexOf(true);
    const k = i >= 0 ? i : dir > 0 ? 0 : changes.length - 1;
    const st = lineStarts(doc.current.text);
    place({ ...doc.current, sels: [cursor(st[Math.min(changes[k]!.first, st.length - 1)]!)], primary: 0 });
    setPeek(k);
  };
  const showHover = async (at: number) => {
    const s = doc.current;
    const [a, b] = wordAt(s.text, at);
    const here = problemsAt(at);
    if (a === b && here.length === 0) { setHover(null); return; }
    let said = '';
    if (smart && a !== b && lsp) {
      const [line, character] = placeOf(at);
      const answer = await lsp.ask('hover', line, character);
      if (answer.ok) said = answer.text ?? '';
    }
    if (!said && here.length === 0) { setHover(null); return; }
    setHover({ at: a < b ? a : at, text: said, problems: here });
  };
  const onMouseMove = (e: ReactMouseEvent) => {
    if (e.buttons || !lsp) return;
    if ((e.target as HTMLElement).closest('.ed-hover, .ed-complete, .ed-rename, .ed-inline')) { window.clearTimeout(hoverTimer.current); return; }
    window.clearTimeout(hoverTimer.current);
    const { clientX, clientY } = e;
    hoverTimer.current = window.setTimeout(() => void showHover(posAt(clientX, clientY)), HOVER_DELAY);
  };

  // —— Drawing ——
  // The lines in view, top to bottom (folded lines left out).
  const inView: number[] = [...new Set(rows.slice(firstRow, lastRow + 1))];
  const visible: React.ReactNode[] = [];
  const selRects: React.ReactNode[] = [];
  const cursors: React.ReactNode[] = [];
  const multi = state.sels.length > 1;
  const lineDiv = (i: number) => (
    <>
      {hintCells.has(i) ? withHints(shownTokens(i), hintCells.get(i)!, cw) : shownTokens(i).map((t, k) => <span key={k} className={`tok-${t.k}`}>{t.t}</span>)}
      {foldedLines.has(i) && <span className="ed-fold-more" data-line={i} title="Folded lines: click to open (Ctrl+Shift+])">⋯</span>}
    </>
  );
  for (const i of inView) {
    const b = breaks.get(i);
    if (b) {
      // A wrapped line: each part on its own row.
      const toks = shownTokens(i);
      const len = (lines[i] ?? '').length;
      [0, ...b].forEach((from, k) => {
        const to = b[k] ?? len;
        visible.push(
          <div key={`${i}.${k}`} className="ed-line" data-wrapped={k > 0 || undefined} style={{ top: yOf(i) + k * LINE }} data-current={(i === caretLine && primary.anchor === primary.head && !multi && segmentOf(b, caretCol) === k) || undefined}>
            {sliceTokens(toks, from, to).map((t, n) => <span key={n} className={`tok-${t.k}`}>{t.t}</span>)}
            {k === b.length && foldedLines.has(i) && <span className="ed-fold-more" data-line={i} title="Folded lines: click to open (Ctrl+Shift+])">⋯</span>}
          </div>,
        );
      });
      continue;
    }
    visible.push(
      <div key={i} className="ed-line" style={{ top: yOf(i) }} data-current={(i === caretLine && primary.anchor === primary.head && !multi) || undefined}>
        {lineDiv(i)}
      </div>,
    );
  }
  state.sels.forEach((s, n) => {
    const a = selFrom(s);
    const b = selTo(s);
    if (a !== b) {
      const la = Math.max(lineOf(starts, a), first);
      const lb = Math.min(lineOf(starts, b), last);
      for (let l = la; l <= lb; l += 1) {
        if (!shown(l)) continue;
        const ls = starts[l]!;
        const le = lineEnd(text, starts, l);
        const wb = breaks.get(l);
        if (wb) {
          // A wrapped line: a band on each of its rows the selection crosses.
          [0, ...wb].forEach((from, k) => {
            const to = wb[k] ?? le - ls;
            const ca = Math.max(a - ls, from);
            const cb = Math.min(b - ls, to);
            const pastRow = b - ls > to;
            if (cb < ca || (cb === ca && !pastRow)) return;
            const x1 = PAD_LEFT + (visualCol(lines[l] ?? '', ca, TAB) - visualCol(lines[l] ?? '', from, TAB)) * cw;
            const x2 = PAD_LEFT + (visualCol(lines[l] ?? '', cb, TAB) - visualCol(lines[l] ?? '', from, TAB)) * cw + (pastRow && k === wb.length ? cw / 2 : 0);
            if (x2 > x1) selRects.push(<div key={`${n}-${l}.${k}`} className="ed-sel" style={{ top: yOf(l) + k * LINE, left: x1, width: x2 - x1 }} />);
          });
          continue;
        }
        const x1 = xOf(l, Math.max(a, ls) - ls);
        const past = b > le;
        const x2 = xOf(l, Math.min(b, le) - ls) + (past ? cw / 2 : 0);
        if (x2 > x1) selRects.push(<div key={`${n}-${l}`} className="ed-sel" style={{ top: yOf(l), left: x1, width: x2 - x1 }} />);
      }
    }
    const hl = lineOf(starts, s.head);
    if (hl >= first && hl <= last && shown(hl)) cursors.push(<div key={`c${n}`} className="ed-cursor" style={{ top: yOf(hl, s.head - starts[hl]!), left: xOf(hl, s.head - starts[hl]!) }} />);
  });
  // The symbol's uses, behind the text: a write stronger than a read.
  const useMarks = uses && uses.text === text && uses.ranges.length > 0 ? uses.ranges.map(([a, b, kind]) => {
    const l = lineOf(starts, a);
    if (l < first || l > last || !shown(l)) return null;
    const x1 = xOf(l, a - starts[l]!);
    return <span key={`u${a}`} className="ed-use" data-write={kind === 3 || undefined} style={{ top: yOf(l, a - starts[l]!), left: x1, width: Math.max(cw / 2, xOf(l, Math.min(b, lineEnd(text, starts, l)) - starts[l]!) - x1) }} />;
  }) : null;
  const marks = found.marks.slice(0, 5000).map(([a, b], i) => {
    const l = lineOf(starts, a);
    if (l < first || l > last || !shown(l)) return null;
    const x1 = xOf(l, a - starts[l]!);
    return <span key={a} className="code-found" data-current={i === found.at || undefined} style={{ top: yOf(l, a - starts[l]!), left: x1, width: Math.max(cw / 2, xOf(l, Math.min(b, lineEnd(text, starts, l)) - starts[l]!) - x1) }} />;
  });
  // Problems from the language server, underlined where they are.
  const squiggles: React.ReactNode[] = [];
  for (const [n, p] of fileProblems.slice(0, 2000).entries()) {
    for (let l = Math.max(p.line, first); l <= Math.min(p.endLine, last); l += 1) {
      if (!shown(l) || l >= lines.length) continue;
      const len = (lines[l] ?? '').length;
      const a = l === p.line ? Math.min(p.character, len) : 0;
      const b = l === p.endLine ? Math.min(p.endCharacter, len) : len;
      const x1 = xOf(l, a);
      const w = Math.max(cw, xOf(l, b) - x1);
      squiggles.push(<span key={`p${n}-${l}`} className="ed-problem" data-severity={p.severity} style={{ top: yOf(l), left: x1, width: w }} />);
    }
  }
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
          <button key={`sw${l}:${c.from}`} type="button" tabIndex={-1} className="ed-swatch" aria-label={`Colour ${c.text}, line ${l + 1}: change it`} title="Change this colour" style={{ top: yOf(l) + LINE - 4, left: xOf(l, c.from), width: Math.max(cw * 2, xOf(l, c.to) - xOf(l, c.from)), background: c.css }}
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
  // The bracket at the cursor and its partner, boxed; and, with nothing selected, the other uses of the word under the cursor.
  const boxes: React.ReactNode[] = [];
  if (primary.anchor === primary.head && !multi) {
    const pair = matchBracket(text, primary.head);
    for (const p of pair ?? []) {
      const l = lineOf(starts, p);
      if (l >= first && l <= last && shown(l)) boxes.push(<span key={`b${p}`} className="ed-bracket" style={{ top: yOf(l, p - starts[l]!), left: xOf(l, p - starts[l]!), width: cw }} />);
    }
    const [wa, wb] = wordAt(text, primary.head);
    const word = text.slice(wa, wb);
    if (word.length > 1 && !/^\d/.test(word)) {
      const from = starts[first]!;
      const to = lineEnd(text, starts, last);
      for (const [a, b] of findAll(text.slice(from, to), word, { matchCase: true, word: true }, 400)) {
        const l = lineOf(starts, from + a);
        if (shown(l)) boxes.push(<span key={`w${from + a}`} className="ed-same-word" data-here={from + a === wa || undefined} style={{ top: yOf(l, from + a - starts[l]!), left: xOf(l, from + a - starts[l]!), width: (b - a) * cw }} />);
      }
    }
  }
  // Indent guides: a faint line at each indent stop of the lines in view (blank lines take the indent around them).
  const guides: React.ReactNode[] = [];
  {
    const depth = (l: number): number => {
      const t = lines[l] ?? '';
      if (t.trim() === '') return -1;
      return Math.floor(visualCol(t, /^[ \t]*/.exec(t)![0].length, TAB) / TAB);
    };
    const depths = inView.map(depth);
    for (let k = 0; k < depths.length; k += 1) {
      if (depths[k] !== -1) continue;
      let up = k - 1;
      while (up >= 0 && depths[up] === -1) up -= 1;
      let down = k + 1;
      while (down < depths.length && depths[down] === -1) down += 1;
      depths[k] = Math.min(up >= 0 ? depths[up]! : 0, down < depths.length ? depths[down]! : 0);
    }
    depths.forEach((d, k) => {
      for (let g = 1; g < d; g += 1) guides.push(<span key={`g${inView[k]}-${g}`} className="ed-guide" style={{ top: yOf(inView[k]!), left: PAD_LEFT + g * TAB * cw }} />);
    });
  }
  // Sticky scroll: the lines that open the scopes the top of the view is in stay at the top, as in VS Code.
  const topRow = Math.max(0, Math.floor((view.top - PAD_TOP) / LINE));
  let sticky = view.top > PAD_TOP ? stickyScopes(rows[topRow] ?? 0, regions) : [];
  if (sticky.length > 0) sticky = stickyScopes(rows[Math.min(rows.length - 1, topRow + sticky.length)] ?? 0, regions);
  const gutterWidth = `${String(lines.length).length + (testMarks.size > 0 ? 6 : 4) + (debug ? 2 : 0)}ch`;
  const bps = new Map(debug?.breakpoints.map((b) => [b.line, b]));
  const bpName = (b: Breakpoint) => (b.log ? 'Log point' : b.condition ? 'Breakpoint with a condition' : 'Breakpoint');
  const bpTitle = (i: number) => {
    const b = bps.get(i);
    if (!b) return `Click to stop here when debugging (line ${i + 1})`;
    const what = [b.condition && `when ${b.condition}`, b.log && `prints “${b.log}”`].filter(Boolean).join(', ');
    return `${bpName(b)} at line ${i + 1}${what ? `, ${what}` : ''}: click to clear, right-click to edit`;
  };
  // The overview beside the scrollbar: where the file's problems, found words, changes since the last commit and the
  // cursor are, top to bottom over the whole file. A click scrolls there.
  const rulerAt = (line: number) => { const r = rowOf[line] ?? -1; return r < 0 ? null : `${((r + 0.5) / Math.max(1, rows.length)) * 100}%`; };
  const rulerMarks: React.ReactNode[] = [];
  for (const m of changes.slice(0, 1000)) {
    const at = rulerAt(m.first);
    if (at) rulerMarks.push(<span key={`c${m.first}`} className="ed-ruler-mark" data-kind={`change-${m.kind}`} style={{ top: at }} />);
  }
  const seenFound = new Set<number>();
  for (const [a] of found.marks.slice(0, 5000)) {
    const l = lineOf(starts, a);
    if (seenFound.has(l)) continue;
    seenFound.add(l);
    const at = rulerAt(l);
    if (at) rulerMarks.push(<span key={`f${l}`} className="ed-ruler-mark" data-kind="found" style={{ top: at }} />);
  }
  for (const [n, p] of fileProblems.slice(0, 2000).entries()) {
    const at = rulerAt(p.line);
    if (at) rulerMarks.push(<span key={`p${n}`} className="ed-ruler-mark" data-kind={p.severity === 'error' ? 'error' : p.severity === 'warning' ? 'warning' : 'info'} style={{ top: at }} />);
  }
  const caretMark = rulerAt(caretLine);
  if (caretMark) rulerMarks.push(<span key="caret" className="ed-ruler-mark" data-kind="caret" style={{ top: caretMark }} />);
  const rulerClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = scroller.current;
    if (!el) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientY - r.top) / Math.max(1, r.height)));
    el.scrollTop = Math.max(0, f * (PAD_TOP + rows.length * LINE) - el.clientHeight / 2);
    requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
  };
  const height = PAD_TOP + rows.length * LINE + PAD_BOTTOM;
  const width = wrapOn ? view.width : PAD_LEFT + widest * cw + 6 * cw;
  const picked = state.sels.reduce((n, s) => n + selTo(s) - selFrom(s), 0);

  return (
    <div className="code-editor">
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
            <input ref={picker} type="color" className="ed-colour-input" aria-label="Pick a colour" tabIndex={-1} onChange={(e) => pickColour(e.target.value)} />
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
              defaultValue={text}
              onKeyDown={onKey}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
            />
          </div>
        </div>
        {mapShown && <CodeMinimap view={{ top: view.top, height: view.height, content: height, line: LINE, rows: rows.length }} rows={rows} colour={mapColour} tab={TAB} found={foundLines} onScroll={(top) => { if (scroller.current) scroller.current.scrollTop = top; }} />}
        <div className="ed-ruler" role="presentation" title="Overview: problems, found words, changes and the cursor (click to go there)" onMouseDown={rulerClick}>{rulerMarks}</div>
      </div>
      <footer className="code-status" aria-label="Where the cursor is">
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
        {lsp?.canFormat && (
          <button type="button" className="code-status-btn" aria-pressed={lsp.formatOnSave} title={`Format this file${lsp.formatter ? ` with the project's ${lsp.formatter}` : ''} each time it is saved (Shift+Alt+F formats now)`} onClick={() => lsp.setFormatOnSave(!lsp.formatOnSave)}>Format on save</button>
        )}
        <button type="button" className="code-status-btn" aria-pressed={vimOn} title="Vim keys: Normal, Insert and Visual modes (Esc, i, v), motions, operators and : commands" onClick={() => { setVimOn(!vimOn); input.current?.focus({ preventScroll: true }); }}>Vim</button>
        {tracked && window.mobius.code?.blame && (
          <button type="button" className="code-status-btn" aria-pressed={blameOn} title="Show who last changed the cursor's line, when and why, at the line's end (from git)" onClick={() => setBlameOn(!blameOn)}>Blame</button>
        )}
        {lsp && (
          <button type="button" className="code-status-btn" aria-pressed={lsp.suggestOn} title="Suggest code as you type, from the model running on this computer (a coder model, such as Qwen2.5-Coder). Tab takes a suggestion, Ctrl+Right a word of it, Esc puts it away." onClick={() => { suggestTold.current = false; lsp.setSuggestOn(!lsp.suggestOn); }}>Suggestions</button>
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
        <span title={lsp?.status.kind === 'server' ? `Language smarts from ${lsp.status.server}` : grammar ? `Colours from ${grammar.extension}` : undefined}>{langName(path) === 'Plain text' && extras ? extras.language.charAt(0).toUpperCase() + extras.language.slice(1) : langName(path)}</span>
        <span title={code.style.tabs || code.style.size !== 2 || code.style.trimTrailing || code.style.finalNewline !== null ? 'From the project’s .editorconfig' : undefined}>{code.style.tabs ? 'Tab size' : 'Spaces'}: {TAB}</span>
      </footer>
    </div>
  );
}
