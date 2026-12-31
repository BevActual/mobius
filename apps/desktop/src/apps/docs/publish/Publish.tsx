import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenu } from '../../../common/basics/ContextMenu';
import { withSteps, isNotesFailure } from '@mobius/shared';
import { NotesSidebar, newItemIn } from '../../../common/library/NotesSidebar';
import { PUBLISH_WORDS } from '../../../common/people/guest-words';
import { EmptyState } from '../../../common/basics/EmptyState';
import { useUndo } from '../../../common/basics/useUndo';
import { useUndoKeys } from '../../../common/basics/undo-keys';
import type { NotesState } from '../../../common/library/useNotes';
import { onPrintKey } from '../../../ui/find-box';
import { AppMenu, BAR_ICONS, Button, Dialog, FootTools, OneBarEnd, OneBarTools, OneTool, PanelTab, Segmented, Slider, Switch, TextField, ToolbarControls, ToolbarUndoFrom, useNoSide, useOneBar, useShowPanelTab, type BarTool, type MenuEntry } from '../../../ui';
import {
  MARK_ROOM, PAPERS, PX_PER_MM, STYLE_IDS, cropMarks, STYLE_NAMES, addMaster, addPage, baselineStep, findItem, freshId, freshStory, isRight, linkFrame, masterItemsOn, movePage,
  pageNumber, parsePublication, removeItems, removeMaster, removePage, setStyle, spreads, styleVars, stylesOf, textArea, threadOf, unlinkFrame,
  pictureLook, writePublication, type Align, type FontId, type ItemKind, type PageSetup, type PaperId, type PubItem, type Publication, type StyleId, type TextStyle,
} from './publish-format';
import { panned, pictureBox, zoomed, type Crop } from './publish-crop';
import { drawnAsPng } from '../../../common/media/drawn-picture';
import { flowStory, storyBlocks, type Flowed } from './publish-flow';
import { checkPublication, type Issue } from './publish-check';
import { docPictures, layoutFromDoc, settleEmptyFrames } from './publish-layout';
import { TEMPLATES, type TemplateId } from './publish-templates';
import './publish.css';

export function PublishSidebar(props: { publish: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { publish, ...rest } = props;
  return <NotesSidebar notes={publish} words={PUBLISH_WORDS} {...rest} />;
}

type Tool = 'select' | 'text' | 'picture' | 'rect' | 'ellipse' | 'line';
const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;
const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode }[] = [
  { id: 'select', label: 'Select', key: 'v', icon: <path d="M5 3l10 6-4.5 1.2L13 15l-2 1-2.4-4.8L5 14z" /> },
  { id: 'text', label: 'Text frame', key: 't', icon: <><rect x="3.5" y="3.5" width="13" height="13" rx="1" /><path d="M7 7h6M10 7v7" /></> },
  { id: 'picture', label: 'Picture frame', key: 'f', icon: <><rect x="3.5" y="3.5" width="13" height="13" rx="1" /><path d="M3.5 3.5l13 13M16.5 3.5l-13 13" /></> },
  { id: 'rect', label: 'Rectangle', key: 'r', icon: <rect x="3.5" y="5" width="13" height="10" rx="1" /> },
  { id: 'ellipse', label: 'Ellipse', key: 'e', icon: <ellipse cx="10" cy="10" rx="6.5" ry="5" /> },
  { id: 'line', label: 'Line', key: 'l', icon: <path d="M4 16 16 4" /> },
];
const KIND_NAMES: Record<ItemKind, string> = { text: 'Text frame', picture: 'Picture frame', shape: 'Shape', line: 'Line', number: 'Page number' };

/** Pictures read once per publication and file, as data: addresses. */
const pictureCache = new Map<string, string>();
function PubPicture({ path, src, look }: { path: string; src?: string; look: CSSProperties }) {
  const key = `${path}|${src ?? ''}`;
  const [url, setUrl] = useState<string | null>(() => pictureCache.get(key) ?? null);
  useEffect(() => {
    if (!src) { setUrl(null); return undefined; }
    const kept = pictureCache.get(key);
    if (kept) { setUrl(kept); return undefined; }
    let live = true;
    void window.mobius.publish?.asset?.(path, src).then((got) => {
      if (!live || !got || isNotesFailure(got)) return;
      pictureCache.set(key, got.dataUrl);
      setUrl(got.dataUrl);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [key, path, src]);
  if (!src) return <span className="pub-picture-empty" aria-hidden="true" />;
  return url ? <span className="pub-picture-clip"><img className="pub-picture" src={url} alt="" draggable={false} style={look} /></span> : <span className="pub-picture-empty" data-loading aria-hidden="true" />;
}

const px = (mm: number) => mm * PX_PER_MM;
const boxStyle = (it: PubItem): CSSProperties => ({ left: px(Math.min(it.x, it.x + (it.kind === 'line' ? it.w : 0))), top: px(Math.min(it.y, it.y + (it.kind === 'line' ? it.h : 0))), width: px(Math.abs(it.w)), height: px(Math.abs(it.h)) });

/** The whole of a picture being moved in its frame, faint, so what is cropped away can be seen. */
function CropGhost({ it, size, url }: { it: PubItem; size: { w: number; h: number }; url?: string }) {
  const box = pictureBox(it, size);
  return url ? <img className="pub-crop-ghost" src={url} alt="" draggable={false} style={{ left: px(box.x), top: px(box.y), width: px(box.w), height: px(box.h) }} /> : null;
}

/** One item drawn on a page (or a printed page). */
function ItemView({ it, path, flowed, page, selected, onPress, onHandle, linkable, fromMaster, cropping, onCrop }: {
  it: PubItem; path: string; flowed: Map<string, Flowed>; page: number; selected?: boolean; linkable?: boolean; fromMaster?: boolean;
  /** The picture's size in pixels while it is being moved in its frame: the part outside shows faintly. */ cropping?: { w: number; h: number };
  onCrop?: (it: PubItem) => void;
  onPress?: (e: ReactPointerEvent, it: PubItem) => void;
  onHandle?: (e: ReactPointerEvent, it: PubItem, corner: 'nw' | 'ne' | 'sw' | 'se') => void;
}) {
  const story = it.story ? flowed.get(it.story) : undefined;
  const html = story?.html.get(it.id) ?? '';
  const last = story && it.story ? [...story.html.keys()].pop() === it.id : false;
  const style: CSSProperties = { ...boxStyle(it) };
  if (it.kind === 'shape') Object.assign(style, { background: it.fill ?? 'transparent', borderColor: it.stroke ?? 'transparent', borderWidth: it.stroke ? `${(it.weight ?? 1) * 96 / 72}px` : 0, borderRadius: it.shape === 'ellipse' ? '50%' : 0 });
  if (it.kind === 'text' && it.fill) style.background = it.fill;
  if (it.radius && (it.kind === 'picture' || (it.kind === 'shape' && it.shape !== 'ellipse'))) style.borderRadius = px(it.radius);
  if (it.kind === 'picture' && it.stroke) Object.assign(style, { outline: `${(it.weight ?? 1) * 96 / 72}px solid ${it.stroke}`, outlineOffset: `-${(it.weight ?? 1) * 96 / 72}px` });
  const label = it.kind === 'text' ? `Text frame${html ? '' : ', empty'}` : KIND_NAMES[it.kind];
  return (
    <div className="pub-item" data-kind={it.kind} data-item={it.id} data-selected={selected || undefined} data-linkable={linkable || undefined} data-from-master={fromMaster || undefined} data-cropping={cropping ? true : undefined} onDoubleClick={onCrop && it.kind === 'picture' && it.src ? () => onCrop(it) : undefined} style={style}
      role={onPress ? 'button' : undefined} aria-label={onPress ? label : undefined} onPointerDown={onPress ? (e) => onPress(e, it) : undefined}>
      {it.kind === 'text' && (
        <div className="pub-story" style={{ columnCount: it.columns ?? 1, columnGap: px(it.gutter ?? 0) }} dangerouslySetInnerHTML={{ __html: html }} />
      )}
      {it.kind === 'text' && last && story?.overset && <span className="pub-overset" role="img" aria-label={`${story.left} words don't fit`} title={`${story.left} words don't fit. Make the frame bigger, or carry the text on.`}>+</span>}
      {cropping && it.src && <CropGhost it={it} size={cropping} url={pictureCache.get(`${path}|${it.src}`)} />}
      {it.kind === 'picture' && <PubPicture path={path} src={it.src} look={pictureLook(it)} />}
      {it.kind === 'line' && (
        <svg className="pub-line" width="100%" height="100%" viewBox={`0 0 ${Math.max(1, Math.abs(px(it.w)))} ${Math.max(1, Math.abs(px(it.h)))}`} preserveAspectRatio="none" aria-hidden="true">
          <line x1={it.w >= 0 ? 0 : Math.abs(px(it.w))} y1={it.h >= 0 ? 0 : Math.abs(px(it.h))} x2={it.w >= 0 ? Math.abs(px(it.w)) : 0} y2={it.h >= 0 ? Math.abs(px(it.h)) : 0} stroke={it.stroke ?? '#1a1a1a'} strokeWidth={(it.weight ?? 1) * 96 / 72} />
        </svg>
      )}
      {it.kind === 'number' && <span className="pub-number">{page < 0 ? '#' : pageNumber(page)}</span>}
      {selected && onHandle && it.kind !== 'line' && (['nw', 'ne', 'sw', 'se'] as const).map((c) => <span key={c} className="pub-handle" data-corner={c} aria-hidden="true" onPointerDown={(e) => onHandle(e, it, c)} />)}
      {selected && onHandle && it.kind === 'line' && <span className="pub-handle" data-corner="end" aria-hidden="true" style={{ left: it.w >= 0 ? '100%' : 0, top: it.h >= 0 ? '100%' : 0 }} onPointerDown={(e) => onHandle(e, it, 'se')} />}
    </div>
  );
}

/** A page drawn small: its paper and the boxes on it, the master's under its own. */
function Thumb({ pub, page }: { pub: Publication; page: number }) {
  const items = [...masterItemsOn(pub, page), ...(pub.pages[page]?.items ?? [])];
  return (
    <svg viewBox={`0 0 ${pub.page.w} ${pub.page.h}`} aria-hidden="true" style={{ aspectRatio: `${pub.page.w} / ${pub.page.h}` }}>
      <rect width={pub.page.w} height={pub.page.h} className="pub-thumb-paper" />
      {items.map((it, j) => it.kind === 'line'
        ? <line key={`${it.id}-${j}`} x1={it.x} y1={it.y} x2={it.x + it.w} y2={it.y + it.h} className="pub-thumb-line" />
        : <rect key={`${it.id}-${j}`} x={it.x} y={it.y} width={it.w} height={it.h} className="pub-thumb-item" data-kind={it.kind} style={it.kind === 'shape' && it.fill ? { fill: it.fill } : undefined} />)}
    </svg>
  );
}

/** A page at full size: the master's items under its own. */
function PageBody({ pub, page, path, flowed, children }: { pub: Publication; page: number; path: string; flowed: Map<string, Flowed>; children?: ReactNode }) {
  return (
    <>
      {masterItemsOn(pub, page).map((it) => <ItemView key={`m-${it.id}`} it={it} path={path} flowed={flowed} page={page} fromMaster />)}
      {children}
    </>
  );
}

/** Every story laid through its frames. */
function useFlow(pub: Publication | null): Map<string, Flowed> {
  return useMemo(() => {
    const out = new Map<string, Flowed>();
    if (!pub || typeof document === 'undefined') return out;
    const vars = styleVars(stylesOf(pub));
    const box = (item: PubItem) => ({ id: item.id, w: px(item.w), h: px(item.h), columns: item.columns, gutter: px(item.gutter ?? 0) });
    for (const [story, words] of Object.entries(pub.stories)) {
      let frames = threadOf(pub, story).map(({ item }) => box(item));
      // A master's text (a running head) is the same on every page: it shows whole in its own frame.
      if (!frames.length) frames = pub.masters.flatMap((m) => m.items).filter((it) => it.kind === 'text' && it.story === story).slice(0, 1).map(box);
      out.set(story, flowStory(storyBlocks(words), frames, vars));
    }
    return out;
  }, [pub]);
}

type Gesture =
  | { kind: 'draw'; page: number; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'move'; id: string; x0: number; y0: number; dx: number; dy: number }
  | { kind: 'pan'; id: string; size: { w: number; h: number }; x0: number; y0: number; dx: number; dy: number }
  | { kind: 'resize'; id: string; corner: 'nw' | 'ne' | 'sw' | 'se'; x0: number; y0: number; dx: number; dy: number };

/** Snaps a length to the page's edges, middle and margins when within 2 mm. */
function snapTo(v: number, lines: readonly number[]): number {
  let best = v;
  let gap = 2;
  for (const l of lines) if (Math.abs(l - v) < gap) { gap = Math.abs(l - v); best = l; }
  return Math.round(best * 10) / 10;
}

/** Lays every story of `pub` through its frames, adding pages to `story` until its words fit (at most 60). */
function carryOn(p: Publication, story: string): number {
  const vars = styleVars(stylesOf(p));
  const frames = () => threadOf(p, story).map(({ item }) => ({ id: item.id, w: px(item.w), h: px(item.h), columns: item.columns, gutter: px(item.gutter ?? 0) }));
  let added = 0;
  for (let guard = 0; guard < 60 && flowStory(storyBlocks(p.stories[story] ?? ''), frames(), vars).overset; guard += 1) {
    const thread = threadOf(p, story);
    const like = thread[thread.length - 1]?.item;
    const at = addPage(p, p.pages.length - 1, story);
    if (at < 0) break;
    const made = p.pages[at]!.items[p.pages[at]!.items.length - 1];
    if (made && like?.columns) { made.columns = like.columns; made.gutter = like.gutter; }
    added += 1;
  }
  return added;
}

/** The size in pixels of a publication's picture, or null when it can't be read. */
async function pictureSize(path: string, src: string): Promise<{ w: number; h: number } | null> {
  const key = `${path}|${src}`;
  let url = pictureCache.get(key);
  if (!url) {
    const got = await window.mobius.publish?.asset?.(path, src).catch(() => null);
    if (!got || isNotesFailure(got)) return null;
    url = got.dataUrl;
    pictureCache.set(key, url);
  }
  return new Promise((res) => { const img = new Image(); img.onload = () => res({ w: img.naturalWidth, h: img.naturalHeight }); img.onerror = () => res(null); img.src = url!; });
}

/** The desk's edge around a spread, and the room the settings beside a choice take at its right (foot.css). */
const DESK_EDGE = 24, CARD_ROOM = 344;
/** A window too small for a spread and the settings beside it. */
const SMALL = '(max-width: 860px)';
function useSmall(): boolean {
  const [small, setSmall] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(SMALL).matches);
  useEffect(() => {
    const list = window.matchMedia?.(SMALL);
    if (!list) return undefined;
    const on = () => setSmall(list.matches);
    on();
    list.addEventListener('change', on);
    return () => list.removeEventListener('change', on);
  }, []);
  return small;
}

export function PublishView({ publish, onPrint, onAsk }: { publish: NotesState; onPrint?: () => void; onAsk?: (prompt: string) => void }) {
  const path = publish.page?.path ?? null;
  const parsed = useMemo(() => (publish.page ? parsePublication(publish.text) : null), [publish.page, publish.text]);
  const pub = parsed && 'pub' in parsed ? parsed.pub : null;
  const flowed = useFlow(pub);
  const [tool, setTool] = useState<Tool>('select');
  const [selected, setSelected] = useState<string | null>(null);
  const [current, setCurrent] = useState(0);
  const [zoom, setZoom] = useState(0.75);
  const [linking, setLinking] = useState<string | null>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [settingUp, setSettingUp] = useState(false);
  // The page strip: the page being dragged, and the one whose menu is open.
  const [lifted, setLifted] = useState<number | null>(null);
  const [pageMenu, setPageMenu] = useState<{ x: number; y: number; page: number } | null>(null);
  const [printing, setPrinting] = useState(false);
  const [stylesOpen, setStylesOpen] = useState(false);
  /** The check before printing: what it found, and whether Print waits on it. */
  const [check, setCheck] = useState<{ issues: Issue[]; thenPrint: boolean } | null>(null);
  const [layingOut, setLayingOut] = useState(false);
  const [picking, setPicking] = useState(false);
  const one = useOneBar();
  // With the Desk on (docs/design/publish.md, With the Desk on): each spread fills the desk, the pages are a strip at its
  // foot, and what is chosen has its settings beside it. A small window shows a page at a time.
  const strip = useNoSide() && one;
  const small = useSmall() && strip;
  const showPanel = useShowPanelTab();
  /** The master being changed, if one is: the desk shows it in place of the pages. */
  const [editing, setEditing] = useState<string | null>(null);
  const [grid, setGrid] = useState(() => { try { return localStorage.getItem('mobius.publish.grid') === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('mobius.publish.grid', grid ? '1' : '0'); } catch { /* kept for this run only */ } }, [grid]);
  const desk = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pickFor = useRef<string | null>(null);
  useEffect(() => { setSelected(null); setLinking(null); setCurrent(0); setEditing(null); }, [path]);
  // A publication opens at a zoom its pages fit across the desk at (no more than 100%), and keeps fitting as the
  // desk narrows or widens (a panel opening beside it) until the zoom is chosen by hand.
  const pageWide = pub ? (strip ? (small ? 1 : Math.max(1, ...spreads(pub.pages.length, pub.page.facing).map((spread) => spread.length))) : pub.page.facing ? 2 : 1) * px(pub.page.w) : 0;
  const pageTall = pub ? px(pub.page.h) : 0;
  /** How wide the desk is, for keeping a spread clear of the settings beside it; 0 where they take none of it. */
  const [deskWide, setDeskWide] = useState(0);
  const [fitAgain, setFitAgain] = useState(0);
  const zoomedByHand = useRef(false);
  useEffect(() => { zoomedByHand.current = false; }, [path]);
  useEffect(() => {
    const el = desk.current;
    if (!el || !pageWide) return undefined;
    const fit = () => {
      if (strip) {
        const look = getComputedStyle(el), tall = el.clientHeight - parseFloat(look.paddingTop) - parseFloat(look.paddingBottom) - (editing ? 60 : 0), wide = el.clientWidth;
        if (zoomedByHand.current || tall < 80 || wide < 120) return;
        const z = Math.max(0.1, Math.min(1.5, Math.floor(Math.min(tall / pageTall, (wide - 2 * DESK_EDGE) / pageWide) * 100) / 100));
        setZoom(z);
        // Settings kept in their column have taken their room already.
        const kept = document.querySelector('.dock.inspector:not([data-beside], [hidden])');
        setDeskWide(small || kept ? 0 : wide);
        return;
      }
      const room = el.clientWidth - 80;
      if (room > 100 && !zoomedByHand.current) setZoom(Math.max(0.25, Math.min(1, Math.floor((room / pageWide) * 20) / 20)));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [path, pageWide, pageTall, strip, small, editing, fitAgain]);
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 4000); return () => window.clearTimeout(t); }, [note]);

  // On the Desk the page in hand is the one in view, followed as the desk scrolls (but not on the way to a page asked for).
  const going = useRef(0);
  const pageCount = pub?.pages.length ?? 0;
  useEffect(() => {
    const el = desk.current;
    if (!strip || !el || editing || !pageCount) return undefined;
    const look = () => {
      if (Date.now() < going.current) return;
      const mid = el.getBoundingClientRect().top + el.clientHeight / 2;
      let best: number[] = [], gap = Infinity;
      for (const spread of el.querySelectorAll<HTMLElement>('.pub-spread')) {
        const r = spread.getBoundingClientRect(), d = Math.abs((r.top + r.bottom) / 2 - mid);
        if (d < gap) { gap = d; best = [...spread.querySelectorAll<HTMLElement>('[data-page]')].map((p) => Number(p.dataset.page)); }
      }
      if (best.length) setCurrent((c) => (best.includes(c) ? c : best[0]!));
    };
    el.addEventListener('scroll', look, { passive: true });
    return () => el.removeEventListener('scroll', look);
  }, [strip, editing, pageCount]);

  const history = useUndo('publish', path, publish.text, publish.edit);
  const change = useCallback((fn: (p: Publication) => void) => {
    if (!pub) return;
    const next = structuredClone(pub);
    fn(next);
    const text = writePublication(next);
    history.record(publish.text, text);
    publish.edit(text);
  }, [pub, publish, history]);
  useUndoKeys('.pub-view', () => history.undo(), () => history.redo());

  /** A pointer's place on a page, in millimetres. */
  const mmOn = (page: number, clientX: number, clientY: number) => {
    const el = desk.current?.querySelector<HTMLElement>(`[data-page="${page}"] .pub-page`);
    if (!el || !pub) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return { x: ((clientX - r.left) / r.width) * pub.page.w, y: ((clientY - r.top) / r.height) * pub.page.h };
  };
  const guides = (page: number) => {
    if (!pub) return { xs: [], ys: [] };
    const a = textArea(pub.page, Math.max(0, page));
    return { xs: [0, pub.page.w / 2, pub.page.w, a.x, a.x + a.w], ys: [0, pub.page.h / 2, pub.page.h, a.y, a.y + a.h] };
  };

  // A picture being moved in its frame (double-click): its size in pixels, and a zoom by the wheel not kept yet.
  const [cropping, setCropping] = useState<{ id: string; size: { w: number; h: number }; draft?: Crop } | null>(null);
  const cropNow = useRef(cropping);
  cropNow.current = cropping;
  const startCrop = async (it: PubItem) => {
    if (!path || !it.src || tool !== 'select') return;
    const size = await pictureSize(path, it.src);
    if (!size?.w || !size.h) { setNote('That picture could not be read.'); return; }
    setSelected(it.id);
    setCropping({ id: it.id, size });
  };
  useEffect(() => { if (cropping && (cropping.id !== selected || tool !== 'select')) setCropping(null); }, [cropping, selected, tool]);
  const keepCrop = (id: string, crop: Crop) => change((p) => { const f = findItem(p, id); if (f) Object.assign(f.item, crop); });
  const cropItem = pub && cropping ? findItem(pub, cropping.id)?.item : undefined;
  /** Zooms the picture being cropped about a place in its frame; a run of the wheel is one step to undo. */
  const zoomCrop = (by: number, at?: { x: number; y: number }) => {
    const now = cropNow.current;
    if (!now || !cropItem) return;
    const next = { ...now, draft: zoomed({ ...cropItem, ...now.draft }, now.size, by, at) };
    cropNow.current = next;
    setCropping(next);
  };
  const keepCropNow = useRef(keepCrop);
  keepCropNow.current = keepCrop;
  useEffect(() => {
    if (!cropping?.draft) return undefined;
    const { id, draft, size } = cropping;
    const t = window.setTimeout(() => { keepCropNow.current(id, draft); setCropping({ id, size }); }, 250);
    return () => window.clearTimeout(t);
  }, [cropping]);
  const zoomCropNow = useRef(zoomCrop);
  zoomCropNow.current = zoomCrop;
  useEffect(() => {
    const el = desk.current;
    if (!el || !cropping?.id) return undefined;
    // Not React's own: that one cannot stop the desk scrolling.
    const wheel = (e: WheelEvent) => {
      const frame = (e.target as HTMLElement).closest?.<HTMLElement>('.pub-item[data-cropping]');
      if (!frame) return;
      e.preventDefault();
      const r = frame.getBoundingClientRect();
      const mm = PX_PER_MM * zoom;
      zoomCropNow.current(Math.exp(-e.deltaY / 500), { x: (e.clientX - r.left) / mm, y: (e.clientY - r.top) / mm });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [cropping?.id, zoom]);

  const pressPage = (e: ReactPointerEvent, page: number) => {
    if (e.button !== 0 || !pub) return;
    if (page >= 0) setCurrent(page);
    if (tool === 'select') { setSelected(null); return; }
    e.preventDefault();
    const at = mmOn(page, e.clientX, e.clientY);
    setGesture({ kind: 'draw', page, x0: at.x, y0: at.y, x1: at.x, y1: at.y });
  };
  const pressItem = (e: ReactPointerEvent, it: PubItem) => {
    if (e.button !== 0 || !pub) return;
    e.stopPropagation();
    const found = findItem(pub, it.id);
    if (found && found.page >= 0) setCurrent(found.page);
    if (linking) {
      const story = linking;
      setLinking(null);
      if (it.kind !== 'text') { setNote('Only a text frame can carry the text on.'); return; }
      const result: { was: ReturnType<typeof linkFrame> } = { was: 'linked' };
      change((p) => { result.was = linkFrame(p, it.id, story); });
      setNote(result.was === 'has words' ? 'That frame has words of its own. Empty it first, or pick another.' : 'The text carries on in that frame.');
      setSelected(it.id);
      return;
    }
    if (tool !== 'select') return;
    if (cropping?.id === it.id) {
      e.preventDefault();
      setGesture({ kind: 'pan', id: it.id, size: cropping.size, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
      return;
    }
    setSelected(it.id);
    setGesture({ kind: 'move', id: it.id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
  };
  const pressHandle = (e: ReactPointerEvent, it: PubItem, corner: 'nw' | 'ne' | 'sw' | 'se') => {
    e.stopPropagation();
    e.preventDefault();
    setGesture({ kind: 'resize', id: it.id, corner, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 });
  };

  // The gesture follows the pointer anywhere on the screen, and ends where it is let go.
  const gestureNow = useRef(gesture);
  gestureNow.current = gesture;
  useEffect(() => {
    if (!gesture || !pub) return undefined;
    const scale = PX_PER_MM * zoom;
    const move = (e: PointerEvent) => {
      const g = gestureNow.current;
      if (!g) return;
      if (g.kind === 'draw') { const at = mmOn(g.page, e.clientX, e.clientY); setGesture({ ...g, x1: at.x, y1: at.y }); }
      else setGesture({ ...g, dx: (e.clientX - g.x0) / scale, dy: (e.clientY - g.y0) / scale });
    };
    const up = () => {
      const g = gestureNow.current;
      setGesture(null);
      if (!g) return;
      if (g.kind === 'draw') { finishDraw(g); return; }
      if (Math.abs(g.dx) < 0.2 && Math.abs(g.dy) < 0.2) return;
      change((p) => {
        const found = findItem(p, g.id);
        if (!found) return;
        Object.assign(found.item, moved(found.item, g, found.page));
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    // Started once per gesture; its moves are read from the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gesture?.kind, pub, zoom]);

  /** Where an item is while it is moved or sized. */
  const moved = (it: PubItem, g: Gesture, page: number): Partial<PubItem> => {
    if (g.kind === 'pan') return panned(it, g.size, g.dx, g.dy);
    const { xs, ys } = guides(page);
    if (g.kind === 'move') {
      const x = snapTo(it.x + g.dx, xs);
      const y = snapTo(it.y + g.dy, ys);
      // The far edge snaps too, when the near one did not.
      const x2 = x === Math.round((it.x + g.dx) * 10) / 10 ? snapTo(x + it.w, xs) - it.w : x;
      const y2 = y === Math.round((it.y + g.dy) * 10) / 10 ? snapTo(y + it.h, ys) - it.h : y;
      return { x: Math.round(x2 * 10) / 10, y: Math.round(y2 * 10) / 10, w: it.w, h: it.h };
    }
    if (g.kind !== 'resize') return it;
    if (it.kind === 'line') return { x: it.x, y: it.y, w: Math.round((it.w + g.dx) * 10) / 10, h: Math.round((it.h + g.dy) * 10) / 10 };
    let { x, y } = it;
    let r = it.x + it.w;
    let b = it.y + it.h;
    if (g.corner.includes('w')) x = snapTo(it.x + g.dx, xs); else r = snapTo(r + g.dx, xs);
    if (g.corner.includes('n')) y = snapTo(it.y + g.dy, ys); else b = snapTo(b + g.dy, ys);
    return { x: Math.min(x, r - 3), y: Math.min(y, b - 3), w: Math.max(3, r - x), h: Math.max(3, b - y) };
  };

  const finishDraw = (g: Extract<Gesture, { kind: 'draw' }>) => {
    if (!pub) return;
    const { xs, ys } = guides(g.page);
    let x0 = snapTo(Math.min(g.x0, g.x1), xs);
    let y0 = snapTo(Math.min(g.y0, g.y1), ys);
    let w = snapTo(Math.max(g.x0, g.x1), xs) - x0;
    let h = snapTo(Math.max(g.y0, g.y1), ys) - y0;
    const clicked = tool !== 'line' && (w < 4 || h < 4);
    if (clicked) { w = tool === 'text' ? 80 : 60; h = tool === 'text' ? 50 : 40; x0 = Math.round(g.x0); y0 = Math.round(g.y0); }
    let id = '';
    change((p) => {
      const kind: ItemKind = tool === 'text' ? 'text' : tool === 'picture' ? 'picture' : tool === 'line' ? 'line' : 'shape';
      id = freshId(p, kind);
      const it: PubItem = { id, kind, x: Math.round(x0 * 10) / 10, y: Math.round(y0 * 10) / 10, w: Math.round(w * 10) / 10, h: Math.round(h * 10) / 10 };
      if (kind === 'line') Object.assign(it, { x: Math.round(g.x0 * 10) / 10, y: Math.round(g.y0 * 10) / 10, w: Math.round((g.x1 - g.x0) * 10) / 10, h: Math.round((g.y1 - g.y0) * 10) / 10, stroke: '#1a1a1a', weight: 1 });
      if (kind === 'text') { const s = freshStory(p); p.stories[s] = ''; it.story = s; }
      if (kind === 'shape') Object.assign(it, { shape: tool === 'ellipse' ? 'ellipse' : 'rect', fill: '#d9e2ec' });
      const onto = g.page < 0 ? p.masters.find((m) => m.id === editing)?.items : p.pages[g.page]?.items;
      onto?.push(it);
    });
    setSelected(id);
    setTool('select');
    if (tool === 'picture') { pickFor.current = id; picker.current?.click(); }
    if (tool === 'text') window.setTimeout(() => document.querySelector<HTMLTextAreaElement>('.pub-words textarea')?.focus(), 50);
  };

  const putPicture = async (file: File) => {
    const api = window.mobius.publish;
    const id = pickFor.current;
    pickFor.current = null;
    if (!api?.attach || !path || !id) return;
    let url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); }).catch(() => '');
    if (!url) return;
    let name = file.name || 'Picture.png';
    if (file.type === 'image/svg+xml') {
      const png = await drawnAsPng(url);
      if (!png) { setNote('That picture could not be read.'); return; }
      url = png.url;
      name = name.replace(/\.svg$/i, '') + '.png';
    }
    const got = await api.attach(path, name, url.slice(url.indexOf(',') + 1));
    if (isNotesFailure(got)) { setNote(got.message); return; }
    pictureCache.set(`${path}|${got.ref}`, url);
    change((p) => { const f = findItem(p, id); if (f) { f.item.src = got.ref; f.item.fit ??= 'fill'; } });
  };

  // Keys on the desk: tools by letter, Delete takes the chosen item away, arrows nudge it a millimetre (Shift: 5).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // Esc in a field leaves it for the desk, so the tool keys work again.
      if (e.key === 'Escape' && t?.closest?.('.pub-view, .pub-inspector') && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) { desk.current?.focus(); return; }
      if (!t?.closest?.('.pub-view') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return;
      if (cropping && cropItem) {
        // Moving a picture in its frame: Enter or Esc is done, arrows nudge the picture, + and - zoom it.
        const by = e.shiftKey ? 5 : 1;
        const d = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
        if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); setCropping(null); return; }
        if (d) { e.preventDefault(); keepCrop(cropping.id, panned(cropItem, cropping.size, d[0]!, d[1]!)); return; }
        if (e.key === '+' || e.key === '=' || e.key === '-') { e.preventDefault(); zoomCrop(e.key === '-' ? 1 / 1.1 : 1.1); return; }
      }
      if (e.key === 'Escape') { setLinking(null); setSelected(null); setTool('select'); return; }
      const byKey = TOOLS.find((x) => x.key === e.key.toLowerCase());
      if (byKey && !e.shiftKey) { setTool(byKey.id); e.preventDefault(); return; }
      if (!selected) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); change((p) => removeItems(p, new Set([selected]))); setSelected(null); return; }
      const step = e.shiftKey ? 5 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (d) { e.preventDefault(); change((p) => { const f = findItem(p, selected); if (f) { f.item.x += d[0]!; f.item.y += d[1]!; } }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, change, cropping, cropItem]);

  // Print or save as PDF: every page at its size on a sheet of its own.
  const printNow = () => {
    setPrinting(true);
    window.setTimeout(() => { window.print(); setPrinting(false); }, 150);
    onPrint?.();
  };

  /** Looks the publication over; prints straight away when nothing is wrong and `thenPrint`. */
  const runCheck = async (thenPrint: boolean) => {
    if (!pub || !path) return;
    const srcs = [...new Set([...pub.pages, ...pub.masters].flatMap((pg) => pg.items.flatMap((it) => (it.kind === 'picture' && it.src ? [it.src] : []))))];
    const sizes = new Map(await Promise.all(srcs.map(async (src) => [src, await pictureSize(path, src)] as const)));
    const issues = checkPublication(pub, flowed, sizes);
    if (thenPrint && !issues.length) { printNow(); return; }
    setCheck({ issues, thenPrint });
  };
  const print = () => { void runCheck(true); };
  const printLatest = useRef(print);
  printLatest.current = print;
  const canPrint = !!publish.page;
  useEffect(() => (canPrint ? onPrintKey(() => document.querySelector('.pub-view'), () => printLatest.current()) : undefined), [canPrint]);

  /** A doc as a new publication beside this one (or in the first folder). */
  const layOut = async (doc: { path: string; title: string }, paper: PaperId, facing: boolean) => {
    const docs = window.mobius.docs;
    const api = window.mobius.publish;
    if (!docs || !api) return;
    const read = await docs.read(doc.path);
    if (isNotesFailure(read)) { setNote(read.message); return; }
    const folder = publish.page?.path.split('/')[0] ?? publish.notebooks[0]?.name ?? PUBLISH_WORDS.defaultGroup ?? 'Publications';
    if (!publish.notebooks.some((n) => n.name === folder)) await publish.createNotebook(folder);
    const made = await publish.createPage(folder, doc.title, writePublication(layoutFromDoc('', doc.title, { paper, facing, pictures: [] })));
    if (!made) return;
    const refs: string[] = [];
    for (const ref of docPictures(read.content).slice(0, 40)) {
      const got = await docs.asset?.(doc.path, ref).catch(() => null);
      if (!got || isNotesFailure(got)) continue;
      const kept = await api.attach?.(made, ref.split('/').pop() || 'Picture.png', got.dataUrl.slice(got.dataUrl.indexOf(',') + 1)).catch(() => null);
      if (kept && !isNotesFailure(kept)) { refs.push(kept.ref); pictureCache.set(`${made}|${kept.ref}`, got.dataUrl); }
    }
    const next = layoutFromDoc(read.content, doc.title, { paper, facing, pictures: refs });
    carryOn(next, 's2');
    const laid = flowStory(storyBlocks(next.stories.s2 ?? ''), threadOf(next, 's2').map(({ item }) => ({ id: item.id, w: px(item.w), h: px(item.h), columns: item.columns, gutter: px(item.gutter ?? 0) })), styleVars(stylesOf(next)));
    settleEmptyFrames(next, new Set([...laid.html].filter(([, html]) => html.trim()).map(([id]) => id)));
    publish.edit(writePublication(next));
    setNote(`Laid out “${doc.title}” on ${next.pages.length} ${next.pages.length === 1 ? 'page' : 'pages'}.`);
  };

  /** A new publication from a template, beside this one (or in the first folder). */
  const fromTemplate = async (id: TemplateId) => {
    const t = TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    const folder = publish.page?.path.split('/')[0] ?? publish.notebooks[0]?.name ?? PUBLISH_WORDS.defaultGroup ?? 'Publications';
    if (!publish.notebooks.some((n) => n.name === folder)) await publish.createNotebook(folder);
    await publish.createPage(folder, t.name, writePublication(t.make()));
  };
  const pickers = (
    <>
      <TemplateDialog open={picking} onOpenChange={setPicking} onPick={(id) => { setPicking(false); void fromTemplate(id); }} onLayOut={window.mobius.docs ? () => { setPicking(false); setLayingOut(true); } : undefined} />
      <LayOutDialog open={layingOut} onOpenChange={setLayingOut} onLayOut={(doc, paper, facing) => { setLayingOut(false); void layOut(doc, paper, facing); }} />
    </>
  );

  if (!publish.page) {
    return (
      <section className="pub-view pub-empty-view" aria-label="Page layout">
        <EmptyState waiting={!publish.arrived} app="publish" label="No publication open" title={publish.notebooks.some((n) => n.pages.length) ? 'No publication open' : 'No publications yet'} line="Lay out pages for print and PDF: a flyer, a brochure, a zine or a newsletter." action={{ label: 'New publication', run: () => newItemIn(publish, null, PUBLISH_WORDS.defaultGroup), keys: 'Ctrl+N' }}
          also={{ label: 'All templates…', run: () => setPicking(true) }}
          starts={TEMPLATES.filter((t) => t.id === 'flyer' || t.id === 'newsletter' || t.id === 'cv').map((t) => ({ id: t.id, name: t.name, preview: <span className="pub-thumb-page"><Thumb pub={t.make()} page={0} /></span>, run: () => void fromTemplate(t.id) }))} />
        {pickers}
      </section>
    );
  }
  if (!pub) return <section className="pub-view" aria-label="Page layout"><p className="pub-problem" role="alert">{parsed && 'problem' in parsed ? parsed.problem : 'This publication could not be read.'}</p></section>;

  const sel = selected ? findItem(pub, selected) : null;
  const styles = stylesOf(pub);
  const vars = styleVars(styles) as CSSProperties;
  const master = editing ? pub.masters.find((m) => m.id === editing) ?? null : null;
  const gridStep = px(baselineStep(styles));
  const pageW = px(pub.page.w);
  const pageH = px(pub.page.h);
  const drawRect = gesture?.kind === 'draw' ? gesture : null;
  const shown = (kept: PubItem, page: number): PubItem => {
    const it = cropping?.draft && cropping.id === kept.id ? { ...kept, ...cropping.draft } : kept;
    return gesture && gesture.kind !== 'draw' && gesture.id === it.id ? { ...it, ...moved(it, gesture, page) } : it;
  };
  const scrollToPage = (i: number) => {
    going.current = Date.now() + 700;
    // What is chosen on a page that goes out of view takes its settings with it.
    if (strip && sel && !spreads(pub.pages.length, pub.page.facing && !small).some((spread) => spread.includes(i) && spread.includes(sel.page))) setSelected(null);
    setCurrent(i); if (editing) { setEditing(null); window.setTimeout(() => desk.current?.querySelector(`[data-page="${i}"]`)?.scrollIntoView({ block: strip ? 'center' : 'nearest' }), 30); return; } desk.current?.querySelector(`[data-page="${i}"]`)?.scrollIntoView({ block: strip ? 'center' : 'nearest', behavior: 'smooth' }); };
  const toPlace = (from: number, to: number) => {
    if (from === to || to < 0 || to >= pub.pages.length) return;
    change((p) => movePage(p, from, to));
    setCurrent(to);
    // The keyboard goes with the page it moved.
    requestAnimationFrame(() => document.querySelectorAll<HTMLElement>('.pub-pages .pub-thumb')[to]?.focus());
  };
  const addPageAfter = (story?: string) => {
    let at = -1;
    change((p) => { at = addPage(p, current, story); });
    if (at >= 0) window.setTimeout(() => scrollToPage(at), 60);
  };
  /** A page number at the foot of the master being changed, or of this page. */
  const addNumber = () => {
    let id = '';
    change((p) => {
      id = freshId(p, 'number');
      const area = textArea(p.page, 0);
      const it: PubItem = { id, kind: 'number', x: Math.round((p.page.w / 2 - 6) * 10) / 10, y: Math.round((area.y + area.h + 3) * 10) / 10, w: 12, h: 6 };
      const onto = editing ? p.masters.find((m) => m.id === editing)?.items : p.pages[current]?.items;
      onto?.push(it);
    });
    setSelected(id);
    if (!editing) setNote('Put the page number on a master to show it on every page.');
  };
  const editMaster = (id: string | null) => { setEditing(id); setSelected(null); setLinking(null); desk.current?.scrollTo({ top: 0 }); };
  const newMaster = () => {
    let id = '';
    change((p) => {
      id = addMaster(p);
      // The first master is for every page that has none yet.
      if (p.masters.length === 1) for (const pg of p.pages) pg.master ??= id;
    });
    editMaster(id);
  };
  const pick = (id: string) => { pickFor.current = id; picker.current?.click(); };
  /** A text frame right under a picture, as wide as it, for its caption. */
  const addCaption = (it: PubItem) => {
    let id = '';
    change((p) => {
      const found = findItem(p, it.id);
      if (!found) return;
      id = freshId(p, 'text');
      const story = freshStory(p);
      p.stories[story] = '*Caption*';
      const onto = found.master ? p.masters.find((m) => m.id === found.master)?.items : p.pages[found.page]?.items;
      onto?.push({ id, kind: 'text', story, x: it.x, y: Math.round(Math.min(it.y + it.h + 1.5, p.page.h - 9) * 10) / 10, w: it.w, h: 9 });
    });
    if (id) setSelected(id);
  };
  const deskEntries: MenuEntry[] = [
    { label: 'New from a template…', run: () => setPicking(true) },
    { label: 'Lay out a doc…', run: () => setLayingOut(true), disabled: !window.mobius.docs },
    { label: 'Page setup…', run: () => setSettingUp(true), separated: true },
    { label: 'Text styles…', run: () => setStylesOpen(true) },
    { label: 'Baseline grid', run: () => setGrid((g) => !g), checked: grid },
    ...pub.masters.map((m, i): MenuEntry => ({ label: `Master ${m.id}${m.name === m.id ? '' : `: ${m.name}`}`, run: () => editMaster(editing === m.id ? null : m.id), checked: editing === m.id, separated: i === 0 })),
    { label: 'New master', run: newMaster, separated: !pub.masters.length },
    { label: 'Check before printing…', run: () => { void runCheck(false); }, separated: true },
    { label: 'Print or save as PDF…', run: print },
    { label: 'Delete this page', run: () => change((p) => removePage(p, current)), disabled: pub.pages.length <= 1, danger: true, separated: true },
  ];
  const fileEntries: MenuEntry[] = strip ? deskEntries : [
    { label: 'Page setup…', run: () => setSettingUp(true) },
    { label: 'Text styles…', run: () => setStylesOpen(true) },
    { label: 'New master', run: newMaster },
    { label: 'Add a page', run: () => addPageAfter() },
    { label: 'Delete this page', run: () => change((p) => removePage(p, current)), disabled: pub.pages.length <= 1, danger: true },
    { label: 'New from a template…', run: () => setPicking(true) },
    { label: 'Lay out a doc…', run: () => setLayingOut(true), disabled: !window.mobius.docs },
    { label: 'Check before printing…', run: () => { void runCheck(false); }, separated: true },
    { label: 'Print or save as PDF…', run: print },
  ];

  /** What a spread of `n` pages leaves at its right beyond the middle, so the settings beside a choice never cover it. */
  const clear = (n: number) => {
    const free = deskWide - n * pageW * zoom;
    return !strip || !deskWide || free <= 2 * DESK_EDGE || free / 2 >= CARD_ROOM ? undefined : { marginRight: 2 * Math.min(CARD_ROOM, free - DESK_EDGE) - free };
  };

  /** A page on the desk, or (at -1) the master being changed. */
  const slot = (i: number) => {
    const area = textArea(pub.page, Math.max(0, i));
    const own = i < 0 ? master?.items ?? [] : pub.pages[i]!.items;
    const items = own.map((it) => (
      <ItemView key={it.id} it={shown(it, i)} path={publish.page!.path} flowed={flowed} page={i} selected={selected === it.id} linkable={!!linking && it.kind === 'text'} onPress={pressItem} onHandle={pressHandle}
        cropping={cropping?.id === it.id ? cropping.size : undefined} onCrop={(x) => void startCrop(x)} />
    ));
    return (
      <div key={i} className="pub-page-slot" data-page={i} style={{ width: pageW * zoom, height: pageH * zoom }}>
        <div className="pub-page" role="region" aria-label={i < 0 ? `Master: ${master?.name ?? ''}` : `Page ${i + 1}`} data-current={i === current || undefined} data-master-edit={i < 0 || undefined}
          style={{ width: pageW, height: pageH, transform: `scale(${zoom})` }} onPointerDown={(e) => pressPage(e, i)}>
          <div className="pub-margins" aria-hidden="true" style={{ left: px(area.x), top: px(area.y), width: px(area.w), height: px(area.h) }} />
          {grid && gridStep > 2 && <div className="pub-grid" aria-hidden="true" style={{ left: px(area.x), top: px(area.y), width: px(area.w), height: px(area.h), backgroundSize: `100% ${gridStep}px` }} />}
          {i < 0 ? items : <PageBody pub={pub} page={i} path={publish.page!.path} flowed={flowed}>{items}</PageBody>}
          {drawRect && drawRect.page === i && (
            tool === 'line'
              ? <svg className="pub-drawing-line" style={{ width: pageW, height: pageH }} aria-hidden="true"><line x1={px(drawRect.x0)} y1={px(drawRect.y0)} x2={px(drawRect.x1)} y2={px(drawRect.y1)} /></svg>
              : <div className="pub-drawing" style={{ left: px(Math.min(drawRect.x0, drawRect.x1)), top: px(Math.min(drawRect.y0, drawRect.y1)), width: px(Math.abs(drawRect.x1 - drawRect.x0)), height: px(Math.abs(drawRect.y1 - drawRect.y0)) }} />
          )}
        </div>
        <span className="pub-page-number" aria-hidden="true">{i < 0 ? `Master ${master?.id ?? ''}` : i + 1}</span>
      </div>
    );
  };

  const drawing: BarTool[] = TOOLS.map((t) => ({ label: t.label, title: `${t.label} (${t.key.toUpperCase()})`, icon: <Icon>{t.icon}</Icon>, pressed: tool === t.id, run: () => setTool(t.id) }));
  const looks: BarTool[] = [
    { label: 'Text styles…', title: 'Text styles: body text and headings in every story', icon: BAR_ICONS.style, run: () => setStylesOpen(true) },
    { label: 'Baseline grid', title: 'Baseline grid: lines a body-text line apart', icon: <Icon><path d="M3.5 5h13M3.5 8.3h13M3.5 11.700h13M3.5 15h13" /></Icon>, pressed: grid, run: () => setGrid((g) => !g) },
  ];
  const whole: BarTool[] = [
    { label: 'Page setup…', title: 'Page setup: the paper, facing pages and margins', icon: <Icon><rect x="4.5" y="3" width="11" height="14" rx="1" /><path d="M7 5.500h6v9H7z" strokeDasharray="1.500 1.500" /></Icon>, run: () => setSettingUp(true) },
    { label: 'Print or PDF…', title: 'Print or save as PDF', icon: <Icon><path d="M6 7.500v-4h8v4M6 13.500H4v-6h12v6h-2M6 11.500h8v5H6z" /></Icon>, run: print },
  ];
  const asRows = (tools: readonly BarTool[]): MenuEntry[] => tools.map((t) => ({ label: t.label, run: t.run! }));
  const zoomTools = <>
    <button type="button" className="strip-btn doc-bar-btn" aria-label="Zoom out" title="Zoom out" onClick={() => { zoomedByHand.current = true; setZoom((z) => Math.max(0.25, Math.round((z - 0.25) * 4) / 4)); }}><Icon><path d="M5 10h10" /></Icon></button>
    {strip ? <button type="button" className="pub-zoom" title="Fit the page in the window" aria-label={`Zoom ${Math.round(zoom * 100)}%: fit the page in the window`} onClick={() => { zoomedByHand.current = false; setFitAgain((n) => n + 1); }}>{Math.round(zoom * 100)}%</button>
      : <span className="pub-zoom" aria-label="Zoom">{Math.round(zoom * 100)}%</span>}
    <button type="button" className="strip-btn doc-bar-btn" aria-label="Zoom in" title="Zoom in" onClick={() => { zoomedByHand.current = true; setZoom((z) => Math.min(3, Math.round((z + 0.25) * 4) / 4)); }}><Icon><path d="M5 10h10M10 5v10" /></Icon></button>
  </>;

  const inHand = TOOLS.find((t) => t.id === tool)!;
  const adds: MenuEntry[] = [
    ...(strip ? TOOLS.filter((t) => t.id !== 'select').map((t): MenuEntry => ({ label: t.label, icon: <Icon>{t.icon}</Icon>, keys: t.key.toUpperCase(), run: () => { setTool(t.id); window.setTimeout(() => desk.current?.focus(), 0); } })) : []),
    { label: 'Page', run: () => addPageAfter(), separated: strip }, { label: 'Page number', run: addNumber },
  ];
  const thumbRow = (pg: Publication['pages'][number], i: number) => {
    // The strip lies along the foot on the Desk, and stands at the side without it.
    const back = strip ? 'ArrowLeft' : 'ArrowUp', on = strip ? 'ArrowRight' : 'ArrowDown';
    return (
      <div key={i} className="pub-thumb-row" data-dragging={lifted === i || undefined}
        onDragOver={(e) => { if (lifted !== null) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } }}
        onDrop={(e) => { if (lifted === null) return; e.preventDefault(); toPlace(lifted, i); setLifted(null); }}>
        <button type="button" className="pub-thumb" draggable={pub.pages.length > 1} title={strip ? `Page ${i + 1}. Drag to move it, or Alt+Left and Alt+Right` : 'Drag to move it, or Alt+Up and Alt+Down'} aria-keyshortcuts={`Alt+${back} Alt+${on}`}
          onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', `Page ${i + 1}`); setLifted(i); }} onDragEnd={() => setLifted(null)}
          onKeyDown={(e) => { if (e.altKey && (e.key === back || e.key === on)) { e.preventDefault(); toPlace(i, i + (e.key === back ? -1 : 1)); } }}
          onContextMenu={(e) => { e.preventDefault(); scrollToPage(i); setPageMenu({ x: e.clientX, y: e.clientY, page: i }); }} aria-current={i === current || undefined} aria-label={`Page ${i + 1}`} onClick={() => scrollToPage(i)}>
          <Thumb pub={pub} page={i} />
          {!strip && <span>{i + 1}{pg.master && <small className="pub-thumb-master" title={`Master ${pub.masters.find((m) => m.id === pg.master)?.name ?? pg.master}`}> · {pg.master}</small>}</span>}
        </button>
      </div>
    );
  };
  const chosenItem = sel?.item ?? null;

  return (
    <section className="pub-view" aria-label={`Publication: ${publish.page.title}`} data-tool={tool} data-linking={linking ? true : undefined} data-strip={strip || undefined} data-small={small || undefined} style={vars}>
      <ToolbarUndoFrom undo={() => history.undo()} redo={() => history.redo()} canUndo={history.canUndo} canRedo={history.canRedo} />
      {one ? <>
        <OneBarTools app="publish" groups={strip ? [] : [drawing, looks, whole]} name={fileEntries} add={adds}
          tools={[{ label: 'Frames', entries: asRows(drawing) }, { label: 'Text', entries: asRows(looks) }, ...(strip ? [{ label: 'Publication', entries: asRows(whole) }] : [])]} />
        {strip && <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: print it or save it as a PDF', icon: BAR_ICONS.share, menu: [{ label: 'Print or save as PDF…', run: print }, { label: 'Check before printing…', run: () => { void runCheck(false); } }] }} /></OneBarEnd>}
        <div className={strip ? 'pub-zooms' : 'pub-zooms glass-over'} role="group" aria-label="Zoom">{zoomTools}</div>
      </> : <>
      <ToolbarControls label="Tools">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className="strip-btn doc-bar-btn" aria-label={t.label} title={`${t.label} (${t.key.toUpperCase()})`} aria-pressed={tool === t.id} onClick={() => setTool(t.id)}><Icon>{t.icon}</Icon></button>
        ))}
      </ToolbarControls>
      <ToolbarControls label="Pages">
        <button type="button" className="strip-btn bar-text-btn" title="A new page after this one" onClick={() => addPageAfter()}>Add page</button>
        <button type="button" className="strip-btn bar-text-btn" title="The paper, facing pages and margins" onClick={() => setSettingUp(true)}>Page setup…</button>
        <button type="button" className="strip-btn bar-text-btn" title="The page's number, at the foot" onClick={addNumber}>Page number</button>
        <button type="button" className="strip-btn bar-text-btn" title="Every page at its size, to print or save as PDF" onClick={print}>Print or PDF…</button>
      </ToolbarControls>
      <ToolbarControls label="Text">
        <button type="button" className="strip-btn bar-text-btn" title="The look of body text and headings in every story" onClick={() => setStylesOpen(true)}>Text styles…</button>
        <button type="button" className="strip-btn bar-text-btn" title="Lines a body-text line apart, to line things up by" aria-pressed={grid} onClick={() => setGrid((g) => !g)}>Baseline grid</button>
      </ToolbarControls>
      <ToolbarControls label="Zoom">{zoomTools}</ToolbarControls>
      <AppMenu label="Page layout" entries={fileEntries} />
      </>}

      <nav className="pub-pages" aria-label="Pages">
        {strip ? <>
          {spreads(pub.pages.length, pub.page.facing).map((spread) => (
            <div key={spread.join('-')} className="pub-strip-spread" data-current={(!editing && spread.includes(current)) || undefined}>{spread.map((i) => thumbRow(pub.pages[i]!, i))}</div>
          ))}
          <button type="button" className="pub-strip-add" aria-label="Add page" title="A new page after this one" onClick={() => addPageAfter()}><Icon><path d="M10 4.5v11M4.5 10h11" /></Icon></button>
        </> : <>
        {pub.pages.map(thumbRow)}
        <button type="button" className="pub-master-btn" onClick={() => addPageAfter()}><Icon><path d="M10 4.5v11M4.5 10h11" /></Icon>Add page</button>
        <div className="pub-masters" role="group" aria-label="Masters">
          <strong>Masters</strong>
          {pub.masters.map((m) => (
            <button key={m.id} type="button" className="pub-master-btn" aria-pressed={editing === m.id} title="Change what this master puts on its pages" onClick={() => editMaster(editing === m.id ? null : m.id)}><b>{m.id}</b>{m.name}</button>
          ))}
          <button type="button" className="pub-master-btn" onClick={newMaster}><Icon><path d="M10 4.5v11M4.5 10h11" /></Icon>New master</button>
        </div>
        </>}
      </nav>

      {pageMenu && createPortal(<ContextMenu x={pageMenu.x} y={pageMenu.y} label={`Page ${pageMenu.page + 1}`} onClose={() => setPageMenu(null)} items={[
        { label: strip ? 'Move left' : 'Move up', disabled: pageMenu.page === 0, run: () => toPlace(pageMenu.page, pageMenu.page - 1) },
        { label: strip ? 'Move right' : 'Move down', disabled: pageMenu.page >= pub.pages.length - 1, run: () => toPlace(pageMenu.page, pageMenu.page + 1) },
        { label: 'Delete this page', disabled: pub.pages.length <= 1, danger: true, separated: true, run: () => change((p) => removePage(p, pageMenu.page)) },
      ]} />, document.body)}

      <div className="pub-desk" ref={desk} tabIndex={-1} onPointerDown={(e) => { if (e.target === e.currentTarget && tool === 'select') setSelected(null); }}>
        {master ? (
          <>
            <div className="pub-master-bar" role="group" aria-label="Changing a master">
              <TextField label="Master name" hideLabel value={master.name} maxLength={60} onChange={(name) => change((p) => { const m = p.masters.find((x) => x.id === master.id); if (m) m.name = name.slice(0, 60) || m.id; })} />
              <span className="pub-master-note">{`What is on master ${master.id} shows on every page that uses it${pub.page.facing ? ', mirrored on left-hand pages' : ''}.`}</span>
              <Button kind="quiet" onClick={() => { const id = master.id; editMaster(null); change((p) => removeMaster(p, id)); }}>Delete the master</Button>
              <Button kind="primary" onClick={() => editMaster(null)}>Done</Button>
            </div>
            <div className="pub-spread">{slot(-1)}</div>
          </>
        ) : spreads(pub.pages.length, pub.page.facing && !small).map((spread) => (
          <div key={spread.join('-')} className="pub-spread" style={clear(spread.length)} data-alone={spread.length === 1 && pub.page.facing && !small ? (isRight(spread[0]!, true) ? 'right' : 'left') : undefined}>
            {spread.map((i) => slot(i))}
          </div>
        ))}
        {cropping && <div className="pub-linking" role="status">Drag the picture inside its frame, and scroll to zoom. <button type="button" className="btn" onClick={() => { setCropping(null); desk.current?.focus(); }}>Done</button></div>}
        {strip && tool !== 'select' && <div className="pub-linking" role="status">{tool === 'line' ? 'Drag on the page to draw the line.' : `Drag on the page to draw the ${inHand.label.toLowerCase()}, or click to place one.`} <button type="button" className="btn" onClick={() => setTool('select')}>Cancel</button></div>}
        {linking && <div className="pub-linking" role="status">Click the text frame the words should carry on in. <button type="button" className="btn" onClick={() => setLinking(null)}>Cancel</button></div>}
      </div>
      <input ref={picker} type="file" accept="image/*" hidden aria-label="Picture for the frame" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void putPicture(f); else pickFor.current = null; }} />
      {note && <div className="pub-note ui-undo" role="status"><span className="ui-undo-text">{note}</span></div>}

      {small && chosenItem && <FootTools label={KIND_NAMES[chosenItem.kind]} words tools={[
        ...(chosenItem.kind === 'picture' ? [
          { label: chosenItem.src ? 'Replace' : 'Choose', title: chosenItem.src ? 'Replace the picture' : 'Choose a picture', icon: <Icon><path d="M4 8a6 6 0 0 1 11-2M16 12a6 6 0 0 1-11 2M15 2.500V6h-3.500M5 17.500V14h3.500" /></Icon>, run: () => pick(chosenItem.id) },
          { label: 'Crop', title: 'Move the picture in its frame', icon: <Icon><path d="M6 2.5V14h11.5M2.5 6H14v11.5" /></Icon>, disabled: !chosenItem.src, run: () => { void startCrop(chosenItem); desk.current?.focus(); } },
        ] : []),
        { label: chosenItem.kind === 'text' ? 'Words' : 'Settings', title: `All settings of the ${KIND_NAMES[chosenItem.kind].toLowerCase()}`, icon: <Icon><path d="M3.500 6.500h7M14.500 6.500h2M3.500 13.500h2M9.500 13.500h7" /><circle cx="12.500" cy="6.500" r="2" /><circle cx="7.500" cy="13.500" r="2" /></Icon>, run: () => showPanel('inspector') },
        { label: 'Delete', title: `Delete the ${KIND_NAMES[chosenItem.kind].toLowerCase()}`, icon: BAR_ICONS.trash, run: () => { change((p) => removeItems(p, new Set([chosenItem.id]))); setSelected(null); } },
      ]} />}

      <PanelTab id="inspector" name="Inspector" shown beside={sel && !small ? `${KIND_NAMES[sel.item.kind]}${sel.master ? ` on master ${sel.master}` : ''}` : null} onSay={onAsk && sel ? (words) => { showPanel('mobius'); onAsk(withSteps(words, framePrompt(words, sel.item.id, KIND_NAMES[sel.item.kind]))); } : undefined}>
        <PublishInspector pub={pub} beside={strip} onCaption={addCaption} sel={sel} flowed={flowed} change={change} current={current} editing={editing} onNewMaster={newMaster}
          onLink={(story) => { setLinking(story); setTool('select'); }}
          onCarryOn={(story) => {
            // As InDesign's autoflow: pages after the last one, each with a frame in its margins, until the words fit.
            let added = 0;
            change((p) => { added = carryOn(p, story); });
            setNote(added === 1 ? 'Added a page for the rest of the words.' : `Added ${added} pages for the rest of the words.`);
          }}
          onFit={onAsk ? (story, left) => { showPanel('mobius'); onAsk(withSteps('Fit the words to their frames', fitPrompt(pub, story, left))); } : undefined}
          onCrop={(it) => { void startCrop(it); desk.current?.focus(); }}
          onPicture={pick}
          onPageSetup={() => setSettingUp(true)} />
      </PanelTab>
      <PageSetupDialog open={settingUp} onOpenChange={setSettingUp} setup={pub.page} pages={pub.pages.length} onChange={(next) => change((p) => {
        // Frames that filled the old margins fill the new ones.
        p.pages.forEach((pg, i) => {
          const was = textArea(p.page, i);
          const now = textArea(next, i);
          for (const it of pg.items) if (it.kind === 'text' && Math.abs(it.x - was.x) < 0.5 && Math.abs(it.y - was.y) < 0.5 && Math.abs(it.w - was.w) < 0.5 && Math.abs(it.h - was.h) < 0.5) Object.assign(it, now);
        });
        p.page = next;
      })} />
      <CheckDialog check={check} pub={pub} onClose={() => setCheck(null)} onPrint={() => { setCheck(null); printNow(); }}
        onShow={(issue) => { setCheck(null); if (issue.master) editMaster(issue.master); else scrollToPage(issue.page); setSelected(issue.id); }} />
      {pickers}
      <TextStylesDialog open={stylesOpen} onOpenChange={setStylesOpen} styles={styles} onChange={(id, patch) => change((p) => setStyle(p, id, patch))} />
      {printing && createPortal(
        <div className="pub-print" aria-hidden="true" style={vars} data-marks={pub.page.marks || undefined}>
          <style>{pub.page.marks ? `@page { size: ${pub.page.w + 2 * MARK_ROOM}mm ${pub.page.h + 2 * MARK_ROOM}mm; margin: 0; }` : `@page { size: ${pub.page.w}mm ${pub.page.h}mm; margin: 0; }`}</style>
          {pub.pages.map((pg, i) => {
            const body = (
              <div className="pub-page pub-print-page" style={{ width: `${pub.page.w}mm`, height: `${pub.page.h}mm`, ...(pub.page.marks ? { clipPath: `inset(-${pub.page.bleed}mm)` } : {}) }}>
                <PageBody pub={pub} page={i} path={publish.page!.path} flowed={flowed}>
                  {pg.items.map((it) => <ItemView key={it.id} it={it} path={publish.page!.path} flowed={flowed} page={i} />)}
                </PageBody>
              </div>
            );
            if (!pub.page.marks) return <div key={i} className="pub-print-sheet">{body}</div>;
            const sw = pub.page.w + 2 * MARK_ROOM;
            const sh = pub.page.h + 2 * MARK_ROOM;
            return (
              <div key={i} className="pub-print-sheet" style={{ width: `${sw}mm`, height: `${sh}mm` }}>
                <div className="pub-print-trim" style={{ left: `${MARK_ROOM}mm`, top: `${MARK_ROOM}mm` }}>{body}</div>
                <svg className="pub-print-marks" viewBox={`0 0 ${sw} ${sh}`} style={{ width: `${sw}mm`, height: `${sh}mm` }}>
                  {cropMarks(pub.page).map((m, j) => <line key={j} x1={m.x1} y1={m.y1} x2={m.x2} y2={m.y2} />)}
                </svg>
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </section>
  );
}

function NumberField({ label, value, onChange, min, max, step = 0.5 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number }) {
  return (
    <label className="pub-field">
      <span>{label}</span>
      <input type="number" value={Math.round(value * 10) / 10} step={step} min={min} max={max} onChange={(e) => { const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v)) onChange(Math.round(v * 10) / 10); }} />
    </label>
  );
}

/** The settings used least, folded under More where the panel stands beside what is chosen; open once, open for the next too. */
let restOpen = false;
function Rest({ folded, children }: { folded: boolean; children: ReactNode }) {
  if (!folded) return <>{children}</>;
  return <details className="pub-rest" open={restOpen} onToggle={(e) => { restOpen = e.currentTarget.open; }}><summary>Place and size</summary>{children}</details>;
}

/** The Inspector: the chosen frame's words, thread, look and place, or the publication's page. */
function PublishInspector({ beside, onCaption, pub, sel, flowed, change, current, editing, onNewMaster, onLink, onCarryOn, onFit, onPicture, onCrop, onPageSetup }: {
  /** It stands beside what is chosen (the Desk): what is used most first, the rest under More. */ beside: boolean; onCaption: (it: PubItem) => void;
  pub: Publication; sel: ReturnType<typeof findItem>; flowed: Map<string, Flowed>; current: number; editing: string | null; onNewMaster: () => void;
  change: (fn: (p: Publication) => void) => void;
  onLink: (story: string) => void; onCarryOn: (story: string) => void; onFit?: (story: string, left: number) => void; onPicture: (id: string) => void; onCrop?: (it: PubItem) => void; onPageSetup: () => void;
}) {
  if (!sel) {
    const paper = PAPERS.find((p) => (Math.abs(p.w - pub.page.w) < 0.5 && Math.abs(p.h - pub.page.h) < 0.5) || (Math.abs(p.h - pub.page.w) < 0.5 && Math.abs(p.w - pub.page.h) < 0.5));
    return (
      <div className="pub-inspector" aria-label="This publication">
        <strong>This publication</strong>
        <dl className="pub-facts">
          <div><dt>Pages</dt><dd>{pub.pages.length}</dd></div>
          <div><dt>Paper</dt><dd>{paper ? paper.label : 'Custom'}{pub.page.w > pub.page.h ? ' landscape' : ''}, {pub.page.w} × {pub.page.h} mm</dd></div>
          <div><dt>Facing pages</dt><dd>{pub.page.facing ? 'Yes' : 'No'}</dd></div>
          <div><dt>Stories</dt><dd>{Object.keys(pub.stories).length}</dd></div>
        </dl>
        <Button onClick={onPageSetup}>Page setup…</Button>
        {!editing && pub.pages[current] && (
          <div className="pub-this-page" role="group" aria-label="This page">
            <strong>Page {current + 1}</strong>
            {pub.masters.length ? (
              <>
                <span className="pub-field-name">Master</span>
                <Segmented label="Master" value={pub.pages[current]!.master ?? ''} wide
                  onChange={(id) => change((p) => { const pg = p.pages[current]; if (!pg) return; if (id) pg.master = id; else delete pg.master; })}
                  choices={[{ value: '', label: 'None' }, ...pub.masters.map((m) => ({ value: m.id, label: `${m.id} ${m.name}` }))]} />
                {pub.pages.some((pg) => pg.master !== pub.pages[current]!.master) && <Button kind="quiet" onClick={() => change((p) => { const id = p.pages[current]?.master; for (const pg of p.pages) { if (id) pg.master = id; else delete pg.master; } })}>Use this master on every page</Button>}
              </>
            ) : (
              <>
                <p className="muted">A master holds what repeats on every page: a page number, a running head, a band of color.</p>
                <Button onClick={onNewMaster}>New master</Button>
              </>
            )}
          </div>
        )}
      </div>
    );
  }
  const it = sel.item;
  const id = it.id;
  const set = (patch: Partial<PubItem>) => change((p) => { const f = findItem(p, id); if (f) Object.assign(f.item, patch); });
  const story = it.kind === 'text' && it.story ? it.story : null;
  const thread = story ? threadOf(pub, story) : [];
  const at = thread.findIndex((t) => t.item.id === id);
  const flow = story ? flowed.get(story) : undefined;
  return (
    <div className="pub-inspector" data-stands={beside || undefined} aria-label={`About the ${KIND_NAMES[it.kind].toLowerCase()}`}>
      <strong data-own-name="">{KIND_NAMES[it.kind]} <span className="muted">{sel.master ? `on master ${sel.master}` : `on page ${sel.page + 1}`}</span></strong>
      {story && (
        <>
          <label className="pub-words">
            <span>Words <span className="muted">(Markdown)</span></span>
            <textarea rows={10} value={pub.stories[story] ?? ''} maxLength={200_000} placeholder="Write here, or paste from Docs. # starts a heading." onChange={(e) => change((p) => { p.stories[story] = e.target.value; })} />
          </label>
          {!sel.master && <p className="pub-thread" aria-label="Thread">
            {thread.length > 1 ? `Frame ${at + 1} of ${thread.length}: the words run through them in page order.` : 'The words stay in this frame.'}
          </p>}
          {flow?.overset && (
            <div className="pub-overset-note" role="alert">
              <span>{flow.left === 1 ? '1 word doesn’t fit.' : `${flow.left} words don’t fit.`}</span>
              {sel.master ? <span className="muted">Make the frame bigger.</span> : <Button kind="primary" onClick={() => onCarryOn(story)}>Add pages for the rest</Button>}
              {onFit && !sel.master && <Button onClick={() => onFit(story, flow.left)}>Fit the copy with Mobius</Button>}
            </div>
          )}
          {!sel.master && <div className="pub-row">
            <Button onClick={() => onLink(story)}>Carry on in another frame…</Button>
            {thread.length > 1 && <Button kind="quiet" onClick={() => change((p) => unlinkFrame(p, id))}>Leave the thread</Button>}
          </div>}
          <div className="pub-row">
            <span className="pub-field-name">Columns</span>
            <Segmented label="Columns" value={String(it.columns ?? 1)} onChange={(v) => set(v === '1' ? { columns: undefined, gutter: undefined } : { columns: Number(v), gutter: it.gutter ?? 5 })} choices={['1', '2', '3', '4'].map((v) => ({ value: v, label: v }))} />
          </div>
        </>
      )}
      {it.kind === 'picture' && beside && (
        <>
          <div className="pub-pair">
            <Button onClick={() => onPicture(id)}>{it.src ? 'Replace' : 'Choose a picture…'}</Button>
            {it.src && onCrop && <Button title="Or double-click the picture" onClick={() => onCrop(it)}>Crop</Button>}
          </div>
          {it.src && <Slider label="Zoom" min={100} max={500} step={5} value={Math.round((it.zoom ?? 1) * 100)} format={(v) => `${v}%`} onChange={(z) => set({ zoom: z > 100 ? z / 100 : undefined })} />}
          <Slider label="Corners" max={Math.max(1, Math.floor(Math.min(it.w, it.h) / 2))} step={1} value={Math.round(it.radius ?? 0)} format={(v) => (v ? `${v} mm` : '0')} onChange={(v) => set({ radius: v || undefined })} />
          <div className="pub-row">
            <span className="pub-field-name">Fit</span>
            <Segmented label="Fit" value={it.fit ?? 'fill'} onChange={(fit) => set({ fit })} choices={[{ value: 'fill', label: 'Fill the frame' }, { value: 'fit', label: 'Show it all' }]} />
          </div>
          <Button kind="quiet" onClick={() => onCaption(it)}>Add a caption</Button>
        </>
      )}
      {it.kind === 'picture' && !beside && (
        <>
          <Button onClick={() => onPicture(id)}>{it.src ? 'Replace the picture…' : 'Choose a picture…'}</Button>
          <div className="pub-row">
            <span className="pub-field-name">Fit</span>
            <Segmented label="Fit" value={it.fit ?? 'fill'} onChange={(fit) => set({ fit })} choices={[{ value: 'fill', label: 'Fill the frame' }, { value: 'fit', label: 'Show it all' }]} />
          </div>
          {it.src && (
            <div className="pub-box pub-crop" role="group" aria-label="Crop">
              <NumberField label="Zoom (%)" value={Math.round((it.zoom ?? 1) * 100)} min={100} max={500} step={10} onChange={(z) => set({ zoom: z > 100 ? Math.min(5, z / 100) : undefined })} />
              <NumberField label="Across (%)" value={Math.round((it.focus?.x ?? 0.5) * 100)} min={0} max={100} step={5} onChange={(x) => set({ focus: { x: Math.max(0, Math.min(1, x / 100)), y: it.focus?.y ?? 0.5 } })} />
              <NumberField label="Down (%)" value={Math.round((it.focus?.y ?? 0.5) * 100)} min={0} max={100} step={5} onChange={(y) => set({ focus: { x: it.focus?.x ?? 0.5, y: Math.max(0, Math.min(1, y / 100)) } })} />
              {onCrop && <Button title="Or double-click the picture" onClick={() => onCrop(it)}>Move in frame</Button>}
              <Button disabled={!it.zoom && !it.focus} onClick={() => set({ zoom: undefined, focus: undefined })}>Reset crop</Button>
            </div>
          )}
        </>
      )}
      {(it.kind === 'shape' || it.kind === 'line') && (
        <div className="pub-colours">
          {it.kind === 'shape' && <label className="pub-field"><span>Fill</span><input type="color" aria-label="Fill color" value={it.fill ?? '#ffffff'} onChange={(e) => set({ fill: e.target.value })} /></label>}
          <label className="pub-field"><span>Line</span><input type="color" aria-label="Line color" value={it.stroke ?? '#1a1a1a'} onChange={(e) => set({ stroke: e.target.value, weight: it.weight ?? 1 })} /></label>
          <NumberField label="Weight (pt)" value={it.weight ?? (it.kind === 'line' ? 1 : 0)} min={0} max={20} step={0.25} onChange={(weight) => set(weight > 0 ? { weight, stroke: it.stroke ?? '#1a1a1a' } : { weight: undefined, stroke: undefined })} />
        </div>
      )}
      {it.kind === 'shape' && it.shape !== 'ellipse' && beside && <Slider label="Corners" max={Math.max(1, Math.floor(Math.min(it.w, it.h) / 2))} step={1} value={Math.round(it.radius ?? 0)} format={(v) => (v ? `${v} mm` : '0')} onChange={(v) => set({ radius: v || undefined })} />}
      <Rest folded={beside}>
      {it.kind === 'picture' && beside && it.src && (
        <div className="pub-box" role="group" aria-label="Crop">
          <NumberField label="Across (%)" value={Math.round((it.focus?.x ?? 0.5) * 100)} min={0} max={100} step={5} onChange={(x) => set({ focus: { x: Math.max(0, Math.min(1, x / 100)), y: it.focus?.y ?? 0.5 } })} />
          <NumberField label="Down (%)" value={Math.round((it.focus?.y ?? 0.5) * 100)} min={0} max={100} step={5} onChange={(y) => set({ focus: { x: it.focus?.x ?? 0.5, y: Math.max(0, Math.min(1, y / 100)) } })} />
          <Button disabled={!it.zoom && !it.focus} onClick={() => set({ zoom: undefined, focus: undefined })}>Reset crop</Button>
        </div>
      )}
      <div className="pub-box" role="group" aria-label="Place and size in millimeters">
        <NumberField label="X" value={it.x} onChange={(x) => set({ x })} />
        <NumberField label="Y" value={it.y} onChange={(y) => set({ y })} />
        <NumberField label={it.kind === 'line' ? 'Across' : 'Width'} value={it.w} min={it.kind === 'line' ? undefined : 1} onChange={(w) => set({ w: it.kind === 'line' ? w : Math.max(1, w) })} />
        <NumberField label={it.kind === 'line' ? 'Down' : 'Height'} value={it.h} min={it.kind === 'line' ? undefined : 1} onChange={(h) => set({ h: it.kind === 'line' ? h : Math.max(1, h) })} />
      </div>
      </Rest>
      <Button kind="quiet" onClick={() => change((p) => removeItems(p, new Set([id])))}>Delete the {KIND_NAMES[it.kind].toLowerCase()}</Button>
    </div>
  );
}

const MARGIN_SETS = { narrow: 10, normal: 15, wide: 25 } as const;

function PageSetupDialog({ open, onOpenChange, setup, pages, onChange }: { open: boolean; onOpenChange: (o: boolean) => void; setup: PageSetup; pages: number; onChange: (next: PageSetup) => void }) {
  const paper = PAPERS.find((p) => (Math.abs(p.w - setup.w) < 0.5 && Math.abs(p.h - setup.h) < 0.5) || (Math.abs(p.h - setup.w) < 0.5 && Math.abs(p.w - setup.h) < 0.5));
  const landscape = setup.w > setup.h;
  const margin = (Object.entries(MARGIN_SETS) as [keyof typeof MARGIN_SETS, number][]).find(([, v]) => v === setup.margins.outside)?.[0] ?? 'normal';
  const withPaper = (id: PaperId, wide: boolean): PageSetup => {
    const p = PAPERS.find((x) => x.id === id) ?? PAPERS[0];
    const [w, h] = wide ? [Math.max(p.w, p.h), Math.min(p.w, p.h)] : [Math.min(p.w, p.h), Math.max(p.w, p.h)];
    return { ...setup, w, h };
  };
  const withMargins = (m: keyof typeof MARGIN_SETS): PageSetup => {
    const v = MARGIN_SETS[m];
    return { ...setup, margins: { top: v, bottom: v + 3, inside: setup.facing ? v + 3 : v, outside: v } };
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Page setup" wide description={`The paper every page is printed on, ${pages === 1 ? 'for this page' : `for all ${pages} pages`}. Frames that fill the margins move with them.`}
      actions={<Button kind="primary" onClick={() => onOpenChange(false)}>Done</Button>}>
      <div className="pub-setup">
        <span className="pub-field-name">Paper</span>
        <Segmented<PaperId | ''> label="Paper" value={paper?.id ?? ''} onChange={(id) => { if (id) onChange(withPaper(id, landscape)); }} choices={PAPERS.map((p) => ({ value: p.id, label: p.label }))} />
        <span className="pub-field-name">Orientation</span>
        <Segmented label="Orientation" value={landscape ? 'landscape' : 'portrait'} onChange={(o) => onChange(paper ? withPaper(paper.id, o === 'landscape') : { ...setup, w: setup.h, h: setup.w })} choices={[{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }]} />
        <span className="pub-field-name">Margins</span>
        <Segmented label="Margins" value={margin} onChange={(m: keyof typeof MARGIN_SETS) => onChange(withMargins(m))} choices={[{ value: 'narrow', label: 'Narrow' }, { value: 'normal', label: 'Normal' }, { value: 'wide', label: 'Wide' }]} />
      </div>
      <div className="pub-setup-switches">
        <Switch label="Facing pages" detail="Pages in pairs, as a book or a magazine opens; the inside margin is by the spine." checked={setup.facing} onChange={(facing) => onChange({ ...setup, facing, margins: { ...setup.margins, inside: facing ? setup.margins.outside + 3 : setup.margins.outside } })} />
      </div>
      <TextField label="Bleed (mm)" type="number" min={0} max={10} value={String(setup.bleed)} onChange={(v) => { const n = Number(v); if (v !== '' && Number.isFinite(n)) onChange({ ...setup, bleed: Math.min(10, Math.max(0, n)) }); }} />
      <div className="pub-setup-switches">
        <Switch label="Crop marks when printing" detail="Each page on a bigger sheet with its bleed and marks where to cut, for a print shop." checked={!!setup.marks} onChange={(marks) => { const next = { ...setup }; if (marks) next.marks = true; else delete next.marks; onChange(next); }} />
      </div>
    </Dialog>
  );
}

const SAMPLE: Record<StyleId, string> = {
  h1: '<h1>Spring fair</h1>',
  h2: '<h2>On the green</h2>',
  h3: '<h3>Stalls and music</h3>',
  body: '<p>Stalls, music and food from ten until four, with games for children and a raffle at three. Bring a friend, and a bag for the cakes.</p>',
};

/** The look of body text and the three headings, for every story in the publication, with a sample as it prints. */
function TextStylesDialog({ open, onOpenChange, styles, onChange }: { open: boolean; onOpenChange: (o: boolean) => void; styles: Record<StyleId, TextStyle>; onChange: (id: StyleId, patch: Partial<TextStyle>) => void }) {
  const [which, setWhich] = useState<StyleId>('body');
  const st = styles[which];
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Text styles" wide description="How body text and headings look in every story. Markdown picks the style: # is the title, ## a heading, ### a subheading."
      actions={<Button kind="primary" onClick={() => onOpenChange(false)}>Done</Button>}>
      <Segmented<StyleId> className="pub-styles-pick" wide label="Style" value={which} onChange={setWhich} choices={STYLE_IDS.map((id) => ({ value: id, label: STYLE_NAMES[id] }))} />
      <div className="pub-styles">
        <div className="pub-styles-fields">
          <span className="pub-field-name">Font</span>
          <Segmented<FontId> wide label="Font" value={st.font} onChange={(font) => onChange(which, { font })} choices={[{ value: 'serif', label: 'Serif' }, { value: 'sans', label: 'Sans' }, { value: 'mono', label: 'Mono' }]} />
          <div className="pub-row">
            <NumberField label="Size (pt)" value={st.size} min={5} max={120} step={0.5} onChange={(size) => onChange(which, { size: Math.min(120, Math.max(5, size)) })} />
            <NumberField label="Line height" value={st.leading} min={0.8} max={3} step={0.05} onChange={(leading) => onChange(which, { leading: Math.min(3, Math.max(0.8, Math.round(leading * 100) / 100)) })} />
            <NumberField label="Space after (pt)" value={st.space} min={0} max={72} step={0.5} onChange={(space) => onChange(which, { space: Math.min(72, Math.max(0, space)) })} />
          </div>
          <span className="pub-field-name">Align</span>
          <Segmented<Align> wide label="Align" value={st.align} onChange={(align) => onChange(which, { align })} choices={[{ value: 'left', label: 'Left' }, { value: 'justify', label: 'Justify' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }]} />
          <div className="pub-row">
            <label className="pub-field"><span>Color</span><input type="color" aria-label="Text color" value={st.color} onChange={(e) => onChange(which, { color: e.target.value })} /></label>
            <Switch label="Bold" checked={st.bold} onChange={(bold) => onChange(which, { bold })} />
          </div>
        </div>
        <div className="pub-style-sample" style={styleVars(styles) as CSSProperties} aria-label="Sample">
          <div className="pub-story" dangerouslySetInnerHTML={{ __html: SAMPLE.h1 + SAMPLE.h2 + SAMPLE.body + SAMPLE.h3 + SAMPLE.body }} />
        </div>
      </div>
    </Dialog>
  );
}

/** What Mobius is asked when the words are too many for their frames. */
/** What Mobius is asked about the chosen frame. */
const framePrompt = (words: string, id: string, kind: string): string => `In this publication, change the ${kind.toLowerCase()} with id ${id}: "${words}". Read skills.read app:publish for the file format, and leave everything else as it is.`;
function fitPrompt(pub: Publication, story: string, left: number): string {
  const words = (pub.stories[story] ?? '').match(/\S+/g)?.length ?? 0;
  const keep = Math.max(1, words - left);
  return `Fit the copy: in this publication, story "${story}" has ${words} words and its frames hold about ${keep}. Rewrite stories.${story} to about ${Math.round(keep * 0.95)} words: cut, don't cram. Keep its headings, its facts and its voice. Change nothing else in the file.`;
}

/** The check before printing: each thing that would print wrong, to go to; Print anyway when Print asked for it. */
function CheckDialog({ check, pub, onClose, onPrint, onShow }: { check: { issues: Issue[]; thenPrint: boolean } | null; pub: Publication; onClose: () => void; onPrint: () => void; onShow: (issue: Issue) => void }) {
  const issues = check?.issues ?? [];
  const count = issues.length;
  return (
    <Dialog open={!!check} onOpenChange={(o) => { if (!o) onClose(); }} title={count ? 'Before you print' : 'Ready to print'}
      description={count ? `${count === 1 ? 'One thing' : `${count} things`} on ${pub.pages.length === 1 ? 'the page' : `the ${pub.pages.length} pages`} would print wrong.` : 'Every word fits, every picture is sharp enough, and nothing stops short of the bleed.'}
      actions={<>
        {check?.thenPrint ? <><Button onClick={onClose}>Fix them first</Button><Button kind="primary" onClick={onPrint}>Print anyway</Button></> : <Button kind="primary" onClick={onClose}>Done</Button>}
      </>}>
      {count > 0 && (
        <ul className="pub-issues" aria-label="What would print wrong">
          {issues.map((issue, i) => (
            <li key={`${issue.kind}-${issue.id}-${i}`}>
              <button type="button" className="pub-issue" data-kind={issue.kind} onClick={() => onShow(issue)}>
                <span className="pub-issue-dot" aria-hidden="true" />
                <span>{issue.text}</span>
                <span className="pub-issue-go">Show</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

const LAYOUT_PAPERS: readonly PaperId[] = ['a4', 'a5', 'letter'];

/** Pick a doc to lay out as a new publication: its title, words and pictures placed on pages. */
function LayOutDialog({ open, onOpenChange, onLayOut }: { open: boolean; onOpenChange: (o: boolean) => void; onLayOut: (doc: { path: string; title: string }, paper: PaperId, facing: boolean) => void }) {
  const [docs, setDocs] = useState<{ path: string; title: string; folder: string }[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [paper, setPaper] = useState<PaperId>('a4');
  const [facing, setFacing] = useState(false);
  const [find, setFind] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    void window.mobius.docs?.list().then((got) => {
      if (!live || isNotesFailure(got)) return;
      setDocs(got.flatMap((nb) => nb.pages.map((pg) => ({ path: pg.path, title: pg.title, folder: nb.name }))));
    }).catch(() => setDocs([]));
    return () => { live = false; };
  }, [open]);
  const shown = (docs ?? []).filter((d) => !find.trim() || d.title.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 200);
  const doc = docs?.find((d) => d.path === chosen) ?? null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Lay out a doc" wide description="A new publication from a doc: its title across the first page, its words in columns, each picture on a page of its own, and page numbers."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!doc} onClick={() => { if (doc) onLayOut(doc, paper, facing); }}>Lay out</Button></>}>
      <TextField label="Find a doc" value={find} onChange={setFind} />
      <div className="pub-doc-list" role="listbox" aria-label="Docs">
        {docs === null && <p className="muted">Reading your docs…</p>}
        {docs !== null && !shown.length && <p className="muted">{docs.length ? 'No doc has that in its name.' : 'No docs yet. Write one in Docs first.'}</p>}
        {shown.map((d) => (
          <div key={d.path} role="option" tabIndex={0} aria-selected={d.path === chosen} className="pub-doc" onClick={() => setChosen(d.path)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChosen(d.path); } }}>
            <span>{d.title}</span><span className="muted">{d.folder}</span>
          </div>
        ))}
      </div>
      <div className="pub-setup">
        <span className="pub-field-name">Paper</span>
        <Segmented<PaperId> label="Paper" value={paper} onChange={setPaper} choices={LAYOUT_PAPERS.map((id) => ({ value: id, label: PAPERS.find((p) => p.id === id)!.label }))} />
      </div>
      <Switch label="Facing pages" detail="Pages in pairs, as a magazine opens." checked={facing} onChange={setFacing} />
    </Dialog>
  );
}

/** The templates to start from, each with its first page drawn small. */
function TemplateDialog({ open, onOpenChange, onPick, onLayOut }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (id: TemplateId) => void; onLayOut?: () => void }) {
  const made = useMemo(() => TEMPLATES.map((t) => ({ t, pub: t.make() })), []);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Start from a template" wide description="A new publication with its frames placed and words to write over. Change anything."
      actions={<>{onLayOut && <Button kind="quiet" onClick={onLayOut}>Lay out a doc instead…</Button>}<Button onClick={() => onOpenChange(false)}>Cancel</Button></>}>
      <div className="pub-templates" role="list" aria-label="Templates">
        {made.map(({ t, pub }) => (
          <button key={t.id} type="button" role="listitem" className="pub-template" aria-label={t.name} onClick={() => onPick(t.id)}>
            <span className="pub-template-pic" data-wide={pub.page.w > pub.page.h || undefined}><Thumb pub={pub} page={0} /></span>
            <strong>{t.name}</strong>
            <span className="muted">{t.line}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
