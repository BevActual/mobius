import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { describeCombo } from '@mobius/shared';
import { ToolbarControls, ToolbarMode, useNoSide, useOneBarShell } from './AppFrame';
import { Menu, type MenuEntry } from './Menu';
import { DOCK_KEYS, LIST_KEY, usePanelEntries } from './PanelLayout';
import { hasPlacesToo, sideListOf, useOwnName } from './bar-own';
import { BAR_ICONS } from './bar-icons';
import { useInspector } from './PanelTabs';
import { Popover } from './Popover';
import { barNow, dropBar, foldFrom, onBar, onceEach, setBar, withWindowRow, type ToolList } from './one-bar';

/**
 * The one-row top bar (docs/design/guide.md, The top bar): what is open at the start, then Undo and the tools for the
 * work, and at the end what is for the whole thing (Comments, Ask, Share). Tools are icons alone; a tool's name and keys
 * show when the pointer rests on it. There is no More: what is done to the whole file is under its name, what is for
 * the chosen words stands beside them, and Ctrl+K finds every tool by name.
 *
 * An app fills it with `OneBarTools` and is named in new-look.ts (`NEW_LOOK_APPS`).
 */
/** Its tools' tab: the bar has no tabs, and shows only these. */
export const ONE_BAR = 'one';

export interface BarTool {
  /** What it is called, on its tip and aloud unless `name` says more. */
  label: string;
  name?: string;
  /** Its tip: the name, and its keys in brackets. */
  title?: string;
  icon: ReactNode;
  run?: () => void;
  /** A tool that offers choices opens them under itself instead of running. */
  menu?: readonly MenuEntry[];
  /** Or a small panel of its own under itself (Docs' Style). It is given what closes it. */
  panel?: (close: () => void) => ReactNode;
  /** The app's inspector panel with the same and more, by its id (`PanelTab`): the small panel offers to keep it open at the side, and while it is there the tool puts it away. */
  side?: string;
  /** With no side bar that panel is a card beside the work (Sheets' Style): the tool opens the card itself, and the small panel is for elsewhere. */
  card?: boolean;
  pressed?: boolean;
  disabled?: boolean;
  /** A small number on it: how many wait there. */
  count?: number;
}

/** Ways of working an app switches between (Photo's Adjust, Crop, Retouch): words, because they are places, not tools. */
export interface BarModes { label: string; now: string; items: readonly { id: string; label: string; title?: string }[]; choose: (id: string) => void }

const keep = (e: { preventDefault: () => void }) => e.preventDefault();
const PLUS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>;
const FOLDED = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 4.500 4.500-4.500 4.500M10.500 5.500 15 10l-4.500 4.500" /></svg>;
const SIDE = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="4.5" width="13" height="11" rx="2" /><path d="M12 4.500v11" /></svg>;
const DOWN = <svg viewBox="0 0 12 12" className="one-down" aria-hidden="true"><path d="M3 4.500l3 3 3-3" /></svg>;

/** One icon button of the bar, the same at both its ends. */
export function OneTool({ tool, align = 'start' }: { tool: BarTool; align?: 'start' | 'end' }) {
  const [open, setOpen] = useState(false);
  const beside = useInspector(), noSide = useNoSide(), atSide = tool.side !== undefined && beside.open && beside.active === tool.side;
  if (atSide) return <OneTool align={align} tool={{ label: tool.label, icon: tool.icon, title: `Put ${tool.label} away from the side`, pressed: true, run: () => beside.setOpen(false) }} />;
  if (noSide && tool.card && beside.panels.some((p) => p.id === tool.side)) return <OneTool align={align} tool={{ label: tool.label, icon: tool.icon, title: tool.title ?? tool.label, pressed: false, run: () => beside.show(tool.side!) }} />;
  const opens = tool.menu || tool.panel;
  const button = (
    <button type="button" className="one-tool" aria-label={tool.name ?? tool.label} title={tool.title ?? tool.name ?? tool.label} disabled={tool.disabled}
      {...(tool.pressed === undefined ? {} : { 'aria-pressed': tool.pressed })} onPointerDown={opens ? undefined : keep} onClick={opens ? undefined : tool.run}>
      {tool.icon}{tool.count ? <span className="one-badge" aria-hidden="true">{tool.count > 99 ? '99+' : tool.count}</span> : null}
    </button>
  );
  if (tool.panel) return <Popover label={tool.name ?? tool.label} align={align} trigger={button} open={open} onOpenChange={setOpen}>{tool.panel(() => setOpen(false))}
    {noSide && tool.side !== undefined && beside.panels.some((p) => p.id === tool.side) && <button type="button" className="one-side" onClick={() => { setOpen(false); beside.show(tool.side!); }}>{SIDE}Keep open at the side</button>}
  </Popover>;
  return tool.menu ? <Menu label={tool.name ?? tool.label} align={align} entries={tool.menu} trigger={button} /> : button;
}

/** The app's tools at the bar's end (Comments, Share): what is for the whole thing, in the same icons as the rest. */
export function OneBarEnd({ children, last = false }: { children: ReactNode; /** After Ask: Share. */ last?: boolean }) {
  return <ToolbarMode><span className="one-own" data-last={last || undefined}>{children}</span></ToolbarMode>;
}

/** The one filled button of an app that has one (Slides' Play, Forms' Share), apart from the capsule at the bar's end. With `menu` it opens choices. */
export function OneBarAct({ label, title, icon, disabled, run, menu }: { label: string; title: string; icon?: ReactNode; disabled?: boolean; run?: () => void; menu?: readonly MenuEntry[] }) {
  const button = <button type="button" className="one-pill" data-main title={title} disabled={disabled} onClick={run}>{icon}{label}</button>;
  return <ToolbarMode act>{menu ? <Menu label={label} align="end" entries={menu} trigger={button} /> : button}</ToolbarMode>;
}

/**
 * The open thing's name where the app draws it in a place of its own (the Browser's address): `trigger` opens the menu
 * the name opens elsewhere, and while this is drawn the bar leaves its own name out, for the eye only. Mark what the
 * app's list should open under with `data-list-from`.
 */
export function OneBarName({ app, trigger }: { app: string; trigger: ReactElement }) {
  useOwnName(app);
  const { name } = useSyncExternalStore(onBar, barNow, barNow);
  return name.length > 0 ? <Menu label="File" entries={name} trigger={trigger} /> : trigger;
}

/** A folded tool as rows of the » menu: a tool with choices gives its choices. */
const folded = (t: BarTool): MenuEntry[] => t.menu
  ? t.menu.map((e, i) => ({ ...e, separated: i === 0 || e.separated === true }))
  : [{ label: t.name ?? t.label, icon: t.icon, run: t.run ?? (() => undefined), ...(t.disabled ? { disabled: true } : {}), ...(t.pressed === undefined ? {} : { checked: t.pressed }) }];

const onMac = () => typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
/** A panel's own key as this computer writes it. */
const describeKeys = (keys: string) => describeCombo(keys, onMac() ? 'darwin' : 'win32');
/** The key of the app's list as it is shown: ⌘\\ on a Mac, Alt+L elsewhere. */
const listKey = () => (onMac() ? DOCK_KEYS.left.replace('mod+', '⌘') : LIST_KEY.replace(/^a|l$/g, (c) => c.toUpperCase()));
/** The least room a field in the bar has (`.one-bar-field`: Sheets' cell and what is in it), before tools fold for it; `data-least` says another. */
const leastOf = (field: HTMLElement | null) => (field ? Number(field.dataset.least) || 260 : 0);
/** About how wide the ways of working are as one button. */
const MODE_NOW = 110;

/**
 * How many of the foldable tools fit: past that they stand behind a » at the row's end, as in every Mac window, so no
 * tool is lost when the window is small.
 */
function useFit(count: number, tools: string) {
  // Held in state: the tools are drawn into the bar a moment after this first runs.
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [fits, setFits] = useState(count);
  const [tight, setTight] = useState(false);
  const wide = useRef(0);
  useLayoutEffect(() => {
    const place = el?.closest<HTMLElement>('.one-place');
    if (!el || !place) return undefined;
    const fit = () => {
      const room = place.getBoundingClientRect().right - el.getBoundingClientRect().left - leastOf(place.querySelector<HTMLElement>('.one-bar-field'));
      // Measured with everything showing: taken out of the row's flow for a moment, before anything is painted.
      el.setAttribute('data-measuring', '');
      const all = [...el.querySelectorAll<HTMLElement>('[data-folds] > *')];
      const of = (n: HTMLElement) => n.getBoundingClientRect().width;
      const modes = el.querySelector<HTMLElement>('.one-modes'), one = el.querySelector<HTMLElement>('.one-mode-now');
      const own = all.map(of);
      if (modes) wide.current = of(modes);
      // What is not a foldable tool, with the ways of working at their full width.
      const rest = el.getBoundingClientRect().width - own.reduce((sum, n) => sum + n, 0) + (one ? wide.current - of(one) : 0);
      el.removeAttribute('data-measuring');
      // Ways of working fold into one button first, before any tool goes.
      const small = Boolean(modes || one) && rest + own.reduce((sum, n) => sum + n, 0) > room;
      setTight(small);
      setFits(foldFrom(own, room - rest + (small ? Math.max(0, wide.current - MODE_NOW) : 0), 40));
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const sizes = new ResizeObserver(fit);
    sizes.observe(place);
    const slot = place.querySelector('.one-slot');
    if (slot) sizes.observe(slot);
    return () => sizes.disconnect();
  }, [el, tools]);
  return { ref: setEl, fits, tight };
}

const NONE: readonly BarTool[] = [];
const NO_ADD: readonly MenuEntry[] = [];
const NO_NAME: readonly MenuEntry[] = [];

/**
 * The app's tools in the one-row bar: `add` is Add's menu, `fixed` the tools that are always there, `groups` those that
 * come with what is open or chosen, `tools` every tool there is (for Ctrl+K), `name` what the file's name offers.
 * Drawn only while `app` is the one on screen, so a piece of an app shown beside another never brings a second bar.
 */
export function OneBarTools(props: OneBarProps) {
  return useOneBarShell().app === props.app ? <Tools {...props} /> : null;
}
export interface OneBarProps {
  app: string;
  /** The shell's own, with no tools: counts only while the app draws none (no account yet, nothing open, a page that failed). */
  bare?: boolean;
  add?: readonly MenuEntry[];
  /** Where an app makes only one kind of thing, that tool stands in Add's place (Mail's Write). Ctrl+N presses it. */
  first?: BarTool;
  /** A few words before the tools: how many are chosen. */
  note?: string;
  /** Ways of working to switch between, in studio apps; the tools after them are the shown one's. */
  modes?: BarModes;
  /** Tools that stay put whatever is chosen and never fold away. */
  fixed?: readonly BarTool[];
  groups?: readonly (readonly BarTool[])[];
  name?: readonly MenuEntry[];
  /** Rows of the shell's and panels that the bar already has elsewhere, by name (what the Browser's Share holds, Code's Terminal). */
  omit?: readonly string[];
  tools?: readonly ToolList[];
}
const NO_GROUPS: readonly (readonly BarTool[])[] = [];
const NO_TOOLS: readonly ToolList[] = [];
const NO_OMIT: readonly string[] = [];

function Tools({ app, bare = false, add = NO_ADD, first, note, modes, fixed = NONE, groups = NO_GROUPS, name = NO_NAME, omit = NO_OMIT, tools = NO_TOOLS }: OneBarProps) {
  const shell = useOneBarShell();
  const shown = groups.filter((g) => g.length > 0);
  const flat = shown.flat();
  const { ref, fits, tight } = useFit(flat.length, `${note ?? ''}|${modes?.now ?? ''}|${shown.map((g) => g.map((t) => t.label).join()).join('|')}`);
  // The panels an app has beside its work: shown and hidden from its file's name.
  // A list that opens over the page is not one of them: it is the name's first row.
  const lists = (shell.panels?.panels ?? []).filter((p) => p.over);
  const panels = usePanelEntries({ app: shell.panels ? { ...shell.panels, panels: shell.panels.panels.filter((p) => !p.over) } : null, shell: [...shell.own], describeKeys });
  // Told on every drawing, so what a row does is always what it does now.
  const id = useRef(Symbol('bar')).current;
  useEffect(() => {
    // The app's own first, then what the shell knows about the whole file that the app did not list (Save as template,
    // Open a Word file…), without its New rows: those are Add's (New from a template stays).
    const named = new Set(name.map((e) => e.label));
    const rest = name.length ? shell.name.filter((e) => !named.has(e.label) && !omit.includes(e.label) && !/^New (?!from )/.test(e.label)) : [];
    const file = withWindowRow(name.length ? [...name, ...rest.map((e, i) => ({ ...e, separated: i === 0 || e.separated === true }))] : shell.name, shell.window);
    const own: ToolList[] = [...(add.length ? [{ label: 'Add', entries: add }] : []), ...(file.length ? [{ label: 'File', entries: file }] : []), ...tools];
    const listed = new Set(file.map((e) => e.label));
    // In Settings the panels are those of the app underneath, out of sight until it closes.
    const show = panels.length > 1 && app !== 'settings' ? panels.filter((e) => !listed.has(e.label) && !omit.includes(e.label)).map((e, i) => ({ ...e, separated: i === 0 })) : [];
    const open = app === 'settings' ? [] : lists.map((p, i): MenuEntry => ({ label: `${p.name}…`, icon: BAR_ICONS.folder, ...(p.keys ? { keys: describeKeys(p.keys) } : i !== 0 ? {} : sideListOf(app) === null ? { keys: listKey() } : hasPlacesToo(app) && !onMac() ? { keys: describeKeys(DOCK_KEYS.left) } : {}), run: () => shell.panels!.toggle(p.id) }));
    const rows = [...file, ...show].map((e, i) => (i === 0 && open.length ? { ...e, separated: true } : e));
    setBar(id, { app, name: [...open, ...rows], tools: onceEach(open.length ? [{ label: 'File', entries: open }, ...own] : own, [...(show.length ? [{ label: 'Panels', entries: show }] : []), ...shell.more]) }, bare);
  });
  useEffect(() => () => dropBar(id), [id]);
  let at = 0;
  // With nothing between them, the first tool and those that stay put are one group (Notes' New note and Search).
  const joined = first && add.length === 0 ? fixed : NONE;
  return (
    <ToolbarControls label="Tools" tab={ONE_BAR}>
      <div ref={ref} className="one-tools" data-tauri-drag-region data-bare={bare || undefined} role="toolbar" aria-label="Tools">
        {note && <span className="one-note" role="status">{note}</span>}
        {first && <div className="one-group" data-new><OneTool tool={first} />{joined.map((t) => <OneTool key={t.label} tool={t} />)}</div>}
        {add.length > 0 && <div className="one-group"><OneTool tool={{ label: 'Add', icon: PLUS, menu: add }} /></div>}
        {!joined.length && fixed.length > 0 && <div className="one-group">{fixed.map((t) => <OneTool key={t.label} tool={t} />)}</div>}
        {modes && (tight
          ? <Menu label={modes.label} entries={modes.items.map((m) => ({ label: m.label, checked: m.id === modes.now, run: () => modes.choose(m.id) }))} trigger={<button type="button" className="one-mode-now" aria-label={`${modes.label}: ${modes.items.find((m) => m.id === modes.now)?.label ?? ''}`}>{modes.items.find((m) => m.id === modes.now)?.label}{DOWN}</button>} />
          : <div className="one-modes" role="radiogroup" aria-label={modes.label}>{modes.items.map((m) => <button key={m.id} type="button" role="radio" aria-checked={m.id === modes.now} title={m.title} onPointerDown={keep} onClick={() => modes.choose(m.id)}>{m.label}</button>)}</div>)}
        {shown.map((g, i) => {
          const from = at; at += g.length;
          return <div key={i} className="one-group" data-folds data-gone={from >= fits || undefined}>{g.map((t, n) => <span key={t.label} className="one-item" data-gone={from + n >= fits || undefined}><OneTool tool={t} /></span>)}</div>;
        })}
        {fits < flat.length && <div className="one-group one-over"><OneTool tool={{ label: 'More tools', title: 'The tools that did not fit', icon: FOLDED, menu: flat.slice(fits).flatMap(folded) }} /></div>}
      </div>
    </ToolbarControls>
  );
}
