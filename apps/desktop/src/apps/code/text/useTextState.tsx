/** What Code's editor keeps while a file is open: its text and carets, its settings, and what is showing over it. */
import { readCodeFont, CODE_FONT_KEY, lineFor } from '../code-font';
import { readMinimap, MINIMAP_KEY, keepMinimap } from '../code-minimap';
import { readWrap, WRAP_KEY, keepWrap } from '../code-wrap';
import { APP_SETTING_EVENT } from '../../../settings/app-settings';
import { type KeyMap, readKeyMap, KEYS_EVENT } from '../code-keys';
import { useState, useRef, useEffect } from 'react';
import type { ColourAt } from '../code-colour';
import { type DocState, docOf, History, normalize, mapPos } from '../code-doc';
import type { CodeCompletion, CodeProblem, CodeSignature, CodePlace } from '@mobius/shared';
import type { ContextMenuItem } from '../../../common/basics/ContextMenu';
import { useNoSide } from '../../../ui';
import { EMMET_KEY, PASTE_FIT_KEY, diffSpan, type CodeReference, type InlineEdit, NO_PROBLEMS } from './parts';
import type { CodeTextGiven } from './later';

export function useTextState(w: CodeTextGiven) {
  const {
    code, lsp,
  } = w;
  // Indents as the project's .editorconfig asks (two spaces when it says nothing).
  const TAB = code.style.size;
  // With the Desk on, what floats at the foot (CodeFoot.tsx) lies over the last rows: the text ends, and the cursor stays, above it.
  const footRoom = useNoSide() ? 60 : 0;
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
  return {
    footRoom,
    TAB, UNIT, keyMap, emmetOn, setEmmetOn, pasteFit, setPasteFit, pasteFitRef, emmetMode, path, doc, history, goals,
    folds, redraw, state, text, scroller, content, input, measure, fontSize, setFontSize, LINE, wrapOn, setWrapOn,
    mapOn, setMapOn, composing, view, setView, cw, setCw, focused, setFocused, found, setFound, complete, setComplete,
    hover, setHover, rename, setRename, note, setNote, menu, setMenuState, setMenu, refs, setRefs, uses, setUses,
    hoverTimer, completeTimer, completeAsk, sig, setSig, sigAsk, sigTimer, inline, setInline, inlineNow, inlineField,
    fileProblems, peek, setPeek, picking, picker, defPeek, setDefPeek, smart, completes,
  };
}

export type WithTextState = CodeTextGiven & ReturnType<typeof useTextState>;
