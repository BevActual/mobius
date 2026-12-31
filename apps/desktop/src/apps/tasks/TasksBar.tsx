import { BAR_ICONS as I, barIcon, OneBarTools, OverMenu, Segmented, useNoSide, useOneBarShell, type BarTool, type MenuEntry, type ToolList } from '../../ui';

/**
 * Tasks' tools in the one-row bar (docs/design/guide.md, The top bar): adding first, then what can be done with the
 * task that is open or the ones chosen. Which tasks show, their order and a new heading stand beside the list's name
 * (`TasksOver`), because they are about the list. Tasks.tsx gives it what each tool does.
 */
const ICONS = {
  heading: barIcon('M4 5v10M12 5v10M4 10h8M15 9.500h2.500M16.200 8.300v2.400'),
  date: barIcon('M3.500 8h13M7 3.500v2.500M13 3.500v2.500', <rect x="3.5" y="4.5" width="13" height="11.5" rx="1.5" />),
};

/** What the tools act on: the one task that is open, or every task chosen. */
export interface TasksPicked {
  count: number;
  /** Several were chosen, so a note says how many and Clear lets them go. */
  many: boolean;
  done: boolean;
  flagged: boolean;
  when: string | null;
  onDone: () => void;
  onWhen: (when: string | null) => void;
  onFlag: () => void;
  onMove: (list: string) => void;
  onDelete: () => void;
  onClear: () => void;
}

/** How the list shows, beside its name: Show, Sort, and a heading where the list can have one. */
export interface TasksLook {
  /** Null outside a list: a heading belongs to one. */
  onHeading: (() => void) | null;
  filter: readonly MenuEntry[];
  /** The filter's name while only some tasks show. */
  filtered: string | null;
  sort: readonly MenuEntry[];
  sorted: string | null;
  /** A list is shown as a list or as a timeline; null for a view across lists. */
  as: { now: ListAs; set: (as: ListAs) => void } | null;
}
export type ListAs = 'list' | 'timeline';

/** List or Timeline, beside a list's name in either bar. */
export function TasksAs({ as }: Pick<TasksLook, 'as'>) {
  return as && <Segmented className="tasks-as" label="Show the list as" value={as.now} onChange={as.set} choices={[{ value: 'list', label: 'List' }, { value: 'timeline', label: 'Timeline' }]} />;
}

export function TasksOver({ onHeading, filter, filtered, sort, sorted, as }: TasksLook) {
  return (
    <span className="tasks-over">
      <TasksAs as={as} />
      {onHeading && <button type="button" className="over-menu" aria-label="New heading" title="New heading: a section in this list" onClick={onHeading}>Heading</button>}
      <OverMenu label="Show which tasks" name={`Show: ${filtered ?? 'All tasks'}`} now={filtered ?? 'All tasks'} on={filtered !== null} entries={filter} />
      <OverMenu label="Sort by" name={`Sort by: ${sorted ?? 'Manual'}`} now={sorted ? `By ${sorted.toLowerCase()}` : 'Sort'} on={sorted !== null} entries={sort} />
    </span>
  );
}

export function TasksBar({ onAdd, look: { onHeading, filter, sort }, looks, days, lists, picked }: {
  onAdd: () => void;
  look: TasksLook;
  /** The page can show some tasks only, or in another order. */
  looks: boolean;
  /** The days a task can be put on; null is Anytime. */
  days: readonly { label: string; day: string | null }[];
  /** The lists a task can go to. */
  lists: readonly string[];
  picked: TasksPicked | null;
}) {
  const add: BarTool = { label: 'Add', name: 'Add a task', title: 'Add a task (N)', icon: barIcon('M10 4.500v11M4.500 10h11'), run: onAdd };
  const head: MenuEntry[] = onHeading ? [{ label: 'New heading', icon: ICONS.heading, run: onHeading }] : [];
  const tools: ToolList[] = [
    { label: 'List', entries: [{ label: 'New task', keys: 'N', run: onAdd }] },
    { label: 'Show', entries: [...filter] }, { label: 'Sort by', entries: [...sort] },
  ];
  // With no side bar (docs/design/desk.md): a task is added at the foot of the page, the lists and the search are under
  // the name, how the page shows is there as well, and the chosen task's own tools are in its details beside it.
  const noSide = useNoSide();
  const shell = useOneBarShell();
  const find: BarTool[] = noSide && shell.panels ? [{ label: 'Search', name: 'Search tasks', title: 'Search tasks', icon: I.find, run: () => shell.panels?.toggle('list') }] : [];
  const apart = (entries: readonly MenuEntry[], what: string) => entries.map((e, i) => ({ ...e, label: `${what}: ${e.label}`, separated: i === 0 }));
  const name = noSide && looks ? [...head, ...apart(filter, 'Show'), ...apart(sort, 'Sort by')] : head;
  if (!picked) return <OneBarTools app="tasks" {...(noSide ? {} : { first: add })} groups={[find]} name={name} tools={tools} />;

  const them = picked.many ? 'them' : 'it';
  const act: BarTool[] = [
    { label: 'Done', name: picked.done ? 'Mark not done' : picked.many ? 'Mark them done' : 'Mark done', title: picked.done ? `Put ${them} back on the list` : `Tick ${them} off`, icon: I.tick, pressed: picked.done, run: picked.onDone },
    { label: 'Date', name: 'Date: choose when', title: `Choose when to do ${them}`, icon: ICONS.date, pressed: picked.when !== null, menu: days.map((d) => ({ label: d.label, checked: !picked.many && picked.when === d.day, run: () => picked.onWhen(d.day) })) },
    { label: 'Flag', title: `Flag ${them}`, icon: I.flag, pressed: picked.flagged, run: picked.onFlag },
  ];
  const place: BarTool[] = [
    ...(lists.length ? [{ label: 'Move', name: 'Move to a list', title: `Move ${them} to another list`, icon: I.move, menu: lists.map((l) => ({ label: l, run: () => picked.onMove(l) })) }] : []),
    { label: 'Delete', name: picked.many ? `Delete ${picked.count} tasks` : 'Delete the task', title: `Delete ${them}`, icon: I.trash, run: picked.onDelete },
  ];
  const clear: BarTool[] = picked.many ? [{ label: 'Clear', name: 'Clear: choose none', title: 'Choose none (Esc)', icon: I.cross, run: picked.onClear }] : [];
  const entry = (t: BarTool): MenuEntry[] => t.run ? [{ label: t.name ?? t.label, icon: t.icon, run: t.run }] : (t.menu ?? []).map((e) => ({ ...e, label: `${t.label}: ${e.label}` }));
  return <OneBarTools app="tasks" {...(noSide ? {} : { first: add })} {...(picked.many ? { note: `${picked.count} chosen` } : {})} groups={noSide && !picked.many ? [find] : [act, place, clear]} name={name}
    tools={[{ label: picked.many ? `${picked.count} chosen` : 'Task', entries: [...act, ...place].flatMap(entry) }, ...tools]} />;
}
