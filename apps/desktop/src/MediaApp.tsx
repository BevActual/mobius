/**
 * Media (docs/design/new-apps.md, docs/agent/media.md): one library and player for the films, shows, music, podcasts
 * and audiobooks a person owns. The files stay in their folders; the shelves are worked out from their names and tags
 * (media-format.ts). Where each item was left, podcasts and playlists are kept in `media/library.json`.
 */
import { ELSEWHERE_WORDS, openElsewhere, windowPlays } from './clip-play';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { EmptyState } from './EmptyState';
import { MediaArt } from './MediaArt';
import type { MediaPlace, MediaState } from './media-state';
import {
  addToPlaylist, albumsOf, continuing, filmsOf, guessFilm, leftWords, shelfOf, showsOf, sleepWords, srtToVtt, timeWords, titleOf,
  type Album, type Library, type MediaItem, type Podcast, type Shelf,
} from './media-format';
import { AppMenu, AppSidebar, Button, Busy, Dialog, Menu, OneBarTools, PointMenu, SidebarRow, SidebarSearch, SidebarSection, ToolbarControls, useOneBar, type MenuEntry } from './ui';
import './media-app.css';

const SHELVES: { place: MediaPlace; label: string; icon: ReactNode }[] = [
  { place: 'continue', label: 'Continue', icon: <><circle cx="8" cy="8" r="5.5" /><path d="M6.800 5.800v4.400L10.300 8Z" /></> },
  { place: 'films', label: 'Films', icon: <><rect x="2.5" y="3.5" width="11" height="9" rx="1.5" /><path d="M5.500 3.500v9M10.500 3.500v9M2.500 8h3M10.500 8h3" /></> },
  { place: 'shows', label: 'Shows', icon: <><rect x="2.5" y="3.5" width="11" height="7.5" rx="1.5" /><path d="M5.500 13.500h5" /></> },
  { place: 'music', label: 'Music', icon: <><circle cx="5" cy="11.5" r="1.800" /><circle cx="11" cy="10.300" r="1.800" /><path d="M6.800 11.500V4l6-1.300v7.600" /></> },
  { place: 'audiobooks', label: 'Audiobooks', icon: <path d="M8 4.800C6.500 3.600 4.500 3.400 2.500 3.700v8.600c2-.3 4-.1 5.500 1.100 1.500-1.200 3.500-1.400 5.500-1.100V3.700c-2-.3-4-.1-5.500 1.100Zm0 0v8.600" /> },
  { place: 'podcasts', label: 'Podcasts', icon: <><circle cx="8" cy="7" r="1.5" /><path d="M8 9.500v4M5.300 9.800a4 4 0 1 1 5.400 0M3.800 12a6.500 6.500 0 1 1 8.400 0" /></> },
];
const ShelfIcon = ({ children }: { children: ReactNode }) => <svg className="side-icon" viewBox="0 0 16 16" aria-hidden="true">{children}</svg>;

function matches(item: MediaItem, q: string): boolean {
  if (!q) return true;
  return [titleOf(item), item.artist, item.album, item.show, item.key].some((v) => v?.toLowerCase().includes(q));
}

/** Each shelf's files, with the search applied. */
export function shelves(items: readonly MediaItem[], query: string): Record<Shelf, MediaItem[]> {
  const q = query.trim().toLowerCase();
  const out: Record<Shelf, MediaItem[]> = { films: [], shows: [], music: [], audiobooks: [], podcasts: [] };
  for (const it of items) if (matches(it, q)) out[shelfOf(it)].push(it);
  return out;
}

export function MediaSidebar({ media }: { media: MediaState }) {
  const on = useMemo(() => shelves(media.items, ''), [media.items]);
  const [menu, setMenu] = useState<{ x: number; y: number; label: string; entries: MenuEntry[] } | null>(null);
  const counts: Record<string, number> = {
    continue: continuing(media.library, media.items).length,
    films: on.films.length, shows: showsOf(on.shows).length, music: albumsOf(on.music, media.folders).length, audiobooks: albumsOf(on.audiobooks, media.folders).length, podcasts: media.library.podcasts.length,
  };
  const folderMenu = (i: number, name: string) => (e: ReactMouseEvent) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, label: name, entries: [{ label: 'Stop watching this folder', run: () => void media.removeFolder(i) }] });
  };
  const listMenu = (name: string) => (e: ReactMouseEvent) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, label: name, entries: [{ label: 'Delete playlist', run: () => { media.change({ ...media.library, playlists: media.library.playlists.filter((p) => p.name !== name) }); if (media.place === `playlist:${name}`) media.setPlace('continue'); } }] });
  };
  return (
    <AppSidebar label="Media" className="media-side">
      <SidebarSearch label="Search media" value={media.query} onChange={media.setQuery} />
      <SidebarSection title="Library">
        {SHELVES.map((s) => <SidebarRow key={s.place} icon={<ShelfIcon>{s.icon}</ShelfIcon>} label={s.label} count={counts[s.place]} current={media.place === s.place} onSelect={() => media.setPlace(s.place)} />)}
      </SidebarSection>
      <SidebarSection title="Playlists">
        {media.library.playlists.length === 0 && <li className="side-empty">No playlists yet.</li>}
        {media.library.playlists.map((p) => (
          <SidebarRow key={p.name} icon={<ShelfIcon><path d="M3 4.5h7M3 8h7M3 11.5h4M10.5 9.5v4l3-2Z" /></ShelfIcon>} label={p.name} count={p.items.length} current={media.place === `playlist:${p.name}`} onSelect={() => media.setPlace(`playlist:${p.name}`)} onContextMenu={listMenu(p.name)} />
        ))}
      </SidebarSection>
      <SidebarSection title="Folders" action={<button type="button" className="side-add" aria-label="Add a folder" title="Add a folder of films, music or audiobooks" onClick={() => void media.addFolder()}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg></button>}>
        {media.folders.length === 0 && <li className="side-empty">No folders yet.</li>}
        {media.folders.map((f, i) => (
          <SidebarRow key={f.path} icon={<ShelfIcon><path d="M2.5 4.5v7a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-5a1 1 0 0 0-1-1H8L6.5 3.5h-3a1 1 0 0 0-1 1Z" /></ShelfIcon>} label={f.name} sub={media.missing.includes(String(i)) ? 'Not there now' : f.path} title={f.path} onSelect={() => {}} onContextMenu={folderMenu(i, f.name)} />
        ))}
      </SidebarSection>
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.label} entries={menu.entries} onClose={() => setMenu(null)} />}
    </AppSidebar>
  );
}

/** What Mobius is asked, with the library and what is in it. */
export function mediaPrompt(words: string): string {
  return [
    `Help with the Media library: "${words.trim()}".`,
    'Read skills.read app:media for the format. The library is media/library.json. The files attached list every item as key | shelf | title | artist | album | year | minutes.',
    'To make a playlist, add {"name", "items": [keys]} to "playlists" (keys exactly as listed, in the order to play). Keep everything else in the library as it is.',
  ].join('\n');
}
export const MEDIA_IDEAS = ['Make a playlist for a long drive', 'A playlist of my jazz albums, oldest first', 'Which films have I not finished?', 'Make a playlist of short podcast episodes'];

/** The library's items as lines for Mobius: as many as fit. */
export function catalogue(items: readonly MediaItem[], max = 18_000): string {
  const lines: string[] = [];
  let size = 0;
  for (const it of items) {
    const year = it.year ?? (it.kind === 'video' ? (() => { const g = guessFilm(it.key); return g.kind === 'film' ? g.year : undefined; })() : undefined);
    const line = [it.key, shelfOf(it), titleOf(it), it.artist ?? it.show ?? '', it.album ?? '', year ?? '', it.duration ? Math.round(it.duration / 60) : ''].join(' | ');
    if (size + line.length + 1 > max) { lines.push(`… and ${items.length - lines.length} more`); break; }
    lines.push(line);
    size += line.length + 1;
  }
  return lines.join('\n');
}

const coverCache = new Map<string, Promise<string | null>>();
function coverOf(key: string): Promise<string | null> {
  let got = coverCache.get(key);
  if (!got) {
    got = (window.mobius.media?.cover(key) ?? Promise.resolve(null)).then((r) => (r && 'dataUrl' in r ? r.dataUrl : null)).catch(() => null);
    coverCache.set(key, got);
  }
  return got;
}

/** An item's own picture: undefined until it has been looked for, null when there is none. */
function usePicture(key: string | undefined): string | null | undefined {
  const [got, setGot] = useState<{ key: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    void coverOf(key).then((url) => { if (live) setGot({ key, url }); });
    return () => { live = false; };
  }, [key]);
  return got && got.key === key ? got.url : undefined;
}

/** The words on a cover drawn for an item that has no picture. */
const artName = (item: MediaItem) => (shelfOf(item) === 'music' ? item.album : item.show) ?? titleOf(item);

/** A tile's picture, read when the tile comes into view; one is drawn for a thing that has none. */
function Cover({ item, wide, name, by }: { item?: MediaItem | undefined; wide?: boolean; name?: string; by?: string | undefined }) {
  const [url, setUrl] = useState<string | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    setUrl(null);
    if (!item) return undefined;
    const el = box.current;
    if (!el) return undefined;
    let live = true;
    const io = new IntersectionObserver((seen) => {
      if (!seen.some((s) => s.isIntersecting)) return;
      io.disconnect();
      void coverOf(item.key).then((u) => { if (live) setUrl(u); });
    });
    io.observe(el);
    return () => { live = false; io.disconnect(); };
  }, [item]);
  return (
    <span ref={box} className="media-cover" data-wide={wide || undefined} aria-hidden="true">
      {url ? <img src={url} alt="" /> : <MediaArt name={name ?? (item ? artName(item) : '')} by={by ?? item?.artist} />}
    </span>
  );
}

function Tile({ title, sub, cover, onOpen, onMenu, progress, wide }: { /** On a row of mixed shapes: wide as a film is. */ wide?: boolean; title: string; sub?: string; cover: ReactNode; onOpen: () => void; onMenu?: (e: ReactMouseEvent) => void; progress?: number }) {
  return (
    <li className="media-tile" data-wide={wide || undefined}>
      <button type="button" className="media-tile-btn" onClick={onOpen} onContextMenu={onMenu} aria-label={sub ? `${title}, ${sub}` : title}>
        <span className="media-tile-cover">
          {cover}
          <span className="media-tile-play" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M7 4.500v11l9-5.500Z" /></svg></span>
          {progress !== undefined && progress > 0 && <span className="media-progress" aria-hidden="true"><i style={{ width: `${Math.min(100, progress * 100)}%` }} /></span>}
        </span>
        <span className="media-tile-title">{title}</span>
        {sub && <span className="media-tile-sub">{sub}</span>}
      </button>
    </li>
  );
}

const progressOf = (lib: Library, key: string) => { const p = lib.places[key]; return p?.length && !p.done ? p.at / p.length : undefined; };

export function MediaView({ media, onAsk }: { media: MediaState; onAsk?: (prompt: string, catalogue: string) => void }) {
  const one = useOneBar();
  const [following, setFollowing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [large, setLarge] = useState(false);
  // Scrolled past the picture at the top: the bar's buttons stand on the page again.
  const [past, setPast] = useState(false);
  useEffect(() => setPast(false), [media.place, media.open]);
  const [naming, setNaming] = useState<string[] | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; label: string; entries: MenuEntry[] } | null>(null);
  useEffect(() => { if (!media.message) return undefined; const t = setTimeout(() => media.setMessage(''), 5000); return () => clearTimeout(t); }, [media.message, media]);

  const on = useMemo(() => shelves(media.items, media.query), [media.items, media.query]);
  const lib = media.library;
  const itemMenu = (keys: string[], label: string) => (e: ReactMouseEvent) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, label, entries: [
      { label: 'Play', run: () => media.play(keys) },
      ...lib.playlists.map((p, i) => ({ label: `Add to ${p.name}`, run: () => media.change(addToPlaylist(lib, p.name, keys)), separated: i === 0 })),
      { label: 'Add to a new playlist…', run: () => setNaming(keys), separated: !lib.playlists.length },
    ] });
  };

  const entries: MenuEntry[] = [
    ...(onAsk ? [{ label: 'Media with Mobius…', run: () => setAsking(true) }] : []),
    { label: 'Add a folder…', run: () => void media.addFolder(), separated: !!onAsk },
    { label: 'Follow a podcast…', run: () => setFollowing(true) },
    { label: 'Look for new files', run: () => void media.refresh(), separated: true },
    { label: 'Check podcasts for new episodes', run: () => void media.checkFeeds() },
  ];

  const empty = media.ready && media.folders.length === 0 && lib.podcasts.length === 0 && media.items.length === 0;
  let body: ReactNode;
  if (!media.ready) body = <div className="media-wait"><Busy label="Looking through your folders" /></div>;
  else if (empty) body = <EmptyState app="media" title="No media yet" line="Add the folders your films, music and audiobooks are in, or follow a podcast. The files stay where they are." action={{ label: 'Add a folder', run: () => void media.addFolder() }} />;
  else if (media.place === 'continue') body = <ContinueShelf media={media} on={on} itemMenu={itemMenu} />;
  else if (media.place === 'films') body = <div className="media-page"><Grid label="Films" empty="No films in your folders.">{filmsOf(on.films).map((f) => { const g = guessFilm(f.key); return <Tile key={f.key} title={titleOf(f)} sub={[f.year ?? (g.kind === 'film' ? g.year : undefined), leftWords(lib.places[f.key])].filter(Boolean).join(' · ') || undefined} cover={<Cover item={f} wide />} progress={progressOf(lib, f.key)} onOpen={() => media.play([f.key])} onMenu={itemMenu([f.key], titleOf(f))} />; })}</Grid></div>;
  else if (media.place === 'shows') body = <ShowsShelf media={media} items={on.shows} itemMenu={itemMenu} />;
  else if (media.place === 'music' || media.place === 'audiobooks') body = <AlbumsShelf media={media} items={on[media.place]} books={media.place === 'audiobooks'} itemMenu={itemMenu} />;
  else if (media.place === 'podcasts') body = <PodcastsShelf media={media} onFollow={() => setFollowing(true)} />;
  else body = <PlaylistShelf media={media} name={media.place.slice('playlist:'.length)} />;

  const keys = (e: KeyboardEvent) => {
    if (!media.playing || (e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) { e.preventDefault(); media.toggle(); }
    else if (e.key === 'ArrowRight' && e.altKey) { e.preventDefault(); media.skip(30); }
    else if (e.key === 'ArrowLeft' && e.altKey) { e.preventDefault(); media.skip(-15); }
  };

  return (
    <section className="media-view" aria-label="Media" data-paused={media.paused || undefined} data-large={(large && media.playing?.kind === 'audio') || undefined} data-bleed={media.playing?.kind === 'video' || (large && media.playing) || (!past && !empty && media.place === 'continue' && !media.query.trim() && continuing(lib, media.items).length > 0) ? true : undefined} onKeyDown={keys}>
      {one && <OneBarTools app="media" add={[{ label: 'Folder…', run: () => void media.addFolder() }, { label: 'Podcast…', run: () => setFollowing(true) }]}
        name={[
          { label: 'Look for new files', run: () => void media.refresh() },
          { label: 'Check podcasts for new episodes', run: () => void media.checkFeeds() },
          ...(onAsk ? [{ label: 'Media with Mobius…', run: () => setAsking(true) }] : []),
        ]} />}
      {!one && <>
      <ToolbarControls label="Add">
        <button type="button" className="strip-btn bar-tool-btn" title="Add a folder of films, music or audiobooks" onClick={() => void media.addFolder()}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6.5V15a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1h-6L8.5 5H4a1 1 0 0 0-1 1.5Z" /><path d="M10 9.5v4M8 11.5h4" /></svg><span>Folder</span>
        </button>
        <button type="button" className="strip-btn bar-tool-btn" title="Follow a podcast by its feed address" onClick={() => setFollowing(true)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="9" r="2" /><path d="M6.5 12.5a5 5 0 1 1 7 0M4.2 14.8a8 8 0 1 1 11.6 0M10 11v6" /></svg><span>Podcast</span>
        </button>
      </ToolbarControls>
      {onAsk && <ToolbarControls label="Mobius">
        <button type="button" className="strip-btn bar-text-btn" title="Mobius makes playlists and finds things in your library" onClick={() => setAsking(true)}>With Mobius…</button>
      </ToolbarControls>}
      <AppMenu label="Media" entries={entries} />
      </>}

      {media.playing?.kind === 'video' && <Screen media={media} />}
      <div className="media-main" onScroll={(e) => { const under = e.currentTarget.scrollTop > 250; if (under !== past) setPast(under); }} data-under-film={media.playing?.kind === 'video' || undefined}>
        {media.truncated && <p className="media-note">Only the first 20,000 files are shown.</p>}
        {body}
      </div>
      {media.playing?.kind === 'audio' && large && <NowPlaying media={media} onClose={() => setLarge(false)} />}
      {media.playing && <PlayerBar media={media} large={large} onLarge={() => setLarge((l) => !l)} />}
      {media.playing?.kind === 'audio' && !windowPlays(media.playing.key) ? <Elsewhere media={media} className="media-toast media-elsewhere" /> : media.message && <p className="media-toast" role="status">{media.message}</p>}
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.label} entries={menu.entries} onClose={() => setMenu(null)} />}
      <FollowDialog open={following} onOpenChange={setFollowing} media={media} />
      <PlaylistDialog keys={naming} onClose={() => setNaming(null)} media={media} />
      <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => { setAsking(false); onAsk?.(mediaPrompt(words), catalogue(media.items)); }} />
    </section>
  );
}

function Grid({ label, empty, children }: { label: string; empty: string; children: ReactNode[] }) {
  return children.length ? <ul className="media-grid" aria-label={label}>{children}</ul> : <p className="media-empty">{empty}</p>;
}

type ItemMenu = (keys: string[], label: string) => (e: ReactMouseEvent) => void;

/** The one to go on with, large, over its own picture. */
function Hero({ media, item, onMenu }: { media: MediaState; item: MediaItem; onMenu: (e: ReactMouseEvent) => void }) {
  const url = usePicture(item.key);
  const what = shelfOf(item) === 'shows' ? item.show : item.artist;
  const progress = progressOf(media.library, item.key) ?? 0;
  return (
    <section className="media-hero" aria-label={`Continue ${titleOf(item)}`} data-wide={item.kind === 'video' || undefined} onContextMenu={onMenu}>
      <span className="media-hero-back" aria-hidden="true">{url ? <img src={url} alt="" /> : <MediaArt name={artName(item)} />}</span>
      <div className="media-hero-in">
        <Cover item={item} wide={item.kind === 'video'} />
        <div className="media-hero-words">
          {what && <span className="media-hero-over">{what}</span>}
          <h2>{titleOf(item)}</h2>
          <span className="media-hero-left"><span className="media-progress" aria-hidden="true"><i style={{ width: `${progress * 100}%` }} /></span>{leftWords(media.library.places[item.key])}</span>
          <button type="button" className="media-hero-go" onClick={() => media.play([item.key])}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 4v12l10-6Z" /></svg>{item.kind === 'video' ? 'Resume' : 'Go on listening'}</button>
        </div>
      </div>
    </section>
  );
}

function ContinueShelf({ media, on, itemMenu }: { media: MediaState; on: Record<Shelf, MediaItem[]>; itemMenu: ItemMenu }) {
  const all = useMemo(() => Object.values(on).flat(), [on]);
  const going = continuing(media.library, all);
  const recent = [...all].sort((a, b) => b.modified - a.modified).slice(0, 12);
  const tile = (it: MediaItem) => <Tile key={it.key} title={titleOf(it)} sub={leftWords(media.library.places[it.key]) || it.artist || it.show || it.album || undefined} cover={<Cover item={it} wide={it.kind === 'video'} />} wide={it.kind === 'video'} progress={progressOf(media.library, it.key)} onOpen={() => media.play([it.key])} onMenu={itemMenu([it.key], titleOf(it))} />;
  const [first, ...rest] = going;
  // Looking for something: what was found, not what to go on with.
  const hero = first && !media.query.trim() ? first : null;
  const more = hero ? rest : going;
  return (
    <>
      {hero && <Hero media={media} item={hero} onMenu={itemMenu([hero.key], titleOf(hero))} />}
      <div className="media-page" data-under-hero={hero ? true : undefined}>
        {more.length > 0 && <><h2 className="media-heading">{hero ? 'Also started' : 'Continue'}</h2><ul className="media-row" aria-label="Continue">{more.slice(0, 12).map(tile)}</ul></>}
        {recent.length > 0 && <><h2 className="media-heading">Recently added</h2><ul className="media-row" aria-label="Recently added">{recent.map(tile)}</ul></>}
        {recent.length === 0 && <p className="media-empty">{media.query.trim() ? 'Nothing matches.' : 'No files in your folders yet.'}</p>}
      </div>
    </>
  );
}

function ShowsShelf({ media, items, itemMenu }: { media: MediaState; items: MediaItem[]; itemMenu: ItemMenu }) {
  const shows = showsOf(items);
  const open = shows.find((s) => s.name === media.open);
  if (!open) {
    return <div className="media-page"><Grid label="Shows" empty="No shows in your folders.">{shows.map((s) => <Tile key={s.name} title={s.name} sub={`${s.items.length} episode${s.items.length === 1 ? '' : 's'}`} cover={<Cover item={s.items[0]!.item} name={s.name} wide />} onOpen={() => media.setOpen(s.name)} />)}</Grid></div>;
  }
  const keys = open.items.map((e) => e.item.key);
  // The first episode not played to the end is the one to go on with.
  const nextUp = open.items.findIndex((e) => !media.library.places[e.item.key]?.done);
  const seasons = [...new Set(open.items.map((e) => e.season))];
  return (
    <div className="media-page">
      <Back onBack={() => media.setOpen(null)} label="Shows" />
      <header className="media-head">
        <Cover item={open.items[0]!.item} name={open.name} wide />
        <div><h2>{open.name}</h2><p className="media-faint">{open.items.length} episode{open.items.length === 1 ? '' : 's'}</p>
          <Button kind="primary" onClick={() => media.play(keys, Math.max(0, nextUp))}>{nextUp > 0 ? 'Play next episode' : 'Play'}</Button></div>
      </header>
      {seasons.map((season) => (
        <section key={season} aria-label={season ? `Season ${season}` : 'Episodes'}>
          {seasons.length > 1 && <h3 className="media-heading">{season ? `Season ${season}` : 'Other'}</h3>}
          <ol className="media-tracks">
            {open.items.map((e, i) => e.season !== season ? null : (
              <Track key={e.item.key} number={e.episode || i + 1} title={e.title ?? `Episode ${e.episode}`} length={e.item.duration ?? media.library.places[e.item.key]?.length} done={media.library.places[e.item.key]?.done} left={leftWords(media.library.places[e.item.key])} current={media.playing?.key === e.item.key}
                onPlay={() => media.play(keys, i)} onMenu={itemMenu([e.item.key], e.title ?? titleOf(e.item))} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

function AlbumsShelf({ media, items, books, itemMenu }: { media: MediaState; items: MediaItem[]; books: boolean; itemMenu: ItemMenu }) {
  const albums = albumsOf(items, media.folders);
  const open = albums.find((a) => a.id === media.open);
  if (!open) {
    return <div className="media-page"><Grid label={books ? 'Audiobooks' : 'Albums'} empty={books ? 'No audiobooks yet. Files ending .m4b, or in a folder called Audiobooks, show here.' : 'No music in your folders.'}>
      {albums.map((a) => <Tile key={a.id} title={a.title} sub={[a.artist, a.year].filter(Boolean).join(' · ') || undefined} cover={<Cover item={items.find((i) => i.key === a.cover)} name={a.title} by={a.artist} />} onOpen={() => media.setOpen(a.id)} onMenu={itemMenu(a.items.map((i) => i.key), a.title)} progress={books ? bookProgress(media.library, a) : undefined} />)}
    </Grid></div>;
  }
  const keys = open.items.map((i) => i.key);
  const total = open.items.reduce((s, i) => s + (i.duration ?? 0), 0);
  const resume = books ? open.items.findIndex((i) => !media.library.places[i.key]?.done) : 0;
  return (
    <div className="media-page">
      <Back onBack={() => media.setOpen(null)} label={books ? 'Audiobooks' : 'Music'} />
      <header className="media-head">
        <Cover item={open.items.find((i) => i.key === open.cover)} name={open.title} by={open.artist} />
        <div><h2>{open.title}</h2><p className="media-faint">{[open.artist, open.year, books && open.items.length === 1 ? '' : `${open.items.length} ${books ? 'part' : 'song'}${open.items.length === 1 ? '' : 's'}`, total ? timeWords(total) : ''].filter(Boolean).join(' · ')}</p>
          <div className="media-actions">
            <Button kind="primary" onClick={() => media.play(keys, Math.max(0, resume))}>{books && resume > 0 ? 'Go on listening' : 'Play'}</Button>
            {!books && <Button onClick={() => media.play([...keys].sort(() => Math.random() - 0.5))}>Shuffle</Button>}
          </div></div>
      </header>
      {books && open.items.length === 1 ? <BookChapters media={media} item={open.items[0]!} /> : <ol className="media-tracks">
        {open.items.map((it, i) => <Track key={it.key} number={it.track ?? i + 1} title={titleOf(it)} sub={it.artist && it.artist !== open.artist ? it.artist : undefined} length={it.duration} done={books ? media.library.places[it.key]?.done : undefined} left={leftWords(media.library.places[it.key])} current={media.playing?.key === it.key} onPlay={() => media.play(keys, i)} onMenu={itemMenu([it.key], titleOf(it))} />)}
      </ol>}
    </div>
  );
}

/** A book that is one file (an .m4b, or an MP3 with chapters in it): its chapters, as a book of many files shows its parts. */
function BookChapters({ media, item }: { media: MediaState; item: MediaItem }) {
  const [chapters, setChapters] = useState<{ start: number; title: string }[] | null>(null);
  useEffect(() => {
    let live = true;
    void window.mobius.media?.chapters?.(item.key).then((r) => { if (live) setChapters(r && 'chapters' in r ? r.chapters : []); }).catch(() => { if (live) setChapters([]); });
    return () => { live = false; };
  }, [item.key]);
  const here = media.playing?.key === item.key;
  const place = media.library.places[item.key];
  if (!chapters?.length) {
    return <ol className="media-tracks"><Track number={1} title={titleOf(item)} length={item.duration} done={place?.done} left={leftWords(place)} current={here} onPlay={() => media.play([item.key])} /></ol>;
  }
  const end = item.duration ?? place?.length;
  return (
    <ol className="media-tracks" aria-label="Chapters">
      {chapters.map((c, i) => {
        const next = chapters[i + 1]?.start ?? end;
        const heard = !!place && (place.done || (place.at >= (next ?? Infinity)));
        return <Track key={`${i}:${c.start}`} number={i + 1} title={c.title} length={next !== undefined ? next - c.start : undefined} done={heard} current={here && media.chapter === i} onPlay={() => (here ? media.seek(c.start) : media.play([item.key], 0, c.start))} />;
      })}
    </ol>
  );
}

function bookProgress(lib: Library, a: Album): number | undefined {
  const total = a.items.reduce((s, i) => s + (i.duration ?? lib.places[i.key]?.length ?? 0), 0);
  if (!total) return undefined;
  const heard = a.items.reduce((s, i) => { const p = lib.places[i.key]; const len = i.duration ?? p?.length ?? 0; return s + (p?.done ? len : p?.at ?? 0); }, 0);
  return heard / total;
}

function PodcastsShelf({ media, onFollow }: { media: MediaState; onFollow: () => void }) {
  const shows = media.library.podcasts;
  const open = shows.find((s) => s.feed === media.open);
  const q = media.query.trim().toLowerCase();
  if (!open) {
    const shown = q ? shows.filter((s) => s.title.toLowerCase().includes(q)) : shows;
    return (
      <div className="media-page">
        {shows.length === 0 ? <div className="media-empty-block"><p className="media-empty">Follow a podcast by its feed address. Episodes are downloaded when you play them, and stay in Media's Podcasts folder.</p><Button kind="primary" onClick={onFollow}>Follow a podcast</Button></div>
          : <Grid label="Podcasts" empty="No podcasts match.">{shown.map((s) => <Tile key={s.feed} title={s.title} sub={s.author} cover={<Cover name={s.title} by={s.author} />} onOpen={() => media.setOpen(s.feed)} />)}</Grid>}
      </div>
    );
  }
  const episodes = q ? open.episodes.filter((e) => e.title.toLowerCase().includes(q)) : open.episodes;
  return (
    <div className="media-page">
      <Back onBack={() => media.setOpen(null)} label="Podcasts" />
      <header className="media-head media-head-plain">
        <div><h2>{open.title}</h2><p className="media-faint">{[open.author, `${open.episodes.length} episode${open.episodes.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</p>
          <div className="media-actions">
            <Button onClick={() => void media.checkFeeds()}>Check for new episodes</Button>
            <Button kind="quiet" onClick={() => { media.change({ ...media.library, podcasts: media.library.podcasts.filter((p) => p.feed !== open.feed) }); media.setOpen(null); }}>Stop following</Button>
          </div></div>
      </header>
      <ol className="media-tracks media-episodes">
        {episodes.map((e) => {
          const busy = media.downloading.has(e.id);
          const play = async () => {
            const key = e.file ?? (await media.download(open, e));
            if (key) media.play([key]);
          };
          return (
            <li key={e.id} className="media-track" data-current={(e.file && media.playing?.key === e.file) || undefined}>
              <button type="button" className="media-track-btn" onClick={() => void play()} disabled={busy}>
                <span className="media-track-title">{e.title}</span>
                <span className="media-track-sub">{[e.published ? new Date(e.published).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '', e.duration ? timeWords(e.duration) : '', busy ? 'Downloading…' : e.file ? (media.library.places[e.file]?.done ? 'Played' : leftWords(media.library.places[e.file]) || 'Downloaded') : ''].filter(Boolean).join(' · ')}</span>
                {e.about && <span className="media-track-about">{e.about}</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function PlaylistShelf({ media, name }: { media: MediaState; name: string }) {
  const list = media.library.playlists.find((p) => p.name === name);
  if (!list) return <p className="media-empty">That playlist is gone.</p>;
  const present = list.items.filter((k) => media.byKey.has(k));
  const remove = (i: number) => media.change({ ...media.library, playlists: media.library.playlists.map((p) => (p === list ? { ...p, items: p.items.filter((_, j) => j !== i) } : p)) });
  const total = present.reduce((s, k) => s + (media.byKey.get(k)?.duration ?? 0), 0);
  return (
    <div className="media-page">
      <header className="media-head media-head-plain">
        <div><h2>{list.name}</h2><p className="media-faint">{[`${list.items.length} item${list.items.length === 1 ? '' : 's'}`, total ? timeWords(total) : ''].filter(Boolean).join(' · ')}</p>
          <div className="media-actions"><Button kind="primary" disabled={!present.length} onClick={() => media.play(present)}>Play</Button><Button disabled={!present.length} onClick={() => media.play([...present].sort(() => Math.random() - 0.5))}>Shuffle</Button></div></div>
      </header>
      {list.items.length === 0 ? <p className="media-empty">Right-click a song, film or episode and add it here.</p> : (
        <ol className="media-tracks">
          {list.items.map((k, i) => {
            const it = media.byKey.get(k);
            return <Track key={`${k}-${i}`} number={i + 1} title={it ? titleOf(it) : k.split('/').pop() ?? k} sub={it ? it.artist ?? it.album : 'Not in your folders now'} length={it?.duration} current={media.playing?.key === k}
              onPlay={() => { if (it) media.play(present, present.indexOf(k)); }} onRemove={() => remove(i)} />;
          })}
        </ol>
      )}
    </div>
  );
}

function Back({ onBack, label }: { onBack: () => void; label: string }) {
  return <button type="button" className="media-back" onClick={onBack}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5" /></svg>{label}</button>;
}

function Track({ number, title, sub, length, done, left, current, onPlay, onMenu, onRemove }: { number: number; title: string; sub?: string; length?: number; done?: boolean; left?: string; current?: boolean; onPlay: () => void; onMenu?: (e: ReactMouseEvent) => void; onRemove?: () => void }) {
  return (
    <li className="media-track" data-current={current || undefined} data-done={done || undefined}>
      <button type="button" className="media-track-btn" onClick={onPlay} onContextMenu={onMenu}>
        <span className="media-track-no">{current ? <span className="media-bars" aria-label="Playing"><i /><i /><i /></span> : number}</span>
        <span className="media-track-title">{title}{sub && <span className="media-track-sub"> · {sub}</span>}</span>
        <span className="media-track-len">{left || (done ? 'Played' : timeWords(length))}</span>
      </button>
      {onRemove && <button type="button" className="media-track-remove" aria-label={`Take ${title} out of the playlist`} title="Take out of the playlist" onClick={onRemove}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg></button>}
    </li>
  );
}

/** The film, over the shelf, with its subtitles. */
/** What plays a file this window cannot: the computer's own player, after which Media stops. */
function Elsewhere({ media, className }: { media: MediaState; className: string }) {
  const open = () => {
    const key = media.playing?.key;
    if (key) void openElsewhere('@media', key).then((r) => { if (r.ok) media.stop(); else if (r.message) media.setMessage(r.message); });
  };
  return (
    <div className={className} role="status">
      <span>{ELSEWHERE_WORDS}</span>
      <button type="button" className="media-elsewhere-btn" onClick={open}>Open in your player</button>
    </div>
  );
}

function Screen({ media }: { media: MediaState }) {
  const key = media.playing?.key ?? '';
  const [tracks, setTracks] = useState<{ label: string; src: string }[]>([]);
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    setTracks([]);
    void window.mobius.media?.subtitles(key).then((r) => {
      if (!live || !r || !('tracks' in r)) return;
      setTracks(r.tracks.map((t) => {
        const src = URL.createObjectURL(new Blob([t.kind === 'srt' ? srtToVtt(t.text) : t.text], { type: 'text/vtt' }));
        made.push(src);
        return { label: t.label, src };
      }));
    });
    return () => { live = false; made.forEach((u) => URL.revokeObjectURL(u)); };
  }, [key]);
  // A film this window has no decoder for (H.264 in Chromium as shipped): say so on the screen and offer the
  // computer's own player, rather than a black screen that never starts.
  if (key && !windowPlays(key)) return <div className="media-screen"><Elsewhere media={media} className="media-elsewhere" /></div>;
  return (
    <div className="media-screen">
      <video ref={media.videoRef} controls playsInline aria-label={media.playing?.title ?? 'Film'}>
        {tracks.map((t, i) => <track key={t.src} kind="subtitles" label={t.label} src={t.src} default={i === 0 ? false : undefined} />)}
      </video>
    </div>
  );
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

/** What is playing, filling the page: its cover large over its own colors, and what comes next. Click the cover below, or Escape, to put it away. */
function NowPlaying({ media, onClose }: { media: MediaState; onClose: () => void }) {
  const it = media.byKey.get(media.playing!.key);
  const url = usePicture(it?.key);
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => { at.current?.focus({ preventScroll: true }); }, []);
  const next = media.queue.slice(media.queueAt + 1, media.queueAt + 31);
  const name = it ? artName(it) : media.playing!.title;
  return (
    <div ref={at} className="media-now" role="region" aria-label="Now playing" tabIndex={-1} data-paused={media.paused || undefined} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <span className="media-now-back" aria-hidden="true">{url ? <img src={url} alt="" /> : <MediaArt name={name} />}</span>
      <div className="media-now-in" data-list={media.chapters.length > 0 || next.length > 0 || undefined}>
        <div className="media-now-what">
          <Cover item={it} name={name} />
          <h2>{media.playing!.title}</h2>
          <p>{[it?.artist ?? it?.show, it?.album !== media.playing!.title ? it?.album : undefined].filter(Boolean).join(' · ')}</p>
        </div>
        {media.chapters.length > 0 ? (
          <section aria-label="Chapters"><h3>Chapters</h3><ol className="media-tracks">
            {media.chapters.map((c, i) => <Track key={`${i}:${c.start}`} number={i + 1} title={c.title} length={(media.chapters[i + 1]?.start ?? media.length) - c.start} current={i === media.chapter} onPlay={() => media.seek(c.start)} />)}
          </ol></section>
        ) : next.length > 0 && (
          <section aria-label="Up next"><h3>Up next</h3><ol className="media-tracks">
            {next.map((k, i) => { const x = media.byKey.get(k); return <Track key={`${k}:${i}`} number={i + 1} title={x ? titleOf(x) : k.split('/').pop() ?? k} sub={x?.artist} length={x?.duration} onPlay={() => media.play(media.queue, media.queueAt + 1 + i)} />; })}
          </ol></section>
        )}
      </div>
    </div>
  );
}

function PlayerBar({ media, large, onLarge }: { media: MediaState; large: boolean; onLarge: () => void }) {
  const p = media.playing!;
  const it = media.byKey.get(p.key);
  const after = media.queue.length - media.queueAt - 1;
  const ch = media.chapters;
  const here = media.chapter >= 0 ? ch[media.chapter] : undefined;
  const spoken = ch.length > 0 || (it && (shelfOf(it) === 'audiobooks' || shelfOf(it) === 'podcasts'));
  const more = after > 0 ? `${after} more after this` : '';
  const sub = here
    ? [here.title, `chapter ${media.chapter + 1} of ${ch.length}`, more]
    : [it?.artist ?? it?.show, it?.album, more];
  const chapterEntries: MenuEntry[] = ch.map((c, i) => ({ label: c.title, keys: timeWords(c.start), checked: i === media.chapter, run: () => media.seek(c.start) }));
  const sleepEntries: MenuEntry[] = [
    { label: 'Off', checked: !media.sleep, run: () => media.setSleep('off') },
    ...[15, 30, 45, 60].map((m, i) => ({ label: `In ${m} minutes`, separated: i === 0, run: () => media.setSleep(m) })),
    ...(ch.length ? [{ label: 'At the end of this chapter', separated: true, checked: !!media.sleep && 'end' in media.sleep && media.sleep.end === 'chapter', run: () => media.setSleep('chapter') }] : []),
    { label: p.kind === 'video' ? 'At the end of this' : spoken ? 'At the end of this one' : 'At the end of this song', separated: !ch.length, checked: !!media.sleep && 'end' in media.sleep && media.sleep.end === 'item', run: () => media.setSleep('item') },
  ];
  const nextWords = here && media.chapter < ch.length - 1 ? 'Next chapter' : 'Next';
  const previousWords = here ? 'Previous chapter' : 'Previous';
  return (
    <div className="media-player glass-over" role="region" aria-label="Player" data-film={p.kind === 'video' || undefined}>
      {p.kind === 'audio' && <button type="button" className="media-player-cover" aria-label="Now playing" aria-pressed={large} title={large ? 'Back to your library' : 'Show it large, with what comes next'} onClick={onLarge}><Cover item={it} /></button>}
      <div className="media-player-what">
        <span className="media-player-title">{p.title}</span>
        <span className="media-player-sub">{sub.filter(Boolean).join(' · ')}</span>
      </div>
      <div className="media-player-controls">
        {spoken && <button type="button" className="media-round media-skip" aria-label="Back 15 seconds" title="Back 15 seconds (Alt+Left)" onClick={() => media.skip(-15)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10a5.5 5.5 0 1 0 1.6-3.9M4.5 3.5v3h3" /></svg><span>15</span></button>}
        <button type="button" className="media-round" aria-label={previousWords} title={previousWords} onClick={media.previous}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 5v10M15 5l-7 5 7 5Z" /></svg></button>
        <button type="button" className="media-round media-play" aria-label={media.paused ? 'Play' : 'Pause'} title={media.paused ? 'Play (Space)' : 'Pause (Space)'} onClick={media.toggle}>
          {media.paused ? <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4.5v11l9-5.5Z" /></svg> : <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5v10M13 5v10" /></svg>}
        </button>
        <button type="button" className="media-round" aria-label={nextWords} title={nextWords} disabled={after <= 0 && nextWords === 'Next'} onClick={media.next}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M14 5v10M5 5l7 5-7 5Z" /></svg></button>
        {spoken && <button type="button" className="media-round media-skip" aria-label="On 30 seconds" title="On 30 seconds (Alt+Right)" onClick={() => media.skip(30)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9M15.5 3.5v3h-3" /></svg><span>30</span></button>}
      </div>
      <div className="media-player-time">
        <span>{timeWords(media.time)}</span>
        <input type="range" aria-label="Position" min={0} max={Math.max(1, media.length)} step={1} value={Math.min(media.time, media.length || media.time)} onChange={(e) => media.seek(Number(e.target.value))} />
        <span>{timeWords(media.length)}</span>
      </div>
      {ch.length > 0 && <Menu label="Chapters" entries={chapterEntries} side="top" trigger={<button type="button" className="media-pill" title="Chapters">Chapters</button>} />}
      <Menu label="Sleep timer" entries={sleepEntries} side="top" trigger={<button type="button" className="media-pill" data-on={media.sleep ? true : undefined} title="Stop playing after a while">{media.sleep ? `Sleep: ${sleepWords(media.sleep, Date.now())}` : 'Sleep'}</button>} />
      <select className="media-speed" aria-label="Speed" value={media.speed} onChange={(e) => media.setSpeed(Number(e.target.value))}>
        {SPEEDS.map((s) => <option key={s} value={s}>{s === 1 ? '1×' : `${s}×`}</option>)}
      </select>
      <button type="button" className="media-round" aria-label="Stop" title="Stop" onClick={media.stop}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg></button>
    </div>
  );
}

function FollowDialog({ open, onOpenChange, media }: { open: boolean; onOpenChange: (o: boolean) => void; media: MediaState }) {
  const [address, setAddress] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setAddress(''); setProblem(null); } }, [open]);
  const follow = async () => {
    setBusy(true);
    const p = await media.subscribe(address);
    setBusy(false);
    if (p) { setProblem(p); return; }
    onOpenChange(false);
    media.setPlace('podcasts');
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Follow a podcast" description="Paste the podcast's feed address (its RSS link, often under Subscribe or Share on the show's page)."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!address.trim() || busy} onClick={() => void follow()}>{busy ? 'Reading the feed…' : 'Follow'}</Button></>}>
      <label className="media-field">
        <span>Feed address</span>
        <input autoFocus value={address} placeholder="https://example.com/feed.xml" onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && address.trim()) { e.preventDefault(); void follow(); } }} />
      </label>
      {problem && <p className="media-problem" role="alert">{problem}</p>}
    </Dialog>
  );
}

function PlaylistDialog({ keys, onClose, media }: { keys: string[] | null; onClose: () => void; media: MediaState }) {
  const [name, setName] = useState('');
  useEffect(() => { if (keys) setName(''); }, [keys]);
  const taken = media.library.playlists.some((p) => p.name === name.trim());
  const make = () => {
    if (!keys || !name.trim() || taken) return;
    media.change(addToPlaylist(media.library, name.trim(), keys));
    onClose();
  };
  return (
    <Dialog open={keys !== null} onOpenChange={(o) => { if (!o) onClose(); }} title="New playlist"
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!name.trim() || taken} onClick={make}>Make playlist</Button></>}>
      <label className="media-field">
        <span>Name</span>
        <input autoFocus value={name} maxLength={80} placeholder="Long drive" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); make(); } }} />
      </label>
      {taken && <p className="media-problem">There is a playlist by that name.</p>}
    </Dialog>
  );
}

function AskDialog({ open, onOpenChange, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Media with Mobius" description="Say what you would like to watch or listen to. Mobius makes playlists from what is in your library."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="media-field">
        <span>What would you like?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="A calm playlist for working" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="media-ideas" role="group" aria-label="Ideas">
        {MEDIA_IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}
      </div>
    </Dialog>
  );
}
