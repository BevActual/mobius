import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { APPS, appName, isAvailable, isListed, recentItems, wordsOf, type AppId } from '../../apps';
import { Launcher, withWaiting } from '../../launcher/Launcher';
import { LivingTrefoil } from '../../ui';
import { canMove, leaveBehind } from './desk-glide';
import { DeskIcon } from './DeskParts';
import type { DeskWindow } from './DeskLayer';

const ACROSS = 9;
/** Not in All apps: Home is the Desk, and the Store has its place at the foot. */
const NOT_LISTED = new Set<AppId>(['agent', 'skills']);

/** At the foot of the Desk in every space: the field that finds, opens and asks, and one button with every app. */
export function DeskBar({ w, name, field, onAsk, onBack }: { w: DeskWindow; name: string; field: RefObject<HTMLDivElement | null>; onAsk: (text: string) => void; /** Back to where the person was before the Desk. */ onBack: () => boolean }) {
  const { appearance, launch, waiting } = w;
  const [typing, setTyping] = useState(false);
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState('');
  const finder = useRef<HTMLInputElement>(null), grid = useRef<HTMLDivElement>(null), allButton = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  // Esc pressed with nothing typed.
  const leave = useRef(false);
  /** Puts All apps away: it goes back down to its button. */
  const shut = useCallback(() => {
    const el = panel.current, desk = el?.closest<HTMLElement>('.dk');
    if (el && desk && canMove()) leaveBehind(el, el.getBoundingClientRect(), { y: 20, scale: 0.94 }, desk, 'dk-ghost-all');
    setAll(false); setQuery('');
  }, []);
  const allApps = useCallback(() => { setTyping(false); setAll(true); }, []);
  const close = (back = true) => { shut(); if (back) allButton.current?.focus(); };
  const openApp = (app: AppId) => { shut(); launch.openApp(app); };
  const apps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return APPS.filter((a) => isListed(a) && isAvailable(a.id) && !NOT_LISTED.has(a.id) && (!q || wordsOf(a).toLowerCase().split(/\s+/).some((word) => word.startsWith(q)) || a.name.toLowerCase().includes(q)))
      .sort((a, b) => (q ? Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)) : 0) || a.name.localeCompare(b.name)).map((a) => a.id);
  }, [query, all]);
  useEffect(() => { if (all) finder.current?.focus(); }, [all]);
  // A press anywhere else puts All apps away.
  useEffect(() => {
    if (!all) return undefined;
    const away = (e: PointerEvent) => { const t = e.target as HTMLElement; if (!panel.current?.contains(t) && !t.closest?.('.dk-bar, .ui-menu')) shut(); };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [all, shut]);
  const arrows = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: ACROSS, ArrowUp: -ACROSS }[e.key];
    const tiles = [...(grid.current?.querySelectorAll<HTMLElement>('button') ?? [])], at = tiles.indexOf(document.activeElement as HTMLElement);
    if (!by || at < 0) return;
    e.preventDefault();
    // Above the first line is the field.
    if (at + by < 0 && by === -ACROSS) finder.current?.focus(); else tiles[Math.max(0, Math.min(tiles.length - 1, at + by))]?.focus();
  };
  const news = Object.entries(waiting).some(([app, n]) => (n ?? 0) > 0 && apps.includes(app as AppId));
  return (
    <>
      {all && (
        <div className="dk-all" ref={panel} role="dialog" aria-label="All apps" onKeyDown={arrows}>
          <div className="dk-all-grid" ref={grid}>
            {apps.map((app) => <button key={app} type="button" aria-label={withWaiting(appName(app), waiting[app])} onClick={() => openApp(app)}><DeskIcon app={app} size={52} />{(waiting[app] ?? 0) > 0 && <span className="dk-dot" aria-hidden="true" />}<span>{appName(app)}</span></button>)}
            {apps.length === 0 && <p className="dk-none">No app is called “{query.trim()}”.</p>}
          </div>
          <div className="dk-all-foot">
            <span>Opens {name === 'Desk' ? 'on the Desk' : `in ${name}`}.</span>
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
        <button ref={allButton} type="button" className="dk-apps" aria-label="All apps" title="All apps" aria-expanded={all} onClick={() => (all ? close() : setAll(true))}>
            <svg className="dk-all-mark" viewBox="0 0 20 20" aria-hidden="true"><rect x="3.500" y="3.500" width="4.800" height="4.800" rx="1" /><rect x="11.700" y="3.500" width="4.800" height="4.800" rx="1" /><rect x="3.500" y="11.700" width="4.800" height="4.800" rx="1" /><rect x="11.700" y="11.700" width="4.800" height="4.800" rx="1" /></svg>
          {news && !all && <span className="dk-dot" aria-hidden="true" />}
        </button>
      </div>
    </>
  );
}
