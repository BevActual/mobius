import type { EditorState } from '@tiptap/pm/state';

/**
 * The lines the selection touches, as Make a task reads them: whole lines when it spans several, so one chosen a word
 * short is still that line; ticked ones marked `[x]`; headings left out when there are other lines, as they name the list.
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
