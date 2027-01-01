// Reader's feeds: sites and newsletters you follow by RSS or Atom. What is followed, and each feed's newest items, live
// in one file beside the reading lists, `reading/feeds.json`. Feeds and items carry string ids so the file merges item
// by item when it syncs between devices. Opening an item saves the article into the Reading list, as Save a link does.
import { attr, decode, tagText } from '../../media/media-format';

export interface FeedItem {
  /** The feed's own id for the item (RSS guid, Atom id), or its link when it has none. */
  id: string;
  title: string;
  link: string;
  /** ISO time it was published, when the feed says. */
  published?: string;
  /** The first few lines, as plain text. */
  summary?: string;
  read?: boolean;
  /** The article it was kept as in Reader, once opened. */
  saved?: string;
}

export interface Feed {
  /** The feed's address, which is also its id. */
  id: string;
  url: string;
  title: string;
  /** The site the feed belongs to. */
  site?: string;
  /** ISO time it was last read. */
  checked?: string;
  /** Why the last read failed, until one works. */
  problem?: string;
  items: FeedItem[];
}

export interface Feeds { version: 1; feeds: Feed[] }

/** Items kept per feed: the newest, plus nothing older once read. */
export const KEEP_ITEMS = 60;
/** How long a feed is left before Reader reads it again by itself. */
export const CHECK_EVERY_MS = 30 * 60 * 1000;

export const noFeeds = (): Feeds => ({ version: 1, feeds: [] });

export function readFeeds(text: string): Feeds {
  try {
    const v = JSON.parse(text) as Partial<Feeds>;
    if (!v || !Array.isArray(v.feeds)) return noFeeds();
    const feeds = v.feeds.filter((f): f is Feed => !!f && typeof f.url === 'string' && typeof f.title === 'string' && Array.isArray(f.items))
      .map((f) => ({ ...f, id: f.url, items: f.items.filter((i) => i && typeof i.id === 'string' && typeof i.link === 'string') }));
    return { version: 1, feeds };
  } catch {
    return noFeeds();
  }
}

export const writeFeeds = (feeds: Feeds): string => `${JSON.stringify(feeds, null, 2)}\n`;

/** True when the text is an RSS, RSS 1.0 (RDF) or Atom feed rather than a page. */
export const isFeed = (text: string): boolean => /<(rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 4000));

const plainText = (html: string | undefined, max = 400): string | undefined => {
  if (!html) return undefined;
  // Feeds escape their HTML once more; what is left after decoding is markup to drop.
  const once = /&lt;[a-z/!]/i.test(html) ? decode(html) : html;
  const text = decode(once.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<\/?(p|div|br|li|ul|ol|h[1-6]|blockquote|tr|td|figure|figcaption)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, '')}…` : text;
};

const absolute = (link: string | undefined, base: string): string | undefined => {
  if (!link) return undefined;
  try {
    const u = new URL(link.trim(), base);
    return /^https?:$/.test(u.protocol) ? u.href : undefined;
  } catch {
    return undefined;
  }
};

const isoOf = (text: string | undefined): string | undefined => {
  if (!text) return undefined;
  const d = new Date(text.trim());
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};

/** An Atom entry's link: the alternate one (or one with no rel), not its comments or enclosure. */
function atomLink(xml: string): string | undefined {
  let fallback: string | undefined;
  for (const m of xml.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const href = attr(tag, 'link', 'href');
    if (!href) continue;
    const rel = attr(tag, 'link', 'rel') ?? 'alternate';
    if (rel === 'alternate') return href;
    fallback ??= rel === 'self' ? undefined : href;
  }
  return fallback;
}

/** A feed read into its title, site and items, newest first; a problem when it is not one. */
export function parseFeedXml(xml: string, url: string): { title: string; site?: string; items: FeedItem[] } | { problem: string } {
  if (!isFeed(xml)) return { problem: 'That address is not a feed.' };
  const atom = /<feed[\s>]/i.test(xml.slice(0, 4000)) && !/<rss[\s>]/i.test(xml.slice(0, 4000));
  const itemTag = atom ? 'entry' : 'item';
  const first = xml.search(new RegExp(`<${itemTag}[\\s>]`, 'i'));
  const head = first >= 0 ? xml.slice(0, first) : xml;
  const siteLink = absolute(atom ? atomLink(head) : tagText(head, 'link'), url);
  const items: FeedItem[] = [];
  for (const m of xml.matchAll(new RegExp(`<${itemTag}[\\s>]([\\s\\S]*?)</${itemTag}>`, 'gi'))) {
    const body = m[1]!;
    const link = absolute(atom ? atomLink(body) : (tagText(body, 'link') ?? (tagText(body, 'guid')?.startsWith('http') ? tagText(body, 'guid') : undefined)), url);
    if (!link) continue;
    const title = plainText(tagText(body, 'title'), 300) ?? link;
    items.push({
      id: (atom ? tagText(body, 'id') : tagText(body, 'guid')) ?? link,
      title,
      link,
      published: isoOf(atom ? (tagText(body, 'published') ?? tagText(body, 'updated')) : (tagText(body, 'pubDate') ?? tagText(body, 'dc:date'))),
      summary: plainText(atom ? (tagText(body, 'summary') ?? tagText(body, 'content')) : (tagText(body, 'description') ?? tagText(body, 'content:encoded'))),
    });
  }
  items.sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''));
  let host = '';
  try { host = new URL(siteLink ?? url).hostname.replace(/^www\./, ''); } catch { /* left empty */ }
  return { title: plainText(tagText(head, 'title'), 200) ?? (host || url), ...(siteLink ? { site: siteLink } : {}), items };
}

/** The feed a page names in its head (`<link rel="alternate" type="application/rss+xml">`), made absolute. */
export function discoverFeed(html: string, pageUrl: string): string | null {
  const head = html.slice(0, 200_000);
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = (attr(tag, 'link', 'rel') ?? '').toLowerCase().split(/\s+/);
    const type = (attr(tag, 'link', 'type') ?? '').toLowerCase();
    if (!rel.includes('alternate') || !/application\/(rss|atom|rdf)\+xml|application\/feed\+json/.test(type) || type.includes('json')) continue;
    const href = absolute(attr(tag, 'link', 'href'), pageUrl);
    if (href) return href;
  }
  return null;
}

/** A feed read again: items already there keep whether they were read; the newest KEEP_ITEMS stay. */
export function refreshFeed(old: Feed, fresh: { title: string; site?: string; items: FeedItem[] }, when: Date): Feed {
  const was = new Map(old.items.map((i) => [i.id, i]));
  const ids = new Set(fresh.items.map((i) => i.id));
  const items = [...fresh.items.map((i) => { const w = was.get(i.id); return w?.read || w?.saved ? { ...i, ...(w.read ? { read: true } : {}), ...(w.saved ? { saved: w.saved } : {}) } : i; }), ...old.items.filter((i) => !ids.has(i.id))]
    .sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''))
    .slice(0, KEEP_ITEMS);
  const { problem: _gone, ...rest } = old;
  return { ...rest, title: fresh.title || old.title, ...(fresh.site ? { site: fresh.site } : {}), checked: when.toISOString(), items };
}

/** A new feed to follow. Its items start read except the newest few, so following a site does not bring a hundred. */
export function newFeed(url: string, fresh: { title: string; site?: string; items: FeedItem[] }, when: Date, freshCount = 5): Feed {
  return { id: url, url, title: fresh.title, ...(fresh.site ? { site: fresh.site } : {}), checked: when.toISOString(), items: fresh.items.slice(0, KEEP_ITEMS).map((i, n) => (n < freshCount ? i : { ...i, read: true })) };
}

export const unreadOf = (feed: Feed): number => feed.items.filter((i) => !i.read).length;

export interface ListedItem extends FeedItem { feed: string; feedTitle: string }

/** The items to show: one feed's, or every feed's newest first. */
export function itemsOf(feeds: Feeds, which: string | 'all'): ListedItem[] {
  const chosen = which === 'all' ? feeds.feeds : feeds.feeds.filter((f) => f.id === which);
  return chosen.flatMap((f) => f.items.map((i) => ({ ...i, feed: f.id, feedTitle: f.title })))
    .sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''));
}

export function markRead(feeds: Feeds, feed: string, item: string, read = true): Feeds {
  return { ...feeds, feeds: feeds.feeds.map((f) => (f.id !== feed ? f : { ...f, items: f.items.map((i) => (i.id === item ? { ...i, read } : i)) })) };
}

export function markAllRead(feeds: Feeds, which: string | 'all'): Feeds {
  return { ...feeds, feeds: feeds.feeds.map((f) => (which !== 'all' && f.id !== which ? f : { ...f, items: f.items.map((i) => (i.read ? i : { ...i, read: true })) })) };
}

/** Feeds not read for CHECK_EVERY_MS. */
export const dueFeeds = (feeds: Feeds, now: Date): Feed[] => feeds.feeds.filter((f) => !f.checked || now.getTime() - new Date(f.checked).getTime() >= CHECK_EVERY_MS);

/** "3 h ago", "Yesterday", "4 Dec": when an item was published, short. */
export function ageWords(iso: string | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  const mins = Math.round((now.getTime() - d.getTime()) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60 && d.getDate() === now.getDate()) return `${Math.round(mins / 60)} h ago`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

/** An address typed into Follow: feed:// and bare names become https. */
export function feedAddress(typed: string): string | null {
  const t = typed.trim().replace(/^feed:\/\//i, 'https://');
  if (!t) return null;
  const withScheme = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    return /^https?:$/.test(u.protocol) && u.hostname ? u.href : null;
  } catch {
    return null;
  }
}

/** At most this many feeds come in from one OPML file. */
export const MAX_OPML_FEEDS = 500;

/** An attribute of an outline, decoded. */
function opmlAttr(tag: string, name: string): string | undefined {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return m ? decode(m[2] ?? m[3] ?? '') || undefined : undefined;
}

/** The feeds in an OPML file (what Feedly, Inoreader, NetNewsWire and the rest export): each outline with an xmlUrl, once. */
export function readOpml(xml: string): { url: string; title: string }[] {
  if (!/<opml[\s>]/i.test(xml.slice(0, 4000))) return [];
  const out: { url: string; title: string }[] = [];
  const seen = new Set<string>();
  for (const m of xml.matchAll(/<outline\b([^>]*)>/gi)) {
    const tag = m[1] ?? '';
    const raw = opmlAttr(tag, 'xmlUrl');
    const url = raw ? feedAddress(raw) : null;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = (opmlAttr(tag, 'title') ?? opmlAttr(tag, 'text') ?? '').trim() || new URL(url).hostname;
    out.push({ url, title: title.slice(0, 200) });
    if (out.length >= MAX_OPML_FEEDS) break;
  }
  return out;
}

const xmlText = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The feeds followed, as OPML 2.0, for another reader to bring in. */
export function writeOpml(feeds: Feeds, when: Date = new Date()): string {
  const lines = feeds.feeds.map((f) => `    <outline type="rss" text="${xmlText(f.title)}" title="${xmlText(f.title)}" xmlUrl="${xmlText(f.url)}"${f.site ? ` htmlUrl="${xmlText(f.site)}"` : ''}/>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n  <head>\n    <title>Feeds from Mobius Reader</title>\n    <dateCreated>${when.toUTCString()}</dateCreated>\n  </head>\n  <body>\n${lines.join('\n')}${lines.length ? '\n' : ''}  </body>\n</opml>\n`;
}
