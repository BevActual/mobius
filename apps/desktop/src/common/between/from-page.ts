import type { Node } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';
import { linesOf, useIn, type Parcel } from './handing';
import { tableOf, type HandTable } from './hand-table';

/* What is picked on a page (Docs, Notes) for another app: its lines, or the table the caret is in. */

const said = (node: Node): string => node.textBetween(0, node.content.size, '\n', (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : ''));

/**
 * The lines the selection touches: whole lines when it spans several, so one chosen a word short is still that line;
 * ticked ones marked `[x]`; headings left out when there are other lines, as they name the list.
 */
export function linesToDo(state: EditorState): string {
  const { from, to } = state.selection;
  const lines: { text: string; heading: boolean; done: boolean; start: number; end: number }[] = [];
  state.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (!node.isTextblock) return true;
    const start = pos + 1, end = pos + 1 + node.content.size;
    // Three clicks choose up to the start of the next line, which is not itself chosen.
    if (Math.min(end, to) > Math.max(start, from)) lines.push({ text: node.textBetween(0, node.content.size, undefined, (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : ' ')), heading: node.type.name === 'heading', done: parent?.type.name === 'taskItem' && parent.attrs.checked === true, start, end });
    return false;
  });
  const body = lines.some((l) => !l.heading) ? lines.filter((l) => !l.heading) : lines;
  if (body.length === 1 && lines.length === 1 && !body[0]!.done) return state.doc.textBetween(from, to, '\n', (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : ' '));
  return body.map((l) => (l.done ? `[x] ${l.text.replace(/\n/g, ' ')}` : l.text)).join('\n');
}

/** Rows of a page's table as another app takes them. A cell over two columns stands in the first of them. */
function rowsOf(rows: readonly Node[]): HandTable {
  const cells = (row: Node): Node[] => Array.from({ length: row.childCount }, (_, i) => row.child(i));
  const header = rows.length > 0 && cells(rows[0]!).every((c) => c.type.name === 'tableHeader');
  return tableOf(rows.map((r) => cells(r).flatMap((c) => [said(c).trim(), ...Array<string>(Math.max(0, Number(c.attrs.colspan ?? 1) - 1)).fill('')])), header);
}

/** The table at this place on the page, or the cells of it that are picked; null when there is none. */
export function tableAt(state: EditorState, pos = state.selection.from): HandTable | null {
  const rows: Node[] = [];
  const take = (node: Node) => { if (node.type.name === 'tableRow') rows.push(node); return node.type.name !== 'tableRow'; };
  // Picked cells (the editor's CellSelection): two or more of them are what is meant.
  if ('$anchorCell' in state.selection && state.selection.ranges.length > 1) state.selection.content().content.descendants(take);
  else {
    const at = state.doc.resolve(Math.max(0, Math.min(pos, state.doc.content.size)));
    for (let d = at.depth; d > 0 && rows.length === 0; d--) if (at.node(d).type.name === 'table') at.node(d).forEach(take);
  }
  const table = rows.length ? rowsOf(rows) : null;
  return table?.rows.length ? table : null;
}

/** "Use in…" for the table the caret is in. */
export function giveTable(state: EditorState, from: Parcel['from'], pos?: number): void {
  const table = tableAt(state, pos);
  if (table) useIn([{ from, table: async () => table }]);
}

/** "Use in…" for what is picked on a page: the picked words' lines, or else the table at `pos`. Null when there is neither. */
export function givePicked(state: EditorState, from: Parcel['from'], pos?: number): (() => void) | null {
  const cells = '$anchorCell' in state.selection;
  const lines = state.selection.empty || cells || 'node' in state.selection ? [] : linesOf(linesToDo(state));
  if (lines.length) return () => useIn([{ from, lines }]);
  return tableAt(state, pos) && (() => giveTable(state, from, pos));
}
