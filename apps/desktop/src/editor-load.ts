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
export class KeptStates<S = KeptEditor> {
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
type HistoryItem = { step?: unknown };
type Rope = { forEach(f: (item: HistoryItem) => void): void; constructor: { from(items: HistoryItem[]): Rope } };
type HistoryBranch = { items: Rope; eventCount: number };
type HistoryField = { done: HistoryBranch; undone: HistoryBranch };

/**
 * A document as it was left in an editor, kept apart from that editor: its document and selection as JSON, and its
 * undo history with each step as JSON (the history's own step maps and selection marks hold only positions). Nothing
 * in it holds on to the editor it came from (its plugins, schema or view), so keeping it keeps no old editor alive.
 */
export interface KeptEditor { doc: unknown; selection: unknown; history: HistoryField }

/** A copy of a history branch with each item's step made by `step` (the items and the branch are the history's own
 *  kinds, copied, so the state the branch came from is left as it was). */
function mapBranch(branch: HistoryBranch, step: (s: unknown) => unknown): HistoryBranch {
  const items: HistoryItem[] = [];
  branch.items.forEach((item) => { items.push(item.step === undefined ? item : Object.assign(Object.create(Object.getPrototypeOf(item) as object) as HistoryItem, item, { step: step(item.step) })); });
  return Object.assign(Object.create(Object.getPrototypeOf(branch) as object) as HistoryBranch, branch, { items: branch.items.constructor.from(items) });
}

/** A copy of the history (its own kind) with these branches. */
const withBranches = (history: HistoryField, done: HistoryBranch, undone: HistoryBranch): HistoryField =>
  Object.assign(Object.create(Object.getPrototypeOf(history) as object) as HistoryField, history, { done, undone });

/** What to keep of a document left in an editor: null when it has nothing to undo or redo (a plain reload gives the
 *  same), so leaving and coming back costs nothing then. */
export function keptOf(state: EditorState): KeptEditor | null {
  const history = (state as unknown as Record<string, unknown>)[HISTORY_FIELD] as HistoryField | undefined;
  if (!history || (history.done.eventCount === 0 && history.undone.eventCount === 0)) return null;
  const json = (s: unknown) => (s as Step).toJSON();
  return { doc: state.doc.toJSON(), selection: state.selection.toJSON(), history: withBranches(history, mapBranch(history.done, json), mapBranch(history.undone, json)) };
}

/**
 * A kept document put into an editor: the editor may be the one it was left in or a new one (the app was left for
 * another and has come back, so its editor and the document's schema are new). The document, selection and undo
 * history are read in this editor's schema, so Ctrl+Z still takes back what was typed before. Null when it cannot be
 * (a node or mark this editor does not know).
 */
export function movedState(from: KeptEditor, to: EditorState): EditorState | null {
  try {
    const schema = to.schema;
    const doc = PMNode.fromJSON(schema, from.doc);
    const selection = Selection.fromJSON(doc, from.selection);
    const state = EditorState.create({ doc, selection, plugins: to.plugins });
    if (!(HISTORY_FIELD in state)) return state;
    const read = (s: unknown) => Step.fromJSON(schema, s);
    (state as unknown as Record<string, unknown>)[HISTORY_FIELD] = withBranches(from.history, mapBranch(from.history.done, read), mapBranch(from.history.undone, read));
    return state;
  } catch {
    return null;
  }
}

/** Keeps the document left in `editor` under `key` (its text as last saved), when it has anything to undo. */
export function keepLeft(states: KeptStates, key: string, state: EditorState, text: string): void {
  const kept = keptOf(state);
  if (kept) states.keep(key, kept, text);
}

/** Puts back a state kept for `key` (its text still `text`) into an editor: true when one was. */
export function restoreKept(editor: Editor, states: KeptStates, key: string, text: string): boolean {
  const back = states.take(key, text);
  if (!back) return false;
  const state = movedState(back, editor.state);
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
    if (to.left) keepLeft(to.states, to.left.key, editor.state, to.left.text);
    // Made by this same editor, the state goes back as it is; made by an editor since gone (the app was left), it is
    // moved onto this one's schema and plugins (`movedState`).
    if (to.key && restoreKept(editor, to.states, to.key, text)) return;
  }
  editor.chain().setMeta('mobius-load', true).setMeta('addToHistory', false).setContent(text, { contentType: 'markdown', emitUpdate: false }).run();
  if (!fresh) return;
  const { doc, selection, plugins } = editor.state;
  editor.view.updateState(EditorState.create({ doc, selection, plugins }));
}
