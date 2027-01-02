import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { Reorder } from 'motion/react';
import { popOut } from '../common/basics/motion';
import type { BrowserTabState } from '@mobius/shared';
import { APPS, DEFAULT_APPS, appName, isAvailable, isInstalled, isListed, recentApps, recentItems, wordsOf, type AppId, type RecentItem } from '../apps';
import { APP_ICONS, OWN_ICONS } from '../common/basics/Rail';
import { relativeTime } from '../common/time/relative-time';
import { quickAnswer } from './quick-answers';
import { afterPaint } from '../ui/frame';
import { FoundPhoto, meaningRows, useMeaning } from './launcher-meaning';
import { AI_COMMANDS, aboutPrompt, isQuestion, translateCommand, type AiCommand, type InlineAnswer, type LauncherAbout } from './launcher-ask';
import { RichText } from '../mobius/RichText';
import { clipboardQuery, findCopied, type LauncherClipboard } from './launcher-clipboard';
import { findSystemApps, findSystemCommands, folderOf, type LauncherSystem } from './launcher-system';
import type { SystemFile } from '@mobius/shared';
import { searchSettings, type SearchHit } from '../settings/manifest';

/** Whether a command's name, or the other words it is found by, start with what was typed. */
export function commandStarts(command: { label: string; also?: string }, q: string): boolean {
  return command.label.toLowerCase().startsWith(q) || (command.also ?? '').toLowerCase().startsWith(q);
}

/** Whether a settings hit is close enough to show in the launcher: a phrase of two or more words, or one word found in
 *  the setting's own name or where it is (not only in its description or search words). */
export function settingNamed(hit: Pick<SearchHit, 'label' | 'where'>, typed: string): boolean {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return true;
  const named = `${hit.label} ${hit.where}`.toLowerCase();
  return words.every((w) => named.includes(w));
}
import { aliasHit, cleanAlias, comboOf, keyHit, readShortcuts, shortcutFor, targetOf, withAlias, withKey, writeShortcuts, type Shortcut, type ShortcutTarget } from './launcher-shortcuts';
import { callQuicklink, keepNamed, parseCreate, readQuicklinks, readSaved, readSnippets, withSaved, withoutSaved, writeQuicklinks, writeSaved, writeSnippets, type Quicklink, type SavedCommand, type Snippet } from './launcher-commands';
import { DotCharacter, type CharacterState } from '../ui';
import type { LauncherWidget } from './launcher-widgets';
import { chosenEngine, fallbackName, onFallbacksChanged, readFallbacks, searchUrl, type FallbackSettings } from './launcher-fallbacks';
import { stopFinding } from './launcher-sources';
import { useFreshCallback } from '../common/basics/useFreshCallback';
import { withoutMarks, withoutToolTags } from '../common/pages/markdown';
import './launcher.css';

/** What an app's search found, as a row. */
const itemRow = (item: FoundItem): LauncherItem => ({ id: `item-${item.app}-${item.id}`, kind: 'item', app: item.app, label: item.label, detail: item.detail ?? appName(item.app), fields: item.fields, preview: item.preview, run: item.run, ...(item.show ? { show: item.show } : {}) });

/**
 * The launcher (Ctrl+K, and the Go button in the top bar): everything the app rail did, and the way to find anything
 * (docs/design/panel-layouts.md, "The Go button and Ctrl+K").
 *
 * - Nothing typed: Ask Mobius; the pinned apps in one row, each with a dot while something waits there (drag to
 *   reorder, Alt+Left and Alt+Right too; right-click to unpin); Recent, the things last open in any app; and Home,
 *   Activity, Abilities and Settings at the foot.
 * - Typing: one search over apps, items in every app, open pages and commands, with Ask Mobius always first, so a
 *   search that finds nothing becomes a question. Right-click an app to pin it.
 *
 * A dialog that acts modal (focus kept inside, Escape and a click outside close it, aria-modal), but is opened with
 * show(), not showModal(): a modal dialog makes the whole page inert, and undoing that restyled every element on each
 * close, which slowed every app switch made from here.
 */

export interface LauncherItem {
  id: string;
  kind: 'widget' | 'ask' | 'fallback' | 'alias' | 'about' | 'clip' | 'waiting' | 'agent' | 'task' | 'answer' | 'pinned' | 'recent' | 'tool' | 'place' | 'app' | 'space' | 'item' | 'system' | 'disk' | 'tab' | 'command' | 'grid' | 'meaning' | 'photo' | 'offer';
  label: string;
  detail?: string;
  disabled?: boolean;
  /** The app whose icon the row shows. */
  app?: AppId;
  /** Things waiting in this app (a pinned app's dot). */
  waiting?: number;
  /** The line of a document that is close in meaning, under its name. */
  says?: string;
  /** A found photo's file, drawn as a small picture. */
  path?: string;
  /** What pressing an offer does: Turn on. */
  press?: string;
  /** A place at the foot: its mark. */
  place?: Place;
  fields?: readonly LauncherField[];
  preview?: LauncherPreview;
  /** A widget's card (launcher-widgets.ts): its name small, the value in ink. */
  widget?: { title: string; value: string; quiet?: boolean };
  /** An agent's row: drawn as its dot character, in the state it is in. */
  character?: { name: string; state: CharacterState };
  run: () => void;
  /** Show it here, beside the open app, as a piece (a list, a day, a conversation), instead of opening its app. */
  show?: () => void;
}

/** Something found in an app as the person types: a note, a thread, an event, a file. */
export interface FoundItem { id: string; app: AppId; label: string; detail?: string; run: () => void; fields?: readonly LauncherField[]; preview?: LauncherPreview; /** Shows it beside the open app as a piece (the row's Show here). */ show?: () => void }

/** What a command read from the rest of the line ("lunch with Sam fri 1pm"): each part, named, shown under the field. */
export interface LauncherField { label: string; value: string }

/** What the chosen row is, shown beside the list before it is opened: a mail's first lines, an event's time. */
export interface LauncherPreview { title: string; meta?: string; body?: string; rows?: readonly (readonly [string, string])[] }

export type Place = 'home' | 'activity' | 'changes' | 'abilities' | 'settings';

/** Something waiting for you, at the top of an empty launcher: "Plan the P2 build week, needs your answer". */
export interface LauncherHomeRow { id: string; label: string; detail?: string; app?: AppId; run: () => void }
/** A widget at the top of an empty launcher (launcher-widgets.ts), with where it goes. */
export type LauncherWidgetRow = LauncherWidget & { run: () => void };
/** A task handed to Mobius in the background (Start a task): what it is doing now, or that it is done. */
export interface LauncherTaskRow { id: string; label: string; detail: string; state: 'working' | 'needs-you' | 'done' | 'failed'; run: () => void }
/** An agent at work, drawn as its dot character. */
export interface LauncherAgentRow { id: string; name: string; state: CharacterState; detail?: string; run: () => void }
const PLACE_NAMES: Record<Place, string> = { home: 'Desk', activity: 'Activity', changes: 'Changes', abilities: 'Store', settings: 'Settings' };
const HOME_ICON = <><path d="M3.5 9 10 3.5 16.5 9" /><path d="M5 7.8V16h10V7.8" /></>;
const PLACE_ICONS: Record<Place, ReactNode> = { home: HOME_ICON, activity: OWN_ICONS.activity, changes: OWN_ICONS.changes, abilities: OWN_ICONS.extensions, settings: OWN_ICONS.settings };

interface Props {
  open: boolean;
  onClose: () => void;
  tabs: BrowserTabState[];
  onNewTab: () => void;
  onActivateTab: (id: string) => void;
  onOpenApp: (id: AppId) => void;
  /** Hand what was typed to Mobius as a question. */
  onAsk?: (text: string) => void;
  /** Words that could not be asked yet: they stand in the field again until they are changed, asked or put away with Esc. */
  unasked?: { current: string };
  /** Ask Mobius with nothing typed: open the Mobius panel. */
  onOpenMobius?: () => void;
  /** Everything the menus can do now, to find by name. */
  commands?: readonly { id: string; label: string; detail?: string; also?: string; run: () => void }[];
  /** The pinned apps, in order (the person's choice). Ctrl+1 to Ctrl+9 open the first nine. */
  /** As saved: a name no longer an app (Search, folded into Ctrl+K) is left out. */
  pinned?: readonly string[];
  /** Reorder, pin or unpin. Without it the row can't be changed here. */
  onPinned?: (apps: AppId[]) => void;
  /** How many things wait in each app, for the dots. */
  waiting?: Partial<Record<AppId, number>>;
  /** The things last open in any app, newest first (by default, what `noteRecentItem` kept). */
  recent?: readonly RecentItem[];
  onOpenRecent?: (item: RecentItem) => void;
  /** Items in every app that match what was typed (notes, threads, events, files), best first. A promise when some
   *  sources answer later: what was found before stays until it comes, with a thin line under the field meanwhile. */
  find?: (query: string) => readonly FoundItem[] | Promise<readonly FoundItem[]>;
  /** The open app's own tools that fit what was typed (window/useMenus.tsx, from the one-row bar): known at once, unlike `find`. */
  tools?: (query: string) => readonly FoundItem[];
  /** The Desk, Activity, Store and Settings at the foot: each one shown when given. */
  places?: Partial<Record<Place, () => void>>;
  /** Opens Settings at a setting found by name, as Raycast's settings search does. */
  onOpenSetting?: (hit: SearchHit) => void;
  /** For the reference sheet: drawn in place, open, instead of as a modal dialog. */
  inline?: boolean;
  /** For the reference sheet: the time Recent counts from. */
  now?: number;
  /** Ask Mobius about a row (Alt+Enter, or Ask Mobius about this in its actions): Mobius opens with it attached. */
  onAskAbout?: (item: { app?: AppId; label: string; detail?: string }) => void;
  /** Changes when the launcher's key is pressed again while it is open: it switches to All apps and back. */
  again?: number;
  /** The field of the Desk (docs/design/desk.md): all apps are shown beside it, so this list has no view of them. Shut, it lists nothing and hears your own keys, as the window's launcher does. */
  onAllApps?: () => void;
  /** Changes when All apps is asked for: it opens on its apps. */
  showApps?: number;
  /** For the reference sheet: start in All apps. */
  startIn?: LauncherView;
  /** Opened already narrowed to one app (Ctrl+O in Notes); `n` changes with each such opening. */
  scopeTo?: { app: AppId; n: number } | undefined;
  /** An app's own items with nothing typed, when narrowed to it (Notes: the notes edited last). */
  recentIn?: (app: AppId) => readonly FoundItem[];
  /** Narrowed to an app and nothing found: the item that makes one with the typed words (New note “…”). */
  makeIn?: (app: AppId, text: string) => FoundItem | null;
  /** Ask a question here and show the answer as it comes (launcher-ask.ts). Returns a function that stops listening. */
  askInline?: (question: string, update: (answer: InlineAnswer) => void) => () => void;
  /** Continue in Mobius: open the conversation the inline answer was asked in. */
  onContinue?: (conversation: string) => void;
  /** With nothing typed: what waits for you (answers Mobius needs, changes not kept) and agents at work, at the top. */
  home?: { waiting: readonly LauncherHomeRow[]; agents: readonly LauncherAgentRow[] };
  /** In the floating Mobius over other programs (FloatWindow.tsx): Mobius's mark leads the field, and these end it. */
  floating?: { mark: ReactNode; actions: (typed: string) => ReactNode; /** Above the field: what goes with the question. */ with?: ReactNode };
  /** Opens as the field alone, with All apps, the Desk and Activity beside it; the down arrow brings the rest. */
  fieldAlone?: boolean;
  /** Enter asks, unless what is typed is the name of something (the Desk's field, where asking is the first thing it is for). */
  asksFirst?: boolean;
  /** With nothing typed: the widgets chosen in Settings › Launcher (next event, due today, unread mail, model usage), in a row at the top. */
  widgets?: readonly LauncherWidgetRow[];
  /** Start a task with what is typed: it runs in the background (Ctrl+Enter, or the Start a task fallback). */
  onStartTask?: (text: string) => void;
  /** Where a task started now would run, when not the usual chat: "In a worktree of Kestrel" (a code task). */
  taskWhere?: string;
  /** With nothing typed: tasks running in the background, and those just done, with their live progress. */
  tasks?: readonly LauncherTaskRow[];
  /** What was selected in the open app as the launcher opened: the AI commands work on it, and what is typed is asked about it. */
  about?: LauncherAbout;
  /** The computer's own apps and commands (Start menu apps, Lock, Sleep, Empty the Recycle Bin), from the desktop app. */
  system?: LauncherSystem;
  /** Clipboard history: what was copied lately, shown for "clipboard" (or "clip", "cb"). */
  clipboard?: LauncherClipboard;
  /** Open a file of the workspace in its app, at the words it says: with it, what is close in meaning is found too (launcher-meaning.tsx). */
  onOpenFile?: (path: string, says?: string) => void;
  /** Open a web address (a quicklink) in the Browser. */
  onOpenUrl?: (url: string) => void;
  /** For the reference sheet: an answer already given to what is typed. */
  answered?: { question: string; answer: InlineAnswer };
}

/** The start (Ask, Pinned, Recent, places), or every app as a grid. */
export type LauncherView = 'start' | 'apps';
/** How long Enter waits for what is typed to be looked up. */
const ENTER_WAIT_MS = 400;
/** All apps is a grid this many tiles across. */
export const GRID_COLS = 7;

const SECTION: Record<LauncherItem['kind'], string> = {
  widget: 'Today', ask: 'Ask Mobius', fallback: 'Fallbacks', alias: 'Your alias', about: 'About the selection', clip: 'Clipboard history', waiting: 'Waiting for you', agent: 'Agents at work', task: 'Tasks', answer: 'Answer', pinned: 'Pinned', recent: 'Recent', tool: 'Tools here', place: 'Places', app: 'Apps', space: 'Spaces', item: 'In your apps', system: 'On this computer', disk: 'Files', tab: 'Open pages', command: 'Commands', grid: 'All apps', meaning: 'Close in meaning', photo: 'Photos', offer: 'Close in meaning',
};
/** Whether a command is named in full, or begun in words that can only be its name ("Try the D"). */
const isNamed = (item: Pick<LauncherItem, 'id' | 'kind' | 'label'>, q: string): boolean => {
  const label = item.label.toLowerCase();
  return item.kind === 'command' && item.id.startsWith('cmd-') && (label === q || (q.includes(' ') && q.length >= 6 && label.startsWith(q)));
};
/** One's own thing whose whole name is typed: shown before Ask, as Enter opens it. A name that reads as a question is asked again. */
const isThing = (item: Pick<LauncherItem, 'kind' | 'label'>, q: string): boolean => ['item', 'recent', 'tab'].includes(item.kind) && q.length > 1 && item.label.trim().toLowerCase() === q && !isQuestion(q);
/** Whether what is typed names this row, so Enter opens it where asking comes first: its whole name, or for one's own things and places also how it begins. */
export function isMeant(item: Pick<LauncherItem, 'id' | 'kind' | 'label' | 'app'>, typed: string): boolean {
  if (['answer', 'clip', 'alias', 'about'].includes(item.kind) || /^(ql-|make-kept)/.test(item.id)) return true;
  const label = item.label.trim().toLowerCase(), q = typed.trim().toLowerCase();
  // A thread is named by what was asked in it: the same words again ask again, and the arrows open the earlier one.
  if (item.app === 'agent' && ['item', 'recent'].includes(item.kind) && (label === q || label.replace(/(…|\.{3})$/, '').trim() === q)) return false;
  if (label === q || isNamed(item, q)) return true;
  const own = ['app', 'item', 'recent', 'tab'].includes(item.kind) || (item.kind === 'place' && item.id.startsWith('place-')) || item.id.startsWith('cmd-space-');
  if (!own || q.length < 2 || isQuestion(typed)) return false;
  // Or words of the title, wherever they stand: "second cafe" is the quote called that.
  const words = label.split(/[^\p{L}\p{N}]+/u);
  return label.startsWith(q) || (item.kind !== 'app' && item.kind !== 'place' && q.length > 3 && q.split(/\s+/).every((word) => words.includes(word)));
}
/** The groups in the order they are drawn. Typed, the group of the row Enter opens (`first`) comes right after Ask Mobius, so the highlighted row is never below others; a command or a thing named in full (`ahead`) comes before Ask itself. */
export function sectionsOf(kinds: readonly LauncherItem['kind'][], first: LauncherItem['kind'] | null, ahead = false): LauncherItem['kind'][] {
  const all = (Object.keys(SECTION) as LauncherItem['kind'][]).filter((kind) => kinds.includes(kind));
  if (!first || first === 'ask') return all;
  const rest = all.filter((kind) => kind !== first);
  rest.splice(ahead ? 0 : rest.indexOf('ask') + 1, 0, first);
  return rest;
}
/** What only may be what was meant: Enter asks instead, and the arrows or a click open it. */
const GUESSED = new Set<LauncherItem['kind']>(['meaning', 'photo', 'offer']);
/** The kinds laid out in a row (left and right move along them). */
const ACROSS = new Set<LauncherItem['kind']>(['widget', 'pinned', 'place', 'grid', 'photo']);

/** Apps in the order to offer them: recent first when nothing is typed, else names starting with the words first. */
export function rankApps<T extends { id: AppId; name: string }>(apps: readonly T[], q: string, recent: readonly AppId[] = recentApps(6)): T[] {
  const score = (a: T) => (q ? (a.name.toLowerCase().startsWith(q) ? 0 : 1) : (recent.includes(a.id) ? recent.indexOf(a.id) - 100 : 0));
  return apps.map((a, i) => ({ a, i, s: score(a) })).sort((x, y) => x.s - y.s || x.i - y.i).map((x) => x.a);
}

/** The pinned apps that can be opened, in order; by default the everyday apps. Home is a place, not a pin. */
export const pinnedApps = (pinned?: readonly string[]): AppId[] => [...new Set(pinned ?? DEFAULT_APPS)].filter((id): id is AppId => id !== 'agent' && isAvailable(id));

/**
 * Where the arrows go. Items are drawn in rows: the pinned apps share a row across, and so do the places; All apps
 * is a grid `GRID_COLS` across; every other item is a row of its own. Up and Down go to the row above or below (into a row across, to the same place in it, or
 * its end), wrapping round; Left and Right move along a row across.
 */
export function stepFrom(kinds: readonly LauncherItem['kind'][], at: number, key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): number {
  if (!kinds.length) return 0;
  const rows: number[][] = [];
  kinds.forEach((kind, i) => {
    const last = rows[rows.length - 1];
    if (last && ACROSS.has(kind) && kinds[last[0]!] === kind && !(kind === 'grid' && last.length >= GRID_COLS)) last.push(i);
    else rows.push([i]);
  });
  const r = rows.findIndex((row) => row.includes(at));
  if (r < 0) return 0;
  const row = rows[r]!;
  const c = row.indexOf(at);
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    if (row.length < 2) return at;
    return row[Math.min(row.length - 1, Math.max(0, c + (key === 'ArrowRight' ? 1 : -1)))]!;
  }
  const next = rows[(r + (key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]!;
  return next[Math.min(c, next.length - 1)]!;
}

/** Every app that can be opened now, A to Z: what All apps shows. */
export const everyApp = (): AppId[] => APPS.filter((a) => a.available && isListed(a) && isInstalled(a.id) && a.id !== 'agent').sort((x, y) => x.name.localeCompare(y.name)).map((a) => a.id);

/** A name with the typed words drawn in ink: the first place they appear, or nothing marked. */
export function marked(label: string, query: string): ReactNode {
  const q = query.trim();
  const at = q ? label.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (at < 0) return label;
  return <>{label.slice(0, at)}<mark className="launcher-match">{label.slice(at, at + q.length)}</mark>{label.slice(at + q.length)}</>;
}

/** With ">" first, only commands: those matching the words after it. Null when the text doesn't start with ">". */
export function commandsOnly<T extends { label: string; detail?: string }>(commands: readonly T[], text: string, limit = 30): T[] | null {
  const typed = text.trim();
  if (!typed.startsWith('>')) return null;
  const words = typed.slice(1).trim().toLowerCase();
  return commands.filter((c) => `${c.label} ${c.detail ?? ''}`.toLowerCase().includes(words)).slice(0, limit);
}

/**
 * What was picked for what was typed, so it rises next time (Raycast's and Spotlight's way). Keyed by the first three
 * letters typed, so "no", "not" and "note" share what they learned. Kept on this device only, never sent anywhere.
 */
export type Choices = Record<string, Record<string, number>>;
const CHOICES_KEY = 'mobius.launcher.choices';
const choiceKey = (query: string) => query.trim().toLowerCase().slice(0, 3);

/** Count one pick of `id` for `query`. Each prefix keeps its 20 most picked. */
export function noteChoice(choices: Choices, query: string, id: string): Choices {
  const key = choiceKey(query);
  if (!key) return choices;
  const counts = { ...choices[key], [id]: (choices[key]?.[id] ?? 0) + 1 };
  const kept = Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 20));
  return { ...choices, [key]: kept };
}

/** Within each kind, the ones picked most for this query first; the rest keep their order. Ask stays first. */
const NOTHING: LauncherItem[] = [];

export function rankByChoice<T extends { id: string; kind: string }>(items: readonly T[], choices: Choices, query: string): T[] {
  const counts = choices[choiceKey(query)];
  if (!counts) return [...items];
  const kindOrder = [...new Set(items.map((i) => i.kind))];
  return kindOrder.flatMap((kind) => items.map((item, i) => ({ item, i })).filter(({ item }) => item.kind === kind)
    .sort((a, b) => (counts[b.item.id] ?? 0) - (counts[a.item.id] ?? 0) || a.i - b.i).map(({ item }) => item));
}

function readChoices(): Choices {
  try { const v = JSON.parse(window.localStorage.getItem(CHOICES_KEY) ?? '{}') as unknown; return v && typeof v === 'object' ? v as Choices : {}; } catch { return {}; }
}
function writeChoices(choices: Choices) {
  try { window.localStorage.setItem(CHOICES_KEY, JSON.stringify(choices)); } catch { /* Not kept. */ }
}

/** Nothing matched: the fallbacks that are on, in their order (Ask keeps its row, as a fallback); the list as it was when none are. */
export function fallbackRows(list: LauncherItem[], typed: string, fallbacks: FallbackSettings, links: readonly Quicklink[], onOpenUrl?: (url: string) => void, onStartTask?: (text: string) => void, taskWhere?: string): LauncherItem[] {
  const ask = list.find((item) => item.id === 'ask');
  const short = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
  const rows = fallbacks.choices.filter((c) => c.on).flatMap<LauncherItem>((c) => {
    if (c.id === 'ask') return ask ? [{ ...ask, kind: 'fallback' }] : [];
    if (c.id === 'task') return onStartTask ? [{ id: 'fallback-task', kind: 'fallback', label: `${taskWhere ? 'Start a code task' : 'Start a task'}: “${short(typed, 50)}”`, detail: `${taskWhere ?? 'In the background'} · Ctrl+↵`, run: () => onStartTask(typed) }] : [];
    if (!onOpenUrl) return [];
    if (c.id === 'web') {
      const engine = chosenEngine(fallbacks);
      return [{ id: 'fallback-web', kind: 'fallback', label: `Search the web for “${short(typed, 50)}”`, detail: engine.label, run: () => onOpenUrl(searchUrl(fallbacks, typed)) }];
    }
    const link = links.find((l) => `ql:${l.id}` === c.id);
    if (!link) return [];
    const url = link.url.split('{query}').join(encodeURIComponent(typed));
    return [{ id: `fallback-${c.id}`, kind: 'fallback', label: `${fallbackName(c.id, links)} for “${short(typed, 40)}”`, detail: (() => { try { return new URL(url).host; } catch { return undefined; } })(), run: () => onOpenUrl(url) }];
  });
  return rows.length ? rows : list;
}

/** "Mail" or "Mail, 3 waiting". */
export const withWaiting = (name: string, waiting = 0) => (waiting > 0 ? `${name}, ${waiting} waiting` : name);

const AppMark = ({ app, place, kind }: { app?: AppId; place?: Place; kind: LauncherItem['kind'] }) => (
  <span className="launcher-icon" data-kind={kind} aria-hidden="true">
    {place ? <svg viewBox="0 0 20 20" data-place={place}>{PLACE_ICONS[place]}</svg>
      : app ? <svg viewBox="0 0 20 20" data-app={app}>{APP_ICONS[app]}</svg>
        : kind === 'ask' || kind === 'about' ? <svg viewBox="0 0 20 20" data-app="agent">{APP_ICONS.agent}</svg>
          : kind === 'tab' ? <svg viewBox="0 0 20 20" data-app="browser">{APP_ICONS.browser}</svg>
          : kind === 'disk' ? <svg viewBox="0 0 20 20" data-disk=""><path d="M6 3.5h5.5L15 7v9.5H6z M11.5 3.5V7H15" /></svg>
          : kind === 'system' ? <svg viewBox="0 0 20 20" data-system=""><rect x="3.5" y="4.5" width="13" height="9" rx="1.5" /><path d="M7.5 16.5h5M10 13.5v3" /></svg>
          : kind === 'clip' ? <svg viewBox="0 0 20 20" data-clip=""><path d="M7 4H6a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 6 17h8a1.5 1.5 0 0 0 1.5-1.5v-10A1.5 1.5 0 0 0 14 4h-1M8 3h4v2.5H8z" /></svg>
          : kind === 'answer' ? <svg viewBox="0 0 20 20" data-answer=""><path d="M5 8h10M5 12h10" /></svg>
          : kind === 'fallback' ? <svg viewBox="0 0 20 20" data-fallback=""><circle cx="9" cy="9" r="5" /><path d="m13 13 3.5 3.5" /></svg>
            : <svg viewBox="0 0 20 20"><path d="M6 7l-3 3 3 3M9 14h8" /></svg>}
  </span>
);

const AllAppsMark = () => <svg viewBox="0 0 20 20" data-all-apps="" aria-hidden="true"><rect x="4" y="4" width="4.5" height="4.5" rx="1" /><rect x="11.5" y="4" width="4.5" height="4.5" rx="1" /><rect x="4" y="11.5" width="4.5" height="4.5" rx="1" /><rect x="11.5" y="11.5" width="4.5" height="4.5" rx="1" /></svg>;

export function Launcher({
  open, onClose, tabs, onNewTab, onActivateTab, onOpenApp, onAsk, unasked, onOpenMobius, commands = [], pinned, onPinned, waiting = {}, recent, onOpenRecent, find, tools,
  places = {}, onOpenSetting, inline = false, fieldAlone = false, asksFirst = false, floating, onAllApps, now, again, showApps, startIn = 'start', scopeTo, recentIn, makeIn, onAskAbout, askInline, onContinue, answered, home, widgets, onStartTask, taskWhere, tasks, about, onOpenUrl, onOpenFile, clipboard, system,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Where the focus was before it opened, to give it back on close (showModal() did this by itself).
  const returnTo = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(answered?.question ?? unasked?.current ?? '');
  // The answer to a question asked here, while the words asked are still what is typed.
  const [inlineAnswer, setInlineAnswer] = useState<{ question: string; answer: InlineAnswer } | null>(answered ?? null);
  const stopListening = useRef<(() => void) | null>(null);
  useEffect(() => () => stopListening.current?.(), []);
  // About this: the selection, until it is left out (its x, or Backspace with nothing typed). Each opening brings it back.
  const [aboutLeftOut, setAboutLeftOut] = useState(false);
  useEffect(() => { if (open) setAboutLeftOut(false); }, [open, about]);
  const aboutNow = aboutLeftOut || !askInline ? undefined : about;
  // Commands you saved: a question asked about a selection, kept under a name.
  const [saved, setSaved] = useState<SavedCommand[]>(() => (typeof window === 'undefined' ? [] : readSaved()));
  const keepSaved = useCallback((next: SavedCommand[]) => { setSaved(next); writeSaved(next); }, []);
  const savedRef = useRef(saved);
  savedRef.current = saved;
  // Quicklinks and snippets, kept on this computer.
  const [links, setLinks] = useState<Quicklink[]>(() => (typeof window === 'undefined' ? [] : readQuicklinks()));
  const [snippets, setSnippets] = useState<Snippet[]>(() => (typeof window === 'undefined' ? [] : readSnippets()));
  const keepLinks = useCallback((next: Quicklink[]) => { setLinks(next); writeQuicklinks(next); }, []);
  const keepSnippets = useCallback((next: Snippet[]) => { setSnippets(next); writeSnippets(next); }, []);
  // Fallbacks (launcher-fallbacks.ts): what to do with the words when nothing matches, as chosen in Settings › Launcher.
  const [fallbacks, setFallbacks] = useState<FallbackSettings>(() => (typeof window === 'undefined' ? { choices: [{ id: 'ask', on: true }, { id: 'web', on: true }], engine: 'duckduckgo' } : readFallbacks(readQuicklinks())));
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (open) setFallbacks(readFallbacks(readQuicklinks()));
    return onFallbacksChanged(() => setFallbacks(readFallbacks(readQuicklinks())));
  }, [open]);
  // Files on disk: asked a moment after typing stops, and kept only for the words they were found for.
  const [disk, setDisk] = useState<{ text: string; files: readonly SystemFile[] } | null>(null);
  useEffect(() => {
    const text = query.trim();
    if (!system?.files || text.length < 2 || !open) return;
    let live = true;
    const timer = setTimeout(() => { void system.files!(text).then((files) => { if (live) setDisk({ text, files: Array.isArray(files) ? files : [] }); }, () => undefined); }, 150);
    return () => { live = false; clearTimeout(timer); };
  }, [query, system, open]);
  // What is close in meaning to the words, under what they found themselves.
  const near = useMeaning(query, open && !!onOpenFile && !query.trim().startsWith('>'));
  const keptRef = useRef({ links, snippets });
  keptRef.current = { links, snippets };
  // Aliases and keys of your own (launcher-shortcuts.ts), and the row one is being given to.
  const [shortcuts, setShortcuts] = useState<Shortcut[]>(() => (typeof window === 'undefined' ? [] : readShortcuts()));
  const keepShortcuts = useCallback((next: Shortcut[]) => { setShortcuts(next); writeShortcuts(next); }, []);
  const [naming, setNaming] = useState<{ target: ShortcutTarget; label: string; what: 'alias' | 'key'; back: LauncherItem } | null>(null);
  // Read again each time it opens: Settings › Launcher can change or remove any of them while it is closed.
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    setSaved(readSaved()); setLinks(readQuicklinks()); setSnippets(readSnippets()); setShortcuts(readShortcuts());
  }, [open]);
  // A command or question about the selection, answered here; what is typed becomes its name, so the answer stays with it.
  const askAboutSelection = useFreshCallback((name: string, instruction: string) => {
    if (!askInline || !aboutNow) return;
    stopListening.current?.();
    setQuery(name);
    stopListening.current = askInline(aboutPrompt(name, instruction, aboutNow), (answer) => setInlineAnswer({ question: name, answer }));
    setChosenId('ask-continue');
  }, [askInline, aboutNow]);
  // null: the default row (what was found, or Ask when nothing was). An item's id once the arrows or pointer chose,
  // so results that arrive later never move what is chosen.
  const [chosenId, setChosenId] = useState<string | null>(null);
  // Kept while Mobius runs: it opens again in the view it was left in.
  const [view, setView] = useState<LauncherView>(startIn);
  // Narrowed to one app (Tab on an app), or showing one row's actions (Shift+Enter).
  const [scope, setScope] = useState<AppId | null>(null);
  const [actionsFor, setActionsFor] = useState<LauncherItem | null>(null);
  const switchView = useCallback((to: LauncherView) => { setView(to); setQuery(''); setChosenId(null); setScope(null); setActionsFor(null); }, []);
  // Opened narrowed (Ctrl+O): each new request narrows it once, so a later plain opening is not narrowed again.
  const scopedFor = useRef(0);
  useEffect(() => {
    if (!open || !scopeTo || scopedFor.current === scopeTo.n) return;
    scopedFor.current = scopeTo.n;
    setView('start'); setQuery(''); setChosenId(null); setActionsFor(null); setScope(scopeTo.app);
  }, [open, scopeTo]);
  const againWas = useRef(again);
  useEffect(() => {
    if (againWas.current === again) return;
    againWas.current = again;
    if (open) switchView(view === 'apps' ? 'start' : 'apps');
  }, [again, open, view, switchView]);
  const appsWas = useRef(showApps);
  useEffect(() => {
    if (!open || appsWas.current === showApps) return;
    appsWas.current = showApps;
    switchView('apps');
  }, [showApps, open, switchView]);
  const [grown, setGrown] = useState(false);
  // The field and nothing else, until something is typed, chosen from its buttons, or asked for with the down arrow.
  const alone = fieldAlone && (!inline || !!floating) && !grown && (!query || (inline && !open)) && view === 'start' && !scope && !actionsFor && !naming && !aboutNow;
  const [status, setStatus] = useState('');
  // While a pinned app is dragged the order lives here; it is saved once, when it is let go.
  const [dragOrder, setDragOrder] = useState<AppId[] | null>(null);
  const dragOrderRef = useRef(dragOrder);
  dragOrderRef.current = dragOrder;
  const dragged = useRef(false);

  // Before paint, so there is never a frame where it is closing but not yet marked as leaving: an app that waits for
  // the launcher to go before taking the keys (a new document's editor) must see it leaving at once.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element || inline) return;
    // Still leaving from the last close: it stays, whole again, as if it never went.
    if (open && element.open && element.dataset.leaving !== undefined) {
      delete element.dataset.leaving;
      element.getAnimations().forEach((a) => a.cancel());
      input.current?.focus();
    } else if (open && !element.open) {
      // The field is already empty: it was emptied as the launcher closed. Emptying it only now, after it shows, could
      // land after the first letters typed into it, and the same words typed again went unseen (the field already held
      // them), so Enter opened whatever was first for an empty field.
      returnTo.current = document.activeElement instanceof HTMLElement && !element.contains(document.activeElement) ? document.activeElement : null;
      element.show();
      input.current?.focus();
    } else if (!open && element.open && element.dataset.leaving === undefined) {
      const focusWasInside = element.contains(document.activeElement);
      // The focus goes back at once, so the next keys reach the app while the launcher fades out.
      const back = returnTo.current;
      returnTo.current = null;
      if (focusWasInside && back?.isConnected) back.focus({ preventScroll: true });
      // Where it was may be gone, as after going to another app: still, no key may go to a launcher on its way out (its own
      // key again, pressed quickly, was lost there).
      else if (focusWasInside && document.activeElement instanceof HTMLElement) document.activeElement.blur();
      element.dataset.leaving = '';
      void popOut(element, 'translateX(-50%)').then(() => {
        if (element.dataset.leaving === undefined) return;
        delete element.dataset.leaving;
        // Closing a dialog gives the focus back to where it was when it opened, even after the app has moved it on
        // (a new document's text takes it): keep it where it is now.
        const now = document.activeElement instanceof HTMLElement && !element.contains(document.activeElement) ? document.activeElement : null;
        element.close();
        if (now && document.activeElement !== now && now.isConnected) now.focus({ preventScroll: true });
        element.getAnimations().forEach((a) => a.cancel());
      });
    }
  }, [open, inline]);
  // However it closed (a choice, Escape, a click outside), it is empty and unchosen for next time.
  useEffect(() => {
    if (open) return;
    stopFinding();
    setQuery(unasked?.current ?? '');
    setChosenId(null);
    setScope(null);
    setActionsFor(null);
    setNaming(null);
    setGrown(false);
    setInlineAnswer(null);
    stopListening.current?.();
    stopListening.current = null;
    setStatus('');
    setDragOrder(null);
  }, [open]);

  // While it is open the keys are its own: something behind it that takes the focus as it loads (an editor opening a
  // page) hands it back, so Enter opens what was found instead of going into that page.
  useEffect(() => {
    if (!open || inline) return undefined;
    const keep = (event: FocusEvent) => {
      const element = dialog.current;
      if (element?.open && event.target instanceof Node && !element.contains(event.target)) input.current?.focus();
    };
    // Not a modal dialog (see the top of this file), so Tab is kept inside here, and Escape closes it wherever the focus is.
    const trap = (event: globalThis.KeyboardEvent) => {
      const element = dialog.current;
      if (!element?.open || event.defaultPrevented) return;
      if (event.key === 'Escape' && !element.contains(event.target as Node)) { event.preventDefault(); onCloseRef.current(); return; }
      if (event.key !== 'Tab') return;
      const stops = [...element.querySelectorAll<HTMLElement>('input, select, textarea, button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
      if (stops.length === 0) return;
      const first = stops[0]!, last = stops[stops.length - 1]!;
      const at = document.activeElement;
      if (!element.contains(at) || (event.shiftKey && at === first) || (!event.shiftKey && at === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('focusin', keep, true);
    document.addEventListener('keydown', trap);
    return () => { document.removeEventListener('focusin', keep, true); document.removeEventListener('keydown', trap); };
  }, [open, inline]);

  const pins = useMemo(() => dragOrder ?? pinnedApps(pinned), [dragOrder, pinned]);
  // Read as it opens, so what was opened since shows.
  const lastOpen = useMemo(() => recent ?? (open ? recentItems(6) : []), [recent, open]);

  const pin = useFreshCallback((id: AppId, on: boolean) => {
    if (!onPinned) return;
    const was = pinnedApps(pinned);
    if (on === was.includes(id)) return;
    onPinned(on ? [...was, id] : was.filter((a) => a !== id));
    setStatus(on ? `${appName(id)} pinned` : `${appName(id)} unpinned`);
  }, [onPinned, pinned]);

  /** What a query finds, in the order shown. */
  const pinRef = useRef(pin);
  pinRef.current = pin;
  const narrow = useCallback((app: AppId) => { setScope(app); setActionsFor(null); setQuery(''); setChosenId(null); input.current?.focus(); }, []);
  const narrowRef = useRef(narrow);
  narrowRef.current = narrow;

  /** Give a row an alias or a key of its own, or take one away. Shown in its actions; the launcher stays open. */
  const shortcutActs = useFreshCallback((item: LauncherItem): LauncherItem[] => {
    const target = targetOf(item.id);
    if (!target) return [];
    const label = item.kind === 'command' || item.kind === 'place' || item.kind === 'alias' ? item.label : item.label.replace(/^Open /, '');
    const had = shortcutFor(shortcuts, target);
    const act = (id: string, text: string, run: () => void, detail?: string): LauncherItem => ({ id: `act-${id}`, kind: 'command', label: text, detail, run });
    const name = (what: 'alias' | 'key') => () => { setNaming({ target, label, what, back: item }); setActionsFor(null); setQuery(''); setChosenId(null); input.current?.focus(); };
    return [
      act('alias', had?.alias ? 'Change alias' : 'Add an alias', name('alias'), had?.alias),
      ...(had?.alias ? [act('unalias', 'Remove the alias', () => { keepShortcuts(withAlias(shortcuts, target, label, null)); setStatus(`Alias ${had.alias} removed`); setActionsFor(null); setQuery(''); })] : []),
      act('key', had?.key ? 'Change key' : 'Set a key', name('key'), had?.key),
      ...(had?.key ? [act('unkey', 'Remove the key', () => { keepShortcuts(withKey(shortcuts, target, label, null)); setStatus(`${had.key} removed`); setActionsFor(null); setQuery(''); })] : []),
    ];
  }, [shortcuts, keepShortcuts]);

  /** What can be done with a row: shown by Shift+Enter. */
  const actionsOf = useFreshCallback((item: LauncherItem): LauncherItem[] => {
    const act = (id: string, label: string, run: () => void, detail?: string): LauncherItem => ({ id: `act-${id}`, kind: 'command', label, detail, run });
    const pinned = item.app ? pins.includes(item.app) : false;
    const mine = item.id.startsWith('about-mine-') ? item.id.slice('about-mine-'.length) : null;
    if (item.id.startsWith('disk-') && system?.reveal) {
      const path = item.id.slice(5);
      return [act('open', 'Open', item.run, '↵'), act('reveal', 'Show in folder', () => system.reveal!(path)), act('copy', 'Copy path', () => { void navigator.clipboard?.writeText(path).catch(() => undefined); })];
    }
    if (item.id.startsWith('ql-') || item.id.startsWith('snip-')) {
      const link = item.id.startsWith('ql-'), id = item.id.slice(link ? 3 : 5);
      const forget = () => {
        if (link) keepLinks(keptRef.current.links.filter((c) => c.id !== id)); else keepSnippets(keptRef.current.snippets.filter((c) => c.id !== id));
        setActionsFor(null); setQuery(''); setStatus(`${item.label} removed`);
      };
      return [act('open', link ? 'Open' : 'Copy', item.run, '↵'), ...shortcutActs(item), act('forget', link ? 'Remove this quicklink' : 'Remove this snippet', forget)];
    }
    if (mine) return [act('open', 'Run', () => { setActionsFor(null); item.run(); }, '↵'), act('forget', 'Remove this command', () => { keepSaved(withoutSaved(savedRef.current, mine)); setActionsFor(null); setStatus(`${item.label} removed`); })];
    return [
      act('open', item.kind === 'command' ? 'Run' : 'Open', item.run, '↵'),
      ...(item.show ? [act('show', 'Show here', item.show)] : []),
      ...(onAskAbout ? [act('ask', 'Ask Mobius about this', () => onAskAbout({ app: item.app, label: item.label, detail: item.detail }), 'Alt+↵')] : []),
      ...(item.app && onPinned && (item.kind === 'pinned' || item.kind === 'app' || item.kind === 'grid')
        ? [act('pin', pinned ? 'Unpin' : 'Pin', () => pinRef.current(item.app!, !pinned))] : []),
      ...(item.app && item.app !== 'agent' && !scope ? [act('scope', `Search in ${appName(item.app)}`, () => narrowRef.current(item.app!), 'Tab')] : []),
      ...shortcutActs(item),
      act('copy', 'Copy name', () => { void navigator.clipboard?.writeText(item.label).catch(() => undefined); }),
    ];
  }, [pins, onAskAbout, onPinned, scope, keepSaved, keepLinks, keepSnippets, system, shortcutActs]);

  // Sources that answer later: the words asked, and their items once they came. Until then the items found before
  // stay, so nothing jumps when they arrive.
  const pending = useRef<{ text: string; answer: Promise<readonly FoundItem[]> } | null>(null);
  const [later, setLater] = useState<{ text: string; items: readonly FoundItem[] } | null>(null);
  useEffect(() => { if (!open) { pending.current = null; setLater(null); } }, [open]);
  const findNow = useFreshCallback((text: string): readonly FoundItem[] => {
    if (!find || !text) return [];
    if (later?.text === text) return later.items;
    if (pending.current?.text !== text) {
      const answer = find(text);
      if (!(answer instanceof Promise)) return answer;
      pending.current = { text, answer };
      const keep = (items: readonly FoundItem[]) => { if (pending.current?.answer === answer) setLater({ text, items }); };
      answer.then(keep, () => keep([]));
    }
    return later?.items ?? [];
  }, [find, later]);

  /** A row for an alias or key of your own, opening what it stands for; null when that is gone. */
  const resolveShortcut = useFreshCallback((s: Shortcut): LauncherItem | null => {
    const t = s.target;
    const base = { id: `alias-${t.type}-${t.ref}`, kind: 'alias' as const, label: s.label, detail: [s.alias, s.key].filter(Boolean).join(' · ') || undefined };
    if (t.type === 'app') { const app = t.ref as AppId; return isAvailable(app) ? { ...base, app, label: appName(app), run: () => onOpenApp(app) } : null; }
    if (t.type === 'place') { const place = t.ref as Place; const go = places[place]; return go ? { ...base, place, label: PLACE_NAMES[place] ?? s.label, run: go } : null; }
    if (t.type === 'command') { const c = commands.find((c) => c.id === t.ref); return c ? { ...base, label: c.label, run: c.run } : null; }
    if (t.type === 'quicklink') { const l = links.find((l) => l.id === t.ref); return l && onOpenUrl ? { ...base, label: l.name, run: () => onOpenUrl(l.url.split('{query}').join('')) } : null; }
    const n = snippets.find((n) => n.id === t.ref);
    return n ? { ...base, label: n.name, run: () => { void navigator.clipboard?.writeText(n.text).catch(() => undefined); } } : null;
  }, [onOpenApp, places, commands, links, snippets, onOpenUrl]);

  const listFor = useFreshCallback((text: string): LauncherItem[] => {
    const q = text.trim().toLowerCase();
    const typed = text.trim();
    const has = (words: string) => words.toLowerCase().includes(q);
    if (actionsFor) return actionsOf(actionsFor).filter((a) => has(a.label));
    // Giving a row an alias (typed, then Enter) or a key (pressed: see `keys`).
    if (naming) {
      const fields = [{ label: 'For', value: naming.label }];
      if (naming.what === 'key') return [{ id: 'key-wait', kind: 'command', label: 'Press the keys', detail: 'Ctrl or Alt, one more of Ctrl, Alt or Shift, and a letter, number or F-key', fields, disabled: true, run: () => {} }];
      const alias = cleanAlias(typed);
      return [{
        id: 'save-alias', kind: 'command', label: alias ? `Save alias “${alias}”` : typed ? 'One short word, at most 12 letters' : 'Type the alias', fields, disabled: !alias,
        run: () => { if (alias) keepShortcuts(withAlias(shortcuts, naming.target, naming.label, alias)); },
      }];
    }
    // ">" first: commands only.
    const only = view === 'start' && !scope ? commandsOnly(commands, typed) : null;
    if (only) {
      return only
        .map<LauncherItem>((c) => ({ id: `cmd-${c.id}`, kind: 'command', label: c.label, detail: c.detail, run: c.run }));
    }
    // Narrowed to one app: its items, then its commands; with nothing typed, the app itself first.
    if (scope) {
      const name = appName(scope);
      const asItem = (item: FoundItem): LauncherItem => ({ id: `item-${item.app}-${item.id}`, kind: 'item', app: item.app, label: item.label, detail: item.detail, fields: item.fields, preview: item.preview, run: item.run, ...(item.show ? { show: item.show } : {}) });
      const recentHere = !q ? (recentIn?.(scope) ?? []).slice(0, 20) : [];
      const foundHere = q ? findNow(typed).filter((item) => item.app === scope).slice(0, 20) : [];
      // Nothing found for the words: making one with them comes first (Notes: New note “…”).
      const made = q && foundHere.length === 0 ? makeIn?.(scope, typed.trim()) ?? null : null;
      return [
        ...(!q && recentHere.length === 0 ? [{ id: `app-${scope}`, kind: 'app' as const, app: scope, label: `Open ${name}`, run: () => onOpenApp(scope) }] : []),
        ...(made ? [asItem(made)] : []),
        ...recentHere.map(asItem),
        ...foundHere.map(asItem),
        ...commands.filter((c) => (c.detail ?? '').includes(name) && has(c.label)).slice(0, 12)
          .map<LauncherItem>((c) => ({ id: `cmd-${c.id}`, kind: 'command', label: c.label, detail: c.detail, run: c.run })),
      ];
    }
    if (view === 'apps') {
      return [
        ...everyApp().filter((id) => has(wordsOf(APPS.find((a) => a.id === id)!))).map<LauncherItem>((id) => {
          const at = pins.indexOf(id);
          return { id: `grid-${id}`, kind: 'grid', app: id, label: appName(id), waiting: waiting[id] ?? 0, detail: at >= 0 && at < 9 ? `Ctrl+${at + 1}` : undefined, run: () => onOpenApp(id) };
        }),
        ...(places.abilities && has('Add apps abilities') ? [{ id: 'grid-more', kind: 'grid' as const, place: 'abilities' as const, label: 'Add apps', run: () => places.abilities!() }] : []),
      ];
    }
    if (!q) {
      const ask: LauncherItem[] = onOpenMobius || onAsk
        ? [{ id: 'ask', kind: 'ask', label: 'Ask Mobius', detail: 'Type a question', run: () => (onOpenMobius ? onOpenMobius() : onAsk?.('')) }]
        : [];
      const aboutRows: LauncherItem[] = aboutNow
        ? [
          ...AI_COMMANDS.map<LauncherItem>((c) => ({ id: `about-${c.id}`, kind: 'about', label: c.label, detail: c.detail, run: () => askAboutSelection(c.label, c.instruction) })),
          ...saved.map<LauncherItem>((c) => ({ id: `about-mine-${c.id}`, kind: 'about', label: c.label, detail: 'Yours', run: () => askAboutSelection(c.label, c.instruction) })),
          { id: 'about-translate', kind: 'about', label: 'Translate to…', detail: 'Type the language', run: () => { setQuery('Translate to '); setChosenId(null); input.current?.focus(); } },
        ]
        : [];
      return [
        // Widgets lead, under the field; a selection to work on comes first instead.
        ...(aboutNow ? [] : (widgets ?? []).map<LauncherItem>((w) => ({ id: `widget-${w.id}`, kind: 'widget', app: w.app, label: w.value, detail: w.detail, widget: { title: w.title, value: w.value, ...(w.quiet ? { quiet: true } : {}) }, run: w.run }))),
        ...ask,
        ...aboutRows,
        ...(home?.waiting ?? []).slice(0, 3).map<LauncherItem>((w) => ({ id: `waiting-${w.id}`, kind: 'waiting', app: w.app, label: w.label, detail: w.detail, run: w.run })),
        ...(home?.agents ?? []).slice(0, 3).map<LauncherItem>((a) => ({ id: `agent-${a.id}`, kind: 'agent', label: a.name, detail: a.detail, character: { name: a.name, state: a.state }, run: a.run })),
        ...(tasks ?? []).slice(0, 4).map<LauncherItem>((t) => ({ id: `task-${t.id}`, kind: 'task', label: t.label, detail: t.detail, character: { name: 'Mobius', state: t.state === 'needs-you' ? 'waiting' : t.state === 'done' ? 'done' : t.state === 'failed' ? 'failed' : 'working' }, run: t.run })),
        ...pins.map<LauncherItem>((id, i) => ({
          id: `pin-${id}`, kind: 'pinned', app: id, label: appName(id), waiting: waiting[id] ?? 0, detail: i < 9 ? `Ctrl+${i + 1}` : undefined, run: () => onOpenApp(id),
        })),
        { id: 'all-apps', kind: 'pinned', label: 'All apps', run: onAllApps ?? (() => { switchView('apps'); input.current?.focus(); }) },
        ...lastOpen.map<LauncherItem>((r) => ({
          id: `recent-${r.app}-${r.ref}`, kind: 'recent', app: r.app, label: r.label, detail: `${appName(r.app)} · ${relativeTime(r.at, now ?? Date.now())}`,
          disabled: !onOpenRecent, run: () => onOpenRecent?.(r),
        })),
        ...(Object.keys(PLACE_NAMES) as Place[]).filter((p) => places[p]).map<LauncherItem>((p) => ({
          id: `place-${p}`, kind: 'place', place: p, label: PLACE_NAMES[p], run: () => places[p]!(),
        })),
      ];
    }
    // The open app's own tools. One whose name starts with what was typed comes before an app that only has the word
    // elsewhere ("print" and Enter prints), never before an app of that name; a command of the same name is not listed again.
    const here = tools?.(typed) ?? [];
    const plain = (label: string) => label.toLowerCase().replace(/…$/, '');
    const hereNames = new Set(here.map((t) => plain(t.label)));
    const toolRow = (item: FoundItem): LauncherItem => ({ ...itemRow(item), kind: 'tool' });
    const appRows = rankApps(APPS.filter((app) => app.id !== 'skills' && has(`${app.name} ${app.also ?? ''}`)), q).map<LauncherItem>((app) => ({
        id: `app-${app.id}`,
        kind: 'app',
        app: app.id,
        label: app.name,
        waiting: waiting[app.id] ?? 0,
        // An app not added yet is found too: choosing it opens Abilities to add it.
        detail: !app.available ? 'Not built yet' : !isInstalled(app.id) ? 'Add from Store' : app.modeOf ? `In ${appName(app.modeOf)}` : pins.indexOf(app.id) >= 0 && pins.indexOf(app.id) < 9 ? `Ctrl+${pins.indexOf(app.id) + 1}` : undefined,
        disabled: !app.available,
        run: () => onOpenApp(app.id),
      }));
    const named = (label: string) => label.toLowerCase().startsWith(q);
    // Settings by name ("dark mode", "week numbers"), below Mobius's apps: Enter opens Settings at the row. One word
    // has to be in the setting's name or place; only a phrase may match by its other words, so "documents" (a name
    // that is no app) is not taken for Docs' Typeface. One called exactly what was typed ("accounts") comes before an
    // app that only has the word among its others (Finance).
    const settingRows = onOpenSetting && q.length >= 3 ? searchSettings(typed).filter((hit) => settingNamed(hit, q)).sort((a, b) => Number(b.label.toLowerCase() === q) - Number(a.label.toLowerCase() === q)).slice(0, 4).map<LauncherItem>((hit) => ({
      id: `set-${hit.section}.${hit.subpage}.${hit.detail ?? ''}.${hit.row}`, kind: 'place', place: 'settings', label: hit.label, detail: `Settings › ${hit.where}`, run: () => onOpenSetting(hit),
    })) : [];
    const exactly = (row: LauncherItem) => row.label.toLowerCase() === q;
    const inName = (row: LauncherItem) => q.split(/\s+/).every((word) => row.label.toLowerCase().includes(word));
    // A page from the Browser's history that is open as a tab is found once, as the tab: Enter goes to it instead
    // of opening it again.
    const foundRows = findNow(typed).filter((item) => !(item.app === 'browser' && item.id.startsWith('p:') && tabs.some((tab) => tab.url === item.id.slice(2)))).slice(0, 8).map<LauncherItem>(itemRow);
    return [
      ...(inlineAnswer && inlineAnswer.question === typed
        ? [
          { id: 'ask-continue', kind: 'ask' as const, label: 'Continue in Mobius', detail: inlineAnswer.answer.state === 'asking' ? 'Answering…' : undefined, run: () => onContinue?.(inlineAnswer.answer.conversation) },
          ...(inlineAnswer.answer.state === 'done' && inlineAnswer.answer.text ? [{ id: 'ask-copy', kind: 'answer' as const, label: 'Copy the answer', run: () => { void navigator.clipboard?.writeText(withoutMarks(inlineAnswer.answer.text)).catch(() => undefined); } }] : []),
          // A question asked about the selection can be kept, to run on the next one.
          ...(aboutNow && inlineAnswer.answer.state === 'done' && !AI_COMMANDS.some((c) => c.label === typed) && !translateCommand(typed) && !saved.some((c) => c.instruction === typed.trim())
            ? [{ id: 'about-save', kind: 'answer' as const, label: 'Save as a command', detail: 'For the next selection', run: () => keepSaved(withSaved(saved, typed)) }] : []),
        ]
        : [
          // What matches among the AI commands, and "translate to French" read as one.
          ...(aboutNow ? [...(translateCommand(typed) ? [translateCommand(typed)!] : []), ...AI_COMMANDS.filter((c) => has(c.label))].map<LauncherItem>((c: AiCommand) => ({ id: `about-${c.id}`, kind: 'about', label: c.label, detail: c.detail, run: () => askAboutSelection(c.label, c.instruction) })) : []),
          ...(aboutNow ? saved.filter((c) => has(c.label)).map<LauncherItem>((c) => ({ id: `about-mine-${c.id}`, kind: 'about', label: c.label, detail: 'Yours', run: () => askAboutSelection(c.label, c.instruction) })) : []),
          ...(aboutNow
            ? [{ id: 'ask', kind: 'ask' as const, label: `Ask about the selection: “${typed.length > 50 ? `${typed.slice(0, 49)}…` : typed}”`, detail: 'Answer here', run: () => askAboutSelection(typed, typed) }]
            : onAsk ? [{ id: 'ask', kind: 'ask' as const, label: `Ask Mobius: “${typed.length > 60 ? `${typed.slice(0, 59)}…` : typed}”`, detail: askInline && isQuestion(typed) ? 'Answer here' : undefined, run: () => onAsk(typed) }] : []),
        ]),
      // A sum, a unit or a time somewhere else: answered here, and Enter copies it.
      ...((answer) => (answer ? [{ id: 'answer', kind: 'answer' as const, label: answer.value, detail: answer.question, run: () => { void navigator.clipboard?.writeText(answer.copy).catch(() => undefined); } }] : []))(quickAnswer(typed)),
      // Clipboard history: "clipboard", "clip" or "cb", then words to look for in what was copied.
      ...((asked) => {
        if (!asked || !clipboard) return [];
        if (!clipboard.on) return [{ id: 'clip-on', kind: 'clip' as const, label: 'Turn on clipboard history', detail: 'The last 50 copies, kept in memory on this computer', run: () => clipboard.setOn(true) }];
        const found = findCopied(clipboard.entries, asked.words).slice(0, 20);
        const when = now ?? Date.now();
        return [
          ...found.map<LauncherItem>((e, i) => {
            const line = e.text.replace(/\s+/g, ' ').trim();
            return { id: `clip-${i}-${e.at}`, kind: 'clip', label: line.length > 80 ? `${line.slice(0, 79)}…` : line, detail: relativeTime(e.at, when), preview: { title: 'Copied', meta: relativeTime(e.at, when), body: e.text.length > 2000 ? `${e.text.slice(0, 1999)}…` : e.text }, run: () => clipboard.copy(e.text) };
          }),
          ...(clipboard.entries.length === 0 ? [{ id: 'clip-none', kind: 'clip' as const, label: 'Nothing copied yet', detail: 'Copy some text anywhere, and it shows here', disabled: true, run: () => {} }] : []),
          ...(clipboard.entries.length ? [{ id: 'clip-clear', kind: 'command' as const, label: 'Clear clipboard history', run: () => clipboard.clear() }] : []),
          { id: 'clip-off', kind: 'command' as const, label: 'Turn off clipboard history', detail: 'Forgets what was kept', run: () => clipboard.setOn(false) },
        ];
      })(clipboardQuery(typed)),
      // Quicklinks and snippets: making one ("quicklink maps https://…?q={query}", "snippet sig: Best, Andrew"), calling one.
      ...((made) => (made ? [{
        id: 'make-kept', kind: 'command' as const, label: made.kind === 'quicklink' ? 'Create quicklink' : 'Create snippet',
        fields: made.kind === 'quicklink' ? [{ label: 'Name', value: made.name }, { label: 'Address', value: made.url }] : [{ label: 'Name', value: made.name }, { label: 'Text', value: made.text.length > 40 ? `${made.text.slice(0, 39)}…` : made.text }],
        run: () => (made.kind === 'quicklink' ? keepLinks(keepNamed(links, { name: made.name, url: made.url })) : keepSnippets(keepNamed(snippets, { name: made.name, text: made.text }))),
      }] : []))(parseCreate(typed)),
      ...((call) => (call && onOpenUrl ? [{ id: `ql-${call.link.id}`, kind: 'command' as const, label: call.rest ? `${call.link.name}: ${call.rest}` : call.link.name, detail: call.url, run: () => onOpenUrl(call.url) }] : []))(callQuicklink(links, typed)),
      ...(onOpenUrl ? links.filter((l) => has(l.name) && !callQuicklink([l], typed)).slice(0, 4).map<LauncherItem>((l) => ({ id: `ql-${l.id}`, kind: 'command', label: l.name, detail: l.url.includes('{query}') ? `${l.url.replace('{query}', '…')}  ·  type after the name` : l.url, run: () => onOpenUrl(l.url.split('{query}').join('')) })) : []),
      ...snippets.filter((c) => has(c.name)).slice(0, 4).map<LauncherItem>((c) => ({ id: `snip-${c.id}`, kind: 'command', label: c.name, detail: c.text.replace(/\s+/g, ' ').slice(0, 60), run: () => { void navigator.clipboard?.writeText(c.text).catch(() => undefined); } })),
      ...(['quicklink', 'snippet'] as const).filter((k) => !parseCreate(typed) && (has(`create ${k}`) || (q.length >= 3 && k.startsWith(q)))).map<LauncherItem>((k) => ({
        id: `start-${k}`, kind: 'command', label: k === 'quicklink' ? 'Create quicklink' : 'Create snippet', detail: k === 'quicklink' ? 'quicklink name address, with {query} for what you type' : 'snippet name: the text',
        run: () => { setQuery(k === 'quicklink' ? 'quicklink ' : 'snippet '); setChosenId(null); input.current?.focus(); },
      })),
      // As in Spotlight and Raycast: names that start with what was typed come before names that only contain it.
      // Settings and Store are places, not apps: their own group, above Apps.
      ...(Object.keys(PLACE_NAMES) as Place[]).filter((p) => places[p] && has(p === 'abilities' ? `${PLACE_NAMES[p]} Abilities Extensions Skills Connectors Plugins` : p === 'changes' ? `${PLACE_NAMES[p]} Review History Put back` : p === 'home' ? 'Desk Home' : PLACE_NAMES[p])).map<LauncherItem>((p) => ({
        id: `place-${p}`, kind: 'place', place: p, label: PLACE_NAMES[p], run: () => places[p]!(),
      })),
      ...appRows.filter((a) => named(a.label)),
      ...here.filter((t) => named(t.label)).map(toolRow),
      ...settingRows.filter(exactly),
      // So does something of the person's own by its whole name: a note called "Launch day" is not under the setting that
      // has "launch" in it.
      ...foundRows.filter(exactly),
      ...appRows.filter((a) => !named(a.label)),
      // The rest of the open app's tools come before Settings: "Comments" in Mail is the tool, not the setting that shares its name.
      ...here.filter((t) => !named(t.label)).map(toolRow),
      // A command whose name starts with what was typed comes before settings, pages and items that only mention it, so
      // "set up" and Enter opens setup, not a setting about it, and typing
      // "Save page to Read later" and Enter runs it, not the article saved there.
      ...commands.filter((command) => q.length >= 4 && !hereNames.has(plain(command.label)) && commandStarts(command, q)).slice(0, 4).map<LauncherItem>((command) => ({ id: `cmd-${command.id}`, kind: command.id.startsWith('space-') ? 'space' : 'command', label: command.label, detail: command.detail, run: command.run })),
      ...settingRows.filter((r) => !exactly(r) && inName(r)),
      // The person's own "Site visit" comes before a setting that only has those words among its others.
      ...(q.includes(' ') ? foundRows.filter((r) => !exactly(r) && inName(r)) : []),
      ...settingRows.filter((r) => !exactly(r) && !inName(r)),
      // The computer's own apps, then its commands: below Mobius's apps, so "notes" still opens Notes.
      ...(system ? [
        ...findSystemApps(system.apps, typed).filter((a) => !APPS.some((m) => m.name.toLowerCase() === a.name.toLowerCase())).map<LauncherItem>((a) => ({ id: `sys-app-${a.id}`, kind: 'system', label: a.name, detail: 'App', run: () => system.open(a.id) })),
        ...findSystemCommands(system.commands, typed).map<LauncherItem>((c) => ({ id: `sys-cmd-${c.id}`, kind: 'system', label: c.name, detail: 'Command', run: () => system.run(c.id) })),
      ] : []),
      ...(system && disk && disk.text === typed ? disk.files.slice(0, 8).map<LauncherItem>((f) => ({ id: `disk-${f.path}`, kind: 'disk', label: f.name, detail: folderOf(f.path), run: () => system.openFile?.(f.path) })) : []),
      // What is named with the words comes before what only mentions them inside.
      ...(q.includes(' ') ? [] : foundRows.filter((r) => !exactly(r) && inName(r))),
      ...foundRows.filter((r) => !exactly(r) && !inName(r)),
      ...tabs.filter((tab) => has(`${tab.title} ${tab.url}`)).map<LauncherItem>((tab) => ({
        id: `tab-${tab.id}`,
        kind: 'tab',
        label: tab.title,
        detail: tab.url,
        run: () => onActivateTab(tab.id),
      })),
      ...(commands.length > 0
        ? commands.filter((command) => !hereNames.has(plain(command.label)) && has(`${command.label} ${command.detail ?? ''} ${command.also ?? ''}`) && !(q.length >= 4 && commandStarts(command, q))).slice(0, 12).map<LauncherItem>((command) => ({ id: `cmd-${command.id}`, kind: command.id.startsWith('space-') ? 'space' : 'command', label: command.label, detail: command.detail, run: command.run }))
        : [{ id: 'new-tab', label: 'New tab', detail: 'Ctrl+T' }]
          .filter((command) => has(command.label))
          .map<LauncherItem>((command) => ({ id: command.id, kind: 'command', label: command.label, detail: command.detail, run: onNewTab }))),
    ];
  }, [onOpenSetting, naming, shortcuts, keepShortcuts, actionsFor, actionsOf, scope, recentIn, makeIn, view, switchView, tabs, onNewTab, onActivateTab, onOpenApp, onAsk, onOpenMobius, commands, pins, waiting, lastOpen, onOpenRecent, findNow, tools, places, now, inlineAnswer, askInline, onContinue, home, widgets, tasks, onStartTask, aboutNow, askAboutSelection, saved, keepSaved, links, snippets, keepLinks, keepSnippets, onOpenUrl, clipboard, system, disk]);
  const [choices, setChoices] = useState<Choices>(() => (typeof window === 'undefined' ? {} : readChoices()));
  // Nothing in your apps matched the words: the fallbacks chosen, in their order, take the place of Ask alone.
  const withFallbacks = useFreshCallback((list: LauncherItem[], text: string): LauncherItem[] => {
    const typed = text.trim();
    if (!typed || actionsFor || naming || scope || view !== 'start' || aboutNow || !list.every((item) => item.kind === 'ask')) return list;
    if (inlineAnswer && inlineAnswer.question === typed) return list;
    return fallbackRows(list, typed, fallbacks, links, onOpenUrl, onStartTask, taskWhere);
  }, [actionsFor, naming, scope, view, aboutNow, inlineAnswer, fallbacks, links, onOpenUrl, onStartTask, taskWhere]);
  const listRanked = useFreshCallback((text: string) => {
    const own = text.trim() && !actionsFor && !naming ? rankByChoice(listFor(text), choices, text) : listFor(text);
    const close = onOpenFile && text.trim() && !actionsFor && !naming && !aboutNow && view === 'start' ? meaningRows({ typed: text, list: own, scope, open: onOpenFile, turnOn: (what) => void window.mobius.helpers?.turn(what, true) }, near.state, near.found) : [];
    const list = [...(close.some((item) => item.kind !== 'offer') ? own : withFallbacks(own, text)), ...close];
    // An alias typed alone: what it stands for comes first after Ask, and Enter opens it.
    const hit = !actionsFor && !naming && !scope && view === 'start' ? aliasHit(shortcuts, text) : null;
    const row = hit ? resolveShortcut(hit) : null;
    if (!row) {
      // A command or a thing named so stands before Ask, so it is seen to be what Enter does. An app or place of that
      // name is what Enter opens, as before.
      const q = text.trim().toLowerCase(), named = list.find((item) => isNamed(item, q) || (!item.disabled && item.kind !== 'ask' && item.label.trim().toLowerCase() === q));
      return named && (isNamed(named, q) || (!scope && view === 'start' && isThing(named, q) && !(asksFirst && named.app === 'agent'))) && list[0]?.id === 'ask' ? [named, ...list.filter((item) => item !== named)] : list;
    }
    const rest = list.filter((item) => { const t = targetOf(item.id); return !t || t.type !== hit!.target.type || t.ref !== hit!.target.ref; });
    const at = rest.findIndex((item) => item.kind !== 'ask');
    return at < 0 ? [...rest, row] : [...rest.slice(0, at), row, ...rest.slice(at)];
  }, [listFor, withFallbacks, choices, actionsFor, naming, scope, view, shortcuts, resolveShortcut, near.state, near.found, onOpenFile, aboutNow]);
  // Shut, it lists nothing: worked out on every draw of the window (an app switch among them), the whole search came
  // to more than the app being opened. It is worked out again as it opens.
  const items = useMemo(() => (open || (inline && !onAllApps) ? listRanked(query) : NOTHING), [open, inline, onAllApps, listRanked, query]);
  // Keys of your own work anywhere in this window while the launcher is shut.
  useEffect(() => {
    if (open || (inline && !onAllApps) || !shortcuts.some((s) => s.key)) return;
    const on = (e: globalThis.KeyboardEvent) => {
      const hit = keyHit(shortcuts, comboOf(e));
      const row = hit ? resolveShortcut(hit) : null;
      if (!row) return;
      e.preventDefault();
      e.stopPropagation();
      row.run();
    };
    window.addEventListener('keydown', on, true);
    return () => window.removeEventListener('keydown', on, true);
  }, [open, inline, onAllApps, shortcuts, resolveShortcut]);
  // Read after the list is made, which is when a source that answers later is asked.
  const finding = !!find && !!query.trim() && pending.current?.text === query.trim() && later?.text !== query.trim();

  // Ask Mobius is always the first row, but Enter opens what was found when something was: typing "notes" and
  // pressing Enter opens Notes, and with nothing typed Enter opens the first pinned app. With nothing found, Enter
  // asks. Worked out as the list is drawn, so a quick Enter right after typing gets the same row.
  // A question is asked, not looked up: Enter answers it, even when something matched its words.
  const asksHere = Boolean(askInline ?? onAsk) && isQuestion(query) && !scope && !actionsFor && view === 'start';
  const strict = asksFirst && !!query.trim() && !scope && !actionsFor && view === 'start';
  const found = asksHere ? 0 : items.findIndex((item) => (!strict || isMeant(item, query)) && item.kind !== 'widget' && item.kind !== 'ask' && item.kind !== 'waiting' && item.kind !== 'agent' && item.kind !== 'task' && !GUESSED.has(item.kind) && !item.disabled);
  const picked = chosenId === null ? -1 : items.findIndex((item) => item.id === chosenId);
  const selected = picked >= 0 ? picked : Math.max(0, found > 0 ? found : 0);
  const current = items[selected];
  // Enter pressed before the words were looked up everywhere: it waits a moment for them, so a thing of that name opens
  // however fast it was typed. Other words, a closed launcher or a slow source end the wait.
  const [entered, setEntered] = useState<string | null>(null);
  const activateRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (entered === null) return;
    if (!open || entered !== query || !finding) { setEntered(null); if (open && entered === query) activateRef.current(); return; }
    const late = setTimeout(() => { setEntered(null); activateRef.current(); }, ENTER_WAIT_MS);
    return () => clearTimeout(late);
  }, [entered, open, query, finding]);
  const setSelected = (index: number) => setChosenId(items[index]?.id ?? null);

  activateRef.current = () => activate(items[selected]);
  const activate = (item: LauncherItem | undefined) => {
    if (!item || item.disabled || dragged.current) return;
    // All apps is a view of the launcher, not somewhere to go: it stays open.
    if (item.id === 'all-apps' || item.id === 'act-scope') { item.run(); return; }
    // Turned on here: what it needs comes, and the words stay to be found once it is there.
    if (item.kind === 'offer') { item.run(); setStatus('Getting it ready'); setChosenId(null); return; }
    // A question is answered here: the launcher stays open while the answer comes.
    if (item.kind === 'about' || (item.id === 'ask' && aboutNow)) { item.run(); return; }
    if (item.id === 'ask' && askInline && isQuestion(query)) {
      const question = query;
      stopListening.current?.();
      stopListening.current = askInline(question, (answer) => setInlineAnswer({ question, answer }));
      setChosenId('ask-continue');
      return;
    }
    if (item.id === 'ask-copy') { item.run(); setStatus('Answer copied'); return; }
    // A saved command's actions stay in the launcher: Run asks here, and Remove leaves the list open.
    if (actionsFor?.kind === 'about') { item.run(); return; }
    if (item.id === 'clip-on' || item.id === 'clip-clear' || item.id === 'clip-off') { item.run(); setStatus(item.id === 'clip-on' ? 'Clipboard history on' : item.id === 'clip-off' ? 'Clipboard history off' : 'Clipboard history cleared'); return; }
    if (item.id.startsWith('clip-')) setStatus('Copied');
    if (item.id === 'make-kept') { item.run(); setStatus(`${item.label === 'Create quicklink' ? 'Quicklink' : 'Snippet'} saved`); setQuery(''); setChosenId(null); return; }
    if (item.id.startsWith('start-')) { item.run(); return; }
    // Aliases and keys of your own: chosen from a row's actions, the launcher stays open to take them.
    if (item.id === 'act-alias' || item.id === 'act-key' || item.id === 'act-unalias' || item.id === 'act-unkey') { item.run(); return; }
    if (item.id === 'save-alias' && naming) { item.run(); setStatus(`Alias ${cleanAlias(query)} saved for ${naming.label}`); setNaming(null); setQuery(''); setChosenId(null); return; }
    if (actionsFor && (actionsFor.id.startsWith('ql-') || actionsFor.id.startsWith('snip-')) && item.id === 'act-forget') { item.run(); return; }
    if (item.id.startsWith('snip-')) setStatus('Copied');
    if (item.id === 'about-save') { item.run(); setStatus('Saved as a command'); setChosenId('ask-continue'); return; }
    const typed = input.current?.value ?? query;
    if (typed.trim() && item.kind !== 'ask' && !actionsFor) {
      const next = noteChoice(choices, typed, item.id);
      setChoices(next);
      writeChoices(next);
    }
    onClose();
    item.run();
    // Opening an app hands it the keyboard. The closing dialog gives focus back to where it was (often Message Mobius),
    // which is right for a command but left an app's list keys typing into the composer.
    if (item.app && (item.kind === 'app' || item.kind === 'grid' || item.kind === 'pinned' || item.kind === 'alias') && !inline) {
      afterPaint(() => landInStage(document.querySelector<HTMLElement>('main.stage'), document.activeElement));
    }
  };

  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    // Leaving: what is pressed now is for the window, such as its own key, which brings it back.
    if (!open && !inline) return;
    const empty = event.currentTarget.value === '';
    const k = event.key;
    // The launcher's key again, or Backspace or Escape with nothing typed in All apps: between the two views.
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && k.toLowerCase() === 'k') {
      event.preventDefault();
      event.stopPropagation();
      if (onAllApps) event.currentTarget.select(); else switchView(view === 'apps' ? 'start' : 'apps');
      return;
    }
    // Giving a row an alias or a key: Escape goes back to its actions. A key is taken as it is pressed.
    if (naming) {
      if (k === 'Escape' || (empty && k === 'Backspace')) { event.preventDefault(); setActionsFor(naming.back); setNaming(null); setQuery(''); setChosenId(null); return; }
      if (naming.what === 'key') {
        event.preventDefault();
        if (k === 'Control' || k === 'Alt' || k === 'Shift' || k === 'Meta') return;
        const combo = comboOf(event);
        if (!combo) { setStatus('Use Ctrl or Alt, one more of Ctrl, Alt or Shift, and a letter, number or F-key'); return; }
        keepShortcuts(withKey(shortcuts, naming.target, naming.label, combo));
        setStatus(`${combo} saved for ${naming.label}`); setNaming(null); setQuery(''); setChosenId(null);
        return;
      }
    }
    // A key of your own works here too.
    const own = !naming && !actionsFor ? keyHit(shortcuts, comboOf(event)) : null;
    const ownRow = own ? resolveShortcut(own) : null;
    if (ownRow) { event.preventDefault(); onClose(); ownRow.run(); return; }
    if (alone) {
      if (k === 'ArrowDown') { event.preventDefault(); setGrown(true); return; }
      // Nothing is chosen while nothing shows: Enter waits, and Tab goes on to the buttons beside the field.
      if (k === 'Enter') { event.preventDefault(); return; }
      if (k === 'Escape') { event.preventDefault(); onClose(); }
      return;
    }
    // Back out of the actions, then out of an app, then out of All apps.
    if (actionsFor && (k === 'Escape' || (empty && (k === 'Backspace' || k === 'ArrowLeft')))) { event.preventDefault(); setActionsFor(null); setQuery(''); setChosenId(actionsFor.id); return; }
    if (aboutNow && empty && k === 'Backspace' && !scope && !actionsFor && view === 'start') { event.preventDefault(); setAboutLeftOut(true); setChosenId(null); return; }
    if (scope && empty && (k === 'Backspace' || k === 'Escape')) { event.preventDefault(); setScope(null); setChosenId(null); return; }
    if (view === 'apps' && empty && (k === 'Backspace' || k === 'Escape')) { event.preventDefault(); switchView('start'); return; }
    // Tab on an app (or something in one) narrows the launcher to that app.
    if (k === 'Tab' && !event.shiftKey && !actionsFor && !scope && current?.app && current.kind !== 'grid') { event.preventDefault(); narrow(current.app); return; }
    // Shift+Enter, or Right at the end of the words, shows the chosen row's actions.
    const atEnd = event.currentTarget.selectionStart === event.currentTarget.value.length;
    if (!actionsFor && current && current.kind !== 'ask' && current.kind !== 'fallback' && (current.kind !== 'about' || current.id.startsWith('about-mine-')) && current.kind !== 'answer' && !current.disabled && current.id !== 'all-apps'
      && ((k === 'Enter' && event.shiftKey) || (k === 'ArrowRight' && !empty && atEnd && !ACROSS.has(current.kind)))) {
      event.preventDefault();
      setActionsFor(current); setQuery(''); setChosenId(null);
      return;
    }
    // Ctrl+Enter starts a task with what is typed, whatever it matched: it runs in the background.
    if (k === 'Enter' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && onStartTask && !actionsFor && !naming && !aboutNow && event.currentTarget.value.trim()) {
      event.preventDefault();
      const text = event.currentTarget.value.trim();
      onClose();
      onStartTask(text);
      return;
    }
    // Alt+Enter asks Mobius about the chosen row.
    if (k === 'Enter' && event.altKey && onAskAbout && current && current.kind !== 'ask' && current.kind !== 'fallback' && current.kind !== 'about' && !actionsFor) {
      event.preventDefault();
      onClose();
      onAskAbout({ app: current.app, label: current.label, detail: current.detail });
      return;
    }
    // Alt+Left and Alt+Right move the chosen pinned app along the row.
    if (empty && event.altKey && (k === 'ArrowLeft' || k === 'ArrowRight') && current?.kind === 'pinned' && current.app && onPinned) {
      event.preventDefault();
      const order = [...pins];
      const at = order.indexOf(current.app);
      const to = at + (k === 'ArrowRight' ? 1 : -1);
      if (to < 0 || to >= order.length) return;
      [order[at], order[to]] = [order[to]!, order[at]!];
      onPinned(order);
      // The same app stays chosen as it moves.
      setStatus(`${appName(current.app)} moved to ${to + 1} of ${order.length}`);
      return;
    }
    // Shift+F10 or the menu key does what a right-click does: pin or unpin the chosen app.
    if ((k === 'ContextMenu' || (k === 'F10' && event.shiftKey)) && current?.app && onPinned && (current.kind === 'pinned' || current.kind === 'app')) {
      event.preventDefault();
      pin(current.app, current.kind !== 'pinned' && !pins.includes(current.app));
      return;
    }
    if (k === 'ArrowDown' || k === 'ArrowUp' || (empty && (k === 'ArrowLeft' || k === 'ArrowRight'))) {
      event.preventDefault();
      // Typed, places are rows like the rest (only the empty start lays them across).
      setSelected(stepFrom(items.map((i) => (i.kind === 'place' && query.trim() ? 'app' : i.kind)), selected, k));
    } else if (k === 'Enter') {
      event.preventDefault();
      // What is in the field now, even if the list has not been drawn for it yet: a quick Enter right after
      // typing opens what was typed, never what was first in the list before.
      const typed = event.currentTarget.value;
      if (typed.trim() && onAsk && !asksHere && !aboutNow && !scope && !actionsFor && !naming && view === 'start' && (typed === query ? finding && picked < 0 && current?.id === 'ask' : Boolean(find) && !isQuestion(typed))) setEntered(typed);
      else if (typed === query) { if (picked >= 0 || current?.kind !== 'offer') activate(items[selected]); }
      else { const list = listRanked(typed); const first = list.findIndex((item) => item.kind !== 'ask' && !GUESSED.has(item.kind) && !item.disabled); const to = list[first > 0 ? first : 0]; if (to?.kind !== 'offer') activate(to); }
      return;
    } else if (k === 'Escape') { event.preventDefault(); if (unasked) unasked.current = ''; onClose(); }
  };

  const activeId = current ? `launcher-option-${current.id}` : undefined;
  const sections = sectionsOf(items.map((item) => item.kind), query.trim() ? items[found]?.kind ?? null : null, found === 0 && items[1]?.kind === 'ask');

  const option = (item: LauncherItem, index: number) => {
    const across = ACROSS.has(item.kind) && !(item.kind === 'place' && query.trim());
    const name = item.kind === 'pinned' || item.kind === 'app' || item.kind === 'grid' ? withWaiting(item.label, item.waiting) : item.widget ? `${item.widget.title}: ${item.widget.value}` : item.label;
    const canPin = !!item.app && !!onPinned && (item.kind === 'pinned' || item.kind === 'app' || item.kind === 'grid');
    return {
      id: `launcher-option-${item.id}`,
      role: 'option' as const,
      'aria-selected': index === selected,
      'aria-disabled': item.disabled || undefined,
      'aria-label': item.detail && (!across || item.widget) ? `${name}, ${item.detail}` : name,
      className: across ? 'launcher-tile' : 'launcher-option',
      'data-kind': item.kind,
      title: item.id === 'all-apps' ? (onAllApps ? 'Every app' : 'Every app (Ctrl+K again)')
        : item.kind === 'pinned' ? `${item.label}${item.detail ? ` (${item.detail})` : ''}${onPinned ? '. Drag to reorder, right-click to unpin' : ''}`
          : item.kind === 'grid' && item.app ? `${item.label}${item.detail ? ` (${item.detail})` : ''}${onPinned ? (pins.includes(item.app) ? '. Right-click to unpin' : '. Right-click to pin') : ''}` : undefined,
      onPointerMove: () => setChosenId(item.id),
      onClick: () => activate(item),
      onContextMenu: canPin ? (event: MouseEvent) => { event.preventDefault(); pin(item.app!, item.kind !== 'pinned' && !pins.includes(item.app!)); } : undefined,
    };
  };

  const dot = (item: LauncherItem) => (item.waiting ?? 0) > 0 && <span className="launcher-dot" aria-hidden="true" />;

  const body = (
    <>
      {floating?.with}
      <div className="launcher-search">
        {!scope && !actionsFor && floating?.mark}
        {!scope && !actionsFor && !floating && <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="m13.2 13.2 3.3 3.3" /></svg>}
        {(scope || actionsFor) && (
          <span className="launcher-scope" aria-hidden="true">
            {scope && !actionsFor && <AppMark app={scope} kind="app" />}
            {actionsFor ? actionsFor.label : appName(scope!)}
            <svg viewBox="0 0 20 20"><path d="M8 5.5 12.5 10 8 14.5" /></svg>
          </span>
        )}
        <input
          ref={input}
          id="launcher-input"
          role="combobox"
          aria-expanded={!alone}
          aria-controls="launcher-list"
          aria-activedescendant={alone ? undefined : activeId}
          aria-autocomplete="list"
          aria-label={actionsFor ? `Actions for ${actionsFor.label}` : scope ? `Search in ${appName(scope)}` : view === 'apps' ? 'Find an app' : 'Find apps, pages and commands'}
          placeholder={naming ? (naming.what === 'alias' ? `Alias for ${naming.label}` : `Press the keys for ${naming.label}`) : actionsFor ? 'Choose an action' : scope ? `Search in ${appName(scope)}` : view === 'apps' ? 'Find an app' : 'Find, open or ask anything'}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => { if (unasked) unasked.current = ''; setQuery(event.target.value); setChosenId(null); }}
          onKeyDown={keys}
        />
        {finding && <span className="launcher-finding" aria-hidden="true" />}
        {view === 'apps' ? <button type="button" className="launcher-back" onClick={() => { switchView('start'); input.current?.focus(); }}>Back</button> : !alone && !floating && <kbd>Esc</kbd>}
        {floating?.actions(query)}
      </div>
      {alone && !floating && (
        <div className="launcher-beside" role="group" aria-label="Go to">
          <button type="button" className="launcher-round" aria-label="All apps" title="All apps (Ctrl+K again)" onClick={() => { switchView('apps'); input.current?.focus(); }}><AllAppsMark /></button>
          {(['home', 'activity'] as const).map((p) => places[p] && (
            <button key={p} type="button" className="launcher-round" aria-label={PLACE_NAMES[p]} title={PLACE_NAMES[p]} onClick={() => { onClose(); places[p]!(); }}><svg viewBox="0 0 20 20" aria-hidden="true">{PLACE_ICONS[p]}</svg></button>
          ))}
        </div>
      )}
      {aboutNow && view === 'start' && (
        <div className="launcher-about" role="group" aria-label="About the selection">
          <small>About</small>
          <span className="launcher-about-text">“{aboutNow.text.length > 90 ? `${aboutNow.text.slice(0, 89)}…` : aboutNow.text}”</span>
          <button type="button" aria-label="Leave out the selection" title="Leave out (Backspace)" onClick={() => { setAboutLeftOut(true); input.current?.focus(); }}>×</button>
        </div>
      )}
      {current?.fields && current.fields.length > 0 && (
        <div className="launcher-fields" aria-label={`${current.label}: what it read`} role="group">
          {current.fields.map((f) => (
            <span key={f.label} className="launcher-field" data-empty={f.value ? undefined : true}><small>{f.label}</small>{f.value || 'None'}</span>
          ))}
        </div>
      )}
      {!alone && <div className="launcher-body">
      <div id="launcher-list" role="listbox" aria-label="Results" className="launcher-list">
        {inlineAnswer && inlineAnswer.question === query && <AnswerCard answer={inlineAnswer.answer} />}
        {sections.map((kind) => {
          const members = items.map((item, index) => ({ item, index })).filter(({ item }) => item.kind === kind);
          if (kind === 'pinned') {
            return (
              <div key={kind} role="group" aria-label={SECTION[kind]} className="launcher-section" data-kind={kind}>
                <div className="launcher-heading" aria-hidden="true">{SECTION[kind]}</div>
                <Reorder.Group
                  as="div" axis="x" className="launcher-row" values={members.flatMap(({ item }) => (item.app ? [item.app] : []))}
                  onReorder={(next: AppId[]) => { if (onPinned) setDragOrder(next); }}
                >
                  {members.filter(({ item }) => item.app).map(({ item, index }) => (
                    <Reorder.Item
                      key={item.id} as="div" value={item.app!} drag={onPinned ? 'x' : false} dragListener={Boolean(onPinned)}
                      onDragStart={() => { dragged.current = true; }}
                      onDragEnd={() => {
                        const next = dragOrderRef.current;
                        if (next && onPinned) { onPinned(next); setStatus(`${appName(item.app!)} moved to ${next.indexOf(item.app!) + 1} of ${next.length}`); }
                        setDragOrder(null);
                        window.setTimeout(() => { dragged.current = false; }, 0);
                      }}
                      {...option(item, index)}
                    >
                      <span className="launcher-mark">
                        <AppMark app={item.app} kind={item.kind} />
                        {dot(item)}
                      </span>
                      <span className="launcher-tile-name">{item.label}</span>
                    </Reorder.Item>
                  ))}
                  {members.filter(({ item }) => !item.app).map(({ item, index }) => (
                    <div key={item.id} {...option(item, index)}>
                      <span className="launcher-mark launcher-icon" aria-hidden="true">
                        <AllAppsMark />
                      </span>
                      <span className="launcher-tile-name">{item.label}</span>
                    </div>
                  ))}
                </Reorder.Group>
              </div>
            );
          }
          // Widgets: a row of small cards, each its name, the one thing worth a look, and a few quiet words.
          if (kind === 'widget') {
            return (
              <div key={kind} role="group" aria-label={SECTION[kind]} className="launcher-section launcher-widgets" data-kind={kind} style={{ gridTemplateColumns: `repeat(${members.length}, minmax(0, 1fr))` }}>
                {members.map(({ item, index }) => (
                  <div key={item.id} {...option(item, index)} data-quiet={item.widget?.quiet || undefined}>
                    <span className="launcher-widget-title"><AppMark app={item.app} kind={item.kind} />{item.widget?.title}</span>
                    <span className="launcher-widget-value">{item.widget?.value}</span>
                    {item.detail && <span className="launcher-widget-detail">{item.detail}</span>}
                  </div>
                ))}
              </div>
            );
          }
          if (kind === 'grid') {
            return (
              <div key={kind} role="group" aria-label={SECTION[kind]} className="launcher-section" data-kind={kind}>
                <div className="launcher-heading" aria-hidden="true">{SECTION[kind]}</div>
                <div className="launcher-grid" style={{ gridTemplateColumns: `repeat(${GRID_COLS}, minmax(0, 1fr))` }}>
                  {members.map(({ item, index }) => (
                    <div key={item.id} {...option(item, index)}>
                      <span className="launcher-mark">
                        <AppMark app={item.app} place={item.place} kind={item.kind} />
                        {dot(item)}
                      </span>
                      <span className="launcher-tile-name">{marked(item.label, query.trim().replace(/^>\s*/, ''))}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          }
          // Photos by what is in them: small pictures in a row.
          if (kind === 'photo') {
            return (
              <div key={kind} role="group" aria-label={SECTION[kind]} className="launcher-section" data-kind={kind}>
                <div className="launcher-heading" aria-hidden="true">{SECTION[kind]}</div>
                <div className="launcher-photos">
                  {members.map(({ item, index }) => <div key={item.id} {...option(item, index)} title={item.label}><FoundPhoto path={item.path!} name={item.label} /></div>)}
                </div>
              </div>
            );
          }
          // Nothing typed: places are a row of tiles at the foot. Typed: a group of rows of its own, above Apps.
          if (kind === 'place' && !query.trim()) {
            return (
              <div key={kind} role="group" aria-label={SECTION[kind]} className="launcher-section launcher-places" data-kind={kind}>
                {members.map(({ item, index }) => (
                  <div key={item.id} {...option(item, index)}>
                    <span className="launcher-mark"><AppMark place={item.place} kind={item.kind} /></span>
                    <span className="launcher-tile-name">{item.label}</span>
                  </div>
                ))}
              </div>
            );
          }
          return (
            <div key={kind} role="group" aria-label={SECTION[kind]} className="launcher-section" data-kind={kind}>
              {kind !== 'ask' && <div className="launcher-heading" aria-hidden="true">{kind === 'fallback' ? `Nothing in your apps. Use “${query.trim().length > 40 ? `${query.trim().slice(0, 39)}…` : query.trim()}” with` : naming ? (naming.what === 'alias' ? 'New alias' : 'New key') : actionsFor ? 'Actions' : scope && kind === 'item' ? `In ${appName(scope)}` : SECTION[kind]}</div>}
              {members.map(({ item, index }) => (
                <div key={item.id} {...option(item, index)}>
                  <span className="launcher-mark">
                    {item.character ? <DotCharacter name={item.character.name} state={item.character.state} size="small" /> : <AppMark app={item.app} place={item.place} kind={item.id === 'ask' || item.id === 'fallback-task' ? 'ask' : item.kind} />}
                    {item.kind === 'waiting' ? <span className="launcher-dot" aria-hidden="true" /> : dot(item)}
                  </span>
                  {item.says || item.kind === 'offer' ? (
                    <span className="launcher-two"><span className="launcher-label">{item.label}{item.says && <small>{item.detail}</small>}</span><span className="launcher-detail">{item.says ?? item.detail}</span></span>
                  ) : <><span className="launcher-label">{marked(item.label, query.trim().replace(/^>\s*/, ''))}</span>{item.detail && <span className="launcher-detail" aria-hidden="true">{item.detail}</span>}</>}
                  {item.press && <span className="launcher-press" aria-hidden="true">{item.press}</span>}
                </div>
              ))}
            </div>
          );
        })}
        {query.trim() !== '' && items.every((item) => item.kind === 'ask') && (
          <div className="launcher-empty" role="status">
            {view === 'apps' ? `No app is called “${query.trim()}”.` : items.length > 0 ? 'Nothing in your apps matches. Press Enter to ask Mobius.' : `No results for “${query.trim()}”.`}
          </div>
        )}
      </div>
      {current?.preview && <Preview preview={current.preview} />}
      </div>}
      {/* One footer: the places when nothing is typed, else one hint for the chosen row. */}
      {(query.trim() !== '' || view === 'apps' || scope || actionsFor) && current && (
        <div className="launcher-foot" aria-hidden="true">
          <span><kbd>↵</kbd> {current.id === 'ask-continue' ? 'Continue' : current.kind === 'ask' || current.kind === 'about' || current.id === 'ask' ? 'Ask' : current.id === 'fallback-task' ? 'Start' : current.kind === 'fallback' ? 'Search' : current.id === 'about-save' || current.id === 'make-kept' ? 'Save' : current.id.startsWith('snip-') ? 'Copy' : current.id.startsWith('start-') ? 'Start' : current.kind === 'answer' ? 'Copy' : current.kind === 'offer' ? current.press ?? '' : current.kind === 'command' ? 'Run' : current.fields?.length ? 'Add' : 'Open'}</span>
          {!actionsFor && current.kind !== 'ask' && current.kind !== 'fallback' && (current.kind !== 'about' || current.id.startsWith('about-mine-')) && current.kind !== 'answer' && current.kind !== 'offer' && current.id !== 'all-apps' && <span><kbd>⇧</kbd><kbd>↵</kbd> Actions</span>}
          {!actionsFor && !scope && current.app && current.app !== 'agent' && current.kind !== 'grid' && current.kind !== 'offer' && <span><kbd>Tab</kbd> Search in {appName(current.app)}</span>}
          {onStartTask && !actionsFor && !naming && !aboutNow && view === 'start' && query.trim() !== '' && current.id !== 'fallback-task' && <span><kbd>Ctrl</kbd><kbd>↵</kbd> {taskWhere ? 'Start a code task' : 'Start a task'}</span>}
        </div>
      )}
      <span className="launcher-status" role="status">{status}</span>
    </>
  );

  if (inline) return <div className="launcher" data-inline="true" data-alone={(alone && !!floating) || undefined} role="dialog" aria-label="Launcher">{body}</div>;
  return (
    <>
      {/* The shade behind it: a click on it closes the launcher, as a click outside a modal dialog did. */}
      {open && <div className="launcher-backdrop" aria-hidden="true" onClick={onClose} />}
      <dialog ref={dialog} className="launcher" data-alone={alone || undefined} data-typed={query.trim() !== '' || view === 'apps' || !!scope || !!actionsFor || undefined} aria-label="Launcher" aria-modal={open || undefined}
        onCancel={(event) => { event.preventDefault(); onClose(); }}
        onKeyDown={(event) => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); onClose(); } }}>
        {body}
      </dialog>
    </>
  );
}

/** After an app opens: unless the app already took the keyboard itself, the work area takes it. True when it moved. */
export function landInStage(stage: Pick<HTMLElement, 'contains' | 'focus'> | null, active: Element | null): boolean {
  if (!stage || (active && stage.contains(active))) return false;
  stage.focus({ preventScroll: true });
  return true;
}

/** The chosen row before it is opened, beside the list (docs/design/launcher.md, "A preview beside the list"). */
function Preview({ preview }: { preview: LauncherPreview }) {
  return (
    <aside className="launcher-preview" aria-label="Preview">
      <b className="launcher-preview-title">{preview.title}</b>
      {preview.meta && <span className="launcher-preview-meta">{preview.meta}</span>}
      {preview.body && <p className="launcher-preview-body">{preview.body}</p>}
      {preview.rows && preview.rows.length > 0 && (
        <dl className="launcher-preview-rows">{preview.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      )}
    </aside>
  );
}

/** The answer to a question asked here: Mobius's words, and the apps they came from. Mobius's, so Mobius's colour and dashed. */
function AnswerCard({ answer }: { answer: InlineAnswer }) {
  return (
    <div className="launcher-ans" data-state={answer.state} role="status" aria-live="polite">
      {answer.state === 'failed' ? <p className="launcher-ans-text">{answer.error || 'No answer came.'}</p>
        : answer.text ? <div className="launcher-ans-text"><RichText text={withoutToolTags(answer.text)} /></div>
          : <p className="launcher-ans-text launcher-ans-wait">{answer.sources.length ? `Reading ${answer.sources.join(' and ')}…` : 'Thinking…'}</p>}
      {answer.sources.length > 0 && answer.state !== 'asking' && (
        <div className="launcher-ans-src">{answer.sources.map((s) => <span key={s}>{s}</span>)}</div>
      )}
    </div>
  );
}
