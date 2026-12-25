// What comes over from another browser beside bookmarks and history (settings/sections.tsx, Bring over): its search
// engine, its site searches and its open tabs. The host reads them (browser_import.rs); this keeps them in Mobius.
import type { ImportedSearchEngine, ImportedTab } from '@mobius/shared';
import { isEngineUrl, knownEngineFor, type FallbackSettings } from '../../launcher/launcher-fallbacks';
import type { Quicklink } from '../../launcher/launcher-commands';

/** At most this many site searches become quicklinks, and this many tabs open: the rest stay in the other browser. */
export const MAX_SITE_SEARCHES = 30;
export const MAX_TABS = 100;

export interface SearchBrought {
  settings: FallbackSettings;
  links: Quicklink[];
  /** The engine now used for words typed in the address bar and Search the web, by name; null when none came. */
  engine: string | null;
  /** How many site searches became quicklinks. */
  added: number;
}

/**
 * The other browser's default engine becomes Mobius's (one of Mobius's own when it is the same site, else the person's
 * own engine), and its other searches with a keyword become quicklinks, so "yt cats" works in the launcher as it did
 * there. A quicklink already there for the same address is left as it is.
 */
export function bringSearch(engines: readonly ImportedSearchEngine[], settings: FallbackSettings, links: readonly Quicklink[]): SearchBrought {
  const usable = engines.filter((e) => isEngineUrl(e.url));
  const chosen = usable.find((e) => e.default);
  let next = settings;
  let engine: string | null = null;
  if (chosen) {
    const known = knownEngineFor(chosen.url);
    const label = chosen.name.trim() || chosen.keyword || 'Search';
    next = known ? { ...settings, engine: known } : { ...settings, engine: 'custom', custom: { label, url: chosen.url } };
    engine = label;
  }
  const out = [...links];
  let added = 0;
  for (const e of usable) {
    if (added >= MAX_SITE_SEARCHES) break;
    if (e === chosen || !e.keyword || knownEngineFor(e.url)) continue;
    if (out.some((l) => l.url === e.url)) continue;
    out.push({ id: `imported-${e.keyword.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${out.length}`, name: e.name.trim() || e.keyword, url: e.url });
    added += 1;
  }
  return { settings: next, links: out, engine, added };
}

/** Opens the other browser's tabs here, pinned ones pinned, in its order. How many opened. */
export async function openBroughtTabs(tabs: readonly ImportedTab[], browser: { open(input?: string): Promise<string | null>; pin?(tabId: string, pinned: boolean): void }): Promise<number> {
  let opened = 0;
  for (const tab of tabs.slice(0, MAX_TABS)) {
    if (!/^https?:\/\//.test(tab.url)) continue;
    const id = await browser.open(tab.url);
    if (!id) continue;
    opened += 1;
    if (tab.pinned) browser.pin?.(id, true);
  }
  return opened;
}
