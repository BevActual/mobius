/** Calendar, Tasks and Contacts. */
import type { NotesFailure } from './notes';

/**
 * One task in a list of the Tasks app: a checkbox line in `tasks/<list>.md`. `line` is where it is in the file.
 * `notes` are the lines indented under it; `parent` is the line of the task it sits under, when it is a subtask.
 */
export interface TaskItem { /** What it was made from; absent when nothing. */ from?: TaskFrom | null; line: number; text: string; done: boolean; due: string | null; /** HH:MM on the due date. */ time?: string | null; /** The line of the heading it is under, when it is under one. */ heading?: number; repeat?: TaskRepeat | null; flagged?: boolean; notes?: string; parent?: number | null; /** When it is planned for, as Things has it: a day (YYYY-MM-DD) or 'someday'. `due` is its deadline. */ when?: string | null; /** The day it was ticked off, for the Logbook. */ doneOn?: string | null; /** The tasks of its list it comes after, by their words; absent when there are none. */ after?: string[]; /** Those of `after` still open: while there is one, the task waits. Worked out by the host. */ waiting?: string[] }
/** What a task was made from elsewhere in Mobius, for the way back to it. `id` is how its app finds it: a note's, a
 *  document's or a board's path, an email's id, a page's address; for a message, its account, channel and id, each
 *  through encodeURIComponent, joined with `/`; for an event, its day and its id as `YYYY-MM-DD/id`;
 *  for one thing on a board, the board's path and the thing's id as `path#id`. */
export interface TaskFrom { kind: 'mail' | 'note' | 'doc' | 'page' | 'message' | 'board' | 'event'; id: string; title: string }
/** How a task comes back once ticked off: its due date moves to the next one and it stays open. 'day', 'weekday',
 *  'week', 'month' or 'year'; '2 weeks' (2-99 days, weeks, months or years); chosen days 'mon, wed, fri'; any but
 *  chosen days may end ' after done' (counted from when it is ticked off). See apps/desktop/src/common/time/task-repeat.ts. */
export type TaskRepeat = string;
/** A heading in a list (`## Packing`): the tasks after it, up to the next one, are its section. */
export interface TaskHeading { line: number; text: string }
export interface TaskList { list: string; tasks: TaskItem[]; /** In file order; absent from an older host. */ headings?: TaskHeading[]; version: string }
export interface TaskListInfo { name: string; open: number; done: number; /** The CalDAV account a list is kept on (its changes go there first); absent for the person's own lists. */ account?: string }
export interface TaskChange { /** What it was made from, or null to forget it. */ from?: TaskFrom | null; text?: string; done?: boolean; due?: string | null; time?: string | null; repeat?: TaskRepeat | null; flagged?: boolean; notes?: string; /** A day, 'someday', or null to clear it. */ when?: string | null; /** Every task it comes after, in place of the ones before. */ after?: string[] }
/** Where a task points: its line and its words, which must still match. */
export interface TaskAt { line: number; expect: string }
/** `by` says who changed it, so the window can show the agent's work without stealing focus. */
export interface TasksChanged { list: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }

/** An event in the Calendar app, from `calendar/<calendar>.ics`. Times are local: `YYYY-MM-DD` for an all-day event,
 * `YYYY-MM-DDTHH:MM` otherwise; `end` is exclusive (an all-day event on the 12th ends on the 13th). A repeating event
 * is listed once for each time it happens, all with the same id. */
/** `repeat`: daily, weekdays, weekly, biweekly, monthly or yearly; custom for one made elsewhere; empty when it does not repeat. */
/** What an attendee answered; empty for the organizer, or for an answer Mobius does not name. */
export type CalendarAnswer = 'needs-action' | 'accepted' | 'declined' | 'tentative' | '';
/** Someone on an event: an attendee or its organizer, by address. */
export interface CalendarPerson { name: string; email: string; status: CalendarAnswer }
export interface CalendarEvent { id: string; calendar: string; title: string; start: string; end: string; allDay: boolean; location: string; notes: string; repeats: boolean; repeat?: string; /** Its repeat as an iCalendar rule (`FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE`), for a custom one. */ rule?: string | null; /** For a time of a repeating event, which time of the series it is (its start as the series has it). */ occurrence?: string; readOnly?: boolean; /** Who is invited, in the file's order. */ attendees?: CalendarPerson[]; /** Who sent the invitation. */ organizer?: CalendarPerson | null; /** The alert, as minutes before it starts (negative: after its start); null for none. */ alert?: number | null; /** In a room: the title of the booking that had the room first, when two were made at once. */ clash?: string ; /** The team call it meets in (Messages), when it has one. */ meeting?: CalendarMeeting | null; /** What it goes with elsewhere in Mobius: the email it came from, its document, its task. */ with?: CalendarWith[]; /** Changed in the way of the space being tried (docs/design/both-ways.md), and nowhere real. */ way?: boolean }
/** Something an event goes with. */
export interface CalendarWith { kind: 'mail' | 'task' | 'doc' | 'note' | 'page'; /** An email's id, a document's name or a note's path, a web address; for a task, its list and its words as `list/words`. */ id: string; title: string }
/** A team conversation an event's call is in: the team's chat account and the room. */
export interface CalendarMeeting { account: string; room: string }
/** An event the agent suggests, waiting for the person to Add or Decline. All-day `end` is the last day, included. */
export interface CalendarSuggestion { id: string; calendar: string; title: string; start: string; end: string; allDay: boolean; location: string; notes: string; why: string }
/** A calendar and where it is kept: the person's own (`account` null), or an account's. */
export interface CalendarSource { name: string; account: string | null; readOnly: boolean }
export type CalendarSignIn = { ok: true; account: { id: string; name: string } } | { ok: false; message: string };

/** Someone in the team's busy times (ms), from their own computers: nothing about what the events are. */
export interface TeamBusy { account: string; busy: { start: number; end: number }[] }
/** A team calendar: its shared folder's id, its name, this person's role, who shared it, and why its last sync failed. */
export interface TeamCalendar { id: string; name: string; /** A room the team books (a meeting room, a car): a time already booked is refused. */ room?: boolean; /** Its colour (#rrggbb), kept in the calendar's file so the team shares it. */ color?: string | null; role: 'owner' | 'edit' | 'read'; from?: string; error?: string | null }
export interface CalendarAccount { id: string; kind: 'subscription' | 'caldav' | 'google' | 'microsoft'; name: string; url: string; username: string; calendars: string[]; /** Its task lists, shown in Tasks. */ taskLists: string[]; lastSyncMs: number; problem: string | null }
/** What may be set on an event. An all-day `end` is the last day, included. */
/** `repeat` by name (empty stops it). `occurrence`: the start of the one time of a repeating event that was moved, so the series moves by as much. */
/** Which times of a repeating event a change or a deletion is for: this event, this and following events, or all events. */
export type RepeatScope = 'one' | 'following' | 'all';
export interface CalendarDraft { title?: string; start?: string; end?: string; location?: string; notes?: string; repeat?: string; occurrence?: string; /** For a repeating event: that time only, it and the times after it, or every time (the default). */ scope?: RepeatScope; /** The whole list of who is invited; left out, it stays as it was. A status left out is kept (or needs-action for someone new). */ attendees?: { name?: string; email: string; status?: Exclude<CalendarAnswer, ''> }[]; /** Who sends it; null for no one; left out, it stays as it was. */ organizer?: { name?: string; email: string } | null; /** The alert in minutes before the start (negative: after it); null for none; left out, it stays as it was. */ alert?: number | null; /** The team call it meets in; null for none; left out, it stays as it was. */ meeting?: CalendarMeeting | null; /** What it goes with, the whole list; left out, it stays as it was. */ with?: CalendarWith[] }
export interface CalendarChanged { calendar: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }

export interface ContactValue { value: string; label: string }
/** A person in the address book: a vCard file in `contacts/<book>/<id>.vcf`. */
export interface Contact {
  book: string;
  id: string;
  name: string;
  emails: ContactValue[];
  phones: ContactValue[];
  org: string;
  title: string;
  note: string;
  /** `YYYY-MM-DD`, or `--MM-DD` with no year; empty when not known. */
  birthday: string;
  /** Postal addresses, each as its lines joined by `\n`. */
  addresses: ContactValue[];
  /** Websites and profiles. */
  urls: ContactValue[];
  /** The groups the person is in. */
  groups: string[];
  /** The card's own photo as a `data:image/...` URL, or empty. Never one fetched from the web. */
  photo: string;
  /** What they are called, shown beside the name; empty when none. */
  nickname?: string;
  /** `YYYY-MM-DD` or `--MM-DD`; empty when not known. */
  anniversary?: string;
  /** People they are related to, by name, with how (`spouse`, `child`, `assistant`...). */
  related?: ContactValue[];
  /** Sent back with a change, so one made elsewhere since is refused (`conflict`). */
  version: string;
}
/** What a save sets. A field left out stays as it is; emails and phones replace the ones there. */
export interface ContactDraft { name?: string; emails?: (ContactValue | string)[]; phones?: (ContactValue | string)[]; org?: string; title?: string; note?: string; birthday?: string; addresses?: (ContactValue | string)[]; urls?: (ContactValue | string)[]; groups?: string[]; /** A JPEG or PNG data URL, or empty to take the photo off. */ photo?: string; nickname?: string; anniversary?: string; related?: (ContactValue | string)[] }
/** An account on a CardDAV server (iCloud, Fastmail, Nextcloud): each address book syncs with its folder under `contacts/`. */
export interface ContactAccount { id: string; name: string; url: string; username: string; books: { name: string; folder: string; drive: string }[] }
export interface ContactsChanged { book: string | null; by: 'person' | 'assistant' | 'another app' | 'undo' }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface CalendarBridge {
  /** The Tasks app. Only the Tauri shell has it. Failures are `NotesFailure`-shaped (`conflict`: the task changed elsewhere). */
  tasks?: {
    lists(): Promise<TaskListInfo[] | NotesFailure>;
    read(list: string): Promise<TaskList | NotesFailure>;
    /** A list as it really is, while another way of the space is shown (docs/design/both-ways.md). */
    real?(list: string): Promise<TaskList | NotesFailure>;
    createList(name: string): Promise<{ name: string } | NotesFailure>;
    /** `under`: the task it goes under, as a subtask. */
    /** `heading`: the heading whose section it goes at the end of. With headings and neither, it goes above the first. */
    add(list: string, text: string, due: string | null, options?: { flagged?: boolean; under?: TaskAt; heading?: TaskAt; time?: string; repeat?: TaskRepeat; when?: string; from?: TaskFrom }): Promise<TaskList | NotesFailure>;
    addHeading?(list: string, text: string): Promise<TaskList | NotesFailure>;
    renameHeading?(list: string, line: number, expect: string, to: string): Promise<TaskList | NotesFailure>;
    /** Its tasks stay, in the section above. */
    removeHeading?(list: string, line: number, expect: string): Promise<TaskList | NotesFailure>;
    /** To the end of a section of the same list: under `heading`, or above the first heading when it is absent. */
    moveInto?(list: string, line: number, expect: string, heading?: TaskAt): Promise<TaskList | NotesFailure>;
    update(list: string, line: number, expect: string, change: TaskChange): Promise<TaskList | NotesFailure>;
    /** Takes its notes and subtasks too; `removed` is what went, for `restore`. */
    remove(list: string, line: number, expect: string): Promise<(TaskList & { removed?: { line: number; text: string } }) | NotesFailure>;
    restore?(list: string, line: number, text: string): Promise<TaskList | NotesFailure>;
    /** To the end of `to`, or before the task `before` there. Answers with `to`. */
    move?(list: string, line: number, expect: string, to: string, before?: TaskAt): Promise<TaskList | NotesFailure>;
    renameList?(list: string, to: string): Promise<{ name: string } | NotesFailure>;
    /** `text` is what the list had, for `restoreList` (Undo). */
    deleteList?(list: string): Promise<{ name: string; text?: string } | NotesFailure>;
    restoreList?(list: string, text: string): Promise<{ name: string } | NotesFailure>;
    clearDone(list: string): Promise<TaskList | NotesFailure>;
    onChanged(listener: (change: TasksChanged) => void): () => void;
    /** A list's file was saved, by another program or by Mobius itself: the lists may read differently now. */
    onDisk?(listener: () => void): () => void;
  };
  /** The address book: the Contacts app, and the person cards in Mail and Calendar. Only the Tauri shell has it. */
  contacts?: {
    books(): Promise<string[] | NotesFailure>;
    /** Everyone, or everyone in one book, sorted by name. */
    list(book?: string): Promise<Contact[] | NotesFailure>;
    get(book: string, id: string): Promise<Contact | NotesFailure>;
    /** By name, email, company or phone digits; names that start with the query come first. */
    search(query: string, limit?: number): Promise<Contact[] | NotesFailure>;
    /** Who has this address (any case): a sender's or an attendee's card. `null` when nobody does. */
    byEmail(email: string): Promise<Contact | null | NotesFailure>;
    /** Adds a contact (`id` null; `book` empty for the main one) or changes one, checked against `version`. */
    save(book: string, id: string | null, draft: ContactDraft, version?: string): Promise<Contact | NotesFailure>;
    /** `text` is the card as it was, for `restore` (Undo). */
    remove(book: string, id: string, version?: string): Promise<{ book: string; removed: string; text: string } | NotesFailure>;
    restore(book: string, id: string, text: string): Promise<Contact | NotesFailure>;
    /** The card's text and version as it is now: kept for Undo. */
    card(book: string, id: string): Promise<{ text: string; version: string } | NotesFailure>;
    /** Puts a card's text back over the one there (Undo), checked against `version`. */
    replace(book: string, id: string, text: string, version?: string): Promise<Contact | NotesFailure>;
    addBook(name: string): Promise<{ book: string } | NotesFailure>;
    move(book: string, id: string, to: string, version?: string): Promise<Contact | NotesFailure>;
    /** Adds the cards of a `.vcf` file to a book; a card whose email someone has, or whose name is in that book, is left out. */
    importCards(book: string, text: string): Promise<{ book: string; added: string[]; skipped: number; unreadable: number } | NotesFailure>;
    /** Saves the chosen cards as one `.vcf` in Exports. */
    exportCards(name: string, which: [book: string, id: string][]): Promise<{ path: string; count: number } | NotesFailure>;
    /** Starts a call in the computer's own app for calls. The number is digits, with a plus in front or not. */
    call(number: string): Promise<{ ok: true } | NotesFailure>;
    accounts(): Promise<ContactAccount[] | NotesFailure>;
    /** Signs in, finds the address books, and syncs each with a folder of its own (shown in Files' sync too). */
    connect(account: { name: string; server: string; username: string; password: string }): Promise<{ id: string; name: string; books: string[] } | NotesFailure>;
    /** Stops syncing the account's books and forgets it; the cards here stay. */
    removeAccount(id: string): Promise<{ ok: true } | NotesFailure>;
    onChanged(listener: (change: ContactsChanged) => void): () => void;
  };
  calendar?: {
    calendars(): Promise<string[] | NotesFailure>;
    /** Between two days, both included. */
    events(from: string, to: string): Promise<CalendarEvent[] | NotesFailure>;
    /** The same, as Calendar shows them: with another way of a space on screen (docs/design/both-ways.md), its events lie
     * over the real ones and a change stays in it. Everything outside Calendar is about the real events. */
    shown?: Pick<NonNullable<CalendarBridge['calendar']>, 'events' | 'add' | 'update' | 'remove'>;
    create(name: string): Promise<{ name: string } | NotesFailure>;
    /** A team calendar: a calendar in a folder of its own, shared through the Mobius server. Answers its name and the
     * shared folder's id, for serverSync.teamShare / teamShareGroup. */
    makeTeamCalendar?(name: string, color?: string, room?: boolean): Promise<{ name: string; id: string } | NotesFailure>;
    /** The team calendars this computer has: its own and ones shared with this person. */
    teamCalendars?(): Promise<{ calendars: TeamCalendar[] } | NotesFailure>;
    /** When these team accounts are busy between two times (ms, at most two months apart). */
    freeBusy?(accounts: string[], fromMs: number, toMs: number): Promise<TeamBusy[] | NotesFailure>;
    /** One of the person's own calendars (not the default, not an account's) renamed. */
    rename?(from: string, to: string): Promise<{ name: string; was: string } | NotesFailure>;
    /** One of the person's own calendars deleted, kept aside under `id` for `restoreCalendar`. */
    removeCalendar?(name: string): Promise<{ id: string; name: string; events: number } | NotesFailure>;
    restoreCalendar?(id: string): Promise<{ name: string } | NotesFailure>;
    /** A calendar as the text of an iCalendar (.ics) file, to save a copy. */
    exportIcs?(name: string): Promise<{ name: string; text: string; events: number; /** Where the copy was saved, inside the workspace (Exports/Name.ics). */ path?: string } | NotesFailure>;
    /** An .ics file's events put into one of the person's own calendars; an event it already has (same UID) is replaced. */
    importIcs?(calendar: string, text: string): Promise<{ calendar: string; added: number; updated: number } | NotesFailure>;
    add(calendar: string, draft: CalendarDraft): Promise<CalendarEvent | NotesFailure>;
    update(calendar: string, id: string, draft: CalendarDraft): Promise<CalendarEvent | NotesFailure>;
    /** A repeating event's one time (`occurrence`) or it and the times after it, with `scope`; otherwise all of it. */
    remove(calendar: string, id: string, occurrence?: string, scope?: RepeatScope): Promise<{ calendar: string; removed: string } | NotesFailure>;
    sources(): Promise<CalendarSource[] | NotesFailure>;
    suggestions(): Promise<CalendarSuggestion[] | NotesFailure>;
    /** Adds a suggestion, with what the person changed in it first. */
    accept(id: string, edited?: Pick<CalendarDraft, 'title' | 'start' | 'end' | 'location' | 'notes'>): Promise<CalendarEvent | NotesFailure>;
    decline(id: string): Promise<{ declined: string } | NotesFailure>;
    accounts(): Promise<CalendarAccount[] | NotesFailure>;
    subscribe(name: string, link: string): Promise<{ id: string; name: string } | NotesFailure>;
    connect(account: { name: string; server: string; username: string; password: string }): Promise<{ id: string; name: string; calendars: string[]; taskLists: string[] } | NotesFailure>;
    removeAccount(id: string): Promise<{ ok: true } | NotesFailure>;
    /** Reads one account (or all of them) again now. */
    sync(id: string | null): Promise<CalendarAccount[] | NotesFailure>;
    /** Google: whether this build can sign in, and a sign-in page still open. */
    googleStatus?(): Promise<{ setUp: boolean; pending: string | null; hint: string | null } | NotesFailure>;
    /** Starts signing in to Google (`again`: that account's sign-in ended) and answers the page to open; how it ends comes to `onSignIn`. */
    googleSignIn?(account: { name?: string; again?: string }): Promise<{ url: string } | NotesFailure>;
    googleCancel?(): Promise<{ ok: true } | NotesFailure>;
    /** Outlook.com and Microsoft 365, the same way as Google. */
    microsoftStatus?(): Promise<{ setUp: boolean; pending: string | null; hint?: string | null } | NotesFailure>;
    microsoftSignIn?(account: { name?: string; again?: string }): Promise<{ url: string } | NotesFailure>;
    microsoftCancel?(): Promise<{ ok: true } | NotesFailure>;
    onSignIn?(listener: (done: CalendarSignIn) => void): () => void;
    onChanged(listener: (change: CalendarChanged) => void): () => void;
  };
}
