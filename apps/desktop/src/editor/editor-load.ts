import type { Editor } from '@tiptap/react';
import { EditorState, Selection, type Transaction } from '@tiptap/pm/state';
import { Node as PMNode } from '@tiptap/pm/model';
import { Step } from '@tiptap/pm/transform';
import { closeHistory } from '@tiptap/pm/history';
import { arriveInPage } from '../common/basics/arrive';
import { listHunks, type Hunk } from '../common/pages/text-merge';

/**
 * Each document's editor state while another is shown in the same editor (docs/design/work-tabs.md), so going back
 * to a document by its tab brings back its undo history and selection, not only its text. Changed from outside
 * meanwhile (another window, Mobius, a sync), the change comes in on top of it outside the history (`restoreKept`).
 * The last few documents are kept; the oldest goes first.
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
    const found = this.taken(key);
    return found && found.text === text ? found.state : null;
  }
  /** The state kept for `key` and the text it was left with, taken out. */
  taken(key: string): { state: S; text: string } | null {
    const found = this.kept.get(key);
    this.kept.delete(key);
    return found ?? null;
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
  const back = states.taken(key);
  if (!back) return false;
  const state = movedState(back.state, editor.state);
  if (!state) return false;
  editor.view.updateState(state);
  if (back.text === text) return true;
  // Changed while away (another window through the live copy, Mobius, a sync): the page as it is now comes in as one
  // change outside the history, made only where it differs, so the undo history still fits what was done here and
  // takes back only that.
  editor.chain().setMeta('mobius-load', true).setMeta('addToHistory', false).setContent(text, { contentType: 'markdown', emitUpdate: false }).run();
  editor.view.updateState(withChange(state, editor.state.doc));
  return true;
}

/** `state` showing `doc`, changed only where the two differ and outside the undo history. */
export function withChange(state: EditorState, doc: PMNode): EditorState {
  const start = state.doc.content.findDiffStart(doc.content);
  if (start === null) return state;
  let { a: endA, b: endB } = state.doc.content.findDiffEnd(doc.content)!;
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) { endA += overlap; endB += overlap; }
  return state.apply(state.tr.replace(start, endA, doc.slice(start, endB)).setMeta('addToHistory', false).setMeta('mobius-load', true));
}

/** A document read from a page's text, in an editor's schema; null when it holds what the schema doesn't take. */
function docOf(editor: Editor, text: string): PMNode | null {
  try {
    const doc = editor.schema.nodeFromJSON(editor.markdown!.parse(text));
    doc.check();
    return doc;
  } catch { return null; }
}

/**
 * `state` with what changed from `was` to `now` made in it, block by block: the blocks the change does not touch stay
 * as they are, with the caret, what is selected and a space just typed (which a page's text leaves out) in them. What
 * the state has of its own beside `was` stays too. The change is outside the undo history.
 */
export function withArrived(state: EditorState, was: PMNode, now: PMNode): Transaction {
  const blocks = (doc: PMNode) => { const out: PMNode[] = []; doc.forEach((b) => out.push(b)); return out; };
  const [here, before, after] = [blocks(state.doc), blocks(was), blocks(now)];
  const eq = (a: PMNode, b: PMNode) => a.eq(b);
  const own = listHunks(before, here, eq), theirs = listHunks(before, after, eq);
  const starts = [0];
  for (const b of here) starts.push(starts[starts.length - 1]! + b.nodeSize);
  const tr = state.tr;
  // Changes that meet go together: each group with where it is in the text both started from.
  const groups: { from: number; to: number; theirs: Hunk[]; own: Hunk[] }[] = [];
  for (const h of [...own.map((o) => ({ o })), ...theirs.map((t) => ({ t }))].sort((x, y) => spanOf(x).aFrom - spanOf(y).aFrom || spanOf(x).aTo - spanOf(y).aTo)) {
    const { aFrom, aTo } = spanOf(h);
    let g = groups[groups.length - 1];
    if (!g || aFrom >= g.to) { g = { from: aFrom, to: aTo, theirs: [], own: [] }; groups.push(g); }
    g.to = Math.max(g.to, aTo);
    if ('o' in h) g.own.push(h.o); else g.theirs.push(h.t);
  }
  /** Where a place in the text both started from is after these changes. */
  const moved = (hunks: readonly Hunk[], place: number) => place + hunks.reduce((n, h) => n + (h.bTo - h.bFrom) - (h.aTo - h.aFrom), 0);
  // From the end back, so the places still to come stay right.
  for (let n = groups.length - 1; n >= 0; n--) {
    const g = groups[n]!;
    if (!g.theirs.length) continue;
    const earlier = groups.slice(0, n);
    const from = moved(earlier.flatMap((e) => e.own), g.from), to = moved([...earlier.flatMap((e) => e.own), ...g.own], g.to);
    const next = after.slice(moved(earlier.flatMap((e) => e.theirs), g.from), moved([...earlier.flatMap((e) => e.theirs), ...g.theirs], g.to));
    if (to - from === 1 && next.length === 1 && g.to - g.from === 1 && inBlock(tr, starts[from]!, here[from]!, before[g.from]!, next[0]!)) continue;
    tr.replaceWith(starts[from]!, starts[to]!, next);
  }
  return tr.setMeta('addToHistory', false).setMeta('mobius-load', true);
}

const spanOf = (h: { o: Hunk } | { t: Hunk }): Hunk => ('o' in h ? h.o : h.t);

/** A change inside one paragraph, heading or line of code made only where it is: `was` became `now` elsewhere, and
 *  here the block at `at` is `here`. False when it is not such a change. */
function inBlock(tr: Transaction, at: number, here: PMNode, was: PMNode, now: PMNode): boolean {
  if (!was.isTextblock || !here.sameMarkup(was) || !was.sameMarkup(now)) return false;
  const span = (a: PMNode, b: PMNode) => {
    const start = a.content.findDiffStart(b.content);
    if (start === null) return null;
    const end = a.content.findDiffEnd(b.content)!;
    const over = Math.max(0, start - Math.min(end.a, end.b));
    return { from: start, a: end.a + over, b: end.b + over };
  };
  const theirs = span(was, now);
  if (!theirs) return true;
  const ours = span(was, here);
  let by = 0;
  if (ours) {
    if (theirs.from >= ours.a) by = ours.b - ours.a;
    else if (theirs.a > ours.from) return false;
  }
  tr.replace(at + 1 + theirs.from + by, at + 1 + theirs.a + by, now.slice(theirs.from, theirs.b));
  return true;
}

/** What `loadIntoEditor` needs to keep the document being left and bring back the one being opened. */
export interface Switch { states: KeptStates; /** The document being left, and its text as last saved. */ left: { key: string; text: string } | null; /** The document being opened. */ key: string | null }

/**
 * Puts a page's text from the store into the editor, outside the undo history, so Ctrl+Z never takes the page back
 * to what was there before it loaded (an empty page, or the page open before) and then saves that over the file.
 * A page just opened (`fresh`) also starts its history anew; a page changed from outside keeps the edits made here.
 * With `to`, a page opened again takes back the state it was left in (its undo history), with any change made to it
 * meanwhile on top.
 */
export function loadIntoEditor(editor: Editor, text: string, fresh: boolean, to?: Switch): void {
  if (fresh && to) {
    if (to.left) keepLeft(to.states, to.left.key, editor.state, to.left.text);
    // Made by this same editor, the state goes back as it is; made by an editor since gone (the app was left), it is
    // moved onto this one's schema and plugins (`movedState`).
    if (to.key && restoreKept(editor, to.states, to.key, text)) return;
  }
  const put = () => { editor.chain().setMeta('mobius-load', true).setMeta('addToHistory', false).setContent(text, { contentType: 'markdown', emitUpdate: false }).run(); };
  // The open page changed from outside: only what changed is put in, so the caret stays in its words, and what Mobius
  // just wrote is seen arriving.
  if (!fresh) {
    const [was, now] = to?.left ? [docOf(editor, to.left.text), docOf(editor, text)] : [null, null];
    arriveInPage(editor.view.dom, () => {
      if (!was || !now) { put(); return; }
      try { editor.view.dispatch(withArrived(editor.state, was, now)); } catch { put(); }
    });
    return;
  }
  put();
  const { doc, selection, plugins } = editor.state;
  editor.view.updateState(EditorState.create({ doc, selection, plugins }));
}

/** The page on either side of its last `replaceAsEdit`, each with its text exactly as it was. */
const replaced = new WeakMap<Editor, { doc: PMNode; text: string }[]>();

/**
 * Puts a whole other text in the page as one step of its undo history (an earlier version gone back to, or that taken
 * back), so Ctrl+Z brings back what was there. The caller saves `text` itself: this is not reported as typing.
 */
export function replaceAsEdit(editor: Editor, was: string, text: string): void {
  const before = { doc: editor.state.doc, text: was };
  editor.chain().command(({ tr }) => { closeHistory(tr); return true; }).setMeta('mobius-load', true).setContent(text, { contentType: 'markdown', emitUpdate: false }).run();
  replaced.set(editor, [before, { doc: editor.state.doc, text }]);
}

/** The exact text of the page when Ctrl+Z or Ctrl+Y has just brought it back to one side of `replaceAsEdit`. */
export function replacedText(editor: Editor): string | null {
  const { doc } = editor.state;
  return replaced.get(editor)?.find((r) => r.doc.content.size === doc.content.size && r.doc.eq(doc))?.text ?? null;
}
