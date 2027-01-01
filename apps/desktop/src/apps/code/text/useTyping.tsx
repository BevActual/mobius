/** Typing: every key, vim, and what each does to the text. */
import { expandAbbreviation } from '../code-emmet';
import { CODE_FONT_DEFAULT, stepCodeFont } from '../code-font';
import { segmentStart, segmentOf } from '../code-wrap';
import { mapKeyEvent } from '../code-keys';
import { useLayoutEffect, useState, useRef, useEffect } from 'react';
import { typePair, IS_MAC, toggleComment, indentLines, newLine, pasteIndented } from '../code-edit';
import { lineOf, visualCol, replaceSpans, single, selFrom, selTo, lineStarts, lineEnd, fieldPart, type Step, mapPos, type DocState, editEach, insertText, cursor, selectAll, addNextMatch, selectLine, deleteLines, deleteBy, copyLines, moveLines, addCursorV, home, end, moveH } from '../code-doc';
import type { CodeCompletion } from '@mobius/shared';
import { fitting } from '../code-lsp';
import { type VimMode, type VimReg, vimKey } from '../code-vim';
import { afterTyping } from '../code-suggest';
import { nextPlaces } from '../code-next-edit';
import { problemAt } from '../code-mobius';
import { PAD_LEFT, wordStartBefore, PAD_TOP, VIM_KEY, diffSpan } from './parts';
import type { WithSuggestions } from './useSuggestions';
import type { Later } from './later';

export function useTyping(w: WithSuggestions, later: Later) {
  const {
    footRoom,
    starts, primary, breaks, lines, TAB, hintCells, cw, complete, state, text, nextEdit, focused, inline, ghost,
    caretAt, selfEdit, doc, history, setNextEdit, input, composing, scroller, geo, LINE, hintsRef, folds, openAround,
    goals, code, redraw, setHover, completes, completeAsk, setComplete, completeTimer, smart, sig, setGhost, UNIT,
    setNote, lsp, keyMap, note, setWrapOn, wrapOn, setFontSize, fontSize, hover, sigAsk, sigTimer, setSig, takeGhost, suggestAsk,
    defPeek, setDefPeek, canEdit, debug, peek, setPeek, onFix, fileProblems, setBar, setSymbols, setProjectSymbols,
    foldAt, lang, extras, emmetMode, emmetOn, moveUpDown, pasteFitRef,
  } = w;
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

  // The hidden field holds the text with the primary selection, for input methods and screen readers. Of a long file it
  // holds the lines round the cursor, as VS Code's does: the browser lays out all a field holds again at every key.
  const held = useRef({ from: 0, to: 0 });
  useLayoutEffect(() => {
    const el = input.current;
    if (!el || composing.current) return;
    const s = primary;
    const part = fieldPart(text.length, starts, s.head);
    const words = text.slice(part.from, part.to);
    held.current = part;
    if (el.value !== words) el.value = words;
    const inPart = (at: number) => Math.min(Math.max(at, part.from), part.to) - part.from;
    const from = inPart(selFrom(s)), to = inPart(selTo(s));
    if (el.selectionStart !== from || el.selectionEnd !== to) el.setSelectionRange(from, to, s.head < s.anchor ? 'backward' : 'forward');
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
    else if (top + LINE > el.scrollTop + el.clientHeight - footRoom) el.scrollTop = top + LINE - el.clientHeight + footRoom + PAD_TOP;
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
    const { laterComplete, laterSignature } = later;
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
    const { acceptCompletion, laterSignature, askSignature, askComplete, goDefinition, peekDefinition, findReferences, goImplementation, startRename, startInline, nextChange, nextProblem, quickFix, format, organize, findCallers } = later;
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
      if (key === 'Escape') { handled(); window.clearTimeout(sigTimer.current); sigAsk.current += 1; setSig(null); return; }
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
      const was = doc.current.text;
      const { from, to } = held.current;
      const inPart = diffSpan(was.slice(from, to), el.value);
      if (!inPart) return;
      const span = { ...inPart, from: inPart.from + from, to: inPart.to + from };
      const at = span.from + span.insert.length;
      apply({ state: { text: was.slice(0, from) + el.value + was.slice(to), sels: [cursor(at)], primary: 0 }, changes: [span] }, 'type');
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
  return {
    caretLine, caretCol, xOf, choices, nextPlace, ghostShown, reveal, apply, place, putBack, vimOn, vimMode,
    vimPending, setVimOn, onKey,
  };
}

export type WithTyping = WithSuggestions & ReturnType<typeof useTyping>;
