import { colAt, lineEnd, visualCol, type Sel } from './code-doc';

/**
 * Column (box) selection, as Shift+Alt+drag makes it in VS Code: one selection on each line from `fromLine` to
 * `toLine`, between the same two screen columns (tabs counted as they show). A line too short to reach the box's left
 * edge gets none when the box has width, so a ragged block selects only the text in it; with no width (a straight drag
 * down) every line gets a cursor, at its end when it is shorter.
 */
export function boxSels(text: string, starts: readonly number[], fromLine: number, fromCol: number, toLine: number, toCol: number, tab = 2): Sel[] {
  const sels: Sel[] = [];
  const step = toLine >= fromLine ? 1 : -1;
  const left = Math.min(fromCol, toCol);
  for (let l = fromLine; ; l += step) {
    const lineText = text.slice(starts[l], lineEnd(text, starts, l));
    const width = visualCol(lineText, lineText.length, tab);
    if (!(fromCol !== toCol && width <= left)) {
      const base = starts[l]!;
      sels.push({ anchor: base + colAt(lineText, fromCol, tab), head: base + colAt(lineText, toCol, tab) });
    }
    if (l === toLine) break;
  }
  return sels;
}
