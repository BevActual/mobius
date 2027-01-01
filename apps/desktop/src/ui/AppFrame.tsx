import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { PanelRegistryContext, type PanelsOfApp, type ShellPanel } from './PanelLayout';
import { PanelTabsProvider } from './PanelTabs';
import { AppMenuProvider, useAppMenuHost } from './AppMenu';
import { createPortal } from 'react-dom';
import { Menu, type MenuEntry } from './Menu';
import { WindowButtons, ownsTitleBar, useWindowTitle } from './WindowButtons';
import { toggleSideList, useHasOwnName, useSideListOf } from './bar-own';
import { barNow, onBar, type ToolList } from './one-bar';

/**
 * The frame every app sits in (docs/design/guide.md, The top bar): one row at the top, the content, and Mobius at the
 * right edge. The row starts with the way back to the Desk and the app icon, whose menu names what is open; the app's
 * own tools are in its middle, and Ask at its end.
 *
 * The shell owns the frame; an app fills it from its own files: `OneBarTools` (its tools), `useToolbarUndo`, and
 * `PanelLayout` (its panels, in its own docks).
 */
export interface ToolbarParts {
  /** Which app is open. */
  app?: string;
  /** The app whose list stands at the left, where the open one is a part of another (Reader has the Browser's tabs). */
  listApp?: string;
  /** The corner every app has (docs/design/apps-and-the-desk.md): the way back, drawn around the app's icon it is given, and what else is open, which that icon's menu lists under the name. */
  corner: { icon: ReactNode; places: readonly MenuEntry[]; draw: (page: ReactNode) => ReactNode };
  /** What is open ("Quarterly review"), never the app's name alone unless nothing is open. */
  title?: ReactNode;
  /** The folder what is open lives in ("Work"): shown before the title, "Work › Quarterly review". */
  folder?: string;
  /** One grey line after the title: how many unread, the save state. */
  sub?: ReactNode;
  /** Mobius at work somewhere other than what is open: a line at the title row's end ("Mobius · drafting in Mail"). */
  working?: ReactNode;
  /** Status that stands on its own at the title row's end (the core's state, an update). */
  status?: ReactNode;
  /** Undo and Redo, at the start of the tools, for an app that gives none of its own (`useToolbarUndo`). */
  edit?: (command: 'undo' | 'redo') => void;
  /** False: no Undo and Redo. The Browser's Back and Forward are its history; a second pair of
   * arrows beside them read as the same thing twice (Andrew, 15 December 2026). Ctrl+Z still undoes in a field. */
  history?: boolean;
  /** What the shell gives the bar: `ask` is the Ask button, `more` the shell's own tools, which Ctrl+K finds. */
  one: { ask?: ReactNode; more: readonly ToolList[]; /** The app's own menu, where the app gives its name none. */ name: readonly MenuEntry[]; /** Takes what is open out into its own window, or back. */ window?: MenuEntry | undefined; panels: readonly ShellPanel[] };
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
  setUndo: (undo: ToolbarUndo | null) => void;
}

const ToolbarSlot = createContext<HTMLElement | null>(null);
const ModeSlot = createContext<HTMLElement | null>(null);
const BarContext = createContext<Bar | null>(null);
/** What the shell adds to the one-row bar's own: its tools, its panels (Mobius) and the open app's. */
interface OneBarShell { app: string; more: readonly ToolList[]; name: readonly MenuEntry[]; window?: MenuEntry | undefined; own: readonly ShellPanel[]; panels: PanelsOfApp | null }
const NO_SHELL: OneBarShell = { app: '', more: [], name: [], own: [], panels: null };
const OneBarShellContext = createContext<OneBarShell>(NO_SHELL);
export const useOneBarShell = (): OneBarShell => useContext(OneBarShellContext);
/** Where an app's list is, for a line that sends someone to it: "Choose one on the left", or under the name. */
export const useListPlace = (): string => {
  const mac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
  return `under the name at the top left (${mac ? '⌘' : 'Ctrl+'}\\)`;
};

const UNDO_ICON = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 6 4 9.5 7.5 13M4.5 9.5H12a4 4 0 0 1 0 8h-2" /></svg>;
const REDO_ICON = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 6 16 9.5 12.5 13M15.5 9.5H8a4 4 0 0 0 0 8h2" /></svg>;
const keep = (e: { preventDefault: () => void }) => e.preventDefault();
const isMac = () => typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);

/** The app's own icon beside the way back, so one look says where this is: what is open says its name when pointed at, and first in this menu; then what is done to it, and what else is open. */
function PageMenu({ icon, title, words, about, own, places }: { icon: ReactNode; title: ReactNode; words: string; about: ReactNode; /** The app draws the name itself, and its menu is there (the Browser's address). */ own: boolean; places: readonly MenuEntry[] }) {
  const { name } = useSyncExternalStore(onBar, barNow, barNow);
  return <Menu label={own ? 'Also open' : 'File'} entries={own ? places : [...places, ...name.filter((e) => !e.disabled).map((e, i) => (i === 0 ? { ...e, separated: true } : e))]} head={{ name: title, about }}
    trigger={<button type="button" className="one-page" aria-label={own ? 'Also open' : words ? `File: ${words}` : 'File'} title={words || undefined}>{icon}<svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5.500 7.500 9 11l3.500-3.500" /></svg></button>} />;
}

export function AppFrame({ toolbar, children, style, data, openRight, mobiusAsked }: FrameProps) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [modeSlot, setModeSlot] = useState<HTMLSpanElement | null>(null);
  const [panels, setPanels] = useState<PanelsOfApp | null>(null);
  const [appMenu, setAppMenu] = useAppMenuHost();
  const { one } = toolbar;
  useWindowTitle(typeof toolbar.title === 'string' ? toolbar.title : undefined);

  const appKey = toolbar.app ?? 'app';
  const ownName = useHasOwnName(appKey);
  const sideList = useSideListOf(toolbar.listApp ?? appKey);
  const [undo, setUndo] = useState<ToolbarUndo | null>(null);
  const bar = useMemo<Bar>(() => ({ setUndo }), []);

  // F10 puts the keyboard on the bar's tools.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key !== 'F10' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      document.querySelector<HTMLElement>('.one-tools button')?.focus();
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, []);

  const press = (command: 'undo' | 'redo') => { const own = command === 'undo' ? undo?.undo : undo?.redo; if (own) own(); else toolbar.edit?.(command); };
  // With no history to undo (nothing open yet), or one behind the Undo command, a field being typed in still has its own.
  const typing = useTyping();
  const canUndo = undo ? undo.canUndo !== false || (!undo.undo && typing) : typing;
  const canRedo = undo ? undo.canRedo !== false || (!undo.redo && typing) : typing;
  const mod = isMac() ? '⌘' : 'Ctrl+';
  // What is open: its folder in grey (outside the heading, so the heading stays the name alone), then its name.
  const title = toolbar.title && <span className="title-name">{toolbar.title}</span>;
  return (
    <AppMenuProvider value={setAppMenu}>
    <OneBarShellContext.Provider value={{ app: appKey, more: appMenu ? [{ label: appMenu.label, entries: appMenu.entries }, ...one.more] : one.more, name: one.name, window: one.window, own: one.panels, panels }}>
    <PanelRegistryContext.Provider value={setPanels}>
    <ToolbarSlot.Provider value={slot}>
    <ModeSlot.Provider value={modeSlot}>
    <BarContext.Provider value={bar}>
    <PanelTabsProvider app={appKey} open={openRight} mobiusAsked={mobiusAsked}>
      <div className="app" style={style} {...data} data-one="" data-no-side="" data-strip={ownsTitleBar() || undefined}>
        {/* The bar is the window's title bar: everything not a control in it drags the window. */}
        <header className="one-bar" data-tauri-drag-region>
          <div className="one-start" data-tauri-drag-region>
            {toolbar.corner.draw(<PageMenu key={appKey} icon={toolbar.corner.icon} title={title} words={typeof toolbar.title === 'string' ? toolbar.title : ''} about={toolbar.folder || toolbar.sub ? <>{toolbar.folder ? `In ${toolbar.folder}` : ''}{toolbar.folder && toolbar.sub ? ' · ' : ''}{toolbar.sub}</> : undefined} own={ownName} places={toolbar.corner.places} />)}
            {/* An app that draws the name itself (OneBarName) leaves it here for screen readers only. */}
            {ownName ? <h1 className="sr-only">{title}</h1> : <div className="one-name" data-quiet="" data-tauri-drag-region>
              <h1 className="strip-title" data-tauri-drag-region title={typeof toolbar.title === 'string' ? [toolbar.folder, toolbar.title].filter(Boolean).join(' › ') : undefined}>
                {title}
              </h1>
              {toolbar.sub && <span className="toolbar-sub" data-tauri-drag-region>{toolbar.sub}</span>}
            </div>}
            {sideList !== null && (
              <button type="button" className="strip-btn side-list-btn" data-list-button="" aria-expanded={sideList === 'open'} aria-label={sideList === 'open' ? 'Hide the list' : 'Show the list'} title={`${sideList === 'open' ? 'Hide' : 'Show'} the list at the left (${isMac() ? '⌘\\' : 'Alt+L'})`} onClick={() => toggleSideList(toolbar.listApp ?? appKey)}>
                <svg viewBox="0 0 20 20" aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="14" height="12" rx="2.5" /><path d="M8 4v12" /></svg>
              </button>
            )}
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
        {children}
      </div>
    </PanelTabsProvider>
    </BarContext.Provider>
    </ModeSlot.Provider>
    </ToolbarSlot.Provider>
    </PanelRegistryContext.Provider>
    </OneBarShellContext.Provider>
    </AppMenuProvider>
  );
}

/** The app's own Undo and Redo, for the bar's buttons (and its menus). */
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

/** Something of the app's own at the bar's end, before Ask (`OneBarEnd`). */
export function ToolbarMode({ children, act = false }: { children: ReactNode; /** In a place of its own before the rest of the bar's end: the one filled button (`OneBarAct`). */ act?: boolean }) {
  const mode = useContext(ModeSlot);
  const slot = act ? mode?.closest('.one-end')?.querySelector('.one-act') : mode;
  if (!slot) return null;
  return createPortal(children, slot);
}

/** Something of the app's own in the bar's middle, beside its tools: a field, or how the work is shown. `label` names the group. */
export function ToolbarControls({ label, children }: { label: string; children: ReactNode }) {
  const slot = useContext(ToolbarSlot);
  return slot && createPortal(<div className="ui-toolbar-group" role="group" aria-label={label} data-name={label} data-tauri-drag-region="">{children}</div>, slot);
}

/** `useToolbarUndo` as an element, for an app whose undo is known only where its tools are drawn. */
export function ToolbarUndoFrom(props: ToolbarUndo): null {
  useToolbarUndo(props);
  return null;
}
