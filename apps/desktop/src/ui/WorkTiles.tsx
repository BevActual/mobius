import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import type { WorkTabsSpec } from './AppFrame';
import { BAR_ICONS } from './bar-icons';
import { PointMenu, useMenuCounted } from './Menu';
import { WorkHead, WorkSpaceRest, spaceOf, tabEntries } from './work-menus';
import { tileGoes, tileMoves, tileName, tilesInRow, tilesOf, type WorkTile } from './work-tiles';

/**
 * Open work at the left, on the one-row bar (docs/design/guide.md, Open work): one icon for each app with something
 * open, with a count when that is more than one. A click goes to the app where it was left; resting the pointer on an
 * icon, or a click on the app already showing, lists what it has open by name. The icons keep to one row: the count at its
 * end lists the rest, so the app's own list below never moves. An icon is dragged to its place among the
 * others, or moved with Alt and the arrows.
 */
const OPEN_MS = 320;
const CLOSE_MS = 220;
/** From one icon to the next with a list open: long enough to cross an icon on the way down to the list. */
const NEXT_MS = 160;
/** One icon and the gap after it (new-look.css). */
const PLACE = 36;
/** The list of what did not fit on the row. */
const MORE = '+';

export function WorkTiles({ work }: { work: WorkTabsSpec }) {
  const space = spaceOf(work);
  const tabs = space ? work.tabs.filter((t) => !t.apart) : work.tabs;
  const tiles = tilesOf(tabs);
  const last = useRef(new Map<string, string>());
  const active = tabs.find((t) => t.id === work.active);
  useEffect(() => { if (active) last.current.set(active.app ?? active.label, active.id); }, [active]);

  const [list, setList] = useState<{ app: string; x: number; y: number; keys: boolean } | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const row = useRef<HTMLDivElement>(null);
  const soon = (run: () => void, ms: number) => { window.clearTimeout(timer.current); timer.current = window.setTimeout(run, ms); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const open = (app: string, from: HTMLElement, keys: boolean) => {
    window.clearTimeout(timer.current);
    const r = from.getBoundingClientRect(), edge = row.current?.getBoundingClientRect();
    // Under the last row of icons, so the list never stands over one of them.
    setList({ app, x: edge?.left ?? r.left, y: (edge?.bottom ?? r.bottom) + 2, keys });
  };
  const [places, setPlaces] = useState(6);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const fit = () => { const s = getComputedStyle(el); setPlaces(Math.max(2, Math.floor((el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) + 2) / PLACE))); };
    fit();
    const seen = new ResizeObserver(fit);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const { shown: icons, rest } = tilesInRow(tiles, places, work.active);
  const shown = !list ? null : list.app === MORE ? (rest.length ? { app: MORE, tabs: rest.flatMap((t) => t.tabs) } : null) : tiles.find((t) => t.app === list.app) ?? null;
  useMenuCounted(shown !== null);

  const move = (app: string, to: number) => { for (const m of tileMoves(work.tabs, tiles, app, to)) work.move(m.id, m.to); };
  // The window hears the drag, with the order as it is now: a pointer leaves a small icon within a few pixels.
  const now = useRef({ tiles, icons, move });
  now.current = { tiles, icons, move };
  const [dragging, setDragging] = useState<string | null>(null);
  const dragged = useRef(false);
  const letGo = useRef<(() => void) | null>(null);
  useEffect(() => () => letGo.current?.(), []);
  const hold = (app: string, e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    letGo.current?.();
    dragged.current = false;
    const from = { x: e.clientX, y: e.clientY };
    const pull = (ev: PointerEvent) => {
      if (!dragged.current) {
        if (Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 6) return;
        dragged.current = true;
        window.clearTimeout(timer.current);
        setList(null);
        setDragging(app);
      }
      const over = [...(row.current?.querySelectorAll('[role="tab"]') ?? [])].findIndex((el) => { const r = el.getBoundingClientRect(); return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom; });
      const { tiles, icons, move } = now.current;
      const at = icons[over];
      if (at && at.app !== app) move(app, tiles.indexOf(at));
    };
    const done = () => {
      window.removeEventListener('pointermove', pull);
      window.removeEventListener('pointerup', done);
      window.removeEventListener('pointercancel', done);
      letGo.current = null;
      setDragging(null);
      // The click that ends a drag does not choose the app; one let go elsewhere brings no click to swallow.
      window.setTimeout(() => { dragged.current = false; }, 0);
    };
    letGo.current = done;
    window.addEventListener('pointermove', pull);
    window.addEventListener('pointerup', done);
    window.addEventListener('pointercancel', done);
  };

  const onKey = (e: ReactKeyboardEvent<HTMLButtonElement>, at: number, tile: WorkTile) => {
    if (e.altKey) { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); move(tile.app, tiles.indexOf(tile) + (e.key === 'ArrowRight' ? 1 : -1)); } return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); open(tile.app, e.currentTarget, true); return; }
    if (e.key === 'Delete') { e.preventDefault(); work.close(tileGoes(tile, work.active, last.current.get(tile.app)).id); return; }
    const to = e.key === 'ArrowRight' ? (at + 1) % icons.length : e.key === 'ArrowLeft' ? (at + icons.length - 1) % icons.length : e.key === 'Home' ? 0 : e.key === 'End' ? icons.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    row.current?.querySelectorAll<HTMLElement>('[role="tab"]')[to]?.focus();
  };
  const menuTab = menu ? tabs.find((t) => t.id === menu.id) : undefined;
  const menuTile = menuTab ? tiles.findIndex((t) => t.tabs.includes(menuTab)) : -1;
  return (
    <div className="work-tiles">
      <WorkHead work={work} quiet>
          <button type="button" className="work-tile work-tile-add" aria-label="New tab" title="New tab: Home, where anything is opened from" onClick={work.add}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.500v11M4.500 10h11" /></svg></button>
          {work.list && <button type="button" className="work-tile work-tile-add" aria-label={work.list.label} title={`${work.list.label}: this app’s own list`} onClick={work.list.show}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M4 10h12M4 14h8" /></svg></button>}
      </WorkHead>
      <div ref={row} className="work-tiles-row">
        <div role="tablist" aria-label="Open work" className="work-tiles-list">
          {icons.map((tile, i) => {
            const goes = tileGoes(tile, work.active, last.current.get(tile.app));
            const showing = goes.id === work.active;
            const mark = tile.tabs.some((t) => t.mark === 'working') ? 'working' : tile.tabs.some((t) => t.mark === 'waiting') ? 'waiting' : undefined;
            return (
              <button key={tile.app} type="button" role="tab" className="work-tile" aria-selected={showing} aria-label={tileName(tile)} aria-keyshortcuts="ArrowDown Alt+ArrowLeft Alt+ArrowRight" data-dragging={dragging === tile.app || undefined} tabIndex={showing || (!active && i === 0) ? 0 : -1} data-mark={mark}
                onPointerEnter={(e) => { const el = e.currentTarget; if (e.pointerType !== 'touch' && !dragging) soon(() => open(tile.app, el, false), list ? NEXT_MS : OPEN_MS); }}
                onPointerDown={(e) => hold(tile.app, e)}
                onPointerLeave={() => soon(() => setList(null), CLOSE_MS)}
                onClick={(e) => { if (dragged.current) return; if (showing && tile.tabs.length > 1) open(tile.app, e.currentTarget, false); else { window.clearTimeout(timer.current); setList(null); work.choose(goes.id); } }}
                onAuxClick={(e) => { if (e.button === 1 && tile.tabs.length === 1) { e.preventDefault(); work.close(goes.id); } }}
                onContextMenu={(e) => { e.preventDefault(); window.clearTimeout(timer.current); setList(null); setMenu({ id: goes.id, x: e.clientX, y: e.clientY }); }}
                onKeyDown={(e) => onKey(e, i, tile)}>
                {goes.tile ?? goes.icon}
                {tile.tabs.every((t) => t.away) && <span className="work-tile-away" aria-hidden="true"><WindowMark /></span>}
                {tile.tabs.length > 1 && <span className="work-tile-count" aria-hidden="true">{tile.tabs.length}</span>}
              </button>
            );
          })}
        </div>
        {rest.length > 0 && (
          <button type="button" className="work-more" aria-haspopup="menu" aria-expanded={list?.app === MORE} aria-label={`${rest.length} more open: ${rest.map((t) => t.app).join(', ')}`} title={rest.map((t) => t.app).join(', ')}
            data-mark={rest.some((t) => t.tabs.some((x) => x.mark === 'waiting')) ? 'waiting' : rest.some((t) => t.tabs.some((x) => x.mark === 'working')) ? 'working' : undefined}
            onClick={(e) => { if (list?.app === MORE) setList(null); else open(MORE, e.currentTarget, e.detail === 0); }}>+{rest.length}</button>
        )}
      </div>
      <WorkSpaceRest work={work} />
      {list && shown && <Names tile={shown} at={list} work={work} onClose={(back) => { window.clearTimeout(timer.current); setList(null); if (back) (list.app === MORE ? row.current?.querySelector<HTMLElement>('.work-more') : row.current?.querySelectorAll<HTMLElement>('[role="tab"]')[icons.findIndex((t) => t.app === list.app)])?.focus(); }}
        onStay={() => window.clearTimeout(timer.current)} onLeave={() => soon(() => setList(null), CLOSE_MS)} onMenu={(id, x, y) => { setList(null); setMenu({ id, x, y }); }} />}
      {menu && menuTab && <PointMenu x={menu.x} y={menu.y} label={`Tab ${menuTab.label}`} onClose={() => setMenu(null)} entries={tabEntries(work, menuTab, true, menuTile < 0 ? undefined : { at: menuTile, first: 0, last: tiles.length - 1, count: tiles.length, move: (to) => move(tiles[menuTile]!.app, to), right: false })} />}
    </div>
  );
}

/** A document in a window of its own, as the menu that took it there draws it. */
const WindowMark = () => BAR_ICONS.ownWindow;

/** What an app has open, by name, under its icon: a click goes there, × closes it, and the right button has the rest. */
function Names({ tile, at, work, onClose, onStay, onLeave, onMenu }: {
  tile: WorkTile; at: { x: number; y: number; keys: boolean }; work: WorkTabsSpec;
  onClose: (back: boolean) => void; onStay: () => void; onLeave: () => void; onMenu: (id: string, x: number, y: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => { if (at.keys) box.current?.querySelector<HTMLElement>('[aria-checked="true"], [role="menuitemradio"]')?.focus(); }, [at.keys]);
  useEffect(() => {
    const press = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node) && !(e.target as Element).closest('.work-tile, .work-more')) close.current(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(box.current?.contains(document.activeElement) ?? false); } };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', press, true); window.removeEventListener('keydown', key, true); };
  }, []);
  const move = useCallback((e: ReactKeyboardEvent, id: string) => {
    if (e.key === 'Delete') { e.preventDefault(); work.close(id); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const from = rows.indexOf(e.currentTarget as HTMLElement);
    if (from === 0 && e.key === 'ArrowUp') { close.current(true); return; }
    rows[Math.min(rows.length - 1, from + (e.key === 'ArrowDown' ? 1 : -1))]?.focus();
  }, [work]);
  return createPortal(
    <div ref={box} className="work-names glass" role="menu" aria-label={tile.app === MORE ? 'Also open' : `${tile.app}: open now`} style={{ left: at.x, top: at.y }} onPointerEnter={onStay} onPointerLeave={onLeave}>
      {tile.tabs.map((t) => (
        <div key={t.id} className="work-names-row" role="none" data-current={t.id === work.active || undefined} onContextMenu={(e) => { e.preventDefault(); onMenu(t.id, e.clientX, e.clientY); }}>
          <button type="button" role="menuitemradio" aria-checked={t.id === work.active} aria-keyshortcuts="Delete" onClick={() => { work.choose(t.id); onClose(false); }}
            onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); work.close(t.id); } }} onKeyDown={(e) => move(e, t.id)}>
            {t.icon}<span className="work-tab-label">{t.label}</span>
            {t.away && <span className="work-names-away"><WindowMark />Own window</span>}
            {t.mark && <span className="work-tab-mark" role="img" aria-label={t.mark === 'working' ? 'Mobius is working here' : 'Changes from Mobius wait here'} />}
          </button>
          {/* The × is for the pointer; the keyboard closes with Delete. */}
          {!t.pinned && <button type="button" className="work-names-close" aria-hidden="true" tabIndex={-1} title={`Close ${t.label}`} onClick={() => work.close(t.id)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg></button>}
        </div>
      ))}
    </div>,
    document.body,
  );
}
