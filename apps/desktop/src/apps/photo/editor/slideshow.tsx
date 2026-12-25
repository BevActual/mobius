// The slideshow, and several photos side by side to choose from.
import { createPortal } from 'react-dom';
import { useState, useRef, useCallback, useEffect } from 'react';
import { parseEdits, type Label } from '../photo-edit';
import { markKey } from '../photo-view';
import type { PhotosState } from '../usePhotos';
import { loadImage, placedFor, render } from '../photo-file';
import { typing, Icon, CLOSE } from './parts';
import { Marks } from './grid';


/** How long each picture of a slideshow stays, in seconds. */
export const SLIDE_TIMES = [3, 5, 10] as const;
export const SLIDE_KEY = 'mobius.photos.slides';
/** The largest a slideshow draws a picture: the screen's longer side in device pixels, up to 3200. */
export const slideMax = () => Math.min(3200, Math.round(Math.max(window.screen.width, window.screen.height) * (window.devicePixelRatio || 1)));
/** Whether to start a slideshow: Ctrl+Enter, as Lightroom's impromptu slideshow, when nothing is being typed. */
export const slideKey = (e: KeyboardEvent) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key === 'Enter' && !typing(e.target);

/**
 * A slideshow of photos with their edits (Lightroom's impromptu slideshow, Photos' Play): each picture fills the screen
 * on black, the next fades in after a few seconds. Space pauses, the arrows step, Escape ends it. The controls show when
 * the mouse moves and hide again by themselves.
 */
export function Slideshow({ photos, list, start, onClose }: { photos: PhotosState; list: readonly { path: string; name: string }[]; start: number; onClose: () => void }) {
  const [at, setAt] = useState(Math.max(0, Math.min(list.length - 1, start)));
  const [playing, setPlaying] = useState(true);
  const [seconds, setSecondsState] = useState<number>(() => { try { const v = Number(window.localStorage.getItem(SLIDE_KEY)); return SLIDE_TIMES.includes(v as never) ? v : 5; } catch { return 5; } });
  const setSeconds = (v: number) => { setSecondsState(v); try { window.localStorage.setItem(SLIDE_KEY, String(v)); } catch { /* Not kept. */ } };
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map());
  const [shown, setShown] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  // The latest way out, so the screen and keys are set up once, not again on every draw of the page behind.
  const close = useRef(onClose);
  close.current = onClose;
  const here = list[at];
  // The picture shown and the next one, drawn with their edits; drawn once each while the slideshow is open.
  const drawn = useRef(new Map<string, Promise<string | null>>());
  const draw = useCallback((path: string) => {
    let got = drawn.current.get(path);
    if (!got) {
      got = (async () => {
        const file = await photos.read(path)?.catch(() => null);
        if (!file || !('dataUrl' in file)) return null;
        const img = await loadImage(file.dataUrl).catch(() => null);
        if (!img) return null;
        const edits = parseEdits(file.edits);
        const placed = edits.images ? await placedFor(edits, path.split('/')[0] ?? '', photos.read) : undefined;
        return render(img, slideMax(), edits, false, placed).toDataURL('image/jpeg', 0.92);
      })();
      drawn.current.set(path, got);
    }
    return got;
  }, [photos]);
  useEffect(() => {
    let live = true;
    for (const p of [list[at], list[(at + 1) % list.length]]) {
      if (p) void draw(p.path).then((url) => { if (live && url) setPictures((m) => (m.get(p.path) === url ? m : new Map(m).set(p.path, url))); });
    }
    return () => { live = false; };
  }, [at, list, draw]);
  // Playing: the next picture after the time chosen, once this one is drawn; the last goes back to the first.
  const ready = !!here && pictures.has(here.path);
  useEffect(() => {
    if (!playing || !ready || list.length < 2) return undefined;
    const t = window.setTimeout(() => setAt((i) => (i + 1) % list.length), seconds * 1000);
    return () => window.clearTimeout(t);
  }, [playing, ready, at, seconds, list.length]);
  // The controls show on a mouse move or key, and hide after two seconds still.
  const wake = useCallback(() => setShown(true), []);
  useEffect(() => {
    if (!shown) return undefined;
    const t = window.setTimeout(() => setShown(false), 2000);
    return () => window.clearTimeout(t);
  }, [shown, at, playing]);
  const step = useCallback((by: number) => setAt((i) => (i + by + list.length) % list.length), [list.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key;
      if (k === 'Escape') close.current();
      else if (k === ' ') setPlaying((p) => !p);
      else if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown') step(1);
      else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') step(-1);
      else if (k === 'Home') setAt(0);
      else if (k === 'End') setAt(list.length - 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
      setShown(true);
    };
    // First, before the app's own keys, so Escape ends the slideshow and does not also leave the photo.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [step, list.length]);
  // It fills the screen where the window can, and ends when the screen is left.
  useEffect(() => {
    const el = root.current;
    el?.focus();
    let full = false;
    void el?.requestFullscreen?.().then(() => { full = true; }).catch(() => {});
    const left = () => { if (full && !document.fullscreenElement) close.current(); };
    document.addEventListener('fullscreenchange', left);
    return () => { document.removeEventListener('fullscreenchange', left); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); };
  }, []);
  return createPortal(
    <div ref={root} className="photo-slides" role="dialog" aria-modal="true" aria-label="Slideshow" tabIndex={-1} data-controls={shown || !playing || undefined} onMouseMove={wake}>
      {list.map((p) => {
        const url = pictures.get(p.path);
        return url ? <img key={p.path} className="photo-slide" src={url} alt={p.name} data-shown={p.path === here?.path || undefined} aria-hidden={p.path !== here?.path || undefined} /> : null;
      })}
      {!ready && <span className="photo-slides-wait">Getting the picture ready…</span>}
      <div className="photo-slides-bar" role="toolbar" aria-label="Slideshow controls">
        <span className="photo-slides-name">{here?.name}</span>
        <button type="button" className="photo-slides-btn" aria-label="Previous photo" title="Previous photo (←)" onClick={() => step(-1)}><Icon d="M12.5 4.5L7 10l5.5 5.5" /></button>
        <button type="button" className="photo-slides-btn" aria-label={playing ? 'Pause' : 'Play'} title={`${playing ? 'Pause' : 'Play'} (Space)`} onClick={() => setPlaying((v) => !v)}>
          <Icon d={playing ? 'M7 5v10M13 5v10' : 'M7 4.5v11l8.5-5.5z'} fill={!playing} />
        </button>
        <button type="button" className="photo-slides-btn" aria-label="Next photo" title="Next photo (→)" onClick={() => step(1)}><Icon d="M7.5 4.5L13 10l-5.5 5.5" /></button>
        <span className="photo-slides-count">{list.length ? `${at + 1} of ${list.length}` : ''}</span>
        <div className="photo-slides-times" role="radiogroup" aria-label="Seconds each">
          {SLIDE_TIMES.map((t) => <button key={t} type="button" role="radio" aria-checked={seconds === t} className="photo-slides-time" onClick={() => setSeconds(t)}>{t}s</button>)}
        </div>
        <button type="button" className="photo-slides-btn" aria-label="End slideshow" title="End slideshow (Esc)" onClick={() => close.current()}><Icon d={CLOSE} /></button>
      </div>
    </div>,
    document.body,
  );
}

/** One photo in Survey: its name and marks, as the grid knows them now. */
export type SurveyPhoto = { path: string; name: string; rating?: number; flag?: 'pick' | 'reject'; label?: Label };
/**
 * Survey, as Lightroom's (N): two to four photos side by side, each as large as the screen allows, with their edits, to
 * pick the best. The arrows move between them; stars, flags and labels mark the one chosen, as in the grid; Enter opens
 * it; Leave out takes one away (two at least stay); Escape goes back to the grid.
 */
export function Survey({ photos, items, onLeaveOut, onOpen, onClose }: { photos: PhotosState; items: readonly SurveyPhoto[]; onLeaveOut: (path: string) => void; onOpen: (path: string) => void; onClose: () => void }) {
  const [active, setActive] = useState(0);
  const [pictures, setPictures] = useState<ReadonlyMap<string, string>>(new Map());
  const root = useRef<HTMLDivElement>(null);
  const at = Math.min(active, items.length - 1);
  const here = items[at];
  const latest = useRef({ items, here, onOpen, onClose });
  latest.current = { items, here, onOpen, onClose };
  const paths = items.map((p) => p.path).join('\n');
  useEffect(() => {
    let live = true;
    // Each picture once, with its edits, about as wide as its part of the screen.
    const max = Math.min(2400, Math.round(Math.max(window.innerWidth / Math.min(2, items.length), window.innerHeight) * (window.devicePixelRatio || 1)));
    for (const p of items) {
      if (pictures.has(p.path)) continue;
      void (async () => {
        const file = await photos.read(p.path)?.catch(() => null);
        if (!file || !('dataUrl' in file)) return;
        const img = await loadImage(file.dataUrl).catch(() => null);
        if (!img) return;
        const edits = parseEdits(file.edits);
        const placed = edits.images ? await placedFor(edits, p.path.split('/')[0] ?? '', photos.read) : undefined;
        const url = render(img, max, edits, false, placed).toDataURL('image/jpeg', 0.9);
        if (live) setPictures((m) => new Map(m).set(p.path, url));
      })();
    }
    return () => { live = false; };
  }, [paths]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    root.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const { items: now, here: p } = latest.current;
      const k = e.key;
      if (k === 'Escape') latest.current.onClose();
      else if (k === 'ArrowRight' || k === 'ArrowDown') setActive((i) => Math.min(now.length - 1, i + 1));
      else if (k === 'ArrowLeft' || k === 'ArrowUp') setActive((i) => Math.max(0, i - 1));
      else if (k === 'Enter' && p && !(e.target instanceof HTMLButtonElement)) latest.current.onOpen(p.path);
      else {
        const marks = p && !e.ctrlKey && !e.metaKey && !e.altKey ? markKey(k) : null;
        if (!p || !marks) return;
        void photos.mark(p.path, marks.label && marks.label === p.label ? { label: null } : marks);
      }
      e.preventDefault();
      e.stopPropagation();
    };
    // First, before the grid's keys, so the marks go to the photo chosen here.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [photos]);
  return createPortal(
    <div ref={root} className="photo-survey" role="dialog" aria-modal="true" aria-label="Survey" tabIndex={-1} data-count={items.length}>
      <div className="photo-survey-head">
        <span className="photo-survey-title">Survey <span>{items.length} photos · arrows choose, 1 to 5 and P, X, U mark, Enter opens</span></span>
        <button type="button" className="photo-slides-btn" aria-label="End survey" title="Back to the grid (Esc)" onClick={() => latest.current.onClose()}><Icon d={CLOSE} /></button>
      </div>
      <ul className="photo-survey-grid" role="list">
        {items.map((p, i) => {
          const url = pictures.get(p.path);
          return (
            <li key={p.path} className="photo-survey-cell" aria-label={p.name} aria-current={i === at ? 'true' : undefined} data-rejected={p.flag === 'reject' || undefined} onPointerDown={() => setActive(i)} onDoubleClick={() => latest.current.onOpen(p.path)}>
              <div className="photo-survey-pic">{url ? <img src={url} alt={p.name} draggable={false} /> : <span className="photo-slides-wait">Getting the picture ready…</span>}</div>
              <div className="photo-survey-foot">
                <span className="photo-survey-name" title={p.name}>{p.name}</span>
                <Marks rating={p.rating ?? 0} flag={p.flag} label={p.label} onMark={(m) => void photos.mark(p.path, m)} />
                <button type="button" className="photo-slides-btn" aria-label={`Leave out ${p.name}`} title={items.length > 2 ? 'Leave out of the survey' : 'Two photos at least stay'} disabled={items.length <= 2} onClick={() => { onLeaveOut(p.path); setActive((a) => (a > i ? a - 1 : a)); }}><Icon d="M5.5 10h9" /></button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>,
    document.body,
  );
}
