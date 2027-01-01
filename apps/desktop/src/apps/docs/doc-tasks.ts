import type { EditorState } from '@tiptap/pm/state';
import { TextSelection } from '@tiptap/pm/state';
import { linesToDo } from '../../common/between/from-page';
import { makeTasks, offerUndo } from '../../common/time/make-tasks';
import { tasksSaid, type SaidTask } from '../../common/time/said-tasks';

/* A document's lines as tasks in Tasks, each with its day and a link back. The document stays as it is. */

/** The checklist at this place on the page, from its first line to its last; null when there is none. */
function listAt(state: EditorState, pos: number): { from: number; to: number } | null {
  const at = state.doc.resolve(Math.max(0, Math.min(pos, state.doc.content.size)));
  for (let d = 1; d <= at.depth; d++) if (at.node(d).type.name === 'taskList') return { from: at.start(d), to: at.end(d) };
  return null;
}

/** The page with this much of it chosen. */
const over = (state: EditorState, { from, to }: { from: number; to: number }): EditorState => state.apply(state.tr.setSelection(TextSelection.between(state.doc.resolve(from), state.doc.resolve(to))));

/** The page as a right-click at `pos` means it: as it is over the chosen words, else with nothing chosen. A picture or words chosen elsewhere are not meant. */
export function pointedAt(state: EditorState, pos?: number): EditorState {
  const { selection: s } = state;
  if (pos === undefined || s.empty || (!('node' in s) && pos >= s.from && pos <= s.to)) return state;
  return listAt(state, pos) ? over(state, { from: pos, to: pos }) : state;
}

/** What the chosen words say is to be done, a task a line; with nothing chosen, the checklist at `pos`. What is ticked is done. */
export function toDoIn(state: EditorState, pos?: number, now = new Date()): SaidTask[] {
  const { selection } = state;
  if (!selection.empty && 'node' in selection) return [];
  if (!selection.empty) return tasksSaid(linesToDo(state), now);
  const list = pos === undefined ? null : listAt(state, pos);
  return list ? tasksSaid(linesToDo(over(state, list)), now) : [];
}

/** The lines of the checklist at `pos`, as they stand. */
export function linesAt(state: EditorState, pos?: number): string {
  const list = pos === undefined ? null : listAt(state, pos);
  return list ? linesToDo(over(state, list)) : '';
}
/** How many lines the chosen words are on. */
export function linesChosen(state: EditorState): number {
  const { from, to } = state.selection;
  let n = 0;
  if (from < to && !('node' in state.selection) && !('$anchorCell' in state.selection)) state.doc.nodesBetween(from, to, (node, pos) => { if (node.isTextblock && node.content.size > 0 && Math.min(pos + 1 + node.content.size, to) > Math.max(pos + 1, from)) n += 1; return !node.isTextblock; });
  return n;
}

/** Whether the chosen words are on a checklist: only then are tasks offered right over them. */
export function onChecklist(state: EditorState): boolean {
  let found = false;
  if (!state.selection.empty) state.doc.nodesBetween(state.selection.from, state.selection.to, (node) => { if (node.type.name === 'taskItem') found = true; return !found; });
  return found;
}

/** Everything still to do in all of the document's checklists. */
export function toDoInAll(state: EditorState, now = new Date()): SaidTask[] {
  const out: SaidTask[] = [];
  state.doc.descendants((node, pos) => { if (node.type.name !== 'taskList') return true; out.push(...toDoIn(over(state, { from: pos + 3, to: pos + 3 }), pos + 1, now)); return false; });
  return out;
}

export const tasksLabel = (n: number): string => (n === 1 ? 'Make a task' : `Make ${n} tasks`);
/** Adds them, and says so with Undo. `path` is the document's in Docs' folder. */
export const addTasks = (said: readonly SaidTask[], from: { path: string; title: string }): void => { void makeTasks(said, { from: { kind: 'doc', id: from.path, title: from.title } }).then(offerUndo); };
