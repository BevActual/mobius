/**
 * Media (docs/design/new-apps.md, docs/agent/media.md): the library and what the window works out from the files.
 *
 * The files stay in the folders the person added; the host lists them with what their own tags say (`MediaItem`).
 * `media/library.json` holds the rest: podcast subscriptions and their episodes, where each item was left (`places`,
 * by key) and playlists (keys in order). A key is `<folder number>/<path in it>`, or `p/<show>/<file>` for a downloaded
 * podcast episode.
 */

export type MediaKind = 'video' | 'audio';

/** One file the host found, with what its tags say. */
export interface MediaItem {
  key: string;
  kind: MediaKind;
  size: number;
  /** Last changed, in ms since 1970. */
  modified: number;
  title?: string;
  artist?: string;
  albumArtist?: string;
  album?: string;
  track?: number;
  disc?: number;
  year?: number;
  genre?: string;
  show?: string;
  /** Whether the file carries its own picture. */
  cover?: boolean;
  /** Seconds, when the host could read it. */
  duration?: number;
}

export interface Episode {
  /** The feed's guid, else the enclosure's address. */
  id: string;
  title: string;
  url: string;
  type?: string;
  /** ISO date. */
  published?: string;
  /** Seconds. */
  duration?: number;
  about?: string;
  /** Its key once downloaded. */
  file?: string;
}

export interface Podcast {
  feed: string;
  title: string;
  author?: string;
  image?: string;
  /** When the feed was last read, ISO. */
  checked?: string;
  episodes: Episode[];
}

export interface Place {
  /** Seconds in. */
  at: number;
  /** The item's length in seconds, as the player found it. */
  length?: number;
  /** Played to the end (or near it). */
  done?: boolean;
  /** When it was last played, ISO. */
  played?: string;
}

export interface Playlist {
  name: string;
  items: string[];
}

export interface Library {
  version: 1;
  podcasts: Podcast[];
  places: Record<string, Place>;
  playlists: Playlist[];
}

export interface MediaFolder {
  path: string;
  name: string;
}

export const EMPTY_LIBRARY: Library = { version: 1, podcasts: [], places: {}, playlists: [] };

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Reads a library leniently: whatever is not understood is left out, never an error. */
export function parseLibrary(text: string): Library {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ...EMPTY_LIBRARY, places: {} }; }
  const o = obj(raw) ?? {};
  const podcasts: Podcast[] = (Array.isArray(o.podcasts) ? o.podcasts : []).flatMap((p): Podcast[] => {
    const q = obj(p);
    const feed = str(q?.feed);
    if (!q || !feed) return [];
    const episodes = (Array.isArray(q.episodes) ? q.episodes : []).flatMap((e): Episode[] => {
      const x = obj(e);
      const url = str(x?.url);
      if (!x || !url) return [];
      return [{ id: str(x.id) ?? url, title: str(x.title) ?? 'Episode', url, type: str(x.type), published: str(x.published), duration: num(x.duration), about: str(x.about), file: str(x.file) }];
    });
    return [{ feed, title: str(q.title) ?? feed, author: str(q.author), image: str(q.image), checked: str(q.checked), episodes }];
  });
  const places: Record<string, Place> = {};
  for (const [key, v] of Object.entries(obj(o.places) ?? {})) {
    const p = obj(v);
    const at = num(p?.at);
    if (!p || at === undefined) continue;
    places[key] = { at: Math.max(0, at), length: num(p.length), done: p.done === true || undefined, played: str(p.played) };
  }
  const playlists: Playlist[] = (Array.isArray(o.playlists) ? o.playlists : []).flatMap((p): Playlist[] => {
    const q = obj(p);
    const name = str(q?.name);
    if (!q || !name) return [];
    return [{ name, items: (Array.isArray(q.items) ? q.items : []).filter((k): k is string => typeof k === 'string') }];
  });
  return { version: 1, podcasts, places, playlists };
}

/** The library as it is kept: two-space JSON, empty fields left out. */
export function writeLibrary(lib: Library): string {
  return `${JSON.stringify(lib, null, 2)}\n`;
}

/** A key's file name, without its folder. */
export function fileName(key: string): string {
  return key.split('/').pop() ?? key;
}

/** A key's file name without its extension. */
export function stemOf(key: string): string {
  return fileName(key).replace(/\.[^.]+$/, '');
}

export type FilmGuess = { kind: 'episode'; show: string; season: number; episode: number; title?: string } | { kind: 'film'; title: string; year?: number };

const tidy = (s: string) => s.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').replace(/[\s-]+$/, '').replace(/^[\s-]+/, '').trim();
const NOISE = /\b(2160p|1080p|720p|480p|4k|uhd|hdr|bluray|blu ray|brrip|bdrip|web ?dl|webrip|hdtv|dvdrip|x264|x265|h ?264|h ?265|hevc|aac|ac3|dts|remux|proper|repack|extended|unrated)\b.*$/i;

/** What a video file's name says it is: an episode of a show ("Show S01E02", "Show 1x02") or a film ("Film (1999)"). */
export function guessFilm(key: string): FilmGuess {
  const name = stemOf(key);
  const ep = /^(.*?)[\s._-]*(?:s(\d{1,2})[\s._-]?e(\d{1,3})|(\d{1,2})x(\d{2,3}))(.*)$/i.exec(name);
  if (ep) {
    let show = tidy(ep[1]!);
    // A show's episodes are often only numbered, in a folder named after the show.
    if (!show) {
      const parts = key.split('/');
      const up = parts.slice(1, -1).reverse().find((p) => !/^(season|series|s)\s*\d+$/i.test(p.trim()));
      show = up ? tidy(up) : 'Show';
    }
    const rest = tidy(ep[6]!.replace(NOISE, ''));
    return { kind: 'episode', show, season: Number(ep[2] ?? ep[4]), episode: Number(ep[3] ?? ep[5]), title: rest || undefined };
  }
  const year = /^(.*?)[\s._-]*[([]?((?:19|20)\d{2})[)\]]?(?:[\s._-].*)?$/.exec(name);
  if (year && tidy(year[1]!)) return { kind: 'film', title: tidy(year[1]!), year: Number(year[2]) };
  return { kind: 'film', title: tidy(name.replace(NOISE, '')) || name };
}

export type Shelf = 'films' | 'shows' | 'music' | 'podcasts' | 'audiobooks';

/** Which shelf a file sits on. */
export function shelfOf(item: MediaItem): Shelf {
  if (item.key.startsWith('p/')) return 'podcasts';
  if (item.kind === 'video') return item.show || guessFilm(item.key).kind === 'episode' ? 'shows' : 'films';
  const lower = item.key.toLowerCase();
  if (lower.endsWith('.m4b') || /(^|\/)(audio ?books?|audiobooks?)\//.test(lower) || /audio ?book/i.test(item.genre ?? '')) return 'audiobooks';
  return 'music';
}

/** What a file is called on screen: its title tag, else what its name says. */
export function titleOf(item: MediaItem): string {
  if (item.title) return item.title;
  if (item.kind === 'video') {
    const g = guessFilm(item.key);
    return g.kind === 'film' ? g.title : g.title ?? `Episode ${g.episode}`;
  }
  return tidy(stemOf(item.key).replace(/^\d{1,3}[\s._-]+/, '')) || stemOf(item.key);
}

export interface Album {
  /** `<artist>\n<album>`, stable for keys and selection. */
  id: string;
  title: string;
  artist: string;
  year?: number;
  /** The track whose picture stands for the album. */
  cover?: string;
  items: MediaItem[];
}

const folderOf = (key: string) => key.split('/').slice(0, -1).join('/');
const byTrack = (a: MediaItem, b: MediaItem) => (a.disc ?? 1) - (b.disc ?? 1) || (a.track ?? 9999) - (b.track ?? 9999) || a.key.localeCompare(b.key, undefined, { numeric: true });

/** The name of the folder a file is in: its own folder, or for a file at the top of one of the person's folders,
 * that folder's name (keys start with the folder's number, which is no name to show). */
function placeName(key: string, folders: readonly MediaFolder[]): string {
  const parts = key.split('/').slice(0, -1);
  if (parts.length > 1) return parts[parts.length - 1]!;
  const n = Number(parts[0]);
  return (Number.isInteger(n) ? folders[n]?.name : undefined) || 'Songs';
}

/** Songs (or a book's chapters) gathered into albums: by the album tag, else by the folder they are in. */
export function albumsOf(items: readonly MediaItem[], folders: readonly MediaFolder[] = []): Album[] {
  const by = new Map<string, MediaItem[]>();
  for (const it of items) {
    const album = it.album ?? placeName(it.key, folders);
    const artist = it.albumArtist ?? (it.album ? it.artist : undefined) ?? '';
    const id = it.album ? `${artist}\n${album}` : `\n${folderOf(it.key)}`;
    const list = by.get(id) ?? [];
    list.push(it);
    by.set(id, list);
  }
  return [...by.entries()].map(([id, list]) => {
    list.sort(byTrack);
    const first = list[0]!;
    const artists = new Set(list.map((i) => i.albumArtist ?? i.artist).filter(Boolean));
    return {
      id,
      title: first.album ?? placeName(first.key, folders),
      artist: first.albumArtist ?? (artists.size === 1 ? [...artists][0]! : artists.size > 1 ? 'Various artists' : ''),
      year: list.find((i) => i.year)?.year,
      cover: list.find((i) => i.cover)?.key ?? first.key,
      items: list,
    };
  }).sort((a, b) => a.artist.localeCompare(b.artist) || a.title.localeCompare(b.title));
}

export interface Show {
  name: string;
  /** Episodes in order of season and number. */
  items: { item: MediaItem; season: number; episode: number; title?: string }[];
}

/** A show's episodes together, in order. */
export function showsOf(items: readonly MediaItem[]): Show[] {
  const by = new Map<string, Show>();
  for (const item of items) {
    const g = guessFilm(item.key);
    const name = item.show ?? (g.kind === 'episode' ? g.show : 'Other videos');
    const season = g.kind === 'episode' ? g.season : 0;
    const episode = g.kind === 'episode' ? g.episode : item.track ?? 0;
    const show = by.get(name.toLowerCase()) ?? { name, items: [] };
    show.items.push({ item, season, episode, title: item.title ?? (g.kind === 'episode' ? g.title : undefined) });
    by.set(name.toLowerCase(), show);
  }
  for (const s of by.values()) s.items.sort((a, b) => a.season - b.season || a.episode - b.episode || a.item.key.localeCompare(b.item.key));
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Films by title. */
export function filmsOf(items: readonly MediaItem[]): MediaItem[] {
  return [...items].sort((a, b) => titleOf(a).localeCompare(titleOf(b)));
}

/** Items started and not finished, the last played first: what "Continue" shows. */
export function continuing(lib: Library, items: readonly MediaItem[]): MediaItem[] {
  return items
    .filter((i) => { const p = lib.places[i.key]; return p && !p.done && p.at > 5; })
    .sort((a, b) => (lib.places[b.key]!.played ?? '').localeCompare(lib.places[a.key]!.played ?? ''));
}

/** Where to start an item: where it was left, unless it was finished. */
export function startAt(lib: Library, key: string): number {
  const p = lib.places[key];
  return p && !p.done ? p.at : 0;
}

/** The library with where an item was left. Within the last 30 seconds (or 2%) counts as played to the end. */
export function leftAt(lib: Library, key: string, at: number, length: number | undefined, when: Date, ended = false): Library {
  const done = ended || (length !== undefined && length > 0 && at >= length - Math.max(30, length * 0.02) && length > 60) || undefined;
  return { ...lib, places: { ...lib.places, [key]: { at: done ? 0 : Math.round(at), length: length !== undefined && Number.isFinite(length) ? Math.round(length) : undefined, done, played: when.toISOString() } } };
}

/** Seconds as "4:05" or "1:02:03". */
export function timeWords(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** How much is left, in words: "35 min left". */
export function leftWords(place: Place | undefined): string {
  if (!place?.length || place.done || place.at < 5) return '';
  const left = Math.max(0, place.length - place.at);
  return left >= 3600 ? `${Math.floor(Math.round(left / 60) / 60)} h${Math.round(left / 60) % 60 ? ` ${Math.round(left / 60) % 60} min` : ''} left` : `${Math.max(1, Math.round(left / 60))} min left`;
}

// ---- podcasts -------------------------------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decode(text: string): string {
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(text);
  if (cdata) return cdata[1]!.trim();
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
    return ENTITIES[e.toLowerCase()] ?? all;
  }).trim();
}

export const tagText = (xml: string, tag: string): string | undefined => {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(xml);
  return m ? decode(m[1]!) || undefined : undefined;
};
export const attr = (xml: string, tag: string, name: string): string | undefined => {
  const m = new RegExp(`<${tag}\\b[^>]*?\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(xml);
  return m ? decode(m[2] ?? m[3] ?? '') || undefined : undefined;
};
const plain = (html: string | undefined) => html?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600) || undefined;

/** An iTunes duration ("1:02:03", "62:03" or "3723") in seconds. */
export function durationOf(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const parts = text.trim().split(':').map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return undefined;
  return parts.reduce((s, n) => s * 60 + n, 0);
}

/** A podcast's RSS feed read into a show and its episodes, newest first; a problem when it is not one. */
export function parseFeed(xml: string, feed: string): Podcast | { problem: string } {
  if (!/<rss[\s>]/i.test(xml) || !/<channel[\s>]/i.test(xml)) return { problem: 'That address is not a podcast feed.' };
  const firstItem = xml.search(/<item[\s>]/i);
  const head = firstItem >= 0 ? xml.slice(0, firstItem) : xml;
  const title = tagText(head, 'title') ?? feed;
  const image = attr(head, 'itunes:image', 'href') ?? (tagText(head, 'image') ? tagText(tagText(head, 'image') ?? '', 'url') : undefined);
  const author = tagText(head, 'itunes:author') ?? tagText(head, 'author');
  const episodes: Episode[] = [];
  for (const m of xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)) {
    const item = m[1]!;
    const url = attr(item, 'enclosure', 'url');
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const date = tagText(item, 'pubDate');
    const when = date ? new Date(date) : null;
    episodes.push({
      id: tagText(item, 'guid') ?? url,
      title: plain(tagText(item, 'title')) ?? 'Episode',
      url,
      type: attr(item, 'enclosure', 'type'),
      published: when && !Number.isNaN(when.getTime()) ? when.toISOString() : undefined,
      duration: durationOf(tagText(item, 'itunes:duration')),
      about: plain(tagText(item, 'itunes:summary') ?? tagText(item, 'description')),
    });
  }
  episodes.sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''));
  return { feed, title: plain(title) ?? feed, author: plain(author), image, episodes };
}

/** A subscription with a fresh read of its feed: episodes already downloaded keep their files. */
export function refreshed(old: Podcast, fresh: Podcast, when: Date): Podcast {
  const files = new Map(old.episodes.filter((e) => e.file).map((e) => [e.id, e.file]));
  const ids = new Set(fresh.episodes.map((e) => e.id));
  // Downloaded episodes the feed has dropped stay, so the files are still listed.
  const kept = old.episodes.filter((e) => e.file && !ids.has(e.id));
  return { ...fresh, checked: when.toISOString(), episodes: [...fresh.episodes.map((e) => (files.has(e.id) ? { ...e, file: files.get(e.id) } : e)), ...kept] };
}

const EXT_OF_TYPE: Record<string, string> = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/flac': 'flac', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };
const MEDIA_EXT = /\.(mp4|m4v|mov|webm|mkv|mp3|m4a|m4b|aac|wav|flac|ogg|oga|opus)$/i;

/** The file name an episode is saved as: its date and title, with the extension its address or type gives. */
export function episodeFile(ep: Episode): string {
  let ext = '';
  try { ext = /\.([a-z0-9]{2,4})$/i.exec(new URL(ep.url).pathname)?.[1]?.toLowerCase() ?? ''; } catch { /* keep looking */ }
  if (!MEDIA_EXT.test(`.${ext}`)) ext = EXT_OF_TYPE[(ep.type ?? '').toLowerCase()] ?? 'mp3';
  const day = ep.published?.slice(0, 10);
  const name = `${day ? `${day} ` : ''}${ep.title}`.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100).replace(/[. ]+$/, '');
  return `${name || 'Episode'}.${ext}`;
}

// ---- subtitles ------------------------------------------------------------------------------------------------------

/** SubRip subtitles as WebVTT, which the player reads. */
export function srtToVtt(srt: string): string {
  const body = srt.replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim()
    .replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${body}\n`;
}

/** Playlists, adding a key to one (made when there is none by that name); a key already in it is not added twice. */
export function addToPlaylist(lib: Library, name: string, keys: readonly string[]): Library {
  const found = lib.playlists.find((p) => p.name === name);
  const playlists = found
    ? lib.playlists.map((p) => (p === found ? { ...p, items: [...p.items, ...keys.filter((k) => !p.items.includes(k))] } : p))
    : [...lib.playlists, { name, items: [...new Set(keys)] }];
  return { ...lib, playlists };
}

// ---- chapters and the sleep timer -----------------------------------------------------------------------------------

export interface Chapter {
  start: number;
  title: string;
}

/** Which chapter `time` is in (-1 before the first). */
export function chapterAt(chapters: readonly Chapter[], time: number): number {
  let at = -1;
  for (let i = 0; i < chapters.length; i++) {
    if (chapters[i]!.start <= time + 0.25) at = i; else break;
  }
  return at;
}

/** Where Previous goes in a file with chapters: this chapter's start, or the one before when it has just begun.
 * null when it is already at the first one (so Previous moves along the queue). */
export function previousChapterStart(chapters: readonly Chapter[], time: number): number | null {
  const i = chapterAt(chapters, time);
  if (i < 0) return null;
  if (time - chapters[i]!.start > 3) return chapters[i]!.start;
  return i > 0 ? chapters[i - 1]!.start : null;
}

/** Where Next goes: the next chapter's start, or null after the last (so Next moves along the queue). */
export function nextChapterStart(chapters: readonly Chapter[], time: number): number | null {
  const next = chapters[chapterAt(chapters, time) + 1];
  return next ? next.start : null;
}

/** When the player stops by itself: at a clock time, at the end of this chapter, or at the end of this item. */
export type Sleep = { until: number } | { end: 'chapter'; chapter: number } | { end: 'item'; key: string };

/** The sleep button's words: "Sleep", "12 min", "End of chapter". */
export function sleepWords(sleep: Sleep | null, now: number): string {
  if (!sleep) return 'Sleep';
  if ('until' in sleep) {
    const left = Math.max(0, sleep.until - now) / 1000;
    return left < 60 ? `${Math.ceil(left)} s` : `${Math.ceil(left / 60)} min`;
  }
  return sleep.end === 'chapter' ? 'End of chapter' : 'End of this';
}

/** How loud the player is in the last ten seconds of a timed sleep: fading to nothing. */
export function sleepVolume(sleep: Sleep | null, now: number): number {
  if (!sleep || !('until' in sleep)) return 1;
  const left = (sleep.until - now) / 1000;
  return left >= 10 ? 1 : Math.max(0, left / 10);
}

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

/** The library as Mobius is told of it while Media is open: what is playing, what was left partway, then every file by its key. */
export function libraryWords(lib: Library, items: readonly MediaItem[], playing?: string): string {
  const begun = continuing(lib, items).slice(0, 30);
  return [
    ...(playing ? [`Playing now: ${playing}`] : []),
    ...(begun.length ? ['Started and not finished, the latest first:', ...begun.map((it) => `- ${titleOf(it)}: ${leftWords(lib.places[it.key])}`)] : []),
    'Files, as key | shelf | title | artist or show | album | year | minutes:', catalogue(items, 15_000),
  ].join('\n');
}
