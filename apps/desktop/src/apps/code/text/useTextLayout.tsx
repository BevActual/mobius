/** Where each line is: folds, wrapped lines, and which rows are in view, with their colors. */
import { MAP_MIN_EDITOR } from '../code-minimap';
import { wrapBreaks, segmentOf, type RowLayout, segmentStart, moveRows } from '../code-wrap';
import { useMemo, useDeferredValue, useState, useRef, useLayoutEffect, useCallback } from 'react';
import { useGrammar, grammarLines } from '../code-grammar';
import { type ChangeMark, changeMarks, lineDiff, colourLines, pairColours } from '../code-view';
import { lineStarts, foldRegions, lineOf, visibleRows, lineEnd, foldsHiding, cursor, normalize, type DocState, moveV, visualCol } from '../code-doc';
import { testsIn, type TestMark } from '../code-run';
import { PAD_LEFT, PAD_TOP, OVERSCAN } from './parts';
import type { WithTextState } from './useTextState';

export function useTextLayout(w: WithTextState) {
  const {
    text, base, TAB, runner, lang, path, folds, wrapOn, view, cw, LINE, doc, redraw, goals, scroller, measure, setCw,
    setView, mapOn, found, state,
  } = w;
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
  return {
    lines, changes, starts, symbols, setSymbols, projectSymbols, setProjectSymbols, regions, testMarks, foldedLines,
    breaks, rows, rowOf, geo, yOf, yEnd, shown, openAround, foldAt, moveUpDown, widest, firstRow, lastRow, first, last,
    extras, grammar, tokens, mapShown, mapColour, foundLines, primary,
  };
}

export type WithTextLayout = WithTextState & ReturnType<typeof useTextLayout>;
