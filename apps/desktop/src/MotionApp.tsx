import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { onCommand } from './commands';
import { newItemIn } from './NotesSidebar';
import { MOTION_WORDS } from './guest-words';
import { EmptyState } from './EmptyState';
import { useUndo } from './useUndo';
import type { NotesState } from './useNotes';
import { AppMenu, BAR_ICONS, Button, Dialog, Menu, OneBarEnd, OneBarTools, OneTool, PanelTab, Segmented, Switch, TextField, ToolbarControls, ToolbarUndoFrom, useOneBar, useShowPanelTab, type MenuEntry } from './ui';
import {
  EASES, MAX_LAYERS, NUM_PROPS, PRESETS, PROP_NAMES, SIZES, applyPreset, boxOf, frameAt, isAnimated, keyTimes, kindName, moveKey, newLayer, parseComposition,
  setEase, setValue, toFrame, toggleAnimated, toggleKey, valueAt, writeComposition, type Composition, type Drawn, type Ease, type Layer, type LayerKind,
  type NumProp, type PropName, type Prop, type Stage,
} from './motion-format';
import './motion-app.css';
import { fromLottie, reId, toLottie } from './motion-lottie';
import { ANIMATE_IDEAS, animatePrompt, fromSlide } from './motion-from';
import { cutWithClip, loadPictures, recordMotion } from './motion-render';
import { parseDeck, parseTheme } from './slides-format';

type Tool = 'select' | 'rect' | 'ellipse' | 'text';
const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;
const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode }[] = [
  { id: 'select', label: 'Select', key: 'v', icon: <path d="M5 3l10 6-4.5 1.2L13 15l-2 1-2.4-4.8L5 14z" /> },
  { id: 'rect', label: 'Rectangle', key: 'r', icon: <rect x="3.5" y="5" width="13" height="10" rx="1" /> },
  { id: 'ellipse', label: 'Ellipse', key: 'e', icon: <ellipse cx="10" cy="10" rx="6.5" ry="5" /> },
  { id: 'text', label: 'Text', key: 't', icon: <path d="M5 5h10M10 5v11" /> },
];
/** A shape with its trail: a ready-made move. */
const MOVE = <><path d="M13 5.500 17.500 10 13 14.500 8.500 10z" /><path d="M2.500 8h3.500M3.500 12H6" /></>;
const FONTS = { sans: 'var(--font, Inter), system-ui, sans-serif', serif: "'Iowan Old Style', Charter, Georgia, serif", mono: "'JetBrains Mono', ui-monospace, monospace" } as const;

/** The time as m:ss.ff (frames). */
export function timeText(stage: Stage, t: number): string {
  const frames = Math.round(t * stage.fps);
  const secs = Math.floor(frames / stage.fps);
  const f = frames % stage.fps;
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}.${String(f).padStart(2, '0')}`;
}

/** Bytes as base64, in pieces so a big file does not overflow the call stack. */
function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** Pictures read once per animation and file, as data: addresses. */
const pictureCache = new Map<string, string>();
function usePicture(path: string, src?: string): string | null {
  const key = `${path}|${src ?? ''}`;
  const [url, setUrl] = useState<string | null>(() => pictureCache.get(key) ?? null);
  useEffect(() => {
    if (!src) { setUrl(null); return undefined; }
    const kept = pictureCache.get(key);
    if (kept) { setUrl(kept); return undefined; }
    let live = true;
    void window.mobius.motion?.asset?.(path, src).then((got) => {
      if (!live || !got || isNotesFailure(got)) return;
      pictureCache.set(key, got.dataUrl);
      setUrl(got.dataUrl);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [key, path, src]);
  return url;
}

/** One layer drawn at its values: centred on (x, y), turned and scaled about its centre. */
function LayerShape({ d, path, onPress }: { d: Drawn; path: string; onPress?: (e: ReactPointerEvent, layer: Layer) => void }) {
  const { layer } = d;
  const url = usePicture(path, layer.kind === 'picture' ? layer.src : undefined);
  const body = (() => {
    switch (layer.kind) {
      case 'rect': return <rect x={-d.w / 2} y={-d.h / 2} width={d.w} height={d.h} rx={layer.radius ?? 0} fill={d.fill} />;
      case 'ellipse': return <ellipse rx={d.w / 2} ry={d.h / 2} fill={d.fill} />;
      case 'picture': return url ? <image href={url} x={-d.w / 2} y={-d.h / 2} width={d.w} height={d.h} preserveAspectRatio="xMidYMid slice" /> : <rect x={-d.w / 2} y={-d.h / 2} width={d.w} height={d.h} className="mo-picture-empty" />;
      case 'text': {
        const lines = (layer.text ?? '').split('\n');
        const size = layer.size ?? 96;
        return (
          <text fill={d.fill} fontSize={size} fontFamily={FONTS[layer.font ?? 'sans']} fontWeight={layer.bold ? 700 : 500} textAnchor="middle" dominantBaseline="central">
            {lines.map((line, i) => <tspan key={i} x={0} y={(i - (lines.length - 1) / 2) * size * 1.2}>{line || ' '}</tspan>)}
          </text>
        );
      }
    }
  })();
  return (
    <g transform={`translate(${d.x} ${d.y}) rotate(${d.rotation}) scale(${d.scale})`} opacity={d.opacity} data-layer={layer.id}
      role={onPress ? 'button' : undefined} aria-label={onPress ? layer.name : undefined} onPointerDown={onPress ? (e) => onPress(e, layer) : undefined}>
      {body}
    </g>
  );
}

type Gesture =
  | { kind: 'draw'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'move'; id: string; x0: number; y0: number; dx: number; dy: number }
  | { kind: 'size'; id: string; x0: number; y0: number; dx: number; dy: number };

export function MotionView({ motion, onAsk }: { motion: NotesState; onAsk?: (prompt: string) => void }) {
  const path = motion.page?.path ?? null;
  const parsed = useMemo(() => (motion.page ? parseComposition(motion.text) : null), [motion.page, motion.text]);
  const comp = parsed && 'comp' in parsed ? parsed.comp : null;
  const one = useOneBar();
  const [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<string | null>(null);
  const [keySel, setKeySel] = useState<{ layer: string; prop: PropName; t: number } | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(0.4);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [settingUp, setSettingUp] = useState(false);
  const [asking, setAsking] = useState(false);
  const [fromSlides, setFromSlides] = useState(false);
  const [toVideo, setToVideo] = useState(false);
  const [recording, setRecording] = useState<{ project: string; done: number; stop: AbortController } | null>(null);
  const showPanel = useShowPanelTab();
  const [note, setNote] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const stageEl = useRef<SVGSVGElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const lottiePicker = useRef<HTMLInputElement>(null);
  useEffect(() => { setSelected(null); setKeySel(null); setTime(0); setPlaying(false); setOpened(new Set()); }, [path]);
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 4000); return () => window.clearTimeout(t); }, [note]);

  const history = useUndo('motion', path, motion.text, motion.edit);
  const change = useCallback((fn: (c: Composition) => void) => {
    if (!comp) return;
    const next = structuredClone(comp);
    fn(next);
    const text = writeComposition(next);
    history.record(motion.text, text);
    motion.edit(text);
  }, [comp, motion, history]);
  const historyNow = useRef(history);
  historyNow.current = history;
  useEffect(() => {
    const offUndo = onCommand('undo', () => { historyNow.current.undo(); });
    const offRedo = onCommand('redo', () => { historyNow.current.redo(); });
    return () => { offUndo(); offRedo(); };
  }, []);

  // The stage fits its place, whatever the window does.
  const sw = comp?.stage.w ?? 0;
  const sh = comp?.stage.h ?? 0;
  useEffect(() => {
    const el = wrap.current;
    if (!el || !sw || !sh) return undefined;
    const fit = () => setZoom(Math.max(0.05, Math.min((el.clientWidth - 48) / sw, (el.clientHeight - 48) / sh)));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [path, sw, sh]);

  // Playing: the playhead runs on in real time and goes round at the end.
  const duration = comp?.stage.duration ?? 1;
  useEffect(() => {
    if (!playing) return undefined;
    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setTime((t) => { const n = t + dt; return n >= duration ? n % duration : n; });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, duration]);

  const toStage = (clientX: number, clientY: number) => {
    const r = stageEl.current?.getBoundingClientRect();
    if (!r || !comp) return { x: 0, y: 0 };
    return { x: ((clientX - r.left) / r.width) * comp.stage.w, y: ((clientY - r.top) / r.height) * comp.stage.h };
  };

  const pressStage = (e: ReactPointerEvent) => {
    if (e.button !== 0 || !comp) return;
    wrap.current?.focus({ preventScroll: true });
    if (tool === 'select') { setSelected(null); setKeySel(null); return; }
    e.preventDefault();
    const at = toStage(e.clientX, e.clientY);
    setGesture({ kind: 'draw', x0: at.x, y0: at.y, x1: at.x, y1: at.y });
  };
  const pressLayer = (e: ReactPointerEvent, layer: Layer) => {
    if (e.button !== 0 || tool !== 'select') return;
    e.stopPropagation();
    wrap.current?.focus({ preventScroll: true });
    setSelected(layer.id);
    setKeySel(null);
    setPlaying(false);
    setGesture({ kind: 'move', id: layer.id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
  };
  const pressSize = (e: ReactPointerEvent, layer: Layer) => {
    e.stopPropagation();
    e.preventDefault();
    setGesture({ kind: 'size', id: layer.id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
  };

  const gestureNow = useRef(gesture);
  gestureNow.current = gesture;
  useEffect(() => {
    if (!gesture || !comp) return undefined;
    const move = (e: PointerEvent) => {
      const g = gestureNow.current;
      if (!g) return;
      if (g.kind === 'draw') { const at = toStage(e.clientX, e.clientY); setGesture({ ...g, x1: at.x, y1: at.y }); }
      else setGesture({ ...g, dx: (e.clientX - g.x0) / zoom, dy: (e.clientY - g.y0) / zoom });
    };
    const up = () => {
      const g = gestureNow.current;
      setGesture(null);
      if (!g) return;
      if (g.kind === 'draw') { finishDraw(g); return; }
      if (Math.abs(g.dx) < 0.5 && Math.abs(g.dy) < 0.5) return;
      change((c) => {
        const l = c.layers.find((x) => x.id === g.id);
        if (!l) return;
        const now = shownValues(l, g);
        if (g.kind === 'move') { setValue(c.stage, l, 'x', time, now.x); setValue(c.stage, l, 'y', time, now.y); }
        else { setValue(c.stage, l, 'w', time, now.w); setValue(c.stage, l, 'h', time, now.h); }
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    // Started once per gesture; its moves are read from the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gesture?.kind, comp, zoom, time]);

  /** A layer's place and size while it is dragged. */
  const shownValues = (l: Layer, g: Gesture | null) => {
    const x = valueAt(l.props.x, time);
    const y = valueAt(l.props.y, time);
    const w = valueAt(l.props.w, time);
    const h = valueAt(l.props.h, time);
    if (!g || g.kind === 'draw' || g.id !== l.id) return { x, y, w, h };
    if (g.kind === 'move') return { x: Math.round(x + g.dx), y: Math.round(y + g.dy), w, h };
    const s = valueAt(l.props.scale, time) || 1;
    return { x, y, w: Math.max(1, Math.round(w + (2 * g.dx) / s)), h: Math.max(1, Math.round(h + (2 * g.dy) / s)) };
  };

  const finishDraw = (g: Extract<Gesture, { kind: 'draw' }>) => {
    if (!comp) return;
    const kind = tool === 'select' ? 'rect' : tool;
    let w = Math.abs(g.x1 - g.x0);
    let h = Math.abs(g.y1 - g.y0);
    const clicked = w < 8 || h < 8;
    if (clicked) { w = comp.stage.w * 0.2; h = comp.stage.h * 0.2; }
    const centre = clicked ? { x: g.x0, y: g.y0 } : { x: (g.x0 + g.x1) / 2, y: (g.y0 + g.y1) / 2 };
    addLayer(kind, { ...centre, w, h });
    setTool('select');
  };

  const addLayer = (kind: LayerKind, at: { x: number; y: number; w?: number; h?: number }, more?: Partial<Layer>) => {
    let id = '';
    change((c) => {
      const l = newLayer(c, kind, at);
      Object.assign(l, more);
      c.layers.push(l);
      id = l.id;
    });
    setSelected(id);
    setKeySel(null);
    if (kind === 'text') window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('.mo-words textarea')?.select(), 60);
    return id;
  };

  const putPicture = async (file: File) => {
    const api = window.mobius.motion;
    if (!api?.attach || !path || !comp) return;
    const url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); }).catch(() => '');
    if (!url) return;
    const got = await api.attach(path, file.name || 'Picture.png', url.slice(url.indexOf(',') + 1));
    if (isNotesFailure(got)) { setNote(got.message); return; }
    pictureCache.set(`${path}|${got.ref}`, url);
    const size = await new Promise<{ w: number; h: number }>((res) => { const img = new Image(); img.onload = () => res({ w: img.naturalWidth, h: img.naturalHeight }); img.onerror = () => res({ w: 400, h: 300 }); img.src = url; });
    const fit = Math.min(1, (comp.stage.w * 0.6) / size.w, (comp.stage.h * 0.6) / size.h);
    addLayer('picture', { x: comp.stage.w / 2, y: comp.stage.h / 2, w: size.w * fit, h: size.h * fit }, { src: got.ref, name: file.name.replace(/\.[^.]+$/, '') || 'Picture' });
  };

  /** A slide's words and shapes as layers that come in one after another; an empty animation takes its background. */
  const makeFromSlide = async (deckPath: string, index: number) => {
    const read = await window.mobius.slides?.read(deckPath).catch(() => null);
    if (!read || isNotesFailure(read) || !comp) { setNote('That deck could not be read.'); return; }
    const slide = parseDeck(read.content)[index];
    if (!slide) { setNote('That slide is not in the deck any more.'); return; }
    const made = fromSlide(slide, parseTheme(read.content), comp.stage, comp);
    if (!made.layers.length) { setNote('That slide has no words or shapes to animate.'); return; }
    const fresh = !comp.layers.length;
    change((c) => {
      if (fresh) c.stage = { ...c.stage, background: made.background };
      c.layers.push(...made.layers.slice(0, Math.max(0, MAX_LAYERS - c.layers.length)));
    });
    setSelected(null);
    setKeySel(null);
    setTime(0);
    setPlaying(true);
    setNote(`Made ${made.layers.length} layers from the slide${made.left ? `; ${made.left} left out (pictures, charts, tables or clips)` : ''}.`);
  };

  /** Records the animation as a film and puts it at the end of a Video project's cut. */
  const sendToVideo = async (project: string) => {
    const video = window.mobius.video;
    if (!video || !comp || !motion.page || recording) return;
    const stop = new AbortController();
    setPlaying(false);
    setRecording({ project, done: 0, stop });
    try {
      const urls: Record<string, string> = {};
      for (const l of comp.layers) {
        if (l.kind !== 'picture' || !l.src || urls[l.src]) continue;
        const kept = pictureCache.get(`${path}|${l.src}`) ?? await window.mobius.motion?.asset?.(path!, l.src).then((g) => (isNotesFailure(g) ? undefined : g.dataUrl)).catch(() => undefined);
        if (kept) urls[l.src] = kept;
      }
      const film = await recordMotion(comp, await loadPictures(urls), (done) => setRecording((r) => (r ? { ...r, done } : r)), stop.signal);
      const data = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(film.blob); });
      const added = await video.addClip(project, `${motion.page.title || 'Animation'}.${film.ext}`, data.slice(data.indexOf(',') + 1));
      if (isNotesFailure(added)) throw new Error(added.message || 'Video could not keep the film.');
      const cut = await video.readCut(project);
      if (isNotesFailure(cut)) throw new Error(cut.message || 'The cut could not be read.');
      const saved = await video.saveCut(project, cutWithClip(cut.text, added.clip, comp.stage.duration), cut.modified);
      if (isNotesFailure(saved)) throw new Error(saved.message || 'The cut could not be saved.');
      setNote(`Added to the end of ${project}'s cut in Video, as ${added.clip}.`);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote(e instanceof Error ? e.message : 'The animation could not go to Video.');
    } finally {
      setRecording(null);
    }
  };

  /** Writes the animation as a Lottie file in its files folder, pictures inside it. */
  const exportLottie = async () => {
    const api = window.mobius.motion;
    if (!api?.attach || !path || !comp || !motion.page) return;
    const pictures: Record<string, string> = {};
    for (const l of comp.layers) {
      if (l.kind !== 'picture' || !l.src || pictures[l.src]) continue;
      const kept = pictureCache.get(`${path}|${l.src}`);
      if (kept) { pictures[l.src] = kept; continue; }
      const got = await api.asset?.(path, l.src).catch(() => null);
      if (got && !isNotesFailure(got)) pictures[l.src] = got.dataUrl;
    }
    const { lottie, left } = toLottie(comp, motion.page.title, pictures);
    const saved = await api.attach(path, `${motion.page.title || 'Animation'} Lottie.json`, toBase64(new TextEncoder().encode(JSON.stringify(lottie)))).catch(() => null);
    if (!saved || isNotesFailure(saved)) { setNote((saved && isNotesFailure(saved) && saved.message) || 'The Lottie file could not be saved.'); return; }
    const where = decodeURIComponent(saved.ref);
    setNote(`Saved as Lottie: ${where}${left ? `. ${left === 1 ? 'A picture layer was' : `${left} picture layers were`} left out: the picture could not be read.` : ''}`);
  };

  /** Brings in a Lottie file's layers; an animation with nothing in it takes on its size, speed and length too. */
  const bringInLottie = async (file: File) => {
    const api = window.mobius.motion;
    if (!path || !comp) return;
    let json: unknown;
    try { json = JSON.parse(await file.text()); } catch { setNote(`${file.name} is not a Lottie file: it is not JSON.`); return; }
    const read = fromLottie(json);
    if ('problem' in read) { setNote(read.problem); return; }
    const brought = reId(comp, read);
    const room = Math.max(0, MAX_LAYERS - comp.layers.length);
    const layers = brought.layers.slice(0, room);
    let lost = brought.left + (brought.layers.length - layers.length);
    for (const l of layers) {
      const url = brought.pictures[l.id];
      if (!url) continue;
      const ext = /^data:image\/(png|jpe?g|gif|webp|svg)/.exec(url)?.[1]?.replace('jpeg', 'jpg') ?? 'png';
      const got = api?.attach ? await api.attach(path, `${l.name || 'Picture'}.${ext}`, url.slice(url.indexOf(',') + 1)).catch(() => null) : null;
      if (got && !isNotesFailure(got)) { l.src = got.ref; pictureCache.set(`${path}|${got.ref}`, url); } else { l.kind = 'rect'; lost++; }
    }
    if (!layers.length) { setNote(`Nothing in ${file.name} could come in${lost ? `: its ${lost === 1 ? 'layer is' : `${lost} layers are`} drawn paths, precomps or the like` : ''}.`); return; }
    const fresh = !comp.layers.length;
    change((c) => {
      if (fresh) c.stage = { ...brought.stage };
      c.layers.push(...layers);
    });
    setSelected(null);
    setKeySel(null);
    setTime(0);
    setNote(`Brought in ${layers.length === 1 ? 'a layer' : `${layers.length} layers`} from ${file.name}${lost ? `; ${lost} left out (paths or precomps)` : ''}.`);
  };

  // Keys: Space plays, tools by letter, Delete removes the chosen key or layer, arrows nudge (Shift: 10), , and . step a frame.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === 'Escape' && t?.closest?.('.mo-view, .mo-inspector') && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) { wrap.current?.focus(); return; }
      const typing = !!t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 'z' || k === 'y') && t?.closest?.('.mo-view, .mo-inspector') && !typing) {
        e.preventDefault();
        if (k === 'y' || e.shiftKey) historyNow.current.redo(); else historyNow.current.undo();
        return;
      }
      if (!t?.closest?.('.mo-view, .mo-inspector') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable || e.ctrlKey || e.metaKey || e.altKey || !comp) return;
      if (e.key === ' ' && t.tagName !== 'BUTTON') { e.preventDefault(); setPlaying((p) => !p); return; }
      if (e.key === 'Escape') { setSelected(null); setKeySel(null); setTool('select'); return; }
      if (e.key === 'Home') { e.preventDefault(); setTime(0); return; }
      if (e.key === 'End') { e.preventDefault(); setTime(comp.stage.duration); return; }
      if (e.key === ',' || e.key === '.') { e.preventDefault(); setPlaying(false); setTime((x) => toFrame(comp.stage, x + (e.key === '.' ? 1 : -1) / comp.stage.fps)); return; }
      const byKey = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (byKey && !e.shiftKey) { setTool(byKey.id); e.preventDefault(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (keySel) { const k = keySel; change((c) => { const l = c.layers.find((x) => x.id === k.layer); if (l) toggleKey(c.stage, l, k.prop, k.t); }); setKeySel(null); return; }
        if (selected) { const id = selected; change((c) => { c.layers = c.layers.filter((l) => l.id !== id); }); setSelected(null); }
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (d && selected) {
        e.preventDefault();
        const id = selected;
        change((c) => { const l = c.layers.find((x) => x.id === id); if (!l) return; setValue(c.stage, l, 'x', time, valueAt(l.props.x, time) + d[0]!); setValue(c.stage, l, 'y', time, valueAt(l.props.y, time) + d[1]!); });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [comp, selected, keySel, time, change]);

  if (!motion.page) {
    return (
      <section className="mo-view mo-empty-view" aria-label="Motion">
        <EmptyState app="motion" label="No animation open" title={motion.notebooks.some((n) => n.pages.length) ? 'No animation open' : 'No animations yet'} line="Animate titles, logos and explainers: layers that move on a keyframe timeline." action={{ label: 'New animation', run: () => newItemIn(motion, null, MOTION_WORDS.defaultGroup), keys: 'Ctrl+N' }} />
      </section>
    );
  }
  if (!comp) return <section className="mo-view" aria-label="Motion"><p className="mo-problem" role="alert">{parsed && 'problem' in parsed ? parsed.problem : 'This animation could not be read.'}</p></section>;

  const frame = frameAt(comp, time);
  const sel = selected ? comp.layers.find((l) => l.id === selected) ?? null : null;
  const drawn = (d: Drawn): Drawn => {
    if (!gesture || gesture.kind === 'draw' || gesture.id !== d.layer.id) return d;
    const v = shownValues(d.layer, gesture);
    return { ...d, ...v };
  };
  const selDrawn = sel ? frame.find((d) => d.layer.id === sel.id) : undefined;
  const presetEntries: MenuEntry[] = PRESETS.map((p) => ({ label: p.name, disabled: !sel, run: () => { if (!sel) return; const id = sel.id; change((c) => { const l = c.layers.find((x) => x.id === id); if (l) applyPreset(c.stage, l, p.id, time); }); setOpened((o) => new Set(o).add(id)); } }));
  const fileEntries: MenuEntry[] = [
    { label: 'Animation settings…', run: () => setSettingUp(true) },
    { label: 'Add a picture…', run: () => picker.current?.click() },
    ...(onAsk ? [{ label: 'Animate with Mobius…', run: () => setAsking(true), separated: true }] : []),
    { label: 'Start from a slide…', run: () => setFromSlides(true) },
    { label: 'Send to Video…', disabled: !comp.layers.length || !!recording, run: () => setToVideo(true), separated: true },
    { label: 'Export as Lottie…', run: () => void exportLottie() },
    { label: 'Bring in a Lottie file…', run: () => lottiePicker.current?.click() },
    { label: 'Duplicate the layer', disabled: !sel, run: () => { if (!sel) return; change((c) => { const l = c.layers.find((x) => x.id === sel.id); if (!l) return; const copy = structuredClone(l); copy.id = `l${Date.now().toString(36)}`; copy.name = `${l.name} copy`; c.layers.splice(c.layers.indexOf(l) + 1, 0, copy); }); }, separated: true },
    { label: 'Bring forward', disabled: !sel, run: () => { if (!sel) return; change((c) => { const i = c.layers.findIndex((x) => x.id === sel.id); if (i >= 0 && i < c.layers.length - 1) c.layers.splice(i + 1, 0, ...c.layers.splice(i, 1)); }); } },
    { label: 'Send backward', disabled: !sel, run: () => { if (!sel) return; change((c) => { const i = c.layers.findIndex((x) => x.id === sel.id); if (i > 0) c.layers.splice(i - 1, 0, ...c.layers.splice(i, 1)); }); } },
    { label: 'Delete the layer', disabled: !sel, danger: true, run: () => { if (!sel) return; change((c) => { c.layers = c.layers.filter((l) => l.id !== sel.id); }); setSelected(null); } },
  ];
  const shareEntries: MenuEntry[] = [
    { label: 'Send to Video…', disabled: !comp.layers.length || !!recording, run: () => setToVideo(true) },
    { label: 'Export as Lottie…', run: () => void exportLottie() },
  ];
  const transport = <>
    <button type="button" className="strip-btn doc-bar-btn" aria-label="Go to the start" title="Go to the start (Home)" onClick={() => { setTime(0); }}><Icon><path d="M5 4v12M15 4l-8 6 8 6z" /></Icon></button>
    <button type="button" className="strip-btn doc-bar-btn" aria-label={playing ? 'Stop' : 'Play'} title={`${playing ? 'Stop' : 'Play'} (Space)`} aria-pressed={playing} onClick={() => setPlaying((p) => !p)}><Icon>{playing ? <path d="M6 4h3v12H6zM11 4h3v12h-3z" /> : <path d="M6 4l10 6-10 6z" />}</Icon></button>
    <span className="mo-clock" aria-label="Time">{timeText(comp.stage, time)} <span className="muted">/ {timeText(comp.stage, comp.stage.duration)}</span></span>
  </>;
  const draw = gesture?.kind === 'draw' ? gesture : null;

  return (
    <section className="mo-view" aria-label={`Animation: ${motion.page.title}`} data-tool={tool}>
      <ToolbarUndoFrom undo={() => history.undo()} redo={() => history.redo()} />
      {one ? <>
        <OneBarTools app="motion" name={fileEntries} add={[{ label: 'Picture…', run: () => picker.current?.click() }, { label: 'From a slide…', run: () => setFromSlides(true) }]}
          groups={[
            TOOLS.map((t) => ({ label: t.label, title: `${t.label} (${t.key.toUpperCase()})`, icon: <Icon>{t.icon}</Icon>, pressed: tool === t.id, run: () => setTool(t.id) })),
            [{ label: 'Animate', title: sel ? 'A ready-made move for the chosen layer, at the playhead' : 'A ready-made move: choose a layer first', icon: <Icon>{MOVE}</Icon>, disabled: !sel && !onAsk, menu: [...presetEntries, ...(onAsk ? [{ label: 'Animate with Mobius…', run: () => setAsking(true), separated: true }] : [])] }],
          ]} />
        <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: send it to Video, or save it for other apps', icon: BAR_ICONS.share, menu: shareEntries }} /></OneBarEnd>
      </> : <>
        <ToolbarControls label="Tools">
          {TOOLS.map((t) => (
            <button key={t.id} type="button" className="strip-btn doc-bar-btn" aria-label={t.label} title={`${t.label} (${t.key.toUpperCase()})`} aria-pressed={tool === t.id} onClick={() => setTool(t.id)}><Icon>{t.icon}</Icon></button>
          ))}
          <button type="button" className="strip-btn bar-text-btn" title="A picture from this computer, as a layer" onClick={() => picker.current?.click()}>Picture…</button>
        </ToolbarControls>
        <ToolbarControls label="Play">
          {transport}
        </ToolbarControls>
        <ToolbarControls label="Animate">
          <Menu label="Animate" entries={presetEntries} trigger={<button type="button" className="strip-btn bar-text-btn" disabled={!sel} title="A ready-made move for the chosen layer, at the playhead">Animate ▾</button>} />
          <button type="button" className="strip-btn bar-text-btn" title="Size, frames a second, length and background" onClick={() => setSettingUp(true)}>Settings…</button>
          <button type="button" className="strip-btn bar-text-btn" title="Record it as a film and add it to the end of a Video project's cut" disabled={!comp.layers.length || !!recording} onClick={() => setToVideo(true)}>To Video…</button>
        </ToolbarControls>
        {onAsk && <ToolbarControls label="Mobius">
          <button type="button" className="strip-btn bar-text-btn" title="Say how things should move, and Mobius sets the keys" onClick={() => setAsking(true)}>With Mobius…</button>
        </ToolbarControls>}
      <AppMenu label="Motion" entries={fileEntries} />
      </>}

      <div className="mo-stage-wrap" ref={wrap} tabIndex={-1}>
        <svg ref={stageEl} className="mo-stage" role="application" aria-label="Stage" viewBox={`0 0 ${comp.stage.w} ${comp.stage.h}`} style={{ width: comp.stage.w * zoom, height: comp.stage.h * zoom }} onPointerDown={pressStage}>
          <rect width={comp.stage.w} height={comp.stage.h} fill={comp.stage.background} />
          {frame.map((d) => <LayerShape key={d.layer.id} d={drawn(d)} path={path!} onPress={pressLayer} />)}
          {selDrawn && (() => {
            const d = drawn(selDrawn);
            const box = boxOf(d);
            const k = 1 / zoom;
            return (
              <g className="mo-selection" transform={`translate(${d.x} ${d.y}) rotate(${d.rotation})`}>
                <rect x={-box.w / 2} y={-box.h / 2} width={box.w} height={box.h} strokeWidth={1.5 * k} />
                {d.layer.kind !== 'text' && <rect className="mo-handle" x={box.w / 2 - 5 * k} y={box.h / 2 - 5 * k} width={10 * k} height={10 * k} strokeWidth={1.5 * k} onPointerDown={(e) => pressSize(e, d.layer)} />}
              </g>
            );
          })()}
          {draw && <rect className="mo-drawing" x={Math.min(draw.x0, draw.x1)} y={Math.min(draw.y0, draw.y1)} width={Math.abs(draw.x1 - draw.x0)} height={Math.abs(draw.y1 - draw.y0)} strokeWidth={1.5 / zoom} />}
        </svg>
      </div>
      {one && <div className="mo-transport glass-over" role="group" aria-label="Play">{transport}</div>}

      <Timeline comp={comp} time={time} setTime={(t) => { setPlaying(false); setTime(t); }} selected={selected} keySel={keySel} opened={opened}
        onSelect={(id) => { setSelected(id); setKeySel(null); }} onOpen={(id) => setOpened((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
        onKey={(k) => { setSelected(k.layer); setKeySel(k); }} change={change} />

      <input ref={lottiePicker} type="file" accept=".json,application/json" hidden aria-label="Lottie file to bring in" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void bringInLottie(f); }} />
      <input ref={picker} type="file" accept="image/*" hidden aria-label="Picture for a layer" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void putPicture(f); }} />
      {recording && (
        <div className="mo-recording" role="status" aria-label="Recording for Video">
          <span>Recording for {recording.project}… {Math.round(recording.done * 100)}%</span>
          <span className="mo-recording-bar" aria-hidden="true"><span style={{ width: `${recording.done * 100}%` }} /></span>
          <Button kind="quiet" onClick={() => recording.stop.abort()}>Stop</Button>
        </div>
      )}
      {note && <div className="mo-note ui-undo" role="status"><span className="ui-undo-text">{note}</span></div>}

      <PanelTab id="inspector" name="Inspector" shown>
        <MotionInspector comp={comp} sel={sel} time={time} keySel={keySel} change={change} onSettings={() => setSettingUp(true)} onSlide={() => setFromSlides(true)} onMobius={onAsk ? () => setAsking(true) : undefined}
          onPreset={(p) => presetEntries.find((x) => x.label === PRESETS.find((q) => q.id === p)?.name)?.run()} onKeyGone={() => setKeySel(null)} />
      </PanelTab>
      <AnimateDialog open={asking} onOpenChange={setAsking} chosen={sel?.name ?? null} onAsk={(words) => {
        setAsking(false);
        if (!onAsk) return;
        showPanel('mobius');
        onAsk(animatePrompt(words, comp, sel, time));
      }} />
      <VideoDialog open={toVideo} onOpenChange={setToVideo} seconds={comp.stage.duration} onSend={(project) => { setToVideo(false); void sendToVideo(project); }} />
      <SlideDialog open={fromSlides} onOpenChange={setFromSlides} adding={comp.layers.length > 0} onMake={(deck, slideIndex) => { setFromSlides(false); void makeFromSlide(deck, slideIndex); }} />
      <SettingsDialog open={settingUp} onOpenChange={setSettingUp} stage={comp.stage} onChange={(next) => change((c) => {
        // Layers that ran to the old end run to the new one.
        for (const l of c.layers) { if (l.out >= c.stage.duration - 1e-6 || l.out > next.duration) l.out = next.duration; l.in = Math.min(l.in, next.duration); }
        c.stage = next;
      })} />
    </section>
  );
}

/** Layers back to front as rows (the front one at the top, as After Effects lists them), each with its bar and keys. */
function Timeline({ comp, time, setTime, selected, keySel, opened, onSelect, onOpen, onKey, change }: {
  comp: Composition; time: number; setTime: (t: number) => void; selected: string | null; keySel: { layer: string; prop: PropName; t: number } | null;
  opened: ReadonlySet<string>; onSelect: (id: string) => void; onOpen: (id: string) => void; onKey: (k: { layer: string; prop: PropName; t: number }) => void;
  change: (fn: (c: Composition) => void) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const { stage } = comp;
  const pct = (t: number) => `${(t / stage.duration) * 100}%`;
  const timeAt = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r) return 0;
    return toFrame(stage, ((clientX - r.left) / r.width) * stage.duration);
  };
  const perPx = () => stage.duration / (track.current?.getBoundingClientRect().width || 1);
  /** Drags with the pointer; `done` gets how far it went, in seconds. */
  const drag = (e: ReactPointerEvent, moving: (dt: number) => void, done: (dt: number) => void) => {
    e.stopPropagation();
    e.preventDefault();
    const x0 = e.clientX;
    const k = perPx();
    const move = (ev: PointerEvent) => moving((ev.clientX - x0) * k);
    const up = (ev: PointerEvent) => { window.removeEventListener('pointermove', move); done((ev.clientX - x0) * k); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
  };
  const [shift, setShift] = useState<{ id: string; what: 'bar' | 'in' | 'out' | string; dt: number } | null>(null);
  const scrub = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    setTime(timeAt(e.clientX));
    const move = (ev: PointerEvent) => setTime(timeAt(ev.clientX));
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), { once: true });
  };
  const ticks = useMemo(() => {
    const every = stage.duration <= 5 ? 0.5 : stage.duration <= 20 ? 1 : stage.duration <= 60 ? 5 : 10;
    return Array.from({ length: Math.floor(stage.duration / every) + 1 }, (_, i) => i * every);
  }, [stage.duration]);
  const rows = [...comp.layers].reverse();
  return (
    <div className="mo-timeline" role="group" aria-label="Timeline">
      <div className="mo-tl-head">
        <span className="mo-tl-name muted">Layers</span>
        <div className="mo-tl-track mo-ruler" ref={track} onPointerDown={scrub} role="slider" aria-label="Playhead" aria-valuemin={0} aria-valuemax={stage.duration} aria-valuenow={Math.round(time * 100) / 100} aria-valuetext={timeText(stage, time)} tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); setTime(toFrame(stage, time + (e.key === 'ArrowRight' ? 1 : -1) / stage.fps)); } }}>
          {ticks.map((t) => <span key={t} className="mo-tick" style={{ left: pct(t) }}>{Number.isInteger(t) ? `${t}s` : ''}</span>)}
        </div>
      </div>
      <div className="mo-tl-rows">
        {rows.map((l) => {
          const bar = shift?.id === l.id ? shift : null;
          const start = Math.max(0, Math.min(stage.duration, l.in + (bar && (bar.what === 'bar' || bar.what === 'in') ? bar.dt : 0)));
          const end = Math.max(start, Math.min(stage.duration, l.out + (bar && (bar.what === 'bar' || bar.what === 'out') ? bar.dt : 0)));
          const props = (Object.keys(l.props) as PropName[]).filter((p) => isAnimated(l.props[p] as Prop<number | string>));
          return (
            <div key={l.id} className="mo-tl-layer" data-selected={selected === l.id || undefined}>
              <div className="mo-tl-row">
                <span className="mo-tl-name">
                  <button type="button" className="mo-caret" aria-label={`${opened.has(l.id) ? 'Hide' : 'Show'} the keys of ${l.name}`} aria-expanded={opened.has(l.id)} disabled={!props.length} onClick={() => onOpen(l.id)}>{opened.has(l.id) ? '▾' : '▸'}</button>
                  <button type="button" className="mo-layer-name" aria-pressed={selected === l.id} onClick={() => onSelect(l.id)}><span className="mo-kind" data-kind={l.kind} aria-hidden="true" />{l.name}</button>
                </span>
                <div className="mo-tl-track" onPointerDown={scrub}>
                  <div className="mo-bar" style={{ left: pct(start), width: pct(end - start) }} aria-label={`${l.name} shows from ${timeText(stage, start)} to ${timeText(stage, end)}`}
                    onPointerDown={(e) => { onSelect(l.id); drag(e, (dt) => setShift({ id: l.id, what: 'bar', dt }), (dt) => { setShift(null); if (Math.abs(dt) < 1 / stage.fps / 2) return; change((c) => { const x = c.layers.find((y) => y.id === l.id); if (!x) return; const len = x.out - x.in; x.in = toFrame(c.stage, Math.max(0, Math.min(c.stage.duration - len, x.in + dt))); x.out = toFrame(c.stage, x.in + len); }); }); }}>
                    <span className="mo-bar-end" data-end="in" onPointerDown={(e) => drag(e, (dt) => setShift({ id: l.id, what: 'in', dt }), (dt) => { setShift(null); change((c) => { const x = c.layers.find((y) => y.id === l.id); if (x) x.in = toFrame(c.stage, Math.max(0, Math.min(x.out, x.in + dt))); }); })} />
                    <span className="mo-bar-end" data-end="out" onPointerDown={(e) => drag(e, (dt) => setShift({ id: l.id, what: 'out', dt }), (dt) => { setShift(null); change((c) => { const x = c.layers.find((y) => y.id === l.id); if (x) x.out = toFrame(c.stage, Math.min(c.stage.duration, Math.max(x.in, x.out + dt))); }); })} />
                  </div>
                  {keyTimes(l).map((t) => <span key={t} className="mo-key mo-key-sum" style={{ left: pct(t) }} aria-hidden="true" />)}
                </div>
              </div>
              {opened.has(l.id) && props.map((p) => {
                const keys = l.props[p] as { t: number; v: unknown; ease?: Ease }[];
                return (
                  <div key={p} className="mo-tl-row mo-tl-prop">
                    <span className="mo-tl-name mo-prop-name">{PROP_NAMES[p]}</span>
                    <div className="mo-tl-track" onPointerDown={scrub}>
                      {keys.map((k) => {
                        const moving = shift?.id === l.id && shift.what === `${p}@${k.t}`;
                        const at = moving ? Math.max(0, Math.min(stage.duration, k.t + shift.dt)) : k.t;
                        const chosen = keySel?.layer === l.id && keySel.prop === p && Math.abs(keySel.t - k.t) < 1e-6;
                        return (
                          <button key={k.t} type="button" className="mo-key" data-ease={k.ease ?? 'linear'} aria-pressed={chosen} aria-label={`${PROP_NAMES[p]} key at ${timeText(stage, k.t)}`} style={{ left: pct(at) }}
                            onPointerDown={(e) => drag(e, (dt) => setShift({ id: l.id, what: `${p}@${k.t}`, dt }), (dt) => {
                              setShift(null);
                              if (Math.abs(dt) < 1 / stage.fps / 2) { onKey({ layer: l.id, prop: p, t: k.t }); setTime(k.t); return; }
                              const to = toFrame(stage, Math.max(0, Math.min(stage.duration, k.t + dt)));
                              change((c) => { const x = c.layers.find((y) => y.id === l.id); if (x) moveKey(c.stage, x, p, k.t, to); });
                              onKey({ layer: l.id, prop: p, t: to });
                            })} />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
        {!rows.length && <p className="mo-tl-empty muted">Draw a shape or write some words on the stage to start.</p>}
      </div>
      {rows.length > 0 && <div className="mo-playhead" style={{ left: `calc(var(--mo-names) + 6px + (100% - var(--mo-names) - 20px) * ${time / stage.duration})` }} aria-hidden="true" />}
    </div>
  );
}

function NumberField({ label, value, onChange, step = 1, min, max, hideLabel }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; hideLabel?: boolean }) {
  return (
    <label className="mo-field">
      <span data-hidden={hideLabel || undefined}>{label}</span>
      <input type="number" aria-label={label} value={Math.round(value * 100) / 100} step={step} min={min} max={max} onChange={(e) => { const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v)) onChange(v); }} />
    </label>
  );
}

const SHOWN_PROPS = (kind: LayerKind): NumProp[] => NUM_PROPS.filter((p) => !(kind === 'text' && (p === 'w' || p === 'h')));
const PROP_STEP: Record<NumProp, number> = { x: 1, y: 1, w: 1, h: 1, scale: 0.05, rotation: 1, opacity: 0.05 };

/** The Inspector: the chosen layer's words and look, and each property with its stopwatch and key; or the animation's. */
function MotionInspector({ comp, sel, time, keySel, change, onSettings, onSlide, onMobius, onPreset, onKeyGone }: {
  comp: Composition; sel: Layer | null; time: number; keySel: { layer: string; prop: PropName; t: number } | null;
  change: (fn: (c: Composition) => void) => void; onSettings: () => void; onSlide: () => void; onMobius?: () => void; onPreset: (p: (typeof PRESETS)[number]['id']) => void; onKeyGone: () => void;
}) {
  const { stage } = comp;
  if (!sel) {
    return (
      <div className="mo-inspector" aria-label="This animation">
        <strong>This animation</strong>
        <dl className="mo-facts">
          <div><dt>Size</dt><dd>{stage.w} × {stage.h}</dd></div>
          <div><dt>Frames a second</dt><dd>{stage.fps}</dd></div>
          <div><dt>Length</dt><dd>{timeText(stage, stage.duration)}</dd></div>
          <div><dt>Layers</dt><dd>{comp.layers.length}</dd></div>
        </dl>
        <div className="mo-row">
          <Button onClick={onSettings}>Settings…</Button>
          <Button onClick={onSlide}>Start from a slide…</Button>
        </div>
        {onMobius && <Button onClick={onMobius}>Animate with Mobius…</Button>}
        <p className="muted">Draw a shape with a tool, or choose a layer to change it here. Turn on a property’s stopwatch to animate it: each change then sets a key at the playhead.</p>
      </div>
    );
  }
  const id = sel.id;
  const edit = (fn: (l: Layer, c: Composition) => void) => change((c) => { const l = c.layers.find((x) => x.id === id); if (l) fn(l, c); });
  const key = keySel && keySel.layer === id ? keySel : null;
  const keyNow = key ? (sel.props[key.prop] as Prop<number | string>) : null;
  const keyHere = key && keyNow && isAnimated(keyNow) ? keyNow.find((k) => Math.abs(k.t - key.t) < 1e-6) : undefined;
  const fill = valueAt(sel.props.fill, time);
  return (
    <div className="mo-inspector" aria-label={`About the ${kindName(sel.kind).toLowerCase()}`}>
      <TextField label="Layer name" value={sel.name} maxLength={80} onChange={(name) => edit((l) => { l.name = name.slice(0, 80) || kindName(l.kind); })} />
      {sel.kind === 'text' && (
        <>
          <label className="mo-words">
            <span>Words</span>
            <textarea rows={3} value={sel.text ?? ''} maxLength={2000} onChange={(e) => { const v = e.target.value; edit((l) => { l.text = v; }); }} />
          </label>
          <div className="mo-row">
            <NumberField label="Size" value={sel.size ?? 96} min={4} max={1000} onChange={(v) => edit((l) => { l.size = Math.round(Math.min(1000, Math.max(4, v))); })} />
            <Switch label="Bold" checked={!!sel.bold} onChange={(b) => edit((l) => { if (b) l.bold = true; else delete l.bold; })} />
          </div>
          <Segmented label="Font" wide value={sel.font ?? 'sans'} onChange={(f) => edit((l) => { if (f === 'sans') delete l.font; else l.font = f; })} choices={[{ value: 'sans', label: 'Sans' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Mono' }]} />
        </>
      )}
      {sel.kind === 'rect' && <NumberField label="Corner radius" value={sel.radius ?? 0} min={0} onChange={(v) => edit((l) => { if (v > 0) l.radius = Math.round(v); else delete l.radius; })} />}
      <div className="mo-props" role="group" aria-label="Properties">
        <strong>Properties <span className="muted">at {timeText(stage, time)}</span></strong>
        {[...SHOWN_PROPS(sel.kind), ...(sel.kind === 'picture' ? [] : ['fill' as const])].map((p) => {
          const prop = sel.props[p] as Prop<number | string>;
          const animated = isAnimated(prop);
          const keyed = animated && prop.some((k) => Math.abs(k.t - time) < 0.5 / stage.fps);
          return (
            <div key={p} className="mo-prop" data-animated={animated || undefined}>
              <button type="button" className="mo-watch" aria-pressed={animated} aria-label={`Animate ${PROP_NAMES[p]}`} title={animated ? `Stop animating ${PROP_NAMES[p]}` : `Animate ${PROP_NAMES[p]}: changes set keys at the playhead`}
                onClick={() => { edit((l, c) => toggleAnimated(c.stage, l, p, time)); onKeyGone(); }}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="11" r="6" /><path d="M10 11V8M8.5 3.5h3" /></svg>
              </button>
              {p === 'fill'
                ? <label className="mo-field"><span>{PROP_NAMES[p]}</span><input type="color" aria-label={PROP_NAMES[p]} value={String(fill)} onChange={(e) => { const v = e.target.value; edit((l, c) => setValue(c.stage, l, 'fill', time, v)); }} /></label>
                : <NumberField label={PROP_NAMES[p]} value={Number(valueAt(prop, time))} step={PROP_STEP[p]} onChange={(v) => edit((l, c) => setValue(c.stage, l, p, time, p === 'opacity' ? Math.min(1, Math.max(0, v)) : v))} />}
              <button type="button" className="mo-keybtn" aria-pressed={keyed} aria-label={`${keyed ? 'Remove the' : 'Add a'} ${PROP_NAMES[p]} key here`} title={keyed ? 'Remove the key at the playhead' : 'Add a key at the playhead'} onClick={() => edit((l, c) => toggleKey(c.stage, l, p, time))}>{keyed ? '◆' : '◇'}</button>
            </div>
          );
        })}
      </div>
      {key && keyHere && (
        <div className="mo-keybox" role="group" aria-label="The chosen key">
          <strong>{PROP_NAMES[key.prop]} key at {timeText(stage, key.t)}</strong>
          <span className="mo-field-name">From here to the next key</span>
          <Segmented label="Ease" value={keyHere.ease ?? 'linear'} onChange={(ease: Ease) => edit((l, c) => setEase(c.stage, l, key.prop, key.t, ease))} choices={EASES.map((e) => ({ value: e, label: EASE_SHORT[e] }))} />
          <Button kind="quiet" onClick={() => { edit((l, c) => toggleKey(c.stage, l, key.prop, key.t)); onKeyGone(); }}>Delete the key</Button>
        </div>
      )}
      <div className="mo-row">
        <NumberField label="Shows from (s)" value={sel.in} step={1 / stage.fps} min={0} max={sel.out} onChange={(v) => edit((l, c) => { l.in = toFrame(c.stage, Math.min(l.out, Math.max(0, v))); })} />
        <NumberField label="To (s)" value={sel.out} step={1 / stage.fps} min={sel.in} max={stage.duration} onChange={(v) => edit((l, c) => { l.out = toFrame(c.stage, Math.max(l.in, Math.min(c.stage.duration, v))); })} />
      </div>
      <div className="mo-presets" role="group" aria-label="Ready-made moves">
        <span className="mo-field-name">Ready-made moves, at the playhead</span>
        <div className="mo-preset-row">
          {PRESETS.map((p) => <Button key={p.id} kind="quiet" onClick={() => onPreset(p.id)}>{p.name}</Button>)}
        </div>
      </div>
    </div>
  );
}

const FPS = [24, 25, 30, 60] as const;
const EASE_SHORT: Record<Ease, string> = { linear: 'Steady', in: 'In', out: 'Out', inout: 'In‑out', hold: 'Hold' };

/** Say how things should move; Mobius sets the keys, as a change to keep or discard. */
function AnimateDialog({ open, onOpenChange, chosen, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; chosen: string | null; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Animate with Mobius" description={chosen ? `Say how things should move. Mobius starts from ${chosen}, the chosen layer, and the playhead.` : 'Say how things should move. Mobius sets the keys, and you keep or discard the change.'}
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="mo-words">
        <span>How should it move?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="The title slides in from the left and settles; the dot pops in after it" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="mo-ideas" role="group" aria-label="Ideas">
        {ANIMATE_IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}
      </div>
    </Dialog>
  );
}

/** Pick the Video project the animation goes to, as a clip at the end of its cut. */
/** Pick a Video project for a recorded film to go to the end of (Motion's and Scene's Send to Video). */
export function VideoDialog({ open, onOpenChange, seconds, onSend, what = 'animation' }: { open: boolean; onOpenChange: (o: boolean) => void; seconds: number; onSend: (project: string) => void; what?: string }) {
  const [projects, setProjects] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setChosen(null);
    void window.mobius.video?.projects().then((got) => {
      if (!live) return;
      const names = isNotesFailure(got) ? [] : got.map((p) => p.name);
      setProjects(names);
      if (names.length === 1) setChosen(names[0]!);
    }).catch(() => setProjects([]));
    return () => { live = false; };
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Send to Video" description={`The ${what} is recorded as a film (it takes ${Math.ceil(seconds)} seconds, as long as it plays) and added to the end of the project's cut, to move where you like.`}
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!chosen} onClick={() => { if (chosen) onSend(chosen); }}>Record and add</Button></>}>
      <div className="mo-list mo-list-short" role="listbox" aria-label="Video projects">
        {projects === null && <p className="muted">Reading your Video projects…</p>}
        {projects !== null && !projects.length && <p className="muted">No Video projects yet. Make one in Video first.</p>}
        {(projects ?? []).map((name) => (
          <div key={name} role="option" tabIndex={0} aria-selected={name === chosen} className="mo-option" onClick={() => setChosen(name)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChosen(name); } }}>
            <span>{name}</span>
          </div>
        ))}
      </div>
    </Dialog>
  );
}

/** Pick a deck and one of its slides to animate. */
function SlideDialog({ open, onOpenChange, adding, onMake }: { open: boolean; onOpenChange: (o: boolean) => void; adding: boolean; onMake: (deck: string, slide: number) => void }) {
  const [decks, setDecks] = useState<{ path: string; title: string; folder: string }[] | null>(null);
  const [deck, setDeck] = useState<string | null>(null);
  const [slides, setSlides] = useState<string[] | null>(null);
  const [slide, setSlide] = useState(0);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setDeck(null);
    setSlides(null);
    void window.mobius.slides?.list().then((got) => {
      if (!live || isNotesFailure(got)) return;
      setDecks(got.flatMap((nb) => nb.pages.map((pg) => ({ path: pg.path, title: pg.title, folder: nb.name }))));
    }).catch(() => setDecks([]));
    return () => { live = false; };
  }, [open]);
  useEffect(() => {
    if (!deck) return undefined;
    let live = true;
    setSlides(null);
    setSlide(0);
    void window.mobius.slides?.read(deck).then((got) => {
      if (!live || isNotesFailure(got)) return;
      setSlides(parseDeck(got.content).map((s, i) => s.title || s.kicker || s.bullets[0] || `Slide ${i + 1}`));
    }).catch(() => setSlides([]));
    return () => { live = false; };
  }, [deck]);
  const pick = (choose: () => void) => (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Start from a slide" wide
      description={adding ? 'Its words and shapes go on top of the layers here, each coming in a moment after the one before.' : 'Its words and shapes become layers that come in one after another, on its background.'}
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!deck || !slides?.length} onClick={() => { if (deck) onMake(deck, slide); }}>Animate it</Button></>}>
      <div className="mo-pick">
        <div className="mo-list" role="listbox" aria-label="Decks">
          {decks === null && <p className="muted">Reading your decks…</p>}
          {decks !== null && !decks.length && <p className="muted">No decks yet. Make one in Slides first.</p>}
          {(decks ?? []).slice(0, 200).map((d) => (
            <div key={d.path} role="option" tabIndex={0} aria-selected={d.path === deck} className="mo-option" onClick={() => setDeck(d.path)} onKeyDown={pick(() => setDeck(d.path))}>
              <span>{d.title}</span><span className="muted">{d.folder}</span>
            </div>
          ))}
        </div>
        <div className="mo-list" role="listbox" aria-label="Slides">
          {!deck && <p className="muted">Choose a deck.</p>}
          {deck && slides === null && <p className="muted">Reading the deck…</p>}
          {(slides ?? []).map((title, i) => (
            <div key={i} role="option" tabIndex={0} aria-selected={i === slide} className="mo-option" onClick={() => setSlide(i)} onKeyDown={pick(() => setSlide(i))}>
              <span>{i + 1}. {title}</span>
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

function SettingsDialog({ open, onOpenChange, stage, onChange }: { open: boolean; onOpenChange: (o: boolean) => void; stage: Stage; onChange: (next: Stage) => void }) {
  const size = SIZES.find((s) => s.w === stage.w && s.h === stage.h)?.id ?? '';
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Animation settings" wide description="The stage's size, how many frames a second it plays at, how long it runs and its background."
      actions={<Button kind="primary" onClick={() => onOpenChange(false)}>Done</Button>}>
      <div className="mo-settings">
        <span className="mo-field-name">Size</span>
        <Segmented<string> label="Size" value={size} onChange={(id) => { const s = SIZES.find((x) => x.id === id); if (s) onChange({ ...stage, w: s.w, h: s.h }); }} choices={SIZES.map((s) => ({ value: s.id, label: `${s.label} · ${s.w}×${s.h}` }))} />
        <span className="mo-field-name">Frames a second</span>
        <Segmented<string> label="Frames a second" value={String(stage.fps)} onChange={(v) => onChange({ ...stage, fps: Number(v) })} choices={FPS.map((f) => ({ value: String(f), label: String(f) }))} />
      </div>
      <div className="mo-row">
        <NumberField label="Length (s)" value={stage.duration} min={0.1} max={600} step={0.5} onChange={(v) => onChange({ ...stage, duration: Math.round(Math.min(600, Math.max(0.1, v)) * 1000) / 1000 })} />
        <label className="mo-field"><span>Background</span><input type="color" aria-label="Background" value={stage.background} onChange={(e) => onChange({ ...stage, background: e.target.value })} /></label>
      </div>
    </Dialog>
  );
}

