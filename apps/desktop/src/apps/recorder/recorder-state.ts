import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure, type Recording, type RecordingAbout, type RecordingFilm, type RecordingKind, type RecordingPicture, type RecordingSource } from '@mobius/shared';
import { windowPlays } from '../../common/media/clip-play';
import { cutLength, mediaUrl, writeCut, type Cut } from '../../common/media/cut-format';
import { cutVoice, partRect, pictureOfSource, startRecording, toBase64, whyNot, type Part, type RecordingWish, type RunningRecording } from './recorder-capture';
import { filmFrom, mainTrack } from './recorder-film';
import { takeLongPage, wordsFor, type LongNow, type LongRun } from './recorder-long';
import { CannotListen, listenTo } from '../video/video-words';
import { recordFilm, recorderSupports, renderCut } from '../../common/media/video-export';

/** What the library shows: everything, one kind, or a collection. */
export type RecorderPlace = 'all' | RecordingKind | `collection:${string}`;

/** What was chosen last time, kept on this device. */
export interface RecorderChoice {
  what: 'screen' | 'window' | 'part' | 'page' | 'camera' | 'voice';
  camera: boolean; cameraId: string;
  mic: boolean; micId: string;
  sound: boolean;
  /** Seconds to wait before it starts. */
  wait: 0 | 3;
  /** The part of the screen chosen last, to take the same again. */
  part: Part | null;
}
const CHOICE = 'mobius.recorder.choice';
const FIRST: RecorderChoice = { what: 'screen', camera: false, cameraId: '', mic: true, micId: '', sound: true, wait: 0, part: null };
const isPart = (p: unknown): p is Part => !!p && typeof p === 'object' && (['x', 'y', 'w', 'h'] as const).every((k) => { const n = (p as Record<string, unknown>)[k]; return typeof n === 'number' && n >= 0 && n <= 1; });
export function readChoice(text: string | null): RecorderChoice {
  let raw: Partial<Record<keyof RecorderChoice, unknown>> = {};
  try { const got: unknown = JSON.parse(text ?? '{}'); if (got && typeof got === 'object') raw = got; } catch { /* As the first time. */ }
  const yes = (k: 'camera' | 'mic' | 'sound') => (typeof raw[k] === 'boolean' ? raw[k] as boolean : FIRST[k]);
  const id = (k: 'cameraId' | 'micId') => (typeof raw[k] === 'string' ? (raw[k] as string).slice(0, 200) : '');
  return {
    what: (['screen', 'window', 'part', 'page', 'camera', 'voice'] as const).find((w) => w === raw.what) ?? 'screen',
    camera: yes('camera'), cameraId: id('cameraId'), mic: yes('mic'), micId: id('micId'), sound: yes('sound'), wait: raw.wait === 3 ? 3 : 0, part: isPart(raw.part) ? raw.part : null,
  };
}

const KIND_NAMES: Record<RecordingKind, string> = { screen: 'Screen recording', camera: 'Camera recording', voice: 'Voice recording', screenshot: 'Screenshot' };
/** "Screen recording, Dec 23 at 11.40": a name a file can have. */
export const freshName = (kind: RecordingKind, now: Date): string =>
  `${KIND_NAMES[kind]}, ${now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(':', '.').replace(/\s/g, ' ')}`;

/** Those shown: the place, with the search applied to names, words and collections. */
export function shownOf(all: readonly Recording[], place: RecorderPlace, query: string): Recording[] {
  const q = query.trim().toLowerCase();
  return all.filter((r) => {
    if (place.startsWith('collection:') ? r.about.collection !== place.slice(11) : place !== 'all' && r.kind !== place) return false;
    return !q || [r.name, r.about.collection, ...(r.about.said ?? []).map((s) => s.text)].some((w) => w?.toLowerCase().includes(q));
  });
}

/** The library by day, as a person would say it. */
export function byDay(list: readonly Recording[], now: Date): { title: string; items: Recording[] }[] {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = day(now);
  const out: { title: string; items: Recording[] }[] = [];
  for (const r of list) {
    const at = new Date(r.about.at ?? NaN);
    const days = Math.round((today - day(at)) / 86_400_000);
    const title = Number.isNaN(days) ? 'Earlier' : days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? 'This week' : at.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const group = out.find((g) => g.title === title);
    if (group) group.items.push(r); else out.push({ title, items: [r] });
  }
  return out;
}

/** Where a track of a recording is read from. */
export const trackUrl = (name: string, file: string): string => mediaUrl('@recorder', `${name}\n${file}`, window.mobius.platform);
const blobs = new Map<string, Promise<string>>();
/** A track's address for a player. Linux's player does not read the media address itself, so there it is read first. */
export function trackSource(name: string, file: string): Promise<string> {
  const direct = trackUrl(name, file);
  if (window.mobius.platform !== 'linux') return Promise.resolve(direct);
  let got = blobs.get(direct);
  if (!got) {
    got = fetch(direct).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))).then((b) => URL.createObjectURL(b)).catch(() => { blobs.delete(direct); return direct; });
    blobs.set(direct, got);
  }
  return got;
}

const fromBase64 = (data: string) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
/** What a film shown in this window can be made as: Chromium as shipped makes MP4 with Windows' help but cannot play it. */
const playedHere = (mime: string): boolean => recorderSupports(mime) && (windowPlays('film.mp4') || !mime.startsWith('video/mp4'));
const waitFor = (ms: number) => new Promise<void>((r) => { window.setTimeout(r, ms); });
const base64Of = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1);

/** The small picture the library shows, from a moment of the film that is likely to say something. */
async function coverOf(name: string, clip: string, seconds: number): Promise<string | null> {
  const el = document.createElement('video');
  el.muted = true;
  el.crossOrigin = 'anonymous';
  el.preload = 'auto';
  const ready = (what: string) => new Promise<void>((ok, no) => { el.addEventListener(what, () => ok(), { once: true }); el.addEventListener('error', () => no(new Error('unreadable')), { once: true }); });
  try {
    const loaded = ready('loadeddata');
    el.src = await trackSource(name, clip);
    await loaded;
    const sought = ready('seeked');
    el.currentTime = Math.min(2, seconds * 0.4);
    await sought;
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = Math.max(1, Math.round((640 * el.videoHeight) / Math.max(1, el.videoWidth)));
    canvas.getContext('2d')!.drawImage(el, 0, 0, canvas.width, canvas.height);
    return base64Of(canvas.toDataURL('image/jpeg', 0.82));
  } catch { return null; } finally { el.removeAttribute('src'); el.load(); }
}

/** A screenshot just taken, waiting for the person to choose the part to keep. */
export interface FreshPicture { picture: ImageBitmap; then: 'screenshot' | 'record'; source: string }

export function useRecorder(active: boolean) {
  const api = window.mobius.recordings;
  const screen = window.mobius.recording;
  const [ready, setReady] = useState(false);
  const [all, setAll] = useState<Recording[]>([]);
  const [place, setPlaceRaw] = useState<RecorderPlace>('all');
  const [query, setQuery] = useState('');
  const [openName, setOpenName] = useState<string | null>(null);
  /** With the Desk on: the whole library is shown, in place of the page to record from. */
  const [browsing, setBrowsing] = useState(false);
  const [message, setMessage] = useState('');
  const [choosing, setChoosing] = useState<'record' | 'screenshot' | null>(null);
  const [choice, setChoiceRaw] = useState<RecorderChoice>(() => { try { return readChoice(localStorage.getItem(CHOICE)); } catch { return FIRST; } });
  const [state, setState] = useState<'idle' | 'starting' | 'running' | 'paused' | 'finishing'>('idle');
  const [countdown, setCountdown] = useState(0);
  const [fresh, setFresh] = useState<FreshPicture | null>(null);
  const [longNow, setLongNow] = useState<LongNow | null>(null);
  const running = useRef<RunningRecording | null>(null);
  const long = useRef<LongRun | null>(null);
  const busy = useRef(false);
  const live = useRef({ all, openName });
  live.current = { all, openName };

  const setChoice = useCallback((next: Partial<RecorderChoice>) => setChoiceRaw((was) => {
    const now = { ...was, ...next };
    try { localStorage.setItem(CHOICE, JSON.stringify(now)); } catch { /* For this time only. */ }
    return now;
  }), []);

  const refresh = useCallback(async () => {
    const got = await api?.list().catch(() => null);
    setReady(true);
    if (!got) return [];
    if (isNotesFailure(got)) { setMessage(got.message); return []; }
    setAll(got);
    return got;
  }, [api]);

  // One cut off by a crash is made whole the first time the library is read, unless it is the one being recorded.
  const mended = useRef(new Set<string>());
  useEffect(() => {
    if (!active) return undefined;
    void refresh().then(async (list) => {
      const cut = list.filter((r) => r.unfinished && r.name !== running.current?.name && !mended.current.has(r.name));
      for (const r of cut) { mended.current.add(r.name); await api?.end(r.name).catch(() => undefined); }
      if (cut.length) { await refresh(); setMessage(cut.length === 1 ? 'A recording that was cut off is back, up to its last moments.' : `${cut.length} recordings that were cut off are back, up to their last moments.`); }
    });
    return api?.onChanged(() => { void refresh(); });
  }, [active, api, refresh]);

  const open = useMemo(() => all.find((r) => r.name === openName) ?? null, [all, openName]);
  const setPlace = useCallback((p: RecorderPlace) => { setPlaceRaw(p); setOpenName(null); setBrowsing(true); }, []);

  const changeAbout = useCallback(async (name: string, change: { [K in keyof RecordingAbout]?: RecordingAbout[K] | null }) => {
    setAll((was) => was.map((r) => (r.name === name ? { ...r, about: Object.fromEntries(Object.entries({ ...r.about, ...change }).filter(([, v]) => v !== null)) as RecordingAbout } : r)));
    const done = await api?.changeAbout(name, change);
    if (done && isNotesFailure(done)) { setMessage(done.message); await refresh(); }
  }, [api, refresh]);

  /** Keeps the film as it is worked out now, in Video's own form. */
  const keepFilm = useCallback(async (rec: Recording) => {
    if (!api || !rec.about.seconds) return;
    const was = await api.readCut(rec.name);
    if (isNotesFailure(was)) return;
    const text = writeCut(filmFrom(rec, rec.about.seconds));
    if (was.text === text) return;
    const done = await api.saveCut(rec.name, text, was.modified);
    if (isNotesFailure(done)) setMessage(done.message);
  }, [api]);

  // ---- recording ----------------------------------------------------------------------------------------------------

  const push = useCallback(() => {
    const now = running.current;
    if (!now || now.wish.kind !== 'screen') return;
    const seconds = now.time.total(performance.now()) / 1000;
    void screen?.push({ seconds, since: now.time.paused ? null : Date.now(), camera: now.camera ? now.wish.camera ?? '' : null, mic: now.wish.mic !== null });
  }, [screen]);

  const stop = useCallback(async () => {
    if (long.current) { long.current.finish(); return; }
    const now = running.current;
    if (!now || !api) return;
    running.current = null;
    setState('finishing');
    try {
      const name = await now.stop();
      void screen?.forward();
      const rec = (await refresh()).find((r) => r.name === name);
      if (rec) {
        setPlaceRaw('all');
        setOpenName(name);
        await keepFilm(rec);
        if (rec.kind !== 'voice') { const cover = await coverOf(name, mainTrack(rec.kind), rec.about.seconds ?? 1); if (cover) await api.savePicture(name, 'Cover.jpg', cover); }
      }
    } catch (e) {
      void screen?.forward();
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setState('idle');
    }
  }, [api, screen, refresh, keepFilm]);
  const stopNow = useRef(stop);
  stopNow.current = stop;

  const count = useCallback(async (seconds: number) => {
    for (let n = seconds; n > 0; n--) { setCountdown(n); await waitFor(1000); }
    setCountdown(0);
  }, []);

  const asked = useRef<{ source?: RecordingSource | undefined; part?: Part | undefined }>({});
  const record = useCallback(async (source?: RecordingSource, part?: Part) => {
    if (busy.current || running.current) return;
    busy.current = true;
    asked.current = { source, part };
    setChoosing(null);
    setFresh(null);
    setMessage('');
    setState('starting');
    const kind: RecordingWish['kind'] = choice.what === 'camera' || choice.what === 'voice' ? choice.what : 'screen';
    const wish: RecordingWish = {
      kind, source: source?.id, part,
      camera: kind === 'camera' || (kind === 'screen' && choice.camera) ? choice.cameraId : null,
      mic: kind === 'voice' || choice.mic ? choice.micId : null,
      sound: kind === 'screen' && choice.sound,
    };
    try {
      await count(choice.wait);
      running.current = await startRecording(wish, freshName(kind, new Date()), () => void stopNow.current(), setMessage);
      setState('running');
      push();
      if (running.current.left.length) setMessage(running.current.left.join(' '));
    } catch (e) {
      void screen?.forward();
      setState('idle');
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
    }
  }, [choice, count, push, screen]);

  const pause = useCallback(() => { running.current?.pause(); if (running.current) { setState('paused'); push(); } }, [push]);
  const resume = useCallback(() => { running.current?.resume(); if (running.current) { setState('running'); push(); } }, [push]);
  const trash = useCallback(async (name: string) => {
    const done = await window.mobius.files?.trash?.(`recordings/${name}`).catch((e: unknown) => ({ ok: false as const, error: String(e) }));
    if (!done?.ok) { setMessage(done?.error ?? 'It could not be moved to the Trash.'); return; }
    if (live.current.openName === name) setOpenName(null);
    await refresh();
    setMessage(`“${name}” is in the Trash.`);
  }, [refresh]);
  /** Stops it and puts it in the Trash, where it can be got back from. */
  const discard = useCallback(async () => {
    if (long.current) { long.current.cancel(); return; }
    const now = running.current;
    if (!now) return;
    running.current = null;
    setState('finishing');
    try { await now.stop(); } catch { /* What there is of it goes to the Trash. */ }
    void screen?.forward();
    await trash(now.name);
    setState('idle');
  }, [screen, trash]);
  /** The one being made goes to the Trash, and the same is recorded from the beginning. */
  const again = useCallback(async () => {
    if (!running.current) return;
    const { source, part } = asked.current;
    await discard();
    await record(source, part);
  }, [discard, record]);
  const acts = useRef({ pause, resume, discard, stop });
  acts.current = { pause, resume, discard, stop };
  useEffect(() => screen?.onAct((action) => { if (action !== 'open') void acts.current[action](); }), [screen]);
  // Closing Mobius's window ends the recording: what is on disk is made whole next time.
  useEffect(() => () => { long.current?.cancel(); void running.current?.stop().catch(() => undefined); }, []);
  /** Seconds recorded so far, for the clock on the page. */
  const elapsed = useCallback(() => (running.current ? running.current.time.total(performance.now()) / 1000 : 0), []);

  // ---- screenshots --------------------------------------------------------------------------------------------------

  const keepCanvas = useCallback(async (canvas: HTMLCanvasElement, name = freshName('screenshot', new Date())) => {
    if (!api) return;
    const made = await api.begin(name, 'screenshot');
    if (isNotesFailure(made)) { setMessage(made.message); return; }
    const data = await new Promise<Blob | null>((r) => { canvas.toBlob(r, 'image/png'); });
    const saved = data ? await api.savePicture(made.name, 'Screenshot.png', await toBase64(data)) : null;
    await api.end(made.name);
    if (!saved || isNotesFailure(saved)) { setMessage(saved?.message ?? 'The screenshot could not be kept.'); return; }
    await refresh();
    setPlaceRaw('all');
    setOpenName(made.name);
  }, [api, refresh]);
  const keepPicture = useCallback((picture: CanvasImageSource, width: number, height: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(picture, 0, 0);
    return keepCanvas(canvas);
  }, [keepCanvas]);

  /** A long page: the person scrolls the window, and it is one picture when they press Done. */
  const takeLong = useCallback(async (source: RecordingSource) => {
    if (busy.current || running.current || long.current || !screen) return;
    busy.current = true;
    setChoosing(null);
    setMessage('');
    setState('starting');
    try {
      const say = (now: LongNow) => { setLongNow(now); void screen.push({ seconds: 0, since: null, camera: null, mic: false, page: now }); };
      long.current = await takeLongPage(source.id, say);
      setState('running');
      const got = await long.current.done;
      void screen.forward();
      if (got) {
        setState('finishing');
        await keepCanvas(got.canvas, freshName('screenshot', new Date()).replace('Screenshot', 'Long page'));
        const words = wordsFor(got);
        if (words) setMessage(words);
      }
    } catch (e) {
      void screen.forward();
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      long.current = null;
      busy.current = false;
      setLongNow(null);
      setState('idle');
    }
  }, [keepCanvas, screen]);

  /** On top of everything, in a small window of its own. */
  const pin = useCallback(async (name: string) => {
    const done = await screen?.pin(name).catch((e: unknown) => ({ ok: false as const, message: String(e) }));
    if (done && isNotesFailure(done)) setMessage(done.message);
  }, [screen]);

  /** Takes the picture; for a part of the screen it is then chosen on the picture, so nothing moves meanwhile. */
  const snap = useCallback(async (source: RecordingSource, then: FreshPicture['then'] = 'screenshot', same = false) => {
    if (busy.current || !screen) return;
    busy.current = true;
    setChoosing(null);
    setMessage('');
    setState('starting');
    try {
      await count(then === 'screenshot' ? choice.wait : 0);
      await screen.aside();
      // Time for Mobius to be gone from the picture.
      await waitFor(450);
      const picture = await pictureOfSource(source.id).catch((e: unknown) => { throw new Error(whyNot(e, 'screen')); });
      void screen.forward();
      if (choice.what === 'part' && same && choice.part) {
        const { x, y, width, height } = partRect(choice.part, picture.width, picture.height);
        await keepPicture(await createImageBitmap(picture, x, y, width, height), width, height);
      } else if (choice.what === 'part') setFresh({ picture, then, source: source.id });
      else await keepPicture(picture, picture.width, picture.height);
    } catch (e) {
      void screen.forward();
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
      setState('idle');
    }
  }, [choice, count, keepPicture, screen]);

  /** The part of the picture just taken that was chosen: kept, or recorded from now on. */
  const choosePart = useCallback(async (part: Part | null) => {
    const now = fresh;
    setFresh(null);
    if (!now || !part) return;
    setChoice({ part });
    if (now.then === 'record') { await record({ id: now.source, name: '', width: now.picture.width, height: now.picture.height, picture: null }, part); return; }
    const x = Math.round(part.x * now.picture.width), y = Math.round(part.y * now.picture.height);
    const w = Math.max(1, Math.round(part.w * now.picture.width)), h = Math.max(1, Math.round(part.h * now.picture.height));
    await keepPicture(await createImageBitmap(now.picture, x, y, w, h), w, h);
  }, [fresh, keepPicture, record, setChoice]);

  // ---- the finished film --------------------------------------------------------------------------------------------

  const [listening, setListening] = useState<{ name: string; done: number } | null>(null);
  const listener = useRef<AbortController | null>(null);
  /** Listens to a recording once: where someone speaks (on this computer), and the words when they are wanted. */
  const listen = useCallback(async (rec: Recording, words: boolean): Promise<Partial<RecordingAbout> | null> => {
    if (!api || !rec.about.seconds) return null;
    listener.current?.abort();
    const mine = new AbortController();
    listener.current = mine;
    setListening({ name: rec.name, done: 0 });
    const clip = mainTrack(rec.kind);
    try {
      if (!words) {
        const got = await api.spoken!(rec.name, clip, 0, rec.about.seconds);
        void api.doneListening?.();
        if (!('stretches' in got)) throw new Error(got.message);
        return { spoken: got.stretches };
      }
      const said = await listenTo(api, rec.name, [{ clip, from: 0, to: rec.about.seconds }], (done) => setListening({ name: rec.name, done }), mine.signal);
      return { said: (said.get(clip) ?? []).map((s) => ({ start: Math.round(s.start * 100) / 100, end: Math.round(s.end * 100) / 100, text: s.text })) };
    } catch (e) {
      if (!mine.signal.aborted) setMessage(e instanceof CannotListen && e.setup ? 'Choose who listens in Settings, Voice, and captions can be written.' : e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      if (listener.current === mine) { listener.current = null; setListening(null); }
    }
  }, [api]);

  const setFilm = useCallback(async (rec: Recording, change: RecordingFilm) => {
    const more: Partial<RecordingAbout> = {};
    if (change.pauses && !rec.about.spoken) { const got = await listen(rec, false); if (!got) return; Object.assign(more, got); }
    if (change.captions && !rec.about.said) { const got = await listen(rec, true); if (!got) return; Object.assign(more, got); }
    const about: RecordingAbout = { ...rec.about, ...more, film: { ...rec.about.film, ...change } };
    await changeAbout(rec.name, { ...more, film: about.film! });
    await keepFilm({ ...rec, about });
  }, [changeAbout, keepFilm, listen]);

  /** The words of a voice recording, written down when they are asked for. */
  const writeWords = useCallback(async (rec: Recording) => {
    const got = await listen(rec, true);
    if (!got) return;
    if (!got.said?.length) setMessage('Nobody was heard speaking.');
    await changeAbout(rec.name, got);
  }, [changeAbout, listen]);

  const [exporting, setExporting] = useState<{ name: string; done: number } | null>(null);
  const exporter = useRef<AbortController | null>(null);
  const made = useRef<{ key: string; film: Blob; ext: string } | null>(null);
  /**
   * The film as one file. Making it takes as long as the film; the last one made is kept while nothing about it changes.
   * `here`: it goes to a page in Mobius, so it must be one this window plays; elsewhere MP4 plays in most places.
   */
  const makeFilm = useCallback(async (rec: Recording, here = false): Promise<{ film: Blob; ext: string } | null> => {
    const seconds = rec.about.seconds;
    if (!seconds || exporter.current) return null;
    const cut: Cut = filmFrom(rec, seconds);
    const key = `${rec.name}\n${here ? 'here' : 'anywhere'}\n${writeCut(cut)}`;
    if (made.current?.key === key) return made.current;
    const mine = new AbortController();
    exporter.current = mine;
    setExporting({ name: rec.name, done: 0 });
    try {
      // A voice as it was said needs no making: it is the file it was recorded in.
      if (rec.kind === 'voice' && cut.shots.length === 1) return { film: await (await fetch(await trackSource(rec.name, 'Voice.webm'))).blob(), ext: 'webm' };
      const far = (done: number) => setExporting({ name: rec.name, done });
      const { film, ext } = rec.kind === 'voice' ? { film: await cutVoice(await trackSource(rec.name, 'Voice.webm'), cut.shots, far, mine.signal), ext: 'webm' }
        : await recordFilm(here ? playedHere : recorderSupports, (f, again) => renderCut(cut, (clip) => trackSource(rec.name, clip), f, far, mine.signal, undefined, undefined, again)).then((r) => ({ film: r.film, ext: r.format.ext }));
      const whole = ext === 'webm' ? await api?.wholeFilm(await toBase64(film)).catch(() => null) : null;
      made.current = { key, ext, film: whole && !isNotesFailure(whole) ? new Blob([fromBase64(whole.film)], { type: film.type }) : film };
      return made.current;
    } catch (e) {
      if (!mine.signal.aborted) setMessage(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      exporter.current = null;
      setExporting(null);
    }
  }, [api]);

  const exportFilm = useCallback(async (rec: Recording) => {
    const got = await makeFilm(rec);
    if (!got || !api) return;
    const saved = await api.saveExport(rec.name, `${rec.name}.${got.ext}`, await toBase64(got.film));
    if (isNotesFailure(saved)) { setMessage(saved.message); return; }
    setMessage(`Saved as ${saved.file}`);
    void api.showExports(rec.name);
  }, [api, makeFilm]);

  const rename = useCallback(async (name: string, to: string) => {
    if (!to.trim() || to.trim() === name) return;
    const done = await api?.rename(name, to.trim());
    if (!done) return;
    if (isNotesFailure(done)) { setMessage(done.message); return; }
    if (live.current.openName === name) setOpenName(done.name);
    await refresh();
  }, [api, refresh]);

  return {
    available: api !== undefined, ready, all, place, setPlace, query, setQuery, browsing, setBrowsing, open, openRecording: setOpenName, message, setMessage, refresh,
    choosing, setChoosing, choice, setChoice, state, countdown, elapsed, running, record, pause, resume, stop, discard, again, snap, fresh, choosePart, takeLong, longNow, pin, keepCanvas,
    changeAbout, setFilm, writeWords, listening, stopListening: () => listener.current?.abort(), exporting, stopExporting: () => exporter.current?.abort(), makeFilm, exportFilm, rename, trash,
    toVideo: useCallback(async (name: string) => {
      const done = await api?.toVideo(name);
      if (!done) return null;
      if (isNotesFailure(done)) { setMessage(done.message); return null; }
      return done.project;
    }, [api]),
  };
}
export type RecorderState = ReturnType<typeof useRecorder>;

/** The picture a screenshot is shown by: with its marks, once it has some. */
export const shotFile = (rec: Recording): RecordingPicture => (rec.markedUp ? 'Marked up.png' : 'Screenshot.png');

const pictures = new Map<string, Promise<string | null>>();
/** One of a recording's pictures, read once and again when it changed (`stamp`). */
export function recordingPicture(name: string, file: RecordingPicture, stamp = ''): Promise<string | null> {
  const key = `${name}\n${file}\n${stamp}`;
  let got = pictures.get(key);
  if (!got) {
    if (pictures.size > 200) pictures.clear();
    got = (window.mobius.recordings?.picture(name, file) ?? Promise.resolve(null)).then((r) => (typeof r === 'string' ? r : null)).catch(() => null);
    void got.then((r) => { if (r === null) pictures.delete(key); });
    pictures.set(key, got);
  }
  return got;
}
export const cutSeconds = (rec: Recording): number => (rec.about.seconds ? cutLength(filmFrom(rec, rec.about.seconds)) : 0);
