/**
 * Each app's own options, for its page under Settings › Apps (docs/design/settings-launcher-round.md). An app lists its
 * options here and each one reads and writes the same store the app's own menus use, so the app and Settings never
 * disagree. A change made here shows the next time the app reads its store (most read it when they open).
 *
 * To add an option: add a row to the app's list below with `flag` (on or off), `pick` (one of a few) or `option`
 * (anything else, given how to read and write it). Keep the words short; the label and description are searched.
 */
import type { AppId } from '../apps';
import { EVENT_LENGTHS, PREFS_DEFAULT as CALENDAR_DEFAULT, WORK_TIMES, WORK_WEEKS, calendarPrefs, eventLengthLabel, setCalendarPrefs, workTimeLabel, workWeekOf } from '../apps/calendar/calendar-view';
import { DAY_ALERTS } from '../apps/calendar/calendar-alerts';
import { birthdayAlert, setBirthdayAlert } from '../apps/calendar/birthday-events';
import { CODE_FONT_KEY, CODE_FONT_SIZES } from '../apps/code/code-font';
import { AUTOSAVE_CHOICES, AUTOSAVE_KEY } from '../apps/code/code-autosave';
import { READING_SIZES, READING_THEMES, keepLook, readLook } from '../apps/browser/reader/reader-format';
import { UNDO_SEND_KEY, UNDO_SEND_RANGE, UNDO_SEND_SECONDS } from '../apps/mail/mail-prefs';
import { EXPORT_DEFAULTS, EXPORT_FORMATS as PHOTO_FORMATS, EXPORT_SIZES, readExportSettings } from '../apps/photo/photo-view';
import { PAPERS as PHOTO_PAPERS, readPrintSettings } from '../apps/photo/photo-print';
import { EXPORT_FORMAT as MUSIC_FORMAT, EXPORT_FORMATS as MUSIC_FORMATS } from '../apps/music/studio-export';
import { PRINTERS } from '../apps/cad/cad-format';
import { usualUnits } from '../apps/rooms/rooms-format';
import type { SectionId } from './manifest';

interface OptionBase {
  /** Unique within the app; also the row's id in search. */
  id: string;
  label: string;
  description: string;
  keywords?: readonly string[];
  /** A small heading the option sits under on the app's page (Reader's options under Browser). */
  group?: string;
  /** Puts it back as it was before anything was kept (Settings > Advanced > Reset settings). */
  reset?: () => void;
}
export interface SwitchOption extends OptionBase { kind: 'switch'; get: () => boolean; set: (on: boolean) => void }
export interface ChoiceOption extends OptionBase { kind: 'choice'; choices: readonly { id: string; label: string }[]; get: () => string; set: (id: string) => void }
/** A whole number in a range, with what it counts (seconds, lines) after the field. */
export interface NumberOption extends OptionBase { kind: 'number'; min: number; max: number; unit?: string; get: () => number; set: (n: number) => void }
/** A short line of text (a name, a folder, a signature line). Saved when the field is left or Enter is pressed. */
export interface TextOption extends OptionBase { kind: 'text'; maxLength: number; placeholder?: string; get: () => string; set: (text: string) => void }
export type AppOption = SwitchOption | ChoiceOption | NumberOption | TextOption;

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

function forget(key: string): void {
  try { window.localStorage.removeItem(key); } catch { /* Nothing kept. */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(APP_SETTING_EVENT, { detail: key }));
}

type Words = Omit<OptionBase, 'id' | 'reset'>;

/** On or off, kept as '1' or '0' the way the apps keep theirs; `on` is what it is before anything is kept. */
export function flag(key: string, on: boolean, id: string, words: Words): SwitchOption {
  return { kind: 'switch', id, ...words, reset: () => forget(key), get: () => { const v = read(key); return on ? v !== '0' : v === '1'; }, set: (value) => write(key, value ? '1' : '0') };
}
/** One of a few, kept as the choice's id; `first` is what it is before anything is kept, or when what is kept is not one of them. */
export function pick(key: string, choices: readonly { id: string; label: string }[], first: string, id: string, words: Words): ChoiceOption {
  return { kind: 'choice', id, ...words, choices, reset: () => forget(key), get: () => { const v = read(key); return choices.some((c) => c.id === v) ? v! : first; }, set: (value) => write(key, value) };
}

/** A whole number from `min` to `max`, kept as text; `first` is what it is before anything is kept or when what is kept is out of range. */
export function count(key: string, range: { min: number; max: number; unit?: string }, first: number, id: string, words: Words): NumberOption {
  const fit = (n: number) => Math.min(range.max, Math.max(range.min, Math.round(n)));
  return { kind: 'number', id, ...words, ...range, reset: () => forget(key), get: () => { const v = read(key); const n = v === null || v.trim() === '' ? NaN : Number(v); return Number.isFinite(n) && n >= range.min && n <= range.max ? Math.round(n) : first; }, set: (n) => { if (Number.isFinite(n)) write(key, String(fit(n))); } };
}
/** A line of text at most `maxLength` long, trimmed, with no control characters; empty is kept as empty. */
export function line(key: string, maxLength: number, first: string, id: string, words: Words & { placeholder?: string }): TextOption {
  return { kind: 'text', id, ...words, maxLength, reset: () => forget(key), get: () => read(key) ?? first, set: (text) => write(key, [...text.replace(/[\u0000-\u001f\u007f]/g, '').trim()].slice(0, maxLength).join('')) };
}
/**
 * One field of a setting an app keeps as JSON (Photo's export settings): `tidy` reads what is kept the way the app does,
 * so a bad or missing value shows as the app's own default, and a change keeps every other field as it was.
 */
export function part<T extends object, K extends keyof T>(key: string, tidy: (raw: unknown) => T, field: K, choices: readonly { value: T[K]; label: string }[], id: string, words: Words): ChoiceOption {
  const now = (): T => { try { return tidy(JSON.parse(read(key) ?? 'null')); } catch { return tidy(null); } };
  return {
    kind: 'choice', id, ...words, reset: () => forget(key), choices: choices.map((c) => ({ id: String(c.value), label: c.label })),
    get: () => String(now()[field]),
    set: (v) => { const c = choices.find((x) => String(x.value) === v); if (c) write(key, JSON.stringify({ ...now(), [field]: c.value })); },
  };
}

const SIZE_NAMES: Record<(typeof READING_SIZES)[number], string> = { xs: 'Smallest', s: 'Small', m: 'Medium', l: 'Large', xl: 'Largest' };
const THEME_NAMES: Record<(typeof READING_THEMES)[number], string> = { auto: 'Match Mobius', sepia: 'Sepia', grey: 'Gray', night: 'Night' };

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
        get: () => String(calendarPrefs().firstDay ?? 'auto'), set: (v) => setCalendarPrefs({ firstDay: v === 'auto' ? null : (Number(v) as 0 | 1 | 6) }), reset: () => setCalendarPrefs({ firstDay: CALENDAR_DEFAULT.firstDay }) },
      { kind: 'switch', id: 'weekends', label: 'Show weekends', description: 'Off shows only Monday to Friday in Week and Month.', keywords: ['saturday', 'sunday', 'work week', 'five days'],
        get: () => calendarPrefs().weekends, set: (weekends) => setCalendarPrefs({ weekends }), reset: () => setCalendarPrefs({ weekends: CALENDAR_DEFAULT.weekends }) },
      { kind: 'switch', id: 'week-numbers', label: 'Week numbers', description: 'The number of each week of the year, beside it.', keywords: ['iso week', 'week of year'],
        get: () => calendarPrefs().weekNumbers, set: (weekNumbers) => setCalendarPrefs({ weekNumbers }), reset: () => setCalendarPrefs({ weekNumbers: CALENDAR_DEFAULT.weekNumbers }) },
      { kind: 'choice', id: 'event-length', label: 'New events last', description: 'How long an event is when you make it without saying.', keywords: ['duration', 'default length', 'meeting length'], choices: LENGTH_CHOICES,
        get: () => String(calendarPrefs().length), set: (v) => setCalendarPrefs({ length: Number(v) }), reset: () => setCalendarPrefs({ length: CALENDAR_DEFAULT.length }) },
      { kind: 'choice', id: 'work-start', group: 'Working hours', label: 'Work starts', description: 'Earlier is shaded in Day and Week, which open here.', keywords: ['working hours', 'office hours', 'start of day'], choices: WORK_CHOICES,
        get: () => String(calendarPrefs().workStart), set: (v) => { const start = Number(v); const p = calendarPrefs(); setCalendarPrefs({ workStart: start, workEnd: Math.max(p.workEnd, start + 30) }); }, reset: () => setCalendarPrefs({ workStart: CALENDAR_DEFAULT.workStart, workEnd: CALENDAR_DEFAULT.workEnd }) },
      { kind: 'choice', id: 'work-end', group: 'Working hours', label: 'Work ends', description: 'Later is shaded in Day and Week.', keywords: ['working hours', 'office hours', 'end of day'], choices: WORK_CHOICES,
        get: () => String(calendarPrefs().workEnd), set: (v) => { const end = Number(v); const p = calendarPrefs(); setCalendarPrefs({ workEnd: end, workStart: Math.min(p.workStart, end - 30) }); }, reset: () => setCalendarPrefs({ workStart: CALENDAR_DEFAULT.workStart, workEnd: CALENDAR_DEFAULT.workEnd }) },
      { kind: 'choice', id: 'work-days', group: 'Working hours', label: 'Working days', description: 'Other days are shaded all day.', keywords: ['work week', 'weekdays', 'days off'], choices: WORK_WEEKS.map(({ id, label }) => ({ id, label })),
        get: () => workWeekOf(calendarPrefs().workDays), set: (v) => setCalendarPrefs({ workDays: WORK_WEEKS.find((w) => w.id === v)?.days ?? [1, 2, 3, 4, 5] }), reset: () => setCalendarPrefs({ workDays: CALENDAR_DEFAULT.workDays }) },
      { kind: 'choice', id: 'birthday-alert', label: 'Birthday alerts', description: "When you're told about a contact's birthday.", keywords: ['birthdays', 'anniversary', 'reminder', 'contacts'], choices: BIRTHDAY_CHOICES,
        get: () => { const v = birthdayAlert(); return v === null ? 'none' : String(v); }, set: (v) => setBirthdayAlert(v === 'none' ? null : Number(v)), reset: () => forget('mobius.calendar.birthdayAlert') },
    ],
  },
  docs: {
    options: [
      pick('mobius.docs.font', [{ id: 'sans', label: 'Sans serif' }, { id: 'serif', label: 'Serif' }], 'sans', 'font', { label: 'Typeface', description: 'The typeface documents are written in.', keywords: ['font', 'serif', 'sans'] }),
      flag('mobius.docs.outline', true, 'outline', { label: 'Outline beside the page', description: 'The headings of the document, to jump between them.', keywords: ['headings', 'contents', 'navigation'] }),
      pick('mobius.docs.count', [{ id: 'words', label: 'Words' }, { id: 'characters', label: 'Characters' }, { id: 'minutes', label: 'Reading time' }], 'words', 'count', { label: 'Count under the title', description: 'What the line under the title counts. Clicking it there shows the next.', keywords: ['word count', 'characters', 'reading time'] }),
      flag('mobius.pdf.marks', false, 'marks', { label: 'Open with the comments list', description: 'The list of comments and marks in the file, beside the page.', group: 'PDF', keywords: ['pdf', 'annotations', 'comments', 'marks'] }),
      flag('mobius.publish.grid', false, 'grid', { label: 'Baseline grid', description: 'Lines a body-text line apart over the page, to line things up by.', group: 'Page layouts', keywords: ['publish', 'grid', 'guides', 'baseline'] }),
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
      flag('mobius.code.suggest', false, 'suggest', { label: 'Mobius suggests as you type', description: 'Gray text of what Mobius thinks comes next. Tab takes it.', group: 'Editing', keywords: ['completion', 'copilot', 'ghost text', 'ai'] }),
      flag('mobius.code.vim', false, 'vim', { label: 'Vim keys', description: 'Normal, insert and visual modes, as in Vim.', group: 'Editing', keywords: ['vim', 'modal', 'keys'] }),
      flag('mobius.code.emmet', true, 'emmet', { label: 'Emmet', description: 'Tab expands an abbreviation such as ul>li*3 in HTML and CSS.', group: 'Editing', keywords: ['emmet', 'html', 'css', 'abbreviations'] }),
      flag('mobius.code.pasteIndent', true, 'paste-indent', { label: 'Fit pasted lines to the indent', description: 'Pasted lines take the indent of where they go.', group: 'Editing', keywords: ['paste', 'indent'] }),
      pick(AUTOSAVE_KEY, AUTOSAVE_CHOICES, 'off', 'auto-save', { label: 'Auto save', description: 'Save files on their own: a second after you stop typing, or when you leave the file or the window.', group: 'On save', keywords: ['autosave', 'save automatically', 'after delay', 'focus change'] }),
      flag('mobius.code.formatOnSave', false, 'format-on-save', { label: 'Format on save', description: "The language server tidies the file each time it's saved.", group: 'On save', keywords: ['format', 'prettier', 'save'] }),
      flag('mobius.code.organizeOnSave', false, 'organize-on-save', { label: 'Sort imports on save', description: 'Imports are sorted and unused ones removed on save.', group: 'On save', keywords: ['imports', 'organize', 'organise', 'save'] }),
      flag('mobius.code.blame', true, 'blame', { label: 'Line blame', description: 'Who last changed the line you are on, and when.', group: 'Shown in the editor', keywords: ['git', 'blame', 'author'] }),
      flag('mobius.code.references', true, 'references', { label: 'Reference counts', description: 'How many places use each function or type, above it.', group: 'Shown in the editor', keywords: ['codelens', 'references', 'usages'] }),
      flag('mobius.code.inlayHints', true, 'inlay-hints', { label: 'Type and parameter hints', description: 'Gray names of types and parameters between the code.', group: 'Shown in the editor', keywords: ['inlay hints', 'types', 'parameters'] }),
      pick(CODE_FONT_KEY, CODE_FONT_SIZES.map((n) => ({ id: String(n), label: n === 13 ? '13 (standard)' : String(n) })), '13', 'font-size', { label: 'Text size', description: 'How large code is in the editor. Ctrl+= and Ctrl+- change it there too.', group: 'Shown in the editor', keywords: ['font size', 'zoom', 'bigger', 'smaller', 'text'] }),
      flag('mobius.code.minimap', true, 'minimap', { label: 'Minimap', description: 'The whole file drawn small beside the editor, when it is longer than the view. Click or drag to move through it.', group: 'Shown in the editor', keywords: ['minimap', 'overview', 'map', 'scroll'] }),
      flag('mobius.code.wordWrap', false, 'word-wrap', { label: 'Word wrap', description: 'Long lines go on to the next row instead of running off to the right. Alt+Z in the editor.', group: 'Shown in the editor', keywords: ['wrap', 'long lines', 'soft wrap'] }),
      flag('mobius.code.semantic', true, 'semantic', { label: 'Colors from the language server', description: 'Colors that know what each name is, not only how it looks.', group: 'Shown in the editor', keywords: ['semantic highlighting', 'colours', 'colors', 'syntax'] }),
    ],
  },
  browser: {
    links: [{ section: 'browser', label: 'Sites, bookmarks and history' }],
    options: [
      { kind: 'choice', id: 'reader-size', group: 'Reader', label: 'Text size', description: 'How large text is in Reader.', keywords: ['reader', 'font size', 'bigger', 'smaller'], choices: READING_SIZES.map((id) => ({ id, label: SIZE_NAMES[id] })),
        get: () => readLook().size, set: (v) => keepLook({ ...readLook(), size: v as (typeof READING_SIZES)[number] }), reset: () => keepLook({ ...readLook(), size: 'm' }) },
      { kind: 'choice', id: 'reader-face', group: 'Reader', label: 'Typeface', description: 'The typeface articles are shown in.', keywords: ['reader', 'font', 'serif', 'sans'], choices: [{ id: 'serif', label: 'Serif' }, { id: 'sans', label: 'Sans serif' }],
        get: () => readLook().face, set: (v) => keepLook({ ...readLook(), face: v === 'sans' ? 'sans' : 'serif' }), reset: () => keepLook({ ...readLook(), face: 'serif' }) },
      { kind: 'choice', id: 'reader-theme', group: 'Reader', label: 'Page color', description: 'The color behind articles.', keywords: ['reader', 'sepia', 'night', 'dark', 'color', 'background'], choices: READING_THEMES.map((id) => ({ id, label: THEME_NAMES[id] })),
        get: () => readLook().theme, set: (v) => keepLook({ ...readLook(), theme: v as (typeof READING_THEMES)[number] }), reset: () => keepLook({ ...readLook(), theme: 'auto' }) },
    ],
  },
  files: {
    options: [
      pick('mobius.files.view', [{ id: 'list', label: 'List' }, { id: 'grid', label: 'Icons' }, { id: 'columns', label: 'Columns' }], 'list', 'view', { label: 'Show folders as', description: 'How folders list what is in them. Changing the view in Files changes this too.', keywords: ['view', 'list', 'grid', 'icons', 'columns'] }),
    ],
  },
  mail: {
    links: [{ section: 'mail', label: 'Mail accounts' }],
    options: [
      count(UNDO_SEND_KEY, UNDO_SEND_RANGE, UNDO_SEND_SECONDS, 'undo-send', { label: 'Undo send', description: 'How long Send waits before the message goes. Until then, Undo takes it back.', group: 'Sending', keywords: ['undo send', 'delay', 'unsend', 'recall', 'seconds'] }),
    ],
  },
  photo: {
    options: [
      pick('mobius.photos.sort', [{ id: 'name', label: 'Name' }, { id: 'taken', label: 'Date taken' }], 'name', 'sort', { label: 'Sort albums by', description: 'The order albums are listed in.', keywords: ['order', 'albums', 'date'] }),
      part('mobius.photos.export', readExportSettings, 'format', PHOTO_FORMATS.map((f) => ({ value: f.value, label: f.label })), 'export-format', { label: 'Export as', description: 'The kind of file Export writes.', group: 'Export', keywords: ['jpeg', 'jpg', 'png', 'webp', 'format'] }),
      part('mobius.photos.export', readExportSettings, 'size', EXPORT_SIZES, 'export-size', { label: 'Export size', description: 'The longest side of an exported photo.', group: 'Export', keywords: ['resize', 'pixels', 'resolution'] }),
      part('mobius.photos.export', readExportSettings, 'quality', [60, 75, 85, 92, 100].map((q) => ({ value: q, label: q === EXPORT_DEFAULTS.quality ? `${q} (usual)` : String(q) })), 'export-quality', { label: 'Export quality', description: 'Higher keeps more detail in a bigger file. PNG is always full quality.', group: 'Export', keywords: ['jpeg quality', 'compression'] }),
      part('mobius.photos.print', readPrintSettings, 'paper', PHOTO_PAPERS.map((p) => ({ value: p.id, label: p.name })), 'print-paper', { label: 'Paper', description: 'The paper photos print on.', group: 'Print', keywords: ['letter', 'a4', 'print', 'paper size'] }),
      part('mobius.photos.print', readPrintSettings, 'layout', [{ value: 'one', label: 'One to a page' }, { value: 'sheet', label: 'Contact sheet' }], 'print-layout', { label: 'Print layout', description: 'One photo to a page, or many on a contact sheet.', group: 'Print', keywords: ['contact sheet', 'print'] }),
    ],
  },
  studio: {
    options: [
      pick(MUSIC_FORMAT, MUSIC_FORMATS.map((f) => ({ id: f.id, label: f.label })), 'wav32', 'export-format', { label: 'Export as', description: 'The kind of file a song or its stems are written as.', keywords: ['wav', 'flac', 'mp3', 'bit depth', 'bounce', 'render'] }),
      flag('mobius.music.countIn', true, 'count-in', { label: 'Count in before recording', description: 'A bar of clicks before recording starts.', group: 'Recording', keywords: ['metronome', 'pre-roll', 'count-in'] }),
      flag('mobius.music.pitchInKey', false, 'pitch-in-key', { label: 'Pitch edits stay in key', description: "Correcting or moving a sung note lands only on the song's key.", group: 'Pitch', keywords: ['tune', 'autotune', 'scale', 'key'] }),
    ],
  },
  sheets: {
    options: [
      pick('mobius.sheets.stat', [{ id: 'sum', label: 'Sum' }, { id: 'average', label: 'Average' }, { id: 'count', label: 'Count' }, { id: 'min', label: 'Min' }, { id: 'max', label: 'Max' }], 'sum', 'stat', { label: 'Figure for the selection', description: 'What the figure beside the sheet tabs shows for the chosen cells.', keywords: ['status bar', 'sum', 'average', 'count'] }),
    ],
  },
  cad: {
    options: [
      pick('mobius.cad.printer', PRINTERS.map((p) => ({ id: p.id, label: p.name })), 'bambu', 'printer', { label: '3D printer', description: 'The printer a part is checked against before printing.', keywords: ['3d print', 'bed size', 'slicer', 'bambu', 'prusa'] }),
    ],
  },
  rooms: {
    options: [
      pick('mobius.rooms.units', [{ id: 'metric', label: 'Meters' }, { id: 'imperial', label: 'Feet and inches' }], usualUnits(), 'units', { label: 'Lengths in', description: 'How wall lengths, sizes and floor areas are shown. Homes are kept in meters either way.', keywords: ['units', 'imperial', 'metric', 'feet', 'inches', 'metres', 'meters'] }),
    ],
  },
  contacts: { links: [{ section: 'contacts', label: 'Contacts accounts' }], options: [] },
  messages: { links: [{ section: 'messages', label: 'Message accounts' }], options: [] },
  skills: { links: [{ section: 'extensions', label: 'Store' }], options: [] },
};

export const appSettings = (app: string): AppSettings => APP_SETTINGS[app as AppId] ?? { options: [] };
