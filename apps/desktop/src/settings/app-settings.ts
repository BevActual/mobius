/**
 * Each app's own options, for its page under Settings › Apps (docs/design/settings-launcher-round.md). An app lists its
 * options here and each one reads and writes the same store the app's own menus use, so the app and Settings never
 * disagree. A change made here shows the next time the app reads its store (most read it when they open).
 *
 * To add an option: add a row to the app's list below with `flag` (on or off), `pick` (one of a few) or `option`
 * (anything else, given how to read and write it). Keep the words short; the label and description are searched.
 */
import type { AppId } from '../apps';
import { EVENT_LENGTHS, WORK_TIMES, WORK_WEEKS, calendarPrefs, eventLengthLabel, setCalendarPrefs, workTimeLabel, workWeekOf } from '../calendar-view';
import { DAY_ALERTS } from '../calendar-alerts';
import { birthdayAlert, setBirthdayAlert } from '../birthday-events';
import { READING_SIZES, READING_THEMES, keepLook, readLook } from '../reader-format';
import type { SectionId } from './manifest';

interface OptionBase {
  /** Unique within the app; also the row's id in search. */
  id: string;
  label: string;
  description: string;
  keywords?: readonly string[];
  /** A small heading the option sits under on the app's page (Reader's options under Browser). */
  group?: string;
}
export interface SwitchOption extends OptionBase { kind: 'switch'; get: () => boolean; set: (on: boolean) => void }
export interface ChoiceOption extends OptionBase { kind: 'choice'; choices: readonly { id: string; label: string }[]; get: () => string; set: (id: string) => void }
export type AppOption = SwitchOption | ChoiceOption;

/** Another part of Settings that holds more of an app's settings (its accounts, its sites). */
export interface AppLink { section: SectionId; label: string }

export interface AppSettings {
  options: readonly AppOption[];
  links?: readonly AppLink[];
}

/** Sent when an option changes here, with the store's key, so an open app can read it again. */
export const APP_SETTING_EVENT = 'mobius:app-setting';

function read(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string): void {
  try { window.localStorage.setItem(key, value); } catch { /* Not kept. */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(APP_SETTING_EVENT, { detail: key }));
}

type Words = Omit<OptionBase, 'id'>;

/** On or off, kept as '1' or '0' the way the apps keep theirs; `on` is what it is before anything is kept. */
export function flag(key: string, on: boolean, id: string, words: Words): SwitchOption {
  return { kind: 'switch', id, ...words, get: () => { const v = read(key); return on ? v !== '0' : v === '1'; }, set: (value) => write(key, value ? '1' : '0') };
}
/** One of a few, kept as the choice's id; `first` is what it is before anything is kept, or when what is kept is not one of them. */
export function pick(key: string, choices: readonly { id: string; label: string }[], first: string, id: string, words: Words): ChoiceOption {
  return { kind: 'choice', id, ...words, choices, get: () => { const v = read(key); return choices.some((c) => c.id === v) ? v! : first; }, set: (value) => write(key, value) };
}

const SIZE_NAMES: Record<(typeof READING_SIZES)[number], string> = { xs: 'Smallest', s: 'Small', m: 'Medium', l: 'Large', xl: 'Largest' };
const THEME_NAMES: Record<(typeof READING_THEMES)[number], string> = { auto: 'Match Mobius', sepia: 'Sepia', grey: 'Grey', night: 'Night' };

const DAY_NAMES = [{ id: 'auto', label: "This computer's" }, { id: '1', label: 'Monday' }, { id: '0', label: 'Sunday' }, { id: '6', label: 'Saturday' }];
const LENGTH_CHOICES = EVENT_LENGTHS.map((m) => ({ id: String(m), label: eventLengthLabel(m) }));
const WORK_CHOICES = WORK_TIMES.map((m) => ({ id: String(m), label: workTimeLabel(m) }));
const BIRTHDAY_CHOICES = DAY_ALERTS.map((a) => ({ id: a.value === null ? 'none' : String(a.value), label: a.label }));

/** Every app's options. An app missing here has none yet; its page still shows what Mobius may do there. */
export const APP_SETTINGS: Partial<Record<AppId, AppSettings>> = {
  calendar: {
    links: [{ section: 'calendar', label: 'Calendar accounts' }],
    options: [
      { kind: 'choice', id: 'first-day', label: 'Week starts on', description: 'The first day of each week in Week and Month.', keywords: ['monday', 'sunday', 'saturday', 'first day', 'week start'], choices: DAY_NAMES,
        get: () => String(calendarPrefs().firstDay ?? 'auto'), set: (v) => setCalendarPrefs({ firstDay: v === 'auto' ? null : (Number(v) as 0 | 1 | 6) }) },
      { kind: 'switch', id: 'weekends', label: 'Show weekends', description: 'Off shows only Monday to Friday in Week and Month.', keywords: ['saturday', 'sunday', 'work week', 'five days'],
        get: () => calendarPrefs().weekends, set: (weekends) => setCalendarPrefs({ weekends }) },
      { kind: 'switch', id: 'week-numbers', label: 'Week numbers', description: 'The number of each week of the year, beside it.', keywords: ['iso week', 'week of year'],
        get: () => calendarPrefs().weekNumbers, set: (weekNumbers) => setCalendarPrefs({ weekNumbers }) },
      { kind: 'choice', id: 'event-length', label: 'New events last', description: 'How long an event is when you make it without saying.', keywords: ['duration', 'default length', 'meeting length'], choices: LENGTH_CHOICES,
        get: () => String(calendarPrefs().length), set: (v) => setCalendarPrefs({ length: Number(v) }) },
      { kind: 'choice', id: 'work-start', group: 'Working hours', label: 'Work starts', description: 'Earlier is shaded in Day and Week, which open here.', keywords: ['working hours', 'office hours', 'start of day'], choices: WORK_CHOICES,
        get: () => String(calendarPrefs().workStart), set: (v) => { const start = Number(v); const p = calendarPrefs(); setCalendarPrefs({ workStart: start, workEnd: Math.max(p.workEnd, start + 30) }); } },
      { kind: 'choice', id: 'work-end', group: 'Working hours', label: 'Work ends', description: 'Later is shaded in Day and Week.', keywords: ['working hours', 'office hours', 'end of day'], choices: WORK_CHOICES,
        get: () => String(calendarPrefs().workEnd), set: (v) => { const end = Number(v); const p = calendarPrefs(); setCalendarPrefs({ workEnd: end, workStart: Math.min(p.workStart, end - 30) }); } },
      { kind: 'choice', id: 'work-days', group: 'Working hours', label: 'Working days', description: 'Other days are shaded all day.', keywords: ['work week', 'weekdays', 'days off'], choices: WORK_WEEKS.map(({ id, label }) => ({ id, label })),
        get: () => workWeekOf(calendarPrefs().workDays), set: (v) => setCalendarPrefs({ workDays: WORK_WEEKS.find((w) => w.id === v)?.days ?? [1, 2, 3, 4, 5] }) },
      { kind: 'choice', id: 'birthday-alert', label: 'Birthday alerts', description: "When you're told about a contact's birthday.", keywords: ['birthdays', 'anniversary', 'reminder', 'contacts'], choices: BIRTHDAY_CHOICES,
        get: () => { const v = birthdayAlert(); return v === null ? 'none' : String(v); }, set: (v) => setBirthdayAlert(v === 'none' ? null : Number(v)) },
    ],
  },
  docs: {
    options: [
      pick('mobius.docs.font', [{ id: 'sans', label: 'Sans serif' }, { id: 'serif', label: 'Serif' }], 'sans', 'font', { label: 'Typeface', description: 'The typeface documents are written in.', keywords: ['font', 'serif', 'sans'] }),
      flag('mobius.docs.outline', true, 'outline', { label: 'Outline beside the page', description: 'The headings of the document, to jump between them.', keywords: ['headings', 'contents', 'navigation'] }),
      pick('mobius.docs.count', [{ id: 'words', label: 'Words' }, { id: 'characters', label: 'Characters' }, { id: 'minutes', label: 'Reading time' }], 'words', 'count', { label: 'Count under the title', description: 'What the line under the title counts. Clicking it there shows the next.', keywords: ['word count', 'characters', 'reading time'] }),
    ],
  },
  notes: {
    options: [
      pick('mobius.notes.sort', [{ id: 'edited', label: 'Date edited' }, { id: 'created', label: 'Date created' }, { id: 'title', label: 'Title' }], 'edited', 'sort', { label: 'Sort notes by', description: 'The order of notes in each notebook. Pinned notes come first.', keywords: ['order', 'sort'] }),
      flag('mobius.notes.checkedLast', false, 'checked-last', { label: 'Move ticked items to the bottom', description: 'A checklist item you tick moves to the end of its list.', keywords: ['checklist', 'checked', 'todo'] }),
      flag('mobius.notes.markdown', false, 'markdown', { label: 'Open notes as Markdown', description: 'Show the text with its Markdown marks rather than formatted.', keywords: ['markdown', 'source', 'plain text'] }),
    ],
  },
  code: {
    options: [
      flag('mobius.code.suggest', false, 'suggest', { label: 'Mobius suggests as you type', description: 'Grey text of what Mobius thinks comes next. Tab takes it.', group: 'Editing', keywords: ['completion', 'copilot', 'ghost text', 'ai'] }),
      flag('mobius.code.vim', false, 'vim', { label: 'Vim keys', description: 'Normal, insert and visual modes, as in Vim.', group: 'Editing', keywords: ['vim', 'modal', 'keys'] }),
      flag('mobius.code.emmet', true, 'emmet', { label: 'Emmet', description: 'Tab expands an abbreviation such as ul>li*3 in HTML and CSS.', group: 'Editing', keywords: ['emmet', 'html', 'css', 'abbreviations'] }),
      flag('mobius.code.pasteIndent', true, 'paste-indent', { label: 'Fit pasted lines to the indent', description: 'Pasted lines take the indent of where they go.', group: 'Editing', keywords: ['paste', 'indent'] }),
      flag('mobius.code.formatOnSave', false, 'format-on-save', { label: 'Format on save', description: "The language server tidies the file each time it's saved.", group: 'On save', keywords: ['format', 'prettier', 'save'] }),
      flag('mobius.code.organizeOnSave', false, 'organize-on-save', { label: 'Sort imports on save', description: 'Imports are sorted and unused ones removed on save.', group: 'On save', keywords: ['imports', 'organize', 'organise', 'save'] }),
      flag('mobius.code.blame', true, 'blame', { label: 'Line blame', description: 'Who last changed the line you are on, and when.', group: 'Shown in the editor', keywords: ['git', 'blame', 'author'] }),
      flag('mobius.code.references', true, 'references', { label: 'Reference counts', description: 'How many places use each function or type, above it.', group: 'Shown in the editor', keywords: ['codelens', 'references', 'usages'] }),
      flag('mobius.code.inlayHints', true, 'inlay-hints', { label: 'Type and parameter hints', description: 'Grey names of types and parameters between the code.', group: 'Shown in the editor', keywords: ['inlay hints', 'types', 'parameters'] }),
      flag('mobius.code.semantic', true, 'semantic', { label: 'Colours from the language server', description: 'Colours that know what each name is, not only how it looks.', group: 'Shown in the editor', keywords: ['semantic highlighting', 'colours', 'colors', 'syntax'] }),
    ],
  },
  browser: {
    links: [{ section: 'browser', label: 'Sites, bookmarks and history' }],
    options: [
      { kind: 'choice', id: 'reader-size', group: 'Reader', label: 'Text size', description: 'How large text is in Reader.', keywords: ['reader', 'font size', 'bigger', 'smaller'], choices: READING_SIZES.map((id) => ({ id, label: SIZE_NAMES[id] })),
        get: () => readLook().size, set: (v) => keepLook({ ...readLook(), size: v as (typeof READING_SIZES)[number] }) },
      { kind: 'choice', id: 'reader-face', group: 'Reader', label: 'Typeface', description: 'The typeface articles are shown in.', keywords: ['reader', 'font', 'serif', 'sans'], choices: [{ id: 'serif', label: 'Serif' }, { id: 'sans', label: 'Sans serif' }],
        get: () => readLook().face, set: (v) => keepLook({ ...readLook(), face: v === 'sans' ? 'sans' : 'serif' }) },
      { kind: 'choice', id: 'reader-theme', group: 'Reader', label: 'Page colour', description: 'The colour behind articles.', keywords: ['reader', 'sepia', 'night', 'dark', 'color', 'background'], choices: READING_THEMES.map((id) => ({ id, label: THEME_NAMES[id] })),
        get: () => readLook().theme, set: (v) => keepLook({ ...readLook(), theme: v as (typeof READING_THEMES)[number] }) },
    ],
  },
  files: {
    options: [
      pick('mobius.files.view', [{ id: 'list', label: 'List' }, { id: 'grid', label: 'Icons' }, { id: 'columns', label: 'Columns' }], 'list', 'view', { label: 'Show folders as', description: 'How folders list what is in them. Changing the view in Files changes this too.', keywords: ['view', 'list', 'grid', 'icons', 'columns'] }),
    ],
  },
  mail: { links: [{ section: 'mail', label: 'Mail accounts' }], options: [] },
  contacts: { links: [{ section: 'contacts', label: 'Contacts accounts' }], options: [] },
  messages: { links: [{ section: 'messages', label: 'Message accounts' }], options: [] },
  skills: { links: [{ section: 'extensions', label: 'Store' }], options: [] },
};

export const appSettings = (app: string): AppSettings => APP_SETTINGS[app as AppId] ?? { options: [] };
