import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { APPS, appName, isAvailable, isListed, recentItems, wordsOf, type AppId } from '../../apps';
import { Launcher, pinnedApps, withWaiting } from '../../launcher/Launcher';
import { LivingTrefoil, PointMenu, type MenuEntry } from '../../ui';
import { DeskIcon } from './DeskParts';
import { dockRoom, placed } from './desk-view';
import { useCarryApp } from './useCarryApp';
import type { DeskWindow } from './DeskLayer';

const ACROSS = 9;
/** Not in All apps: Home is the Desk, and the Store has its place at the foot. */
const NOT_LISTED = new Set<AppId>(['agent', 'skills']);

function useWide(): number {
  const [wide, setWide] = useState(() => window.innerWidth);
  useEffect(() => { const on = () => setWide(window.innerWidth); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);
  return wide;
}

/** At the foot of the Desk in every space: the field that finds, opens and asks, then the person's own apps and all the others. */
export function DeskBar({ w, name, field, onAsk, onBack }: { w: DeskWindow; name: string; field: RefObject<HTMLDivElement | null>; onAsk: (text: string) => void; /** Back to where the person was before the Desk. */ onBack: () => boolean }) {
  const { appearance, launch, waiting } = w;
  const [typing, setTyping] = useState(false);
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<{ x: number; y: number; app: AppId } | null>(null);
  const finder = useRef<HTMLInputElement>(null), grid = useRef<HTMLDivElement>(null), allButton = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  // Esc pressed with nothing typed.
  const leave = useRef(false);
  const pins = pinnedApps(appearance.value.sidebarApps);
  const keep = (apps: AppId[]) => { if (apps.length > 0) void appearance.set({ sidebarApps: apps }); };
  const { row, carried, hold, wasCarry } = useCarryApp((app, at) => keep(placed(pins, app, at)));
  const shown = pins.slice(0, dockRoom(useWide()));
  // While one is carried over the row, the row already has it there.
  const inRow = carried && carried.at !== null ? placed(shown, carried.app, carried.at) : shown;
  const allApps = useCallback(() => { setTyping(false); setAll(true); }, []);
  const close = (back = true) => { setAll(false); setQuery(''); if (back) allButton.current?.focus(); };
  const openApp = (app: AppId) => { if (wasCarry()) return; setAll(false); setQuery(''); launch.openApp(app); };
  const entries = (app: AppId): MenuEntry[] => {
    const at = pins.indexOf(app);
    if (at < 0) return [{ label: 'Open', run: () => openApp(app) }, { label: 'Keep in the row', run: () => keep([...pins, app]) }];
    return [{ label: 'Open', run: () => openApp(app) }, { label: 'Move left', separated: true, disabled: at === 0, run: () => keep(placed(pins, app, at - 1)) }, { label: 'Move right', disabled: at === pins.length - 1, run: () => keep(placed(pins, app, at + 2)) },
      { label: 'Take out of the row', separated: true, disabled: pins.length === 1, run: () => keep(pins.filter((p) => p !== app)) }];
  };
  const apps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return APPS.filter((a) => isListed(a) && isAvailable(a.id) && !NOT_LISTED.has(a.id) && (!q || wordsOf(a).toLowerCase().split(/\s+/).some((word) => word.startsWith(q)) || a.name.toLowerCase().includes(q)))
      .sort((a, b) => (q ? Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)) : 0) || a.name.localeCompare(b.name)).map((a) => a.id);
  }, [query, all]);
  useEffect(() => { if (all) finder.current?.focus(); }, [all]);
  // A press anywhere else puts All apps away.
  useEffect(() => {
    if (!all) return undefined;
    const away = (e: PointerEvent) => { const t = e.target as HTMLElement; if (!panel.current?.contains(t) && !t.closest?.('.dk-bar, .ui-menu')) { setAll(false); setQuery(''); } };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [all]);
  const arrows = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: ACROSS, ArrowUp: -ACROSS }[e.key];
    const tiles = [...(grid.current?.querySelectorAll<HTMLElement>('button') ?? [])], at = tiles.indexOf(document.activeElement as HTMLElement);
    if (!by || at < 0) return;
    e.preventDefault();
    // Above the first line is the field.
    if (at + by < 0 && by === -ACROSS) finder.current?.focus(); else tiles[Math.max(0, Math.min(tiles.length - 1, at + by))]?.focus();
  };
  const tile = (app: AppId, size: number) => ({ onPointerDown: (e: React.PointerEvent<HTMLElement>) => hold(app, e), onClick: () => openApp(app), onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, app }); }, 'aria-label': withWaiting(appName(app), waiting[app]), children: <><DeskIcon app={app} size={size} />{(waiting[app] ?? 0) > 0 && <span className="dk-dot" aria-hidden="true" />}</> });
  return (
    <>
      {all && (
        <div className="dk-all" ref={panel} role="dialog" aria-label="All apps" onKeyDown={arrows}>
          <div className="dk-all-grid" ref={grid}>
            {apps.map((app) => { const { children, ...rest } = tile(app, 52); return <button key={app} type="button" {...rest}>{children}<span>{appName(app)}</span></button>; })}
            {apps.length === 0 && <p className="dk-none">No app is called “{query.trim()}”.</p>}
          </div>
          <div className="dk-all-foot">
            <span>Opens {name === 'Desk' ? 'on the Desk' : `in ${name}`}. Drag an app down to keep it in the row.</span>
            {([['Activity', launch.places.activity], ['Changes', launch.places.changes], ['Store', launch.places.abilities], ['Settings', launch.places.settings]] as const).map(([label, run]) => run && <button key={label} type="button" className="dk-quiet" onClick={() => { close(false); run(); }}>{label}</button>)}
          </div>
        </div>
      )}
      <div className="dk-bar">
        <div className="dk-field" ref={field} data-open={typing || undefined}
          onFocus={() => setTyping(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setTyping(false); }}
          onKeyDownCapture={(e) => { leave.current = e.key === 'Escape' && (e.target as HTMLInputElement).value === ''; }}
          onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('input')) e.preventDefault(); }}>
          {all ? (
            <label className="dk-find"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="m13.2 13.2 3.3 3.3" /></svg>
              <input ref={finder} aria-label="Find an app" placeholder="Find an app" autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && apps[0]) { e.preventDefault(); openApp(apps[0]); } else if (e.key === 'Escape') { e.preventDefault(); close(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); grid.current?.querySelector('button')?.focus(); } }} />
            </label>
          ) : (
            <Launcher inline fieldAlone asksFirst open={typing} tabs={w.browser.tabs} onNewTab={w.newTab}
              floating={{ mark: <LivingTrefoil className="dk-field-mark" mode="rest" />, actions: (typed) => typed.trim() ? <button type="button" className="dk-send" aria-label="Ask Mobius" title="Ask Mobius" onClick={() => onAsk(typed)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4.500M5 9.500l5-5 5 5" /></svg></button> : null }}
              onClose={() => { if (leave.current) { leave.current = false; if (onBack()) return; } setTyping(false); (document.activeElement as HTMLElement | null)?.blur(); }}
              onActivateTab={launch.activateTab} onOpenApp={launch.openApp} pinned={appearance.value.sidebarApps} waiting={waiting}
              onStartTask={w.onStartTask} onOpenUrl={w.showPage} clipboard={w.clipboardHistory} system={w.systemSearch} recent={typing ? recentItems() : []} onOpenRecent={launch.openRecent}
              find={launch.find} onOpenSetting={w.openSettingHit} onOpenMobius={() => undefined} onAsk={onAsk} onAskAbout={launch.askAbout} onAllApps={allApps} commands={w.allCommands}
              places={{ activity: launch.places.activity, changes: launch.places.changes, abilities: launch.places.abilities, settings: launch.places.settings }} />
          )}
        </div>
        <div className="dk-dock" ref={row} role="toolbar" aria-label="Your apps">
          {inRow.map((app) => <button key={app} type="button" className="dk-app" data-dock-app={app} data-carried={carried?.app === app || undefined} title={appName(app)} {...tile(app, 40)} />)}
          <button ref={allButton} type="button" className="dk-app" aria-label="All apps" title="All apps" aria-expanded={all} onClick={() => (all ? close() : setAll(true))}>
            <svg className="dk-all-mark" viewBox="0 0 20 20" aria-hidden="true"><rect x="3.500" y="3.500" width="4.800" height="4.800" rx="1" /><rect x="11.700" y="3.500" width="4.800" height="4.800" rx="1" /><rect x="3.500" y="11.700" width="4.800" height="4.800" rx="1" /><rect x="11.700" y="11.700" width="4.800" height="4.800" rx="1" /></svg>
          </button>
        </div>
      </div>
      {carried && <span className="dk-carrying" aria-hidden="true" style={{ left: carried.x, top: carried.y }}><DeskIcon app={carried.app} size={44} /></span>}
      {menu && <PointMenu x={menu.x} y={menu.y} label={appName(menu.app)} entries={entries(menu.app)} onClose={() => setMenu(null)} />}
    </>
  );
}
