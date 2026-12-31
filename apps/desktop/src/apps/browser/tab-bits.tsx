import { useState, type DragEvent } from 'react';
import type { BrowserTabState } from '@mobius/shared';
import { dropPlan, hostOf, tileLetter } from './browser-view';
import { siteHue } from './browser-spaces';

/** What a tab is drawn with and how it is dragged, shared by the list of tabs and the row of pages in the bar. */

export const TAB_DRIVER = { reading: 'Mobius reading', mobius: 'Mobius', yours: 'Yours' } as const;
/** A private tab's mark: a mask, as browsers mark their private windows. */
export const PRIVATE_ICON = (
  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8c2.2-1.3 4.5-2 7-2s4.8.7 7 2c0 3.6-1.7 6-4 6-1.4 0-2.1-1.3-3-1.3S8.4 14 7 14c-2.3 0-4-2.4-4-6Z" /><circle cx="7" cy="9.6" r="1.1" /><circle cx="13" cy="9.6" r="1.1" /></svg>
);

export const TAB_DRIVER_TITLE = { reading: 'Mobius is reading this tab', mobius: 'Mobius is using this tab', yours: 'You took over this tab from Mobius' } as const;

/** A site's letter on a chip in its colour (one of a few muted hues), or its own icon when it has one. */
export function SiteChip({ url, icon, big = false }: { url: string; icon?: string | null; big?: boolean }) {
  const site = hostOf(url);
  if (icon) return <img className="tab-icon" src={icon} alt="" width={16} height={16} draggable={false} />;
  return <span className={big ? 'tab-icon placeholder site-chip big' : 'tab-icon placeholder site-chip'} data-hue={url ? siteHue(site) : undefined} aria-hidden="true">{url ? tileLetter(site) : ''}</span>;
}

export interface TabDrag {
  enabled: boolean;
  dragging: string | null;
  over: { id: string; after: boolean } | null;
  start: (e: DragEvent, id: string) => void;
  overTab: (e: DragEvent, id: string) => void;
  drop: (e: DragEvent) => void;
  end: () => void;
  /** Out of the row or list while still dragging. */
  leave: () => void;
}

/** Dragging tabs to put them in another order, or across the line to pin or unpin them. */
export function useTabDrag(tabs: readonly BrowserTabState[], along: 'down' | 'across' = 'down'): TabDrag {
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; after: boolean } | null>(null);
  const enabled = typeof window.mobius.browser.moveTab === 'function';
  return {
    enabled,
    dragging,
    over,
    start: (e, id) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-mobius-tab', id); setDragging(id); },
    overTab: (e, id) => {
      if (!dragging) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const r = e.currentTarget.getBoundingClientRect();
      const after = along === 'across' ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
      if (over?.id !== id || over.after !== after) setOver({ id, after });
    },
    drop: (e) => {
      e.preventDefault();
      const plan = dragging && over ? dropPlan(tabs, dragging, over.id, over.after) : null;
      const moving = tabs.find((t) => t.id === dragging);
      if (plan && moving) {
        if ((moving.pinned === true) !== plan.pinned) window.mobius.browser.pin?.(moving.id, plan.pinned);
        window.mobius.browser.moveTab?.(moving.id, plan.index);
      }
      setDragging(null);
      setOver(null);
    },
    end: () => { setDragging(null); setOver(null); },
    leave: () => setOver(null),
  };
}
