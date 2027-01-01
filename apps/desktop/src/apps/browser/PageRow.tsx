import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { BrowserTabState } from '@mobius/shared';
import { OneBarName } from '../../ui';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { quick } from '../../common/basics/motion';
import { hostOf } from './browser-view';
import { fitPages, nearest, SMALL_ROW } from './page-row';
import { PRIVATE_ICON, SiteChip, TAB_DRIVER, TAB_DRIVER_TITLE, useTabDrag, type TabDrag } from './tab-bits';

/**
 * The pages in the bar, while the list of them at the left is folded away: the open one is the address, the others stand
 * beside it with their icon and name in the order of the list, pinned ones as icons alone. What does not fit folds: a
 * number says how many pages there are and opens the list of all of them. Nothing here hangs over the page, which the
 * system draws under the bar.
 */
export interface PageRowProps {
  /** The pages of this space, in the list's order. */
  pages: readonly BrowserTabState[];
  active: BrowserTabState | undefined;
  /** The open page's address, or what stands in its place (find on page, what a site asks). */
  children: ReactNode;
  /** The open page's icon, which stays whatever stands there. */
  icon: ReactNode;
  /** A question from the page needs the row's whole room. */
  alone: boolean;
  /** The list of pages stands at the left and says all of this: only the address is here. */
  beside: boolean;
  onShow: (tab: BrowserTabState) => void;
  onMenu: (tab: BrowserTabState, x: number, y: number) => void;
  onNewTab: () => void;
  onList: () => void;
  listKeys: string;
}

export function PageRow({ pages, active, icon, children, alone, beside, onShow, onMenu, onNewTab, onList, listKeys }: PageRowProps) {
  const row = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(SMALL_ROW);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return undefined;
    const measure = () => setRoom(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, []);
  const drag = useTabDrag(pages, 'across');
  const kind = (pinned: boolean) => {
    const of = pages.filter((t) => (t.pinned === true) === pinned);
    const at = of.findIndex((t) => t.id === active?.id);
    // Without the open page here, the pinned ones all stand before the address and the others after it.
    return { others: of.filter((t) => t.id !== active?.id), at: at >= 0 ? at : pinned ? of.length : 0 };
  };
  const pins = kind(true), rest = kind(false);
  const fit = fitPages(room, pins.others.length, rest.others.length);
  const pinned = nearest(pins.others, pins.at, fit.pinned), open = nearest(rest.others, rest.at, fit.open);
  const list = (tabs: readonly BrowserTabState[], label: string) => tabs.length > 0 && !alone && (
    <ul className="page-tabs" role="list" aria-label={label}>
      {tabs.map((t) => <PageTab key={t.id} tab={t} drag={drag} onShow={onShow} onMenu={onMenu} />)}
    </ul>
  );
  return (
    <div ref={row} className="page-row" data-tauri-drag-region role="group" aria-label="Pages" data-small={fit.small || undefined} data-alone={alone || undefined} data-beside={beside || undefined}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) drag.leave(); }}>
      {list([...pinned.before, ...(active?.pinned ? [] : [...pinned.after, ...open.before])], 'Pages before')}
      <div className="page-open" data-drop={active && drag.over?.id === active.id ? (drag.over.after ? 'after' : 'before') : undefined}
        onDragOver={(e) => { if (active) drag.overTab(e, active.id); }} onDrop={drag.drop}
        onAuxClick={(e) => { if (e.button === 1 && active) { e.preventDefault(); window.mobius.browser.close(active.id); } }}>
        {icon}
        {children}
      </div>
      {list([...(active?.pinned ? [...pinned.after, ...open.before] : []), ...open.after], 'Pages after')}
      {fit.folded && !alone && (
        <button type="button" className="page-all" aria-label={`All ${pages.length} pages`} title={`All ${pages.length} pages (${listKeys})`} onClick={onList}>{pages.length}</button>
      )}
      {!fit.small && !alone && !beside && (
        <button type="button" className="page-new" aria-label="New tab" title="New tab (Ctrl+T)" onClick={onNewTab}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>
        </button>
      )}
    </div>
  );
}

/** A page that is not the open one: a click shows it, a middle click closes it, a right click has the rest. */
function PageTab({ tab, drag, onShow, onMenu }: { tab: BrowserTabState; drag: TabDrag; onShow: (tab: BrowserTabState) => void; onMenu: (tab: BrowserTabState, x: number, y: number) => void }) {
  const still = useReducedMotion() ?? false;
  const api = window.mobius.browser;
  const name = tab.title || (tab.url ? hostOf(tab.url) : 'New tab');
  const sound = (tab.audible === true || tab.muted === true) && typeof api.mute === 'function';
  return (
    <motion.li
      // The same page on either side of the address is one thing that moves, not one that goes and another that comes.
      layoutId={`page-${tab.id}`} layout="position" initial={false} transition={still ? { duration: 0 } : quick}
      className="page-tab" data-pinned={tab.pinned || undefined} data-resting={tab.resting || undefined}
      data-drop={drag.over?.id === tab.id ? (drag.over.after ? 'after' : 'before') : undefined}
      data-dragging={drag.dragging === tab.id || undefined}
      draggable={drag.enabled}
      onDragStartCapture={(e) => drag.start(e, tab.id)}
      onDragOver={(e) => drag.overTab(e, tab.id)}
      onDrop={(e) => drag.drop(e)}
      onDragEndCapture={drag.end}
      onContextMenu={(e) => { e.preventDefault(); onMenu(tab, e.clientX, e.clientY); }}
      onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); api.close(tab.id); } }}
    >
      <button type="button" className="page-main" aria-label={tab.pinned ? `${name}, pinned` : undefined} title={[name, tab.url, tab.resting && 'Resting to save memory. Opens again when you click it.'].filter(Boolean).join('\n')} onClick={() => onShow(tab)}>
        <span className="page-chip"><SiteChip url={tab.url} icon={tab.icon} />{tab.loading && <span className="page-loading" aria-label="Loading" />}</span>
        {!tab.pinned && <span className="page-name">{name}</span>}
        {tab.private && <span className="tab-private" title="Private tab: nothing it visits is remembered">{PRIVATE_ICON}<span className="sr-only">Private</span></span>}
        {tab.driver && (
          <span className="page-driver" data-driver={tab.driver} title={TAB_DRIVER_TITLE[tab.driver]}>
            {tab.driver !== 'yours' && <MobiusMark size={14} turning={tab.driver === 'mobius'} />}
            <span className="sr-only">{TAB_DRIVER[tab.driver]}</span>
          </span>
        )}
      </button>
      {sound && (
        <button type="button" className="page-sound" aria-label={`${tab.muted ? 'Unmute' : 'Mute'} ${name}`} title={tab.muted ? 'Unmute tab' : 'Mute tab'} onClick={() => api.mute?.(tab.id, !tab.muted)}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6h2.5L9 3v10L5.5 10H3z" />{tab.muted ? <path d="m11 6 3 4m0-4-3 4" /> : <path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6 6 0 0 1 0 9" />}</svg>
        </button>
      )}
      {!tab.pinned && (
        <button type="button" className="page-close" aria-label={`Close ${name}`} title="Close tab" onClick={() => api.close(tab.id)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6 6 8 8M14 6l-8 8" /></svg>
        </button>
      )}
    </motion.li>
  );
}

/**
 * The open page's icon, at the start of its address. It is what the file's name is in other apps: it opens what is done
 * to the whole page, with the list of pages first.
 */
export function PageIcon({ app, tab, url, title, onMenu }: { app: string; tab: BrowserTabState | undefined; url: string; title: string; onMenu: (x: number, y: number) => void }) {
  const icon = url ? <SiteChip url={url} icon={tab?.url === url ? tab.icon : null} /> : <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M9 3.500a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11zM13 13l3.500 3.500" /></svg>;
  return (
    <OneBarName app={app} trigger={<button type="button" className="page-icon" title={`${title}: what you can do with this page`} onContextMenu={(e) => { e.preventDefault(); onMenu(e.clientX, e.clientY); }}>{icon}<span className="sr-only">File: {title}</span></button>} />
  );
}
