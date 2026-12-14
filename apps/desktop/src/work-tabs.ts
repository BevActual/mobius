/**
 * Work tabs (a trial, docs/design/work-tabs.md): a tab for each thing open, across every app, as a browser has a tab
 * a page. A tab is an app and, when it was opened as one thing (from the launcher, Search, a link, Mobius), what that
 * thing is (`ref`, the same reference the launcher's Recent keeps), so choosing the tab opens it again.
 *
 * An app shows one thing at a time, so a tab is a way back to a thing, not a second live copy of the app.
 */

export interface WorkItem { id: string; app: string; /** What to open again; empty when the tab is the app as it stands. */ ref: string; label: string }
export interface WorkState { tabs: WorkItem[]; active: string | null; /** Counts tabs made, for their ids. */ made: number }

export const NO_WORK: WorkState = { tabs: [], active: null, made: 0 };
/** More than a bar can show; the oldest tab not showing goes when another is added. */
export const MAX_WORK_TABS = 24;

const activeOf = (s: WorkState) => s.tabs.find((t) => t.id === s.active) ?? null;

function added(s: WorkState, item: Omit<WorkItem, 'id'>): WorkState {
  const id = `w${s.made + 1}`;
  const at = s.tabs.findIndex((t) => t.id === s.active);
  let tabs = [...s.tabs.slice(0, at + 1), { ...item, id }, ...s.tabs.slice(at + 1)];
  if (tabs.length > MAX_WORK_TABS) { const drop = tabs.findIndex((t) => t.id !== id); tabs = tabs.filter((_, i) => i !== drop); }
  return { tabs, active: id, made: s.made + 1 };
}

/** One thing was opened as itself: its tab comes to the front, made beside the one showing when it has none. */
export function opened(s: WorkState, item: { app: string; ref: string; label: string }): WorkState {
  const has = s.tabs.find((t) => t.app === item.app && t.ref === item.ref);
  if (has) return { ...s, active: has.id, tabs: item.label && has.label !== item.label ? s.tabs.map((t) => (t === has ? { ...t, label: item.label } : t)) : s.tabs };
  return added(s, item);
}

/**
 * What the window shows now: `app`, titled `label`. The tab showing takes the title when it is that app's (moving
 * about inside an app stays in its tab); otherwise that app's nearest tab comes to the front, or it gets one.
 */
export function showing(s: WorkState, app: string, label: string): WorkState {
  const now = activeOf(s);
  if (now?.app === app) return now.label === label || !label ? s : { ...s, tabs: s.tabs.map((t) => (t === now ? { ...t, label } : t)) };
  const of = s.tabs.filter((t) => t.app === app);
  // The one opened as the app itself first: it is the app as it stands, which is what is showing.
  const has = of.find((t) => !t.ref) ?? of[0];
  if (has) return { ...s, active: has.id };
  return added(s, { app, ref: '', label });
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
