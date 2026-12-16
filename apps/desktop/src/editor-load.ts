import type { Editor } from '@tiptap/react';
import { EditorState, Selection } from '@tiptap/pm/state';
import { Node as PMNode } from '@tiptap/pm/model';
import { Step } from '@tiptap/pm/transform';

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

/** The undo history's field on an editor state (prosemirror-history keeps it under its plugin key, "history"). */
const HISTORY_FIELD = 'history$';
type HistoryBranch = { items: { forEach(f: (item: { step?: Step }) => void): void } };
type HistoryField = { done: HistoryBranch; undone: HistoryBranch };

/**
 * A state left by another editor moved onto this one: the app was left for another and has come back, so its editor
 * (and with it the document's schema) is new. The document, selection and undo history come across, each step of the
 * history read again in this editor's schema, so Ctrl+Z still takes back what was typed before the app was left.
 * Null when it cannot be (a node or mark this editor does not know).
 */
export function movedState(from: EditorState, to: EditorState): EditorState | null {
  try {
    const schema = to.schema;
    const doc = PMNode.fromJSON(schema, from.doc.toJSON());
    const selection = Selection.fromJSON(doc, from.selection.toJSON());
    const state = EditorState.create({ doc, selection, plugins: to.plugins });
    const old = (from as unknown as Record<string, unknown>)[HISTORY_FIELD] as HistoryField | undefined;
    if (!old || !(HISTORY_FIELD in state)) return state;
    // Read every step first, so a step this schema cannot take leaves the history as it was.
    const steps = new Map<{ step?: Step }, Step>();
    for (const branch of [old.done, old.undone]) branch.items.forEach((item) => { if (item.step) steps.set(item, Step.fromJSON(schema, item.step.toJSON())); });
    for (const [item, step] of steps) item.step = step;
    (state as unknown as Record<string, unknown>)[HISTORY_FIELD] = old;
    return state;
  } catch {
    return null;
  }
}

/** Puts back a state kept for `key` (its text still `text`) into a new editor: true when one was. */
export function restoreKept(editor: Editor, states: KeptStates, key: string, text: string): boolean {
  const back = states.take(key, text);
  if (!back) return false;
  const state = back.plugins.length === editor.state.plugins.length && back.plugins.every((p, i) => p === editor.state.plugins[i]) ? back : movedState(back, editor.state);
  if (!state) return false;
  editor.view.updateState(state);
  return true;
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
    // Made by this same editor, the state goes back as it is; made by an editor since gone (the app was left), it is
    // moved onto this one's schema and plugins (`movedState`).
    if (to.key && restoreKept(editor, to.states, to.key, text)) return;
  }
  editor.chain().setMeta('mobius-load', true).setMeta('addToHistory', false).setContent(text, { contentType: 'markdown', emitUpdate: false }).run();
  if (!fresh) return;
  const { doc, selection, plugins } = editor.state;
  editor.view.updateState(EditorState.create({ doc, selection, plugins }));
}
