import type { Editor } from '@tiptap/react';
import { EditorState } from '@tiptap/pm/state';

/**
 * Each document's editor state while another is shown in the same editor (docs/design/work-tabs.md), so going back
 * to a document by its tab brings back its undo history and selection, not only its text. A state is given back
 * only while the document's text is still what it was when it was left: changed from outside meanwhile (Mobius, a
 * sync), it is read again. The last few documents are kept; the oldest goes first.
 */
export class KeptStates<S = EditorState> {
  private readonly kept = new Map<string, { state: S; text: string }>();
  constructor(private readonly most = 12) {}
  keep(key: string, state: S, text: string): void {
    this.kept.delete(key);
    this.kept.set(key, { state, text });
    while (this.kept.size > this.most) this.kept.delete(this.kept.keys().next().value as string);
  }
  /** The state kept for `key` if its text is still `text`; taken out either way. */
  take(key: string, text: string): S | null {
    const found = this.kept.get(key);
    this.kept.delete(key);
    return found && found.text === text ? found.state : null;
  }
  get size(): number { return this.kept.size; }
}

/** What `loadIntoEditor` needs to keep the document being left and bring back the one being opened. */
export interface Switch { states: KeptStates; /** The document being left, and its text as last saved. */ left: { key: string; text: string } | null; /** The document being opened. */ key: string | null }

/**
 * Puts a page's text from the store into the editor, outside the undo history, so Ctrl+Z never takes the page back
 * to what was there before it loaded (an empty page, or the page open before) and then saves that over the file.
 * A page just opened (`fresh`) also starts its history anew; a page changed from outside keeps the edits made here.
 * With `to`, a page opened again takes back the state it was left in (its undo history) when its text is unchanged.
 */
export function loadIntoEditor(editor: Editor, text: string, fresh: boolean, to?: Switch): void {
  if (fresh && to) {
    if (to.left) to.states.keep(to.left.key, editor.state, to.left.text);
    const back = to.key ? to.states.take(to.key, text) : null;
    // Only a state made by this same editor (its plugins), so nothing it holds is foreign to the view.
    if (back && back.plugins.length === editor.state.plugins.length && back.plugins.every((p, i) => p === editor.state.plugins[i])) {
      editor.view.updateState(back);
      return;
    }
  }
  editor.chain().setMeta('mobius-load', true).setMeta('addToHistory', false).setContent(text, { contentType: 'markdown', emitUpdate: false }).run();
  if (!fresh) return;
  const { doc, selection, plugins } = editor.state;
  editor.view.updateState(EditorState.create({ doc, selection, plugins }));
}
