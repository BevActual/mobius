/** Brackets, guides, the lines that stay at the top, and the ruler. */
import type { MouseEvent as ReactMouseEvent } from 'react';
import { findAll } from '../code-edit';
import type { Breakpoint } from '../code-debug';
import { matchBracket, lineOf, wordAt, lineEnd, visualCol, stickyScopes, selTo, selFrom } from '../code-doc';
import { PAD_LEFT, PAD_TOP, PAD_BOTTOM } from './parts';
import type { WithDrawnBoxes } from './drawnBoxes';

export function drawnEdges(w: WithDrawnBoxes) {
  const {
    footRoom,
    primary, multi, text, starts, first, last, shown, yOf, xOf, cw, lines, TAB, inView, view, LINE, rows, regions,
    testMarks, debug, rowOf, changes, found, fileProblems, caretLine, scroller, input, wrapOn, widest, state,
  } = w;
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
  const height = PAD_TOP + rows.length * LINE + PAD_BOTTOM + footRoom;
  const width = wrapOn ? view.width : PAD_LEFT + widest * cw + 6 * cw;
  const picked = state.sels.reduce((n, s) => n + selTo(s) - selFrom(s), 0);
  return {
    boxes, guides, sticky, gutterWidth, bps, bpName, bpTitle, rulerMarks, rulerClick, height, width, picked,
  };
}

export type WithDrawnEdges = WithDrawnBoxes & ReturnType<typeof drawnEdges>;
