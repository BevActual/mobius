/**
 * The tabbed top bar's choices as plain logic (docs/design/guide.md, Toolbars and tabs): which tab shows, what the
 * contextual tab does when it comes and goes, the letter Alt shows on each tab, and the tab each app remembers.
 */

export interface ToolbarTab {
  id: string;
  label: string;
  /** The letter Alt shows on the tab and Alt plus that letter chooses it. Left out, the first free letter of the label. */
  key?: string;
}

/** A tab that comes while something is selected (a table, a picture) and goes when it is not. */
export interface ContextualTab extends ToolbarTab {
  icon?: unknown;
}

/** An app that declares no tabs has the one Home tab: its `ToolbarControls` without a tab are Home's. */
export const HOME: ToolbarTab = { id: 'home', label: 'Home', key: 'H' };
/** View is the shell's, the same in every app. */
export const VIEW: ToolbarTab = { id: 'view', label: 'View', key: 'V' };

/** Every tab of the bar in order: the app's (or Home), View, then any contextual tab. */
export function allTabs(own: readonly ToolbarTab[], contextual: readonly ToolbarTab[]): ToolbarTab[] {
  return [...(own.length ? own : [HOME]), VIEW, ...contextual];
}

/**
 * The letter for each tab: its own `key` when it gives one and that letter is free, else the first letter of its label
 * not yet taken. Letters are upper case, one per tab, never two alike.
 */
export function tabLetters(tabs: readonly ToolbarTab[]): Map<string, string> {
  const taken = new Set<string>();
  const out = new Map<string, string>();
  // Given keys first, so an app's chosen letter wins over a letter another tab would only have taken by its label.
  for (const t of tabs) {
    const k = t.key?.toUpperCase();
    if (k && /^[A-Z0-9]$/.test(k) && !taken.has(k)) { taken.add(k); out.set(t.id, k); }
  }
  for (const t of tabs) {
    if (out.has(t.id)) continue;
    const k = [...t.label.toUpperCase()].find((c) => /[A-Z0-9]/.test(c) && !taken.has(c));
    if (k) { taken.add(k); out.set(t.id, k); }
  }
  return out;
}

/** The tab Alt plus `letter` chooses, if any. */
export function tabForLetter(tabs: readonly ToolbarTab[], letter: string): string | null {
  const up = letter.toUpperCase();
  for (const [id, k] of tabLetters(tabs)) if (k === up) return id;
  return null;
}

/**
 * The tab that shows: the chosen one while it is still there, else the first. A contextual tab that came is chosen
 * by `arrive`, so this needs no rule of its own for it.
 */
export function shownTab(tabs: readonly ToolbarTab[], chosen: string | null): string {
  return tabs.some((t) => t.id === chosen) ? chosen! : tabs[0]?.id ?? HOME.id;
}

/** What is chosen, and where to go back to when the contextual tab that took over goes. */
export interface TabChoice { chosen: string | null; back: string | null }

/** A contextual tab came: it is chosen, and the tab the person was on is kept to go back to. */
export function arrive(now: TabChoice, id: string): TabChoice {
  if (now.chosen === id) return now;
  return { chosen: id, back: now.back ?? now.chosen };
}

/**
 * A contextual tab went: if it was the one showing, the person goes back to the tab they were on before it came. If
 * they had moved to another tab meanwhile, they stay there.
 */
export function leave(now: TabChoice, id: string): TabChoice {
  if (now.chosen !== id) return now.back === null ? now : { chosen: now.chosen, back: null };
  return { chosen: now.back, back: null };
}

/** Where an app's last tab is kept, so it opens on the tab it was left on. */
const tabKey = (app: string) => `mobius.toolbar.tab.${app}`;

export function loadTab(app: string): string | null {
  try { return localStorage.getItem(tabKey(app)); } catch { return null; }
}

export function saveTab(app: string, tab: string): void {
  try { localStorage.setItem(tabKey(app), tab); } catch { /* private window: the tab is not remembered */ }
}

const BAR_KEY = 'mobius.toolbar.bar';

/** The bar's own two switches: group names under the tools, and the tool row hidden (a double-click on a tab). */
export interface BarPrefs { names: boolean; collapsed: boolean; /** Work tabs (docs/design/work-tabs.md): a tab for each thing open, in a row of their own above the title. On unless turned off. */ work: boolean; /** Where the tabs are: a list at the left unless a row at the top was chosen. */ workAt: 'top' | 'left'; /** The list at the left is showing (its button at the top left hides it). */ side: boolean }

export function loadBar(): BarPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(BAR_KEY) ?? '{}') as Partial<Record<keyof BarPrefs, unknown>>;
    return { names: raw.names === true, collapsed: raw.collapsed === true, /* On unless turned off (the trial kept 'off', 'title' or 'row'). */ work: raw.work !== false && raw.work !== 'off', /* At the left unless the row at the top was chosen. */ workAt: raw.workAt === 'top' ? 'top' : 'left', side: raw.side !== false };
  } catch { return { names: false, collapsed: false, work: true, workAt: 'left', side: true }; }
}

/** Said on the window each time the bar's switches change, so others can follow (the Browser's list, beside the work list). */
export const BAR_CHANGED = 'mobius-bar-changed';

export function saveBar(prefs: BarPrefs): void {
  try { localStorage.setItem(BAR_KEY, JSON.stringify(prefs)); } catch { /* not remembered */ }
  // Said after the change, not during it: saveBar is called from inside a state update.
  if (typeof window !== 'undefined') queueMicrotask(() => window.dispatchEvent(new Event(BAR_CHANGED)));
}
