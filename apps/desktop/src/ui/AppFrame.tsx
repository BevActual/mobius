import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { NoSideContext } from './no-side';
import { PanelRegistryContext, WorkSideContext, type PanelsOfApp, type ShellPanel } from './PanelLayout';
import { PanelTabsProvider } from './PanelTabs';
import { AppMenuProvider, useAppMenuHost, type AppMenuState } from './AppMenu';
import { createPortal } from 'react-dom';
import { Menu, PointMenu, type MenuEntry } from './Menu';
import { WindowButtons, ownsTitleBar, useWindowTitle } from './WindowButtons';
import { fitToolbar, menuRowsOf, type ToolbarPriority } from './toolbarFit';
import { toggleSideList, useHasOwnName, useSideListOf } from './bar-own';
import { barNow, onBar, type ToolList } from './one-bar';
import { WorkTiles } from './WorkTiles';
import { WorkHead, WorkSpaceRest, tabEntries } from './work-menus';
import { BAR_CHANGED, HOME, VIEW, allTabs, arrive, leave, loadBar, loadTab, saveBar, saveTab, shownTab, tabForLetter, tabLetters, type BarPrefs, type ContextualTab, type TabChoice, type ToolbarTab } from './toolbarTabs';


/**
 * The frame every app sits in (docs/design/panel-layouts.md, docs/design/guide.md › Toolbars and tabs): two rows at the
 * top, the content, and Mobius at the right edge.
 *
 * The title row holds the app icon (it opens the launcher), File, the app's tabs, View, and a contextual tab while
 * something is selected; what is open sits in its middle. The tool row below shows the chosen tab's tools, with Undo and
 * Redo pinned at its start and one group at its end: the app's mode, Comments and Mobius.
 *
 * The shell owns the frame; an app fills it from its own files: `ToolbarControls` (its tools, by tab), `useToolbarTabs`
 * (its tabs, when it has more than Home), `useContextualTab`, `useToolbarUndo`, `ToolbarMode`, `ViewSwitch` and
 * `PanelLayout` (its panels, in its own docks).
 */
/** One thing open, as a tab (the work-tabs trial, docs/design/work-tabs.md). */
export interface WorkTab { id: string; label: string; icon?: ReactNode; /** The app's own tile, where open work is one icon for each app. */ tile?: ReactNode; /** The app's name, for the tip. */ app?: string; /** Mobius is at work in this tab's app, or has changes waiting there. */ mark?: 'working' | 'waiting'; /** The mark is for this tab's own document: it wears Mobius's dashed edge. */ mobius?: boolean; /** Kept small at the start of the row. */ pinned?: boolean; /** The app's temporary tab (Notes): the next thing chosen there takes it; typed in or pinned, it stays. Its name is in italics, as VS Code shows a preview tab. */ preview?: boolean; /** Its document is in a window of its own: choosing it brings that window forward. */ away?: boolean; /** It cannot go to a window of its own: a web page, which the main window alone draws. */ stays?: boolean; /** The project it is listed under, in the list at the left. */ group?: string; /** Not listed while the space showing is another's (the list at the left only). */ apart?: boolean }
export interface WorkTabsSpec {
  tabs: readonly WorkTab[];
  /** The tab that is showing. */
  active: string;
  choose: (id: string) => void;
  close: (id: string) => void;
  /** The + at the end: a new tab, at Home; pressed on a new Home already, the launcher. */
  add: () => void;
  /** A tab put at another place in the row (0 is first). */
  move: (id: string, to: number) => void;
  /** Every other tab closed, or only those after this one. */
  closeBut: (id: string, after: boolean) => void;
  /** The key that closes the tab showing, as the menu names it. */
  closeKeys?: string;
  /** Pin a tab at the start of the row, or let it go. */
  pin: (id: string, on: boolean) => void;
  /** Open the tab closed last again; left out when none was closed. */
  reopen?: () => void;
  /** The projects tabs are listed under at the left, in their order; left out when there are none. */
  groups?: readonly { id: string; name: string }[];
  /** A tab put under a project (`''`: under none, by choice). */
  setGroup?: (id: string, group: string) => void;
  /** Makes a space, and opens the settings of the one showing: both asked from the switcher's menu. */
  newSpace?: () => void;
  spaceSettings?: () => void;
  /** Settings › Profiles, from the profile switcher beside the space. */
  manageProfiles?: () => void;
  /** The space (one of `groups`) the list at the left is showing; '' is Everything. */
  space?: string;
  setSpace?: (id: string) => void;
  /** The two ways of the space being tried (useWays.ts): a switch under its name, `''` being the real one. */
  ways?: { choices: readonly { value: string; label: string }[]; value: string; choose: (id: string) => void };
  /** The things the space showing holds that have no tab open: listed under its tabs, to open again or take out of the space. */
  kept?: readonly { id: string; label: string; app?: string; icon?: ReactNode }[];
  openKept?: (id: string) => void;
  removeKept?: (id: string) => void;
  /** The app's own list, when it is tucked away beside the open work at the left: a row at the foot brings it back. */
  list?: { label: string; show: () => void };
  /** Take a tab out into a Mobius window of its own; left out where there are no windows (the browser build). */
  openInWindow?: (id: string) => void;
  /** In a window of its own: send a tab back to the main window. */
  toMain?: (id: string) => void;
  /** A web page's tab: opened in the person's usual browser too. Offered for the tabs `elsewhere` says are web pages. */
  openElsewhere?: (id: string) => void;
  elsewhere?: (id: string) => boolean;
}

/** The tabs of what is open: one a thing. Chosen with a click, dragged along the row, closed with × or a middle click. */
/** How far past the row's edge a held tab is pulled before letting go opens it in a window of its own. */
const PULL_OUT = 32;

function WorkTabs({ work, side = false }: { work: WorkTabsSpec; /** A list down the left, not a row along the top. */ side?: boolean }) {
  // At the left the tabs are listed by project: those under no project first, then each project's under its name. The row
  // along the top stays as it is ordered. A tab moves only among its own group here; its menu changes its project.
  const groups = side && work.groups && work.groups.length > 0 ? work.groups : null;
  // One space showing, the list is that space's tabs (and the tab on screen, wherever it is from); Everything lists them all.
  const space = groups?.find((g) => g.id === work.space) ?? null;
  const tabs = useMemo(() => {
    const shown = space ? work.tabs.filter((t) => !t.apart) : work.tabs;
    return groups ? [...shown.filter((t) => !groups.some((g) => g.id === t.group)), ...groups.flatMap((g) => shown.filter((t) => t.group === g.id))] : shown;
  }, [groups, space, work.tabs]);
  // The tab on screen when it is not the space's: the list offers to add it.
  const outside = space ? tabs.find((t) => t.id === work.active && t.group !== space.id && !(t.pinned && !t.group)) ?? null : null;
  const groupOf = (t: WorkTab) => (groups?.some((g) => g.id === t.group) ? t.group! : '');
  const move = (id: string, to: number) => {
    if (!groups) { work.move(id, to); return; }
    const me = tabs.find((t) => t.id === id), target = tabs[Math.max(0, Math.min(tabs.length - 1, to))];
    if (!me || !target || groupOf(me) !== groupOf(target)) return;
    work.move(id, work.tabs.findIndex((t) => t.id === target.id));
  };
  const list = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  // A tab held and pulled sideways moves along the row as it passes the middle of its neighbours.
  // Pulled well clear of the row and let go there, it opens in a window of its own (where there can be one).
  const drag = useRef<{ id: string; x: number; y: number; going: boolean; out: boolean } | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const dragged = useRef(false);
  const onKey = (e: ReactKeyboardEvent<HTMLButtonElement>, at: number) => {
    if (e.key === 'Delete') { e.preventDefault(); work.close(tabs[at]!.id); return; }
    const [back, on] = side ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    if (e.key !== back && e.key !== on && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const n = tabs.length;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (at + (e.key === on ? 1 : n - 1)) % n;
    // Alt with an arrow carries the tab along instead of leaving it.
    if (e.altKey) { if (e.key.startsWith('Arrow') && (e.key === on ? at < n - 1 : at > 0)) move(tabs[at]!.id, at + (e.key === on ? 1 : -1)); return; }
    work.choose(tabs[to]!.id);
    list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };
  // The window hears the pull, not the tab: a tab is small, and a pointer pulled down leaves it within a few pixels.
  const now = useRef(work);
  now.current = work;
  // The pull is heard by a listener made when the tab was taken hold of, so it reads the order as it is now.
  const view = useRef({ tabs, move });
  view.current = { tabs, move };
  const pull = (e: PointerEvent) => {
    const d = drag.current;
    const work = now.current;
    const { tabs, move } = view.current;
    if (!d) return;
    const goesOut = (id: string) => work.openInWindow && !tabs.find((t) => t.id === id)?.stays;
    if (!d.going) {
      // Along the tabs it changes place; across them (down from the row, sideways from the list) it is on its way out.
      const along = side ? e.clientY - d.y : e.clientX - d.x, across = side ? e.clientX - d.x : e.clientY - d.y;
      if (Math.abs(along) < 6 && !(goesOut(d.id) && Math.abs(across) >= 12)) return;
      d.going = true;
      dragged.current = true;
      setDragging(d.id);
    }
    const row = list.current?.getBoundingClientRect();
    d.out = Boolean(goesOut(d.id) && row && (side ? e.clientX > row.right + PULL_OUT || e.clientX < row.left - PULL_OUT : e.clientY > row.bottom + PULL_OUT || e.clientY < row.top - PULL_OUT));
    setLeaving(d.out ? d.id : null);
    if (d.out) return;
    const els = [...(list.current?.querySelectorAll<HTMLElement>('.work-tab') ?? [])];
    const from = tabs.findIndex((t) => t.id === d.id);
    let to = from;
    els.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const mid = side ? r.top + r.height / 2 : r.left + r.width / 2;
      const here = side ? e.clientY : e.clientX;
      if (i > from && here > mid) to = i;
      if (i < from && here < mid && to >= from) to = i;
    });
    if (to !== from) move(d.id, to);
  };
  const drop = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setDragging(null);
    setLeaving(null);
    // The click that ends a pull is not a choice of the tab; one let go elsewhere brings no click to swallow.
    window.setTimeout(() => { dragged.current = false; }, 0);
    if (d?.going && d.out && e.type === 'pointerup') now.current.openInWindow?.(d.id);
  };
  const held = useRef<{ pull: (e: PointerEvent) => void; drop: (e: PointerEvent) => void } | null>(null);
  const hold = (id: string, e: ReactPointerEvent<HTMLElement>) => {
    if (held.current) { window.removeEventListener('pointermove', held.current.pull); window.removeEventListener('pointerup', held.current.drop); window.removeEventListener('pointercancel', held.current.drop); }
    drag.current = { id, x: e.clientX, y: e.clientY, going: false, out: false };
    dragged.current = false;
    const mine = { pull: (ev: PointerEvent) => pull(ev), drop: (ev: PointerEvent) => { window.removeEventListener('pointermove', mine.pull); window.removeEventListener('pointerup', mine.drop); window.removeEventListener('pointercancel', mine.drop); held.current = null; drop(ev); } };
    held.current = mine;
    window.addEventListener('pointermove', mine.pull);
    window.addEventListener('pointerup', mine.drop);
    window.addEventListener('pointercancel', mine.drop);
  };
  useEffect(() => () => { if (held.current) { window.removeEventListener('pointermove', held.current.pull); window.removeEventListener('pointerup', held.current.drop); window.removeEventListener('pointercancel', held.current.drop); } }, []);
  // The tab showing is kept in sight in the list at the left (Ctrl+Tab, a thing opened from elsewhere), without moving
  // anything around the list (scrollIntoView would also scroll the panels it sits in).
  useEffect(() => {
    const box = list.current;
    const el = box?.querySelector<HTMLElement>('.work-tab[data-current]');
    if (!side || !box || !el) return;
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.top < b.top) box.scrollTop -= b.top - r.top;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom;
  }, [side, work.active, tabs.length]);
  const at = menu ? tabs.findIndex((t) => t.id === menu.id) : -1;
  const own = at >= 0 ? tabs.map((t, i) => (groupOf(t) === groupOf(tabs[at]!) ? i : -1)).filter((i) => i >= 0) : [];
  const first = own[0] ?? 0, last = own.at(-1) ?? tabs.length - 1;
  return (
    <div className="work-tabs" data-side={side || undefined}>
      {side && <WorkHead work={work} />}
      <div ref={list} className="work-tabs-list" role="tablist" aria-label="Open work" aria-orientation={side ? 'vertical' : 'horizontal'}>
        {tabs.map((t, i) => (
          <Fragment key={t.id}>
          {groups && !space && groupOf(t) && (i === 0 || groupOf(tabs[i - 1]!) !== groupOf(t)) && <span className="work-group" aria-hidden="true">{groups.find((g) => g.id === t.group)!.name}</span>}
          <span className="work-tab" data-group={groupOf(t) || undefined} data-outside={outside?.id === t.id || undefined} data-current={t.id === work.active || undefined} data-mark={t.mark} data-mobius={(t.mark && t.mobius) || undefined} data-pinned={t.pinned || undefined} data-preview={t.preview || undefined} data-dragging={dragging === t.id || undefined} data-leaving={leaving === t.id || undefined}
            onPointerDown={(e) => { if (e.button === 0 && !(e.target as HTMLElement).closest('.work-tab-close')) hold(t.id, e); }}
            onContextMenu={(e) => { e.preventDefault(); setMenu({ id: t.id, x: e.clientX, y: e.clientY }); }}>
            <button type="button" role="tab" className="work-tab-name" aria-selected={t.id === work.active} aria-keyshortcuts="Delete" tabIndex={t.id === work.active ? 0 : -1} title={[t.label, t.app && t.app !== t.label ? t.app : '', t.preview ? 'Temporary: the next one chosen takes this tab; type in it or pin it to keep it' : '', t.mark === 'working' ? 'Mobius is working here' : t.mark === 'waiting' ? 'Changes from Mobius wait here' : '', groups?.find((g) => g.id === t.group)?.name ?? ''].filter(Boolean).join(' · ')}
              onClick={() => { if (dragged.current) { dragged.current = false; return; } work.choose(t.id); }}
              onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); work.close(t.id); } }} onKeyDown={(e) => onKey(e, i)}>
              {t.icon}<span className="work-tab-label">{t.label}</span>
              {t.mark && <span className="work-tab-mark" role="img" aria-label={t.mark === 'working' ? 'Mobius is working here' : 'Changes from Mobius wait here'} />}
            </button>
            {/* A tab list may hold only tabs (ARIA), so the × is for the pointer: the keyboard and screen readers close with Delete or the tab's menu. */}
            {!t.pinned && <button type="button" className="work-tab-close" aria-hidden="true" title={`Close ${t.label}`} tabIndex={-1} onClick={() => work.close(t.id)}>×</button>}
          </span>
          </Fragment>
        ))}
      </div>
      {side && <WorkSpaceRest work={work} />}
      <button type="button" className="work-tab-add" aria-label="New tab" title="New tab: Home, where anything is opened from" onClick={work.add}>+{side && <span className="work-tab-add-name" aria-hidden="true">New tab</span>}</button>
      {side && work.list && <button type="button" className="work-tab-add work-tab-list" title="Show this app's own list beside the open work" onClick={work.list.show}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M4 10h12M4 14h8" /></svg><span className="work-tab-add-name">{work.list.label}</span></button>}
      {menu && at >= 0 && (
        <PointMenu x={menu.x} y={menu.y} label={`Tab ${tabs[at]!.label}`} onClose={() => setMenu(null)}
          entries={tabEntries(work, tabs[at]!, side, { at, first, last, count: tabs.length, move: (to) => move(menu.id, to), right: !groups })} />
      )}
    </div>
  );
}

export interface ToolbarParts {
  /** What is open, as tabs, in a row of their own above the title (off unless chosen in View). */
  work?: WorkTabsSpec;
  /** The app on screen has no side bar (docs/design/desk.md): no list of open work at the left and no button for it. */
  noSide?: boolean;
  /** Which app is open: each app remembers the tab it was left on. */
  app?: string;
  /** At the title row's start: the app icon, which opens the launcher. */
  lead?: ReactNode;
  /** The corner every app has with the Desk on (docs/design/apps-and-the-desk.md): the way back, drawn around the page icon it is given, and what else is open, which that icon's menu lists under the name. In place of `lead` and of the name in the bar. */
  corner?: { places: readonly MenuEntry[]; draw: (page: ReactNode) => ReactNode };
  /** The File menu, after the app icon. Left out on macOS, whose File menu is in the system menu bar. */
  file?: ReactNode;
  /** What is open ("Quarterly review"), never the app's name alone unless nothing is open. */
  title?: ReactNode;
  /** The folder what is open lives in ("Work"): shown before the title, "Work › Quarterly review". */
  folder?: string;
  /** The title as a button: what clicking it offers (rename, Move to…, Versions, Duplicate). Left out, it is plain. */
  titleMenu?: MenuEntry[];
  /** One grey line after the title: how many unread, the save state. */
  sub?: ReactNode;
  /** Mobius at work somewhere other than what is open: a line at the title row's end ("Mobius · drafting in Mail"). */
  working?: ReactNode;
  /** False while something covers the app (Settings): the app's own controls stay mounted but are not shown. */
  appControls?: boolean;
  /** A page with no tools of its own (Settings): just the title row, with no tabs and no tool row under it, and the
   *  end group (Comments, the Mobius button) in the title row as when the tools are hidden. */
  plain?: boolean;
  /** Controls the shell places in the tool row, before the app's own (`ToolbarControls`). */
  middle?: ReactNode;
  /** Status that stands on its own at the title row's end (the core's state, an update). */
  status?: ReactNode;
  /** The tool row's end, the same in every app: Comments, ⋯ and the Mobius button, always last. Given the ⋯'s rows
   *  (the tools that did not fit). With the tool row hidden it moves up into the title row. */
  trail?: ReactNode | ((more: AppMenuState | null) => ReactNode);
  /** The View tab's tools, the same in every app (Panels, Zoom, Window), given the open app's panels. The shell adds
   *  its Bar group (group names) after them. */
  view?: (panels: PanelsOfApp | null, appMenu: AppMenuState | null) => ReactNode;
  /** The Home tab's end: the app's own menu (until the app's own round gives it tabs), given its `AppMenu`. */
  home?: (appMenu: AppMenuState | null) => ReactNode;
  /** Undo and Redo, pinned at the tool row's start, for an app that gives none of its own (`useToolbarUndo`). */
  edit?: (command: 'undo' | 'redo') => void;
  /** False: no Undo and Redo at the tool row's start. The Browser's Back and Forward are its history; a second pair of
   * arrows beside them read as the same thing twice (Andrew, 15 December 2026). Ctrl+Z still undoes in a field. */
  history?: boolean;
  /** What Mobius would do next, in a dashed slot before the end group: taken with a click or Ctrl+Enter. */
  suggestion?: { label: string; take: () => void; dismiss: () => void } | null;
  /** The one-row bar in place of the title row, the tabs and the tool row (docs/design/guide.md, The top bar): the app's
   * tools come from `OneBarTools`. `ask` is the Ask button, `more` the shell's own tools, which Ctrl+K finds. */
  one?: { ask?: ReactNode; more: readonly ToolList[]; /** The app's own menu, where the app gives its name none. */ name: readonly MenuEntry[]; /** Takes what is open out into its own window, or back. */ window?: MenuEntry | undefined; panels: readonly ShellPanel[] } | null;
  /** Alt shows a letter on each tab and Alt with that letter chooses it (not on macOS, where Option types letters). */
  altKeys?: boolean;
}

interface FrameProps {
  /** The top bar. */
  toolbar: ToolbarParts;
  /** The app's list (until the app declares its own left panel), the content and Mobius. */
  children: ReactNode;
  style?: CSSProperties;
  /** data-* attributes the shell's styles and tests read. */
  data?: Record<`data-${string}`, string | boolean | undefined>;
  /** Opens the right panel (zone 5), for an app that brings one of its tabs forward while the panel is shut. */
  openRight?: () => void;
  /** Changes whenever the person asks Mobius something, so Mobius comes in front of an app's panel tab. */
  mobiusAsked?: string | number;
}

/** A field that holds words, so has an Undo of its own; a tick box or a slider has none. */
const isTextField = (el: Element | null): boolean => el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)
  || (el instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'color', 'button', 'submit', 'reset', 'file', 'image'].includes(el.type));

/** Whether the caret is in a field: its own Undo is then what the pinned buttons press. */
function useTyping(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const look = () => { const el = document.activeElement; setTyping(isTextField(el)); };
    // Leaving a field for another one says so twice; only where it ends up counts.
    const later = () => queueMicrotask(look);
    look();
    document.addEventListener('focusin', look);
    document.addEventListener('focusout', later);
    return () => { document.removeEventListener('focusin', look); document.removeEventListener('focusout', later); };
  }, []);
  return typing;
}

/** An app's own Undo and Redo, which the pinned buttons press. Dimmed while there is nothing to take back. */
export interface ToolbarUndo {
  /** Left out by an app that hears the Undo command itself: the buttons then send that, or undo in the field being typed in. */
  undo?: () => void;
  redo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  /** What Undo would undo ("Blur"), for its tooltip. */
  undoLabel?: string;
}

interface Bar {
  /** The tab showing. */
  active: string;
  /** The app's first tab: `ToolbarControls` without a tab belong to it. */
  first: string;
  setOwn: (tabs: ToolbarTab[] | null) => void;
  arrive: (tab: ContextualTab) => void;
  leave: (id: string) => void;
  setUndo: (undo: ToolbarUndo | null) => void;
}

const ToolbarSlot = createContext<HTMLElement | null>(null);
const ModeSlot = createContext<HTMLElement | null>(null);
const BarContext = createContext<Bar | null>(null);
/** The tab name of the one-row bar's tools: it has no tabs, so only these show. */
const ONE = 'one';
/** What the shell adds to the one-row bar's own: its tools, its panels (Mobius) and the open app's. */
interface OneBarShell { app: string; more: readonly ToolList[]; name: readonly MenuEntry[]; window?: MenuEntry | undefined; own: readonly ShellPanel[]; panels: PanelsOfApp | null }
const NO_SHELL: OneBarShell = { app: '', more: [], name: [], own: [], panels: null };
const OneBarShellContext = createContext<OneBarShell>(NO_SHELL);
export const useOneBarShell = (): OneBarShell => useContext(OneBarShellContext);
/** Whether the open app has no side bar: what stood in it is at the page's edges and under the file's name. */
export const useNoSide = (): boolean => useContext(NoSideContext);
/** Where an app's list is, for a line that sends someone to it: "Choose one on the left", or under the name. */
export const useListPlace = (): string => {
  const mac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
  return useNoSide() ? `under the name at the top left (${mac ? '⌘' : 'Ctrl+'}\\)` : 'on the left';
};
// On its own, not in OneBarShell: that is new on every drawing of the frame, and an app that hears it would be drawn
// again each time, tell the bar its tools again, and so draw the frame again without end.
/** Whether the frame draws the one-row bar now, so an app gives it `OneBarTools` instead of tabs of tools. */
export const useOneBar = (): boolean => useContext(BarContext)?.active === ONE;

const UNDO_ICON = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 6 4 9.5 7.5 13M4.5 9.5H12a4 4 0 0 1 0 8h-2" /></svg>;
const REDO_ICON = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 6 16 9.5 12.5 13M15.5 9.5H8a4 4 0 0 0 0 8h2" /></svg>;
const keep = (e: { preventDefault: () => void }) => e.preventDefault();
const isMac = () => typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

/** Asks the frame to show the app's own tools again when its View tab is showing (a key going to one of them). */
export const SHOW_TOOLS = 'mobius:show-tools';

/** What is open, in the one-row bar: its name opens what is done to the whole of it (rename, versions, print) and its
 *  panels. An app gives the rows with `OneBarTools`; with none, the name is plain words. */
function NameMenu({ title, words }: { title: ReactNode; words: string }) {
  const { name } = useSyncExternalStore(onBar, barNow, barNow);
  if (name.length === 0) return <>{title}</>;
  return <Menu label="File" entries={name} trigger={<button type="button" className="title-btn one-file" aria-label={words ? `File: ${words}` : 'File'} title={words || undefined}>{title}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" /></svg></button>} />;
}

/** The small page beside the way back: what is open says its name when pointed at, and first in this menu; then what is done to it, and what else is open. */
function PageMenu({ title, words, about, own, places }: { title: ReactNode; words: string; about: ReactNode; /** The app draws the name itself, and its menu is there (the Browser's address). */ own: boolean; places: readonly MenuEntry[] }) {
  const { name } = useSyncExternalStore(onBar, barNow, barNow);
  return <Menu label={own ? 'Also open' : 'File'} entries={own ? places : [...places, ...name.filter((e) => !e.disabled).map((e, i) => (i === 0 ? { ...e, separated: true } : e))]} head={{ name: title, about }}
    trigger={<button type="button" className="one-page" aria-label={own ? 'Also open' : words ? `File: ${words}` : 'File'} title={words || undefined}><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 2.750h5.250L13.500 6v9.250H5zM10 3v3.250h3.250" /></svg><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5.500 7.500 9 11l3.500-3.500" /></svg></button>} />;
}

export function AppFrame({ toolbar, children, style, data, openRight, mobiusAsked }: FrameProps) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [modeSlot, setModeSlot] = useState<HTMLSpanElement | null>(null);
  const [panels, setPanels] = useState<PanelsOfApp | null>(null);
  const [appMenu, setAppMenu] = useAppMenuHost();
  const one = toolbar.one ?? null;
  // The one-row bar folds its own tools away (OneBar's useFit).
  const dropped = useToolbarFit(one ? null : slot);
  // The ⋯ at the tool row's end holds only the tools that did not fit: the app's own commands are in its Home menu.
  const menu = useMemo<AppMenuState | null>(() => (dropped.length ? { label: 'More', entries: dropped } : null), [dropped]);
  useWindowTitle(typeof toolbar.title === 'string' ? toolbar.title : undefined);

  // ---- Tabs: the app's own (or Home), View, and a contextual tab while something is selected.
  const appKey = toolbar.app ?? 'app';
  const ownName = useHasOwnName(appKey);
  const sideList = useSideListOf(appKey);
  const [own, setOwnTabs] = useState<ToolbarTab[]>([]);
  const [contextual, setContextual] = useState<ContextualTab[]>([]);
  const [choice, setChoice] = useState<TabChoice>(() => ({ chosen: loadTab(appKey), back: null }));
  const shownApp = useRef(appKey);
  useEffect(() => {
    if (shownApp.current === appKey) return;
    shownApp.current = appKey;
    setChoice({ chosen: loadTab(appKey), back: null });
  }, [appKey]);
  const tabs = useMemo(() => allTabs(own, contextual), [own, contextual]);
  const active = one ? ONE : shownTab(tabs, choice.chosen);
  const first = tabs[0]!.id;
  const letters = useMemo(() => tabLetters(tabs), [tabs]);
  const choose = useCallback((id: string) => {
    setChoice({ chosen: id, back: null });
    if (!contextual.some((t) => t.id === id)) saveTab(appKey, id);
  }, [appKey, contextual]);
  // A key that goes to one of the app's own tools (Ctrl+L to the Browser's address) brings its tools back from View,
  // where they are hidden (SHOW_TOOLS).
  const firstNow = useRef('home');
  firstNow.current = tabs[0]!.id;
  const viewingNow = useRef(false);
  useEffect(() => {
    const show = () => { if (viewingNow.current) choose(firstNow.current); };
    window.addEventListener(SHOW_TOOLS, show);
    return () => window.removeEventListener(SHOW_TOOLS, show);
  }, [choose]);
  const [undo, setUndo] = useState<ToolbarUndo | null>(null);
  // Stable, so a contextual tab is not taken away and brought back each time the shown tab changes.
  const setOwn = useCallback((next: ToolbarTab[] | null) => setOwnTabs((now) => (sameTabs(now, next ?? []) ? now : next ?? [])), []);
  const arriveTab = useCallback((tab: ContextualTab) => {
    setContextual((now) => (now.some((t) => t.id === tab.id) ? now : [...now, tab]));
    setChoice((now) => arrive(now, tab.id));
  }, []);
  const leaveTab = useCallback((id: string) => {
    setContextual((now) => now.filter((t) => t.id !== id));
    setChoice((now) => leave(now, id));
  }, []);
  const bar = useMemo<Bar>(() => ({ active, first, setOwn, arrive: arriveTab, leave: leaveTab, setUndo }), [active, first, setOwn, arriveTab, leaveTab]);

  // ---- The bar's own switches: group names, and the tool row hidden (a double-click on a tab).
  const [prefs, setPrefs] = useState<BarPrefs>(loadBar);
  // Changed elsewhere (another window's View, a test choosing the row at the top): read again.
  useEffect(() => { const read = () => setPrefs(loadBar()); window.addEventListener(BAR_CHANGED, read); return () => window.removeEventListener(BAR_CHANGED, read); }, []);
  const setPref = (change: Partial<BarPrefs>) => setPrefs((now) => { const next = { ...now, ...change }; saveBar(next); return next; });

  // ---- Keys: Alt shows the tabs' letters and Alt with a letter chooses a tab; F10 puts the keyboard on the tabs.
  const tablist = useRef<HTMLDivElement>(null);
  const [showLetters, setShowLetters] = useState(false);
  const altKeys = !one && (toolbar.altKeys ?? !isMac());
  const keysNow = useRef({ tabs, choose, altKeys });
  keysNow.current = { tabs, choose, altKeys };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const k = keysNow.current;
      if (e.key === 'F10' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        (tablist.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? document.querySelector<HTMLElement>('.one-tools button'))?.focus();
        return;
      }
      if (!k.altKeys) return;
      if (e.key === 'Alt') { if (!e.ctrlKey && !e.metaKey && !e.shiftKey) setShowLetters(true); return; }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && /^(Key[A-Z]|Digit[0-9])$/.test(e.code)) {
        const id = tabForLetter(k.tabs, e.code.slice(-1));
        if (id) { e.preventDefault(); k.choose(id); setShowLetters(false); }
      }
    };
    const up = (e: KeyboardEvent) => { if (e.key === 'Alt') setShowLetters(false); };
    const away = () => setShowLetters(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', away);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', away); };
  }, []);
  const onTabKey = (e: ReactKeyboardEvent<HTMLButtonElement>, at: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const n = tabs.length;
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (at + (e.key === 'ArrowRight' ? 1 : n - 1)) % n;
    choose(tabs[to]!.id);
    tablist.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };

  // ---- Mobius's suggestion: taken with Ctrl+Enter while it shows.
  const suggestion = toolbar.suggestion ?? null;
  useEffect(() => {
    if (!suggestion) return undefined;
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.defaultPrevented) { e.preventDefault(); suggestion.take(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [suggestion]);

  const trail = typeof toolbar.trail === 'function' ? toolbar.trail(menu) : toolbar.trail;
  // The tool row is away: hidden by the person (double-click a tab), or a page with no tools (Settings).
  const tucked = prefs.collapsed || !!toolbar.plain;
  const viewing = active === VIEW.id;
  viewingNow.current = viewing;
  const press = (command: 'undo' | 'redo') => { const own = command === 'undo' ? undo?.undo : undo?.redo; if (own) own(); else toolbar.edit?.(command); };
  // With no history to undo (nothing open yet), or one behind the Undo command, a field being typed in still has its own.
  const typing = useTyping();
  const canUndo = undo ? undo.canUndo !== false || (!undo.undo && typing) : typing;
  const canRedo = undo ? undo.canRedo !== false || (!undo.redo && typing) : typing;
  const mod = isMac() ? '⌘' : 'Ctrl+';
  // What is open: its folder in grey (outside the heading, so the heading stays the name alone), then its name.
  const title = toolbar.title && <span className="title-name">{toolbar.title}</span>;
  const end = <>
    {/* Not on the View tab: that tab is about the bar itself, and its switches need the row's room. */}
    {suggestion && !viewing && (
      <span className="mobius-suggest" role="group" aria-label="Mobius suggests">
        <button type="button" className="mobius-suggest-take" title={`${suggestion.label} (${mod}Enter)`} onClick={suggestion.take}>{suggestion.label}</button>
        <button type="button" className="mobius-suggest-x" aria-label="Dismiss the suggestion" title="Dismiss" onClick={suggestion.dismiss}>×</button>
      </span>
    )}
    <span ref={setModeSlot} className="bar-mode" />
    {trail}
  </>;

  // The tabs of open work (off unless chosen in View): a row of their own above the title row, the window's top edge,
  // starting with the Go button.
  const workOn = !one && !!toolbar.work && prefs.work && prefs.workAt === 'top';
  // Or a list at the left (a trial): a button at the title row's start shows and hides it, as Mobius's does at the right.
  const workLeft = !!toolbar.work && !toolbar.noSide && prefs.work && (prefs.workAt === 'left' || !!one);
  const workSide = workLeft && prefs.side;
  // Two docks can offer a place at once: opening Settings, the app's dock is still sliding away as Settings' comes. The
  // newest has the list, and a dock going takes back only its own offer.
  const [sideSlots, setSideSlots] = useState<readonly HTMLElement[]>([]);
  const sideSlot = sideSlots.at(-1) ?? null;
  const sideCtx = useMemo(() => ({
    slot: (el: HTMLElement | null) => {
      if (!el) return undefined;
      setSideSlots((was) => [...was, el]);
      return () => setSideSlots((was) => was.filter((x) => x !== el));
    },
  }), []);
  const toggleSide = useCallback(() => setPrefs((now) => { const next = { ...now, side: !now.side }; saveBar(next); return next; }), []);
  useEffect(() => {
    if (!workLeft) return undefined;
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'Comma') { e.preventDefault(); toggleSide(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [workLeft, toggleSide]);
  const appTabs = toolbar.plain ? <>{toolbar.file}</> : <>
            {toolbar.file}
            <div ref={tablist} className="bar-tabs" role="tablist" aria-label="Toolbar">
              {tabs.map((t, i) => {
                const isContextual = contextual.some((c) => c.id === t.id);
                const icon = isContextual ? (contextual.find((c) => c.id === t.id)?.icon as ReactNode) : null;
                return (
                  <Fragment key={t.id}>
                    {isContextual && (i === 0 || !contextual.some((c) => c.id === tabs[i - 1]!.id)) && <span className="bar-tabs-sep" aria-hidden="true" />}
                    <button type="button" role="tab" className="bar-tab" aria-selected={t.id === active} tabIndex={t.id === active ? 0 : -1}
                      data-contextual={isContextual || undefined} data-tab={t.id}
                      title={prefs.collapsed ? `${t.label} (double-click to show the tools)` : undefined}
                      // A click keeps the keyboard where it was (typing in a document, playing notes), as Word's tabs do.
                      onMouseDown={keep}
                      onClick={() => { choose(t.id); if (prefs.collapsed && t.id !== active) setPref({ collapsed: false }); }}
                      onDoubleClick={() => setPref({ collapsed: !prefs.collapsed })}
                      onKeyDown={(e) => onTabKey(e, i)}>
                      {icon}<span className="bar-tab-label">{t.label}</span>
                      {letters.get(t.id) && <span className="bar-tab-key" aria-hidden="true">{letters.get(t.id)}</span>}
                    </button>
                  </Fragment>
                );
              })}
            </div>
  </>;
  // On the one-row bar open work is one icon for each app, with its names a hover away; elsewhere the list of names.
  const openWork = toolbar.work && (one ? <WorkTiles work={toolbar.work} /> : <WorkTabs work={toolbar.work} side />);
  const sideButton = workLeft && (
    <button type="button" className="strip-btn work-side-btn" aria-pressed={prefs.side} aria-label={prefs.side ? 'Hide open work' : 'Show open work'} title={`${prefs.side ? 'Hide' : 'Show'} the list of what is open (${isMac() ? '⌘⇧,' : 'Ctrl+Shift+,'})`} onClick={toggleSide}>
      <svg viewBox="0 0 20 20" aria-hidden="true" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="14" height="12" rx="2" /><path d="M8 4v12M5 7.5h1M5 10h1M5 12.5h1" /></svg>
    </button>
  );
  return (
    <AppMenuProvider value={setAppMenu}>
    <OneBarShellContext.Provider value={one ? { app: appKey, more: appMenu ? [{ label: appMenu.label, entries: appMenu.entries }, ...one.more] : one.more, name: one.name, window: one.window, own: one.panels, panels } : NO_SHELL}>
    <NoSideContext.Provider value={!!one && toolbar.noSide === true}>
    <PanelRegistryContext.Provider value={setPanels}>
    <ToolbarSlot.Provider value={slot}>
    <ModeSlot.Provider value={modeSlot}>
    <BarContext.Provider value={bar}>
    <PanelTabsProvider app={appKey} open={openRight} mobiusAsked={mobiusAsked}>
      <div className="app" style={style} {...data} data-one={one ? '' : undefined} data-strip={(one && ownsTitleBar()) || undefined} data-no-side={toolbar.noSide || undefined} data-work-side={(workSide && !sideSlot) || undefined} data-bar-names={prefs.names || undefined} data-bar-collapsed={(!one && tucked) || undefined} data-bar-plain={toolbar.plain || undefined} data-bar-letters={showLetters || undefined}>
        {/* The title row is the window's title bar: everything not a control in it drags the window. */}
        {workOn && (
          <div className="work-row" data-tauri-drag-region>
            <div className="strip-left" role="group" aria-label="Window">{toolbar.lead}</div>
            <WorkTabs work={toolbar.work!} />
            <WindowButtons />
          </div>
        )}
        {one ? (
          <header className="one-bar" data-tauri-drag-region>
            <div className="one-start" data-tauri-drag-region>
              {toolbar.corner ? toolbar.corner.draw(<PageMenu key={appKey} title={title} words={typeof toolbar.title === 'string' ? toolbar.title : ''} about={toolbar.folder || toolbar.sub ? <>{toolbar.folder ? `In ${toolbar.folder}` : ''}{toolbar.folder && toolbar.sub ? ' · ' : ''}{toolbar.sub}</> : undefined} own={ownName} places={toolbar.corner.places} />) : toolbar.lead}
              {/* An app that draws the name itself (OneBarName) leaves it here for screen readers only. */}
              {ownName ? <h1 className="sr-only">{title}</h1> : <div className="one-name" data-quiet={toolbar.corner ? '' : undefined} data-tauri-drag-region>
                <h1 className="strip-title" data-tauri-drag-region title={typeof toolbar.title === 'string' ? [toolbar.folder, toolbar.title].filter(Boolean).join(' › ') : undefined}>
                  {toolbar.corner ? title : <NameMenu title={title} words={typeof toolbar.title === 'string' ? toolbar.title : ''} />}
                </h1>
                {toolbar.sub && <span className="toolbar-sub" data-tauri-drag-region>{toolbar.sub}</span>}
              </div>}
              {sideList !== null && (
                <button type="button" className="strip-btn work-side-btn" data-list-button="" aria-expanded={sideList === 'open'} aria-label={sideList === 'open' ? 'Hide the list' : 'Show the list'} title={`${sideList === 'open' ? 'Hide' : 'Show'} the list at the left (${isMac() ? '⌘\\' : 'Alt+L'})`} onClick={() => toggleSideList(appKey)}>
                  <svg viewBox="0 0 20 20" aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="14" height="12" rx="2.5" /><path d="M8 4v12" /></svg>
                </button>
              )}
              {sideButton}
            </div>
            <div className="one-place" data-tauri-drag-region>
              {toolbar.history !== false && (
                <div className="one-history" role="group" aria-label="History">
                  <button type="button" className="strip-btn" aria-label="Undo" title={`Undo${undo?.undoLabel ? ` ${undo.undoLabel}` : ''} (${mod}Z)`} disabled={!canUndo} onMouseDown={keep} onClick={() => press('undo')}>{UNDO_ICON}</button>
                  <button type="button" className="strip-btn" aria-label="Redo" title={`Redo (${mod}${isMac() ? '⇧Z' : 'Shift+Z'})`} disabled={!canRedo} onMouseDown={keep} onClick={() => press('redo')}>{REDO_ICON}</button>
                </div>
              )}
              <div ref={setSlot} className="one-slot" data-tauri-drag-region />
            </div>
            <div className="one-end" data-tauri-drag-region>
              <span className="one-act" />
              <div className="one-tray" data-tauri-drag-region>
                {toolbar.working}
                {toolbar.status}
                <span ref={setModeSlot} className="bar-mode" />
                {one.ask}
              </div>
            </div>
            <WindowButtons />
          </header>
        ) : <>
        <div className="title-row" data-tauri-drag-region data-work={workOn || undefined}>
          <div className="title-start" data-tauri-drag-region>
            {!workOn && <div className="strip-left" role="group" aria-label="Window">{toolbar.lead}</div>}
            {sideButton}
            {appTabs}
          </div>
          <div className="toolbar-place" data-tauri-drag-region>
            {title && toolbar.folder && <span className="title-folder">{toolbar.folder}<span className="title-sep" aria-hidden="true">›</span></span>}
            {title && (
              <h1 className="strip-title" data-tauri-drag-region title={typeof toolbar.title === 'string' ? [toolbar.folder, toolbar.title].filter(Boolean).join(' › ') : undefined}>
                {toolbar.titleMenu?.length
                  ? <Menu label="What is open" align="center" entries={toolbar.titleMenu} trigger={<button type="button" className="title-btn">{title}</button>} />
                  : title}
              </h1>
            )}
            {toolbar.sub && <span className="toolbar-sub">{toolbar.sub}</span>}
          </div>
          <div className="title-end" data-tauri-drag-region>
            {toolbar.working}
            {toolbar.status}
            {tucked && <div className="strip-right" role="group" aria-label="Applications">{end}</div>}
            {!workOn && <WindowButtons />}
          </div>
        </div>
        <header className="context-strip" data-titled hidden={tucked || undefined}>
          {toolbar.middle}
          <div ref={setSlot} className="ui-toolbar-slot" data-covered={toolbar.appControls === false || viewing || undefined} data-view={viewing || undefined} />
          {!tucked && <div className="strip-right" role="group" aria-label="Applications">{end}</div>}
        </header>
        </>}
        {/* Undo and Redo, pinned at the start of the tools in every tab. */}
        {slot && !one && toolbar.history !== false && createPortal(
          <div className="ui-toolbar-group bar-pinned" role="group" aria-label="History" data-pinned data-name="History">
            <ToolbarItem priority="keep">
              <button type="button" className="strip-btn" aria-label="Undo" title={`Undo${undo?.undoLabel ? ` ${undo.undoLabel}` : ''} (${mod}Z)`} disabled={!canUndo} onMouseDown={keep} onClick={() => press('undo')}>{UNDO_ICON}</button>
              <button type="button" className="strip-btn" aria-label="Redo" title={`Redo (${mod}${isMac() ? '⇧Z' : 'Shift+Z'})`} disabled={!canRedo} onMouseDown={keep} onClick={() => press('redo')}>{REDO_ICON}</button>
            </ToolbarItem>
          </div>,
          slot,
        )}
        {/* The View tab: the same in every app, the bar's own switches last. */}
        {slot && viewing && createPortal(
          <div className="ui-toolbar-group bar-view" role="group" aria-label="View" data-view data-name="View">
            {toolbar.view?.(panels, appMenu)}
            <div className="bar-view-group" role="group" aria-label="Bar" data-name="Bar" data-priority="keep">
              <button type="button" className="strip-btn bar-text-btn" aria-pressed={prefs.names} title="Show each group's name under its tools" onClick={() => setPref({ names: !prefs.names })}>Group names</button>
              <button type="button" className="strip-btn bar-text-btn" aria-pressed={prefs.collapsed} title="Hide the tools; double-clicking a tab does the same" onClick={() => setPref({ collapsed: !prefs.collapsed })}>Hide tools</button>
            </div>
            {toolbar.work && (
              <div className="bar-view-group" role="group" aria-label="Work tabs" data-name="Work tabs" data-priority="keep">
                <span className="bar-view-label" aria-hidden="true">Tabs</span>
                <button type="button" className="strip-btn bar-text-btn" aria-label="Tabs on top" aria-pressed={prefs.work && prefs.workAt === 'top'} title="A tab for each thing open, in a row above the title" onClick={() => setPref({ work: true, workAt: 'top' })}>Top</button>
                <button type="button" className="strip-btn bar-text-btn" aria-label="Tabs on the left" aria-pressed={prefs.work && prefs.workAt === 'left'} title="A tab for each thing open, in a list at the left that its button shows and hides" onClick={() => setPref({ work: true, workAt: 'left', side: true })}>Left</button>
                <button type="button" className="strip-btn bar-text-btn" aria-label="No tabs" aria-pressed={!prefs.work} title="No tabs for what is open: the title names it" onClick={() => setPref({ work: false })}>Off</button>
              </div>
            )}
          </div>,
          slot,
        )}
        {toolbar.home && !one && <ToolbarControls label="Menu" tab="home" place="menu">{toolbar.home(appMenu)}</ToolbarControls>}
        {/* The list of open work: at the head of the app's left dock when it has one showing (its slot), so the app's own
            list is under it in the same column; in a column of its own otherwise. */}
        {workSide && (sideSlot
          ? createPortal(<aside className="work-side" data-in-dock data-tip-within aria-label="Open work">{openWork}</aside>, sideSlot)
          : <aside className="work-side" data-tip-within aria-label="Open work">{openWork}</aside>)}
        <WorkSideContext.Provider value={workSide ? sideCtx : null}>{children}</WorkSideContext.Provider>
      </div>
    </PanelTabsProvider>
    </BarContext.Provider>
    </ModeSlot.Provider>
    </ToolbarSlot.Provider>
    </PanelRegistryContext.Provider>
    </NoSideContext.Provider>
    </OneBarShellContext.Provider>
    </AppMenuProvider>
  );
}

const sameTabs = (a: readonly ToolbarTab[], b: readonly ToolbarTab[]) =>
  a.length === b.length && a.every((t, i) => t.id === b[i]!.id && t.label === b[i]!.label && t.key === b[i]!.key);

/** An app's own tabs, in place of Home (docs/design/toolbar tab plan). Its `ToolbarControls` say which tab they are on. */
export function useToolbarTabs(tabs: readonly ToolbarTab[]): void {
  const bar = useContext(BarContext);
  const set = bar?.setOwn;
  const key = JSON.stringify(tabs);
  useEffect(() => {
    if (!set) return undefined;
    set(JSON.parse(key) as ToolbarTab[]);
    return () => set(null);
  }, [set, key]);
}

/**
 * A tab that comes while something is selected (a table, a picture): when `when` turns true it appears and is chosen;
 * when it turns false the person goes back to the tab they were on. Its tools are `ToolbarControls` with its `id`.
 */
export function useContextualTab({ id, label, icon, key, when }: { id: string; label: string; icon?: ReactNode; key?: string; when: boolean }): void {
  const bar = useContext(BarContext);
  const arriveTab = bar?.arrive;
  const leaveTab = bar?.leave;
  const tab = useRef<ContextualTab>({ id, label, icon, ...(key ? { key } : {}) });
  tab.current = { id, label, icon, ...(key ? { key } : {}) };
  useEffect(() => {
    if (!when || !arriveTab || !leaveTab) return undefined;
    arriveTab(tab.current);
    return () => leaveTab(id);
  }, [when, id, arriveTab, leaveTab]);
}

/** The app's own Undo and Redo, for the buttons pinned at the tool row's start (and its menus). */
export function useToolbarUndo(undo: ToolbarUndo | null): void {
  const bar = useContext(BarContext);
  const set = bar?.setUndo;
  const latest = useRef(undo);
  latest.current = undo;
  const on = undo !== null;
  // The buttons read the newest handlers through a stable object, so a new closure each draw does not churn the frame.
  const own = undo?.undo !== undefined;
  const stable = useMemo<ToolbarUndo>(() => (own ? {
    undo: () => latest.current?.undo?.(),
    redo: () => latest.current?.redo?.(),
  } : {}), [own]);
  useEffect(() => {
    if (!set || !on) return undefined;
    return () => set(null);
  }, [set, on]);
  const canUndo = undo?.canUndo;
  const canRedo = undo?.canRedo;
  const undoLabel = undo?.undoLabel;
  useEffect(() => {
    if (!set || !on) return;
    set({ ...stable, ...(canUndo !== undefined ? { canUndo } : {}), ...(canRedo !== undefined ? { canRedo } : {}), ...(undoLabel ? { undoLabel } : {}) });
  }, [set, on, stable, canUndo, canRedo, undoLabel]);
}

/** The app's mode, at the tool row's end before Comments (Docs: "Suggesting", only while it is on). */
export function ToolbarMode({ children, act = false }: { children: ReactNode; /** In a place of its own before the rest of the bar's end: the one filled button (`OneBarAct`). */ act?: boolean }) {
  const mode = useContext(ModeSlot);
  const slot = act ? mode?.closest('.one-end')?.querySelector('.one-act') : mode;
  if (!slot) return null;
  return createPortal(children, slot);
}

/**
 * An app's own tools in the tool row, written in the app's own file, on one tab (Home when left out). They show only
 * while the app is on screen and their tab is chosen, and stay mounted while another tab shows. `label` names the group:
 * a small tag on hover, or under every group with View › Group names on.
 */
/**
 * Where a group of tools sits in the tool row (docs/design/guide.md, Toolbars and tabs): "tools" from the left edge in
 * the order the app gives them; "menu", the app's ⋯ commands, after them; "mobius", asking Mobius, then "view", how the
 * work is shown (Plan/3D, Solid/Lit, zoom), at the right end; "end", tools about the whole item (Docs' Find and
 * Share), there too. Groups named Mobius, or Show, Look or Zoom, go there
 * without being told. View groups never fold into the ⋯ menu when the row is short.
 */
export type ToolbarPlace = 'tools' | 'menu' | 'mobius' | 'view' | 'end';
const PLACE_OF: Record<string, ToolbarPlace> = { Mobius: 'mobius', Show: 'view', Look: 'view', Zoom: 'view' };

export function ToolbarControls({ label, children, above, tab = HOME.id, every, place }: { label: string; children: ReactNode; /** Drawn over the app, as Settings is: shown while the app's own tools are covered. */ above?: boolean; /** The tab these tools are on. */ tab?: string; /** On every tab of the app (Music's transport), but not over Settings or View. */ every?: boolean; /** Where in the row the group goes; see ToolbarPlace. */ place?: ToolbarPlace }) {
  const slot = useContext(ToolbarSlot);
  const bar = useContext(BarContext);
  if (!slot) return null;
  const shown = above || !bar || (bar.active === ONE && tab === ONE) || (every && bar.active !== ONE) || tab === bar.active || (tab === HOME.id && bar.active === bar.first);
  const at = place ?? PLACE_OF[label] ?? 'tools';
  return createPortal(<div className="ui-toolbar-group" role="group" aria-label={label} data-name={label} data-tab={tab} data-above={above || undefined} data-place={at === 'tools' ? undefined : at} data-priority={at === 'view' || at === 'menu' || at === 'end' ? 'keep' : undefined} hidden={!shown || undefined}>{children}</div>, slot);
}

/** Menu rows a ToolbarItem gives for itself when it drops into the ⋯ menu, by its element. */
const itemMenus = new WeakMap<Element, () => MenuEntry[]>();

/**
 * One of an app's toolbar controls, with how much it matters when the toolbar is short of room: a "low" one drops into
 * the ⋯ menu before the others, and a "keep" one never drops. `menu` is what it becomes there; without it, a plain
 * button becomes one row that presses it.
 */
export function ToolbarItem({ priority = 'normal', menu, children }: { priority?: ToolbarPriority; menu?: MenuEntry[]; children: ReactNode }) {
  const latest = useRef(menu);
  latest.current = menu;
  const ref = useCallback((el: HTMLDivElement | null) => { if (el) itemMenus.set(el, () => latest.current ?? []); }, []);
  return <div ref={ref} className="ui-toolbar-item" data-priority={priority} data-menu={menu ? '' : undefined}>{children}</div>;
}

/** The menu form of each dropped control: run the newest row, so a row never runs a stale closure. */
const rowsFor = (el: HTMLElement): MenuEntry[] => {
  const given = el.hasAttribute('data-menu') ? itemMenus.get(el)?.() : undefined;
  return menuRowsOf(el, given);
};

const sameRows = (a: MenuEntry[], b: MenuEntry[]) =>
  a.length === b.length && a.every((e, i) => e.label === b[i]!.label && e.keys === b[i]!.keys && e.checked === b[i]!.checked && e.disabled === b[i]!.disabled);

/**
 * Keeps the app's controls inside the toolbar: fits them again whenever the toolbar changes size or the controls
 * change, and returns the rows of those that dropped.
 */
function useToolbarFit(slot: HTMLElement | null): MenuEntry[] {
  const [rows, setRows] = useState<MenuEntry[]>([]);
  useEffect(() => {
    if (!slot || typeof ResizeObserver === 'undefined') return undefined;
    const strip = slot.parentElement ?? slot;
    let timer = 0;
    const fit = () => {
      window.clearTimeout(timer);
      mutations.disconnect();
      const next = fitToolbar(slot).flatMap(rowsFor);
      mutations.observe(strip, WATCH);
      setRows((now) => (sameRows(now, next) ? now : next));
    };
    // A size change fits at once (before it is drawn); a change of the controls (a readout ticking while a song plays)
    // waits a moment, so fitting is not done every frame.
    const later = () => { window.clearTimeout(timer); timer = window.setTimeout(fit, 120); };
    const sizes = new ResizeObserver(fit);
    const mutations = new MutationObserver(later);
    sizes.observe(strip);
    mutations.observe(strip, WATCH);
    // Web fonts change every control's width without resizing the strip, so fit again once they load: a first fit on
    // the wider fallback font would otherwise leave controls in the ⋯ menu.
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    let live = true;
    void fonts?.ready.then(() => { if (live) fit(); });
    fonts?.addEventListener?.('loadingdone', later);
    fit();
    return () => { live = false; window.clearTimeout(timer); sizes.disconnect(); mutations.disconnect(); fonts?.removeEventListener?.('loadingdone', later); };
  }, [slot]);
  return rows;
}

const WATCH: MutationObserverInit = { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-checked', 'disabled', 'hidden', 'class'] };

/** `useToolbarUndo` as an element, for an app whose undo is known only where its tools are drawn. */
export function ToolbarUndoFrom(props: ToolbarUndo): null {
  useToolbarUndo(props);
  return null;
}
