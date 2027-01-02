/**
 * Work tabs (a trial, docs/design/work-tabs.md): a tab for each thing open, across every app, as a browser has a tab
 * a page. A tab is an app and, when it was opened as one thing (from the launcher, Search, a link, Mobius), what that
 * thing is (`ref`, the same reference the launcher's Recent keeps), so choosing the tab opens it again.
 *
 * An app shows one thing at a time, so a tab is a way back to a thing, not a second live copy of the app.
 */

import { keyOf, keyOfFile, placeOf, refMoved } from '../things';

export interface WorkItem { id: string; app: string; /** What to open again; empty when the tab is the app as it stands. */ ref: string; label: string; /** The app put this thing in the tab on its own (Docs opening on its last document), and the person has not chosen it, written in it or kept it: the next thing chosen in that app takes this tab, rather than one of its own. Not kept between openings. */ passing?: boolean; /** Kept at the start of the row, small, and not closed with the others. */ pinned?: boolean; /** A page's tab: whether the Browser had the page pinned when it was last read (`withPages`). Not kept between openings. */ pagePinned?: boolean; /** The project it is listed under: an id the person chose, '' for none by their choice; left out, the project is worked out (`projectOf`). */ group?: string; /** The work window its document is in now (`work-<n>`): its icon stays here, and a click brings that window forward. */ away?: string }
/** A project, as far as grouping tabs goes: its threads, its Tasks list, the links it keeps at hand and the things it holds. */
export interface WorkProject { id: string; name: string; threads?: readonly string[]; list?: string; links?: readonly { url: string }[]; items?: readonly WorkKept[] }
/** A thing a project holds, by reference: it is the project's with or without a tab. */
export interface WorkKept { id: string; app: string; ref: string; label: string }
export interface WorkState { tabs: WorkItem[]; active: string | null; /** Counts tabs made, for their ids. */ made: number }

export const NO_WORK: WorkState = { tabs: [], active: null, made: 0 };
/** Far more than anyone keeps open: only so that what is kept cannot grow without end. The oldest tab not showing goes past it. */
export const MAX_WORK_TABS = 200;

const activeOf = (s: WorkState) => s.tabs.find((t) => t.id === s.active) ?? null;
const pinnedCount = (s: WorkState) => s.tabs.filter((t) => t.pinned).length;

function added(s: WorkState, item: Omit<WorkItem, 'id'>): WorkState {
  const id = `w${s.made + 1}`;
  // Beside the one showing, but after the pinned ones, which keep the start of the row to themselves.
  const at = Math.max(s.tabs.findIndex((t) => t.id === s.active), pinnedCount(s) - 1);
  let tabs = [...s.tabs.slice(0, at + 1), { ...item, id }, ...s.tabs.slice(at + 1)];
  if (tabs.length > MAX_WORK_TABS) { const drop = tabs.findIndex((t) => t.id !== id && !t.pinned && !t.away); tabs = tabs.filter((_, i) => i !== drop); }
  return { tabs, active: id, made: s.made + 1 };
}

const tabOf = (s: WorkState, app: string, ref: string) => { const what = keyOf(ref); return what ? s.tabs.find((t) => t.app === app && keyOf(t.ref) === what) : undefined; };
const named = (s: WorkState, tab: WorkItem, label: string, ref = tab.ref): WorkState =>
  (label && tab.label !== label) || tab.ref !== ref ? { ...s, tabs: s.tabs.map((t) => (t === tab ? { ...t, label: label || t.label, ref } : t)) } : s;

/** One thing was opened as itself: its tab comes to the front, made beside the one showing when it has none. */
export function opened(s: WorkState, item: { app: string; ref: string; label: string }): WorkState {
  const has = tabOf(s, item.app, item.ref);
  if (has?.away) return s;
  if (has) { const next = named(s, has, item.label); return next.active === has.id ? next : { ...next, active: has.id }; }
  return added(s, item);
}

/**
 * Apps whose documents are looked through more than kept open (Notes, a photo library, saved articles): a thing chosen from the app's list opens in one
 * temporary tab (`passing`), which the next one chosen takes, as a preview tab does in VS Code. Typing in it or pinning
 * it keeps it (`settled`), and the next thing chosen gets a temporary tab of its own. Clicking through ten notes leaves
 * one tab, not ten. The other document apps give each document chosen a tab of its own.
 */
export const PREVIEW_APPS: ReadonlySet<string> = new Set(['notes', 'photo', 'reader']);

/**
 * What the window shows now: `app`, titled `label`, and when the app can say so the thing itself (`ref`, as `opened`
 * takes; empty when it shows nothing of its own, left out when it cannot say). A thing that has a tab shows in that tab.
 * Otherwise, where the tab showing is that app's: a document still there keeps its tab and the new one gets its own
 * (`still` says so, for the apps whose things are documents); in any other app the tab takes it (moving about inside
 * a list app stays in its tab, which then goes back to that thing). Otherwise that app's nearest tab comes to the
 * front, or it gets one. `space` is the space showing while the Desk is on: the app as it stands in another space is
 * that space's, and is left there.
 */
export function showing(s: WorkState, app: string, label: string, ref?: string, still?: (tab: WorkItem) => boolean, before?: { app: string; ref?: string | undefined }, space?: string): WorkState {
  const own = tabOf(s, app, ref ?? ''), now = activeOf(s);
  if (own?.away) return s;
  // Gone to one thing's tab, its app comes on screen still showing the one it had for a moment, which may be another
  // space's: it is on its way, and nobody chose the other one.
  if (own && now && own.id !== now.id && now.app === app && keyOf(now.ref) !== '' && before !== undefined && before.app !== app && still?.(now) === true) return s;
  if (own) { const next = named(s, own, label); return next.active === own.id ? next : { ...next, active: own.id }; }
  // A page in the Browser keeps its tab: another page showing gets a tab of its own beside it, not this one renamed.
  if (now?.app === app && pageOf(now) !== null) return ref && pageOf({ app, ref }) !== null ? added(s, { app, ref, label }) : s;
  const another = now?.app === app && !!ref && keyOf(ref) !== '' && keyOf(now.ref) !== '' && keyOf(ref) !== keyOf(now.ref) && still?.(now) === true;
  // Gone to a document's tab, its app comes on screen still showing the one it had for a moment: it is on its way.
  if (another && before !== undefined && before.app !== app) return s;
  // So does a document keep its tab: another one chosen in its app (which showed this tab's document just before) gets
  // a tab of its own beside it, while the one in this tab is still there (`still`) and is the person's (not
  // `passing`). A document moved, renamed or deleted leaves its tab to what the app shows next.
  const preview = PREVIEW_APPS.has(app);
  if (another && !now!.passing && before?.app === app && keyOf(before.ref ?? '') === keyOf(now!.ref)) {
    if (!preview) return added(s, { app, ref: ref!, label });
    // The app's one temporary tab takes it, wherever it is in the row; with none, a temporary tab is made beside this.
    const temporary = s.tabs.find((t) => t.app === app && t.passing && !t.pinned);
    if (temporary) return { ...named(s, temporary, label, ref), active: temporary.id };
    const made = added(s, { app, ref: ref!, label });
    return passed(made, made.active!, true);
  }
  // An app that cannot say what it shows leaves the tab the thing it has; one showing nothing of its own clears it.
  // A thing taking the place of the app as it stands is one the app opened on its own: passing, until chosen. In an app
  // with a temporary tab, the thing that takes that tab's place is passing too, until it is typed in or pinned.
  if (now?.app === app && now.ref && ref === '') return backToList(named(s, now, label, ''), now.id, space);
  if (now?.app === app) return passed(named(s, now, label, ref ?? now.ref), now.id, (!now.ref || (preview && !!now.passing)) && !!ref && keyOf(ref) !== '');
  const of = s.tabs.filter((t) => t.app === app);
  // The one opened as the app itself first: it is the app as it stands, which is what is showing.
  // An app that says what it shows gets a tab for it, not another thing's tab under the wrong name.
  const has = of.find((t) => !t.ref && (space === undefined || ref === undefined || !t.group || t.group === space)) ?? (ref === undefined ? of[0] : undefined);
  if (has) return passed(named({ ...s, active: has.id }, has, ref === undefined ? '' : label, ref ?? has.ref), has.id, !has.ref && !!ref && keyOf(ref) !== '');
  // An app come on screen showing a thing of its own, with no tab for it: the app chose it, not the person.
  const made = added(s, { app, ref: ref ?? '', label });
  return ref && keyOf(ref) ? passed(made, made.active!, true) : made;
}
/**
 * Back from a thing to its app's own list, whose tab is then the app as it stands: another one of those in the same
 * place goes, so that stepping in and out leaves one tab. Opened in a space, it stays there without the thing that
 * made it the space's.
 */
function backToList(s: WorkState, id: string, space: string | undefined): WorkState {
  const tab = s.tabs.find((t) => t.id === id)!, group = tab.group ?? (space || undefined);
  const tabs = s.tabs.flatMap((t) => (t.id === id ? [group === undefined ? t : { ...t, group }] : t.app === tab.app && !t.ref && !t.pinned && !t.away && t.group === group ? [] : [t]));
  return passed({ ...s, tabs }, id, false);
}
/** The apps that open one document at a time and say which: with none open, their tab stands for nothing. */
const DOCUMENT_APPS: ReadonlySet<string> = new Set(['docs', 'notes', 'slides', 'sheets', 'design', 'board', 'code', 'publish', 'motion', 'cad', 'scene', 'rooms', 'circuits', 'play', 'notebook', 'money', 'health', 'lab', 'maps', 'forms', 'cards', 'type', 'pdf', 'canvas', 'video', 'studio', 'database', 'research']);
/** Such an app looked at and left with nothing open in it is not open work: its tab goes, unless it is pinned or in a space. */
export function withoutLookedAt(s: WorkState): WorkState {
  const tabs = s.tabs.filter((t) => t.id === s.active || t.ref !== '' || !DOCUMENT_APPS.has(t.app) || !!t.pinned || t.group !== undefined || !!t.away);
  return tabs.length === s.tabs.length ? s : { ...s, tabs };
}
/** Marks a tab as the app's own choice (`passing`), or as the person's. */
function passed(s: WorkState, id: string, on: boolean): WorkState {
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab || !!tab.passing === on) return s;
  const { passing: _was, ...plain } = tab;
  return { ...s, tabs: s.tabs.map((t) => (t.id === id ? (on ? { ...plain, passing: true } : plain) : t)) };
}
/** The person chose the tab, wrote in its thing or kept it: it is theirs, and stays when another thing is chosen. */
export const settled = (s: WorkState, id: string): WorkState => passed(s, id, false);

/** A tab closed: the next one along shows (the one before, at the end); `next` is null when it was the last. */
export function closed(s: WorkState, id: string): { state: WorkState; next: WorkItem | null } {
  const at = s.tabs.findIndex((t) => t.id === id);
  if (at < 0) return { state: s, next: activeOf(s) };
  const tabs = s.tabs.filter((t) => t.id !== id);
  if (s.active !== id) return { state: { ...s, tabs }, next: activeOf(s) };
  // A document in a window of its own is not shown here.
  const next = tabs.slice(at).find((t) => !t.away) ?? tabs.slice(0, at).findLast((t) => !t.away) ?? null;
  return { state: { ...s, tabs, active: next?.id ?? null }, next };
}

/** A tab whose document went into a window of its own (`to`): it stays, and the next one shows as if it had closed. */
export function sentAway(s: WorkState, id: string, to: string): { state: WorkState; next: WorkItem | null } {
  const { state, next } = closed(s, id);
  const tabs = s.tabs.map((t) => { if (t.id !== id) return t; const { passing: _was, ...plain } = t; return { ...plain, away: to }; });
  return { state: { ...state, tabs }, next };
}
/** The document's tab is this window's again: its own window (`from`) has closed. */
export function backHome(s: WorkState, from: string): WorkState {
  if (!s.tabs.some((t) => t.away === from)) return s;
  return { ...s, tabs: s.tabs.map((t) => { if (t.away !== from) return t; const { away: _was, ...plain } = t; return plain; }) };
}
/** What the window `from` shows now: its document renamed, moved, or another one in its place. */
export function awayShows(s: WorkState, from: string, ref: string, label: string): WorkState {
  const tab = s.tabs.find((t) => t.away === from);
  return tab ? named(s, tab, label, ref || tab.ref) : s;
}
/** A tab named as its file is, once the file has another name. A page goes by its own title (it is in the reference). */
function labelAfter(label: string, was: string, now: string): string {
  const old = placeOf(was)?.split('/').pop(), name = placeOf(now)?.split('/').pop();
  if (!old || !name || typeof (JSON.parse(now) as { title?: unknown }).title === 'string') return label;
  if (label === old) return name;
  const end = /\.[^.]+$/.exec(old)?.[0] ?? '';
  return end && label === old.slice(0, -end.length) && name.endsWith(end) ? name.slice(0, -end.length) : label;
}
/** What was at `from` in the workspace is at `to` now: the tabs that show it, or something in it, go with it. */
export function followed(s: WorkState, from: string, to: string): WorkState {
  let any = false;
  const tabs = s.tabs.map((t) => { const ref = refMoved(t.ref, from, to); if (ref === null) return t; any = true; return { ...t, ref, label: labelAfter(t.label, t.ref, ref) }; });
  return any ? { ...s, tabs } : s;
}
/** The tab of this thing, when it is in a window of its own. */
export const awayTab = (s: WorkState, app: string, ref: string): WorkItem | null => { const t = tabOf(s, app, ref); return t?.away ? t : null; };

/** A tab dragged to another place in the row: `to` is where it sits afterwards (0 is first). */
export function moved(s: WorkState, id: string, to: number): WorkState {
  const from = s.tabs.findIndex((t) => t.id === id);
  if (from < 0) return s;
  // A pinned tab stays among the pinned, and the others after them.
  const pins = pinnedCount(s);
  const [low, high] = s.tabs[from]!.pinned ? [0, pins - 1] : [pins, s.tabs.length - 1];
  const at = Math.max(low, Math.min(high, Math.round(to)));
  if (from === at) return s;
  const tabs = s.tabs.filter((t) => t.id !== id);
  tabs.splice(at, 0, s.tabs[from]!);
  return { ...s, tabs };
}

/** Every tab but this one closed, or only those after it (`after`). The tab comes to the front when the one showing went. */
export function closedBut(s: WorkState, id: string, after = false): WorkState {
  const at = s.tabs.findIndex((t) => t.id === id);
  if (at < 0) return s;
  const tabs = s.tabs.filter((t, i) => i === at || t.pinned || t.away || (after && i < at));
  if (tabs.length === s.tabs.length) return s;
  return { ...s, tabs, active: tabs.some((t) => t.id === s.active) ? s.active : s.tabs[at]!.away ? null : id };
}

/** A tab pinned (it joins the pinned at the start of the row) or let go (it is the first after them). */
export function pinned(s: WorkState, id: string, on: boolean): WorkState {
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab || !!tab.pinned === on) return s;
  const rest = s.tabs.filter((t) => t.id !== id);
  const pins = rest.filter((t) => t.pinned).length;
  const { pinned: _was, passing: _passing, ...plain } = tab;
  rest.splice(pins, 0, on ? { ...plain, pinned: true } : plain);
  return { ...s, tabs: rest };
}

/** The tab one along from the one showing (`by` 1) or one back (-1), going round at the ends. */
export function stepped(s: WorkState, by: 1 | -1, among: readonly WorkItem[] = s.tabs): WorkItem | null {
  const at = among.findIndex((t) => t.id === s.active);
  if (at < 0 || among.length < 2) return null;
  return among[(at + by + among.length) % among.length]!;
}

/** The tabs as kept between one opening of Mobius and the next. */
export function kept(s: WorkState): string {
  return JSON.stringify({ tabs: s.tabs.map(({ app, ref, label, pinned: pin, group }) => ({ app, ref, label, ...(pin ? { pinned: true } : {}), ...(group !== undefined ? { group } : {}) })), active: s.tabs.findIndex((t) => t.id === s.active) });
}

/** The tabs as they were kept; nothing when what was kept cannot be read. `apps` are the ids that still exist. */
/**
 * A page's tab kept from the last time Mobius ran: the Browser numbers its pages afresh at each start (tab-1, tab-2…),
 * so the old number would name whichever new page took it (on Andrew's PC a pin moved to another page). Its number is
 * marked as the last run's, which no page has, and `withPages` gives the tab the page that comes back at its address.
 */
function lastRun(app: string, ref: string): string {
  if (app !== 'browser' || !ref) return ref;
  try {
    const r = JSON.parse(ref) as { tab?: unknown; url?: unknown };
    if (typeof r.tab !== 'string' || r.tab.startsWith('was:')) return ref;
    return JSON.stringify({ ...r, tab: `was:${r.tab}` });
  } catch { return ref; }
}

export function restored(text: string | null, apps: (id: string) => boolean): WorkState {
  if (!text) return NO_WORK;
  try {
    const raw = JSON.parse(text) as { tabs?: unknown; active?: unknown };
    if (!Array.isArray(raw.tabs)) return NO_WORK;
    const tabs: WorkItem[] = [];
    let active: string | null = null;
    raw.tabs.forEach((t: unknown, i: number) => {
      const o = t as Partial<WorkItem> | null;
      if (!o || typeof o.app !== 'string' || typeof o.label !== 'string' || !apps(o.app) || tabs.length >= MAX_WORK_TABS) return;
      const ref = lastRun(o.app, typeof o.ref === 'string' ? o.ref : '');
      if (tabs.some((x) => x.app === o.app && keyOf(x.ref) === keyOf(ref))) return;
      const id = `w${tabs.length + 1}`;
      tabs.push({ id, app: o.app, ref, label: o.label, ...(o.pinned === true ? { pinned: true } : {}), ...(typeof o.group === 'string' ? { group: o.group } : {}) });
      if (i === raw.active) active = id;
    });
    // Pinned first, as the row keeps them.
    return { tabs: [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)], active, made: tabs.length };
  } catch { return NO_WORK; }
}


/** Whether a workspace file (`docs/Work/Plan.md`) is the thing a tab shows; false when the tab cannot say. */
export function tabHolds(tab: Pick<WorkItem, 'app' | 'ref'>, file: string): boolean {
  return placeOf(tab.ref) !== null && keyOf(tab.ref) === keyOfFile(file);
}

export interface WorkMark { mark: 'working' | 'waiting'; /** The mark is for this tab's own document, not only its app. */ own: boolean }

/**
 * Where Mobius is, tab by tab. `files` are the workspace files it changed this turn that still wait for Keep;
 * `busyIn` the app it is at work in now; `waiting` the apps with something waiting. A document it changed carries
 * the mark itself. An app's other tabs carry it only when none of that app's tabs is known to be the one.
 */
export function marksOf(s: WorkState, at: { busyIn: string | null; files: readonly string[]; waiting: (app: string) => boolean }): Map<string, WorkMark> {
  const out = new Map<string, WorkMark>();
  const own = new Set(s.tabs.filter((t) => at.files.some((f) => tabHolds(t, f))).map((t) => t.id));
  const appsKnown = new Set(s.tabs.filter((t) => own.has(t.id)).map((t) => t.app));
  for (const t of s.tabs) {
    if (own.has(t.id)) out.set(t.id, { mark: at.busyIn === t.app ? 'working' : 'waiting', own: true });
    else if (appsKnown.has(t.app)) continue;
    else if (at.busyIn === t.app) out.set(t.id, { mark: 'working', own: false });
    else if (at.waiting(t.app) && t.id !== s.active) out.set(t.id, { mark: 'waiting', own: false });
  }
  return out;
}

/** One page open in the Browser. */
export interface WorkPage { id: string; label: string; url: string; /** False while the page has no title of its own yet (not loaded since Mobius started): `label` is then its address. */ titled?: boolean; /** Pinned in the Browser. */ pinned?: boolean }
/** What a page's tab was like, by the page's address: Mobius's Browser gives its pages new ids each time it starts, so this is how a page that comes back is known again. */
export type PagesKept = ReadonlyMap<string, Pick<WorkItem, 'label' | 'group' | 'pinned'>>;
const urlOf = (tab: Pick<WorkItem, 'ref'>): string => { try { const u = (JSON.parse(tab.ref) as { url?: unknown }).url; return typeof u === 'string' ? u : ''; } catch { return ''; } };
/** The Browser's pages without the empty one it begins with, when that is all it holds. */
export const withoutUnused = <T extends { url: string; pinned?: boolean }>(pages: readonly T[]): readonly T[] =>
  (pages.length === 1 && !pages[0]!.pinned && (!pages[0]!.url || pages[0]!.url === 'about:blank') ? [] : pages);
/** The page tabs as they were kept (`restored`), by address, for `withPages` when the pages come back. */
export function pagesKept(s: WorkState): PagesKept {
  const kept = new Map<string, Pick<WorkItem, 'label' | 'group' | 'pinned'>>();
  for (const t of s.tabs) { const url = pageOf(t) === null ? '' : urlOf(t); if (url && !kept.has(url)) kept.set(url, { label: t.label, ...(t.group !== undefined ? { group: t.group } : {}), ...(t.pinned ? { pinned: true } : {}) }); }
  return kept;
}
export const pageRef = (p: Pick<WorkPage, 'id' | 'url'>): string => JSON.stringify({ app: 'browser', tab: p.id, url: p.url });
/** The Browser tab a work tab stands for; null when it is not a page's tab. */
export function pageOf(tab: Pick<WorkItem, 'app' | 'ref'>): string | null {
  if (tab.app !== 'browser' || !tab.ref) return null;
  try { const t = JSON.parse(tab.ref) as { tab?: unknown }; return typeof t.tab === 'string' ? t.tab : null; } catch { return null; }
}

/**
 * The Browser's pages as work tabs: each page open has a tab, named as the page is, and a tab whose page has gone
 * goes with it. New pages are put after the Browser's last tab. The tab showing is not changed here (`showing` does
 * that, from what the Browser says it shows); when its page went, nothing shows until then.
 * A page pinned in the Browser, or let go there, has its tab pinned or let go too: there is one pin, wherever it is set.
 */
export function withPages(s: WorkState, pages: readonly WorkPage[], kept?: PagesKept): WorkState {
  const ids = new Set(pages.map((p) => p.id));
  // A tab whose page is gone takes a new page at the same address, where it stands: that is the same page come back
  // under a new id (Mobius started again), so its tab keeps its place, its space and its pin.
  const tabbed = new Set(s.tabs.map(pageOf));
  const back = pages.filter((p) => !tabbed.has(p.id));
  let rebound = false;
  const held = back.length === 0 ? s.tabs : s.tabs.map((t) => {
    const page = pageOf(t);
    if (page === null || ids.has(page)) return t;
    // A New tab (no address yet) comes back as a page with no address: it keeps its place too.
    const at = back.findIndex((p) => p.url === urlOf(t));
    if (at < 0) return t;
    const [to] = back.splice(at, 1);
    rebound = true;
    return { ...t, ref: pageRef(to!), label: to!.titled === false && t.label ? t.label : to!.label };
  });
  let tabs = held.filter((t) => { const page = pageOf(t); return page === null ? !(t.app === 'browser' && pages.length > 0 && !t.ref) || t.pinned : ids.has(page); });
  // The Browser's own tab ("Browser", the app as it stands) gives its place to the pages once there are some.
  const plainAt = s.tabs.findIndex((t) => t.app === 'browser' && !t.ref && !t.pinned);
  let made = s.made;
  let changed = rebound || tabs.length !== s.tabs.length;
  tabs = tabs.map((t) => {
    const page = pageOf(t);
    const now = page === null ? undefined : pages.find((p) => p.id === page);
    if (!now) return t;
    const ref = pageRef(now);
    // A page not loaded yet has only its address to show: its tab keeps the name it had while it is at that address.
    const label = now.titled === false && t.label && urlOf(t) === now.url ? t.label : now.label;
    if (t.ref === ref && t.label === label) return t;
    changed = true;
    return { ...t, ref, label };
  });
  const have = new Set(tabs.map(pageOf));
  // A page that was open when Mobius closed comes back as it was: its name until it loads, its space and its pin.
  const fresh: WorkItem[] = pages.filter((p) => !have.has(p.id)).map((p) => {
    const was = kept?.get(p.url);
    return { id: `w${++made}`, app: 'browser', ref: pageRef(p), label: p.titled === false && was?.label ? was.label : p.label, ...(was?.group !== undefined ? { group: was.group } : {}), ...(was?.pinned ? { pinned: true } : {}) };
  });
  if (fresh.length > 0) {
    changed = true;
    const last = tabs.reduce((at, t, i) => (pageOf(t) !== null ? i : at), -1);
    const at = last >= 0 ? last + 1 : plainAt >= 0 && pages.length > 0 ? Math.min(plainAt, tabs.length) : tabs.length;
    tabs = [...tabs.slice(0, at), ...fresh, ...tabs.slice(at)];
  }
  const out: WorkState = changed ? { tabs, active: tabs.some((t) => t.id === s.active) ? s.active : null, made } : s;
  return withPins(out, pages);
}

/** The Browser's pins on its pages' tabs, only where the Browser's own changed since it was last read: a tab just pinned here is not let go while the Browser is still being told. */
function withPins(s: WorkState, pages: readonly WorkPage[]): WorkState {
  let out = s;
  for (const p of pages) {
    const tab = out.tabs.find((t) => pageOf(t) === p.id);
    const now = p.pinned === true;
    if (!tab || (tab.pagePinned ?? false) === now) continue;
    out = pinned(out, tab.id, now);
    out = { ...out, tabs: out.tabs.map((t) => (t.id === tab.id ? { ...t, pagePinned: now } : t)) };
  }
  return out;
}

/** A tab put under a project by the person (`''`: under none), or left to be worked out again (`null`). */
export function grouped(s: WorkState, id: string, group: string | null): WorkState {
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab || (group === null ? tab.group === undefined : tab.group === group)) return s;
  const { group: _was, passing: _passing, ...plain } = tab;
  return { ...s, tabs: s.tabs.map((t) => (t.id === id ? (group === null ? plain : { ...plain, group }) : t)) };
}

const sameAddress = (a: string, b: string) => { try { const x = new URL(a), y = new URL(b); return x.host === y.host && x.pathname.replace(/\/$/, '') === y.pathname.replace(/\/$/, ''); } catch { return false; } };

/**
 * The project a tab is listed under, or null. The person's choice comes first. Otherwise a tab is a project's when
 * the project already holds the thing: a conversation that is one of its threads, its Tasks list, or a page at one of
 * its links, or one of the things it holds (`items`). A tab with no thing of its own is under one only by the person's choice.
 */
export function projectOf(tab: Pick<WorkItem, 'app' | 'ref' | 'group'>, projects: readonly WorkProject[]): string | null {
  if (tab.group !== undefined) return projects.some((p) => p.id === tab.group) ? tab.group : null;
  let ref: Record<string, unknown> = {};
  try { if (tab.ref) ref = JSON.parse(tab.ref) as Record<string, unknown>; } catch { return null; }
  for (const p of projects) {
    if (tab.app === 'agent' && typeof ref.conversation === 'string' && p.threads?.includes(ref.conversation)) return p.id;
    if (tab.app === 'tasks' && typeof ref.list === 'string' && p.list === ref.list) return p.id;
    if (tab.app === 'browser' && typeof ref.url === 'string' && p.links?.some((l) => sameAddress(l.url, ref.url as string))) return p.id;
    if (holds(p, tab)) return p.id;
  }
  return null;
}

/** The thing of a project that a tab (or anything with an app and a reference) is, if it holds it. */
export function keptAs(project: WorkProject, tab: Pick<WorkItem, 'app' | 'ref'>): WorkKept | null {
  const what = keyOf(tab.ref);
  return (what && project.items?.find((i) => i.app === tab.app && keyOf(i.ref) === what)) || null;
}
const holds = (project: WorkProject, tab: Pick<WorkItem, 'app' | 'ref'>) => keptAs(project, tab) !== null;

/** Whether a workspace file is part of a space: of a thing it holds, its list of tasks, or what is open in it. */
export function fileInSpace(file: string, project: WorkProject, tabs: readonly Pick<WorkItem, 'app' | 'ref' | 'group'>[], projects: readonly WorkProject[]): boolean {
  const key = keyOfFile(file);
  return (project.items ?? []).some((i) => placeOf(i.ref) !== null && keyOf(i.ref) === key)
    || (!!project.list && keyOfFile(`tasks/${project.list}.md`) === key)
    || tabs.some((t) => tabHolds(t, file) && projectOf(t, projects) === project.id);
}

/** Whether a tab's thing can be kept by a project: it is a thing of its own, and not a Browser page (a project keeps a page as a link) or a conversation (as a thread). */
export function keepable(tab: Pick<WorkItem, 'app' | 'ref'>): boolean {
  return keyOf(tab.ref) !== '' && pageOf(tab) === null && tab.app !== 'browser' && tab.app !== 'agent';
}

/** The things of a project that have no tab open: listed under the space's tabs, to open again. */
export function keptClosed(project: WorkProject, tabs: readonly Pick<WorkItem, 'app' | 'ref'>[]): WorkKept[] {
  return (project.items ?? []).filter((i) => { const what = keyOf(i.ref); return !tabs.some((t) => t.app === i.app && keyOf(t.ref) === what); });
}

/**
 * The tabs in the order a list grouped by project shows them: those under no project first (pinned at their head),
 * then each project's, in the projects' order. Within a group the tabs keep the order they have in the row.
 */
export function byProject<T extends Pick<WorkItem, 'app' | 'ref' | 'group'>>(tabs: readonly T[], projects: readonly WorkProject[]): { project: WorkProject | null; tabs: T[] }[] {
  const of = new Map(tabs.map((t) => [t, projectOf(t, projects)] as const));
  const out: { project: WorkProject | null; tabs: T[] }[] = [{ project: null, tabs: tabs.filter((t) => of.get(t) === null) }];
  for (const p of projects) { const mine = tabs.filter((t) => of.get(t) === p.id); if (mine.length > 0) out.push({ project: p, tabs: mine }); }
  return out;
}

/**
 * The tabs the list shows while a space (a project) is the one showing: the space's own, the pinned tabs that are
 * under no space (those are the person's everywhere), and the tab showing even when it is from outside, so that what
 * is on screen is never missing from the list. With no space, or one that is gone, every tab: that is Everything.
 */
export function inSpace<T extends Pick<WorkItem, 'id' | 'app' | 'ref' | 'group' | 'pinned'>>(tabs: readonly T[], projects: readonly WorkProject[], space: string, active: string | null): T[] {
  if (!space || !projects.some((p) => p.id === space)) return [...tabs];
  // A thing may be in several spaces, so the space's own things count whichever project is found first for them.
  const here = projects.find((p) => p.id === space)!;
  return tabs.filter((t) => { const of = projectOf(t, projects); return of === space || (t.group === undefined && holds(here, t)) || (of === null && t.pinned === true) || t.id === active; });
}

/**
 * A tab opened while a space is showing is the space's: the tab on screen, when it is not among `known`, no project
 * claims it and the person has not placed it. A tab that is some project's already stays there. Only the tab on
 * screen joins: a tab that arrives behind it was not opened here by the person (the Browser's pages coming back
 * when Mobius starts are such tabs), so it stays where it was.
 */
export function joined(s: WorkState, known: ReadonlySet<string>, space: string, projects: readonly WorkProject[]): WorkState {
  if (!space || !projects.some((p) => p.id === space)) return s;
  const mine = (t: WorkItem) => t.id === s.active && !known.has(t.id) && t.group === undefined && projectOf(t, projects) === null;
  return s.tabs.some(mine) ? { ...s, tabs: s.tabs.map((t) => (mine(t) ? { ...t, group: space } : t)) } : s;
}

/** What was last seen of a tab, to tell a thing just opened from one that was there before (`seenOf`, `knownOf`). */
export interface SeenTab { key: string; /** It held nothing, or what its app had opened by itself. */ loose: boolean; /** A page that came behind the one on screen, and has not been shown yet. */ unseen: boolean }
/** An address bar with nothing in it yet: the page put in it is a new thing. */
const emptyPage = (t: WorkItem): boolean => pageOf(t) !== null && /^(about:blank)?$/.test(urlOf(t));
/** The tabs as they are now. `isNew`: whether a page that comes now is a new one, not one of the last run's coming back. */
export const seenOf = (s: WorkState, were: ReadonlyMap<string, SeenTab> | null, isNew: (page: string) => boolean): Map<string, SeenTab> => new Map(s.tabs.map((t) => {
  const was = were?.get(t.id), id = pageOf(t), page = id !== null;
  return [t.id, { key: page ? urlOf(t) : keyOf(t.ref) || `app:${t.app}`, loose: page ? emptyPage(t) : !t.ref || !!t.passing, unseen: t.id !== s.active && (was ? was.unseen : were !== null && page && isNew(id)) }];
}));
/** The tabs `joined` leaves where they are: there before, with the same thing in them, and seen. */
export const knownOf = (s: WorkState, were: ReadonlyMap<string, SeenTab>, now: ReadonlyMap<string, SeenTab>): Set<string> => new Set(s.tabs.filter((t) => {
  const was = were.get(t.id);
  return was !== undefined && !(was.unseen && t.id === s.active) && !(t.ref && was.loose && was.key !== now.get(t.id)!.key);
}).map((t) => t.id));

/** Where to go when a space is chosen: the tab shown there last if it is still the space's, else its first tab that is not pinned, else its first; null when it has none. */
export function spaceTab(tabs: readonly WorkItem[], projects: readonly WorkProject[], space: string, last: string | undefined): WorkItem | null {
  const mine = tabs.filter((t) => projectOf(t, projects) === space);
  return mine.find((t) => t.id === last) ?? mine.find((t) => !t.pinned) ?? mine[0] ?? null;
}
