import type { Quicklink } from './launcher-commands';

/**
 * Fallbacks: what the launcher offers to do with the words when nothing in your apps matches them (Raycast's fallback
 * commands): ask Mobius, start a background task with them, search the web, or hand them to any quicklink with {query} in its address. Which show, and in
 * what order, is chosen in Settings › Launcher › Fallbacks and kept on this computer. Enter runs the first.
 */

/** `ask`, `task`, `web`, or a quicklink's `ql:<id>`. */
export type FallbackId = string;

export interface FallbackChoice { id: FallbackId; on: boolean }

export const BUILT_IN_FALLBACKS: ReadonlyArray<{ id: FallbackId; label: string; description: string }> = [
  { id: 'ask', label: 'Ask Mobius', description: 'Ask the words as a question; a short one is answered right in the launcher.' },
  { id: 'task', label: 'Start a task', description: 'Hand the words to Mobius as a task that runs in the background, with its progress here and in the Inbox. Ctrl+Enter does it whatever matches.' },
  { id: 'web', label: 'Search the web', description: 'Open a search for the words in the Browser, with the search engine chosen below.' },
];

export type SearchEngine = 'duckduckgo' | 'google' | 'bing' | 'brave' | 'kagi' | 'ecosia' | 'custom';

export const SEARCH_ENGINES: ReadonlyArray<{ id: Exclude<SearchEngine, 'custom'>; label: string; url: string }> = [
  { id: 'duckduckgo', label: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={query}' },
  { id: 'google', label: 'Google', url: 'https://www.google.com/search?q={query}' },
  { id: 'bing', label: 'Bing', url: 'https://www.bing.com/search?q={query}' },
  { id: 'brave', label: 'Brave Search', url: 'https://search.brave.com/search?q={query}' },
  { id: 'kagi', label: 'Kagi', url: 'https://kagi.com/search?q={query}' },
  { id: 'ecosia', label: 'Ecosia', url: 'https://www.ecosia.org/search?q={query}' },
];

/** An engine of the person's own (brought over from another browser): its name and its address with {query} in it. */
export interface CustomEngine { label: string; url: string }

/** What Enter does with words typed in the Browser's address field: search the web (the default) or ask Mobius. */
export type AddressWords = 'search' | 'ask';

export interface FallbackSettings { choices: FallbackChoice[]; engine: SearchEngine; custom?: CustomEngine; addressWords?: AddressWords }

/** A web address with a place for the words: what a custom engine must be. */
export const isEngineUrl = (url: string) => /^https?:\/\/[^\s{}]+/.test(url) && url.includes('{query}') && url.length <= 2048;

const KEY = 'mobius.launcher.fallbacks';
const EVENT = 'mobius:launcher-fallbacks';

/** A quicklink can take the words when its address has {query} in it. */
export const takesWords = (link: Quicklink) => link.url.includes('{query}');

/**
 * Kept choices made whole against what exists now: each fallback once, in the kept order; built-ins and quicklinks not
 * kept yet come last, built-ins on and quicklinks off (a quicklink is yours to add); a quicklink that has gone is dropped.
 */
export function settleFallbacks(kept: readonly FallbackChoice[], links: readonly Quicklink[]): FallbackChoice[] {
  const known = new Set<FallbackId>([...BUILT_IN_FALLBACKS.map((f) => f.id), ...links.filter(takesWords).map((l) => `ql:${l.id}`)]);
  const seen = new Set<FallbackId>();
  const out: FallbackChoice[] = [];
  for (const c of kept) if (known.has(c.id) && !seen.has(c.id)) { seen.add(c.id); out.push({ id: c.id, on: c.on }); }
  for (const f of BUILT_IN_FALLBACKS) if (!seen.has(f.id)) { seen.add(f.id); out.push({ id: f.id, on: true }); }
  for (const l of links.filter(takesWords)) if (!seen.has(`ql:${l.id}`)) { seen.add(`ql:${l.id}`); out.push({ id: `ql:${l.id}`, on: false }); }
  return out;
}

export function readFallbacks(links: readonly Quicklink[]): FallbackSettings {
  let kept: FallbackChoice[] = [];
  let engine: SearchEngine = 'duckduckgo';
  let custom: CustomEngine | undefined;
  let addressWords: AddressWords = 'search';
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as { choices?: unknown; engine?: unknown };
    if (Array.isArray(v.choices)) kept = v.choices.filter((c): c is FallbackChoice => !!c && typeof (c as FallbackChoice).id === 'string' && typeof (c as FallbackChoice).on === 'boolean');
    if ((v as { addressWords?: unknown }).addressWords === 'ask') addressWords = 'ask';
    const c = (v as { custom?: unknown }).custom as Partial<CustomEngine> | undefined;
    if (c && typeof c.label === 'string' && typeof c.url === 'string' && isEngineUrl(c.url)) custom = { label: c.label.slice(0, 80) || 'Search', url: c.url };
    if (SEARCH_ENGINES.some((e) => e.id === v.engine) || (v.engine === 'custom' && custom)) engine = v.engine as SearchEngine;
  } catch { /* The default. */ }
  return { choices: settleFallbacks(kept, links), engine, ...(custom ? { custom } : {}), ...(addressWords === 'ask' ? { addressWords } : {}) };
}

export function writeFallbacks(settings: FallbackSettings): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* Not kept. */ }
  window.dispatchEvent(new CustomEvent(EVENT));
}

export function onFallbacksChanged(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

/** The engine in use, by name and address: the person's own when chosen and kept, else the built-in one. */
export function chosenEngine(settings: Pick<FallbackSettings, 'engine' | 'custom'>): { id: SearchEngine; label: string; url: string } {
  if (settings.engine === 'custom' && settings.custom && isEngineUrl(settings.custom.url)) return { id: 'custom', ...settings.custom };
  return SEARCH_ENGINES.find((e) => e.id === settings.engine) ?? SEARCH_ENGINES[0]!;
}

/** The engine's address for these words. */
export function searchUrl(engine: SearchEngine | Pick<FallbackSettings, 'engine' | 'custom'>, words: string): string {
  const url = chosenEngine(typeof engine === 'string' ? { engine } : engine).url;
  return url.split('{query}').join(encodeURIComponent(words.trim()));
}

/** One of Mobius's own engines for an address another browser uses, matched by its site; null when none is. */
export function knownEngineFor(url: string): Exclude<SearchEngine, 'custom'> | null {
  let host = '';
  try { host = new URL(url.replace('{query}', 'x')).hostname.replace(/^www\./, ''); } catch { return null; }
  for (const e of SEARCH_ENGINES) {
    const own = new URL(e.url.replace('{query}', 'x')).hostname.replace(/^www\./, '').replace(/^html\./, '');
    if (host === own || host.endsWith(`.${own}`)) return e.id;
  }
  return null;
}

/** The name a fallback goes by in Settings: a built-in's, or the quicklink's own. */
export function fallbackName(id: FallbackId, links: readonly Quicklink[]): string {
  const built = BUILT_IN_FALLBACKS.find((f) => f.id === id);
  if (built) return built.label;
  const link = links.find((l) => `ql:${l.id}` === id);
  return link ? `Search ${link.name}` : id;
}

export function moveFallback(choices: readonly FallbackChoice[], id: FallbackId, by: -1 | 1): FallbackChoice[] {
  const at = choices.findIndex((c) => c.id === id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= choices.length) return [...choices];
  const next = [...choices];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}
