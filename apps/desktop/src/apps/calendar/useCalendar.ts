import { useCallback, useEffect, useRef, useState } from 'react';
import { marksOf } from '../../common/time/task-days';
import { isNotesFailure, type Contact, type CalendarAccount, type CalendarDraft, type CalendarEvent, type CalendarSource, type CalendarSuggestion, type NotesFailure, type RepeatScope, type TaskItem } from '@mobius/shared';
import { BIRTHDAYS, birthdayAlert, birthdayEvents, setBirthdayAlert } from './birthday-events';
import { addDays, CALENDAR_ACCOUNTS_EVENT, daysFor, hiddenCalendars, isoDay, keepHidden, keyOf, onCalendarColors, onCalendarPrefs, setCalendarColor, suggestedId, type CalendarMode } from '../../common/time/calendar-view';

const MODE_KEY = 'mobius.calendar.mode';
/** Whether tasks with a day are shown on their days, per device; shown unless turned off. */
const TASKS_KEY = 'mobius.calendar.tasks';
/** A task from Tasks with a day: the one it is planned for, its deadline, or both. */
export interface DueTask { list: string; task: TaskItem }
function rememberedMode(): CalendarMode {
  try {
    const v = window.localStorage.getItem(MODE_KEY);
    if (v === 'day' || v === 'week' || v === 'month' || v === 'year' || v === 'agenda') return v;
  } catch { /* Nothing kept. */ }
  return 'week';
}

/** The Calendar app's state: the calendars, the days on screen and their events, and changes that show at once. */
export function useCalendar() {
  const api = window.mobius.calendar;
  // Its events, with the way of the space being tried over them (docs/design/both-ways.md).
  const here = api?.shown ?? api;
  const [calendars, setCalendars] = useState<string[]>([]);
  const [sources, setSources] = useState<CalendarSource[]>([]);
  const [accounts, setAccounts] = useState<CalendarAccount[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [suggestions, setSuggestions] = useState<CalendarSuggestion[]>([]);
  const [mode, setModeState] = useState<CalendarMode>(rememberedMode);
  const setMode = useCallback((m: CalendarMode) => { setModeState(m); try { window.localStorage.setItem(MODE_KEY, m); } catch { /* Not kept. */ } }, []);
  /** Shows one day without remembering the view, for Mobius's changes beside the chat, where a week is too narrow to read. */
  const showDay = useCallback((day: Date) => { setModeState('day'); setAnchor(day); }, []);
  /** The view the person last chose, after `showDay`. */
  const showChosen = useCallback(() => setModeState(rememberedMode()), []);
  const [anchor, setAnchor] = useState(() => new Date());
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(hiddenCalendars);
  // A colour chosen in the calendar's menu draws everything again in it.
  const [colors, setColors] = useState(0);
  useEffect(() => onCalendarColors(() => setColors((n) => n + 1)), []);
  // Calendar's view settings (first day, weekends, week numbers, second time zone): a change redraws and rereads.
  const [view, setView] = useState(0);
  useEffect(() => onCalendarPrefs(() => setView((n) => n + 1)), []);
  const [message, setMessage] = useState('');
  // The times of events (keyOf) Mobius last put on the days shown, to be seen arriving (arrive.ts).
  const [made, setMade] = useState<ReadonlySet<string>>(new Set());
  const [showTasks, setShowTasks] = useState(() => { try { return window.localStorage.getItem(TASKS_KEY) !== 'off'; } catch { return true; } });
  const toggleTasks = useCallback(() => setShowTasks((on) => { try { window.localStorage.setItem(TASKS_KEY, on ? 'off' : 'on'); } catch { /* Not kept. */ } return !on; }), []);
  const [due, setDue] = useState<DueTask[]>([]);
  // Everyone in Contacts with a birthday, shown in Birthdays (birthday-events.ts), and the alert they get.
  const contactsApi = window.mobius.contacts;
  const [people, setPeople] = useState<Contact[]>([]);
  const [birthdayAlerting, setBirthdayAlerting] = useState(birthdayAlert);
  const chooseBirthdayAlert = useCallback((minutes: number | null) => { setBirthdayAlert(minutes); setBirthdayAlerting(minutes); }, []);
  const loadPeople = useCallback(async () => {
    const got = await contactsApi?.list();
    if (got && !isNotesFailure(got)) setPeople(got.filter((c) => c.birthday || c.anniversary));
  }, [contactsApi]);
  useEffect(() => {
    if (!contactsApi) return undefined;
    const load = () => { void loadPeople(); };
    return contactsApi.onChanged(load);
  }, [contactsApi]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = useRef({ mode, anchor, events, suggestions });
  live.current = { mode, anchor, events, suggestions };
  /** The days `events` are of. */
  const daysRead = useRef('');

  // Only the newest read may set the events: an add reads the old days, then going to the new event's day reads again,
  // and the first answer can arrive last.
  const reads = useRef(0);
  const read = useCallback(async (byMobius: boolean) => {
    if (!api) return [];
    const mine = ++reads.current;
    const days = daysFor(live.current.mode, live.current.anchor, true);
    // Day has the next one too: a small window shows it beside (calendar-desk.ts).
    const last = live.current.mode === 'day' ? addDays(days[0]!, 1) : days[days.length - 1]!;
    const [names, got, where, kept, waiting] = await Promise.all([api.calendars(), (here ?? api).events(isoDay(days[0]!), isoDay(last)), api.sources(), api.accounts(), api.suggestions()]);
    // Contacts read again with the events: at start the address book may not have been read yet.
    void loadPeople();
    if (!isNotesFailure(waiting)) setSuggestions(waiting);
    if (!isNotesFailure(names)) setCalendars(names);
    if (!isNotesFailure(where)) setSources(where);
    if (!isNotesFailure(kept)) setAccounts(kept);
    if (isNotesFailure(got)) { setMessage(got.message); return live.current.events; }
    if (mine !== reads.current) return got;
    const shown = `${isoDay(days[0]!)} ${isoDay(days[days.length - 1]!)}`;
    // Other days than before: everything on them is new here, and none of it was just made.
    if (byMobius && daysRead.current === shown) {
      const keys = (events: readonly CalendarEvent[], waiting: readonly CalendarSuggestion[]) => [...events.map(keyOf), ...waiting.map((s) => keyOf({ id: suggestedId(s.id), start: s.start }))];
      const had = new Set(keys(live.current.events, live.current.suggestions));
      setMade(new Set(keys(got, isNotesFailure(waiting) ? [] : waiting).filter((k) => !had.has(k))));
    }
    daysRead.current = shown;
    setEvents(got);
    return got;
  }, [api, loadPeople]);
  const refresh = useCallback(() => read(false), [read]);

  useEffect(() => { void refresh(); }, [mode, anchor, refresh, view]);

  /** Every task planned for a day or with a deadline, from every list: few enough to read whole, and ticked off here as in Tasks. */
  const tasksApi = window.mobius.tasks;
  const loadDue = useCallback(async () => {
    const lists = await tasksApi?.lists();
    if (!lists || isNotesFailure(lists)) return;
    const found: DueTask[] = [];
    await Promise.all(lists.map(async (l) => {
      const got = await tasksApi!.read(l.name);
      if (!isNotesFailure(got)) for (const task of got.tasks) if (marksOf(task).length > 0) found.push({ list: l.name, task });
    }));
    setDue(found);
  }, [tasksApi]);
  useEffect(() => { void loadDue(); return tasksApi?.onChanged(() => { void loadDue(); }); }, [tasksApi, loadDue]);
  const tickTask = useCallback(async (item: DueTask, done: boolean) => {
    setDue((cur) => cur.map((d) => (d === item ? { ...d, task: { ...d.task, done } } : d)));
    const result = await tasksApi?.update(item.list, item.task.line, item.task.text, { done });
    if (result && isNotesFailure(result) && !result.conflict) setMessage(result.message);
    await loadDue();
  }, [tasksApi, loadDue]);
  useEffect(() => api?.onChanged((change) => { void read(change.by !== 'person' && change.by !== 'undo'); }), [api, read]);
  // An account added, removed or refreshed in Settings › Calendar: read the calendars again.
  useEffect(() => {
    const again = () => { void refresh(); };
    window.addEventListener(CALENDAR_ACCOUNTS_EVENT, again);
    return () => window.removeEventListener(CALENDAR_ACCOUNTS_EVENT, again);
  }, [refresh]);
  // The calendars are ordinary files another app may change: read them again when the window comes back.
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') { void refresh(); void loadDue(); } };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => { window.removeEventListener('focus', again); document.removeEventListener('visibilitychange', again); };
  }, [refresh, loadDue]);

  const settle = useCallback(async <T extends object>(result: T | NotesFailure | undefined): Promise<T | null> => {
    if (result === undefined) return null;
    if (isNotesFailure(result)) { setMessage(result.message); await refresh(); return null; }
    setMessage('');
    await refresh();
    return result as T;
  }, [refresh]);

  const add = useCallback(async (calendar: string, draft: CalendarDraft) => settle(await here?.add(calendar, draft)), [here, settle]);
  const update = useCallback(async (event: CalendarEvent, draft: CalendarDraft) => settle(await here?.update(event.calendar, event.id, draft)), [here, settle]);
  const remove = useCallback(async (event: CalendarEvent, scope: RepeatScope = 'all') => {
    const at = event.occurrence ?? event.start;
    const series = event.repeats && scope !== 'all';
    // Gone at once from what is shown: that time, it and the times after, or every time.
    setEvents((cur) => cur.filter((e) => e.id !== event.id || (series && (scope === 'one' ? (e.occurrence ?? e.start) !== at : (e.occurrence ?? e.start) < at))));
    return settle(await (series ? here?.remove(event.calendar, event.id, at, scope) : here?.remove(event.calendar, event.id)));
  }, [api, settle]);
  const createCalendar = useCallback(async (name: string) => {
    const made = await settle(await api?.create(name));
    return made?.name ?? null;
  }, [api, settle]);
  /** One of the person's own calendars: not the default one, which is always there, and not an account's. */
  const ownCalendar = useCallback((name: string) => name !== 'Calendar' && sources.some((s) => s.name === name && !s.account), [sources]);
  const renameCalendar = useCallback(async (from: string, to: string) => {
    const done = await settle(await api?.rename?.(from, to));
    // A hidden calendar stays hidden under its new name.
    if (done) setCalendarColor(from, null, done.name);
    if (done) setHidden((cur) => { if (!cur.has(from)) return cur; const next = new Set(cur); next.delete(from); next.add(done.name); keepHidden(next); return next; });
    return done !== null;
  }, [api, settle]);
  const deleteCalendar = useCallback(async (name: string) => settle(await api?.removeCalendar?.(name)), [api, settle]);
  const restoreCalendar = useCallback(async (id: string) => settle(await api?.restoreCalendar?.(id)), [api, settle]);
  /** An .ics file's events into one of the person's own calendars; says how many came in. */
  const importIcs = useCallback(async (calendar: string, text: string) => settle(await api?.importIcs?.(calendar, text)), [api, settle]);
  /** A calendar as .ics text, or null (with the reason in `message`). */
  const exportIcs = useCallback(async (name: string) => { const got = await api?.exportIcs?.(name); if (!got) return null; if (isNotesFailure(got)) { setMessage(got.message); return null; } return got; }, [api]);
  const toggle = useCallback((name: string) => setHidden((cur) => {
    const next = new Set(cur);
    if (next.has(name)) next.delete(name); else next.add(name);
    keepHidden(next);
    return next;
  }), []);

  /** Adds a subscription or a CalDAV account; null when it worked, otherwise what went wrong. */
  const addAccount = useCallback(async (account: { kind: 'subscription'; name: string; link: string } | { kind: 'caldav'; name: string; server: string; username: string; password: string }): Promise<string | null> => {
    if (!api) return 'Calendar is not available.';
    const result = account.kind === 'subscription' ? await api.subscribe(account.name, account.link) : await api.connect(account);
    if (isNotesFailure(result)) return result.message;
    await refresh();
    return null;
  }, [api, refresh]);
  const removeAccount = useCallback(async (id: string) => { if (api) { await api.removeAccount(id); await refresh(); } }, [api, refresh]);
  const sync = useCallback(async (id: string | null) => {
    if (!api) return;
    setSyncing(true);
    try { await api.sync(id); await refresh(); } finally { setSyncing(false); }
  }, [api, refresh]);
  const accept = useCallback(async (id: string, edited?: Pick<CalendarDraft, 'title' | 'start' | 'end' | 'location'>) => settle(await api?.accept(id, edited)), [api, settle]);
  const decline = useCallback(async (id: string) => {
    setSuggestions((cur) => cur.filter((s) => s.id !== id));
    return settle(await api?.decline(id));
  }, [api, settle]);
  const readOnly = useCallback((name: string) => sources.some((s) => s.name === name && s.readOnly), [sources]);

  const range = daysFor(mode, anchor, true);
  const birthdays = contactsApi && people.length ? birthdayEvents(people, isoDay(range[0]!), isoDay(range[range.length - 1]!), birthdayAlerting) : [];
  const shown = [...events, ...birthdays].filter((e) => !hidden.has(e.calendar));
  return { available: api !== undefined, calendars, sources, accounts, suggestions, accept, decline, addAccount, removeAccount, sync, syncing, readOnly, mode, setMode, showDay, showChosen, anchor, setAnchor, events: shown, hidden, colors, view, toggle, message, add, update, remove, createCalendar, ownCalendar, renameCalendar, deleteCalendar, restoreCalendar, importIcs, exportIcs, made, refresh, showTasks, toggleTasks, due: showTasks ? due : [], tickTask, hasBirthdays: contactsApi !== undefined, birthdayAlert: birthdayAlerting, chooseBirthdayAlert, birthdaysName: BIRTHDAYS };
}

export type CalendarState = ReturnType<typeof useCalendar>;
