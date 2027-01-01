import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { APPS, appName, isAvailable, isListed, recentItems, wordsOf, type AppId } from '../../apps';
import { Launcher, withWaiting } from '../../launcher/Launcher';
import { UNASKED } from '../../launcher/unasked';
import { LivingTrefoil } from '../../ui';
import { canMove } from '../../common/basics/spring';
import { leaveBehind } from './desk-glide';
import { DeskIcon } from './DeskParts';
import { ALL_APPS } from '../parts';
import type { DeskWindow } from './DeskLayer';
import type { DeskThing } from './desk-view';
import { showShelf, useShelf, type ShelfApp } from './desk-shelf';
import { DeskShelf, SHELF_WORDS } from './DeskShelf';

const ACROSS = 9;
/** The nearest button in the line below or above this one. */
function beyond(tiles: readonly HTMLElement[], from: HTMLElement, down: boolean): HTMLElement | undefined {
  const at = from.getBoundingClientRect(), mid = at.left + at.width / 2;
  const away = tiles.map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => (down ? r.top >= at.bottom - 1 : r.bottom <= at.top + 1));
  const gap = (r: DOMRect) => (down ? r.top - at.bottom : at.top - r.bottom);
  return away.sort((a, b) => gap(a.r) - gap(b.r) || Math.abs(a.r.left + a.r.width / 2 - mid) - Math.abs(b.r.left + b.r.width / 2 - mid))[0]?.el;
}
/** Not in All apps: Home is the Desk, and the Store has its place at the foot. */
const NOT_LISTED = new Set<AppId>(['agent', 'skills']);

/** At the foot of the Desk in every space: the field that finds, opens and asks, and one button with every app. */
/** What All apps can start at once: with a shelf to choose from, or straight away. */
const NEW: readonly { label: string; shelf?: ShelfApp; create?: string }[] = [
  { label: 'Document', shelf: 'docs' }, { label: 'Workbook', shelf: 'sheets' }, { label: 'Deck', shelf: 'slides' }, { label: 'Email', create: 'message' }, { label: 'Event', create: 'event' },
];

export function DeskBar({ w, name, field, open: openThing, onAsk, onBack }: { w: DeskWindow; open: (t: DeskThing) => void; name: string; field: RefObject<HTMLDivElement | null>; onAsk: (text: string) => void; /** Back to where the person was before the Desk. */ onBack: () => boolean }) {
  const { appearance, launch, waiting } = w;
  const [typing, setTyping] = useState(false);
  const [all, setAllNow] = useState(false);
  const setAll = useCallback((on: boolean) => { setAllNow(on); if (!on) showShelf(null); }, []);
  const shelf = useShelf();
  // An app with nothing to open yet was pressed, here or on the way here: its shelf shows.
  useEffect(() => { if (shelf) { setTyping(false); setAllNow(true); setQuery(''); } }, [shelf]);
  useEffect(() => () => showShelf(null), []);
  const [query, setQuery] = useState('');
  const finder = useRef<HTMLInputElement>(null), grid = useRef<HTMLDivElement>(null), allButton = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  // Esc pressed with nothing typed.
  const leave = useRef(false);
  /** Puts All apps away: it goes back down to its button. */
  const shut = useCallback(() => {
    const el = panel.current, desk = el?.closest<HTMLElement>('.dk');
    if (el && desk && canMove()) leaveBehind(el, el.getBoundingClientRect(), { y: 20, scale: 0.94 }, desk, 'dk-ghost-all');
    setAll(false); setQuery('');
  }, [setAll]);
  const allApps = useCallback(() => { setTyping(false); setAll(true); }, [setAll]);
  // All apps, asked for from a menu.
  useEffect(() => {
    const on = (e: Event) => { e.preventDefault(); allApps(); };
    window.addEventListener(ALL_APPS, on);
    return () => window.removeEventListener(ALL_APPS, on);
  }, [allApps]);
  const close = (back = true) => { shut(); if (back) allButton.current?.focus(); };
  const openApp = (app: AppId) => { if (launch.openApp(app) !== 'shelf') shut(); };
  const start = (from?: string) => { const app = shelf; if (!app) return; shut(); w.startFrom(app, from); };
  const toAll = () => { showShelf(null); setQuery(''); finder.current?.focus(); };
  const apps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return APPS.filter((a) => isListed(a) && isAvailable(a.id) && !NOT_LISTED.has(a.id) && (!q || wordsOf(a).toLowerCase().split(/\s+/).some((word) => word.startsWith(q)) || a.name.toLowerCase().includes(q)))
      .sort((a, b) => (q ? Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)) : 0) || a.name.localeCompare(b.name)).map((a) => a.id);
  }, [query, all]);
  // What is found by its name and is not one of the apps here: an app still in the Store, and the places at the foot.
  const typed = query.trim().toLowerCase();
  const missing = useMemo(() => (typed ? APPS.filter((a) => isListed(a) && a.available && !isAvailable(a.id) && a.name.toLowerCase().startsWith(typed)) : []), [typed, all]);
  const PLACES = [['Activity', launch.places.activity], ['Changes', launch.places.changes], ['Store', launch.places.abilities], ['Settings', launch.places.settings]] as const;
  const places = typed ? PLACES.filter(([label, run]) => run !== undefined && label.toLowerCase().startsWith(typed)) : [];
  useEffect(() => { if (all) finder.current?.focus(); }, [all, shelf]);
  // Ctrl+K goes on to the field that finds everything.
  const toField = useRef(false);
  useLayoutEffect(() => { if (w.launcherOpen && all) { toField.current = true; setAll(false); setQuery(''); } }, [w.launcherOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (!all && toField.current) { toField.current = false; field.current?.querySelector('input')?.focus(); } }, [all, field]);
  // A press anywhere else puts All apps away.
  useEffect(() => {
    if (!all) return undefined;
    const away = (e: PointerEvent) => { const t = e.target as HTMLElement; if (!panel.current?.contains(t) && !t.closest?.('.dk-bar, .ui-menu')) shut(); };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [all, shut]);
  const arrows = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (shelf) toAll(); else close(); return; }
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: ACROSS, ArrowUp: -ACROSS }[e.key];
    const tiles = [...(grid.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])], at = tiles.indexOf(document.activeElement as HTMLElement);
    if (!by || at < 0) return;
    e.preventDefault();
    if (Math.abs(by) > 1) { const to = beyond(tiles, tiles[at]!, by > 0); if (to) to.focus(); else if (by < 0) finder.current?.focus(); return; }
    tiles[Math.max(0, Math.min(tiles.length - 1, at + by))]?.focus();
  };
  const news = Object.entries(waiting).some(([app, n]) => (n ?? 0) > 0 && apps.includes(app as AppId));
  return (
    <>
      {all && (
        <div className="dk-all" ref={panel} role="dialog" aria-label={shelf ? appName(shelf) : 'All apps'} onKeyDown={arrows}>
          {shelf ? <div className="dk-all-shelf" ref={grid}><DeskShelf app={shelf} w={w} query={query} open={(t) => { shut(); openThing(t); }} start={start} /></div> : <div className="dk-all-body" ref={grid}>
            {!query.trim() && <div className="dk-new" role="group" aria-label="New"><span aria-hidden="true">New</span>{NEW.map((n) => <button key={n.label} type="button" className="dk-pill" aria-label={`New ${n.label.toLowerCase()}`} onClick={() => { if (n.shelf) { showShelf(n.shelf); return; } shut(); w.createActions.find((a) => a.id === n.create)?.run(); }}>{n.label}</button>)}</div>}
            <div className="dk-all-grid">
            {apps.map((app) => <button key={app} type="button" aria-label={withWaiting(appName(app), waiting[app])} onClick={() => openApp(app)}><DeskIcon app={app} size={52} />{(waiting[app] ?? 0) > 0 && <span className="dk-dot" aria-hidden="true" />}<span>{appName(app)}</span></button>)}
            {missing.map((a) => <button key={a.id} type="button" aria-label={`${a.name}, add it from the Store`} title="Add it from the Store" onClick={() => { shut(); launch.places.abilities?.(); }}><DeskIcon app={a.id} size={52} /><span>{a.name}</span></button>)}
            {places.map(([label, run]) => <button key={label} type="button" className="dk-pill" onClick={() => { shut(); run!(); }}>{label}</button>)}
            {apps.length + missing.length + places.length === 0 && <p className="dk-none">No app is called “{query.trim()}”.</p>}
            </div>
          </div>}
          <div className="dk-all-foot">
            {shelf && <button type="button" className="dk-quiet" onClick={toAll}>All apps</button>}
            <span>Opens {name === 'Desk' ? 'on the Desk' : `in ${name}`}.</span>
            {PLACES.map(([label, run]) => run && <button key={label} type="button" className="dk-quiet" onClick={() => { close(false); run(); }}>{label}</button>)}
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
              <input ref={finder} aria-label={shelf ? `Find a ${SHELF_WORDS[shelf].one}` : 'Find an app'} placeholder={shelf ? `Find a ${SHELF_WORDS[shelf].one}` : 'Find an app'} autoComplete="off" spellCheck={false} value={query} onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && shelf) { e.preventDefault(); (grid.current?.querySelector<HTMLElement>(query.trim() ? '[data-found]' : '[data-new]') ?? grid.current?.querySelector<HTMLElement>('.dk-start:not([data-new])'))?.click(); } else if (e.key === 'Enter' && (apps[0] || typed)) { e.preventDefault(); if (apps[0]) openApp(apps[0]); else grid.current?.querySelector('button')?.click(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (shelf) toAll(); else close(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); grid.current?.querySelector('button')?.focus(); } }} />
            </label>
          ) : (
            <Launcher inline fieldAlone asksFirst open={typing} tabs={w.browser.tabs} onNewTab={w.newTab}
              floating={{ mark: <LivingTrefoil className="dk-field-mark" mode="rest" />, actions: (typed) => typed.trim() ? <button type="button" className="dk-send" aria-label="Ask Mobius" title="Ask Mobius" onClick={() => onAsk(typed)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4.500M5 9.500l5-5 5 5" /></svg></button> : null }}
              onClose={() => { if (leave.current) { leave.current = false; if (onBack()) return; } setTyping(false); (document.activeElement as HTMLElement | null)?.blur(); }}
              onActivateTab={launch.activateTab} onOpenApp={launch.openApp} pinned={appearance.value.sidebarApps} waiting={waiting}
              onStartTask={w.onStartTask} onOpenUrl={w.showPage} clipboard={w.clipboardHistory} system={w.systemSearch} recent={typing ? recentItems() : []} onOpenRecent={launch.openRecent}
              find={launch.find} onOpenFile={launch.openFile} onOpenSetting={w.openSettingHit} onOpenMobius={() => undefined} onAsk={onAsk} unasked={UNASKED} onAskAbout={launch.askAbout} onAllApps={allApps} commands={w.allCommands}
              places={{ activity: launch.places.activity, changes: launch.places.changes, abilities: launch.places.abilities, settings: launch.places.settings }} />
          )}
        </div>
        <button ref={allButton} type="button" className="dk-apps" aria-label="All apps" title="All apps" aria-expanded={all} onClick={() => (all ? close() : setAll(true))}>
            <svg className="dk-all-mark" viewBox="0 0 20 20" aria-hidden="true"><rect x="3.500" y="3.500" width="4.800" height="4.800" rx="1" /><rect x="11.700" y="3.500" width="4.800" height="4.800" rx="1" /><rect x="3.500" y="11.700" width="4.800" height="4.800" rx="1" /><rect x="11.700" y="11.700" width="4.800" height="4.800" rx="1" /></svg>
          {news && !all && <span className="dk-dot" aria-hidden="true" />}
        </button>
      </div>
    </>
  );
}
