import type { ReactNode } from 'react';
import { BAR_ICONS as I, barIcon, OneBarTools, type BarTool, type MenuEntry, type ToolList } from '../../ui';

/**
 * Calendar's tools in the one-row bar (docs/design/guide.md, The top bar): adding first, then what can be done with the
 * event picked out, joining its call first. Where you are in time and the views stand over the calendar
 * itself (`CalendarOver`).
 */
const ICONS = {
  add: barIcon('M10 4.500v11M4.500 10h11'),
  details: barIcon('M10 9v4.500M10 6.500v.1', <circle cx="10" cy="10" r="6.5" />),
  record: barIcon('', <><circle cx="10" cy="10" r="6.5" /><circle cx="10" cy="10" r="2.5" /></>),
};

export interface EventPicked {
  /** Someone else's event, or a read-only calendar's: it can be looked at and copied. */
  readOnly: boolean;
  onOpen: () => void;
  onDuplicate: () => void;
  /** Into another app. */
  onUse: () => void;
  /** The other calendars it can go to. */
  calendars: readonly string[];
  onMove: (calendar: string) => void;
  onRecord: (() => void) | null;
  onDelete: () => void;
  /** Its team call and the room's name, when it has one. */
  call: { room: string; run: () => void } | null;
}

export function CalendarBar({ onAdd, onAddDetails, picked, atFoot = false }: { /** Adding is at the foot, and what is done to an event stands beside it: the bar has neither, and Ctrl+K has both. */ atFoot?: boolean; /** In words. */ onAdd: () => void; onAddDetails: () => void; picked: EventPicked | null }) {
  const add: BarTool = { label: 'Add', name: 'Add an event', title: 'Add an event (Q): say it in words', icon: ICONS.add, run: onAdd };
  const act: BarTool[] = picked ? [
    picked.readOnly ? { label: 'Details', title: 'Open the event (Enter)', icon: ICONS.details, run: picked.onOpen } : { label: 'Edit', title: 'Open the event (Enter)', icon: I.rename, run: picked.onOpen },
    { label: 'Duplicate', title: 'Duplicate the event (Ctrl+D)', icon: I.duplicate, run: picked.onDuplicate },
    ...(picked.calendars.length ? [{ label: 'Move', name: 'Move to a calendar', title: 'Move it to another calendar', icon: I.move, menu: picked.calendars.map((c) => ({ label: c, run: () => picked.onMove(c) })) }] : []),
    ...(picked.onRecord ? [{ label: 'Record', name: 'Record meeting', title: 'A note for this meeting, listening', icon: ICONS.record, run: picked.onRecord }] : []),
    ...(picked.readOnly ? [] : [{ label: 'Delete', name: 'Delete the event', title: 'Delete the event (Delete)', icon: I.trash, run: picked.onDelete }]),
  ] : [];
  const entry = (t: BarTool): MenuEntry[] => t.run ? [{ label: t.name ?? t.label, icon: t.icon, run: t.run }] : (t.menu ?? []).map((e) => ({ ...e, label: `Move to ${e.label}` }));
  const join: BarTool[] = picked?.call ? [{ label: 'Join', name: 'Join call', title: `Join the team call in ${picked.call.room}`, icon: I.call, run: picked.call.run }] : [];
  const tools: ToolList[] = [
    ...(picked ? [{ label: 'Event', entries: [...[...join, ...act].flatMap(entry), { label: 'Use in…', run: picked.onUse }] }] : []),
    { label: 'Calendar', entries: [{ label: 'New event', icon: ICONS.add, keys: 'Ctrl+N', run: onAddDetails }, { label: 'Quick event…', keys: 'Q', run: onAdd }] },
  ];
  return <OneBarTools app="calendar" first={atFoot ? undefined : add} groups={atFoot ? [] : [join, act]} tools={tools} />;
}

/** Over the calendar: moving through time on the left, how it shows on the right. */
export function CalendarOver({ children }: { children: ReactNode }) {
  return <div className="cal-over" role="group" aria-label="Calendar view">{children}</div>;
}
