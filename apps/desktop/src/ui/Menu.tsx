import { Menu as Base } from '@base-ui/react/menu';
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { growFrom, morphOut } from '../common/basics/motion';
import { KeyCaps } from './Tooltip';

/**
 * Menus for every app, built on Base UI so keyboard, focus, typeahead, screen readers and keeping inside the window
 * behave the same everywhere. They look like Mobius (ui.css) and move like the rest of it: they grow out of what
 * opened them and go back there when they close.
 */

/** One row of a menu. `icon` is drawn at the left; `keys` is its shortcut, shown at the right. */
export interface MenuEntry {
  label: string;
  run: () => void;
  icon?: ReactNode;
  keys?: string;
  /** Delete and the like: shown in red, and kept last. */
  danger?: boolean;
  disabled?: boolean;
  /** A line before this row. */
  separated?: boolean;
  /** Small gray words over this row, on what it and the ones after it are ("Also open"). */
  heading?: string;
  /** A row that is on or off (a panel shown or hidden): a tick when on. */
  checked?: boolean;
  /** A grey line under the label on what it does ("Add effect" › "Echo: repeats that fade"); makes the row two lines. */
  detail?: string;
}

/**
 * How many menus are open, anywhere: the shell asks so a native web page, which draws above everything, steps aside
 * while one is open (the Panels menu, an app's More menu, a row's context menu).
 */
let openMenus = 0;
const menuListeners = new Set<() => void>();
/** Counts something that opens over the page as a menu does (the names behind an app's icon). */
export const useMenuCounted = (open: boolean): void => useCountedOpen(open);
function useCountedOpen(open: boolean) {
  useEffect(() => {
    if (!open) return;
    openMenus += 1;
    menuListeners.forEach((l) => l());
    return () => { openMenus -= 1; menuListeners.forEach((l) => l()); };
  }, [open]);
}
const subscribeMenus = (l: () => void) => { menuListeners.add(l); return () => { menuListeners.delete(l); }; };
/** Whether any menu is open now. */
export function useAnyMenuOpen(): boolean {
  return useSyncExternalStore(subscribeMenus, () => openMenus > 0, () => false);
}

/**
 * A copy of a closing menu that fades where the menu was, so the menu itself can go at once: the row that was chosen
 * runs straight away and what the person types next reaches where it sends them, not the fading menu.
 */
function fadeCopy(node: HTMLElement | null) {
  if (!node || typeof document === 'undefined') return;
  const box = node.getBoundingClientRect();
  if (!box.width || !box.height) return;
  const copy = node.cloneNode(true) as HTMLElement;
  copy.removeAttribute('id');
  copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  copy.setAttribute('aria-hidden', 'true');
  copy.inert = true;
  Object.assign(copy.style, { position: 'fixed', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: '0', pointerEvents: 'none', zIndex: '2147483000' });
  document.body.appendChild(copy);
  void morphOut(copy, 'left').then(() => copy.remove());
}

/** Whether a menu other than `own` is open by now: it has the focus, and would close if that went elsewhere. */
const anotherOpen = (own: HTMLElement | null) => [...document.querySelectorAll('.ui-menu[data-open]')].some((el) => el !== own && !el.hasAttribute('inert'));

/**
 * Open state for a menu. Escape or a click elsewhere waits for the closing morph before the menu really goes; choosing
 * a row closes it at once (a copy fades in its place), then `onClosed` is called and the row runs.
 */
function useMorphingOpen(initial: boolean, onClosed?: (elsewhere: boolean) => void) {
  const [open, setOpen] = useState(initial);
  const popup = useRef<HTMLElement | null>(null);
  const closing = useRef(false);
  // When a row was chosen, focus is left where that row puts it (a field to rename, a button to confirm); otherwise
  // it goes back to what had it before the menu opened, unless the person went on elsewhere while it was closing.
  const chose = useRef(false);
  const elsewhere = useRef(false);
  const finalFocus = useCallback(() => !chose.current && !elsewhere.current && !anotherOpen(popup.current), []);
  const close = useCallback((after?: () => void) => {
    if (after) {
      if (chose.current) return;
      chose.current = true;
      closing.current = true;
      fadeCopy(popup.current);
      setOpen(false);
      onClosed?.(false);
      after();
      return;
    }
    if (closing.current) return;
    closing.current = true;
    if (popup.current) popup.current.style.pointerEvents = 'none';
    void morphOut(popup.current, 'left').then(() => {
      if (chose.current) return;
      const at = document.activeElement;
      elsewhere.current = Boolean(at && at !== document.body && !popup.current?.contains(at));
      setOpen(false);
      onClosed?.(elsewhere.current);
    });
  }, [onClosed]);
  const show = useCallback(() => { closing.current = false; chose.current = false; elsewhere.current = false; setOpen(true); }, []);
  // The popup mounts inside a portal a moment after the menu opens, so it grows when it arrives.
  const popupRef = useCallback((node: HTMLElement | null) => {
    popup.current = node;
    if (node) growFrom(node, 'left');
  }, []);
  return { open, show, close, popup, popupRef, finalFocus };
}

const TICK = <svg className="ui-menu-icon ui-menu-tick" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" /></svg>;

/** The space at the left for icons and ticks, kept only when some row has one, so a plain command menu has no indent. */
const GAP = <span className="ui-menu-icon" aria-hidden="true" />;

function Rows({ entries, pick }: { entries: readonly MenuEntry[]; pick: (run: () => void) => void }) {
  const gutter = entries.some((e) => e.icon || e.checked !== undefined);
  // A detail describes the row; the row's name stays its label ("Delay"), for screen readers and for tests.
  const base = useId();
  const row = (entry: MenuEntry, i: number) => entry.checked !== undefined ? (
    <Base.CheckboxItem
      key={`${entry.label}-${i}`}
      className="ui-menu-item"
      data-two-line={entry.detail ? true : undefined}
      aria-label={entry.detail ? entry.label : undefined}
      aria-describedby={entry.detail ? `${base}-${i}` : undefined}
      label={entry.label}
      disabled={entry.disabled}
      closeOnClick={false}
      checked={entry.checked}
      data-separated={(entry.separated && i > 0) || undefined}
      onClick={() => pick(entry.run)}
    >
      {entry.checked ? TICK : GAP}
      {/* A choice can carry its own mark after the tick (Projects: each status's mark, as Linear's menu). */}
      {entry.icon}
      {entry.detail ? (
        <span className="ui-choice-text"><span className="ui-menu-label">{entry.label}</span><span className="ui-choice-meaning" id={`${base}-${i}`}>{entry.detail}</span></span>
      ) : <span className="ui-menu-label">{entry.label}</span>}
      {entry.keys && <KeyCaps className="ui-menu-keys" keys={entry.keys} />}
    </Base.CheckboxItem>
  ) : (
    <Base.Item
      key={`${entry.label}-${i}`}
      className="ui-menu-item"
      data-two-line={entry.detail ? true : undefined}
      aria-label={entry.detail ? entry.label : undefined}
      aria-describedby={entry.detail ? `${base}-${i}` : undefined}
      label={entry.label}
      disabled={entry.disabled}
      closeOnClick={false}
      data-danger={entry.danger || undefined}
      data-separated={(entry.separated && i > 0) || undefined}
      onClick={() => pick(entry.run)}
    >
      {entry.icon ?? (gutter && GAP)}
      {entry.detail ? (
        <span className="ui-choice-text"><span className="ui-menu-label">{entry.label}</span><span className="ui-choice-meaning" id={`${base}-${i}`}>{entry.detail}</span></span>
      ) : <span className="ui-menu-label">{entry.label}</span>}
      {entry.keys && <KeyCaps className="ui-menu-keys" keys={entry.keys} />}
    </Base.Item>
  );
  return entries.map((entry, i) => entry.heading ? <Fragment key={`${entry.label}-${i}`}><div className="ui-menu-heading" role="presentation" data-separated={i > 0 || undefined}>{entry.heading}</div>{row({ ...entry, separated: false }, i)}</Fragment> : row(entry, i));
}

/**
 * A menu that opens at a point, such as a row's context menu. It is open while mounted; Escape, a click elsewhere or
 * choosing a row closes it, then `onClose` is called and the chosen row runs.
 */
export function PointMenu({ x, y, label, entries, onClose }: { x: number; y: number; label: string; entries: readonly MenuEntry[]; onClose: (elsewhere: boolean) => void }) {
  const { open, close, popupRef, finalFocus } = useMorphingOpen(true, onClose);
  useCountedOpen(open);
  const anchor = useMemo(() => ({ getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }) }), [x, y]);
  return (
    <Base.Root open={open} modal={false} onOpenChange={(next) => { if (!next) close(); }}>
      <Base.Portal>
        <Base.Positioner className="ui-menu-positioner" anchor={anchor} side="bottom" align="start" collisionPadding={8}>
          <Base.Popup ref={popupRef} finalFocus={finalFocus} className="ui-menu glass" aria-label={label} onContextMenu={(event) => event.preventDefault()}>
            <Rows entries={entries} pick={(run) => close(run)} />
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}

/**
 * Opens the menu of a button that is being pressed while another menu closes. The press may reach the button by itself or
 * not, as the closing menu still covers the window or no longer does, so it is opened only if it is not yet, and the end
 * of the same press doesn't shut it again.
 */
function openInstead(button: HTMLElement) {
  if (button.getAttribute('aria-expanded') === 'true') return;
  button.click();
  const end = (e: MouseEvent) => { off(); if (button.contains(e.target as Node)) { e.stopPropagation(); e.preventDefault(); } };
  const off = () => { document.removeEventListener('click', end, true); document.removeEventListener('pointerdown', off, true); };
  document.addEventListener('click', end, true);
  document.addEventListener('pointerdown', off, true);
}

/**
 * A menu that opens from a button. `trigger` is the button (its own label, icon and class); the menu is named `label`
 * for screen readers and placed below it, or wherever there is room.
 */
export function Menu({ label, entries, head, trigger, side = 'bottom', align = 'start' }: {
  label: string;
  entries: readonly MenuEntry[];
  /** What the menu is about, over its rows: a name and a gray line under it. */
  head?: { name: ReactNode; about?: ReactNode };
  trigger: ReactElement;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
}) {
  const { open, show, close, popup, popupRef, finalFocus } = useMorphingOpen(false);
  useCountedOpen(open);
  const button = useRef<HTMLButtonElement>(null);
  // While a menu is open the rest of the window takes no press but the one that closes it. A press on another menu's
  // button is meant for that menu: it opens at once, as moving along a menu bar does.
  useEffect(() => {
    if (!open) return undefined;
    const pressed = (e: PointerEvent) => {
      if (e.button !== 0 || popup.current?.contains(e.target as Node)) return;
      const next = document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest<HTMLElement>('button[aria-haspopup="menu"]')).find((el) => el !== null);
      if (!next || next === button.current || next.closest('[role="menu"]')) return;
      close();
      window.setTimeout(() => openInstead(next), 0);
    };
    document.addEventListener('pointerdown', pressed, true);
    return () => document.removeEventListener('pointerdown', pressed, true);
  }, [open, close, popup]);
  // A tool folded into the toolbar's ⋯ menu is not drawn, so its own menu opens under the ⋯ it was chosen from.
  const anchor = () => {
    const el = button.current;
    return el && el.getClientRects().length === 0 ? el.closest('.ui-toolbar-slot')?.querySelector('[data-place="menu"] button') ?? el : el;
  };
  return (
    <Base.Root open={open} onOpenChange={(next) => { if (next) show(); else close(); }}>
      <Base.Trigger ref={button} render={trigger} />
      <Base.Portal>
        <Base.Positioner className="ui-menu-positioner" anchor={anchor} side={side} align={align} sideOffset={4} collisionPadding={8}>
          <Base.Popup ref={popupRef} finalFocus={finalFocus} className="ui-menu glass" aria-label={label}>
            {head && <div className="ui-menu-head" role="presentation"><b>{head.name}</b>{head.about && <span>{head.about}</span>}</div>}
            <Rows entries={entries} pick={(run) => close(run)} />
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
