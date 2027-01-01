import { showPiece } from '../../common/between/pieces';
import { DAY_ALERTS, TIMED_ALERTS, alertLabel } from './calendar-alerts';
import { BIRTHDAYS } from './birthday-events';
import { Fragment, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type KeyboardEvent as ReactKeyboard, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { CalendarDraft, CalendarEvent, CalendarMeeting, CalendarPerson, CalendarSuggestion, CalendarWith, RepeatScope } from '@mobius/shared';
import { meetingKey, meetingOfKey, roomLabel, roomName, teamCallChoices, useTeamRooms, type TeamRoom } from './calendar-meeting';
import { isNotesFailure } from '@mobius/shared';
import { onCommand } from '../../common/basics/commands';
import { GROW_MS, growFrom } from '../../common/basics/motion';
import { slideIn } from '../../common/basics/app-motion';
import { formatWith } from '../../common/time/dates';
import { settleBy, settleGone } from '../../common/pages/settle';
import { ContactPanel, useAddressSuggestions } from '../../common/people/ContactPanel';
import { addDays, allDayOn, calendarPrefs, eventLengthMs, zoneHours, zoneShort, isoWeek, weekColumns, atMinutes, calendarColor, PALETTE, PALETTE_NAMES, setCalendarColor, calendarGlance, clock, hourLabel, daysFor, draftEnd, dragged, eventsOn, endAfterStart, isoDay, isoTime, keyOf, localDate, meetingLink, movedByDays, placeDay, repeatLabel, REPEAT_OPTIONS, SCOPE_CHOICES, scoped, sameDay, searchEvents, answerWord, answeredAs, GOING, myInvite, inviteText, parseInvitees, sameInvitees, snapMinutes, step, suggestedId, type CalendarMode } from '../../common/time/calendar-view';
import { DEFAULT_LIST_NAME, planDay } from '../../common/time/tasks-view';
import { marksOf } from '../../common/time/task-days';
import { sameThing, tasksOn, type DayTask } from './calendar-tasks';
import type { CalendarState, DueTask } from './useCalendar';
import { landing, newIn, useArrivals } from '../../common/basics/arrive';
import './calendar.css';
import { AppGlance, useGlanceSlot } from '../../common/basics/PanelSlots';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { CalendarRepeatDialog } from './CalendarRepeatDialog';
import { CalendarViewDialog } from './CalendarViewDialog';
import { CalendarPrint } from './CalendarPrint';
import { isRule, ruleWords } from '../../common/time/calendar-rule';
import { saveTypedOnHandBack } from '../../common/basics/saveBeforeQuit';

/** The Repeat menu's last choice: opens the custom repeat sheet. */
const CUSTOM_REPEAT = '__custom';

/** The calendar as this app shows it: a way of the space being tried lies over the real events. */
const shownCalendar = () => window.mobius.calendar?.shown ?? window.mobius.calendar;

/** Calendar's Glance (Instrument, "The Mobius panel: slots"): the rest of today, whatever day the grid shows. It reads
 * today's events itself, again when the calendar changes and each minute, and leaves out hidden calendars. */
export function CalendarGlance({ calendar }: { calendar: CalendarState }) {
  const slot = useGlanceSlot();
  const [today, setToday] = useState<CalendarEvent[]>([]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(t); }, []);
  const day = isoDay(now);
  useEffect(() => {
    let live = true;
    void shownCalendar()?.events(day, day).then((got) => { if (live && !isNotesFailure(got)) setToday(got); });
    return () => { live = false; };
  }, [day, calendar.events]);
  if (!slot) return null;
  const shown = today.filter((e) => !calendar.hidden.has(e.calendar));
  return <AppGlance slot={slot} title="Rest of today" facts={calendarGlance(shown, now)} />;
}
import { ChangeBar, ReviewActions, WhyThis } from '../../review/ReviewBar';
import { useCalendarReview, type CalendarReview } from './useCalendarReview';
import type { Start } from '../../common/library/SideNew';
import { CalendarBar, CalendarOver } from './CalendarBar';
import { CalendarFoot } from './CalendarFoot';
import { readEvent } from '../../common/time/said-event';
import { QuickEvent } from './QuickEvent';
import { allDayLanes, dayAndNext, dayShares, freeTime, type Lane } from './calendar-desk';
import { Face } from '../../common/people/Face';
import { ContextMenu, type ContextMenuItem } from '../../common/basics/ContextMenu';
import { useUndoKeys } from '../../common/basics/undo-keys';
import { useWideWindow } from '../../common/basics/wide-window';
import { onPrintKey } from '../../ui/find-box';
import { AppSidebar, Button, Confirm, DateField, Dialog, Menu, PanelTab, PointMenu, Select, useShowPanelTab, SidebarRow, SidebarSearch, SidebarSection, Switch, TimeField, ToolbarControls, ONE_BAR, UndoToast, useNoSide, useOneBar, useToolbarTabs, ViewSwitch, ToolbarUndoFrom } from '../../ui';
import { GoesWith } from '../../common/between/GoesWith';
import { taskId } from '../../common/between/goes-with';
import { useIn } from '../../common/between/handing';
import { useHanded } from '../../common/between/useHanded';
import { dayOf, eventOf, eventParcel } from './handed-event';
import { guestsOf, prepareWords, type EventFor } from '../../common/time/calendar-view';
import { EventCard, type EventField } from './EventCard';
import type { HubTarget } from '../../common/work/search-hub';
import { isMeeting } from '../../common/time/meeting-start';
import { NewTeamCalendar, teamCalendarFolder, teamCalendarNote, useTeamCalendars } from './calendar-team';
import { useFolderSharing } from '../../common/people/folder-sharing';
import { FindTime, busyNames, teamInvited, useBusy, useTeamPeople } from './calendar-busy';

/** An hour's height: 64 in the comfortable density (a working day shows whole), 48 in the compact one. */
const hourPx = () => (document.documentElement.dataset.density === 'compact' ? 48 : 64);
/** The hour's height, drawn again when the density changes in Settings › Appearance. */
function useHourPx(): number {
  const [px, setPx] = useState(hourPx);
  useEffect(() => {
    const watch = new MutationObserver(() => setPx(hourPx()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-density'] });
    return () => watch.disconnect();
  }, []);
  return px;
}
/** The hours' margin: wide enough for "10:20 AM" on the 12-hour clock. */
const GUTTER = 68;
/** Room for a second time zone's hours, left of this computer's, as Google and Outlook draw it. */
const ZONE_GUTTER = 60;
/** A week's number, ISO style, read from its Monday so a week starting Sunday or Saturday keeps the number of most of its days. */
const weekNo = (from: Date) => isoWeek(addDays(from, (8 - from.getDay()) % 7));
/** How many events and tasks a month cell lists before "more". */
const CELL_ROWS = 4;
/** How many all-day events and tasks a day shows above the hours before "+N more". */
const ALL_DAY_ROWS = 3;
const MODES: { id: CalendarMode; name: string; keys: string }[] = [{ id: 'day', name: 'Day', keys: 'D' }, { id: 'week', name: 'Week', keys: 'W' }, { id: 'month', name: 'Month', keys: 'M' }, { id: 'year', name: 'Year', keys: 'Y' }, { id: 'agenda', name: 'Agenda', keys: 'A' }];

/** A calendar in the sidebar: a checkbox in its colour, its name; pressed, it is hidden from the grid and pressed again, shown. */
function CalendarRow({ calendar, name, proposed = false, onMenu, note, shared = false, room = false }: { calendar: CalendarState; /** A room the team books: a small Room mark. */ room?: boolean; name: string; proposed?: boolean; /** A team calendar: who shared it, or what the person may do, before the show/hide words. */ note?: string; /** Kept in a folder shared through the team (a mark beside its name). */ shared?: boolean; /** A calendar of the person's own: its menu (Rename, Delete), at a place. */ onMenu?: (x: number, y: number) => void }) {
  const shown = !calendar.hidden.has(name);
  return (
    <li className="calendar-row-item">
      <button type="button" className="list-row calendar-row" aria-pressed={shown} data-proposed={proposed || undefined} title={`${note ? `${note}. ` : ''}${shown ? 'Shown in the calendar. Press to hide it.' : 'Hidden. Press to show it.'}`} onClick={() => calendar.toggle(name)}
        {...(onMenu ? {
          onContextMenu: (e) => { e.preventDefault(); onMenu(e.clientX, e.clientY); },
          onKeyDown: (e) => { if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); const r = e.currentTarget.getBoundingClientRect(); onMenu(r.left + 24, r.bottom); } },
        } : {})}>
        <span className="cal-dot" aria-hidden="true" style={{ ['--swatch' as string]: calendarColor(calendar.calendars, name) }}><svg viewBox="0 0 12 12"><path d="m2.8 6.2 2.1 2.1 4.3-4.6" /></svg></span>
        <span className="ui-side-name">{name}</span>
        {room && <span className="cal-room-mark">Room</span>}
        {shared && <svg className="cal-shared" viewBox="0 0 20 20" role="img" aria-label="Shared with your team"><circle cx="7.5" cy="8" r="2.5" /><circle cx="13.5" cy="8.5" r="2" /><path d="M3 15.5c.6-2.4 2.4-3.6 4.5-3.6s3.9 1.2 4.5 3.6M12.5 12.2c2.1-.3 3.8.8 4.5 3.3" /></svg>}
        {calendar.readOnly(name) && <svg className="cal-lock" viewBox="0 0 20 20" role="img" aria-label="Read only"><rect x="5" y="9" width="10" height="8" rx="1.5" /><path d="M7.5 9V7a2.5 2.5 0 0 1 5 0v2" /></svg>}
      </button>
      {onMenu && (
        <button type="button" className="strip-btn cal-row-more" aria-label={`Calendar options for ${name}`} title="Calendar options" aria-haspopup="menu"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onMenu(r.left, r.bottom); }}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h.01M10 10h.01M15 10h.01" /></svg>
        </button>
      )}
    </li>
  );
}

/**
 * The calendars as plain rows, each with its colour (pressed, a calendar hides), grouped by where they are kept; then
 * From Mobius, with the events Mobius suggested or added that wait for the person. Accounts are added in Settings.
 */
export function CalendarSidebar({ calendar, pin, changed, review = null }: { calendar: CalendarState; pin?: ReactNode; /** Calendars Mobius's last turn changed, waiting to be kept. */ changed?: ReadonlySet<string>; review?: CalendarReview | null; onNew?: () => void; starts?: readonly Start[]; onStart?: (prompt: string) => void }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => onCommand('new-calendar', () => setNaming(true)), []);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await calendar.createCalendar(name.trim() || 'Calendar')) { setNaming(false); setName(''); }
  };
  // Team calendars (calendar-team.tsx): their own section, with sharing from their menu; never in My calendars.
  const team = useTeamCalendars(calendar.calendars.join('\n'));
  const teamOf = (c: string) => team.list?.find((t) => t.name === c) ?? null;
  const sharing = useFolderSharing();
  const [makingTeam, setMakingTeam] = useState(false);
  const [leaving, setLeaving] = useState<{ id: string; name: string } | null>(null);
  const leave = async () => {
    const was = leaving;
    setLeaving(null);
    const api = window.mobius.serverSync;
    if (!was || !api) return;
    const got = await api.leave(was.id).catch((err: unknown) => ({ ok: false as const, message: String(err) }));
    setTold('ok' in got && got.ok ? `Left “${was.name}”` : `Couldn’t leave “${was.name}”: ${'message' in got ? got.message : ''}`);
    team.reload();
    void calendar.refresh();
  };
  const local = (calendar.sources.length > 0 ? calendar.sources.filter((s) => s.account === null).map((s) => s.name) : calendar.calendars).filter((c) => !teamOf(c));
  // A calendar of the person's own has a menu: Rename in place, and Delete, which asks nothing as Undo brings it back.
  const [menu, setMenu] = useState<{ x: number; y: number; name: string } | null>(null);
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null);
  const [gone, setGone] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => { if (!gone) return undefined; const t = window.setTimeout(() => setGone(null), 10_000); return () => window.clearTimeout(t); }, [gone]);
  // Import and export as .ics files, as every calendar app does: a file's events into one of the person's own
  // calendars, and a calendar saved whole into Exports in Files. What happened shows in a line at the foot.
  const [told, setTold] = useState<string | null>(null);
  useEffect(() => { if (!told) return undefined; const t = window.setTimeout(() => setTold(null), 8_000); return () => window.clearTimeout(t); }, [told]);
  const picker = useRef<HTMLInputElement>(null);
  const importInto = useRef('Calendar');
  const chooseFile = (into: string) => { importInto.current = into; picker.current?.click(); };
  useEffect(() => onCommand('calendar-import', () => chooseFile(local.find((c) => !calendar.hidden.has(c)) ?? 'Calendar')));
  const importFile = async (file: File) => {
    const into = importInto.current;
    const done = await calendar.importIcs(into, await file.text());
    if (!done) return;
    const n = (k: number) => (k === 1 ? '1 event' : `${k} events`);
    setTold(done.updated > 0 ? `Imported ${n(done.added)} into “${into}”, and updated ${n(done.updated)} it already had` : `Imported ${n(done.added)} into “${into}”`);
  };
  const exportCalendar = async (name: string) => {
    const got = await calendar.exportIcs(name);
    if (!got) return;
    if (got.path) { setTold(`Saved “${name}” to Files, ${got.path.replace('/', ' › ')}`); return; }
    const url = URL.createObjectURL(new Blob([got.text], { type: 'text/calendar' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.ics` });
    document.body.append(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setTold(`Downloaded ${name}.ics`);
  };
  const rename = async (event: FormEvent) => {
    event.preventDefault();
    if (!renaming) return;
    const to = renaming.to.trim();
    if (!to || to === renaming.from || (await calendar.renameCalendar(renaming.from, to))) setRenaming(null);
  };
  const remove = async (c: string) => {
    const done = await calendar.deleteCalendar(c);
    if (done) setGone({ id: done.id, text: done.events > 0 ? `Deleted “${c}” and ${done.events === 1 ? '1 event' : `${done.events} events`}` : `Deleted “${c}”` });
  };
  const row = (c: string) => renaming?.from === c ? (
    <li key={c} className="notes-rename">
      <form className="notes-name" onSubmit={(e) => void rename(e)}>
        <input autoFocus aria-label={`New name for ${c}`} value={renaming.to} maxLength={80} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setRenaming({ from: c, to: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} />
        <button type="submit" className="btn">Rename</button>
      </form>
    </li>
  ) : <CalendarRow key={c} calendar={calendar} name={c} proposed={changed?.has(c) ?? false} onMenu={(x: number, y: number) => setMenu({ x, y, name: c })} />;
  // What waits for the person: events Mobius suggested without asking, and those its last turn added or changed.
  const { changed: added } = useCalendarReview(review, calendar.events);
  const waiting = [...calendar.suggestions, ...added].sort((a, b) => a.start.localeCompare(b.start));
  return (
    <AppSidebar label="Calendars">
      <SidebarSearch label="Search events" value={query} onChange={setQuery} />
      {query.trim() ? <EventSearch calendar={calendar} query={query} /> : (
        <div className="calendar-groups">
          <MiniMonth calendar={calendar} />
          <SidebarSection title="My calendars" action={<>{pin}<button type="button" className="strip-btn" aria-label="New calendar" title="New calendar" onClick={() => setNaming(true)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg></button></>}>
            {local.map(row)}
            {window.mobius.tasks && (
              <li>
                <button type="button" className="list-row calendar-row" aria-pressed={calendar.showTasks} title={calendar.showTasks ? 'Tasks show on the day they are planned for and the day they are due. Press to hide them.' : 'Hidden. Press to show tasks on their days.'} onClick={calendar.toggleTasks}>
                  <span className="cal-dot" data-tasks aria-hidden="true"><svg viewBox="0 0 12 12"><path d="m2.8 6.2 2.1 2.1 4.3-4.6" /></svg></span>
                  <span className="ui-side-name">Tasks</span>
                </button>
              </li>
            )}
            {calendar.hasBirthdays && <CalendarRow calendar={calendar} name={BIRTHDAYS} onMenu={(x, y) => setMenu({ x, y, name: BIRTHDAYS })} />}
          </SidebarSection>
          {naming && (
            <form className="notes-name" onSubmit={(e) => void submit(e)}>
              <input autoFocus aria-label="Calendar name" placeholder="Calendar name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(false); }} />
              <button type="submit" className="btn primary">Create</button>
            </form>
          )}
          {team.list && (
            <SidebarSection title="Team calendars" action={<button type="button" className="strip-btn" aria-label="New team calendar" title="New team calendar" onClick={() => setMakingTeam(true)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg></button>}>
              {team.list.length === 0 && <li className="side-empty">None yet. One you make here can be shared with people or groups in your team.</li>}
              {team.list.map((t) => (
                <Fragment key={t.id}>
                  <CalendarRow calendar={calendar} name={t.name} shared room={t.room === true} note={teamCalendarNote(t)} proposed={changed?.has(t.name) ?? false} onMenu={(x: number, y: number) => setMenu({ x, y, name: t.name })} />
                  {t.error && <li className="calendar-account-problem" role="alert">{t.error}</li>}
                </Fragment>
              ))}
            </SidebarSection>
          )}
          {calendar.accounts.map((a) => (
            <SidebarSection key={a.id} title={a.name} action={
              <button type="button" className="strip-btn" aria-label={`Refresh ${a.name}`} title={`Refresh ${a.name}`} disabled={calendar.syncing} onClick={() => void calendar.sync(a.id)}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16 10a6 6 0 1 1-1.8-4.3M16 3v4h-4" /></svg>
              </button>
            }>
              {a.problem && <li className="calendar-account-problem" role="alert">{a.problem}</li>}
              {calendar.sources.filter((s) => s.account === a.name).map((s) => row(s.name))}
            </SidebarSection>
          ))}
          <SidebarSection title="From Mobius">
            <SidebarRow icon={<span className="cal-from-mobius"><MobiusMark size={16} /></span>} label="Suggested events" {...(waiting.length > 0 ? { count: waiting.length } : {})}
              title={waiting.length > 0 ? `${waiting.length} to review. Go to the first one` : 'Nothing from Mobius waits for you'}
              onSelect={() => { const first = waiting[0]; if (first) calendar.setAnchor(localDate(first.start)); }} />
          </SidebarSection>
        </div>
      )}
      {/* Every calendar's colour can be chosen (kept on this computer); one of the person's own can also be renamed or deleted. */}
      {menu && createPortal(<PointMenu key={menu.name} x={menu.x} y={menu.y} label={menu.name} onClose={() => setMenu(null)} entries={[
        ...PALETTE.map((hex, i) => ({ label: PALETTE_NAMES[i]!, checked: calendarColor(calendar.calendars, menu.name) === hex,
          icon: <span className="cal-swatch" aria-hidden="true" style={{ ['--swatch' as string]: hex }} />, run: () => { setCalendarColor(menu.name, hex); setMenu(null); } })),
        ...(menu.name === BIRTHDAYS ? DAY_ALERTS.map((a, i) => ({ label: a.value === null ? 'No reminder' : `Remind me ${a.label.charAt(0).toLowerCase()}${a.label.slice(1)}`, separated: i === 0, checked: calendar.birthdayAlert === a.value, run: () => { calendar.chooseBirthdayAlert(a.value); setMenu(null); } })) : []),
        ...(teamOf(menu.name) ? [
          ...sharing.entries(teamCalendarFolder(menu.name)),
          ...(teamOf(menu.name)!.role !== 'owner' ? [{ label: 'Leave calendar…', separated: true, run: () => { const t = teamOf(menu.name)!; setMenu(null); setLeaving({ id: t.id, name: t.name }); } }] : []),
        ] : []),
        ...(calendar.ownCalendar(menu.name) && !teamOf(menu.name) ? [
          { label: 'Rename', separated: true, run: () => setRenaming({ from: menu.name, to: menu.name }) },
          { label: 'Delete calendar', danger: true, run: () => void remove(menu.name) },
        ] : []),
        ...(local.includes(menu.name) ? [{ label: 'Import .ics file…', separated: true, run: () => { setMenu(null); chooseFile(menu.name); } }] : []),
        ...(menu.name === BIRTHDAYS ? [] : [{ label: 'Export as .ics file', separated: !local.includes(menu.name), run: () => { setMenu(null); void exportCalendar(menu.name); } }]),
      ]} />, document.body)}
      <input ref={picker} type="file" accept=".ics,text/calendar" hidden aria-label="Calendar file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
      {told && !gone && <UndoToast text={told} onDismiss={() => setTold(null)} />}
      {sharing.dialogs}
      {sharing.problem && <UndoToast text={sharing.problem} onDismiss={sharing.clearProblem} />}
      {makingTeam && <NewTeamCalendar taken={calendar.calendars} onClose={() => setMakingTeam(false)} onMade={(made) => { setMakingTeam(false); team.reload(); void sharing.reload(); void calendar.refresh(); setTold(`Made “${made.name}”`); }} />}
      <Confirm open={!!leaving} title={`Leave “${leaving?.name ?? ''}”?`} description="It goes from this computer and your others. Someone in it can invite you again." action="Leave calendar" onConfirm={() => void leave()} onCancel={() => setLeaving(null)} />
      {gone && <UndoToast text={gone.text} onUndo={() => { const id = gone.id; setGone(null); void calendar.restoreCalendar(id); }} onDismiss={() => setGone(null)} />}
    </AppSidebar>
  );
}

/** What the sidebar's search found: each event once, with its day, soonest first. Picking one goes to its day. */
function EventSearch({ calendar, query }: { calendar: CalendarState; query: string }) {
  const [all, setAll] = useState<CalendarEvent[] | null>(null);
  // Read once per search, as far as the core answers (30 days back, a year ahead), so it finds what is not on screen.
  useEffect(() => {
    let live = true;
    const today = new Date();
    void shownCalendar()?.events(isoDay(addDays(today, -30)), isoDay(addDays(today, 365))).then((got) => { if (live) setAll(isNotesFailure(got) ? [] : got.filter((e) => !calendar.hidden.has(e.calendar))); });
    return () => { live = false; };
  }, [calendar.hidden]); // eslint-disable-line react-hooks/exhaustive-deps
  const found = all ? searchEvents(all, query, new Date()) : [];
  return (
    <div className="calendar-groups">
      <SidebarSection title="Events">
        {found.map((e) => (
          <SidebarRow key={e.id} label={e.title} title={`${formatWith(localDate(e.start), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${e.allDay ? '' : `, ${clock(e.start)}`}${e.location ? `\n${e.location}` : ''}`}
            icon={<span className="cal-hit-day" style={{ ['--event' as string]: calendarColor(calendar.calendars, e.calendar) }}>{formatWith(localDate(e.start), { day: 'numeric', month: 'short' })}</span>}
            onSelect={() => calendar.setAnchor(localDate(e.start))} />
        ))}
      </SidebarSection>
      {!all && <div className="cal-loading" role="status" aria-label="Searching events">{[0, 1, 2].map((i) => <span key={i} className="cal-loading-bar" />)}</div>}
      {all && found.length === 0 && <p className="calendar-side-note" role="status">No events match “{query.trim()}”.</p>}
    </div>
  );
}

/** What the editor opens with: an event to change, or the start (and, swept out, the end) of a new one. */
type Editing = ({ event: CalendarEvent } | { start: string; end?: string; allDay: boolean }) & {
  /** Whom a new event starts with invited ("Mei Tanaka <mei@...>"). */
  invite?: string;
  /** What a new event is called, word for word, when something else in Mobius named it ("Send the invoice", a task). */
  title?: string;
  /** What a new event goes with: the task its time is for. */
  goesWith?: CalendarWith[];
  /** What else words from another app said of it. */
  where?: string; notes?: string; repeat?: string;
  /** The day of the week they said is not that day's: what it is, to show. */
  odd?: string;
  /** What was already said in the quick event: the form's title reads the time and place out of it, as it does typed there. */
  said?: { title: string; into: string };
  /** Where it was opened from: the editor opens beside it, as Calendar's popover does. Without it, a sheet in the middle. */
  at?: DOMRect;
  /** Moved to the inspector's Event panel, for a longer edit: there it has room, and Save and Cancel. */
  docked?: boolean;
  /** Edit was pressed: its fields open at once, not the card to read. */
  edit?: boolean;
};
/** A new event's place on the grid while its editor is open, so the time it will take is drawn there. */
type Pending = { start: string; end: string; /** What it is called so far, when it is being said in the field at the foot. */ title?: string };
/** With the Desk on (docs/design/calendar.md): the wide today, its free time in words, and the field at the foot. */
const DeskLook = createContext(false);
/** A meeting's way in, where it has one: a link in its place or notes, or its team call. */
type JoinOf = (event: Shown) => (() => void) | null;
/** What a right-click opens: a menu of what can be done to an event or a stretch of time. */
type Menu = { x: number; y: number; label: string; items: ContextMenuItem[] };

/** An event on screen; a suggestion from Mobius carries what it suggests, and is drawn dashed until answered. */
type Shown = CalendarEvent & { suggestion?: CalendarSuggestion };

/** A suggestion placed like an event. Its all-day end is the last day; an event's is the day after. */
function asShown(s: CalendarSuggestion): Shown {
  const end = s.allDay ? isoDay(addDays(localDate(s.end), 1)) : s.end;
  return { id: suggestedId(s.id), calendar: s.calendar, title: s.title, start: s.start, end, allDay: s.allDay, location: s.location, notes: s.notes, repeats: false, suggestion: s };
}

/**
 * Everything to draw: the events, then Mobius's suggestions. A suggestion shows even when its calendar is hidden: it
 * waits for an answer, and the sidebar counts it, so a hidden one would be counted but nowhere to be found.
 */
const onScreen = (calendar: CalendarState): Shown[] => [...calendar.events, ...calendar.suggestions.map(asShown)];
/** Whether an event can be dragged: not a suggestion, and not from a calendar that can only be read. */
const movable = (calendar: CalendarState, e: Shown) => !e.suggestion && !e.readOnly && !calendar.readOnly(e.calendar);
/** A move to make: the event as it was, and where it goes, as the editor would send it. */
export type MoveEvent = (event: Shown, to: { start: string; end: string }) => Promise<unknown>;

/** The event being carried to another day in Month or the all-day row, and the day it was picked up from. */
let carrying: { event: Shown; from: Date } | null = null;

/** What the grids share with the page: the event picked out, and its right-click menu. */
type Picking = { selected: string | null; /** The person's own addresses, to know an invitation they turned down. */ me: readonly string[]; onMenu: (e: Shown, x: number, y: number) => void; /** Ids of events Mobius's last turn added or changed, drawn dashed until kept. */ proposed: ReadonlySet<string> };

function EventBlock({ calendar, event, style, onOpen, compact, from, onPointerDown, onResize, dragging, span, picking, faces, joins }: {
  /** Room for who is coming, on the wide today. */ faces?: boolean;
  /** Join stands on its right edge, so its words end before it. */ joins?: boolean;
  calendar: CalendarState; event: Shown; style?: React.CSSProperties; onOpen: (e: Shown, at?: DOMRect) => void; compact?: boolean; picking: Picking;
  /** Where this day falls in an event of several days, so the days join into one bar; `quiet` leaves its title to the first part. */
  span?: { from: boolean; to: boolean; quiet: boolean };
  /** The day it is drawn on, so it can be carried to another (Month and the all-day row). */
  from?: Date;
  onPointerDown?: (e: React.PointerEvent) => void; onResize?: (e: React.PointerEvent) => void; dragging?: boolean;
}) {
  const color = calendarColor(calendar.calendars, event.calendar);
  const when = event.allDay ? 'All day' : `${clock(event.start)}–${clock(event.end)}`;
  const carry = from !== undefined && movable(calendar, event);
  const desk = useContext(DeskLook);
  const coming = faces ? (event.attendees ?? []).map((p) => p.name || p.email) : [];
  const task = taskFor(calendar.due, event);
  // The hover tip goes once the event is opened, so it never sits over the editor, and comes back when the pointer next comes over it.
  const [tip, setTip] = useState(true);
  return (
    <button
      type="button"
      className="cal-event"
      data-suggested={event.suggestion ? true : undefined}
      data-suggestion={event.suggestion?.id}
      data-all-day={event.allDay || undefined}
      data-proposed={picking.proposed.has(event.id) || undefined}
      data-way={event.way || undefined}
      data-clash={event.clash !== undefined || undefined}
      data-compact={compact || undefined}
      data-tall={(!compact && typeof style?.height === 'number' && style.height >= 52) || undefined}
      data-span={span ? true : undefined}
      data-joins-before={(span && !span.from) || undefined}
      data-joins-after={(span && !span.to) || undefined}
      data-quiet={span?.quiet || undefined}
      data-dragging={dragging || undefined}
      data-key={keyOf(event)}
      data-selected={picking.selected === keyOf(event) || undefined}
      aria-current={picking.selected === keyOf(event) || undefined}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setTip(false); picking.onMenu(event, e.clientX, e.clientY); }}
      data-joins={joins || undefined}
      data-movable={(carry || onPointerDown !== undefined) || undefined}
      style={{ ...style, ['--event' as string]: color }}
      aria-label={`${event.suggestion ? 'Suggested: ' : picking.proposed.has(event.id) ? 'Added by Mobius: ' : ''}${event.way ? 'Different this way: ' : ''}${event.clash !== undefined ? 'Double-booked: ' : ''}${event.title}, ${when}${event.location ? `, ${event.location}` : ''}, ${event.calendar}${task ? `, also a task in ${task.list}` : ''}`}
      title={tip ? `${event.title}\n${when}${event.location ? `\n${event.location}` : ''}${event.repeats ? '\nRepeats' : ''}${task ? `\nAlso a task in ${task.list}` : ''}${event.way ? '\nDifferent this way' : ''}` : undefined}
      onPointerEnter={() => setTip(true)}
      draggable={carry || undefined}
      onDragStart={carry ? (e) => { carrying = { event, from: from! }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', event.title); } : undefined}
      onDragEnd={carry ? () => { carrying = null; } : undefined}
      onPointerDown={onPointerDown}
      onClick={(e) => { e.stopPropagation(); setTip(false); onOpen(event, e.currentTarget.getBoundingClientRect()); }}
    >
      <b>{task && <svg className="cal-from-tasks" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="m6.8 10.2 2.2 2.2 4.2-4.6" /></svg>}{event.title}</b>
      {!event.allDay && !compact && <span className="cal-event-when">{clock(event.start)}{event.location && !(joins && /^https?:\/\/\S+$/.test(event.location.trim())) && <Place text={event.location} between={desk ? ', ' : ' · '} />}</span>}
      {coming.length > 0 && <span className="cal-event-faces" aria-hidden="true">{coming.slice(0, 5).map((n) => <Face key={n} name={n} size={24} />)}{coming.length > 5 && <em>+{coming.length - 5}</em>}</span>}
      {event.repeats && !compact && <svg className="cal-repeat" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 9a5 5 0 0 1 9-3h-3M16 11a5 5 0 0 1-9 3h3" /></svg>}
      {onResize && <span className="cal-resize" aria-hidden="true" onPointerDown={onResize} />}
    </button>
  );
}

/**
 * An event's place after its time: its first word never breaks, so when even that does not fit beside the time the
 * place wraps onto a line that is clipped, and only the time shows, never "8:40 AM · D…".
 */
function Place({ text, between }: { text: string; /** What parts it from the time. */ between: string }) {
  const [first, ...rest] = text.split(' ');
  return <span className="cal-place"><span>{`${between}${first}`}</span>{rest.length > 0 && <span className="cal-place-rest">{` ${rest.join(' ')}`}</span>}</span>;
}

/** A small month at the top of the Calendars panel: the days on screen are marked, and a click goes to that day. */
export function MiniMonth({ calendar, today = new Date() }: { calendar: Pick<CalendarState, 'anchor' | 'setAnchor' | 'mode'>; today?: Date }) {
  const year = calendar.anchor.getFullYear();
  const month = calendar.anchor.getMonth();
  const [shown, setShown] = useState(() => new Date(year, month, 1));
  // It follows the calendar when the calendar moves to another month.
  useEffect(() => { setShown(new Date(year, month, 1)); }, [year, month]);
  const days = daysFor('month', shown, true);
  const onScreen = new Set(calendar.mode === 'day' || calendar.mode === 'week' ? daysFor(calendar.mode, calendar.anchor).map(isoDay) : []);
  const title = formatWith(shown, { month: 'long', year: 'numeric' });
  const move = (by: number) => setShown((d) => new Date(d.getFullYear(), d.getMonth() + by, 1));
  return (
    <div className="cal-mini" role="group" aria-label="Month">
      <div className="cal-mini-head">
        <strong aria-live="polite">{title}</strong>
        <button type="button" className="strip-btn" aria-label="Previous month" onClick={() => move(-1)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 5-5 5 5 5" /></svg></button>
        <button type="button" className="strip-btn" aria-label="Next month" onClick={() => move(1)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg></button>
      </div>
      <div className="cal-mini-grid">
        {days.slice(0, 7).map((d) => <span key={`h${d.getDay()}`} className="cal-mini-weekday" aria-hidden="true">{formatWith(d, { weekday: 'narrow' })}</span>)}
        {days.map((d) => {
          const iso = isoDay(d);
          return (
            <button key={iso} type="button" className="cal-mini-day"
              data-other={d.getMonth() !== shown.getMonth() || undefined}
              data-today={sameDay(d, today) || undefined}
              data-shown={onScreen.has(iso) || undefined}
              // Today is the date a reader is told is current; the chosen day is the one pressed.
              aria-current={sameDay(d, today) ? 'date' : undefined}
              aria-pressed={sameDay(d, calendar.anchor)}
              aria-label={formatWith(d, { weekday: 'long', day: 'numeric', month: 'long' })}
              onClick={() => calendar.setAnchor(d)}>
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The task under the pointer or the keyboard, so its other day lights up with it. */
const LitTask = createContext<{ lit: string | null; light: (task: string | null) => void }>({ lit: null, light: () => undefined });
function LightTasks({ children }: { children: ReactNode }) {
  const [lit, light] = useState<string | null>(null);
  const value = useMemo(() => ({ lit, light }), [lit]);
  return <LitTask.Provider value={value}>{children}</LitTask.Provider>;
}
/** A task on one of its days, ticked off here as in Tasks. With both days it is on each, and says "Due" on its deadline. */
function TaskChip({ calendar, item, style }: { calendar: CalendarState; item: DayTask; /** Placed at its hour in Day and Week. */ style?: React.CSSProperties }) {
  const { lit, light } = useContext(LitTask);
  const { task, list, end, other } = item;
  const at = end === 'due' && task.time ? clock(`${task.due}T${task.time}`) : null;
  const repeats = task.repeat ? ', repeats' : '';
  const key = `${list}:${task.line}`;
  const onDay = (d: string) => formatWith(localDate(d), { weekday: 'short', day: 'numeric', month: 'short' });
  const days = end === 'due' ? (other ? `Planned for ${onDay(other)}, due ${onDay(task.due!)}` : '') : other ? `Planned for ${onDay(planDay(task)!)}, due ${onDay(other)}` : 'Planned for this day';
  const tip = [`${task.text}${at ? ` · ${at}` : ''}`, days, list].filter(Boolean).join('\n');
  return (
    <label className="cal-task" data-done={task.done || undefined} data-timed={style ? true : undefined} data-lit={(other && lit === key) || undefined} style={style} title={tip}
      onPointerEnter={() => light(key)} onPointerLeave={() => light(null)} onFocus={() => light(key)} onBlur={() => light(null)}>
      <input type="checkbox" checked={task.done} aria-label={`${task.text}${at ? `, ${at}` : ''}, task in ${list}${repeats}${days ? `. ${days}` : ''}`} onChange={(e) => void calendar.tickTask(item.from, e.target.checked)} />
      <span>{end === 'due' && other && <i className="cal-task-due">Due </i>}{task.text}</span>
      {task.repeat && <svg className="cal-task-repeat" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 9a6 6 0 0 1 10.5-4M16 11a6 6 0 0 1-10.5 4M14.5 2v3h-3M5.5 18v-3h3" /></svg>}
    </label>
  );
}
/** The task in Tasks that is the same thing as an event: made for it (Set aside time), or the same words on one of its days. */
function taskFor(tasks: readonly DueTask[], event: Shown): DueTask | undefined {
  if (tasks.length === 0) return undefined;
  const first = isoDay(localDate(event.start));
  const last = event.allDay ? isoDay(addDays(localDate(event.end), -1)) : isoDay(localDate(event.end));
  return tasks.find((d) => sameThing(d, event) && marksOf(d.task).some((m) => m.day >= first && m.day <= last));
}

/** A task's due time in minutes from midnight, or null when it is due only on a day. */
const taskMinutes = (item: DayTask) => (item.end === 'due' && item.task.time && /^\d{2}:\d{2}$/.test(item.task.time) ? Number(item.task.time.slice(0, 2)) * 60 + Number(item.task.time.slice(3, 5)) : null);

/** A day's cell takes an event carried from another day; the cell shows it will. */
function useDrop(onMove: MoveEvent) {
  const [over, setOver] = useState<string | null>(null);
  return (day: Date) => ({
    'data-drop': over === isoDay(day) || undefined,
    onDragOver: (e: DragEvent) => { if (!carrying) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(isoDay(day)); },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      setOver(null);
      const c = carrying;
      carrying = null;
      if (!c) return;
      const by = Math.round((day.getTime() - c.from.getTime()) / 86_400_000);
      if (by !== 0) void onMove(c.event, movedByDays(c.event, by));
    },
  });
}

/** An event being moved or stretched by the pointer, or a new one being swept out on empty time. */
type Drag = { key: string; event: Shown; resize: boolean; x: number; y: number; day: number; byDays: number; byMinutes: number; moved: boolean; saving: boolean };
type Sweep = { day: number; column: HTMLElement; y: number; from: number; to: number; moved: boolean };

/** The box on screen of a stretch of time in a day's column, for an editor or menu to open beside. */
const slotRect = (column: HTMLElement, minutes: number, length: number) => {
  const r = column.getBoundingClientRect();
  const hour = hourPx();
  return new DOMRect(r.left, r.top + minutes / 60 * hour, r.width, length / 60 * hour);
};
/** Minutes into its day of a local time; an end on the next day (midnight) counts as the end of this one. */
const minutesIn = (text: string, from?: string) => {
  const t = localDate(text);
  const m = t.getHours() * 60 + t.getMinutes();
  return from && m === 0 && !sameDay(t, localDate(from)) ? 24 * 60 : m;
};

function TimeGrid({ calendar, days, onNew, onOpen, onMove, picking, pending, onSlotMenu, onEmpty, change = null, small = false, joinOf, reveal = null }: {
  /** A small window, with the Desk on. */
  small?: boolean;
  joinOf: JoinOf;
  /** An event just added in words, by its key: it is brought into view once it is there. */
  reveal?: string | null;
  calendar: CalendarState; days: Date[]; onNew: (e: Editing) => void; onOpen: (e: Shown, at?: DOMRect) => void; onMove: MoveEvent; picking: Picking;
  /** A new event whose editor is open, drawn where it will go. */
  pending: Pending | null;
  /** A right-click on empty time: the time there, or the day for the all-day row. */
  onSlotMenu: (at: { day: Date; minutes: number | null; rect: DOMRect }, x: number, y: number) => void;
  /** A press on empty time, which lets go of the event picked out. */
  onEmpty: () => void;
  /** Mobius's change waiting for an answer: its floating bar sits under that event. */
  change?: { id: string; bar: ReactNode } | null;
}) {
  const all = onScreen(calendar);
  const desk = useContext(DeskLook);
  const HOUR_PX = useHourPx();
  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(t); }, []);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const todayShown = days.some((d) => sameDay(d, now));
  // Opens on the working day, not at midnight, with half an hour above it so the first hour's label is clear of the
  // edge. On today, late in the day, it goes down only as far as keeps the current time two hours above the foot.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const morning = Math.max(0, calendarPrefs().workStart / 60 - 1.5) * HOUR_PX;
    const nowY = nowMinutes / 60 * HOUR_PX;
    // The box's height is read only when it can matter: reading it lays the window out before the app has shown.
    box.scrollTop = todayShown && nowY + 2 * HOUR_PX > morning ? Math.max(morning, nowY + 2 * HOUR_PX - box.clientHeight) : morning;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [drag, setDragState] = useState<Drag | null>(null);
  const [sweep, setSweepState] = useState<Sweep | null>(null);
  // What Mobius has just put at an hour that is scrolled away comes into view as it arrives, or it would land unseen.
  // Not while the person is placing something themselves.
  const madeBefore = useRef(calendar.made);
  useLayoutEffect(() => {
    const before = madeBefore.current;
    madeBefore.current = calendar.made;
    const box = scroller.current;
    if (!box || before === calendar.made || drag || sweep || pending || !landing()) return;
    const seen = box.getBoundingClientRect();
    const at = newIn(before, calendar.made).flatMap((key) => grid.current?.querySelector(`.cal-column [data-key="${CSS.escape(key)}"]`)?.getBoundingClientRect() ?? []);
    if (at.length === 0 || at.some((r) => r.top >= seen.top && r.top + Math.min(r.height, HOUR_PX / 2) <= seen.bottom)) return;
    const first = Math.min(...at.map((r) => r.top));
    const from = box.scrollTop;
    box.scrollTop = from + first - seen.top - 1.5 * HOUR_PX;
    const by = box.scrollTop - from;
    // There at once, so the arrival is played in view; the hours then slide to it, once its place has been read.
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    queueMicrotask(() => grid.current?.animate?.([{ translate: `0 ${by}px` }, { translate: '0 0' }], { duration: GROW_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)' }));
  }, [calendar.made]); // eslint-disable-line react-hooks/exhaustive-deps
  const revealed = useRef<string | null>(null);
  useEffect(() => {
    if (!reveal || revealed.current === reveal) return;
    const block = grid.current?.querySelector(`.cal-column [data-key="${CSS.escape(reveal)}"]`);
    if (!block) return;
    revealed.current = reveal;
    block.scrollIntoView({ block: 'nearest', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [reveal, calendar.events]);
  // A drag ends in a click on the event; that click must not open it.
  const dragged_ = useRef(false);
  const drop = useDrop(onMove);
  // What the pointer handlers read: kept as it changes, not as last drawn.
  const live = useRef<{ drag: Drag | null; sweep: Sweep | null }>({ drag: null, sweep: null });
  const setDrag = (d: Drag | null) => { live.current.drag = d; setDragState(d); };
  const setSweep = (w: Sweep | null) => { live.current.sweep = w; setSweepState(w); };

  /** Which day's column is under the pointer, kept to the days on screen. */
  const dayAt = (x: number) => {
    const cols = [...(grid.current?.querySelectorAll<HTMLElement>('.cal-column') ?? [])];
    const i = cols.findIndex((c) => { const r = c.getBoundingClientRect(); return x >= r.left && x < r.right; });
    if (i >= 0) return i;
    return x < (cols[0]?.getBoundingClientRect().left ?? 0) ? 0 : cols.length - 1;
  };
  const minutesAt = (column: HTMLElement, y: number) => (y - column.getBoundingClientRect().top) / HOUR_PX * 60;

  useEffect(() => {
    if (!drag || drag.saving) return undefined;
    // The latest place is kept as it comes, so a quick release lands where the pointer was, not a frame behind.
    const move = (e: PointerEvent) => {
      const d = live.current.drag;
      if (!d) return;
      const moved = d.moved || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4;
      setDrag({ ...d, moved, byMinutes: (e.clientY - d.y) / HOUR_PX * 60, byDays: d.resize ? 0 : dayAt(e.clientX) - d.day });
    };
    const up = () => {
      const d = live.current.drag;
      if (!d) return;
      if (!d.moved) { setDrag(null); return; }
      dragged_.current = true;
      window.setTimeout(() => { dragged_.current = false; }, 0);
      const to = dragged(d.event, d.byDays, d.byMinutes, d.resize);
      if (to.start === d.event.start && to.end === d.event.end) { setDrag(null); return; }
      // Drawn where it was dropped until the calendar has it there.
      setDrag({ ...d, saving: true });
      void onMove(d.event, to).finally(() => setDrag(null));
    };
    const cancel = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrag(null); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    window.addEventListener('keydown', cancel);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', cancel); };
  }, [drag?.key, drag?.saving, drag?.moved]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!sweep) return undefined;
    const move = (e: PointerEvent) => {
      const s = live.current.sweep;
      if (!s) return;
      setSweep({ ...s, moved: s.moved || Math.abs(e.clientY - s.y) > 6, to: snapMinutes(minutesAt(s.column, e.clientY)) });
    };
    const up = () => {
      const s = live.current.sweep;
      setSweep(null);
      if (!s) return;
      const [a, b] = [Math.min(s.from, s.to), Math.max(s.from, s.to)];
      if (s.moved && b > a) onNew({ start: atMinutes(days[s.day]!, a), end: atMinutes(days[s.day]!, b), allDay: false, at: slotRect(s.column, a, b - a) });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [sweep?.column]); // eslint-disable-line react-hooks/exhaustive-deps

  // The event being dragged is drawn where it would land.
  const shown = drag?.moved ? all.map((e) => (keyOf(e) === drag.key ? { ...e, ...dragged(e, drag.byDays, drag.byMinutes, drag.resize) } : e)) : all;
  const begin = (e: React.PointerEvent, event: Shown, day: number, resize: boolean) => {
    if (e.button !== 0 || drag) return;
    e.stopPropagation();
    setDrag({ key: keyOf(event), event, resize, x: e.clientX, y: e.clientY, day, byDays: 0, byMinutes: 0, moved: false, saving: false });
  };
  const open = (event: Shown, at?: DOMRect) => { if (!dragged_.current) onOpen(event, at); };

  const prefs = calendarPrefs();
  const zone = prefs.zone;
  const gutter = GUTTER + (zone ? ZONE_GUTTER : 0);
  const zoneLabels = zone ? zoneHours(zone, days[0]!) : null;
  const shares = desk ? dayShares(days, now, small) : days.map(() => 1);
  const columns = { gridTemplateColumns: `${gutter}px ${shares.map((n) => `minmax(0, ${n}fr)`).join(' ')}` };
  // With the Desk on, an event of several days keeps its row across them and has its name once, as long as the bar.
  const allDay: Lane<Shown>[][] = desk ? allDayLanes(days.map((d) => allDayOn(shown, d) as Shown[])) : days.map((d) => allDayOn(shown, d));
  /** How many times this day's width the rest of an event's bar is, from this day on. */
  const runOf = (e: Shown, from: number) => { let sum = 0; for (let d = from; d < days.length && allDay[d]!.includes(e); d += 1) sum += shares[d]!; return sum / shares[from]!; };
  const [allDayOpen, setAllDayOpen] = useState(false);
  // Tasks with a time sit at their hour; the rest wait in the all-day row.
  const dueAll = days.map((d) => tasksOn(calendar.due, d, eventsOn(all, d)));
  // Done ones leave the all-day row in Day and Week, folded into a quiet "N done" count, so open ones have the room.
  const due = dueAll.map((list) => list.filter((t) => taskMinutes(t) === null && !t.task.done));
  const doneOn = dueAll.map((list) => list.filter((t) => taskMinutes(t) === null && t.task.done).length);
  // A timed task with a block of its own (an event or suggestion of the same name that day) is drawn by that block,
  // which says it is also a task: drawn twice, the two split the column and the block shrinks to a sliver.
  const timed = dueAll.map((list) => list.filter((t) => taskMinutes(t) !== null && !eventsOn(all, localDate(t.task.due!)).some((e) => sameThing(t, e))));
  // Each timed task as a half-hour slot, so it is laid out beside the events it meets instead of over them.
  const slotTask = new Map<string, DayTask>();
  const asSlot = (t: DayTask): Shown => {
    const id = `task:${t.list}:${t.task.line}`;
    slotTask.set(id, t);
    const start = `${t.task.due}T${t.task.time}`;
    return { id, calendar: '', title: t.task.text, start, end: isoTime(new Date(localDate(start).getTime() + 30 * 60000)), allDay: false, location: '', notes: '', repeats: false };
  };
  // Today's free time, from what is on screen of it: a suggestion is not a plan yet, and an invitation turned down is none.
  const todayAt = desk && drag === null ? days.findIndex((d) => sameDay(d, now)) : -1;
  /** The day with the most room: today, or the one asked for in Day. */
  const isWide = (d: Date, i: number) => desk && (days.length < 3 ? i === 0 : sameDay(d, now));
  const free = todayAt < 0 ? null : freeTime([...shown.filter((e) => !e.suggestion && myInvite(e, picking.me)?.status !== 'declined' && eventsOn([e], now).length > 0), ...timed[todayAt]!.filter((t) => !t.task.done).map(asSlot)], now);
  const slotAt = (day: Date, y: number) => {
    const minutes = Math.max(0, Math.min(23 * 60 + 30, Math.floor(y / HOUR_PX * 2) * 30));
    return isoTime(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes));
  };
  return (
    <div className="cal-time">
      <div className="cal-days" style={columns}>
        <span className="cal-corner">
          {prefs.weekNumbers && <span className="cal-week-no" title="Week number">W{weekNo(days[0]!)}</span>}
          {zone && <span className="cal-zones" aria-label={`Times in ${zone.replace(/_/g, ' ')} and here`}><span title={zone.replace(/_/g, ' ')}>{zoneShort(zone, days[0]!)}</span><span title="This computer's time zone">{zoneShort(undefined, days[0]!)}</span></span>}
        </span>
        {days.map((d, i) => (
          <button key={isoDay(d)} type="button" className="cal-day-head" data-today={sameDay(d, now) || undefined} data-wide={isWide(d, i) || undefined} data-weekend={[0, 6].includes(d.getDay()) || undefined} title="Open this day" onClick={() => { calendar.setAnchor(d); calendar.setMode('day'); }} disabled={days.length === 1}>
            <span className="cal-wd">{formatWith(d, { weekday: desk && sameDay(d, now) ? 'long' : 'short' })}</span><span className="cal-wd-one" aria-hidden="true">{formatWith(d, { weekday: 'narrow' })}</span> <b>{d.getDate()}</b>
            {free?.after && sameDay(d, now) && <span className="cal-free-after">{free.after}</span>}
          </button>
        ))}
      </div>
      {(allDay.some((list) => list.length > 0) || due.some((list) => list.length > 0) || doneOn.some((n) => n > 0)) && (
        <div className="cal-all-day" style={columns}>
          {allDayOpen && allDay.some((list, i) => list.length + due[i]!.length > ALL_DAY_ROWS)
            ? <button type="button" className="cal-hour cal-fewer" title="Show three a day again" onClick={() => setAllDayOpen(false)}>Fewer</button>
            : <span className="cal-hour">All day</span>}
          {allDay.map((list, i) => {
            // Three a day, events first, so the row stays short and each item reads whole; "+N more" opens the rest.
            const events = allDayOpen ? list : list.slice(0, ALL_DAY_ROWS);
            const tasks = allDayOpen ? due[i]! : due[i]!.slice(0, ALL_DAY_ROWS - events.length);
            const more = list.filter(Boolean).length + due[i]!.length - events.filter(Boolean).length - tasks.length;
            return (
              <div key={isoDay(days[i]!)} className="cal-all-day-cell" {...drop(days[i]!)} onPointerDown={(e) => { if (e.target === e.currentTarget) onEmpty(); }} onContextMenu={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); onSlotMenu({ day: days[i]!, minutes: null, rect: e.currentTarget.getBoundingClientRect() }, e.clientX, e.clientY); }}>
                {events.map((e, lane) => {
                  if (!e) return <span key={`empty${lane}`} className="cal-lane" aria-hidden="true" />;
                  const span = spanOn(e, days[i]!, i === 0);
                  return <EventBlock key={keyOf(e)} calendar={calendar} event={e} onOpen={onOpen} picking={picking} compact from={days[i]!} span={span} {...(desk && span ? { style: { ['--run' as string]: runOf(e, i) } } : {})} />;
                })}
                {tasks.map((t) => <TaskChip key={`${t.list}:${t.task.line}`} calendar={calendar} item={t} />)}
                {more > 0 && <button type="button" className="cal-more" title="Show everything all day" onClick={() => setAllDayOpen(true)}>+{more} more</button>}
                {doneOn[i]! > 0 && <span className="cal-done-count" title="Done tasks show in Month and in Tasks">{doneOn[i]} done</span>}
              </div>
            );
          })}
        </div>
      )}
      {/* Focusable, so the hours scroll from the keyboard too. */}
      <div className="cal-scroll" ref={scroller} tabIndex={0} role="region" aria-label="Hours">
        <div className="cal-grid" ref={grid} style={{ ...columns, height: 24 * HOUR_PX }} data-dragging={drag?.moved || sweep?.moved || undefined}>
          <div className="cal-hours">
            {/* The hour the current time sits on gives its place to the time itself, in red, as in Calendar. */}
            {Array.from({ length: 24 }, (_, h) => <span key={h} className="cal-hour" style={{ top: h * HOUR_PX, visibility: !desk && todayShown && Math.abs(nowMinutes - h * 60) < 14 ? 'hidden' : undefined }}>{h === 0 ? '' : hourLabel(h)}</span>)}
            {zoneLabels?.map((label, h) => <span key={`z${h}`} className="cal-hour cal-hour-zone" style={{ top: h * HOUR_PX, right: GUTTER - 2 }}>{h === 0 ? '' : label}</span>)}
            {todayShown && !desk && <span className="cal-now-time" style={{ top: nowMinutes / 60 * HOUR_PX }} aria-hidden="true">{clock(isoTime(now))}</span>}
          </div>
          {/* The current time runs faintly across every day on screen, and strongly across today. */}
          {todayShown && !desk && days.length > 1 && <span className="cal-now-across" style={{ left: gutter, top: nowMinutes / 60 * HOUR_PX }} aria-hidden="true" />}
          {days.map((d, i) => (
            <div
              key={isoDay(d)}
              className="cal-column"
              role="group"
              aria-label={formatWith(d, { weekday: 'long', day: 'numeric', month: 'long' })}
              data-today={sameDay(d, now) || undefined}
              data-wide={isWide(d, i) || undefined}
              data-weekend={[0, 6].includes(d.getDay()) || undefined}
              style={{ ['--hour' as string]: `${HOUR_PX}px` }}
              onPointerDown={(e) => {
                if (e.button !== 0 || e.target !== e.currentTarget) return;
                onEmpty();
                const from = snapMinutes(Math.floor(minutesAt(e.currentTarget, e.clientY) / 15) * 15);
                setSweep({ day: i, column: e.currentTarget, y: e.clientY, from, to: from, moved: false });
              }}
              onDoubleClick={(e) => { if (e.target === e.currentTarget) onNew({ start: slotAt(d, e.clientY - e.currentTarget.getBoundingClientRect().top), allDay: false, at: slotRect(e.currentTarget, minutesAt(e.currentTarget, e.clientY) - 15, calendarPrefs().length) }); }}
              onContextMenu={(e) => {
                if (e.target !== e.currentTarget) return;
                e.preventDefault();
                const minutes = Math.max(0, Math.min(23 * 60 + 30, Math.floor(minutesAt(e.currentTarget, e.clientY) / 30) * 30));
                onSlotMenu({ day: d, minutes, rect: slotRect(e.currentTarget, minutes, calendarPrefs().length) }, e.clientX, e.clientY);
              }}
            >
              {/* Outside working hours, shaded (a day off all of it), as Fantastical and Outlook show them. */}
              {workShade(d, HOUR_PX).map((b) => <span key={b.top} className="cal-offhours" aria-hidden="true" style={{ top: b.top, height: b.height }} />)}
              {free && sameDay(d, now) && free.gaps.map((g) => <span key={g.from} className="cal-free" style={{ top: g.from / 60 * HOUR_PX, height: (g.to - g.from) / 60 * HOUR_PX }}><span>{g.text}</span></span>)}
              {placeDay([...shown, ...timed[i]!.map(asSlot)], d, 30).map((p) => {
                // A timed task takes its place among the events, side by side with any it falls inside.
                const task = slotTask.get(p.event.id);
                if (task) return <TaskChip key={p.event.id} calendar={calendar} item={task} style={{ top: p.top / 60 * HOUR_PX + 1, left: `calc(${p.column / p.columns * 100}% + 2px)`, width: `calc(${100 / p.columns}% - 4px)` }} />;
                const can = movable(calendar, p.event);
                const key = keyOf(p.event);
                const isDragged = drag?.moved === true && drag.key === key;
                // On the wide today a meeting has its way in on it, until it is over; and who is coming, where there is room.
                const height = p.height / 60 * HOUR_PX - 2;
                const wide = desk && p.columns === 1 && !isDragged && isWide(d, i);
                const join = wide && height >= 40 && localDate(p.event.end) > now && !(p.event as Shown).suggestion ? joinOf(p.event) : null;
                return (
                  <Fragment key={key}>
                  <EventBlock
                    calendar={calendar}
                    event={p.event}
                    onOpen={open}
                    picking={picking}
                    compact={p.height < 36}
                    dragging={isDragged}
                    faces={wide && height >= 84}
                    joins={join !== null}
                    {...(can ? { onPointerDown: (e: React.PointerEvent) => begin(e, p.event, i, false), onResize: (e: React.PointerEvent) => begin(e, p.event, i, true) } : {})}
                    style={{ top: p.top / 60 * HOUR_PX + 1, height, left: `calc(${p.column / p.columns * 100}% + 2px)`, width: `calc(${100 / p.columns}% - 4px)` }}
                  />
                  {join && <button type="button" className="cal-event-join" aria-label={`Join ${p.event.title}`} title="Join the meeting" style={{ top: (p.top + p.height) / 60 * HOUR_PX - 1 }} onClick={join}>Join</button>}
                  {change && change.id === p.event.id && !isDragged && (
                    <div className="cal-change-float" data-edge={i === 0 && days.length > 1 ? 'start' : i === days.length - 1 && days.length > 1 ? 'end' : undefined} style={{ top: (p.top + p.height) / 60 * HOUR_PX + 6 }}>{change.bar}</div>
                  )}
                  </Fragment>
                );
              })}
              {!sweep?.moved && pending && sameDay(localDate(pending.start), d) && (
                <span className="cal-sweep" data-pending aria-hidden="true" style={{ top: minutesIn(pending.start) / 60 * HOUR_PX + 1, height: Math.max(15, minutesIn(pending.end, pending.start) - minutesIn(pending.start)) / 60 * HOUR_PX - 2 }}>
                  {pending.title ?? 'New event'} · {clock(pending.start)}
                </span>
              )}
              {sweep?.moved && sweep.day === i && sweep.to !== sweep.from && (
                <span className="cal-sweep" aria-hidden="true" style={{ top: Math.min(sweep.from, sweep.to) / 60 * HOUR_PX + 1, height: Math.abs(sweep.to - sweep.from) / 60 * HOUR_PX - 2 }}>
                  New event · {clock(atMinutes(d, Math.min(sweep.from, sweep.to)))}–{clock(atMinutes(d, Math.max(sweep.from, sweep.to)))}
                </span>
              )}
              {sameDay(d, now) && <span className="cal-now" style={{ top: (now.getHours() * 60 + now.getMinutes()) / 60 * HOUR_PX }} aria-hidden="true" />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Where `day` falls in an event of several days; undefined for one within a day. The title shows on its first day, and
 * again at the start of each week row. An event with times joins up too where asked (Month), as a six-day shoot from
 * Monday morning to Saturday evening is one thing, not six.
 */
function spanOn(e: Shown, day: Date, rowStart: boolean, timed = false): { from: boolean; to: boolean; quiet: boolean } | undefined {
  if (!e.allDay && !timed) return undefined;
  const first = localDate(isoDay(localDate(e.start)));
  const end = localDate(e.end);
  // An all-day end is the day after; a timed one ending at midnight ends the day before.
  const last = e.allDay || (end.getHours() === 0 && end.getMinutes() === 0) ? addDays(localDate(isoDay(end)), -1) : localDate(isoDay(end));
  if (!(last.getTime() > first.getTime())) return undefined;
  const from = sameDay(day, first);
  return { from, to: sameDay(day, last), quiet: !from && !rowStart };
}

/**
 * Agenda: the coming weeks as a list, day by day, only the days with something on them (Google's Schedule, Fantastical's
 * list). Each event in its calendar's colour with its time and place; today is marked, and an empty stretch says so.
 */
function AgendaList({ calendar, days, onOpen, picking }: { calendar: CalendarState; days: Date[]; onOpen: (e: Shown, at?: DOMRect) => void; picking: Picking }) {
  const shown = onScreen(calendar);
  const today = new Date();
  const filled = days.map((d) => ({ d, events: eventsOn(shown, d) as Shown[], tasks: tasksOn(calendar.due, d, eventsOn(shown, d)) })).filter((x) => x.events.length + x.tasks.length > 0);
  return (
    <div className="cal-agenda" role="list" aria-label="Agenda">
      {filled.length === 0 && <p className="cal-agenda-empty">Nothing in the {days.length} days from {formatWith(days[0]!, { day: 'numeric', month: 'long' })}.</p>}
      {filled.map(({ d, events, tasks }) => (
        <section key={isoDay(d)} className="cal-agenda-day" role="listitem" aria-label={formatWith(d, { weekday: 'long', day: 'numeric', month: 'long' })} data-today={sameDay(d, today) || undefined}>
          <button type="button" className="cal-agenda-date" title="Open this day" onClick={() => { calendar.setAnchor(d); calendar.setMode('day'); }}>
            <span className="cal-agenda-num">{d.getDate()}</span>
            <span className="cal-agenda-wd">{formatWith(d, { weekday: 'short' })}{d.getDate() === 1 || d === days[0] || sameDay(d, filled[0]!.d) ? ` · ${formatWith(d, { month: 'short' })}` : ''}</span>
          </button>
          <ul className="cal-agenda-items">
            {events.map((e) => {
              const span = spanOn(e, d, false, true);
              const when = e.allDay ? 'All day' : span && !span.from && !span.to ? 'All day' : span && !span.from ? `Until ${clock(e.end)}` : span && !span.to ? `From ${clock(e.start)}` : `${clock(e.start)} – ${clock(e.end)}`;
              return (
                <li key={keyOf(e)}>
                  <button type="button" className="cal-agenda-event" data-key={keyOf(e)} aria-label={`${e.title || 'Untitled event'}, ${when}`} data-picked={picking.selected === keyOf(e) || undefined}
                    data-proposed={e.suggestion || picking.proposed.has(e.id) ? true : undefined} style={{ ['--event' as string]: calendarColor(calendar.calendars, e.calendar) }}
                    onClick={(ev) => onOpen(e, ev.currentTarget.getBoundingClientRect())}
                    onContextMenu={(ev) => { ev.preventDefault(); picking.onMenu(e, ev.clientX, ev.clientY); }}>
                    <span className="cal-agenda-dot" aria-hidden="true" />
                    <span className="cal-agenda-when">{when}</span>
                    <span className="cal-agenda-title">{e.title || 'Untitled event'}</span>
                    {e.location && <span className="cal-agenda-where">{e.location}</span>}
                  </button>
                </li>
              );
            })}
            {tasks.map((t) => <li key={`${t.list}:${t.task.line}`} className="cal-agenda-task"><TaskChip calendar={calendar} item={t} /></li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}

function MonthGrid({ calendar, days, onNew, onOpen, onMove, picking, onSlotMenu, onEmpty }: {
  calendar: CalendarState; days: Date[]; onNew: (e: Editing) => void; onOpen: (e: Shown, at?: DOMRect) => void; onMove: MoveEvent; picking: Picking;
  onSlotMenu: (at: { day: Date; minutes: number | null; rect: DOMRect }, x: number, y: number) => void; onEmpty: () => void;
}) {
  const shown = onScreen(calendar);
  const today = new Date();
  const month = calendar.anchor.getMonth();
  const drop = useDrop(onMove);
  const cols = weekColumns();
  const weekNumbers = calendarPrefs().weekNumbers;
  return (
    <div className="cal-month">
      <div className="cal-month-head" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {days.slice(0, cols).map((d) => <span key={isoDay(d)}>{formatWith(d, { weekday: 'short' })}</span>)}
      </div>
      <div className="cal-month-grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${days.length / cols}, minmax(0, 1fr))` }}>
        {days.map((d, i) => {
          // Events of several days go first, earliest first, so each keeps the same row across the days it joins.
          const many = (e: Shown) => (spanOn(e, d, false, true) ? 1 : 0);
          const on = eventsOn(shown, d).sort((a, b) => many(b) - many(a) || (many(a) ? a.start.localeCompare(b.start) : 0));
          const tasks = tasksOn(calendar.due, d, on);
          // Events first, then tasks in the room left; the rest are counted.
          const shownEvents = on.slice(0, CELL_ROWS);
          const shownTasks = tasks.slice(0, CELL_ROWS - shownEvents.length);
          const hidden = on.length + tasks.length - shownEvents.length - shownTasks.length;
          return (
            <div key={isoDay(d)} className="cal-month-cell" role="group" aria-label={formatWith(d, { weekday: 'long', day: 'numeric', month: 'long' })} data-outside={d.getMonth() !== month || undefined} data-today={sameDay(d, today) || undefined} data-weekend={[0, 6].includes(d.getDay()) || undefined} onDoubleClick={(e) => { if (e.target === e.currentTarget) onNew({ start: `${isoDay(d)}T09:00`, allDay: false, at: e.currentTarget.getBoundingClientRect() }); }} onPointerDown={(e) => { if (e.target === e.currentTarget) onEmpty(); }} onContextMenu={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); onSlotMenu({ day: d, minutes: null, rect: e.currentTarget.getBoundingClientRect() }, e.clientX, e.clientY); }} {...drop(d)}>
              {weekNumbers && i % cols === 0 && <span className="cal-week-no" title="Week number">W{weekNo(d)}</span>}
              <button type="button" className="cal-month-day" title="Open this day" onClick={() => { calendar.setAnchor(d); calendar.setMode('day'); }}>{d.getDate() === 1 ? formatWith(d, { day: 'numeric', month: 'short' }) : d.getDate()}</button>
              {shownEvents.map((e) => <EventBlock key={keyOf(e)} calendar={calendar} event={e} onOpen={onOpen} picking={picking} compact from={d} span={spanOn(e, d, i % cols === 0, true)} />)}
              {shownTasks.map((t) => <TaskChip key={`${t.list}:${t.task.line}`} calendar={calendar} item={t} />)}
              {hidden > 0 && <button type="button" className="cal-more" onClick={() => { calendar.setAnchor(d); calendar.setMode('day'); }}>{hidden} more</button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Year view: the twelve months small, Monday first. A day with events carries a dot, today is the ink badge, and a
 * day opens in Day view; a month's name opens it in Month view.
 */
function YearGrid({ calendar }: { calendar: CalendarState }) {
  const shown = onScreen(calendar);
  const today = new Date();
  const year = calendar.anchor.getFullYear();
  const months = Array.from({ length: 12 }, (_, i) => new Date(year, i, 1));
  const weekdays = daysFor('week', months[0]!, true).map((d) => formatWith(d, { weekday: 'narrow' }));
  const go = (d: Date, mode: CalendarMode) => { calendar.setAnchor(d); calendar.setMode(mode); };
  // The year fits one screen; when the window is too short, it scrolls just enough to show the month in hand, January
  // still starting at the top.
  const box = useRef<HTMLDivElement>(null);
  const anchorMonth = calendar.anchor.getMonth();
  useLayoutEffect(() => { box.current?.children[anchorMonth]?.scrollIntoView({ block: 'nearest' }); }, [year, anchorMonth]);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return (
    <div className="cal-year">
    <div className="cal-year-months" role="list" aria-label={String(year)} ref={box}>
      {months.map((first) => {
        const days = daysFor('month', first, true);
        const name = formatWith(first, { month: 'long' });
        return (
          <section key={first.getMonth()} className="cal-year-month" role="listitem" aria-label={name}>
            <button type="button" className="cal-year-name" title="Open this month" onClick={() => go(first, 'month')}>{name}</button>
            <div className="cal-year-days">
              {weekdays.map((w, i) => <span key={i} className="cal-year-weekday" aria-hidden="true">{w}</span>)}
              {days.map((d) => {
                if (d.getMonth() !== first.getMonth()) return <span key={isoDay(d)} aria-hidden="true" />;
                const events = eventsOn(shown, d).length;
                const tasks = tasksOn(calendar.due, d, eventsOn(shown, d)).length;
                const count = events + tasks;
                const said = [events ? `${events} ${events === 1 ? 'event' : 'events'}` : '', tasks ? `${tasks} ${tasks === 1 ? 'task' : 'tasks'}` : ''].filter(Boolean);
                const label = [formatWith(d, { weekday: 'long', day: 'numeric', month: 'long' }), ...said].join(', ');
                return (
                  <button key={isoDay(d)} type="button" className="cal-year-day" aria-label={label} title="Open this day" data-today={sameDay(d, today) || undefined} data-past={d < startOfToday || undefined} data-busy={count > 0 || undefined} onClick={() => go(d, 'day')}>
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
    </div>
  );
}

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const fromMinutes = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** The quick picks in an event's day field: an event always has a day, so there is no "No date". */
const DAY_PICKS = [
  { label: 'Today', keys: 'T', day: (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate()) },
  { label: 'Tomorrow', keys: 'M', day: (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) },
  { label: 'Next week', keys: 'W', day: (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7) },
] as const;

/** Today, a day picked in the mini month, or the day on screen: where a new event starts. */
const newStart = (anchor: Date) => {
  if (!sameDay(anchor, new Date())) return `${isoDay(anchor)}T09:00`;
  const n = new Date();
  n.setMinutes(0, 0, 0);
  n.setHours(n.getHours() + 1);
  return isoTime(n);
};

/** Asks which times of a repeating event a change (`change`) or a deletion is for; null when the person cancels. */
export type AskScope = (verb: 'change' | 'delete' | 'answer', withOne: boolean, start: string) => Promise<RepeatScope | null>;

/** The question, as calendars ask it, and the dialog that asks it: this event, this and following events, or all. */
function useScopeAsk(): [AskScope, ReactNode] {
  const [asking, setAsking] = useState<Asking | null>(null);
  const answer = useRef<((scope: RepeatScope | null) => void) | null>(null);
  const ask = useCallback<AskScope>((verb, withOne, start) => new Promise((done) => {
    answer.current?.(null);
    answer.current = done;
    setAsking({ verb, withOne, start });
  }), []);
  const finish = (scope: RepeatScope | null) => {
    const done = answer.current;
    answer.current = null;
    setAsking(null);
    done?.(scope);
  };
  return [ask, <RepeatScopeDialog key="scope" asking={asking} onDone={finish} />];
}

type Asking = { verb: 'change' | 'delete' | 'answer'; withOne: boolean; start: string };

function RepeatScopeDialog({ asking, onDone }: { asking: Asking | null; onDone: (scope: RepeatScope | null) => void }) {
  const answer = useRef<HTMLButtonElement>(null);
  // The kept question stays drawn while the dialog closes.
  const shown = useRef<Asking | null>(null);
  if (asking) shown.current = asking;
  const when = shown.current ? formatWith(localDate(shown.current.start), { weekday: 'short', month: 'short', day: 'numeric' }) : '';
  // An answer to someone else's invitation is for this time or all of them, as Google Calendar asks: splitting their
  // series in two would give the later times a new id their calendar could not match.
  const choices = SCOPE_CHOICES.filter((c) => (asking?.withOne !== false || c.scope !== 'one') && (shown.current?.verb !== 'answer' || c.scope !== 'following'));
  const [scope, setScope] = useState<RepeatScope>('one');
  useEffect(() => { if (asking) setScope(asking.withOne ? 'one' : 'following'); }, [asking]);
  const deleting = shown.current?.verb === 'delete';
  return (
    <Dialog
      open={asking !== null} onOpenChange={(open) => { if (!open) onDone(null); }} className="cal-scope" initialFocus={answer}
      title={deleting ? 'Delete repeating event' : shown.current?.verb === 'answer' ? 'Answer repeating invitation' : 'Change repeating event'}
      actions={<><Button onClick={() => onDone(null)}>Cancel</Button><Button ref={answer} kind="primary" danger={deleting} onClick={() => onDone(scope)}>{deleting ? 'Delete' : 'Save'}</Button></>}
    >
      <div role="radiogroup" aria-label="Which times" className="cal-scope-list">
        {choices.map((c) => (
          <label key={c.scope} className="cal-scope-row">
            <input type="radio" name="cal-scope" value={c.scope} checked={scope === c.scope} onChange={() => setScope(c.scope)} />
            <span>{c.label}{c.scope === 'one' && when && <span className="cal-scope-when"> ({when})</span>}</span>
          </label>
        ))}
      </div>
    </Dialog>
  );
}

function EventEditor({ calendar, editing, onClose, onDeleted, onAdded, onChanged, onPlaced, onMeeting, onMore, onDock, onPerson, askScope, me = [], rooms = [], onJoinCall, onOpen }: { /** Opens what an event goes with. */ onOpen?: (t: HubTarget) => void; calendar: CalendarState; /** Team conversations an event's call can be in. */ rooms?: readonly TeamRoom[]; /** Joins an event's team call (opens Messages). */ onJoinCall?: (meeting: CalendarMeeting, name: string) => void; editing: Editing; /** The person's own addresses, to answer an invitation they are on. */ me?: readonly string[]; onClose: () => void; onDeleted?: (event: CalendarEvent, scope: RepeatScope) => void; /** A new event is in the calendar, starting then. */ onAdded?: (made: CalendarEvent) => void; /** Changes to an event were kept. */ onChanged?: () => void; /** A new event's hours as its fields have them now; null while it lasts all day. */ onPlaced?: (at: Pending | null) => void; /** Which times of a repeating event a change or a deletion is for. */ askScope?: AskScope; onMeeting?: (event: CalendarEvent) => void; /** Everything else that can be done to the event, as its menu, at a place: with the Desk on the bar has none of it. */ onMore?: (x: number, y: number) => void; /** Moves the editor to the Event panel, keeping what was typed. */ onDock?: () => void; /** Shows someone on the event in the Person panel. */ onPerson?: (person: CalendarPerson) => void }) {
  const original = 'event' in editing ? editing.event : null;
  const startText = 'event' in editing ? editing.event.start : editing.start;
  const initialAllDay = 'event' in editing ? editing.event.allDay : editing.allDay;
  // An all-day event's end is shown as its last day, the way people say it.
  const endText = original ? draftEnd(original) : ('end' in editing && editing.end ? editing.end : initialAllDay ? startText.slice(0, 10) : isoTime(new Date(localDate(startText).getTime() + eventLengthMs())));
  const [title, setTitle] = useState(original?.title ?? editing.title ?? editing.said?.title ?? '');
  const [allDay, setAllDay] = useState(initialAllDay);
  const [startDay, setStartDay] = useState(startText.slice(0, 10));
  const [startTime, setStartTime] = useState(initialAllDay ? '09:00' : startText.slice(11, 16));
  const [endDay, setEndDay] = useState(endText.slice(0, 10));
  const [endTime, setEndTime] = useState(initialAllDay ? '10:00' : endText.slice(11, 16));
  const [where, setWhere] = useState(original?.location ?? editing.where ?? '');
  const [notes, setNotes] = useState(original?.notes ?? editing.notes ?? '');
  // A new event's title can say when, as Quick add does ("Coffee with Ana tomorrow 10-10:30"): the fields below follow it
  // while it is typed, and it is kept without those words. The chip under it leaves the words in the title instead.
  const [asWords, setAsWords] = useState(editing.title !== undefined);
  // Words that only name a day keep the box's own time; words that only name a time keep its day.
  const said = original || asWords ? null : readEvent(title, new Date(), startText.slice(0, 10));
  const odd = original ? undefined : said ? said.odd : editing.odd;
  const saidKey = said ? [said.start, said.end, said.allDay, said.repeat ?? '', said.location ?? ''].join('|') : '';
  const saidBefore = useRef('');
  // Who is invited: names from the address book as one is typed, as in Mail's To.
  const [invite, setInvite] = useState(editing.invite ?? inviteText(original?.attendees));
  const invitePeople = useAddressSuggestions(invite);
  // Free/busy (calendar-busy.tsx): who in the team that is invited is busy at this time, and Find a time for all of them.
  const team = useTeamPeople();
  const invitedTeam = useMemo(() => (team ? teamInvited(team, parseInvitees(invite).map((p) => p.email)) : []), [team, invite]);
  const othersInvited = invitedTeam.filter((p) => p.id !== team?.me);
  const othersBusy = useBusy(othersInvited.map((p) => p.id), startDay);
  const [finding, setFinding] = useState(false);
  // A custom repeat is kept as its rule (calendar-rule.ts), so it can be shown and changed here.
  const initialRepeat = original?.repeat === 'custom' && isRule(original.rule) ? original.rule : original?.repeat ?? (original?.repeats ? 'custom' : editing.repeat ?? '');
  const [customRepeat, setCustomRepeat] = useState(false);
  const [repeat, setRepeat] = useState(initialRepeat);
  useEffect(() => {
    if (saidKey === saidBefore.current) return;
    const wherePut = saidBefore.current.split('|')[4] ?? '';
    saidBefore.current = saidKey;
    const timeKept = !said || (said.allDay && said.start === said.end && !initialAllDay);
    const day = said?.start.slice(0, 10) ?? startText.slice(0, 10);
    const lasts = localDate(endText.slice(0, 10)).getTime() - localDate(startText.slice(0, 10)).getTime();
    setAllDay(timeKept ? initialAllDay : said!.allDay);
    setStartDay(day);
    setEndDay(timeKept ? isoDay(new Date(localDate(day).getTime() + lasts + 12 * 3600_000)) : said!.end.slice(0, 10));
    if (timeKept || said!.allDay) { setStartTime(initialAllDay ? '09:00' : startText.slice(11, 16)); setEndTime(initialAllDay ? '10:00' : endText.slice(11, 16)); }
    else { setStartTime(said!.start.slice(11, 16)); setEndTime(said!.end.slice(11, 16)); }
    setRepeat(said?.repeat ?? initialRepeat);
    if (where === wherePut) setWhere(said?.location ?? '');
  }, [saidKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // The alert, as minutes before the start (null: none). A new event starts with none, as Google Calendar's own default.
  const initialAlert = original?.alert ?? null;
  const [alert, setAlert] = useState<number | null>(initialAlert);
  // The team call it meets in, as "<account> <room>" ('' for none).
  const initialCall = meetingKey(original?.meeting);
  const [teamCall, setTeamCall] = useState(initialCall);
  const writable = calendar.calendars.filter((c) => !calendar.readOnly(c));
  const [into, setInto] = useState(original?.calendar ?? editing.said?.into ?? writable.find((c) => !calendar.hidden.has(c)) ?? 'Calendar');
  const locked = original?.readOnly === true;
  useLayoutEffect(() => {
    if (!original) onPlaced?.(allDay ? null : { start: `${startDay}T${startTime}`, end: `${endDay}T${endTime}` });
  }, [original, onPlaced, allDay, startDay, startTime, endDay, endTime]);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  // What the event is now, as far as this editor knows: what it opened with, then what it last kept. The docked panel
  // keeps changes as they are made, so what is sent next is measured from here, not from the event it opened.
  const base = useRef({ title: original?.title ?? '', where: original?.location ?? '', notes: original?.notes ?? '', allDay: initialAllDay, repeat: initialRepeat, alert: initialAlert, call: initialCall, invite: inviteText(original?.attendees), start: startText, end: endText, attendees: original?.attendees });
  // Going?: the person's own answer to an invitation someone else sent, kept as soon as it is chosen.
  const you = original ? myInvite(original, me) : null;
  const [going, setGoing] = useState(you?.status ?? '');
  const answer = async (status: (typeof GOING)[number]['status']) => {
    if (!original || !you || busy || status === going) return;
    let change: CalendarDraft = { attendees: answeredAs(base.current.attendees ?? original.attendees ?? [], you.email, status) };
    if (original.repeats) {
      const scope = askScope ? await askScope('answer', true, original.start) : 'all';
      if (!scope) return;
      change = scoped(original, change, scope);
    }
    setBusy(true);
    const ok = await calendar.update(original, change);
    setBusy(false);
    if (!ok) return;
    setGoing(status);
    base.current.attendees = (base.current.attendees ?? original.attendees ?? []).map((a) => (a.email.toLowerCase() === you.email.toLowerCase() ? { ...a, status } : a));
  };
  const save = async (event?: FormEvent, stay = false) => {
    event?.preventDefault();
    const draft: CalendarDraft = {
      title: (said?.title ?? title).trim(),
      start: allDay ? startDay : `${startDay}T${startTime}`,
      end: allDay ? endDay : `${endDay}T${endTime}`,
      location: where.trim(),
      notes: notes.trim(),
    };
    if (repeat !== base.current.repeat) draft.repeat = repeat;
    if (alert !== base.current.alert) draft.alert = alert;
    if (teamCall !== base.current.call) draft.meeting = meetingOfKey(teamCall);
    const invited = parseInvitees(invite, base.current.attendees);
    if (!sameInvitees(invited, base.current.attendees)) draft.attendees = invited;
    let done: unknown;
    let made: CalendarEvent | null | undefined;
    if (original) {
      // Only what changed is sent; moving one time of a repeating event moves every time by as much.
      const b = base.current;
      const shown: CalendarDraft = { title: b.title, start: b.start, end: b.end, location: b.where, notes: b.notes };
      let change = Object.fromEntries(Object.entries(draft).filter(([k, v]) => shown[k as keyof CalendarDraft] !== v)) as CalendarDraft;
      if (change.start !== undefined || change.end !== undefined) {
        change.start = draft.start;
        change.end = draft.end;
      }
      if (Object.keys(change).length > 0 && original.repeats) {
        // Which times it is for, as calendars ask; a new way of repeating is never for this one time only.
        const scope = askScope ? await askScope('change', change.repeat === undefined, original.start) : 'all';
        if (!scope) return;
        change = scoped(original, change, scope);
      }
      setBusy(true);
      done = Object.keys(change).length === 0 ? true : await calendar.update(original, change);
    } else {
      setBusy(true);
      done = made = await calendar.add(into, editing.goesWith?.length ? { ...draft, with: editing.goesWith } : draft);
    }
    setBusy(false);
    if (!done) return;
    if (made) onAdded?.(made); else if (done !== true) onChanged?.();
    if (!stay) { onClose(); return; }
    base.current = { title, where, notes, allDay, repeat, alert, call: teamCall, invite, start: allDay ? startDay : `${startDay}T${startTime}`, end: allDay ? endDay : `${endDay}T${endTime}`, attendees: invited as typeof base.current.attendees };
    setKept(true);
  };
  // The docked Event panel keeps an event's changes as they are made, a moment after the typing stops, as Google
  // Calendar's event page and Fantastical do. A repeating event keeps Save, as each change asks which times it is for.
  const [kept, setKept] = useState(false);
  const removeIt = async () => {
    if (!original) return;
    const scope = original.repeats && askScope ? await askScope('delete', true, original.start) : 'all';
    if (!scope) return;
    setBusy(true);
    const ok = await calendar.remove(original, scope);
    setBusy(false);
    if (ok) { onDeleted?.(original, scope); onClose(); }
  };
  const sheet = useRef<HTMLFormElement>(null);
  // Opened from a place on the grid, it is a popover beside that place, on whichever side has room and never off the
  // window. A press anywhere else closes it, keeping what was typed, as Calendar's popover does.
  const at = editing.docked ? undefined : editing.at;
  const docked = editing.docked === true;
  // An event opens to be read (EventCard.tsx); pressing a part of it, or Edit, opens the fields here.
  const [toRead, setToRead] = useState(editing.edit !== true);
  const reading = toRead && original !== null && !docked;
  const startOn = useRef<EventField | null>(null);
  const edit = (f?: EventField) => { startOn.current = f ?? null; setToRead(false); };
  // Moved to the Event panel: bring that panel forward (its tab is added by now, as a child's effects run first).
  const showTab = useShowPanelTab();
  useEffect(() => { if (docked) showTab('event'); }, [docked, showTab]);
  // `side` is where the event is, so the arrow points back at it; `arrow` is how far down the popover it sits.
  const [place, setPlace] = useState<{ left: number; top: number; side: 'left' | 'right' | null; arrow: number } | null>(null);
  useLayoutEffect(() => {
    if (!at || !sheet.current) return;
    const { width, height } = sheet.current.getBoundingClientRect();
    const gap = 12;
    // It stays inside the calendar, so it never covers the Mobius panel or another panel beside it.
    const page = document.querySelector('.calendar-page')?.getBoundingClientRect();
    const minX = Math.max(0, page?.left ?? 0) + gap;
    const maxX = Math.min(window.innerWidth, page?.right ?? window.innerWidth) - gap;
    const right = at.right + gap;
    const side = right + width <= maxX ? 'left' : at.left - gap - width >= minX ? 'right' : null;
    const left = side === 'left' ? right : side === 'right' ? at.left - gap - width : Math.max(minX, Math.min(maxX - width, at.left + at.width / 2 - width / 2));
    // With no room either side it goes below the event, or above it, so the event itself stays in sight.
    const below = at.bottom + gap + height <= window.innerHeight - gap;
    const above = at.top - gap - height >= gap;
    const top = side !== null ? Math.max(gap, Math.min(window.innerHeight - height - gap, at.top - 24))
      : below ? at.bottom + gap : above ? at.top - gap - height : Math.max(gap, Math.min(window.innerHeight - height - gap, at.top - 24));
    // Level with the top of the event (or the middle of a short one), kept off the popover's rounded corners.
    const arrow = Math.max(18, Math.min(height - 18, at.top + Math.min(at.height, 36) / 2 - top));
    setPlace({ left, top, side, arrow });
  }, [at, reading]);
  // The title takes the keys once the editor can be seen: a popover is hidden until it has its place. An event opened to
  // read takes them itself, so Escape and Enter work; a part of it that was pressed takes them once it can be changed.
  useEffect(() => {
    if (at && !place) return;
    if (reading) sheet.current?.focus();
    else if (startOn.current) sheet.current?.querySelector<HTMLElement>(`[aria-label="${startOn.current}"]`)?.focus();
    else field.current?.focus();
  }, [at, place !== null, reading]); // eslint-disable-line react-hooks/exhaustive-deps
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const saveNow: typeof save = (...how) => { const done = save(...how); saving.current = done; return done; };
  const live = useRef({ save: saveNow, busy, changed: () => false as boolean });
  live.current = {
    save: saveNow, busy,
    changed: () => {
      const b = base.current;
      return !locked && title.trim() !== '' && (title !== b.title || where !== b.where || notes !== b.notes || allDay !== b.allDay || repeat !== b.repeat || alert !== b.alert || teamCall !== b.call || invite !== b.invite || startDay !== b.start.slice(0, 10) || endDay !== b.end.slice(0, 10) || (!allDay && (startTime !== b.start.slice(11, 16) || endTime !== b.end.slice(11, 16))) || !original);
    },
  };
  const autosave = docked && original !== null && !original.repeats && !locked;
  useEffect(() => {
    if (!autosave) return undefined;
    if (live.current.changed()) setKept(false);
    const t = window.setTimeout(() => { const l = live.current; if (!l.busy && l.changed()) void l.save(undefined, true); }, 600);
    return () => window.clearTimeout(t);
  }, [autosave, title, where, notes, allDay, repeat, alert, teamCall, invite, startDay, startTime, endDay, endTime]);
  // What is typed in an event lands in the way it was typed in (saveBeforeQuit.ts). A repeating one asks which times first.
  const keeps = original !== null && !original.repeats && !locked;
  useEffect(() => (keeps ? saveTypedOnHandBack(async () => { await saving.current; if (live.current.changed()) await live.current.save(undefined, true); }) : undefined), [keeps]);
  /** Closing the docked panel keeps what was typed since the last keep. */
  const closeKeeping = () => { const l = live.current; if (autosave && !l.busy && l.changed()) void l.save(); else onClose(); };
  useEffect(() => {
    if (!at) return undefined;
    const away = (e: PointerEvent) => {
      const t = e.target as Element | null;
      // The shared fields' lists and months open in a layer of their own, outside the sheet.
      if (sheet.current?.contains(t) || t?.closest?.('.ui-menu, .ui-menu-positioner, .ui-popover, .ui-dialog, .ui-dialog-backdrop')) return;
      const l = live.current;
      if (l.busy) return;
      if (l.changed()) void l.save(); else onClose();
    };
    // Escape closes it wherever the keys are, as the popover has no backdrop to hold them.
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as Element | null)?.closest?.('.ui-menu, .ui-dialog')) { e.preventDefault(); onClose(); } };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', escape); };
  }, [at, onClose]);
  // It grows in from what was clicked once it has its place: measured before, the click would fall outside it.
  const grown = useRef(false);
  useLayoutEffect(() => {
    if (grown.current || (at && !place) || !sheet.current) return;
    grown.current = true;
    growFrom(sheet.current, place?.side === 'left' ? 'left' : 'right');
  }, [place, at]);
  // A meeting link in the place or the notes: Join opens it.
  const joinAt = meetingLink(`${where}\n${notes}`);
  // Record meeting is for a meeting: a timed event with people invited or a place to be.
  const meeting = original != null && onMeeting !== undefined && isMeeting(original);
  const joins = (joinAt || (original?.meeting && onJoinCall)) ? (
    <>
      {joinAt && <button type="button" className="btn primary cal-join" title={joinAt} onClick={() => void window.mobius.browser.open(joinAt)}>Join</button>}
      {original?.meeting && onJoinCall && <button type="button" className="btn primary cal-join" title={`Join the team call in ${roomLabel(rooms, original.meeting)}`} onClick={() => { onClose(); onJoinCall(original.meeting!, roomName(rooms, original.meeting!)); }}>Join call</button>}
    </>
  ) : null;
  const goingAsk = you && (
    <>
      {original?.organizer && <p className="cal-going-from">Invitation from {original.organizer.name || original.organizer.email}</p>}
      <div className="cal-going" role="group" aria-label="Going?">
        <span aria-hidden="true">Going?</span>
        {/* aria-disabled, not disabled, while it is kept: a disabled button would drop the keyboard's focus. */}
        {GOING.map((g) => <button key={g.status} type="button" className="cal-going-btn" aria-pressed={going === g.status} aria-disabled={busy || undefined} onClick={() => void answer(g.status)}>{g.label}</button>)}
      </div>
    </>
  );
  const withThis = original ? original.with : editing.goesWith;
  const goesWith = withThis && withThis.length > 0 && (!original || onOpen) ? <GoesWith list={withThis} onOpen={!original ? undefined : (t) => { if (autosave) closeKeeping(); else onClose(); onOpen?.(t); }} /> : null;
  const form = (
      <form
        ref={sheet} className="cal-editor" data-pop={at ? true : undefined} data-side={place?.side ?? undefined}
        style={at ? { left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? undefined : 'hidden', ['--arrow' as string]: `${place?.arrow ?? 0}px` } : undefined}
        role={docked ? 'form' : 'dialog'} aria-modal={docked ? undefined : true} data-docked={docked || undefined} data-reading={reading || undefined} tabIndex={reading ? -1 : undefined} aria-label={reading || locked ? 'Event' : original ? 'Edit event' : 'New event'} onSubmit={(e) => void save(e)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.stopPropagation(); if (autosave) closeKeeping(); else onClose(); return; }
          if (reading) { if (e.key === 'Enter' && e.target === e.currentTarget && !locked) { e.preventDefault(); edit(); } return; }
          // The popover has no Save: Enter in a line of text keeps the change, as a click elsewhere does. A day or time
          // field takes its own Enter, to read what was typed.
          if (at && e.key === 'Enter' && !e.defaultPrevented && (e.target as HTMLElement).matches('input:not([type="checkbox"])')) {
            e.preventDefault();
            if (live.current.changed()) void save(); else onClose();
          }
        }}
      >
        {reading ? (
          <EventCard event={original} color={calendarColor(calendar.calendars, original.calendar)} join={joins} going={goingAsk} withThis={goesWith}
            repeats={!original.repeats ? undefined : repeatLabel(repeat)} alert={alert === null ? undefined : alertLabel(alert, allDay)}
            onEdit={locked ? undefined : edit} onPerson={onPerson} />
        ) : (
        <fieldset className="cal-editor-fields" disabled={locked}>
        <input ref={field} className="cal-editor-title" aria-label="Title" placeholder="New event" value={title} maxLength={200} required aria-describedby={said ? 'cal-editor-said' : undefined} onChange={(e) => { setTitle(e.target.value); if (!e.target.value) setAsWords(false); }} />
        {said && (
          <p id="cal-editor-said" className="cal-editor-said" role="status">
            <span>Named “{said.title}”</span>
            <button type="button" className="cal-editor-keep" title="Leave the day and time in the title" onClick={() => { setAsWords(true); field.current?.focus(); }}>Keep all the words</button>
          </p>
        )}
        {odd && <p className="cal-editor-said" role="status"><span>{odd}. Is the day right?</span></p>}
        <span className="cal-editor-where">
          <input className="cal-editor-place" aria-label="Place" placeholder="Add a place" value={where} maxLength={200} onChange={(e) => setWhere(e.target.value)} />
          {joins}
        </span>
        <input className="cal-editor-place" aria-label="Invite" placeholder="Invite people" list="cal-invite-people" autoComplete="off" value={invite} maxLength={2000} onChange={(e) => setInvite(e.target.value)} />
        <datalist id="cal-invite-people">{invitePeople.map((v) => <option key={v} value={v} />)}</datalist>
        {team && !allDay && !locked && (() => {
          const s0 = localDate(`${startDay}T${startTime}`).getTime();
          const e0 = localDate(`${endDay}T${endTime}`).getTime();
          const busyNow = othersBusy && e0 > s0 ? busyNames(othersInvited, othersBusy, s0, e0, team.me) : [];
          return (
            <div className="cal-busy-line">
              {busyNow.length > 0 ? <span className="cal-busy-then" role="status">Busy then: {busyNow.join(', ')}</span> : othersInvited.length > 0 && othersBusy ? <span className="cal-busy-then" data-free role="status">Everyone invited is free then</span> : <span />}
              <button type="button" className="cal-find-open" onClick={() => setFinding(true)}>Find a time…</button>
            </div>
          );
        })()}
        {(original?.attendees?.length ?? 0) > 0 && (
          <ul className="cal-invitees" aria-label="Answers">
            {original!.attendees!.map((p) => <li key={p.email}>{onPerson ? <button type="button" className="cal-invitee" title={`About ${p.name || p.email}`} onClick={() => onPerson(p)}>{p.name || p.email}</button> : (p.name || p.email)}{answerWord(p.status) && <span> · {answerWord(p.status)}</span>}</li>)}
          </ul>
        )}
        {goingAsk}
        <div className="cal-editor-group">
          <Switch className="cal-editor-row cal-editor-check" label="All day" checked={allDay} onChange={(on) => { setAllDay(on); if (alert !== null && on !== allDay) setAlert(null); }} />
          <div className="cal-editor-row">
            <span>Starts</span>
            <DateField label="Start day" hideLabel short quick={DAY_PICKS} value={localDate(startDay)} onChange={(d) => { if (!d) return; const v = isoDay(d); const was = localDate(startDay).getTime(); setStartDay(v); setEndDay(isoDay(new Date(localDate(endDay).getTime() + localDate(v).getTime() - was))); }} />
            {!allDay && <TimeField label="Start time" hideLabel placeholder="Time" value={minutesOf(startTime)} onChange={(m) => { if (m === null) return; const end = endAfterStart({ day: startDay, minutes: minutesOf(startTime) }, { day: endDay, minutes: minutesOf(endTime) }, m % 1440); setStartTime(fromMinutes(m % 1440)); setEndDay(end.day); setEndTime(fromMinutes(end.minutes)); }} />}
          </div>
          <div className="cal-editor-row">
            <span>Ends</span>
            <DateField label="End day" hideLabel short quick={DAY_PICKS} value={localDate(endDay)} onChange={(d) => { if (!d) return; const v = isoDay(d); setEndDay(v < startDay ? startDay : v); }} />
            {!allDay && <TimeField label="End time" hideLabel placeholder="Time" value={minutesOf(endTime)} from={startDay === endDay ? minutesOf(startTime) : null} boxLength={false} onChange={(m) => {
              if (m === null) return;
              // Past midnight from the start: the event ends the next day.
              if (m >= 1440) { setEndDay(isoDay(addDays(localDate(startDay), 1))); setEndTime(fromMinutes(m - 1440)); } else setEndTime(fromMinutes(m));
            }} />}
          </div>
          <div className="cal-editor-row"><span>Repeat</span>
            <Select label="Repeat" hideLabel value={repeat} onChange={(v) => { if (v === CUSTOM_REPEAT) setCustomRepeat(true); else setRepeat(v); }}
              choices={[...REPEAT_OPTIONS.map((r) => ({ value: r.id as string, label: r.name })),
                ...(isRule(repeat) ? [{ value: repeat, label: ruleWords(repeat) }] : []),
                ...(repeat === 'custom' ? [{ value: 'custom', label: 'Custom (set in another app)', disabled: true }] : []),
                { value: CUSTOM_REPEAT, label: 'Custom…' }]} />
          </div>
          {customRepeat && <CalendarRepeatDialog rule={isRule(repeat) ? repeat : null} start={startDay} onClose={() => setCustomRepeat(false)} onSet={setRepeat} />}
          <div className="cal-editor-row"><span>Alert</span>
            <Select label="Alert" hideLabel value={alert === null ? '' : String(alert)} onChange={(v) => setAlert(v === '' ? null : Number(v))}
              choices={[...(allDay ? DAY_ALERTS : TIMED_ALERTS).map((a) => ({ value: a.value === null ? '' : String(a.value), label: a.label })),
                ...(alert !== null && !(allDay ? DAY_ALERTS : TIMED_ALERTS).some((a) => a.value === alert) ? [{ value: String(alert), label: alertLabel(alert, allDay) }] : [])]} />
          </div>
          {(rooms.length > 0 || teamCall !== '') && (
            <div className="cal-editor-row"><span>Call</span>
              <Select label="Team call" hideLabel value={teamCall} onChange={setTeamCall} choices={teamCallChoices(rooms, teamCall)} />
            </div>
          )}
          {!original && writable.length > 1 && (
            <div className="cal-editor-row"><span>Calendar</span>
              <Select label="Calendar" hideLabel value={into} onChange={setInto} choices={writable.map((c) => ({ value: c, label: c }))} />
            </div>
          )}
          {original && docked && (
            <div className="cal-editor-row cal-editor-calendar"><span>Calendar</span>
              <span className="cal-editor-calendar-name"><span className="cal-swatch" aria-hidden="true" style={{ ['--swatch' as string]: calendarColor(calendar.calendars, original.calendar) }} />{original.calendar}</span>
            </div>
          )}
        </div>
        <textarea aria-label="Notes" placeholder="Notes" value={notes} maxLength={4000} rows={3} onChange={(e) => setNotes(e.target.value)} />
        </fieldset>
        )}
        {!reading && goesWith}
        {original?.clash !== undefined && <p className="cal-clash" role="alert">Double-booked: {original.calendar} was booked first for “{original.clash}”. Move this booking to another time.</p>}
        {locked && <p className="cal-editor-note">From {original.calendar}, a subscribed calendar: it can be read here but not changed.</p>}
        {calendar.message && <p className="tasks-message" role="alert">{calendar.message}</p>}
        {/* The popover keeps changes as they are made (a click elsewhere or Enter), and Escape takes them back: it needs
            no Cancel or Save, only Delete, as plain red words at its foot. */}
        {at || reading ? (
        <div className="cal-pop-foot">
          {original && !locked && <button type="button" className="cal-pop-delete" disabled={busy} onClick={() => void removeIt()}>Delete event</button>}
          <span className="spacer" />
          {meeting && <button type="button" className="btn cal-meeting" title="Open a note for this meeting and write down what is said" onClick={() => { onClose(); onMeeting?.(original!); }}>Record meeting</button>}
          {reading && onMore && <button type="button" className="strip-btn cal-more-to" aria-label="More for this event" aria-haspopup="menu" title="Duplicate, move, use in another app" onClick={(e) => { const at = e.currentTarget.getBoundingClientRect(); onMore(at.left, at.bottom + 4); }}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h.01M10 10h.01M15 10h.01" /></svg></button>}
          {reading && !locked && <button type="button" className="btn cal-edit" title="Change this event (Enter)" onClick={() => edit()}>Edit</button>}
          {reading && !at && <button type="button" className="btn" onClick={onClose}>Close</button>}
          {!reading && onDock && <button type="button" className="cal-dock" title="Edit this event in the Event panel, with more room" onClick={onDock}>More options<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg></button>}
        </div>
        ) : (
        docked ? (
        // The Event panel: one row, Record meeting on the left, Delete in red words and Save on the right; an event that
        // keeps its changes as they are made has Done in place of Save, and a quiet Saved once they are kept. Escape or
        // the panel's × closes it.
        <div className="cal-editor-actions" data-docked>
          {meeting && <button type="button" className="btn cal-meeting" title="Open a note for this meeting and write down what is said" onClick={() => { onClose(); onMeeting?.(original!); }}>Record meeting</button>}
          <span className="spacer" />
          {autosave && <span className="cal-editor-kept" role="status">{busy ? 'Saving…' : kept ? 'Saved' : ''}</span>}
          {original && !locked && <button type="button" className="cal-pop-delete" disabled={busy} onClick={() => void removeIt()}>Delete</button>}
          {autosave
            ? <button type="button" className="btn" onClick={closeKeeping}>Done</button>
            : !locked && <button type="submit" className="btn primary" disabled={busy || title.trim() === ''}>{original ? 'Save' : 'Add'}</button>}
        </div>
        ) : (
        <div className="cal-editor-actions">
          {meeting && <button type="button" className="btn cal-meeting" title="Open a note for this meeting and write down what is said" onClick={() => { onClose(); onMeeting?.(original!); }}>Record meeting</button>}
          {original && !locked && <button type="button" className="btn cal-delete" disabled={busy} onClick={() => void removeIt()}>Delete</button>}
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>{locked ? 'Close' : 'Cancel'}</button>
          {!locked && <button type="submit" className="btn primary" disabled={busy || title.trim() === ''}>{original ? 'Save' : 'Add'}</button>}
        </div>
        )
        )}
      </form>
  );
  // Find a time sits outside the sheet's form, so its keys (Escape, Enter) stay its own.
  const finder = finding && team ? (
    <FindTime people={invitedTeam} me={team.me} day={startDay} onClose={() => setFinding(false)}
      minutes={Math.max(15, Math.round((localDate(`${endDay}T${endTime}`).getTime() - localDate(`${startDay}T${startTime}`).getTime()) / 60_000) || 60)}
      onPick={(start) => {
        const length = Math.max(15 * 60_000, localDate(`${endDay}T${endTime}`).getTime() - localDate(`${startDay}T${startTime}`).getTime()) || 3600_000;
        const end = isoTime(new Date(localDate(start).getTime() + length));
        setStartDay(start.slice(0, 10)); setStartTime(start.slice(11, 16)); setEndDay(end.slice(0, 10)); setEndTime(end.slice(11, 16));
        setFinding(false);
      }} />
  ) : null;
  if (at) return <>{createPortal(<div className="cal-pop-layer">{form}</div>, document.body)}{finder}</>;
  if (docked) return <PanelTab id="event" name="Event" shown beside={title.trim() || 'New event'}>{form}{finder}</PanelTab>;
  return (
    <div className="cal-editor-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {form}
      {finder}
    </div>
  );
}

/** "Prep slides · Thu 12 Nov, 10:00" for a suggestion card. */
function suggestedWhen(s: CalendarSuggestion): string {
  const day = (text: string) => formatWith(localDate(text), { weekday: 'short', day: 'numeric', month: 'short' });
  if (s.allDay) return s.end && s.end !== s.start ? `${day(s.start)} – ${day(s.end)}` : day(s.start);
  return `${day(s.start)}, ${clock(s.start)}–${clock(s.end)}`;
}

type EditedSuggestion = { title: string; start: string; end: string; location: string };
const fieldsOf = (s: CalendarSuggestion): EditedSuggestion => ({ title: s.title, start: s.start, end: s.end || s.start, location: s.location });
/** What was changed in a suggestion and not kept yet: closing its pop-up loses nothing. */
const editedSuggestions = new Map<string, EditedSuggestion>();

/** A suggestion's fields, open for changing where it is shown: its title, its times and its place. */
function SuggestionFields({ value, allDay, onChange, onKeep }: { value: EditedSuggestion; allDay: boolean; onChange: (next: EditedSuggestion) => void; onKeep: () => void }) {
  const title = useRef<HTMLInputElement>(null);
  useEffect(() => { title.current?.focus(); title.current?.select(); }, []);
  // The length stays as it was when the start moves, as in an event's own editor.
  const startAt = (start: string) => {
    const by = localDate(value.end).getTime() - localDate(value.start).getTime();
    const end = new Date(localDate(start).getTime() + by);
    onChange({ ...value, start, end: allDay ? isoDay(end) : isoTime(end) });
  };
  const endAt = (end: string) => onChange({ ...value, end: end < value.start ? value.start : end });
  const enter = (e: ReactKeyboard<HTMLInputElement>) => { if (e.key === 'Enter' && !e.defaultPrevented) { e.preventDefault(); onKeep(); } };
  return (
    <div className="cal-suggest-pop-fields">
      <input ref={title} className="cal-editor-title" aria-label="Title" placeholder="New event" value={value.title} maxLength={200} onChange={(e) => onChange({ ...value, title: e.target.value })} onKeyDown={enter} />
      <input className="cal-editor-place" aria-label="Place" placeholder="Add a place" value={value.location} maxLength={200} onChange={(e) => onChange({ ...value, location: e.target.value })} onKeyDown={enter} />
      <div className="cal-editor-group">
      <div className="cal-editor-row">
        <span>Starts</span>
        <DateField label="Start day" hideLabel short quick={DAY_PICKS} value={localDate(value.start)} onChange={(d) => { if (d) startAt(`${isoDay(d)}${value.start.slice(10)}`); }} />
        {!allDay && <TimeField label="Start time" hideLabel placeholder="Time" value={minutesOf(value.start.slice(11, 16))} onChange={(m) => { if (m !== null) startAt(`${value.start.slice(0, 10)}T${fromMinutes(m % 1440)}`); }} />}
      </div>
      <div className="cal-editor-row">
        <span>Ends</span>
        <DateField label="End day" hideLabel short quick={DAY_PICKS} value={localDate(value.end)} onChange={(d) => { if (d) endAt(`${isoDay(d)}${value.end.slice(10)}`); }} />
        {!allDay && <TimeField label="End time" hideLabel placeholder="Time" value={minutesOf(value.end.slice(11, 16))} from={value.start.slice(0, 10) === value.end.slice(0, 10) ? minutesOf(value.start.slice(11, 16)) : null} boxLength={false} onChange={(m) => {
          if (m === null) return;
          // Past midnight from the start: it ends the next day.
          endAt(m >= 1440 ? `${isoDay(addDays(localDate(value.start), 1))}T${fromMinutes(m - 1440)}` : `${value.end.slice(0, 10)}T${fromMinutes(m)}`);
        }} />}
      </div>
      </div>
    </div>
  );
}

/** What Mobius suggests, opened from its dashed event: why, then Edit (its fields, in place), Discard (decline it), Try another or Keep (add it, as you changed it). */
function SuggestionPopover({ calendar, id, at, edit, onClose }: { calendar: CalendarState; id: string; at: DOMRect; /** Opened to be changed, from its menu. */ edit?: boolean | undefined; onClose: () => void }) {
  const s = calendar.suggestions.find((x) => x.id === id);
  const box = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [edited, setEdited] = useState<EditedSuggestion | null>(() => editedSuggestions.get(id) ?? (edit && s ? fieldsOf(s) : null));
  const change = (next: EditedSuggestion) => { editedSuggestions.set(id, next); setEdited(next); };
  useEffect(() => { if (!s) onClose(); }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!edited) box.current?.querySelector<HTMLElement>('button[data-kind="keep"]')?.focus(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // The day and time fields open their lists in a layer of their own, outside the box.
    const away = (e: PointerEvent) => { const t = e.target as Element | null; if (!box.current?.contains(t) && !t?.closest?.('.ui-menu, .ui-menu-positioner, .ui-popover')) onClose(); };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [onClose]);
  if (!s) return null;
  const answer = async (add: boolean) => {
    setBusy(true);
    // Kept, the dashed ghost turns solid in place; declined, it fades out. Then the change is made.
    const ghosts = [...document.querySelectorAll<HTMLElement>(`.calendar-page .cal-event[data-suggestion="${CSS.escape(s.id)}"]`)];
    await Promise.all(ghosts.map((g) => (add ? settleBy(g, 'data-keeping') : settleGone(g))));
    await (add ? calendar.accept(s.id, edited ? { ...edited, title: edited.title.trim() || s.title, location: edited.location.trim() } : undefined) : calendar.decline(s.id));
    editedSuggestions.delete(s.id);
    ghosts.forEach((g) => g.removeAttribute('data-keeping'));
    setBusy(false);
    onClose();
  };
  // Beside the event, on whichever side has room, and never off the window.
  const width = edited ? 340 : 300;
  const left = at.right + 10 + width < window.innerWidth ? at.right + 10 : Math.max(10, at.left - 10 - width);
  const top = Math.max(10, Math.min(window.innerHeight - (edited ? 330 : 200), at.top));
  return createPortal(
    <div ref={box} className="cal-suggest-pop" role="dialog" aria-label={`Suggested: ${s.title}`} style={{ left, top, width }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <div className="cal-suggest-pop-head"><span className="review-dot" aria-hidden="true" /><span>Suggested by Mobius</span></div>
      {edited ? <SuggestionFields value={edited} allDay={s.allDay} onChange={change} onKeep={() => { if (!busy) void answer(true); }} /> : (
        <>
          <b className="cal-suggest-pop-title">{s.title}</b>
          <span className="cal-suggest-pop-when">{suggestedWhen(s)} · {s.calendar}</span>
        </>
      )}
      {s.why && <p className="review-why">Why this: {s.why}</p>}
      <p className="cal-suggest-pop-note">Nothing is added until you keep it. Mobius never invites anyone.</p>
      <div className="cal-suggestion-actions" aria-busy={busy || undefined}>
        <ReviewActions onEdit={edited ? undefined : () => change(fieldsOf(s))} onKeep={() => answer(true)} onDiscard={() => answer(false)} keepTitle="Add it to your calendar" discardTitle="Decline it" />
      </div>
    </div>,
    document.body,
  );
}

/** A change just made that can be taken back, for a moment. */
type Undoable = { text: string; undo: () => Promise<unknown> };

/** The Calendar app: a day, a week or a month; events to open, drag, stretch and change; new ones swept out or typed in words. */
/** The review bar's line: the one event Mobius changed and its day, or how many and from when. */
function changeSaid(changed: readonly CalendarEvent[], first: CalendarEvent): string {
  const when = formatWith(localDate(first.start), { weekday: 'short', day: 'numeric', month: 'short' });
  return changed.length === 1
    ? `Mobius changed your calendar in its last turn: “${first.title}”, ${when}${first.allDay ? '' : ` at ${clock(first.start)}`}.`
    : `Mobius changed ${changed.length} events in its last turn, from ${when}.`;
}

const CALENDAR_TABS = [{ id: 'home', label: 'Home', key: 'H' }] as const;
function CalendarTabs() {
  useToolbarTabs(CALENDAR_TABS);
  return null;
}
const barText = (label: string, title: string, onClick: () => void) => (
  <button type="button" className="strip-btn bar-text-btn" title={title} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{label}</button>
);

/** The last Meet that opened an event, so coming back to Calendar does not open it again. */
let metFor = 0;
/** The same for New event (Ctrl+N): its box opens once for each press. */
let madeFor = 0;

export function CalendarPage({ calendar, newToken = 0, meetWith, review = null, working = false, onMeeting, show = null, me = [], onJoinCall, onOpen, onEmail }: { /** A new event asked for elsewhere: someone to invite, from Contacts, or time for a task. */ meetWith?: EventFor; /** Starts an email to these addresses. */ onEmail?: (to: string) => void; /** Opens what an event goes with. */ onOpen?: (t: HubTarget) => void; calendar: CalendarState; /** Joins an event's team call: opens Messages there. */ onJoinCall?: (meeting: CalendarMeeting, name: string) => void; newToken?: number; /** An event to open, by its id and day (from the Inbox's Answer); n changes to open it again. */ show?: { id: string; date: string; n: number } | null; /** The person's own addresses, to answer invitations they are on. */ me?: readonly string[]; /** Record an event's meeting: a note for it, listening. */ onMeeting?: (event: CalendarEvent) => void; /** Mobius's last turn changed these calendars, and it waits to be kept. */ review?: CalendarReview | null; /** Mobius's turn is still running: its changes are drawn as they come, and Keep waits for the end. */ working?: boolean }) {
  const one = useOneBar();
  // With no side bar (docs/design/desk.md) where you are in time and the views stand in the bar, where there is room.
  const wide = useWideWindow(1000), roomForSteps = useWideWindow(780);
  const desk = useNoSide() && one;
  const rooms = useTeamRooms();
  const [editing, setEditing] = useState<Editing | null>(null);
  // Person (right, hidden until someone on an event is picked): who they are, and their coming meetings.
  const [person, setPerson] = useState<CalendarPerson | null>(null);
  const showPerson = useShowPanelTab();
  // The Person panel comes forward once it is there; it goes with the event it came from.
  useEffect(() => { if (person) showPerson('person'); }, [person, showPerson]);
  useEffect(() => { if (!editing) setPerson(null); }, [editing]);
  const [undoable, setUndoable] = useState<Undoable | null>(null);
  const [problem, setProblem] = useState('');
  // Its line goes after a moment; Undo in the bar and Ctrl+Z have it until the next change.
  const [untold, setUntold] = useState<Undoable | null>(null);
  useEffect(() => { if (!undoable) return undefined; const t = window.setTimeout(() => setUntold(undoable), 10_000); return () => window.clearTimeout(t); }, [undoable]);
  // Another way of the space shown, or the real calendar again (useWays.ts): what could be undone, and an event open to
  // change, were in the one it came from.
  const wayShown = useRef<string | null>(null);
  useEffect(() => window.mobius.ways?.onChanged((change) => {
    if (change.showing === wayShown.current) return;
    wayShown.current = change.showing;
    setUndoable(null);
    setEditing((e) => (e && 'event' in e ? null : e));
  }), []);
  const takeBack = async () => { const u = undoable; setUndoable(null); await u?.undo(); };
  // From the Edit menu it is only for the calendar in sight.
  useUndoKeys('.calendar-page', () => { if (page.current?.getClientRects().length) void takeBack(); }, () => undefined);
  const [askScope, scopeDialog] = useScopeAsk();
  const deleted = (e: CalendarEvent, scope: RepeatScope = 'all') => {
    // One time of a series, or the times after it, can't be put back by adding an event: no undo is offered.
    if (e.repeats && scope !== 'all') { setUndoable(null); return; }
    const { calendar: into, title, start, location, notes } = e;
    setUndoable({ text: `Deleted “${title}”.`, undo: () => calendar.add(into, { title, start, end: draftEnd(e), location, notes, ...(e.repeat && e.repeat !== 'custom' ? { repeat: e.repeat } : e.repeat === 'custom' && isRule(e.rule) ? { repeat: e.rule } : {}) }) });
  };
  const move: MoveEvent = async (event, to) => {
    const scope = event.repeats ? await askScope('change', true, event.start) : 'all';
    if (!scope) return false;
    const ok = await calendar.update(event, scoped(event, to, scope));
    if (ok && scope === 'following') { setUndoable(null); return ok; }
    if (ok && scope === 'one') {
      setUndoable({ text: `Moved “${event.title}”.`, undo: () => calendar.update(event, scoped(event, { start: event.start, end: draftEnd(event) }, 'one')) });
    } else if (ok) {
      const day = (t: string) => formatWith(localDate(t), { weekday: 'short', day: 'numeric', month: 'short' });
      const said = event.allDay ? day(to.start) : sameDay(localDate(to.start), localDate(event.start)) ? clock(to.start) : `${day(to.start)}, ${clock(to.start)}`;
      setUndoable({ text: `Moved “${event.title}” to ${said}.`, undo: () => calendar.update(event, { start: event.start, end: draftEnd(event), ...(event.repeats ? { occurrence: to.start } : {}) }) });
    }
    return ok;
  };
  const [asking, setAsking] = useState<{ id: string; at: DOMRect; edit?: boolean } | null>(null);
  // The event picked out: the last one opened or clicked. Delete, Enter and Ctrl+D act on it, as in Calendar.
  const [selected, setSelected] = useState<string | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  // A suggestion in the grid opens nothing to edit: it opens beside itself, to be kept or declined.
  const open = (event: Shown, at?: DOMRect, edit = false) => {
    setSelected(keyOf(event));
    if (event.suggestion) setAsking({ id: event.suggestion.id, at: at ?? new DOMRect(window.innerWidth / 2, 120, 0, 0), ...(edit ? { edit } : {}) });
    else setEditing({ event, ...(at ? { at } : {}), ...(edit ? { edit } : {}) });
  };
  // A small window with the Desk on shows a day with the next one beside it.
  const days = desk && !wide && calendar.mode === 'day' ? dayAndNext(calendar.anchor) : daysFor(calendar.mode, calendar.anchor);
  const writable = calendar.calendars.filter((c) => !calendar.readOnly(c));
  const into = writable.find((c) => !calendar.hidden.has(c)) ?? writable[0] ?? 'Calendar';
  // Moving through time slides the view the way you went; switching views crossfades.
  const firstDay = days[0]?.getTime() ?? 0;
  const lastView = useRef({ mode: calendar.mode, from: firstDay });
  useLayoutEffect(() => {
    const was = lastView.current;
    lastView.current = { mode: calendar.mode, from: firstDay };
    if (was.mode === calendar.mode && was.from === firstDay) return;
    // Another view (Day, Week, Month, Year) crossfades in its place; the same view moved on in time slides.
    slideIn(page.current?.querySelector<HTMLElement>(':scope > .cal-time, :scope > .cal-month, :scope > .cal-year, :scope > .cal-agenda') ?? null, was.mode !== calendar.mode ? null : firstDay > was.from);
  }, [calendar.mode, firstDay]); // eslint-disable-line react-hooks/exhaustive-deps
  const create = () => setEditing({ start: newStart(calendar.anchor), allDay: false });
  useEffect(() => { if (newToken && madeFor !== newToken) { madeFor = newToken; create(); } }, [newToken]); // eslint-disable-line react-hooks/exhaustive-deps
  // Meet, pressed in Contacts: a new event with them already invited. Or time for something else in Mobius: named, on its
  // day, going with it.
  useEffect(() => {
    if (!meetWith || (!meetWith.who && !meetWith.title) || metFor === meetWith.n) return;
    metFor = meetWith.n;
    const on = meetWith.day ? localDate(meetWith.day) : calendar.anchor;
    if (meetWith.day) calendar.setAnchor(on);
    setEditing({ start: newStart(on), allDay: false, ...(meetWith.who ? { invite: meetWith.who } : {}), ...(meetWith.title ? { title: meetWith.title } : {}), ...(meetWith.with ? { goesWith: meetWith.with } : {}) });
  }, [meetWith?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  // Lines from another app ("Use in…"): a new event with what they say, for the person to look over and add.
  useHanded('calendar', 'new', calendar.calendars.length > 0, (what) => {
    const { start, end, ...said } = eventOf(what);
    if (start) calendar.setAnchor(dayOf(start));
    setEditing({ start: start ?? newStart(calendar.anchor), ...(start ? { end } : {}), ...said });
  });
  // Open the event asked for once its day has been read.
  const shownFor = useRef(0);
  useEffect(() => {
    if (!show || shownFor.current === show.n) return;
    const event = calendar.events.find((e) => e.id === show.id && e.start.startsWith(show.date));
    if (!event) return;
    shownFor.current = show.n;
    open(event);
  }, [show, calendar.events]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new event being made is drawn on the grid where it will go, until it is added or let go: as its box has it now, so
  // the block moves as the day and time are changed or typed.
  const [placed, setPlaced] = useState<Pending | null>(null);
  // Or as it is said in the field at the foot.
  const [saying, setSaying] = useState<Pending | null>(null);
  const pending = editing && !('event' in editing) ? placed : desk && !editing ? saying : null;

  /** What is on screen for a picked-out key, and where it is drawn, for the editor to open beside. */
  const find = (key: string | null) => (key ? onScreen(calendar).find((e) => keyOf(e) === key) : undefined);
  const rectOf = (key: string) => page.current?.querySelector(`.cal-event[data-key="${CSS.escape(key)}"]`)?.getBoundingClientRect();
  const removeEvent = async (event: Shown) => {
    setSelected(null);
    if (event.suggestion) { await calendar.decline(event.suggestion.id); return; }
    if (!movable(calendar, event)) return;
    const scope = event.repeats ? await askScope('delete', true, event.start) : 'all';
    if (scope && await calendar.remove(event, scope)) deleted(event, scope);
  };
  /** A copy at the same time, in the same calendar, or the first that can take it when that one is read only. */
  const duplicate = async (event: Shown) => {
    if (event.suggestion) return;
    const to = calendar.readOnly(event.calendar) || event.readOnly ? into : event.calendar;
    const made = await calendar.add(to, { title: event.title, start: event.start, end: draftEnd(event), location: event.location, notes: event.notes });
    if (!made) return;
    setSelected(keyOf(made));
    setUndoable({ text: `Duplicated “${event.title}”.`, undo: () => calendar.remove(made) });
  };
  /** Into another calendar: added there, then taken out of this one. A repeating event stays, as its first time is not on screen. */
  const moveTo = async (event: Shown, to: string) => {
    const draft: CalendarDraft = { title: event.title, start: event.start, end: draftEnd(event), location: event.location, notes: event.notes };
    const made = await calendar.add(to, draft);
    if (!made) return;
    if (!(await calendar.remove(event))) { await calendar.remove(made); return; }
    setSelected(keyOf(made));
    setUndoable({ text: `Moved “${event.title}” to ${to}.`, undo: async () => { if (await calendar.add(event.calendar, draft)) await calendar.remove(made); } });
  };
  /** A task to get ready for an event, due that day and kept beside it. */
  const prepare = async (event: Shown) => {
    const tasks = window.mobius.tasks;
    if (!tasks) return;
    const text = prepareWords(event.title);
    const made = await tasks.add(DEFAULT_LIST_NAME, text, event.start.slice(0, 10), { from: { kind: 'event', id: `${event.start.slice(0, 10)}/${event.id}`, title: event.title } }).catch(() => null);
    if (!made || isNotesFailure(made)) { setUndoable(null); setProblem(made ? made.message : 'The task could not be added.'); return; }
    setProblem('');
    // The event keeps its task where that tells no one: an account's server may email the guests about any change.
    const kept = event.with ?? [];
    const linked = movable(calendar, event) && !event.repeats && !calendar.sources.some((s) => s.name === event.calendar && s.account)
      ? await calendar.update(event, { with: [...kept, { kind: 'task', id: taskId(DEFAULT_LIST_NAME, text), title: text }] }) : null;
    setUndoable({ text: `Added “${text}” to Tasks.`, undo: async () => {
      const now = await tasks.read(DEFAULT_LIST_NAME);
      const task = isNotesFailure(now) ? null : now.tasks.filter((t) => t.text === text && !t.done).at(-1);
      if (task) await tasks.remove(DEFAULT_LIST_NAME, task.line, task.text);
      if (linked) await calendar.update(event, { with: kept });
    } });
  };
  const eventMenu = (event: Shown, x: number, y: number) => {
    setSelected(keyOf(event));
    const guests = guestsOf(event, me);
    const items: ContextMenuItem[] = event.suggestion
      ? [
        { label: 'Edit', run: () => open(event, rectOf(keyOf(event)), true) },
        { label: 'Keep', run: () => void calendar.accept(event.suggestion!.id) },
        { label: 'Discard', run: () => void calendar.decline(event.suggestion!.id) },
      ]
      : [
        { action: 'open', label: movable(calendar, event) ? 'Open' : 'Show details', keys: 'Enter', run: () => open(event, rectOf(keyOf(event))) },
        { action: 'duplicate', keys: 'Ctrl+D', run: () => void duplicate(event) },
        ...(event.meeting && onJoinCall ? [{ label: 'Join call', run: () => onJoinCall(event.meeting!, roomName(rooms, event.meeting!)) }] : []),
        ...(onMeeting ? [{ label: 'Record meeting', run: () => onMeeting(event) }] : []),
        ...(onEmail && guests.length > 0 ? [{ label: guests.length === 1 ? `Email ${guests[0]!.name || guests[0]!.email}` : `Email all ${guests.length} guests`, run: () => onEmail(guests.map((p) => p.email).join(', ')) }] : []),
        ...(window.mobius.tasks && event.start.slice(0, 10) >= isoDay(new Date()) && !event.with?.some((w) => w.kind === 'task' && w.id === taskId(DEFAULT_LIST_NAME, prepareWords(event.title))) ? [{ label: 'Make a task to prepare', run: () => void prepare(event) }] : []),
        { label: 'Use in…', run: () => useIn([eventParcel(event)]) },
        { label: 'Show day beside', run: () => showPiece('calendar.day', event.start.slice(0, 10) === isoDay(new Date()) ? 'today' : event.start.slice(0, 10)) },
        ...(movable(calendar, event) && !event.repeats
          ? writable.filter((c) => c !== event.calendar).map((c, i) => ({ action: 'move' as const, label: `Move to ${c}`, separated: i === 0, run: () => void moveTo(event, c) }))
          : []),
        ...(movable(calendar, event) ? [{ action: 'delete' as const, keys: 'Delete', danger: true, separated: true, run: () => void removeEvent(event) }] : []),
      ];
    setMenu({ x, y, label: event.title, items });
  };
  const slotMenu = ({ day, minutes, rect }: { day: Date; minutes: number | null; rect: DOMRect }, x: number, y: number) => {
    setSelected(null);
    const dayName = formatWith(day, { weekday: 'short', day: 'numeric', month: 'short' });
    const items: ContextMenuItem[] = [
      minutes === null
        ? { label: `New event on ${dayName}`, run: () => setEditing({ start: `${isoDay(day)}T09:00`, allDay: false, at: rect }) }
        : { label: `New event at ${clock(atMinutes(day, minutes))}`, run: () => setEditing({ start: atMinutes(day, minutes), end: atMinutes(day, minutes + calendarPrefs().length), allDay: false, at: rect }) },
      { label: 'New all-day event', run: () => setEditing({ start: isoDay(day), allDay: true, at: rect }) },
      // The day as a piece, beside whatever app is open next.
      { label: 'Show day beside', separated: true, run: () => showPiece('calendar.day', sameDay(day, new Date()) ? 'today' : isoDay(day)) },
    ];
    setMenu({ x, y, label: dayName, items });
  };
  // What Mobius's last turn changed: drawn dashed until kept, and the calendar opens where the first of it is.
  const proposal = useCalendarReview(review, calendar.events);
  const proposed = useMemo(() => new Set(proposal.changed.map((e) => e.id)), [proposal.changed]);
  const firstChange = proposal.changed.find((e) => e.start >= isoDay(new Date())) ?? proposal.changed[0];
  const showChange = () => { if (firstChange) calendar.setAnchor(localDate(firstChange.start)); };
  const shownChange = useRef('');
  useEffect(() => {
    if (!firstChange || !review) return;
    const mark = `${review.conversation}|${firstChange.id}|${firstChange.start}`;
    if (shownChange.current === mark) return;
    shownChange.current = mark;
    if (!days.some((d) => sameDay(d, localDate(firstChange.start)))) calendar.setAnchor(localDate(firstChange.start));
  }, [firstChange, review]); // eslint-disable-line react-hooks/exhaustive-deps
  const picking: Picking = { selected, me, onMenu: eventMenu, proposed };
  // In Day and Week, Mobius's change answers from a bar floating under the event itself; elsewhere, from the bar on top.
  const changeOnGrid = !!firstChange && !firstChange.allDay && (calendar.mode === 'day' || calendar.mode === 'week') && days.some((d) => sameDay(d, localDate(firstChange.start)));

  // Keys as in other calendars: T for today, arrows back and forward, D, W and M for the view, N for a new event, Q for a quick one.
  const page = useRef<HTMLElement>(null);
  useArrivals(page, `${calendar.mode} ${firstDay}`, calendar.made, 'down', (root, key) => root.querySelector(`[data-key="${CSS.escape(key)}"]`));
  // Quick event, opened by Q or from the Calendar menu.
  const [quick, setQuick] = useState(false);
  const closeQuick = useCallback(() => setQuick(false), []);
  useEffect(() => onCommand('quick-event', () => setQuick(true)), []);
  const [viewSettings, setViewSettings] = useState(false);
  useEffect(() => onCommand('calendar-view-settings', () => setViewSettings(true)), []);
  // Print: the shown week, month or day on paper (CalendarPrint), laid out once, then the print dialog.
  const [printing, setPrinting] = useState(false);
  useEffect(() => onCommand('calendar-print', () => setPrinting(true)), []);
  useEffect(() => onPrintKey(() => document.querySelector('.calendar-page'), () => setPrinting(true)), []);
  useEffect(() => {
    if (!printing) return undefined;
    const t = window.setTimeout(() => { window.print(); setPrinting(false); }, 150);
    return () => window.clearTimeout(t);
  }, [printing]);
  const keys = useRef({ calendar, editing, create, selected, find, open, rectOf, removeEvent, duplicate, menu });
  keys.current = { calendar, editing, create, selected, find, open, rectOf, removeEvent, duplicate, menu };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { calendar: c, editing: ed, create: make, selected: key, find: lookUp, open: show, rectOf: where, removeEvent: drop, duplicate: copy, menu: m } = keys.current;
      if (e.defaultPrevented || e.altKey || ed || m || !page.current?.isConnected) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"], [role="radiogroup"], [aria-modal="true"], .ui-menu') || document.querySelector('[aria-modal="true"]')) return;
      const k = e.key.toLowerCase();
      const picked = lookUp(key);
      if ((e.ctrlKey || e.metaKey) && k === 'd' && picked) { e.preventDefault(); void copy(picked); return; }
      if (e.metaKey || e.ctrlKey) return;
      if (picked && (e.key === 'Delete' || e.key === 'Backspace')) void drop(picked);
      // Enter on a focused button (an event, a day) presses that button; only Enter elsewhere opens the one picked out.
      else if (picked && e.key === 'Enter' && !t?.closest('button, a')) show(picked, where(key!));
      else if (key && e.key === 'Escape') setSelected(null);
      else if (k === 't') c.setAnchor(new Date());
      else if (e.key === 'ArrowLeft') c.setAnchor(step(c.mode, c.anchor, -1));
      else if (e.key === 'ArrowRight') c.setAnchor(step(c.mode, c.anchor, 1));
      else if (k === 'd') c.setMode('day');
      else if (k === 'w') c.setMode('week');
      else if (k === 'm') c.setMode('month');
      else if (k === 'y') c.setMode('year');
      else if (k === 'a') c.setMode('agenda');
      else if (k === 'n') make();
      else if (k === 'q') setQuick(true);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pickedEvent = editing ? undefined : find(selected);
  const today = <button type="button" className="btn cal-today" title="Today (T)" onClick={() => calendar.setAnchor(new Date())}>Today</button>;
  const by = (to: -1 | 1) => (
    <button type="button" className="strip-btn" aria-label={`${to < 0 ? 'Previous' : 'Next'} ${calendar.mode}`} title={to < 0 ? 'Back (←)' : 'Forward (→)'} onClick={() => calendar.setAnchor(step(calendar.mode, calendar.anchor, to))}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d={to < 0 ? 'm12 5-5 5 5 5' : 'm8 5 5 5-5 5'} /></svg>
    </button>
  );
  // In the bar, Today stands between back and forward; the smallest window has it alone, with the days under the name.
  const steps = <div className="cal-step" role="group" aria-label="Go to">{desk ? roomForSteps ? <>{by(-1)}{today}{by(1)}</> : today : <>{today}{by(-1)}{by(1)}</>}</div>;
  // A small window names the view it shows, and a press lists them all.
  const shows = MODES.find((m) => m.id === calendar.mode)!.name;
  const views = desk && !wide
    ? <Menu label="View" entries={MODES.map((m) => ({ label: m.name, keys: m.keys, checked: m.id === calendar.mode, run: () => calendar.setMode(m.id) }))}
        trigger={<button type="button" className="btn cal-view-pick" aria-label={`View: ${shows}`} title="Choose the view">{shows}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 4.75 6 7.25l2.5-2.5" /></svg></button>} />
    : <ViewSwitch label="View" views={MODES} value={calendar.mode} onChange={calendar.setMode} />;
  // Said in words at the foot: the calendar goes to it, and it can be taken back.
  const [reveal, setReveal] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => { if (quick && desk) { setQuick(false); setAsked((n) => n + 1); } }, [quick, desk]);
  const canTakeBack = (made: CalendarEvent) => {
    if (!days.some((d) => sameDay(d, localDate(made.start)))) calendar.setAnchor(localDate(made.start));
    setUndoable({ text: `Added “${made.title}”.`, undo: () => calendar.remove(made) });
  };
  const added = (made: CalendarEvent) => {
    canTakeBack(made);
    setSelected(keyOf(made));
    setReveal(keyOf(made));
  };
  const joinOf: JoinOf = (event) => {
    const link = meetingLink(`${event.location}\n${event.notes}`), call = event.meeting;
    return link ? () => void window.mobius.browser.open(link) : call && onJoinCall ? () => onJoinCall(call, roomName(rooms, call)) : null;
  };
  const quickEntry = quick && !desk && <QuickEvent calendar={calendar} into={into} choices={writable} onAdded={(made) => { setQuick(false); canTakeBack(made); }} onClose={closeQuick} {...(one ? { onDetails: (said: { title: string; into: string }) => { setQuick(false); setEditing({ start: newStart(calendar.anchor), allDay: false, said }); } } : {})} />;
  return (
    <LightTasks><DeskLook.Provider value={desk}><section className="calendar-page" aria-label="Calendar" ref={page} data-desk={desk || undefined}>
      {one ? (
        <>
          <CalendarBar atFoot={desk} onAdd={() => setQuick(true)} onAddDetails={create} picked={pickedEvent && !pickedEvent.suggestion ? {
            readOnly: !movable(calendar, pickedEvent), onOpen: () => open(pickedEvent, rectOf(keyOf(pickedEvent)), movable(calendar, pickedEvent)), onDuplicate: () => void duplicate(pickedEvent), onUse: () => useIn([eventParcel(pickedEvent)]),
            calendars: movable(calendar, pickedEvent) && !pickedEvent.repeats ? writable.filter((c) => c !== pickedEvent.calendar) : [], onMove: (to) => void moveTo(pickedEvent, to),
            onRecord: onMeeting ? () => onMeeting(pickedEvent) : null, onDelete: () => void removeEvent(pickedEvent),
            call: pickedEvent.meeting && onJoinCall ? { room: roomLabel(rooms, pickedEvent.meeting), run: () => onJoinCall(pickedEvent.meeting!, roomName(rooms, pickedEvent.meeting!)) } : null,
          } : null} />
          {desk && <ToolbarControls label="Calendar view" tab={ONE_BAR}><div className="one-bar-field cal-bar" data-least={wide ? 520 : 240}>{steps}{views}</div></ToolbarControls>}
          {!desk && <CalendarOver>{steps}{views}{quickEntry}</CalendarOver>}
        </>
      ) : (
        <>
      <ToolbarControls label="Calendar">
        <div className="cal-tools">
          <div className="cal-tools-row">
          {steps}
          {views}
          <button type="button" className="strip-btn bar-tool-btn cal-new" aria-label="New event" title="New event (Q): say it in words" aria-expanded={quick} onClick={() => setQuick(true)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 5v10M5 10h10" /></svg><span>Event</span></button>
          {quickEntry}
          </div>
        </div>
      </ToolbarControls>
      <CalendarTabs />
        </>
      )}
      {viewSettings && <CalendarViewDialog onClose={() => setViewSettings(false)} />}
      {printing && <CalendarPrint mode={calendar.mode} anchor={calendar.anchor} events={calendar.events} colors={(name) => calendarColor(calendar.calendars, name)} />}
      {/* The event picked out: its everyday actions beside the calendar's own, so moving through time stays in reach. */}
      {!one && pickedEvent && !pickedEvent.suggestion && (
        <ToolbarControls label="Event">
          {barText(movable(calendar, pickedEvent) ? 'Open' : 'Details', 'Open the event (Enter)', () => open(pickedEvent, rectOf(keyOf(pickedEvent))))}
          {barText('Duplicate', 'Duplicate the event (Ctrl+D)', () => void duplicate(pickedEvent))}
          {pickedEvent.meeting && onJoinCall && barText('Join call', `Join the team call in ${roomLabel(rooms, pickedEvent.meeting)}`, () => onJoinCall(pickedEvent.meeting!, roomName(rooms, pickedEvent.meeting!)))}
          {onMeeting && barText('Record meeting', 'A note for this meeting, listening', () => onMeeting(pickedEvent))}
          {movable(calendar, pickedEvent) && barText('Delete', 'Delete the event (Delete)', () => void removeEvent(pickedEvent))}
        </ToolbarControls>
      )}
      {review && firstChange && !working && !changeOnGrid && (
        <div className="note-review cal-review" role="status">
          <span className="review-dot" aria-hidden="true" />
          <span className="note-review-text">{changeSaid(proposal.changed, firstChange)}<WhyThis conversation={review.conversation} /></span>
          <button type="button" className="btn" title="Go to the day of the change" onClick={showChange}>Show</button>
          <ReviewActions onKeep={proposal.keep} onDiscard={proposal.discard} keepTitle="Keep what Mobius changed in your calendar in that turn" discardTitle="Put your calendar back as it was before that turn" />
          {proposal.problem && <span className="review-problem" role="alert">{proposal.problem}</span>}
        </div>
      )}
      {(calendar.message || problem) && !editing && <p className="tasks-message" role="alert">{calendar.message || problem}</p>}
      {calendar.mode === 'year'
        ? <YearGrid calendar={calendar} />
        : calendar.mode === 'agenda'
        ? <AgendaList calendar={calendar} days={days} onOpen={open} picking={picking} />
        : calendar.mode === 'month'
        ? <MonthGrid calendar={calendar} days={days} onNew={setEditing} onOpen={open} onMove={move} picking={picking} onSlotMenu={slotMenu} onEmpty={() => setSelected(null)} />
        : <TimeGrid calendar={calendar} days={days} onNew={setEditing} onOpen={open} onMove={move} picking={picking} pending={pending} onSlotMenu={slotMenu} onEmpty={() => setSelected(null)}
            small={!wide} joinOf={joinOf} reveal={reveal}
            change={changeOnGrid && firstChange && review ? { id: firstChange.id, bar: (
              <ChangeBar floating who={changeSaid(proposal.changed, firstChange)} why={<WhyThis conversation={review.conversation} />} problem={proposal.problem}
                onKeep={proposal.keep} onDiscard={proposal.discard} keepTitle="Keep what Mobius changed in your calendar in that turn" discardTitle="Put your calendar back as it was before that turn" />
            ) } : null} />}
      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={menu.label} items={menu.items} onClose={() => setMenu(null)} />, document.body)}
      {undoable && <ToolbarUndoFrom undo={() => void takeBack()} canRedo={false} />}
      {undoable && undoable !== untold && <UndoToast text={undoable.text} onUndo={() => void takeBack()} onDismiss={() => setUntold(undoable)} />}
      {/* Closing one suggestion never closes the next: its answer can finish after another was opened. */}
      {asking && <SuggestionPopover key={asking.id} calendar={calendar} id={asking.id} at={asking.at} edit={asking.edit} onClose={() => { const id = asking.id; setAsking((a) => (a?.id === id ? null : a)); }} />}
      {scopeDialog}
      {editing && <EventEditor key={'event' in editing ? editing.event.id + editing.event.start : editing.start} calendar={calendar} me={me} editing={editing} onClose={() => setEditing(null)} onDeleted={deleted} onAdded={canTakeBack} onChanged={() => setUndoable(null)} onPlaced={setPlaced} askScope={askScope} onMeeting={onMeeting} {...(desk && 'event' in editing ? { onMore: (x: number, y: number) => { const event = editing.event; setEditing(null); eventMenu(event, x, y); } } : {})} rooms={rooms} {...(onJoinCall ? { onJoinCall } : {})} {...(onOpen ? { onOpen } : {})} onDock={() => setEditing((e) => (e ? { ...e, docked: true } : e))} onPerson={setPerson} />}
      {/* Person: only once someone invited is picked (from their name on the event), so an event's page stands alone. */}
      {person && <PanelTab id="person" name="Person" shown><ContactPanel person={person} empty="Pick someone invited to an event to see who they are." onOpenEvent={(event) => setEditing({ event })} /></PanelTab>}
      {desk && <CalendarFoot calendar={calendar} into={into} choices={writable} focus={asked} onSaid={setSaying} onAdded={added} onTakeBack={() => void takeBack()} onDetails={(said) => setEditing({ start: newStart(calendar.anchor), allDay: false, said })} />}
    </section></DeskLook.Provider></LightTasks>
  );
}

/**
 * The Calendar day piece (docs/design/pieces.md): one day's events beside any app, as a list a narrow panel can hold,
 * with Mobius's suggestions dashed where they would go and answered in place. ‹ and › step the day; a row opens the
 * event in Calendar. The shell draws its header (the day, Open in Calendar, Put away).
 */
export function CalendarDayPiece({ calendar, day: item, onDay, onOpen }: { calendar: CalendarState; /** "today", or a day as YYYY-MM-DD. */ day: string; /** Steps the piece to another day (its header names it). */ onDay: (day: string) => void; onOpen: (date: string, id?: string) => void }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(t); }, []);
  const day = item === 'today' ? now : localDate(item);
  const stepTo = (by: number) => { const next = addDays(day, by); onDay(sameDay(next, now) ? 'today' : isoDay(next)); };
  const iso = isoDay(day);
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  useEffect(() => {
    let live = true;
    void shownCalendar()?.events(iso, iso).then((got) => { if (live) setEvents(isNotesFailure(got) ? [] : got); });
    return () => { live = false; };
  }, [iso, calendar.events]);
  const shown: Shown[] = eventsOn([...(events ?? []).filter((e) => !calendar.hidden.has(e.calendar)), ...calendar.suggestions.map(asShown)], day);
  const when = (e: Shown) => (e.allDay ? 'All day' : `${clock(e.start)} – ${clock(e.end)}`);
  return (
    <div className="cal-piece">
      <div className="cal-piece-bar">
        <h3 className="cal-piece-day" aria-live="polite">{formatWith(day, { weekday: 'long' })}<span>{formatWith(day, { day: 'numeric', month: 'long' })}</span></h3>
        <button type="button" className="strip-btn" aria-label="Day before" title="Day before" onClick={() => stepTo(-1)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m12 5-5 5 5 5" /></svg></button>
        {!sameDay(day, now) && <button type="button" className="strip-btn cal-piece-today" onClick={() => onDay('today')}>Today</button>}
        <button type="button" className="strip-btn" aria-label="Day after" title="Day after" onClick={() => stepTo(1)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg></button>
      </div>
      {events === null ? <div className="cal-loading" aria-hidden="true">{[0, 1, 2].map((i) => <span key={i} className="cal-loading-bar" />)}</div>
        : shown.length === 0 ? <p className="cal-piece-empty">Nothing planned.</p> : (
          <ul className="cal-piece-list" aria-label={`Events on ${formatWith(day, { weekday: 'long', day: 'numeric', month: 'long' })}`}>
            {shown.map((e) => (
              <li key={keyOf(e)} className="cal-piece-event" data-proposed={e.suggestion ? true : undefined} style={{ ['--event' as string]: calendarColor(calendar.calendars, e.calendar) }}>
                <button type="button" className="cal-piece-open" disabled={!!e.suggestion} title={e.suggestion ? e.suggestion.why : `Open “${e.title}” in Calendar`} onClick={() => onOpen(iso, e.id)}>
                  <span className="cal-piece-title">{e.title || 'New event'}</span>
                  <span className="cal-piece-when">{when(e)}{e.location ? ` · ${e.location}` : ''}</span>
                </button>
                {e.suggestion && (
                  <span className="cal-piece-answer">
                    <button type="button" className="btn" onClick={() => void calendar.accept(e.suggestion!.id)}>Add</button>
                    <button type="button" className="btn btn-quiet" onClick={() => void calendar.decline(e.suggestion!.id)}>No thanks</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

/** The parts of a day outside working hours, as bands down its column. */
function workShade(day: Date, hourPx: number): { top: number; height: number }[] {
  const p = calendarPrefs();
  if (!p.workDays.includes(day.getDay())) return [{ top: 0, height: 24 * hourPx }];
  const px = (m: number) => (m / 60) * hourPx;
  return [{ top: 0, height: px(p.workStart) }, { top: px(p.workEnd), height: px(24 * 60 - p.workEnd) }].filter((b) => b.height > 0);
}
