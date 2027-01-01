import type { Editor } from '@tiptap/react';
import { sharedWith, wholeAt } from '../common/pages/on-screen';

/** Puts `now` where `old` stands in the block that reads most like `line`, keeping how it looks. One step for Undo. */
export function swapWords(editor: Editor | null, old: string, now: string, line: string): boolean {
  if (!editor) return false;
  let best: { score: number; at: number } | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // One character for each step of the document, so a place in the text is a place in the page.
    const text = node.textBetween(0, node.content.size, undefined, '\ufffc');
    const at = wholeAt(text, old);
    const score = sharedWith(text, line);
    if (at >= 0 && (!best || score > best.score)) best = { score, at: pos + 1 + at };
    return false;
  });
  const found = best as { at: number } | null;
  if (!found) return false;
  editor.view.dispatch(editor.state.tr.insertText(now, found.at, found.at + old.length));
  return true;
}
