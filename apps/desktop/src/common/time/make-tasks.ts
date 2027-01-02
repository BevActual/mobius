import { isNotesFailure, type TaskAt, type TaskFrom } from '@mobius/shared';
import { addedIn, type SaidTask } from './said-tasks';
import { DEFAULT_LIST_NAME, dueLabel, timeWords } from './tasks-view';

/**
 * Tasks made from words in any app: read them with tasksSaid (a line each) or taskSaid (a message), then
 * `offerUndo(await makeTasks(said, { from }))`. Each task keeps what it was made from, and opens it from its details.
 */
export type TaskToMake = SaidTask & { /** Where this one came from, when they don't all come from one place. */ from?: TaskFrom };
export interface MadeTasks {
  list: string;
  added: TaskToMake[];
  /** Why some or all were not added; null when all were. */
  problem: string | null;
  /** What was done, in one line: "Added to Inbox, due Tuesday", "3 tasks added to Inbox". */
  words: string;
  /** Takes out those still there and still open. False when one could not be. */
  undo: () => Promise<boolean>;
}

/** "due tomorrow at 3:00 PM", as the line that says a task was added has it, so a day read wrong is seen at once. */
export function dueWords(task: Pick<SaidTask, 'due' | 'time'>, now: Date = new Date()): string {
  if (!task.due) return '';
  const day = dueLabel(task.due, now).text.replace(/^(?:Today|Tomorrow|Yesterday)$/, (w) => w.toLowerCase());
  return `due ${day}${task.time ? ` at ${timeWords(task.time, now)}` : ''}`;
}

/** The list of the space that holds what a task is made from; null when none does. The window knows the spaces (App.tsx). */
type PlaceOf = (from: TaskFrom) => string | null;
let placeOf: PlaceOf = () => null;
export const setTaskPlace = (of: PlaceOf): void => { placeOf = of; };

/** Into `list`, else into the list of the space that holds what they are made from, else into Inbox. */
export async function makeTasks(said: readonly TaskToMake[], options: { list?: string; from?: TaskFrom; /** What those with no other day are planned for. */ when?: string; heading?: TaskAt } = {}): Promise<MadeTasks> {
  const api = window.mobius.tasks;
  const source = options.from ?? said[0]?.from;
  const list = options.list ?? (source && placeOf(source)) ?? DEFAULT_LIST_NAME;
  const added: TaskToMake[] = [];
  let problem: string | null = said.length ? null : 'There are no words to make a task of.';
  for (const task of said) {
    const from = task.from ?? options.from;
    const when = options.when && (!task.due || task.due === options.when) ? options.when : undefined;
    const more = { ...(task.time ? { time: task.time } : {}), ...(task.repeat ? { repeat: task.repeat } : {}), ...(when ? { when } : {}), ...(options.heading ? { heading: options.heading } : {}), ...(from ? { from } : {}) };
    const got = await api?.add(list, task.text, task.due, more).catch(() => undefined);
    // One that failed says why, and the rest are left: they would most likely fail the same way.
    if (!got || isNotesFailure(got)) { problem = got?.message ? `Not added: ${got.message}` : 'The task could not be added.'; break; }
    added.push(task);
  }
  const due = added.length === 1 ? dueWords(added[0]!) : '';
  const words = added.length === 0 ? problem!
    : problem ? `${added.length} of ${said.length} tasks added to ${list}`
      : added.length === 1 ? `Added to ${list}${due && `, ${due}`}` : `${added.length} tasks added to ${list}`;
  const undo = async () => {
    const now = await api?.read(list).catch(() => undefined);
    if (!api || !now || isNotesFailure(now)) return false;
    let all = true;
    for (const task of addedIn(now.tasks, added)) {
      const gone = await api.remove(list, task.line, task.text).catch(() => undefined);
      if (!gone || isNotesFailure(gone)) all = false;
    }
    return all;
  };
  return { list, added, problem, words, undo };
}

/** What a menu or a button that makes them says. */
export const tasksLabel = (n: number): string => (n === 1 ? 'Make a task' : `Make ${n} tasks`);

export const TASKS_MADE = 'mobius-tasks-made';
/** Says what was made at the foot of the window, with Undo for all of it (MadeTasksToast.tsx). */
export const offerUndo = (made: MadeTasks): void => { window.dispatchEvent(new CustomEvent<MadeTasks>(TASKS_MADE, { detail: made })); };
