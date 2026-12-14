/**
 * Work tabs (a trial, docs/design/work-tabs.md): a tab for each thing open, across every app, as a browser has a tab
 * a page. A tab is an app and, when it was opened as one thing (from the launcher, Search, a link, Mobius), what that
 * thing is (`ref`, the same reference the launcher's Recent keeps), so choosing the tab opens it again.
 *
 * An app shows one thing at a time, so a tab is a way back to a thing, not a second live copy of the app.
 */

export interface WorkItem { id: string; app: string; /** What to open again; empty when the tab is the app as it stands. */ ref: string; label: string; /** Kept at the start of the row, small, and not closed with the others. */ pinned?: boolean ; /** The project it is listed under: an id the person chose, '' for none by their choice; left out, the project is worked out (`projectOf`). */ group?: string }
/** A project, as far as grouping tabs goes: its threads, its Tasks list, the links it keeps at hand and the things it holds. */
export interface WorkProject { id: string; name: string; threads?: readonly string[]; list?: string; links?: readonly { url: string }[]; items?: readonly WorkKept[] }
/** A thing a project holds, by reference: it is the project's with or without a tab. */
export interface WorkKept { id: string; app: string; ref: string; label: string }
export interface WorkState { tabs: WorkItem[]; active: string | null; /** Counts tabs made, for their ids. */ made: number }

export const NO_WORK: WorkState = { tabs: [], active: null, made: 0 };
/** More than a bar can show; the oldest tab not showing goes when another is added. */
export const MAX_WORK_TABS = 24;

const activeOf = (s: WorkState) => s.tabs.find((t) => t.id === s.active) ?? null;
const pinnedCount = (s: WorkState) => s.tabs.filter((t) => t.pinned).length;

function added(s: WorkState, item: Omit<WorkItem, 'id'>): WorkState {
  const id = `w${s.made + 1}`;
  // Beside the one showing, but after the pinned ones, which keep the start of the row to themselves.
  const at = Math.max(s.tabs.findIndex((t) => t.id === s.active), pinnedCount(s) - 1);
  let tabs = [...s.tabs.slice(0, at + 1), { ...item, id }, ...s.tabs.slice(at + 1)];
  if (tabs.length > MAX_WORK_TABS) { const drop = tabs.findIndex((t) => t.id !== id && !t.pinned); tabs = tabs.filter((_, i) => i !== drop); }
  return { tabs, active: id, made: s.made + 1 };
}

/** Two references to one thing: its title, and where in it (a sheet, a task), are not part of which thing it is. */
function thing(ref: string): string {
  if (!ref) return '';
  try {
    const { title: _title, task: _task, sheet: _sheet, ...rest } = JSON.parse(ref) as Record<string, unknown>;
    // A page in the Browser is its tab there, whatever address it has gone on to.
    if (rest.app === 'browser' && typeof rest.tab === 'string') return `page:${rest.tab}`;
    return JSON.stringify(Object.keys(rest).sort().map((k) => [k, rest[k]]));
  } catch { return ref; }
}
const tabOf = (s: WorkState, app: string, ref: string) => { const what = thing(ref); return what ? s.tabs.find((t) => t.app === app && thing(t.ref) === what) : undefined; };
const named = (s: WorkState, tab: WorkItem, label: string, ref = tab.ref): WorkState =>
  (label && tab.label !== label) || tab.ref !== ref ? { ...s, tabs: s.tabs.map((t) => (t === tab ? { ...t, label: label || t.label, ref } : t)) } : s;

/** One thing was opened as itself: its tab comes to the front, made beside the one showing when it has none. */
export function opened(s: WorkState, item: { app: string; ref: string; label: string }): WorkState {
  const has = tabOf(s, item.app, item.ref);
  if (has) { const next = named(s, has, item.label); return next.active === has.id ? next : { ...next, active: has.id }; }
  return added(s, item);
}

/**
 * What the window shows now: `app`, titled `label`, and when the app can say so the thing itself (`ref`, as `opened`
 * takes; empty when it shows nothing of its own, left out when it cannot say). A thing that has a tab shows in that tab. Otherwise the tab showing takes it when it is that app's (moving
 * about inside an app stays in its tab, which then goes back to that thing); otherwise that app's nearest tab comes
 * to the front, or it gets one.
 */
export function showing(s: WorkState, app: string, label: string, ref?: string): WorkState {
  const own = tabOf(s, app, ref ?? '');
  if (own) { const next = named(s, own, label); return next.active === own.id ? next : { ...next, active: own.id }; }
  const now = activeOf(s);
  // A page in the Browser keeps its tab: another page showing gets a tab of its own beside it, not this one renamed.
  if (now?.app === app && pageOf(now) !== null) return ref && pageOf({ app, ref }) !== null ? added(s, { app, ref, label }) : s;
  // An app that cannot say what it shows leaves the tab the thing it has; one showing nothing of its own clears it.
  if (now?.app === app) return named(s, now, label, ref ?? now.ref);
  const of = s.tabs.filter((t) => t.app === app);
  // The one opened as the app itself first: it is the app as it stands, which is what is showing.
  // An app that says what it shows gets a tab for it, not another thing's tab under the wrong name.
  const has = of.find((t) => !t.ref) ?? (ref === undefined ? of[0] : undefined);
  if (has) return named({ ...s, active: has.id }, has, ref === undefined ? '' : label, ref ?? has.ref);
  return added(s, { app, ref: ref ?? '', label });
}

/** A tab closed: the next one along shows (the one before, at the end); `next` is null when it was the last. */
export function closed(s: WorkState, id: string): { state: WorkState; next: WorkItem | null } {
  const at = s.tabs.findIndex((t) => t.id === id);
  if (at < 0) return { state: s, next: activeOf(s) };
  const tabs = s.tabs.filter((t) => t.id !== id);
  if (s.active !== id) return { state: { ...s, tabs }, next: activeOf(s) };
  const next = tabs[at] ?? tabs[at - 1] ?? null;
  return { state: { ...s, tabs, active: next?.id ?? null }, next };
}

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
  const tabs = s.tabs.filter((t, i) => i === at || t.pinned || (after && i < at));
  if (tabs.length === s.tabs.length) return s;
  return { ...s, tabs, active: tabs.some((t) => t.id === s.active) ? s.active : id };
}

/** A tab pinned (it joins the pinned at the start of the row) or let go (it is the first after them). */
export function pinned(s: WorkState, id: string, on: boolean): WorkState {
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab || !!tab.pinned === on) return s;
  const rest = s.tabs.filter((t) => t.id !== id);
  const pins = rest.filter((t) => t.pinned).length;
  const { pinned: _was, ...plain } = tab;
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
      const ref = typeof o.ref === 'string' ? o.ref : '';
      if (tabs.some((x) => x.app === o.app && thing(x.ref) === thing(ref))) return;
      const id = `w${tabs.length + 1}`;
      tabs.push({ id, app: o.app, ref, label: o.label, ...(o.pinned === true ? { pinned: true } : {}), ...(typeof o.group === 'string' ? { group: o.group } : {}) });
      if (i === raw.active) active = id;
    });
    // Pinned first, as the row keeps them.
    return { tabs: [...tabs.filter((t) => t.pinned), ...tabs.filter((t) => !t.pinned)], active, made: tabs.length };
  } catch { return NO_WORK; }
}

const FOLDERS: Record<string, string> = { docs: 'docs', notes: 'notes', slides: 'slides', design: 'designs', board: 'boards', publish: 'publish' };

/** Whether a workspace file (`docs/Work/Plan.md`) is the thing a tab shows; false when the tab cannot say. */
export function tabHolds(tab: Pick<WorkItem, 'app' | 'ref'>, file: string): boolean {
  if (!tab.ref) return false;
  try {
    const t = JSON.parse(tab.ref) as { path?: unknown; workbook?: unknown; list?: unknown };
    const folder = FOLDERS[tab.app];
    if (folder && typeof t.path === 'string') return file === `${folder}/${t.path}`;
    if (tab.app === 'sheets' && typeof t.workbook === 'string') return file.startsWith(`sheets/${t.workbook}/`);
    if (tab.app === 'tasks' && typeof t.list === 'string') return file.startsWith(`tasks/${t.list}.`);
  } catch { /* not a reference we wrote */ }
  return false;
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
export interface WorkPage { id: string; label: string; url: string }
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
 */
export function withPages(s: WorkState, pages: readonly WorkPage[]): WorkState {
  const ids = new Set(pages.map((p) => p.id));
  let tabs = s.tabs.filter((t) => { const page = pageOf(t); return page === null ? !(t.app === 'browser' && pages.length > 0 && !t.ref) || t.pinned : ids.has(page); });
  // The Browser's own tab ("Browser", the app as it stands) gives its place to the pages once there are some.
  const plainAt = s.tabs.findIndex((t) => t.app === 'browser' && !t.ref && !t.pinned);
  let made = s.made;
  let changed = tabs.length !== s.tabs.length;
  tabs = tabs.map((t) => {
    const page = pageOf(t);
    const now = page === null ? undefined : pages.find((p) => p.id === page);
    if (!now) return t;
    const ref = pageRef(now);
    if (t.ref === ref && t.label === now.label) return t;
    changed = true;
    return { ...t, ref, label: now.label };
  });
  const have = new Set(tabs.map(pageOf));
  const fresh: WorkItem[] = pages.filter((p) => !have.has(p.id)).map((p) => ({ id: `w${++made}`, app: 'browser', ref: pageRef(p), label: p.label }));
  if (fresh.length > 0) {
    changed = true;
    const last = tabs.reduce((at, t, i) => (pageOf(t) !== null ? i : at), -1);
    const at = last >= 0 ? last + 1 : plainAt >= 0 && pages.length > 0 ? Math.min(plainAt, tabs.length) : tabs.length;
    tabs = [...tabs.slice(0, at), ...fresh, ...tabs.slice(at)];
  }
  if (!changed) return s;
  return { tabs, active: tabs.some((t) => t.id === s.active) ? s.active : null, made };
}

/** A tab put under a project by the person (`''`: under none), or left to be worked out again (`null`). */
export function grouped(s: WorkState, id: string, group: string | null): WorkState {
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab || (group === null ? tab.group === undefined : tab.group === group)) return s;
  const { group: _was, ...plain } = tab;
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
  const what = thing(tab.ref);
  return (what && project.items?.find((i) => i.app === tab.app && thing(i.ref) === what)) || null;
}
const holds = (project: WorkProject, tab: Pick<WorkItem, 'app' | 'ref'>) => keptAs(project, tab) !== null;

/** Whether a tab's thing can be kept by a project: it is a thing of its own, and not a Browser page (a project keeps a page as a link) or a conversation (as a thread). */
export function keepable(tab: Pick<WorkItem, 'app' | 'ref'>): boolean {
  return thing(tab.ref) !== '' && pageOf(tab) === null && tab.app !== 'browser' && tab.app !== 'agent';
}

/** The things of a project that have no tab open: listed under the space's tabs, to open again. */
export function keptClosed(project: WorkProject, tabs: readonly Pick<WorkItem, 'app' | 'ref'>[]): WorkKept[] {
  return (project.items ?? []).filter((i) => { const what = thing(i.ref); return !tabs.some((t) => t.app === i.app && thing(t.ref) === what); });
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

/** Where to go when a space is chosen: the tab shown there last if it is still the space's, else its first tab that is not pinned, else its first; null when it has none. */
export function spaceTab(tabs: readonly WorkItem[], projects: readonly WorkProject[], space: string, last: string | undefined): WorkItem | null {
  const mine = tabs.filter((t) => projectOf(t, projects) === space);
  return mine.find((t) => t.id === last) ?? mine.find((t) => !t.pinned) ?? mine[0] ?? null;
}
