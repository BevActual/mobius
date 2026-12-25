// Reader's feeds: the sites and newsletters you follow, listed in the tabs panel under Read later, and their new posts
// shown in Reader's page. Opening a post keeps it in the Reading list as just its words, as Save a link does.
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { saveToReader } from './Reader';
import { READING_LIST, articleFile, articleTitle } from './reader-format';
import { ageWords, discoverFeed, dueFeeds, feedAddress, isFeed, itemsOf, markAllRead, markRead, newFeed, noFeeds, parseFeedXml, readFeeds, readOpml, refreshFeed, unreadOf, writeFeeds, writeOpml, type Feed, type FeedItem, type Feeds, type ListedItem } from './reader-feeds';
import type { NotesState } from '../../../common/library/useNotes';
import { BAR_ICONS, ONE_BAR, OneTool, PointMenu, ToolbarControls, useOneBar, type BarTool } from '../../../ui';
import { isNotesFailure } from '@mobius/shared';

// ---- the store, shared by the tabs panel and the page --------------------------------------------------------------

/** What Reader's page shows instead of an article: every feed's posts, one feed's, or none (the article). */
export type FeedView = 'all' | string | null;
interface FeedsStore { feeds: Feeds; loaded: boolean; view: FeedView; following: boolean; checking: boolean; message: string }

let store: FeedsStore = { feeds: noFeeds(), loaded: false, view: null, following: false, checking: false, message: '' };
const listeners = new Set<() => void>();
const set = (change: Partial<FeedsStore>) => { store = { ...store, ...change }; listeners.forEach((l) => l()); };
let saving: Promise<unknown> = Promise.resolve();

function change(next: Feeds) {
  set({ feeds: next });
  const api = window.mobius.reading;
  const text = writeFeeds(next);
  saving = saving.then(() => api?.setFeeds?.(text)).then((r) => { if (r && !r.ok) set({ message: `Your feeds could not be kept: ${r.message}.` }); });
}

/** A feed's text from its address: a page that names its feed is followed to it. */
async function fetchFeedAt(url: string): Promise<{ url: string; feed: { title: string; site?: string; items: FeedItem[] } } | { problem: string }> {
  const media = window.mobius.media;
  if (!media) return { problem: 'Feeds are not available here.' };
  const got = await media.fetchFeed(url);
  if (isNotesFailure(got)) return { problem: `That address could not be read: ${got.message}.` };
  let at = url;
  let text = got.text;
  if (!isFeed(text)) {
    const named = discoverFeed(text, url);
    if (!named) return { problem: 'That page has no feed Reader can follow.' };
    const again = await media.fetchFeed(named);
    if (isNotesFailure(again)) return { problem: `Its feed could not be read: ${again.message}.` };
    at = named;
    text = again.text;
  }
  const feed = parseFeedXml(text, at);
  return 'problem' in feed ? feed : { url: at, feed };
}

export const feeds = {
  /** Reads the feeds file once, then reads any feed not read for half an hour. */
  async load() {
    if (store.loaded) { void feeds.check(); return; }
    const got = await window.mobius.reading?.feeds?.();
    set({ feeds: readFeeds(got?.text ?? ''), loaded: true });
    void feeds.check();
  },
  show(view: FeedView) { set({ view, following: false, message: '' }); },
  startFollowing() { set({ view: store.view ?? 'all', following: true, message: '' }); },
  stopFollowing() { set({ following: false, message: '' }); },
  /** Follows a site or feed; gives why it could not, or null. */
  async follow(typed: string): Promise<string | null> {
    const url = feedAddress(typed);
    if (!url) return 'That is not a web address.';
    if (store.feeds.feeds.some((f) => f.url === url)) return 'You already follow that feed.';
    const got = await fetchFeedAt(url);
    if ('problem' in got) return got.problem;
    if (store.feeds.feeds.some((f) => f.url === got.url)) { set({ view: got.url, following: false }); return null; }
    change({ ...store.feeds, feeds: [...store.feeds.feeds, newFeed(got.url, got.feed, new Date())] });
    set({ view: got.url, following: false, message: '' });
    return null;
  },
  /** Follows every feed in an OPML file from another reader (their posts come as each is read); says how it went. */
  importOpml(text: string): string {
    const listed = readOpml(text);
    if (listed.length === 0) return 'That file has no feeds in it (an OPML file from another feed reader).';
    const have = new Set(store.feeds.feeds.map((f) => f.url));
    const fresh = listed.filter((f) => !have.has(f.url));
    if (fresh.length) change({ ...store.feeds, feeds: [...store.feeds.feeds, ...fresh.map((f): Feed => ({ id: f.url, url: f.url, title: f.title, items: [] }))] });
    set({ view: 'all', following: false, message: '' });
    void feeds.check();
    const already = listed.length - fresh.length;
    if (fresh.length === 0) return listed.length === 1 ? 'You follow the feed in that file already.' : `You follow all ${listed.length} feeds in that file already.`;
    return `Following ${fresh.length === 1 ? '1 new feed' : `${fresh.length} new feeds`}${already ? `; ${already === 1 ? 'one was' : `${already} were`} followed already` : ''}.`;
  },
  /** Saves the feeds followed as OPML in Exports; says where, or why not. */
  async exportOpml(): Promise<string> {
    const api = window.mobius.reading?.exportFeeds;
    if (!api) return 'Exporting feeds needs the Mobius desktop app.';
    const done = await api(writeOpml(store.feeds));
    return done.ok ? `Saved ${store.feeds.feeds.length === 1 ? '1 feed' : `${store.feeds.feeds.length} feeds`} to ${done.path}.` : `The feeds could not be saved: ${done.message}.`;
  },
  /** Reads feeds again: the ones due, or every one (or one) when asked. */
  async check(which?: 'all' | string) {
    if (store.checking) return;
    const now = new Date();
    const chosen = which === undefined ? dueFeeds(store.feeds, now) : store.feeds.feeds.filter((f) => which === 'all' || f.id === which);
    if (chosen.length === 0) return;
    set({ checking: true });
    for (const old of chosen) {
      const got = await fetchFeedAt(old.url);
      const latest = store.feeds.feeds.find((f) => f.id === old.id);
      if (!latest) continue;
      const next = 'problem' in got ? { ...latest, checked: new Date().toISOString(), problem: got.problem } : refreshFeed(latest, got.feed, new Date());
      change({ ...store.feeds, feeds: store.feeds.feeds.map((f) => (f.id === old.id ? next : f)) });
    }
    set({ checking: false });
  },
  markRead(feed: string, item: string, read = true) { change(markRead(store.feeds, feed, item, read)); },
  markAllRead(which: 'all' | string) { change(markAllRead(store.feeds, which)); },
  unfollow(id: string) {
    change({ ...store.feeds, feeds: store.feeds.feeds.filter((f) => f.id !== id) });
    if (store.view === id) set({ view: 'all' });
  },
  /** Opens a post: kept in the Reading list as just its words (or as the feed's lines when the page will not load). */
  async open(reading: NotesState, item: ListedItem): Promise<void> {
    set({ message: '' });
    const known = item.saved && reading.notebooks.some((nb) => nb.pages.some((pg) => pg.path === item.saved));
    let path = known ? item.saved! : null;
    if (!path) {
      const done = await saveToReader(reading, item.link);
      if (done.ok) path = done.path;
      else if (item.summary) {
        const folder = reading.notebooks.find((nb) => nb.name === READING_LIST)?.name ?? (await reading.createNotebook(READING_LIST));
        if (folder) path = await reading.createPage(folder, articleTitle(item.title, item.link), articleFile({ url: item.link, title: item.title, text: `${item.summary}\n\n[Read the whole post](${item.link})` }));
      }
      if (!path) { set({ message: done.ok ? 'The post could not be kept.' : done.message }); return; }
    }
    change({ ...store.feeds, feeds: store.feeds.feeds.map((f) => (f.id !== item.feed ? f : { ...f, items: f.items.map((i) => (i.id === item.id ? { ...i, read: true, saved: path! } : i)) })) });
    set({ view: null });
    await reading.open(path, item.title);
  },
};

export function useFeeds(): FeedsStore {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => store);
}

// ---- the tabs panel's Feeds section --------------------------------------------------------------------------------

const CHECK_NOW = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M16 10a6 6 0 1 1-1.8-4.3M16 3v4h-4" /></svg>;
const BRING_IN = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.5v9M6.5 9l3.5 3.5L13.500 9M4 13v3.500h12V13" /></svg>;
const SEND_OUT = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 12.500v-9M6.500 7 10 3.500 13.500 7M4 13v3.500h12V13" /></svg>;
const PlusGlyph = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>;
const FeedGlyph = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 9a6 6 0 0 1 6 6M5 5a10 10 0 0 1 10 10" /><circle cx="5.5" cy="14.5" r="1" /></svg>;

/** Feeds, under Read later: every feed's new posts, then each feed with how many are new. */
export function FeedsSection({ inReader, onShow }: { inReader: boolean; /** Brings Reader up (the panel is the Browser's too). */ onShow: () => void }) {
  const s = useFeeds();
  const [menu, setMenu] = useState<{ x: number; y: number; feed: Feed } | null>(null);
  useEffect(() => { void feeds.load(); }, []);
  if (!s.loaded || (s.feeds.feeds.length === 0 && !inReader)) return null;
  const total = s.feeds.feeds.reduce((n, f) => n + unreadOf(f), 0);
  const go = (view: FeedView) => { feeds.show(view); onShow(); };
  const current = (view: FeedView) => (inReader && s.view === view ? 'page' as const : undefined);
  return (
    <section className="ui-side-section read-later reader-feeds-side">
      <div className="side-head">
        <span className="side-title">Feeds</span>
        <button type="button" className="side-add" aria-label="Follow a site" title="Follow a site or newsletter by its feed" onClick={() => { feeds.startFollowing(); onShow(); }}><PlusGlyph /></button>
      </div>
      <ul className="tabs" role="list" aria-label="Feeds">
        {s.feeds.feeds.length === 0
          ? <li className="side-empty">Follow a site and its new posts show here.</li>
          : (
            <li className="tab" aria-current={current('all')}>
              <button type="button" className="tab-main" onClick={() => go('all')} aria-label={`All feeds, ${total} new`}>
                <span className="tab-icon read-later-icon" aria-hidden="true"><FeedGlyph /></span>
                <span className="tab-title">All feeds</span>
                {total > 0 && <span className="reader-feed-count" aria-hidden="true">{total}</span>}
              </button>
            </li>
          )}
        {s.feeds.feeds.map((f) => {
          const n = unreadOf(f);
          return (
            <li key={f.id} className="tab" aria-current={current(f.id)}>
              <button type="button" className="tab-main" title={f.problem ? `${f.title}\n${f.problem}` : f.url} aria-label={`${f.title}, ${n} new`} onClick={() => go(f.id)}
                onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, feed: f }); }}>
                <span className="tab-icon read-later-icon reader-feed-letter" aria-hidden="true">{(f.title.trim()[0] ?? '?').toUpperCase()}</span>
                <span className="tab-title">{f.title}</span>
                {f.problem ? <span className="reader-feed-problem" aria-hidden="true">!</span> : n > 0 && <span className="reader-feed-count" aria-hidden="true">{n}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.feed.title} onClose={() => setMenu(null)} entries={[
        { label: 'Check now', run: () => void feeds.check(menu.feed.id) },
        { label: 'Mark all as read', run: () => feeds.markAllRead(menu.feed.id) },
        { label: 'Unfollow', danger: true, run: () => feeds.unfollow(menu.feed.id) },
      ]} />}
    </section>
  );
}

// ---- Reader's page while a feed is shown ---------------------------------------------------------------------------

/** The posts of every feed or one, newest first, with Follow a site at the top when asked. */
export function FeedsView({ reading, tab }: { reading: NotesState; tab: { url: string; title: string } | null }) {
  const s = useFeeds();
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const opmlPicker = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  useEffect(() => { if (s.following) window.setTimeout(() => field.current?.focus(), 0); }, [s.following]);
  const view = s.view ?? 'all';
  const feed = view === 'all' ? null : s.feeds.feeds.find((f) => f.id === view) ?? null;
  const items = itemsOf(s.feeds, feed ? feed.id : 'all');
  const fresh = items.filter((i) => !i.read).length;
  const follow = async (typed: string) => {
    setBusy(true);
    setProblem('');
    const why = await feeds.follow(typed);
    setBusy(false);
    if (why) setProblem(why); else setAddress('');
  };
  const submit = (e: FormEvent) => { e.preventDefault(); if (address.trim()) void follow(address); };
  const one = useOneBar();
  const none = s.feeds.feeds.length === 0;
  const tools: BarTool[] = [
    { label: 'Follow', title: 'Follow a site or newsletter', icon: <PlusGlyph />, run: () => feeds.startFollowing() },
    { label: s.checking ? 'Checking…' : 'Check now', title: 'Read the feeds again now', icon: CHECK_NOW, disabled: s.checking || none, run: () => void feeds.check(feed ? feed.id : 'all') },
    { label: 'Mark all as read', title: 'Mark all as read', icon: BAR_ICONS.markRead, disabled: fresh === 0, run: () => feeds.markAllRead(feed ? feed.id : 'all') },
    { label: 'Bring in…', title: 'Follow the feeds in an OPML file from another reader (Feedly, Inoreader, NetNewsWire…)', icon: BRING_IN, run: () => opmlPicker.current?.click() },
    { label: 'Export feeds', title: 'Save the feeds you follow as an OPML file in Exports, for another reader', icon: SEND_OUT, disabled: none, run: () => void feeds.exportOpml().then(setNote) },
  ];
  const open = (item: ListedItem) => { setBusy(true); void feeds.open(reading, item).finally(() => setBusy(false)); };
  return (
    <section className="reader-page reader-feeds" aria-label="Reader">
      <ToolbarControls label="Reader" {...(one ? { tab: ONE_BAR } : {})}>
        {one ? tools.map((tool) => <OneTool key={tool.label} tool={tool} />) : tools.map(({ label, title, icon, run, disabled }) => (
          <button key={label} type="button" className="strip-btn bar-tool-btn" disabled={disabled} title={title} onClick={run}>{label === 'Follow' && icon}<span>{label}</span></button>
        ))}
        <input ref={opmlPicker} type="file" accept=".opml,.xml,text/x-opml,text/xml" hidden aria-hidden="true" data-opml onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && f.size <= 4_000_000) void f.text().then((t) => setNote(feeds.importOpml(t))); else if (f) setNote('That file is too big.'); }} />
      </ToolbarControls>
      {(s.following || s.feeds.feeds.length === 0) && (
        <form className="reader-save" onSubmit={submit} aria-label="Follow a site" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); feeds.stopFollowing(); setProblem(''); } }}>
          <input ref={field} aria-label="Site or feed to follow" placeholder="A site, blog or newsletter's address" value={address} maxLength={2000} onChange={(e) => setAddress(e.target.value)} disabled={busy} />
          <button type="submit" className="btn primary" disabled={!address.trim() || busy}>{busy ? 'Following…' : 'Follow'}</button>
          {tab && /^https?:/i.test(tab.url) && <button type="button" className="btn" disabled={busy} title={tab.url} onClick={() => void follow(tab.url)}>Follow this tab's site</button>}
        </form>
      )}
      {(problem || s.message) && <p className="reader-message" role="alert">{problem || s.message}</p>}
      {note && !problem && !s.message && <p className="reader-message" role="status">{note}</p>}
      <div className="reader-feed-scroll">
        <header className="reader-feed-head">
          <h1>{feed ? feed.title : 'All feeds'}</h1>
          <p>{[fresh > 0 ? `${fresh} new` : 'Nothing new', feed?.site ? new URL(feed.site).hostname.replace(/^www\./, '') : null, feed?.problem ?? null].filter(Boolean).join(' · ')}</p>
        </header>
        {items.length === 0
          ? <p className="reader-feed-empty">{s.feeds.feeds.length === 0 ? 'Follow a site, blog or newsletter by its address. Reader finds its feed and shows new posts here; opening one keeps just its words in your Reading list.' : 'No posts yet.'}</p>
          : (
            <ul className="reader-feed-items" aria-label="Posts">
              {items.map((i) => (
                <li key={`${i.feed} ${i.id}`} data-read={i.read ? 'true' : 'false'}>
                  <button type="button" className="reader-feed-item" disabled={busy} onClick={() => open(i)}>
                    <span className="reader-feed-title">{i.title}</span>
                    <span className="reader-feed-meta">{[view === 'all' ? i.feedTitle : null, ageWords(i.published)].filter(Boolean).join(' · ')}</span>
                    {i.summary && <span className="reader-feed-summary">{i.summary}</span>}
                  </button>
                  <button type="button" className="reader-feed-mark" aria-label={i.read ? `Mark “${i.title}” as new` : `Mark “${i.title}” as read`} title={i.read ? 'Mark as new' : 'Mark as read'} onClick={() => feeds.markRead(i.feed, i.id, !i.read)}>
                    <span className="reader-feed-dot" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          )}
      </div>
    </section>
  );
}
