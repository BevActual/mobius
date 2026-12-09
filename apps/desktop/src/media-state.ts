/**
 * Media's state (docs/design/new-apps.md): the library, the files in the person's folders, which shelf is showing, and
 * the player. Sound plays from an audio element kept here, outside the page, so music and podcasts go on while the
 * person works in another app; a film plays in Media's own page, from the video element it hands over.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { mediaUrl } from './cut-format';
import {
  EMPTY_LIBRARY, episodeFile, leftAt, parseFeed, parseLibrary, refreshed, startAt, titleOf, writeLibrary,
  type Episode, type Library, type MediaFolder, type MediaItem, type Podcast,
} from './media-format';

/** `continue`, a shelf, or `playlist:<name>`. */
export type MediaPlace = 'continue' | 'films' | 'shows' | 'music' | 'audiobooks' | 'podcasts' | `playlist:${string}`;

export interface Playing {
  key: string;
  title: string;
  kind: 'video' | 'audio';
}

export interface MediaState {
  ready: boolean;
  library: Library;
  folders: MediaFolder[];
  items: MediaItem[];
  byKey: ReadonlyMap<string, MediaItem>;
  missing: string[];
  truncated: boolean;
  scanning: boolean;
  message: string;
  setMessage(text: string): void;
  place: MediaPlace;
  setPlace(place: MediaPlace): void;
  /** The list's search. */
  query: string;
  setQuery(query: string): void;
  /** An album, show or podcast open on the shelf. */
  open: string | null;
  setOpen(open: string | null): void;
  refresh(): Promise<void>;
  change(next: Library): void;
  addFolder(): Promise<void>;
  removeFolder(index: number): Promise<void>;
  subscribe(feed: string): Promise<string | null>;
  checkFeeds(): Promise<void>;
  downloading: ReadonlySet<string>;
  download(show: Podcast, episode: Episode): Promise<string | null>;
  // The player.
  playing: Playing | null;
  queue: string[];
  queueAt: number;
  paused: boolean;
  time: number;
  length: number;
  speed: number;
  play(keys: readonly string[], at?: number): void;
  toggle(): void;
  next(): void;
  previous(): void;
  seek(seconds: number): void;
  setSpeed(speed: number): void;
  stop(): void;
  /** The film's video element, from Media's page (null when it goes). */
  videoRef(el: HTMLVideoElement | null): void;
}

/** The address a file plays from. Linux's player does not read the media address itself, so there it is read once. */
async function playable(key: string): Promise<string> {
  const direct = mediaUrl('@media', key, window.mobius.platform);
  if (window.mobius.platform !== 'linux') return direct;
  try {
    const r = await fetch(direct);
    return r.ok ? URL.createObjectURL(await r.blob()) : direct;
  } catch {
    return direct;
  }
}

export function useMedia(active: boolean): MediaState {
  const api = window.mobius.media;
  const [ready, setReady] = useState(false);
  const [library, setLibrary] = useState<Library>(EMPTY_LIBRARY);
  const [folders, setFolders] = useState<MediaFolder[]>([]);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [message, setMessage] = useState('');
  const [place, setPlaceRaw] = useState<MediaPlace>('continue');
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [downloading, setDownloading] = useState<ReadonlySet<string>>(new Set());
  const lib = useRef(library);
  lib.current = library;
  const lastWritten = useRef<string | null>(null);

  const readLibrary = useCallback(async () => {
    const got = await api?.library();
    if (!got || isNotesFailure(got)) { if (got) setMessage(got.message); return; }
    if (got.text === lastWritten.current) return;
    setLibrary(parseLibrary(got.text));
    setFolders(got.folders);
  }, [api]);

  const refresh = useCallback(async () => {
    if (!api) return;
    setScanning(true);
    await readLibrary();
    const found = await api.scan();
    setScanning(false);
    setReady(true);
    if (isNotesFailure(found)) { setMessage(found.message); return; }
    setItems(found.items);
    setMissing(found.missing);
    setTruncated(found.truncated);
  }, [api, readLibrary]);

  const started = useRef(false);
  useEffect(() => {
    if (!active || started.current) return;
    started.current = true;
    void refresh();
  }, [active, refresh]);
  // Mobius (or another app) changed the library: read it again.
  useEffect(() => api?.onChanged((c) => { if (c.by !== 'person') void readLibrary(); }), [api, readLibrary]);

  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const change = useCallback((next: Library) => {
    lib.current = next;
    setLibrary(next);
    const text = writeLibrary(next);
    lastWritten.current = text;
    saving.current = saving.current.then(() => api?.setLibrary(text)).then((r) => { if (r && isNotesFailure(r)) setMessage(r.message); });
  }, [api]);

  const addFolder = useCallback(async () => {
    const r = await api?.addFolder();
    if (!r) return;
    if (r.ok) { setFolders(r.folders); await refresh(); }
    else if (!('cancelled' in r)) setMessage(r.message);
  }, [api, refresh]);
  const removeFolder = useCallback(async (index: number) => {
    const r = await api?.removeFolder(index);
    if (!r) return;
    if (r.ok) { setFolders(r.folders); await refresh(); }
    else setMessage(r.message);
  }, [api, refresh]);

  const readFeed = useCallback(async (feed: string): Promise<Podcast | string> => {
    const got = await api?.fetchFeed(feed);
    if (!got) return 'Media is not available.';
    if (isNotesFailure(got)) return got.message;
    const show = parseFeed(got.text, feed);
    return 'problem' in show ? show.problem : show;
  }, [api]);

  const subscribe = useCallback(async (address: string): Promise<string | null> => {
    const feed = address.trim().replace(/^feed:\/\//i, 'https://').replace(/^podcast:\/\//i, 'https://');
    if (!/^https?:\/\//i.test(feed)) return 'A podcast feed starts with https://.';
    if (lib.current.podcasts.some((p) => p.feed === feed)) return 'You already follow that podcast.';
    const show = await readFeed(feed);
    if (typeof show === 'string') return show;
    change({ ...lib.current, podcasts: [...lib.current.podcasts, { ...show, checked: new Date().toISOString() }] });
    return null;
  }, [readFeed, change]);

  const checkFeeds = useCallback(async () => {
    const now = new Date();
    for (const old of lib.current.podcasts) {
      const fresh = await readFeed(old.feed);
      if (typeof fresh === 'string') continue;
      change({ ...lib.current, podcasts: lib.current.podcasts.map((p) => (p.feed === old.feed ? refreshed(p, fresh, now) : p)) });
    }
  }, [readFeed, change]);

  const download = useCallback(async (show: Podcast, ep: Episode): Promise<string | null> => {
    if (!api) return null;
    setDownloading((d) => new Set(d).add(ep.id));
    const got = await api.download(ep.url, show.title, episodeFile(ep));
    setDownloading((d) => { const n = new Set(d); n.delete(ep.id); return n; });
    if (isNotesFailure(got)) { setMessage(got.message); return null; }
    change({ ...lib.current, podcasts: lib.current.podcasts.map((p) => (p.feed === show.feed ? { ...p, episodes: p.episodes.map((e) => (e.id === ep.id ? { ...e, file: got.key } : e)) } : p)) });
    const found = await api.scan();
    if (!isNotesFailure(found)) setItems(found.items);
    return got.key;
  }, [api, change]);

  const byKey = useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);
  const byKeyRef = useRef(byKey);
  byKeyRef.current = byKey;

  // ---- the player -----------------------------------------------------------------------------------------------
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const [queueAt, setQueueAt] = useState(0);
  const [paused, setPaused] = useState(true);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(0);
  const [speed, setSpeedRaw] = useState(1);
  const audio = useRef<HTMLAudioElement | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const live = useRef({ playing, queue, queueAt, speed });
  live.current = { playing, queue, queueAt, speed };
  const lastSaved = useRef(0);
  const blob = useRef<string | null>(null);

  const element = useCallback((): HTMLMediaElement | null => (live.current.playing?.kind === 'video' ? video.current : audio.current), []);

  const remember = useCallback((ended = false) => {
    const el = element();
    const now = live.current.playing;
    if (!el || !now || !Number.isFinite(el.currentTime)) return;
    lastSaved.current = Date.now();
    change(leftAt(lib.current, now.key, el.currentTime, Number.isFinite(el.duration) ? el.duration : undefined, new Date(), ended));
  }, [element, change]);

  const load = useCallback(async (key: string) => {
    const item = byKeyRef.current.get(key);
    const kind = item?.kind ?? (/\.(mp4|m4v|mov|webm|mkv)$/i.test(key) ? 'video' : 'audio');
    if (live.current.playing) remember();
    if (blob.current) { URL.revokeObjectURL(blob.current); blob.current = null; }
    audio.current?.pause();
    const src = await playable(key);
    if (src.startsWith('blob:')) blob.current = src;
    setTime(startAt(lib.current, key));
    setLength(item?.duration ?? 0);
    setPlaying({ key, title: item ? titleOf(item) : key.split('/').pop() ?? key, kind });
    pending.current = { key, src };
    if (kind === 'audio') attach(audioEl());
    else if (video.current) attach(video.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remember]);

  /** The file waiting for its element, until that element takes it. */
  const pending = useRef<{ key: string; src: string } | null>(null);

  const onTime = useRef(() => {});
  onTime.current = () => {
    const el = element();
    if (!el) return;
    setTime(el.currentTime);
    if (Date.now() - lastSaved.current > 15_000 && !el.paused) remember();
  };
  const onEnded = useRef(() => {});
  onEnded.current = () => {
    remember(true);
    const { queue: q, queueAt: i } = live.current;
    if (i + 1 < q.length) { setQueueAt(i + 1); void load(q[i + 1]!); }
    else setPaused(true);
  };

  const wire = (el: HTMLMediaElement) => {
    if ((el as HTMLMediaElement & { mobiusWired?: boolean }).mobiusWired) return;
    (el as HTMLMediaElement & { mobiusWired?: boolean }).mobiusWired = true;
    el.addEventListener('timeupdate', () => onTime.current());
    el.addEventListener('play', () => setPaused(false));
    el.addEventListener('pause', () => { setPaused(true); remember(); });
    el.addEventListener('ended', () => onEnded.current());
    el.addEventListener('loadedmetadata', () => { if (Number.isFinite(el.duration)) setLength(el.duration); });
    el.addEventListener('error', () => { if (el.getAttribute('src')) setMessage('That file could not be played here.'); });
  };

  const audioEl = (): HTMLAudioElement => {
    if (!audio.current) { audio.current = new Audio(); audio.current.preload = 'auto'; wire(audio.current); }
    return audio.current;
  };

  const attach = (el: HTMLMediaElement) => {
    const next = pending.current;
    if (!next) return;
    pending.current = null;
    wire(el);
    el.src = next.src;
    el.playbackRate = live.current.speed;
    const from = startAt(lib.current, next.key);
    const go = () => { if (from > 0 && from < (el.duration || Infinity) - 1) el.currentTime = from; void el.play().catch(() => setPaused(true)); };
    if (el.readyState >= 1) go(); else el.addEventListener('loadedmetadata', go, { once: true });
  };

  const videoRef = useCallback((el: HTMLVideoElement | null) => {
    if (!el && video.current && live.current.playing?.kind === 'video') remember();
    video.current = el;
    if (el && pending.current && live.current.playing?.kind === 'video') attach(el);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remember]);

  const play = useCallback((keys: readonly string[], at = 0) => {
    if (!keys.length) return;
    const i = Math.max(0, Math.min(at, keys.length - 1));
    setQueue([...keys]);
    setQueueAt(i);
    void load(keys[i]!);
  }, [load]);
  const toggle = useCallback(() => {
    const el = element();
    if (!el) return;
    if (el.paused) void el.play().catch(() => {}); else el.pause();
  }, [element]);
  const next = useCallback(() => {
    const { queue: q, queueAt: i } = live.current;
    if (i + 1 < q.length) { setQueueAt(i + 1); void load(q[i + 1]!); }
  }, [load]);
  const previous = useCallback(() => {
    const el = element();
    const { queue: q, queueAt: i } = live.current;
    if (el && el.currentTime > 5) { el.currentTime = 0; return; }
    if (i > 0) { setQueueAt(i - 1); void load(q[i - 1]!); }
  }, [element, load]);
  const seek = useCallback((seconds: number) => {
    const el = element();
    if (el && Number.isFinite(seconds)) { el.currentTime = Math.max(0, Math.min(seconds, Number.isFinite(el.duration) ? el.duration : seconds)); setTime(el.currentTime); }
  }, [element]);
  const setSpeed = useCallback((s: number) => {
    setSpeedRaw(s);
    const el = element();
    if (el) el.playbackRate = s;
  }, [element]);
  const stop = useCallback(() => {
    remember();
    audio.current?.pause();
    video.current?.pause();
    setPlaying(null);
    setQueue([]);
    setPaused(true);
  }, [remember]);

  const setPlace = useCallback((p: MediaPlace) => { setPlaceRaw(p); setOpen(null); }, []);

  return {
    ready, library, folders, items, byKey, missing, truncated, scanning, message, setMessage, place, setPlace, query, setQuery, open, setOpen,
    refresh, change, addFolder, removeFolder, subscribe, checkFeeds, downloading, download,
    playing, queue, queueAt, paused, time, length, speed, play, toggle, next, previous, seek, setSpeed, stop, videoRef,
  };
}

export type { MediaItem };
