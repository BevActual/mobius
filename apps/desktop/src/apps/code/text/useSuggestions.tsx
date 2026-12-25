/** What is worked out beside the text: uses of a name, suggestions, blame, counts, hints and exact colors. */
import { useRef, useEffect, useState, useMemo } from 'react';
import { definitionsIn, nameColumn, type TokenKind, semanticKind, type Token, withSemantic } from '../code-view';
import { wordAt, lineStarts, lineOf, wordUses, lineEnd, type Cells, insertText, single } from '../code-doc';
import { type CodeBlame, isNotesFailure, type CodeInlayHint } from '@mobius/shared';
import { offsetOf } from '../code-lsp';
import { suggestsHere, ghostFrom, nextWord } from '../code-suggest';
import { type WordEdit, editedWord, nextPlaces } from '../code-next-edit';
import { USES_DELAY, SUGGEST_DELAY, NEXT_EDIT_DELAY, BLAME_KEY, BLAME_DELAY, LENS_KEY, LENS_MAX, LENS_DELAY, HINTS_KEY, SEMANTIC_KEY } from './parts';
import type { WithTextLayout } from './useTextLayout';
import type { Later } from './later';

export function useSuggestions(w: WithTextLayout, later: Later) {
  const {
    state, primary, setUses, doc, smart, lsp, text, focused, starts, setNote, base, code, path, lang, lines, wrapOn,
    tokens, history,
  } = w;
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
    const { apply } = later;
    if (!ghost) return;
    const part = word ? nextWord(ghost.text) : ghost.text;
    const rest = ghost.text.slice(part.length);
    suggestAsk.current += 1;
    apply(insertText(single(doc.current), part), 'suggest');
    history.current.seal();
    setGhost(rest.trim() ? { at: ghost.at + part.length, text: rest, doc: doc.current.text } : null);
  };
  return {
    caretAt, ghost, setGhost, suggestAsk, suggestTold, nextEdit, setNextEdit, selfEdit, blameOn, setBlameOn, blame,
    tracked, lensOn, setLensOn, lenses, hintsOn, setHintsOn, hintCells, hintsRef, semanticOn, setSemanticOn,
    shownTokens, takeGhost,
  };
}

export type WithSuggestions = WithTextLayout & ReturnType<typeof useSuggestions>;
