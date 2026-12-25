/** The lines in view with the selections, carets and marks on them. */
import { segmentOf, sliceTokens } from '../code-wrap';
import { selFrom, selTo, lineOf, lineEnd, visualCol } from '../code-doc';
import { withHints, PAD_LEFT } from './parts';
import type { WithTextCommands } from './textCommands';

export function drawnLines(w: WithTextCommands) {
  const {
    rows, firstRow, lastRow, state, hintCells, shownTokens, cw, foldedLines, breaks, lines, yOf, LINE, caretLine,
    primary, caretCol, starts, first, last, shown, text, TAB, xOf, uses, found, fileProblems,
  } = w;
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
  return {
    inView, visible, selRects, cursors, multi, useMarks, marks, squiggles,
  };
}

export type WithDrawnLines = WithTextCommands & ReturnType<typeof drawnLines>;
