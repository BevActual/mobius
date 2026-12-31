import { useHanded } from '../../common/between/useHanded';
import { Fragment, createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { aboutClip } from '../../common/media/clip-about';
import { openElsewhere, windowPlays } from '../../common/media/clip-play';
import { createPortal } from 'react-dom';
import { arrive, arriveGap } from '../../common/basics/arrive';
import { GROW_MS } from '../../common/basics/motion';
import { pptxDeck } from './slides-pptx';
import { picturesForOffice } from '../../common/media/drawn-picture';
import { pickFromMobius } from '../../common/between/PickFromMobius';
import { KeptSteps } from '../../review/kept-steps';
import { mediaUrl } from '../../common/media/cut-format';
import { ContextMenu, type ContextMenuItem } from '../../common/basics/ContextMenu';
import { KEPT_EVENT, keepTurn, keptTurns, turnId } from '../../review/ReviewStrip';
import { turnShown } from '../../review/shown-turn';
import { listBack } from '../../review/put-back';
import { readAfter, readBefore } from '../../review/readBefore';
import { NotesSidebar, newItemIn, startPage, type SidebarWords } from '../../common/library/NotesSidebar';
import { EmptyState } from '../../common/basics/EmptyState';
import { type Start } from '../../common/library/StartChoices';
import { WorkWall } from '../../common/library/WorkWall';
import { fillTemplate } from '../../common/pages/docs-view';
import { DECK_STARTS } from '../../common/library/starts';
import { CHART_TYPES, PALETTES, SLIDE_FONTS, SLIDE_STYLES, TRANSITIONS, blankSlide, boxFor, defaultTheme, parseTheme, VIDEO_TYPES, type DeckTheme, chartTable, tableChart, titleAtTop, newOnSlide, slideBefore, MAX_TABLE_COLS, MAX_TABLE_ROWS, reshapeTable, tableText, textTable, type TableData, type Box, type BoxKind, type ChartData, type ChartType, type Transition, changedSlides, parseDeck, writeDeck, writeSlide, type Slide, type SlideStyle, tableBox } from './slides-format';
import { ALIGNS, alignBoxes, distributeBoxes, type AlignHow, LAYOUTS, snapBox, clock, layoutOf, playOrder, dropIndex, jumpTarget, laidOut, moveSlide, movedTo, talkMinutes, takeWantedSlide, onSlideWanted, type Layout } from './slides-view';
import { pageKey, type NotesState } from '../../common/library/useNotes';
import { ReviewActions, WhyThis } from '../../review/ReviewBar';
import { onCommand } from '../../common/basics/commands';
import { Button, Dialog, Menu, PanelLayout, PanelTab, ToolbarControls, ToolbarItem, useContextualTab, useInspector, useNoSide, useOneBar, useToolbarTabs, ToolbarUndoFrom, type MenuEntry, type PanelSpec } from '../../ui';
import { SlidesBar, type BoxTools } from './SlidesBar';
import { boxParcel, slideParcel, outEntry } from './slides-out';
import { FindReplaceDialog } from '../../common/pages/FindReplace';
import { noteView, viewOf } from '../../common/pages/doc-places';
import { countOnSlide, replaceInSlides } from './slides-find';
import { onFindKey } from '../../ui/find-box';
import { CHART_ORDER, chartTicks } from '../../ui/Chart';
import { ACCENT_COLOURS, FONT_NAMES, PALETTE_LOOKS, PALETTE_NAMES, themeVars } from './slides-theme';
import { SlideCrop, uncropped } from './SlideCrop';
import './slides.css';
import { saveToPdfs } from '../../common/pages/save-pdf';
import { toggleMark, wordRuns } from './slides-marks';
import { cameFrom, carriedAll } from '../../editor/live-text';

export const SLIDES_WORDS: SidebarWords = { app: 'Slides', group: 'folder', groups: 'Folders', item: 'deck', items: 'decks', about: 'Decks are kept as Markdown files in your workspace, a slide between each line of ---, so other apps and the agent can open them too.', defaultGroup: 'Presentations' };

/** The first slide of what a deck can start from, small. */
export const DeckStart = ({ content }: { content: string }) => <ThemeVars.Provider value={themeVars(parseTheme(content))}><SlideFace slide={parseDeck(fillTemplate(content, new Date()))[0]!} /></ThemeVars.Provider>;

export function SlidesSidebar(props: { /** The space the window is in: the list can be narrowed to its decks. */ space?: import('../../common/library/NotesSidebar').ListSpace | null; slides: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { slides, ...rest } = props;
  return <NotesSidebar notes={slides} words={SLIDES_WORDS} {...rest} />;
}

/** Things to ask Mobius about the deck: each is a request, and what it changes comes back as dashed slides. */
export type SlidesTool = 'notes' | 'rehearse' | 'from-doc' | 'tighten';
const TOOLS: { id: SlidesTool; label: string }[] = [
  { id: 'notes', label: 'Write presenter notes' },
  { id: 'tighten', label: 'Tighten the wording' },
  { id: 'from-doc', label: 'Make slides from a document…' },
  { id: 'rehearse', label: 'Rehearse with me' },
];
const STYLE_NAMES: Record<SlideStyle, string> = { light: 'Light', dark: 'Dark', warm: 'Warm', accent: 'Accent' };
const TRANSITION_NAMES: Record<Transition, string> = { none: 'None', dissolve: 'Dissolve', push: 'Push', 'move-in': 'Move in' };
const PANE_KEY = 'mobius.slides.pane';
type Pane = 'slide' | 'deck';
const PANES: { id: Pane; name: string }[] = [{ id: 'slide', name: 'Slide' }, { id: 'deck', name: 'Deck' }];

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;
const ICON = {
  add: 'M10 4v12M4 10h12',
  chevron: 'm6 8 4 4 4-4',
  duplicate: 'M7 7h9v9H7zM4 13V4h9',
  trash: 'M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10',
  play: 'M6 4.5v11l9-5.5z',
  skipped: 'M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5zM8 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0M3 3l14 14',
  picture: 'M3 5h14v10H3zM3 13l4-4 3 3 2-2 5 5M13 8.5a1 1 0 1 0 0-.01',
};

/** Slides' own tabs in the top bar (View is the shell's): Home, Insert, Design and Play, as in PowerPoint. */
const SLIDE_TABS = [{ id: 'home', label: 'Home', key: 'H' }, { id: 'insert', label: 'Insert', key: 'N' }, { id: 'design', label: 'Design', key: 'G' }, { id: 'play', label: 'Play', key: 'S' }] as const;
/** Each deck's undo and redo, kept while Mobius is open (kept-steps.ts). */
const DECK_STEPS = new KeptSteps<{ undo: string[]; redo: string[]; tag: string; when: number }>(24, (s, was, now) => {
  // Changed while away (another window through the live copy, Mobius): the steps take that change in too, if they can.
  const undo = carriedAll(s.undo, was, now);
  const redo = undo && carriedAll(s.redo, was, now);
  return redo ? { undo: undo!, redo, tag: '', when: 0 } : null;
});

function SlideTabs() {
  useToolbarTabs(SLIDE_TABS);
  return null;
}
const pictureIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d={ICON.picture} /></svg>;
/** The Picture tab, while the slide shown has a picture. */
function PictureTab({ when }: { when: boolean }) {
  useContextualTab({ id: 'picture', label: 'Picture', icon: pictureIcon, key: 'J', when });
  return null;
}
const barText = (label: string, title: string, onClick: () => void, extra: { pressed?: boolean; disabled?: boolean; danger?: boolean } = {}) => (
  <button type="button" className="strip-btn bar-text-btn" title={title} disabled={extra.disabled} data-danger={extra.danger || undefined}
    {...(extra.pressed === undefined ? {} : { 'aria-pressed': extra.pressed })} onClick={onClick}>{label}</button>
);

/** Where a picture goes: on the slide (in a box of its own when the slide has its picture), in the place of the slide's
 *  picture, or behind the whole slide. */
type PicturePlace = 'on' | 'replace' | 'behind';
/** The most a picture or clip on a slide may weigh. */
const MOST_ADDED = 20 * 1024 * 1024;
const dataUrl = (file: File): Promise<string> => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsDataURL(file); });

/** The open deck's path, so a slide's picture is read from the files kept beside it. */
const DeckPath = createContext<string | null>(null);
/** Whether the slides drawn are playing (Play and the presenter view): a clip there can be played. */
const Playing = createContext(false);
/** Where the window's player reads a slide's clip: the shell's media address, from the deck's own files. */
const clipUrl = (deck: string, src: string) => mediaUrl('@slides', `${deck}\n${src}`, window.mobius.platform);
/** The open deck's theme as CSS variables, so every slide face (thumbnails, editor, Play, previews) draws it. */
const ThemeVars = createContext<CSSProperties>(themeVars(defaultTheme()));
/** Pictures read once per deck and link, so drawing a slide again (or its thumbnail) does not read them again. */
const pictures = new Map<string, Promise<string | null>>();
function slidePicture(deck: string, ref: string): Promise<string | null> {
  if (/^(https:|data:image\/)/i.test(ref)) return Promise.resolve(ref);
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith('/')) return Promise.resolve(null);
  const key = `${deck}\n${ref}`;
  let got = pictures.get(key);
  if (!got) {
    const read = window.mobius.slides?.asset;
    got = read ? read(deck, ref).then((r) => ('dataUrl' in r ? r.dataUrl : null)).catch(() => null) : Promise.resolve(null);
    pictures.set(key, got);
    void got.then((v) => { if (v === null) pictures.delete(key); });
  }
  return got;
}
function usePicture(ref: string): string | null {
  const deck = useContext(DeckPath);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setSrc(null);
    if (ref && deck) void slidePicture(deck, ref).then((v) => { if (live) setSrc(v); });
    return () => { live = false; };
  }, [deck, ref]);
  return src;
}
/** How a slide's picture sits: beside the words when there are any, filling the slide when there are none. */
const pictureFit = (s: Slide) => (!s.picture ? undefined : s.title.trim() || s.kicker.trim() || s.text.trim() || s.bullets.some((b) => b.trim()) ? 'side' : 'full');

/** The slide's own colors, spread softly under it, so what is around the slide belongs to the slide. */
function SlideGlow({ slide }: { slide: Slide }) {
  const theme = useContext(ThemeVars);
  const backdrop = usePicture(slide.background ?? '');
  return <span className="slide-glow" aria-hidden="true" data-style={slide.style} style={backdrop ? { ...theme, backgroundImage: `url("${backdrop}")` } : theme} />;
}

/** A deck's first slide as its cover, read once it is on the page. */
export function DeckCover({ path, modified, way }: { path: string; modified: number; /** Of the other way being tried (`NotePage.way`). */ way?: string | undefined }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void window.mobius.slides?.read(path).then((got) => { if (live && 'content' in got) setText(got.content); }).catch(() => undefined);
    return () => { live = false; };
  }, [path, modified, way]);
  const first = text === null ? undefined : parseDeck(text)[0];
  if (text === null || !first) return <span className="wall-cover" />;
  return <span className="wall-cover"><DeckPath.Provider value={path}><ThemeVars.Provider value={themeVars(parseTheme(text))}><SlideFace slide={first} /></ThemeVars.Provider></DeckPath.Provider></span>;
}
/** Whether a picture is something cut out of its background: see-through in at least two of its corners. */
function isCutOut(img: HTMLImageElement): boolean {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(img, 0, 0, 16, 16);
  const { data } = ctx.getImageData(0, 0, 16, 16);
  return [0, 15, 240, 255].filter((i) => data[i * 4 + 3]! < 40).length >= 2;
}
/** The slide's own picture fills its place; something cut out of a photo stands whole in it instead, none of it lost. */
function SlidePicture({ src }: { src: string }) {
  const [cut, setCut] = useState(false);
  return <img className="slide-picture" src={src} alt="" draggable={false} data-cut={cut || undefined} onLoad={(e) => setCut(isCutOut(e.currentTarget))} />;
}

/** One slide drawn at any size: the same picture in the navigator, the editor and Play. */
function SlideFace({ slide, children, boxes, upTo }: { slide: Slide; children?: ReactNode; /** The editor's own boxes, to pick and move; otherwise they are drawn as they are. */ boxes?: ReactNode; /** Play, on a slide that builds: how many bullets are in so far (the rest keep their place, unseen). */ upTo?: number }) {
  const src = usePicture(slide.picture);
  const backdrop = usePicture(slide.background ?? '');
  const theme = useContext(ThemeVars);
  // A background picture covers the slide's style colour; until it is read, the colour shows.
  const look = backdrop ? { ...theme, backgroundImage: `url("${backdrop}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : theme;
  return (
    <div className="slide-face" data-style={slide.style} data-picture={pictureFit(slide)} data-top={titleAtTop(slide) || undefined} data-backdrop={slide.background ? true : undefined} style={look}>
      {slide.picture && (src ? <SlidePicture src={src} /> : <span className="slide-picture missing" aria-hidden="true" />)}
      {children ?? (
        <>
          {slide.kicker && <span className="slide-kicker">{slide.kicker}</span>}
          <span className="slide-title">{slide.title || ' '}</span>
          {slide.bullets.length > 0 && <ul className="slide-bullets">{slide.bullets.map((b, i) => <li key={i} data-build={upTo === undefined ? undefined : i < upTo - 1 ? 'in' : i === upTo - 1 ? 'arriving' : 'later'}><Marked text={b} /></li>)}</ul>}
          {slide.text && <p className="slide-text"><Marked text={slide.text} /></p>}
        </>
      )}
      {boxes ?? (slide.boxes.length > 0 && <div className="slide-boxes">{slide.boxes.map((b, i) => <BoxFace key={i} box={b} />)}</div>)}
    </div>
  );
}

const BOX_NAMES: Record<BoxKind, string> = { text: 'Text box', rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', chart: 'Chart', table: 'Table', video: 'Video', picture: 'Picture' };
const CHART_NAMES: Record<ChartType, string> = { column: 'Column', line: 'Line', pie: 'Pie' };
/** Where a box sits on the slide, and its words' size and colour. A line is drawn turned, from one corner to the other. */
function boxStyle(box: Box): CSSProperties {
  const at: CSSProperties = { left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%`, fontSize: `${1.5 * (box.size ?? 1)}em`, ...(box.color ? { color: box.color } : {}) };
  if (box.kind === 'line') {
    // The slide is 16:9, so a height in percent is 9/16 of the same width in percent.
    const dy = (box.h * 9) / 16;
    return { ...at, top: `${box.flip ? box.y + box.h : box.y}%`, width: `${Math.hypot(box.w, dy)}%`, height: 0, transform: `rotate(${(Math.atan2(box.flip ? -dy : dy, box.w) * 180) / Math.PI}deg)`, ...(box.fill ? { borderColor: box.fill } : {}) };
  }
  return { ...at, ...(box.fill && box.kind !== 'text' ? { background: box.fill } : {}) };
}
function BoxFace({ box }: { box: Box }) {
  return <div className="slide-box" data-kind={box.kind} style={boxStyle(box)}>{boxInside(box)}</div>;
}

type BoxDrag = { i: number; mode: 'move' | 'size'; from: { x: number; y: number }; start: Box; rect: DOMRect; now: Box; guides: { x: number[]; y: number[] }; /** The other picked boxes, moving along with it. */ with: number[] };
/**
 * The slide's boxes in the editor: a click picks one, Shift+click picks more, a drag moves the picked boxes, the
 * corner handle sizes one, a double-click types its words, the arrows nudge (Shift by 5) and Delete takes them away.
 */
function EditBoxes({ boxes, picked, group, onPick, onToggle, editing, onEdit, commit, onCell }: { boxes: readonly Box[]; picked: number | null; /** Every picked box, `picked` among them. */ group: readonly number[]; onPick: (i: number | null) => void; /** Shift+click: picks the box as well, or leaves it out. */ onToggle: (i: number) => void; editing: number | null; onEdit: (i: number | null) => void; commit: (boxes: Box[], tag?: string) => void; /** The table cell being typed in, for the Table tab's row and column buttons. */ onCell?: (cell: { r: number; c: number }) => void }) {
  const [drag, setDrag] = useState<BoxDrag | null>(null);
  const tidy = (n: number) => Math.round(n * 10) / 10;
  const alongWith = (d: BoxDrag, j: number): Box => { const b = boxes[j]!; return { ...b, x: tidy(b.x + d.now.x - d.start.x), y: tidy(b.y + d.now.y - d.start.y) }; };
  const shown = (i: number) => (drag && drag.i === i ? drag.now : drag?.with.includes(i) ? alongWith(drag, i) : boxes[i]!);
  const put = (i: number, box: Box, tag?: string) => commit(boxes.map((b, j) => (j === i ? box : b)), tag);
  const down = (i: number, mode: BoxDrag['mode']) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || editing === i) return;
    e.stopPropagation();
    if (e.shiftKey && mode === 'move') { e.preventDefault(); window.getSelection()?.removeAllRanges(); onToggle(i); return; }
    const inGroup = group.includes(i) && group.length > 1;
    if (!inGroup) onPick(i);
    const layer = e.currentTarget.closest('.slide-boxes');
    if (!layer) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ i, mode, from: { x: e.clientX, y: e.clientY }, start: boxes[i]!, rect: layer.getBoundingClientRect(), now: boxes[i]!, guides: { x: [], y: [] }, with: inGroup && mode === 'move' ? group.filter((j) => j !== i) : [] });
  };
  const move = (e: ReactPointerEvent<HTMLElement>) => {
    if (!drag) return;
    const dx = ((e.clientX - drag.from.x) / drag.rect.width) * 100, dy = ((e.clientY - drag.from.y) / drag.rect.height) * 100;
    const r = (n: number) => Math.round(n * 10) / 10;
    const s = drag.start;
    const raw = drag.mode === 'move' ? { ...s, x: r(s.x + dx), y: r(s.y + dy) } : { ...s, w: r(Math.max(s.kind === 'line' ? 0 : 2, s.w + dx)), h: r(Math.max(s.kind === 'line' ? 0 : 2, s.h + dy)) };
    // It lines up with the slide's edges and middle and the other boxes as it goes; Alt holds it free.
    if (e.altKey) { setDrag({ ...drag, now: raw, guides: { x: [], y: [] } }); return; }
    const snapped = snapBox(raw, boxes.filter((_, j) => j !== drag.i && !drag.with.includes(j)), drag.mode === 'size');
    const now = drag.mode === 'move' ? { ...raw, x: snapped.x, y: snapped.y } : { ...raw, w: Math.max(raw.kind === 'line' ? 0 : 2, snapped.w), h: Math.max(raw.kind === 'line' ? 0 : 2, snapped.h) };
    setDrag({ ...drag, now, guides: snapped.guides });
  };
  const up = () => {
    if (!drag) return;
    const { i, now, start } = drag;
    setDrag(null);
    if (now.x === start.x && now.y === start.y && now.w === start.w && now.h === start.h) { if (drag.with.length) onPick(i); return; }
    commit(boxes.map((b, j) => (j === i ? now : drag.with.includes(j) ? alongWith(drag, j) : b)));
  };
  const key = (i: number) => (e: ReactKeyboardEvent<HTMLElement>) => {
    if (editing === i) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onEdit(null); (e.currentTarget as HTMLElement).focus(); } return; }
    const by = e.shiftKey ? 5 : 1;
    const nudge: Record<string, [number, number]> = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] };
    const moving = group.includes(i) ? group : [i];
    if (e.key in nudge) { e.preventDefault(); const [dx, dy] = nudge[e.key]!; commit(boxes.map((b, j) => (moving.includes(j) ? { ...b, x: b.x + dx, y: b.y + dy } : b)), `nudge:${moving.join(',')}`); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onPick(null); commit(boxes.filter((_, j) => !moving.includes(j))); return; }
    if (e.key === 'Enter' && boxes[i]!.kind !== 'line' && boxes[i]!.kind !== 'chart' && boxes[i]!.kind !== 'video') { e.preventDefault(); onEdit(i); return; }
    if (e.key === 'Escape') { e.preventDefault(); onPick(null); (e.currentTarget as HTMLElement).blur(); }
  };
  return (
    <div className="slide-boxes" data-editing>
      {drag?.guides.x.map((x) => <span key={`gx${x}`} className="slide-guide" data-along="x" style={{ left: `${x}%` }} aria-hidden="true" />)}
      {drag?.guides.y.map((y) => <span key={`gy${y}`} className="slide-guide" data-along="y" style={{ top: `${y}%` }} aria-hidden="true" />)}
      {boxes.map((_, i) => {
        const b = shown(i);
        const words = b.text ? `: ${b.text.split('\n')[0]}` : '';
        if (editing === i && b.kind === 'picture' && b.src) return <CropBox key={i} box={b} link={b.src} onChange={(box, tag) => put(i, box, tag && `${tag}:${i}`)} onDone={() => onEdit(null)} />;
        return (
          <div key={i} className="slide-box" data-kind={b.kind} style={boxStyle(b)} role="button" tabIndex={0} aria-label={`${BOX_NAMES[b.kind]}${words}`} aria-pressed={group.includes(i)}
            data-picked={group.includes(i) || undefined} data-moving={drag?.i === i || drag?.with.includes(i) || undefined}
            onPointerDown={down(i, 'move')} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key(i)}
            onDoubleClick={() => { if (b.kind !== 'line' && b.kind !== 'chart' && b.kind !== 'video') onEdit(i); }}>
            {editing === i && b.kind === 'table' && b.table ? (
              <SlideTable table={b.table} fill={b.fill} edit={{
                onCell: (r, c) => onCell?.({ r, c }),
                onChange: (r, c, text) => put(i, { ...b, table: { ...b.table!, rows: b.table!.rows.map((row, y) => (y === r ? row.map((x, z) => (z === c ? text : x)) : row)) } }, `cell:${i}:${r}:${c}`),
                onDone: () => onEdit(null),
              }} />
            ) : editing === i ? (
              <textarea className="slide-box-text" aria-label={`${BOX_NAMES[b.kind]} words`} autoFocus value={b.text ?? ''} maxLength={2000}
                onChange={(e) => { const text = e.target.value; const { text: _, ...rest } = b; put(i, text ? { ...rest, text } : rest, `text:${i}`); }}
                onKeyDown={(e) => markKeys(e, (text) => { const { text: _, ...rest } = b; put(i, text ? { ...rest, text } : rest, `text:${i}`); })}
                onBlur={() => onEdit(null)} />
            ) : boxInside(b)}
            {picked === i && editing !== i && <span className="slide-box-handle" aria-hidden="true" onPointerDown={down(i, 'size')} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />}
          </div>
        );
      })}
    </div>
  );
}
/** What a box holds: its words, its chart, or its table. */
function boxInside(box: Box): ReactNode {
  if (box.kind === 'chart') return box.chart ? <SlideChart chart={box.chart} w={box.w * 16} h={box.h * 9} /> : null;
  if (box.kind === 'table') return box.table ? <SlideTable table={box.table} fill={box.fill} /> : null;
  if (box.kind === 'video') return box.src ? <SlideVideo box={box} /> : null;
  if (box.kind === 'picture') return box.src ? <SlideBoxPicture box={box} link={box.src} /> : null;
  return box.kind !== 'line' && box.text ? <span className="slide-box-text"><Marked text={box.text} /></span> : null;
}
/** Words with `**bold**` and `*italic*` marks, drawn bold and italic with the marks taken out. */
function Marked({ text }: { text: string }) {
  const runs = wordRuns(text);
  if (runs.every((r) => !r.bold && !r.italic)) return <>{text}</>;
  return <>{runs.map((r, i) => {
    const inner = r.italic ? <em>{r.text}</em> : r.text;
    return r.bold ? <strong key={i}>{inner}</strong> : r.italic ? <em key={i}>{r.text}</em> : <Fragment key={i}>{r.text}</Fragment>;
  })}</>;
}
/** Ctrl+B and Ctrl+I in a slide's word field: put the marks round the chosen words, or take them off. */
function markKeys(e: ReactKeyboardEvent<HTMLTextAreaElement>, put: (value: string) => void) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
  const k = e.key.toLowerCase();
  if (k !== 'b' && k !== 'i') return;
  e.preventDefault();
  e.stopPropagation();
  const el = e.currentTarget;
  const r = toggleMark(el.value, el.selectionStart, el.selectionEnd, k === 'b' ? '**' : '*');
  put(r.value);
  requestAnimationFrame(() => el.setSelectionRange(r.start, r.end));
}

/** Cropping a picture box, once its picture is read. */
function CropBox({ link, ...rest }: { box: Box; link: string; onChange: (box: Box, tag?: string) => void; onDone: () => void }) {
  const src = usePicture(link);
  return src ? <SlideCrop src={src} {...rest} /> : null;
}

/** A picture in a box of its own, whole inside it; read from the deck's files as the slide's own picture is. */
function SlideBoxPicture({ box, link }: { box: Box; link: string }) {
  const src = usePicture(link);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  if (src && box.crop) {
    // The part kept, as large as it fits in the box.
    const [l, t, r, b] = box.crop, kept = { x: (100 - l - r) / 100, y: (100 - t - b) / 100 };
    const aspect = size ? (size.w * kept.x) / (size.h * kept.y) : 1, wide = aspect > (box.w * 16) / (box.h * 9);
    return (
      <span className="slide-box-cropped" style={{ aspectRatio: aspect, ...(wide ? { width: '100%' } : { height: '100%' }), ...(size ? {} : { visibility: 'hidden' }) }}>
        <img src={src} alt="" draggable={false} onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
          style={{ width: `${100 / kept.x}%`, height: `${100 / kept.y}%`, left: `${-l / kept.x}%`, top: `${-t / kept.y}%` }} />
      </span>
    );
  }
  return src ? <img className="slide-box-picture" src={src} alt="" draggable={false} /> : <span className="slide-box-picture missing" aria-hidden="true" />;
}

/**
 * A clip on a slide. In the editor and the navigator it shows its first frame with a play mark; in Play it has its
 * controls, and starts on its own (and plays round) when the box says so. Plays from the deck's files through the
 * shell's media address.
 */
function SlideVideo({ box }: { box: Box }) {
  const deck = useContext(DeckPath);
  const playing = useContext(Playing);
  const [failed, setFailed] = useState(false);
  const src = deck && box.src ? clipUrl(deck, box.src) : '';
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return <span className="slide-video missing" role="img" aria-label="Video not found" />;
  // A film this window has no decoder for (H.264 in Chromium as shipped): its file is fine, so say so and offer the
  // computer's own player in Play, rather than a black box.
  if (!windowPlays(box.src!)) {
    return (
      <span className="slide-video missing" data-elsewhere role={playing ? 'group' : 'img'} aria-label="Video plays in your own player">
        {playing && <button type="button" className="slide-video-elsewhere" onClick={(e) => { e.stopPropagation(); void openElsewhere('@slides', `${deck}\n${box.src}`); }}>Open in your player</button>}
      </span>
    );
  }
  if (playing) {
    return <video className="slide-video" src={src} controls autoPlay={box.autoplay} loop={box.loop} playsInline preload="auto" aria-label="Video" onError={() => setFailed(true)}
      // Clicking the clip's own controls never turns the slide.
      onClick={(e) => e.stopPropagation()} />;
  }
  return (
    <span className="slide-video" data-still>
      {/* #t=0.1 shows a frame rather than black; muted and never played here. */}
      <video src={`${src}#t=0.1`} muted playsInline preload="metadata" aria-hidden="true" tabIndex={-1} onError={() => setFailed(true)} />
      <span className="slide-video-mark" aria-hidden="true" />
    </span>
  );
}

/** A clip's first frame (PNG, base64) for PowerPoint's poster, or a dark frame with a play mark when it can't be read. */
function videoPoster(deck: string, src: string, w: number, h: number): Promise<string> {
  const c = document.createElement('canvas');
  c.width = Math.max(64, Math.round(w)); c.height = Math.max(36, Math.round(h));
  const g = c.getContext('2d');
  const done = () => { const url = c.toDataURL('image/png'); return url.slice(url.indexOf(',') + 1); };
  const plain = () => {
    if (!g) return done();
    g.fillStyle = '#1d1a2e'; g.fillRect(0, 0, c.width, c.height);
    const r = Math.min(c.width, c.height) / 6, x = c.width / 2, y = c.height / 2;
    g.fillStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.moveTo(x - r * 0.6, y - r); g.lineTo(x + r, y); g.lineTo(x - r * 0.6, y + r); g.closePath(); g.fill();
    return done();
  };
  return new Promise((resolve) => {
    const v = document.createElement('video');
    let settled = false;
    const finish = (frame: boolean) => {
      if (settled) return;
      settled = true;
      try {
        if (frame && g) { g.drawImage(v, 0, 0, c.width, c.height); resolve(done()); } else resolve(plain());
      } catch { resolve(plain()); }
      v.removeAttribute('src'); v.load();
    };
    const timer = window.setTimeout(() => finish(false), 4000);
    v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
    v.onloadeddata = () => { v.currentTime = Math.min(0.1, v.duration || 0); };
    v.onseeked = () => { window.clearTimeout(timer); finish(true); };
    v.onerror = () => { window.clearTimeout(timer); finish(false); };
    v.src = clipUrl(deck, src);
  });
}

/**
 * A table on a slide, in the slide's words and colour: hairlines between rows, the header row tinted (with the box's
 * fill, or the words' own colour) and bold. While it is being edited each cell is a field: Tab and Shift+Tab move
 * through them, Enter goes down a row, Escape stops.
 */
function SlideTable({ table, fill, edit }: { table: TableData; fill?: string | undefined; edit?: { onCell: (r: number, c: number) => void; onChange: (r: number, c: number, text: string) => void; onDone: () => void } }) {
  const tint = fill ? `color-mix(in srgb, ${fill} 30%, transparent)` : undefined;
  return (
    <table className="slide-table" data-header={table.header || undefined} aria-label={edit ? 'Table cells' : `Table, ${table.rows.length} rows`}>
      <tbody>
        {table.rows.map((row, r) => (
          <tr key={r} style={r === 0 && table.header && tint ? { background: tint } : undefined}>
            {row.map((cell, c) => {
              const Cell = r === 0 && table.header ? 'th' : 'td';
              return (
                <Cell key={c}>
                  {edit ? (
                    <input className="slide-table-input" value={cell} maxLength={200} aria-label={`Row ${r + 1} column ${c + 1}`} autoFocus={r === 0 && c === 0} data-cell={`${r}:${c}`}
                      onFocus={() => edit.onCell(r, c)} onChange={(e) => edit.onChange(r, c, e.target.value)}
                      onBlur={(e) => { if (!(e.relatedTarget as Element | null)?.closest?.('.slide-table')) edit.onDone(); }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); (e.currentTarget.closest('table')?.querySelector(`[data-cell="${r + 1}:${c}"]`) as HTMLInputElement | null)?.focus(); }
                      }} />
                  ) : cell}
                </Cell>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * A chart on a slide, drawn in the slide's own units (a 1600 × 900 slide), so it scales with the slide in the
 * navigator, the editor and Play. Its words take the slide's colour; its marks the chart colours, in Sheets' order.
 */
function SlideChart({ chart, w, h }: { chart: ChartData; w: number; h: number }) {
  const colour = (i: number) => `var(--chart-${CHART_ORDER[i % CHART_ORDER.length]})`;
  const text = 22;
  const legend = chart.type === 'pie' || chart.series.length > 1;
  const W = Math.max(40, w), H = Math.max(40, h);
  const label = `${CHART_NAMES[chart.type]} chart of ${chart.series.map((s) => s.name).join(', ')}`;
  const legendRow = legend && (
    <g className="slide-chart-legend">
      {(chart.type === 'pie' ? chart.labels : chart.series.map((s) => s.name)).map((name, i, all) => {
        const x = (W / all.length) * i + 8;
        return <g key={i}><rect x={x} y={H - text - 4} width={text * 0.7} height={text * 0.7} rx={3} fill={colour(i)} /><text x={x + text} y={H - 8} fontSize={text}>{name}</text></g>;
      })}
    </g>
  );
  if (chart.type === 'pie') {
    const values = chart.series[0]!.values.map((v) => Math.max(0, v ?? 0));
    const total = values.reduce((a, b) => a + b, 0) || 1;
    const r = Math.max(4, Math.min(W, H - text * 2) / 2 - 6), cx = W / 2, cy = (H - text * 2) / 2 + 2;
    let a0 = -Math.PI / 2;
    return (
      <svg className="slide-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        {values.map((v, i) => {
          const a1 = a0 + (v / total) * Math.PI * 2;
          const d = v >= total ? `M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - 0.01} ${cy - r} Z` : `M ${cx} ${cy} L ${cx + r * Math.cos(a0)} ${cy + r * Math.sin(a0)} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${cx + r * Math.cos(a1)} ${cy + r * Math.sin(a1)} Z`;
          a0 = a1;
          return v > 0 ? <path key={i} d={d} fill={colour(i)} /> : null;
        })}
        {legendRow}
      </svg>
    );
  }
  const all = chart.series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const ticks = chartTicks(all.length ? Math.min(...all) : 0, all.length ? Math.max(...all) : 1);
  const lo = ticks[0]!, hi = ticks[ticks.length - 1]!;
  const left = text * 3, top = 10, bottom = text * 1.6 + (legend ? text * 1.6 : 0);
  const plotW = Math.max(1, W - left - 8), plotH = Math.max(1, H - top - bottom);
  const y = (v: number) => top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
  const n = chart.labels.length, band = plotW / Math.max(1, n);
  const figure = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v * 100) / 100));
  const barW = Math.max(2, (band * 0.7) / chart.series.length);
  return (
    <svg className="slide-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
      {ticks.map((t) => <g key={t}><line className="slide-chart-grid" x1={left} x2={W - 8} y1={y(t)} y2={y(t)} /><text x={left - 6} y={y(t) + text * 0.35} fontSize={text * 0.85} textAnchor="end">{figure(t)}</text></g>)}
      {chart.labels.map((l, i) => <text key={i} x={left + band * (i + 0.5)} y={top + plotH + text * 1.2} fontSize={text * 0.85} textAnchor="middle">{l}</text>)}
      {chart.type === 'column'
        ? chart.series.map((s, j) => s.values.map((v, i) => (v === null ? null : <rect key={`${j}:${i}`} x={left + band * i + band * 0.15 + barW * j} width={barW - 2} y={Math.min(y(v), y(0))} height={Math.abs(y(0) - y(v))} rx={3} fill={colour(j)} />)))
        : chart.series.map((s, j) => {
          const pts = s.values.map((v, i) => (v === null ? null : `${left + band * (i + 0.5)},${y(v)}`)).filter(Boolean).join(' ');
          return <g key={j}><polyline points={pts} fill="none" stroke={colour(j)} strokeWidth={4} strokeLinejoin="round" strokeLinecap="round" />{s.values.map((v, i) => (v === null ? null : <circle key={i} cx={left + band * (i + 0.5)} cy={y(v)} r={5} fill={colour(j)} />))}</g>;
        })}
      {legendRow}
    </svg>
  );
}

/** The chart colors as they are on screen, in the order a chart takes them: how a chart goes to PowerPoint. */
function chartColours(): string[] {
  const css = getComputedStyle(document.documentElement);
  return CHART_ORDER.map((name) => css.getPropertyValue(`--chart-${name}`).trim() || '#2a78d6');
}

/** A deck (its Markdown) as Export as PowerPoint sends it to the host: each slide as drawn. */
export async function deckForPowerPoint(markdown: string, title: string, deck?: string): Promise<string> {
  const slides = parseDeck(markdown);
  const theme = parseTheme(markdown);
  const posters = new Map<string, string>();
  for (const [i, s] of slides.entries()) {
    for (const [j, b] of s.boxes.entries()) {
      // A clip goes with the frame it starts on, PowerPoint's poster.
      if (b.kind === 'video' && b.src && deck) posters.set(`${i}:${j}`, await videoPoster(deck, b.src, b.w * 16, b.h * 9));
    }
  }
  // Drawings and other pictures PowerPoint can't be counted on to show go drawn.
  const refs = slides.flatMap((s) => [s.picture, s.background ?? '', ...s.boxes.flatMap((b) => (b.kind === 'picture' && b.src ? [b.src] : []))]).filter(Boolean);
  const pictures = deck ? await picturesForOffice(refs, (ref) => slidePicture(deck, ref)) : {};
  return JSON.stringify({ ...pptxDeck(slides, theme, title, posters), chartColours: chartColours(), pictures });
}

/** A table's cells, typed or pasted (from Sheets or Excel, or comma-separated), replacing the ones it has. */
function TablePasteDialog({ table, onDone, onClose }: { table: TableData; onDone: (table: TableData) => void; onClose: () => void }) {
  const [text, setText] = useState(() => tableText(table));
  const made = textTable(text, table.header);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Table cells" description={`A row a line. Paste cells from Sheets or Excel, or type with commas. Up to ${MAX_TABLE_ROWS} rows of ${MAX_TABLE_COLS}.`} wide
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!made} onClick={() => { if (made) onDone(made); }}>Done</Button></>}>
      <textarea className="slides-chart-table" aria-label="Table cells as text" value={text} spellCheck={false} rows={10} onChange={(e) => setText(e.target.value.slice(0, 40_000))} />
      {!made && <p className="field-error" role="alert">There are no cells yet.</p>}
    </Dialog>
  );
}

/** A chart's numbers, typed or pasted as a table (from Sheets, or comma-separated). */
function ChartDataDialog({ chart, onDone, onClose }: { chart: ChartData; onDone: (chart: ChartData) => void; onClose: () => void }) {
  const [text, setText] = useState(() => chartTable(chart));
  const made = tableChart(text, chart.type);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Chart data" description="A label and its values a row; the first row names the series. Paste cells from Sheets, or type with commas." wide
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!made} onClick={() => { if (made) onDone(made); }}>Done</Button></>}>
      <textarea className="slides-chart-table" aria-label="Chart data table" value={text} spellCheck={false} rows={10} onChange={(e) => setText(e.target.value.slice(0, 20_000))} />
      {!made && <p className="field-error" role="alert">There are no numbers to chart yet.</p>}
    </Dialog>
  );
}

const NEW_BOX: Record<BoxKind, Box> = {
  // 48% by 48% of a 16:9 slide is a 16:9 frame.
  video: { kind: 'video', x: 26, y: 26, w: 48, h: 48 },
  picture: { kind: 'picture', x: 30, y: 25, w: 40, h: 50 },
  chart: { kind: 'chart', x: 20, y: 22, w: 60, h: 64, chart: { type: 'column', labels: ['Q1', 'Q2', 'Q3', 'Q4'], series: [{ name: 'Sales', values: [12, 18, 15, 22] }] } },
  text: { kind: 'text', x: 30, y: 42, w: 40, h: 14 },
  rect: { kind: 'rect', x: 38, y: 30, w: 24, h: 40 },
  ellipse: { kind: 'ellipse', x: 38, y: 30, w: 24, h: 40 },
  line: { kind: 'line', x: 30, y: 50, w: 40, h: 0 },
  table: { kind: 'table', x: 15, y: 28, w: 70, h: 44, table: { header: true, rows: [['Item', 'Owner', 'When'], ['', '', ''], ['', '', '']] } },
};
/** Colours a box can take: its fill, or a text box's words. */
const BOX_COLOURS: { name: string; value: string }[] = [
  { name: 'Ink', value: '#1d1a2e' }, { name: 'White', value: '#ffffff' }, { name: 'Indigo', value: '#5856d6' },
  { name: 'Blue', value: '#0a84ff' }, { name: 'Green', value: '#30b158' }, { name: 'Yellow', value: '#ffcc00' }, { name: 'Red', value: '#ff453a' },
];
const boxIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4h12v12H4z" /></svg>;
/** The picked box's tab: Text box for a text box, Shape for the others (each its own tab, so it comes forward on a change). */
const boxTab = (kind: BoxKind) => (kind === 'text' ? 'textbox' : kind === 'chart' ? 'chart' : kind === 'table' ? 'table' : kind === 'video' ? 'video' : kind === 'picture' ? 'picbox' : 'shape');
const videoIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 5.5h13v9h-13zM8.5 8v4l3.5-2z" /></svg>;
const tableIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 4.5h13v11h-13zM3.5 8.5h13M3.5 12h13M8 4.5v11M12.5 4.5v11" /></svg>;
const chartIcon = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 16V9M8 16V5M12 16v-6M16 16V7" /></svg>;
function BoxTab({ kind }: { kind: BoxKind | null }) {
  useContextualTab({ id: 'textbox', label: 'Text box', icon: boxIcon, key: 'J', when: kind === 'text' });
  useContextualTab({ id: 'shape', label: 'Shape', icon: boxIcon, key: 'J', when: kind !== null && kind !== 'text' && kind !== 'chart' && kind !== 'table' && kind !== 'video' && kind !== 'picture' });
  useContextualTab({ id: 'picbox', label: 'Picture box', icon: pictureIcon, key: 'J', when: kind === 'picture' });
  useContextualTab({ id: 'video', label: 'Video', icon: videoIcon, key: 'J', when: kind === 'video' });
  useContextualTab({ id: 'table', label: 'Table', icon: tableIcon, key: 'J', when: kind === 'table' });
  useContextualTab({ id: 'chart', label: 'Chart', icon: chartIcon, key: 'J', when: kind === 'chart' });
  return null;
}

/**
 * Play, as Keynote plays: the slide full screen, fading from one to the next. Arrows, Space and a click go on (a click
 * on the left third goes back), a number and Return jumps, B blacks the screen, P shows the presenter's view with the
 * next slide, the notes and the clock, L turns the pointer into a laser dot, and Esc stops.
 */
function Play({ slides, start, onClose }: { slides: Slide[]; start: number; onClose: () => void }) {
  // The slides that play, by their number in the deck: skipped ones are left out (all of them play if every one is skipped).
  const shown = useMemo(() => { const s = playOrder(slides); return s.length ? s : slides.map((_, i) => i); }, [slides]);
  const [at, setAtRaw] = useState(() => shown.find((i) => i >= start) ?? shown[shown.length - 1] ?? 0);
  // The slide going away and how, while the next one comes in.
  const [leaving, setLeaving] = useState<{ slide: Slide; move: Transition; back: boolean; key: number } | null>(null);
  const reduce = useMemo(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, []);
  const atNow = useRef(at);
  const setAt = useCallback((next: number | ((n: number) => number)) => {
    const n = atNow.current;
    const to = typeof next === 'function' ? next(n) : next;
    if (to === n) return;
    const back = to < n;
    const kind: Transition = reduce ? 'none' : ((back ? slides[to] : slides[n])?.transition ?? 'dissolve');
    setLeaving(kind === 'push' || kind === 'move-in' ? { slide: slides[n] ?? blankSlide(), move: kind, back, key: Date.now() } : null);
    setMove({ kind, back });
    atNow.current = to;
    setAtRaw(to);
  }, [slides, reduce]);
  const [move, setMove] = useState<{ kind: Transition; back: boolean }>({ kind: 'none', back: false });
  const [presenter, setPresenter] = useState(false);
  const [black, setBlack] = useState(false);
  // The laser: a bright dot where the pointer is, the pointer itself hidden.
  const [laser, setLaser] = useState(false);
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const [typed, setTyped] = useState('');
  const [began] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [idle, setIdle] = useState(false);
  const pos = Math.max(0, shown.indexOf(at));
  const first = shown[0] ?? 0;
  const last = shown[shown.length - 1] ?? 0;
  // On a slide that builds, how many of its bullets are in: going on brings the next one before the next slide, going
  // back takes the last one away; a slide come back to from after it shows them all.
  const bulletsOf = useCallback((i: number) => (slides[i]?.build ? slides[i]!.bullets.filter((b) => b.trim()).length : 0), [slides]);
  const [built, setBuiltRaw] = useState(0);
  const builtNow = useRef(0);
  const setBuilt = (n: number) => { builtNow.current = n; setBuiltRaw(n); };
  const go = useCallback((by: number) => {
    setBlack(false);
    const n = atNow.current;
    const all = bulletsOf(n);
    if (by > 0 && builtNow.current < all) { setBuilt(builtNow.current + 1); return; }
    if (by < 0 && all > 0 && builtNow.current > 0) { setBuilt(builtNow.current - 1); return; }
    const i = shown.indexOf(n);
    const to = shown[Math.max(0, Math.min(shown.length - 1, (i < 0 ? 0 : i) + by))] ?? n;
    if (to === n) return;
    setBuilt(by > 0 ? 0 : bulletsOf(to));
    setAt(to);
  }, [shown, setAt, bulletsOf]);
  // Jumps (a number, Home, End) show a slide's bullets all in.
  const jump = useCallback((to: number) => { setBuilt(bulletsOf(to)); setAt(to); }, [setAt, bulletsOf]);
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, []);
  // The hint and the pointer go after a moment without the mouse moving, as in Keynote.
  useEffect(() => {
    let timer = window.setTimeout(() => setIdle(true), 2500);
    const wake = () => { setIdle(false); window.clearTimeout(timer); timer = window.setTimeout(() => setIdle(true), 2500); };
    window.addEventListener('mousemove', wake);
    return () => { window.clearTimeout(timer); window.removeEventListener('mousemove', wake); };
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const k = e.key;
      if (/^\d$/.test(k)) { setTyped((t) => (t + k).slice(-3)); e.preventDefault(); return; }
      if (k === 'Enter' && typed) { const to = jumpTarget(typed, slides.length); if (to !== null) { setBlack(false); jump(to); } setTyped(''); e.preventDefault(); return; }
      setTyped('');
      if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter', 'n'].includes(k)) { go(1); e.preventDefault(); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { go(-1); e.preventDefault(); }
      else if (k === 'Home') { jump(first); e.preventDefault(); }
      else if (k === 'End') { jump(last); e.preventDefault(); }
      else if (k === 'Escape') { onClose(); e.preventDefault(); }
      else if (k.toLowerCase() === 'b') { setBlack((v) => !v); e.preventDefault(); }
      else if (k.toLowerCase() === 'p') { setPresenter((v) => !v); e.preventDefault(); }
      else if (k.toLowerCase() === 'l') { setLaser((v) => !v); e.preventDefault(); }
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [slides.length, first, last, go, onClose, typed, jump]);
  const slide = slides[at] ?? blankSlide();
  const next = slides[shown[pos + 1] ?? -1];
  return createPortal(
    <div className="slide-play" role="dialog" aria-modal="true" aria-label={`Playing slide ${at + 1} of ${slides.length}`} data-idle={idle || undefined} data-presenter={presenter || undefined} data-laser={laser || undefined}
      onPointerMove={(e) => { if (laser) setDot({ x: e.clientX, y: e.clientY }); }}
      onClick={(e) => { if (presenter) return; go(e.clientX < window.innerWidth / 3 ? -1 : 1); }}>
      {presenter ? (
        <div className="slide-presenter">
          <div className="slide-presenter-now"><span className="slide-presenter-label">Now · {at + 1} of {slides.length}</span><div className="slide-play-stage"><SlideFace slide={slide} upTo={slide.build ? built : undefined} /></div></div>
          <div className="slide-presenter-side">
            <span className="slide-presenter-clock" aria-label="Time presenting">{clock(now - began)}</span>
            <span className="slide-presenter-label">Next</span>
            {next ? <div className="slide-presenter-next"><Playing.Provider value={false}><SlideFace slide={next} /></Playing.Provider></div> : <p className="slide-presenter-end">End of the deck</p>}
            <span className="slide-presenter-label">Notes</span>
            <p className="slide-presenter-notes">{slide.notes || 'No notes on this slide.'}</p>
            <div className="slide-presenter-go">
              <button type="button" onClick={() => go(-1)} disabled={at === first}>Back</button>
              <button type="button" onClick={() => go(1)} disabled={at === last}>Next</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="slide-play-frame">
          {leaving && <div className="slide-play-stage leaving" key={`out-${leaving.key}`} data-move={leaving.move} data-back={leaving.back || undefined} onAnimationEnd={() => setLeaving(null)}><Playing.Provider value={false}><SlideFace slide={leaving.slide} /></Playing.Provider></div>}
          <div className="slide-play-stage" key={at} data-move={move.kind} data-back={move.back || undefined}><SlideFace slide={slide} upTo={slide.build ? built : undefined} /></div>
        </div>
      )}
      {black && <div className="slide-play-black" aria-label="Screen blacked out" />}
      {laser && dot && <span className="slide-play-laser" role="img" aria-label="Laser pointer" style={{ left: dot.x, top: dot.y }} />}
      {typed && <span className="slide-play-typed" role="status">Go to slide {typed}</span>}
      <div className="slide-play-progress" aria-hidden="true"><span style={{ width: `${((pos + 1) / shown.length) * 100}%` }} /></div>
      <span className="slide-play-hint">{pos + 1} / {shown.length} · arrows to move · P presenter view · L laser · B black · Esc to stop</span>
    </div>,
    document.body,
  );
}

/** The deck's theme in the Format panel's Deck pane: a palette (each drawn as its four styles), fonts and an accent. */
function ThemeSection({ theme, setTheme }: { theme: DeckTheme; setTheme: (patch: Partial<DeckTheme>) => void }) {
  return (
    <section className="slides-section" aria-label="Theme">
      <div className="slides-section-title">Theme</div>
      <div className="slides-palettes" role="radiogroup" aria-label="Palette">
        {PALETTES.map((p) => (
          <button key={p} type="button" role="radio" aria-checked={theme.palette === p} aria-label={PALETTE_NAMES[p]} className="slides-palette" onClick={() => setTheme({ palette: p })}>
            <span className="slides-palette-face" aria-hidden="true">
              {SLIDE_STYLES.map((st) => <span key={st} style={{ background: st === 'accent' && theme.palette === p && theme.accent ? theme.accent : PALETTE_LOOKS[p][st].bg, color: PALETTE_LOOKS[p][st].ink }}>{st === 'light' ? 'Aa' : ''}</span>)}
            </span>
            <span>{PALETTE_NAMES[p]}</span>
          </button>
        ))}
      </div>
      <label className="slides-row"><span>Headings</span>
        <select className="slides-popup" aria-label="Heading font" value={theme.heading} onChange={(e) => setTheme({ heading: e.target.value as DeckTheme['heading'] })}>
          {SLIDE_FONTS.map((f) => <option key={f} value={f}>{FONT_NAMES[f]}</option>)}
        </select>
      </label>
      <label className="slides-row"><span>Body</span>
        <select className="slides-popup" aria-label="Body font" value={theme.body} onChange={(e) => setTheme({ body: e.target.value as DeckTheme['body'] })}>
          {SLIDE_FONTS.map((f) => <option key={f} value={f}>{FONT_NAMES[f]}</option>)}
        </select>
      </label>
      <div className="slides-row"><span>Accent</span></div>
      <div className="slides-accents" role="radiogroup" aria-label="Accent color">
        <button type="button" role="radio" aria-checked={!theme.accent} className="slides-accent slides-accent-own" title="The palette's own" aria-label="The palette's own" onClick={() => setTheme({ accent: undefined })}
          style={{ '--swatch': PALETTE_LOOKS[theme.palette].accent.bg } as CSSProperties} />
        {ACCENT_COLOURS.map((c) => (
          <button key={c.value} type="button" role="radio" aria-checked={theme.accent === c.value} className="slides-accent" title={c.name} aria-label={c.name} onClick={() => setTheme({ accent: c.value })}
            style={{ '--swatch': c.value } as CSSProperties} />
        ))}
      </div>
    </section>
  );
}

/**
 * The Format inspector, as Keynote's: one segmented control at the top (Slide | Deck), and only what belongs to that
 * choice below it. It is a tab in the right panel, before Mobius.
 */
function SlidesFormat({ slides, at, current, change, toggleSkip, adding, replace, onPlay, onTool, busy, deckTheme, setTheme }: {
  slides: readonly Slide[]; at: number; current: Slide; change: (patch: Partial<Slide>) => void; toggleSkip: () => void;
  deckTheme: DeckTheme; setTheme: (patch: Partial<DeckTheme>) => void;
  adding: boolean; replace: readonly MenuEntry[]; onPlay: (from: number) => void; onTool?: ((tool: SlidesTool, slide: number) => void) | undefined; busy: boolean;
}) {
  const theme = useContext(ThemeVars);
  const [pane, setPane] = useState<Pane>(() => { try { return localStorage.getItem(PANE_KEY) === 'deck' ? 'deck' : 'slide'; } catch { return 'slide'; } });
  useEffect(() => { try { localStorage.setItem(PANE_KEY, pane); } catch { /* the choice is only for this session */ } }, [pane]);
  return (
    <aside className="slides-format" aria-label="Format">
      <div className="segmented slides-panes" role="radiogroup" aria-label="Show">
        {PANES.map((p) => <button key={p.id} type="button" role="radio" aria-checked={pane === p.id} onClick={() => setPane(p.id)}>{p.name}</button>)}
      </div>
      {pane === 'slide' ? (
        <>
          <section className="slides-section">
            <div className="slides-section-title">Style</div>
            <div className="slides-swatches" role="radiogroup" aria-label="Slide style">
              {SLIDE_STYLES.map((s) => (
                <button key={s} type="button" role="radio" aria-checked={current.style === s} aria-label={STYLE_NAMES[s]} className="slides-swatch" onClick={() => change({ style: s })}>
                  <span className="slide-face" data-style={s} style={theme}><span className="slide-title">Aa</span></span>
                  <span className="slides-swatch-name">{STYLE_NAMES[s]}</span>
                </button>
              ))}
            </div>
          </section>
          <section className="slides-section">
            <div className="slides-section-title">Layout</div>
            <div className="slides-layout-grid">
              {LAYOUTS.map((l) => (
                <button key={l.id} type="button" className="slides-layout-pick" aria-pressed={layoutOf(current) === l.id} title={l.id === 'blank' ? `Take the words off slide ${at + 1}` : `Give slide ${at + 1} the ${l.name} look, with its words kept`} onClick={() => change(laidOut(current, l))}>
                  <span className="slides-layout-face" aria-hidden="true"><SlideFace slide={l.show()} /></span>
                  <span>{l.name}</span>
                </button>
              ))}
            </div>
          </section>
          {current.picture && (
            <section className="slides-section" aria-label="Picture">
              <div className="slides-section-title">Picture</div>
              <div className="slides-pair">
                <Menu label="Replace picture" entries={replace} trigger={<button type="button" className="btn" disabled={adding}>Replace…</button>} />
                <button type="button" className="btn" onClick={() => change({ picture: '' })}>Remove</button>
              </div>
            </section>
          )}
          <section className="slides-section">
            <div className="slides-section-title">In Play</div>
            <label className="slides-row"><span>Transition</span>
              <select className="slides-popup" aria-label="Transition" value={current.transition} onChange={(e) => change({ transition: e.target.value as Transition })}>
                {TRANSITIONS.map((t) => <option key={t} value={t}>{TRANSITION_NAMES[t]}</option>)}
              </select>
            </label>
            <label className="slides-row switch-line"><span>Bullets one at a time</span>
              <input type="checkbox" role="switch" className="slides-switch" aria-label="Bullets one at a time" checked={Boolean(current.build)} disabled={current.bullets.length === 0 && !current.build} onChange={() => change({ build: !current.build })} />
            </label>
            <label className="slides-row switch-line"><span>Skip this slide</span>
              <input type="checkbox" role="switch" className="slides-switch" aria-label="Skip this slide" checked={current.skip} onChange={() => toggleSkip()} />
            </label>
          </section>
        </>
      ) : (
        <>
          <ThemeSection theme={deckTheme} setTheme={setTheme} />
          <section className="slides-section">
            <div className="slides-section-title">Length</div>
            <p className="slides-deck-facts">{slides.length === 1 ? '1 slide' : `${slides.length} slides`} · about {talkMinutes(slides)} min</p>
            <button type="button" className="btn" title="Play from slide 1" onClick={() => onPlay(0)}>Play from the start</button>
          </section>
          {onTool && (
            <section className="slides-section" aria-label="Ask Mobius">
              {/* The one place in the deck to hand Mobius a job; anything else goes in the Ask field above. */}
              <div className="slides-section-title">Ask Mobius to</div>
              <div className="slides-tool-list">
                {TOOLS.map((t) => <button key={t.id} type="button" className="slides-ask" disabled={busy} onClick={() => onTool(t.id, at)}>{t.label}</button>)}
              </div>
            </section>
          )}
        </>
      )}
    </aside>
  );
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);

/** The open deck: slides down the side, the one chosen to edit at 16:9, its presenter notes, a Format inspector, and Play. */
const NO_LIST: readonly PanelSpec[] = [];

const NO_SHARE: readonly MenuEntry[] = [];
/** The slide a deck was left on while Mobius is open; its first when it has not been open yet. */
const slideLeft = (path: string | null): number => (path ? viewOf<number>(`slides:${path}`) ?? 0 : 0);
export function SlidesEditor({ slides: deck, review, onTool, busy = false, listPanels = NO_LIST, share = NO_SHARE }: { slides: NotesState; review?: { conversation: string } | null; onTool?: (tool: SlidesTool, slide: number) => void; busy?: boolean; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[]; /** Sending the deck out: the one-row bar's Share. */ share?: readonly MenuEntry[] }) {
  const one = useOneBar();
  // With no side bar (docs/design/desk.md) the slides are a strip at the foot, what to say stands under the slide, and
  // the list of decks opens over the page.
  const strip = useNoSide() && one;
  const inspector = useInspector();
  const path = deck.page?.path ?? null;
  /** The deck as undo knows it: tried another way (useWays.ts), it is another deck with steps of its own.
   *  The slide's fields are made anew with it too, or the browser's own undo in one brings back the words of the last. */
  const key = pageKey(deck.page);
  const slides = useMemo(() => parseDeck(deck.text), [deck.text]);
  const deckTheme = useMemo(() => parseTheme(deck.text), [deck.text]);
  const vars = useMemo(() => themeVars(deckTheme), [deckTheme]);
  // The slide shown. If the deck is briefly shorter (read again from disk mid-edit), the choice is kept, not moved.
  // Coming back to a deck (from the Desk, another app or another deck) shows the slide it was left on; this one with
  // another name stays where it is.
  const [chosen, setAt] = useState(() => slideLeft(path));
  const [chosenIn, setChosenIn] = useState(path);
  if (chosenIn !== path) {
    setChosenIn(path);
    if (chosenIn === null || deck.nowAt(chosenIn) !== path) setAt(slideLeft(path));
  }
  useEffect(() => { if (path) noteView(`slides:${path}`, chosen); }, [path, chosen]);
  const at = Math.max(0, Math.min(chosen, slides.length - 1));
  const [playing, setPlaying] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; i: number } | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [dropPicture, setDropPicture] = useState(false);
  const saved = slides[Math.min(at, slides.length - 1)]!;
  // The slide being typed in, as typed: an empty new bullet line stays until the person leaves the slide.
  // It belongs to one slide of one deck: once another slide is shown, it no longer stands in for that one.
  const [drafted, setDrafted] = useState<{ key: string | null; at: number; slide: Slide } | null>(null);
  const draft = drafted && drafted.key === key && drafted.at === at ? drafted.slide : null;
  const setDraft = (slide: Slide | null) => setDrafted(slide ? { key, at, slide } : null);
  const current = draft ?? saved;
  const navRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const notesView = useRef<ReactNode>(null);
  const NOTES_PANEL = useMemo<PanelSpec[]>(() => [{ id: 'notes', name: 'Presenter notes', dock: 'bottom', shown: true, size: 120, render: () => notesView.current }], []);
  // A deck open is Slides' studio layout (docs/design/layout-families.md): the deck list steps aside so the slide has
  // the room, and is back when no deck is open. Shown again here (Ctrl+\, View), it stays shown while editing.
  const [showDecks, setShowDecks] = useState(0);
  // On the one-row bar the slides themselves are the left panel, as in Keynote, with the decks one step back; picking a
  // deck there comes forward to its slides again.
  const navView = useRef<ReactNode>(null);
  const [decksAt, setDecksAt] = useState<string | null>(null);
  const showingDecks = decksAt !== null && decksAt === path;
  const slidesPanels = useMemo<PanelSpec[]>(() => (strip ? [...listPanels] : one
    ? [...listPanels.map((p): PanelSpec => ({ ...p, name: showingDecks ? p.name : 'Slides', shown: true, render: () => (
      <div className="slides-side">
        <button type="button" className="slides-side-turn" onClick={() => setDecksAt(showingDecks ? null : path)}><Icon d={ICON.chevron} />{showingDecks ? 'Slides of this deck' : 'All decks'}</button>
        {/* The deck already open, picked again, comes back to its slides too. */}
        {showingDecks ? <div onClick={(e) => { if ((e.target as Element).closest('[aria-current]')) setDecksAt(null); }}>{p.render()}</div> : navView.current}
      </div>) })), ...NOTES_PANEL]
    : [...listPanels.map((p) => ({ ...p, shown: false, reveal: showDecks })), ...NOTES_PANEL]), [strip, one, showingDecks, path, listPanels, NOTES_PANEL, showDecks]);
  useEffect(() => { setDraft(null); }, [at, key]);
  // Opened from Ctrl+K on words inside the deck: show the slide that has them, once the deck has been read.
  const [askedFor, setAskedFor] = useState(0);
  useEffect(() => onSlideWanted(() => setAskedFor((n) => n + 1)), []);
  useEffect(() => { if (!path) return; const i = takeWantedSlide(path, slides); if (i !== null) setAt(i); }, [path, slides, askedFor]);

  // Undo and redo for the whole deck; a run of typing in one field undoes together. Kept by deck while Mobius is open,
  // so a deck's work tab brings its history back (unless the deck changed meanwhile).
  const steps = () => DECK_STEPS.get(key ?? '', () => ({ undo: [], redo: [], tag: '', when: 0 }));
  const deckNow = useRef<{ key: string; text: string } | null>(null);
  useEffect(() => {
    if (!key) return undefined;
    DECK_STEPS.arrived(key, deck.text);
    return () => { const was = deckNow.current; if (was?.key === key) DECK_STEPS.left(key, was.text); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!key) return;
    // Changed in another window (live-text.ts): the steps take that change in too, so undo here takes back only what
    // was done here.
    const was = deckNow.current;
    if (was?.key === key && was.text !== deck.text && cameFrom(deck.text) === was.text) {
      const s = steps();
      const undo = carriedAll(s.undo, was.text, deck.text);
      const redo = undo && carriedAll(s.redo, was.text, deck.text);
      s.undo = redo ? undo! : [];
      s.redo = redo ?? [];
    }
    deckNow.current = { key, text: deck.text };
  }, [key, deck.text]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (next: Slide[], tag = '', theme: DeckTheme = deckTheme) => {
    const text = writeDeck(next, theme);
    if (text === deck.text) return;
    const s = steps();
    const now = Date.now();
    if (!(tag && tag === s.tag && now - s.when < 1200)) { s.undo.push(deck.text); if (s.undo.length > 200) s.undo.shift(); }
    s.redo = [];
    s.tag = tag;
    s.when = now;
    deck.edit(text);
  };
  const undo = () => { const s = steps(); const was = s.undo.pop(); if (was === undefined) return; s.redo.push(deck.text); s.tag = ''; setDraft(null); deck.edit(was); };
  const redo = () => { const s = steps(); const next = s.redo.pop(); if (next === undefined) return; s.undo.push(deck.text); s.tag = ''; setDraft(null); deck.edit(next); };
  // What the bar's Undo and Redo can do, read after each drawing, as the steps are kept outside it.
  const [can, setCan] = useState({ undo: false, redo: false });
  useEffect(() => {
    const now = { undo: path !== null && steps().undo.length > 0, redo: path !== null && steps().redo.length > 0 };
    setCan((was) => (was.undo === now.undo && was.redo === now.redo ? was : now));
  });
  const undoRef = useRef(undo); undoRef.current = undo;
  const redoRef = useRef(redo); redoRef.current = redo;
  useEffect(() => onCommand('undo', () => undoRef.current()), []);
  useEffect(() => onCommand('redo', () => redoRef.current()), []);
  // Print or save as PDF (File menu, Ctrl+P): every slide not skipped, one to a landscape page, as Play shows it.
  // Save to PDFs (File menu) lays the same pages out and keeps them in the PDF app instead of printing them.
  const [printing, setPrinting] = useState<false | 'print' | 'pdf' | 'email'>(false);
  useEffect(() => onCommand('print', () => setPrinting('print')), []);
  useEffect(() => onCommand('save-pdf', () => setPrinting('pdf')), []);
  useEffect(() => onCommand('email-pdf', () => setPrinting('email')), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p' && document.querySelector('.slides-page')) { e.preventDefault(); setPrinting('print'); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!printing) return undefined;
    // Pictures are read from the deck's folder: a moment for them to come in before the print dialog.
    const t = window.setTimeout(() => {
      if (printing !== 'print') { void saveToPdfs(deck.page?.title ?? 'Deck', undefined, printing === 'email').finally(() => setPrinting(false)); return; }
      window.print(); setPrinting(false);
    }, 600);
    return () => window.clearTimeout(t);
  }, [printing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Find and replace across the deck (Ctrl+F).
  const [finding, setFinding] = useState(false);

  const change = (patch: Partial<Slide>, tag = '') => {
    const next = { ...current, ...patch };
    setDraft(next);
    save(slides.map((s, i) => (i === at ? next : s)), tag);
  };
  // The box picked on this slide, and the one whose words are being typed; a new slide picks none.
  const [boxAt, setBoxAt] = useState<{ slide: number; i: number | null; editing: number | null; /** More boxes picked with Shift+click. */ also?: number[] }>({ slide: -1, i: null, editing: null });
  const pickedBox = boxAt.slide === at && boxAt.i !== null && boxAt.i < current.boxes.length ? boxAt.i : null;
  const boxGroup = pickedBox === null ? [] : [pickedBox, ...(boxAt.also ?? []).filter((j, k, all) => j !== pickedBox && j < current.boxes.length && all.indexOf(j) === k)];
  const toggleBox = (i: number) => setBoxAt((b) => {
    if (b.slide !== at || b.i === null) return { slide: at, i, editing: null };
    const also = b.also ?? [];
    if (i === b.i) return also.length ? { slide: at, i: also[also.length - 1]!, editing: null, also: also.slice(0, -1) } : { slide: at, i: null, editing: null };
    return { slide: at, i: b.i, editing: null, also: also.includes(i) ? also.filter((j) => j !== i) : [...also, i] };
  });
  const lineUp = (how: AlignHow) => setBoxes(alignBoxes(current.boxes, boxGroup, how));
  const spaceOut = (across: boolean) => setBoxes(distributeBoxes(current.boxes, boxGroup, across));
  const editingBox = boxAt.slide === at && boxAt.editing !== null && boxAt.editing < current.boxes.length ? boxAt.editing : null;
  const pickBox = (i: number | null) => setBoxAt((b) => ({ slide: at, i, editing: b.slide === at && b.editing === i ? b.editing : null }));
  const editBox = (i: number | null) => setBoxAt({ slide: at, i: i ?? pickedBox, editing: i });
  const setBoxes = (boxes: Box[], tag = '') => change({ boxes }, tag);
  const addBox = (kind: BoxKind) => {
    const next = [...current.boxes, { ...NEW_BOX[kind] }];
    setBoxes(next);
    setBoxAt({ slide: at, i: next.length - 1, editing: kind === 'text' ? next.length - 1 : null });
  };
  const [chartEditing, setChartEditing] = useState<number | null>(null);
  // The table being pasted into (Table › Paste cells…), and the cell last typed in, for adding rows and columns there.
  const [tablePasting, setTablePasting] = useState<number | null>(null);
  const [tableCell, setTableCell] = useState<{ r: number; c: number } | null>(null);
  const changeBox = (patch: Partial<Box>) => { if (pickedBox === null) return; setBoxes(current.boxes.map((b, j) => (j === pickedBox ? { ...b, ...patch } : b))); };
  const changeBoxTo = (box: Box) => setBoxes(current.boxes.map((b, j) => (j === pickedBox ? box : b)));
  const orderBox = (by: 1 | -1) => {
    if (pickedBox === null) return;
    const to = pickedBox + by;
    if (to < 0 || to >= current.boxes.length) return;
    const next = [...current.boxes];
    [next[pickedBox], next[to]] = [next[to]!, next[pickedBox]!];
    setBoxes(next);
    setBoxAt({ slide: at, i: to, editing: null });
  };
  const setTheme = (patch: Partial<DeckTheme>) => {
    const next = { ...deckTheme, ...patch };
    if (patch.accent === undefined && 'accent' in patch) delete next.accent;
    save(slides, '', next);
  };
  const insertAt = (i: number, slide: Slide) => { save([...slides.slice(0, i), slide, ...slides.slice(i)]); setAt(i); };
  const insert = (slide: Slide) => insertAt(at + 1, slide);
  const duplicate = (i = at) => insertAt(i + 1, { ...slides[i]! });
  const remove = (i = at) => { if (slides.length > 1) { save(slides.filter((_, j) => j !== i)); setAt(Math.max(0, Math.min(at > i ? at - 1 : at, slides.length - 2))); } };
  const moveTo = (from: number, to: number) => {
    const next = moveSlide(slides, from, to);
    if (writeDeck(next, deckTheme) === deck.text) return;
    save(next);
    setAt(movedTo(from, to));
  };
  // A picture added to the slide: kept beside the deck, in `<deck> files/`, and written into the slide as an image line.
  const picker = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [pictureProblem, setPictureProblem] = useState<string | null>(null);
  const canPicture = !!window.mobius.slides?.attach;
  // Where the picture being chosen goes. Only a chosen file uses it: one pasted or dropped after the file dialog was
  // closed with nothing chosen goes on the slide as always.
  const placing = useRef<PicturePlace>('on');
  const choosePicture = (place: PicturePlace) => { placing.current = place; picker.current?.click(); };
  const addPicture = async (file: File | undefined, place: PicturePlace = 'on') => {
    const attach = window.mobius.slides?.attach;
    if (!file || !path || !attach) return;
    setPictureProblem(null);
    if (!file.type.startsWith('image/')) { setPictureProblem(`${file.name} is not a picture.`); return; }
    if (file.size > MOST_ADDED) { setPictureProblem(`${file.name} is too big to add (20 MB at most).`); return; }
    setAdding(true);
    try {
      const data = await dataUrl(file);
      const got = await attach(path, file.name || 'Pasted.png', data);
      if (!('ref' in got)) setPictureProblem(`${file.name} could not be added: ${got.message}.`);
      else if (place === 'behind') change({ background: got.ref });
      else if (place === 'replace' || !current.picture) change({ picture: got.ref });
      else {
        const next = [...current.boxes, { ...NEW_BOX.picture, src: got.ref }];
        setBoxes(next);
        setBoxAt({ slide: at, i: next.length - 1, editing: null });
      }
    } catch { setPictureProblem(`${file.name} could not be read.`); }
    finally { setAdding(false); }
  };
  // A clip added to the slide: kept beside the deck like a picture, in a Video box (or replacing the one in a box).
  const videoPicker = useRef<HTMLInputElement>(null);
  const videoFor = useRef<number | null>(null);
  const [addingVideo, setAddingVideo] = useState(false);
  const addVideo = async (file: File | undefined) => {
    const attach = window.mobius.slides?.attach;
    const into = videoFor.current;
    videoFor.current = null;
    if (!file || !path || !attach) return;
    setPictureProblem(null);
    if (!VIDEO_TYPES.includes(file.type) && !/\.(mp4|m4v|webm|mov)$/i.test(file.name)) { setPictureProblem(`${file.name} is not a video Slides can play (MP4, WebM or QuickTime).`); return; }
    if (file.size > MOST_ADDED) { setPictureProblem(`${file.name} is too big to add (20 MB at most).`); return; }
    setAddingVideo(true);
    try {
      const data = await dataUrl(file);
      const got = await attach(path, file.name || 'Clip.mp4', data);
      if (!('ref' in got)) { setPictureProblem(`${file.name} could not be added: ${got.message}.`); return; }
      if (into !== null && current.boxes[into]?.kind === 'video') { setBoxes(current.boxes.map((b, j) => (j === into ? { ...b, src: got.ref } : b))); return; }
      const next = [...current.boxes, { ...NEW_BOX.video, src: got.ref }];
      setBoxes(next);
      setBoxAt({ slide: at, i: next.length - 1, editing: null });
    } catch { setPictureProblem(`${file.name} could not be read.`); }
    finally { setAddingVideo(false); }
  };
  const MOST_BULLETS = 7;
  /** Pictures and films from another app ("Use in…"), each as big as it can be on a slide of its own after the one shown, or on that one while it is empty. */
  const takePictures = async (files: readonly File[]) => {
    const attach = window.mobius.slides?.attach;
    if (!path || !attach) return;
    setPictureProblem(null);
    setAdding(true);
    const made: Slide[] = [];
    try {
      for (const file of files) {
        const data = await dataUrl(file), got = await attach(path, file.name, data);
        if (!('ref' in got)) { setPictureProblem(`${file.name} could not be added: ${got.message}.`); continue; }
        const film = file.type.startsWith('video/'), img = new Image();
        if (!film) { img.src = data; await img.decode().catch(() => undefined); }
        made.push({ ...blankSlide(), style: current.style, boxes: [film ? boxFor('video', got.ref, (await aboutClip(file)).ratio) : boxFor('picture', got.ref, img.naturalWidth / img.naturalHeight || 1)] });
      }
    } catch { setPictureProblem('It could not be read.'); }
    finally { setAdding(false); }
    if (made.length) takenIn.current(made);
  };
  const takenIn = useRef((_: Slide[]) => undefined as void);
  takenIn.current = (made) => {
    const empty = writeSlide({ ...current, style: 'light' }) === writeSlide(blankSlide());
    save([...slides.slice(0, empty ? at : at + 1), ...made, ...slides.slice(at + 1)]);
    setAt(empty ? at : at + 1);
  };
  useHanded('slides', path, true, ({ files, lines, title, tables = [] }) => {
    if (files.length) void takePictures(files);
    // As many to a slide as can be read on one.
    // A note nobody has named yet gives no title: the slide shows where one goes instead.
    const name = title === 'Untitled' ? '' : title;
    const made: Slide[] = [];
    for (let i = 0; i < lines.length; i += MOST_BULLETS) made.push({ ...blankSlide(), style: current.style, title: name, bullets: lines.slice(i, i + MOST_BULLETS) });
    // A slide each, as tall as its rows ask for.
    for (const t of tables) made.push({ ...blankSlide(), style: current.style, title: name, boxes: [tableBox({ header: t.header, rows: t.rows.map((r) => [...r]) })] });
    if (made.length) takenIn.current(made);
  });
  // The deck may have changed while the person was picking (Mobius at work on it), so it is added by what is here then.
  const addNow = useRef(addPicture); addNow.current = addPicture;
  const pictureFrom = (what: string, place: PicturePlace): MenuEntry[] => [
    { label: `${what} from this computer…`, disabled: adding, run: () => choosePicture(place) },
    { label: `${what} from Mobius…`, disabled: adding, run: () => { void pickFromMobius({ accept: 'picture', most: MOST_ADDED }).then(([file]) => { if (file) void addNow.current(file, place); }); } },
  ];
  const pictureIn = (list: DataTransferItemList | FileList | null | undefined) => {
    const files = list instanceof FileList ? [...list] : [...(list ?? [])].filter((i) => i.kind === 'file').map((i) => i.getAsFile()).filter((f): f is File => !!f);
    return files.find((f) => f.type.startsWith('image/'));
  };
  const toggleSkip = (i = at) => { if (i === at) change({ skip: !current.skip }); else save(slides.map((s, j) => (j === i ? { ...s, skip: !s.skip } : s))); };
  // A deck with nothing on its one slide yet takes the title straight away.
  const nothingYet = slides.length === 1 && layoutOf(current) === 'blank' && !current.picture && current.boxes.length === 0;
  useEffect(() => { if (path && deck.page && nothingYet) titleRef.current?.focus(); }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickLayout = (l: Layout) => { insert(l.make()); window.setTimeout(() => titleRef.current?.focus(), 0); };
  const themeEntries: MenuEntry[] = [
    ...PALETTES.map((p) => ({ label: PALETTE_NAMES[p], checked: deckTheme.palette === p, run: () => setTheme({ palette: p }) })),
    ...SLIDE_FONTS.map((f, i) => ({ label: `${FONT_NAMES[f]} headings`, checked: deckTheme.heading === f, separated: i === 0, run: () => setTheme({ heading: f }) })),
    ...SLIDE_FONTS.map((f, i) => ({ label: `${FONT_NAMES[f]} body`, checked: deckTheme.body === f, separated: i === 0, run: () => setTheme({ body: f }) })),
  ];
  const layoutEntries: MenuEntry[] = LAYOUTS.map((l) => ({ label: l.name, icon: <span className="slides-layout-icon" aria-hidden="true"><SlideFace slide={l.show()} /></span>, run: () => pickLayout(l) }));

  // What the agent's last turn changed, dashed in the navigator until kept or discarded.
  const [changed, setChanged] = useState<Set<number>>(new Set());
  const [kept, setKept] = useState(false);
  useEffect(() => {
    let live = true;
    const check = async () => {
      if (!review) { setKept(false); return; }
      const last = await window.mobius.changes?.lastTurn(review.conversation).catch(() => null);
      const id = last && 'checkpoint' in last ? turnId(review.conversation, last.checkpoint) : null;
      if (live) setKept(id !== null && keptTurns('slides').includes(id));
    };
    void check();
    window.addEventListener(KEPT_EVENT, check);
    return () => { live = false; window.removeEventListener(KEPT_EVENT, check); };
    // Checked again when the page changes: a new turn's change is not kept yet.
  }, [review?.conversation, path, deck.page?.base]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!review || kept || !path) { setChanged(new Set()); return; }
    let live = true;
    const stop = readBefore(review.conversation, `slides/${path}`, (text) => {
      void readAfter(review.conversation, `slides/${path}`).then((after) => {
        if (!live) return;
        const now = changedSlides(text === null ? [] : parseDeck(text), slides);
        // Slides edited since the turn ended are the person's own.
        const own = after === null ? new Set<number>() : changedSlides(parseDeck(after), slides);
        setChanged(new Set([...now].filter((i) => !own.has(i))));
      });
    });
    return () => { live = false; stop(); };
  }, [review?.conversation, kept, path, deck.text]); // eslint-disable-line react-hooks/exhaustive-deps
  const keepAll = async () => {
    if (!review) return;
    const id = await turnShown(review.conversation, 'slides');
    if (id) keepTurn(id, 'slides');
    setKept(true);
  };
  const discardAll = async () => {
    if (!review || !path) return;
    const file = `slides/${path}`;
    const after = await readAfter(review.conversation, file);
    if (after !== null && after !== deck.text) {
      // Edited since: only Mobius's slides go back.
      const was = await window.mobius.changes.before(review.conversation, file).catch(() => null);
      if (!was || !was.ok) { setPictureProblem('This deck could not be put back. Try once more.'); return; }
      if (was.text === null) { setPictureProblem('You changed this deck after Mobius made it, so it stays.'); return; }
      const { items, stays } = listBack(parseDeck(was.text), parseDeck(after), slides, writeSlide);
      const same = JSON.stringify(parseTheme(after)) === JSON.stringify(deckTheme);
      save(items.length ? items : [blankSlide()], '', same ? parseTheme(was.text) : deckTheme);
      if (stays) setPictureProblem(stays === 1 ? 'One slide Mobius changed stays, because you edited it since.' : `${stays} slides Mobius changed stay, because you edited them since.`);
      return;
    }
    const result = await window.mobius.changes.undoFile(review.conversation, file).catch(() => null);
    if (!result || !result.ok) { setPictureProblem(result ? result.error : 'This deck could not be put back. Try once more.'); return; }
    setChanged(new Set());
  };

  // What Mobius just wrote comes in: the changed slides one after another at the left, and the parts of the slide in view.
  const canvasRef = useRef<HTMLDivElement>(null);
  const news = deck.news;
  useLayoutEffect(() => {
    const face = canvasRef.current?.querySelector('.slide-face');
    if (!news || news.path !== path || !face) return;
    const was = news.before === null ? [] : parseDeck(news.before);
    const came = changedSlides(was, slides);
    arrive([...came].flatMap((i) => [...navRef.current?.querySelectorAll(`[data-i="${i}"]`) ?? []]), 'card');
    if (!came.has(at)) return;
    const part = newOnSlide(slideBefore(was, slides, at), slides[at]!);
    const field = face.querySelector('.slide-bullets-field');
    const lines = [...field?.querySelectorAll('.slide-bullets > li') ?? []];
    const one = (is: boolean, of: string) => (is ? [...face.querySelectorAll(`:scope > ${of}`)] : []);
    const bullets = part.bullets.flatMap((i) => lines[i] ?? []);
    const parts = [...one(part.picture, '.slide-picture'), ...one(part.kicker, '.slide-kicker'), ...one(part.title, '.slide-title'), ...bullets,
      ...one(part.text, '.slide-text-edit'), ...part.boxes.flatMap((i) => face.querySelectorAll('.slide-boxes > .slide-box')[i] ?? [])];
    arrive(parts, 'card');
    if (field && bullets.length) {
      // The field's own words are one block over the list; while the lines come in, the list shows its words instead.
      const time = { duration: parts.length * arriveGap(parts.length) + GROW_MS };
      field.querySelector('.slide-bullets-edit')?.animate([{ color: 'transparent' }, { color: 'transparent' }], time);
      const ink = getComputedStyle(field).color;
      for (const words of field.querySelectorAll('.slide-bullets > li > span')) words.animate([{ color: ink }, { color: ink }], time);
    }
  }, [news]); // eslint-disable-line react-hooks/exhaustive-deps

  // The picked thumbnail stays in view as the selection moves.
  useEffect(() => { navRef.current?.querySelector<HTMLElement>(`[data-i="${at}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [at]);
  const focusThumb = (i: number) => window.setTimeout(() => navRef.current?.querySelector<HTMLElement>(`[data-i="${i}"]`)?.focus(), 0);

  const onNavKey = (e: ReactKeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp' || (strip && (k === 'ArrowRight' || k === 'ArrowLeft'))) {
      e.preventDefault();
      const by = k === 'ArrowDown' || k === 'ArrowRight' ? 1 : -1;
      if (e.altKey) { const to = at + by; if (to >= 0 && to < slides.length) { moveTo(at, by > 0 ? at + 2 : at - 1); focusThumb(to); } return; }
      const to = Math.max(0, Math.min(slides.length - 1, at + by));
      setAt(to); focusThumb(to);
    } else if (k === 'Home' || k === 'End') { e.preventDefault(); const to = k === 'Home' ? 0 : slides.length - 1; setAt(to); focusThumb(to); }
    else if ((k === 'Delete' || k === 'Backspace') && slides.length > 1) { e.preventDefault(); remove(); focusThumb(Math.max(0, at - 1)); }
    else if (mod && k.toLowerCase() === 'd') { e.preventDefault(); duplicate(); focusThumb(at + 1); }
    else if (k === 'Enter' && !mod) { e.preventDefault(); titleRef.current?.focus(); }
  };
  // Ctrl+Enter plays from the picked slide wherever focus is, unless it is typing somewhere else (the composer sends with it).
  const atRef = useRef(at); atRef.current = at;
  const pageRef = useRef<HTMLElement>(null);
  const playingRef = useRef(false); playingRef.current = playing !== null;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.defaultPrevented || playingRef.current) return;
      // Undo with nothing focused (after a control that removed itself, such as the picture's Remove) still undoes here.
      const k = e.key.toLowerCase();
      if ((k === 'z' || k === 'y') && (e.target === document.body || e.target === document.documentElement)) {
        e.preventDefault();
        if (k === 'y' || e.shiftKey) redoRef.current(); else undoRef.current();
        return;
      }
      if (e.key !== 'Enter') return;
      const inPage = e.target instanceof Node && !!pageRef.current?.contains(e.target);
      if (!inPage && (typing(e.target) || document.querySelector('[role="dialog"][aria-modal="true"]'))) return;
      e.preventDefault();
      setPlaying(atRef.current);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  // A picture pasted with nothing to type in at hand goes on the slide too, without clicking the slide first.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      const t = e.target;
      if (e.defaultPrevented || playingRef.current || !pageRef.current || typing(t)) return;
      // In the page, or on what the page stands in: another place's own field or list is left alone.
      if (!(t instanceof Node) || !(pageRef.current.contains(t) || t.contains(pageRef.current))) return;
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (!f) return;
      e.preventDefault();
      void addNow.current(f);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, []);
  useEffect(() => onFindKey(() => pageRef.current, () => setFinding(true)), []);
  const onPageKey = (e: ReactKeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (typing(e.target)) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
  };

  const dragOver = (e: ReactDragEvent<HTMLElement>, i: number) => {
    if (dragFrom === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const r = e.currentTarget.getBoundingClientRect();
    setDropAt(strip ? dropIndex(i, e.clientX, r.left, r.width) : dropIndex(i, e.clientY, r.top, r.height));
  };
  const endDrag = () => { setDragFrom(null); setDropAt(null); };

  // With no deck open, or All decks chosen at the left, the page is the decks themselves.
  if (!deck.page || (one && showingDecks)) {
    const starts: Start[] = DECK_STARTS.map((s) => ({ id: s.id, name: s.name, run: () => void startPage(deck, s, SLIDES_WORDS.defaultGroup ?? 'Presentations'),
      preview: <DeckStart content={s.content} /> }));
    const startNew = () => newItemIn(deck, null, SLIDES_WORDS.defaultGroup);
    const made = deck.notebooks.some((n) => n.pages.length);
    // The list stays on the left with its New row, as every app's does when nothing is open.
    return (
      <PanelLayout app="slides" panels={deck.page ? slidesPanels.filter((p) => !NOTES_PANEL.includes(p)) : listPanels}>
        <section className="slides-page empty" data-wall={made || undefined} aria-label="Deck">
          {made ? <WorkWall notes={deck} app="slides" item="deck" items="decks" onNew={startNew} onOpen={(d) => { setDecksAt(null); void deck.open(d.path, d.title); }} starts={starts} cover={(d) => <DeckCover path={d.path} modified={d.modified} way={d.way} />} />
            : <EmptyState app="slides" label="No deck open" title="No decks yet" line="Start a new one." action={{ label: 'New deck', run: startNew }} starts={starts} />}
        </section>
      </PanelLayout>
    );
  }
  const proposing = review && !kept && changed.size > 0;
  const from = { title: deck.page.title, ...(path ? { path: `slides/${path}` } : {}) };
  const menuFor = (i: number): ContextMenuItem[] => [
    { label: 'New slide', run: () => insertAt(i + 1, LAYOUTS[1]!.make()) },
    { action: 'duplicate', keys: 'Ctrl+D', run: () => duplicate(i) },
    { label: 'Move up', keys: 'Alt+↑', disabled: i === 0, run: () => moveTo(i, i - 1), separated: true },
    { label: 'Move down', keys: 'Alt+↓', disabled: i === slides.length - 1, run: () => moveTo(i, i + 2) },
    { label: slides[i]?.skip ? "Don't skip slide" : 'Skip slide', run: () => toggleSkip(i) },
    { label: 'Play from here', keys: 'Ctrl+Enter', run: () => setPlaying(i) },
    outEntry(slides[i] ? slideParcel(slides[i], from) : null),
    { action: 'delete', label: 'Delete slide', keys: 'Delete', danger: true, disabled: slides.length <= 1, run: () => remove(i), separated: true },
  ];
  // The presenter notes sit in the bottom detail area under the slide, as in Keynote; the panel draws what is here.
  notesView.current = <textarea key={`notes ${key}`} className="slides-notes" aria-label="Presenter notes" value={current.notes} placeholder={strip ? 'What you’ll say' : 'What to say on this slide'} rows={strip ? 1 : undefined} onChange={(e) => change({ notes: e.target.value }, 'notes')} />;

  // The picked box's tools in the one-row bar (SlidesBar.tsx).
  const pickedTools: BoxTools | null = one && pickedBox !== null && current.boxes[pickedBox] ? (() => {
    const b = current.boxes[pickedBox]!;
    const color = b.kind === 'text' ? b.color : b.fill;
    const resize = (by: number) => () => changeBox({ size: Math.min(12, Math.max(0.3, Math.round((b.size ?? 1) * by * 100) / 100)) });
    const alone = boxGroup.length <= 1;
    const own = (): MenuEntry[] => {
      if (b.kind === 'table' && b.table) {
        const t = b.table;
        const cell = tableCell && tableCell.r < t.rows.length && tableCell.c < (t.rows[0]?.length ?? 0) ? tableCell : { r: t.rows.length - 1, c: (t.rows[0]?.length ?? 1) - 1 };
        const reshape = (how: Parameters<typeof reshapeTable>[1]) => () => changeBox({ table: reshapeTable(t, how) });
        const full = t.rows.length >= MAX_TABLE_ROWS, wide = (t.rows[0]?.length ?? 0) >= MAX_TABLE_COLS;
        return [
          { label: 'Row above', disabled: full, run: reshape({ add: 'row', at: cell.r }) }, { label: 'Row below', disabled: full, run: reshape({ add: 'row', at: cell.r + 1 }) },
          { label: 'Column before', disabled: wide, run: reshape({ add: 'column', at: cell.c }) }, { label: 'Column after', disabled: wide, run: reshape({ add: 'column', at: cell.c + 1 }) },
          { label: 'Header row', separated: true, checked: t.header, run: () => changeBox({ table: { ...t, header: !t.header } }) },
          { label: 'Edit cells', keys: 'Enter', run: () => editBox(pickedBox) }, { label: 'Paste cells…', run: () => setTablePasting(pickedBox) },
          outEntry(boxParcel(b, from)),
          { label: 'Delete row', separated: true, disabled: t.rows.length <= 1, run: reshape({ remove: 'row', at: cell.r }) }, { label: 'Delete column', disabled: (t.rows[0]?.length ?? 0) <= 1, run: reshape({ remove: 'column', at: cell.c }) },
        ];
      }
      if (b.kind === 'chart' && b.chart) return [
        ...CHART_TYPES.map((t) => ({ label: CHART_NAMES[t], checked: b.chart!.type === t, run: () => changeBox({ chart: { ...b.chart!, type: t } }) })),
        { label: 'Edit data…', separated: true, run: () => setChartEditing(pickedBox) }, { ...outEntry(boxParcel(b, from)), separated: false },
      ];
      if (b.kind === 'video') return [
        { label: 'Start on its own', checked: !!b.autoplay, run: () => changeBox(b.autoplay ? { autoplay: undefined } : { autoplay: true }) },
        { label: 'Loop', checked: !!b.loop, run: () => changeBox(b.loop ? { loop: undefined } : { loop: true }) },
        { label: 'Replace video…', separated: true, disabled: addingVideo, run: () => { videoFor.current = pickedBox; videoPicker.current?.click(); } },
      ];
      if (b.kind === 'picture') return [
        { label: 'Crop', keys: 'Enter', checked: editingBox === pickedBox, run: () => editBox(editingBox === pickedBox ? null : pickedBox) },
        ...(b.crop ? [{ label: 'Show all of it', run: () => { editBox(null); changeBoxTo(uncropped(b)); } }] : []),
      ];
      return b.kind === 'line' ? [{ label: 'Turn the other way', run: () => changeBox({ flip: !b.flip }) }] : [];
    };
    return {
      kind: b.kind, own: own(),
      colors: b.kind === 'chart' || b.kind === 'video' || b.kind === 'picture' ? null : {
        label: b.kind === 'text' ? 'Text color' : b.kind === 'line' ? 'Line color' : b.kind === 'table' ? 'Header color' : 'Fill', value: color, choices: BOX_COLOURS,
        pick: (value) => { if (value !== undefined) { changeBox(b.kind === 'text' ? { color: value } : { fill: value }); return; } const { fill: _f, color: _c, ...rest } = b; setBoxes(current.boxes.map((x, j) => (j === pickedBox ? rest : x))); },
      },
      words: b.kind === 'line' || b.kind === 'chart' || b.kind === 'video' || b.kind === 'picture' ? null
        : { smaller: (b.size ?? 1) <= 0.3 ? null : resize(1 / 1.25), bigger: (b.size ?? 1) >= 12 ? null : resize(1.25), edit: b.kind === 'table' ? null : () => editBox(pickedBox) },
      arrange: [
        { label: 'Bring forward', disabled: !alone || pickedBox >= current.boxes.length - 1, run: () => orderBox(1) }, { label: 'Send backward', disabled: !alone || pickedBox === 0, run: () => orderBox(-1) },
        ...ALIGNS.map((a, i) => ({ label: a.name, separated: i === 0, run: () => lineUp(a.id) })),
        { label: 'Distribute across', separated: true, detail: 'Three or more boxes', disabled: boxGroup.length < 3, run: () => spaceOut(true) }, { label: 'Distribute down', detail: 'Three or more boxes', disabled: boxGroup.length < 3, run: () => spaceOut(false) },
      ],
      remove: () => { setBoxes(current.boxes.filter((_, j) => !boxGroup.includes(j))); pickBox(null); },
    };
  })() : null;
  const notices = <>
      {deck.status === 'conflict' && (
        <div className="note-conflict" role="alert">
          <span>This deck was changed somewhere else while you were editing it.</span>
          <button type="button" className="btn" onClick={() => void deck.resolve(false)}>Use that version</button>
          <button type="button" className="btn primary" onClick={() => void deck.resolve(true)}>Keep mine</button>
        </div>
      )}
      {pictureProblem && <p className="slides-problem" role="alert">{pictureProblem}<button type="button" className="slides-tool" onClick={() => setPictureProblem(null)}>OK</button></p>}
      {proposing && (
        <div className="note-review sheet-review" role="status">
          <span className="review-dot" aria-hidden="true" />
          <span className="note-review-text">{`Mobius ${changed.size === 1 ? 'changed one slide' : `changed ${changed.size} slides`}, ${one ? 'marked' : 'dashed'} in the navigator. Click one to look before keeping.`}{review && <WhyThis conversation={review.conversation} />}</span>
          <ReviewActions onKeep={keepAll} onDiscard={discardAll} keepTitle="Keep every slide Mobius changed" />
        </div>
      )}
  </>;
  const newSlides: MenuEntry[] = [{ label: 'New slide', run: () => insert({ ...blankSlide(), style: current.style }) }, ...layoutEntries.map((e, i) => ({ ...e, separated: i === 0 }))];
  const nav = (
    <nav ref={navRef} className="slides-nav" data-strip={strip || undefined} aria-label="Slides" onKeyDown={onNavKey} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt(null); }}>
      {slides.map((s, i) => (
        <button key={i} type="button" className="slides-thumb" data-i={i} tabIndex={i === at ? 0 : -1}
          aria-current={i === at ? 'true' : undefined}
          data-proposed={proposing && changed.has(i) ? true : undefined}
          data-dragging={dragFrom === i || undefined}
          data-skipped={s.skip || undefined}
          data-drop={dropAt === i ? 'before' : dropAt === i + 1 && i === slides.length - 1 ? 'after' : undefined}
          aria-label={`Slide ${i + 1}: ${s.title || 'Untitled'}${s.skip ? ' (skipped)' : ''}${proposing && changed.has(i) ? ' (proposed by Mobius)' : ''}`}
          draggable
          onDragStart={(e) => { setDragFrom(i); setAt(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i + 1)); }}
          onDragOver={(e) => dragOver(e, i)}
          onDrop={(e) => { e.preventDefault(); if (dragFrom !== null && dropAt !== null) moveTo(dragFrom, dropAt); endDrag(); }}
          onDragEnd={endDrag}
          onContextMenu={(e) => { e.preventDefault(); setAt(i); setMenu({ x: e.clientX, y: e.clientY, i }); }}
          onDoubleClick={() => titleRef.current?.focus()}
          onClick={() => setAt(i)}>
          <span className="slides-num">{i + 1}</span>
          <SlideFace slide={s} />
          {s.skip && <span className="slides-skipped" title="Skipped in Play" aria-hidden="true"><Icon d={ICON.skipped} /></span>}
        </button>
      ))}
      {strip && <Menu label="New slide" align="end" side="top" entries={newSlides} trigger={<button type="button" className="slides-strip-add" aria-label="New slide" title="Add a slide after this one"><Icon d={ICON.add} /></button>} />}
    </nav>
  );
  navView.current = nav;

  return (
    <DeckPath.Provider value={path}>
    <ThemeVars.Provider value={vars}>
      {printing && createPortal(
        <DeckPath.Provider value={path}><ThemeVars.Provider value={vars}><Playing.Provider value={false}>
          <div className="slides-print" role="presentation">
            {(slides.some((x) => !x.skip) ? slides.filter((x) => !x.skip) : slides).map((x, i) => <div key={i} className="slides-print-page"><SlideFace slide={x} /></div>)}
          </div>
        </Playing.Provider></ThemeVars.Provider></DeckPath.Provider>, document.body)}
    <section ref={pageRef} className="slides-page" aria-label={`Deck: ${deck.page.title}`} onKeyDown={onPageKey}>
      {!one && notices}
      {finding && (
        <FindReplaceDialog description="Words on every slide of this deck, in its boxes, tables and charts, and in the presenter notes." unit={['slide', 'slides']}
          search={(find, matchCase) => slides.flatMap((s, i) => { const count = countOnSlide(s, find, matchCase); return count ? [{ key: String(i), label: s.title.trim() || `Slide ${i + 1}`, where: `Slide ${i + 1}`, count }] : []; })}
          onReplace={(find, repl, matchCase) => { setDraft(null); save(replaceInSlides(slides, find, repl, matchCase)); setFinding(false); }}
          onShow={(key) => { setFinding(false); setAt(Number(key)); }}
          onClose={() => setFinding(false)} />
      )}
      <ToolbarUndoFrom canUndo={can.undo} canRedo={can.redo} />
      {one && <SlidesBar strip={strip} layouts={newSlides}
        boxes={(['text', 'rect', 'ellipse', 'line', 'chart', 'table'] as const).map((k) => ({ kind: k, label: BOX_NAMES[k], run: () => addBox(k) }))}
        picture={canPicture ? [...(current.picture ? pictureFrom('Replace picture', 'replace') : pictureFrom('Picture', 'on')), ...(current.picture ? [{ label: 'Remove the picture', run: () => change({ picture: '' }) }] : [])] : []}
        video={canPicture ? { label: 'Video…', disabled: addingVideo, run: () => { videoFor.current = null; videoPicker.current?.click(); } } : null}
        background={canPicture ? [...pictureFrom('Background', 'behind'), ...(current.background ? [{ label: 'Remove the background', run: () => change({ background: undefined }) }] : [])] : []}
        format={{ open: inspector.open && inspector.active === 'format', toggle: () => (inspector.open && inspector.active === 'format' ? inspector.setOpen(false) : inspector.show('format')) }}
        box={pickedTools} onPlay={() => setPlaying(at)}
        name={[{ label: 'Play from the start', run: () => setPlaying(0) }, ...(strip ? [{ label: 'Decks as pictures', run: () => setDecksAt(path) }] : [])]} share={share}
        tools={[
          { label: 'Slide', entries: [...menuFor(at).filter((m) => m.label !== 'New slide').map((m): MenuEntry => ({ label: m.label ?? 'Duplicate slide', disabled: m.disabled ?? false, run: m.run, ...(m.keys ? { keys: m.keys } : {}) })),
            ...SLIDE_STYLES.map((st) => ({ label: `${STYLE_NAMES[st]} style`, checked: current.style === st, run: () => change({ style: st }) })),
            { label: `${STYLE_NAMES[current.style]} style on every slide`, disabled: slides.every((x) => x.style === current.style), run: () => save(slides.map((x) => ({ ...x, style: current.style }))) },
            { label: 'Bullets one at a time', checked: Boolean(current.build), disabled: current.bullets.length === 0 && !current.build, run: () => change({ build: !current.build }) }] },
          { label: 'Transition', entries: TRANSITIONS.map((tr) => ({ label: `${TRANSITION_NAMES[tr]} transition`, checked: current.transition === tr, run: () => change({ transition: tr }) })) },
          { label: 'Theme', entries: themeEntries.map((e, i) => (i < PALETTES.length ? { ...e, label: `${e.label} palette` } : e)) },
          ...(onTool ? [{ label: 'With Mobius', entries: TOOLS.map((t) => ({ label: t.label, disabled: busy, run: () => onTool(t.id, at) })) }] : []),
        ]} />}
      {!one && <>
      <SlideTabs />
      <PictureTab when={!!current.picture} />
      <BoxTab kind={pickedBox !== null ? current.boxes[pickedBox]!.kind : null} />
      {/* Home: making, copying and taking out slides, and Play. */}
      <ToolbarControls label="Decks">
        {barText('Decks', 'Show your decks, to open another one', () => setShowDecks((n) => n + 1))}
      </ToolbarControls>
      <ToolbarControls label="Slides">
        <button type="button" className="strip-btn bar-tool-btn" aria-label="Add slide" title="Add slide" onClick={() => insert({ ...blankSlide(), style: current.style })}><Icon d={ICON.add} /><span>Slide</span></button>
        <ToolbarItem priority="keep" menu={layoutEntries}>
          <Menu label="Slide layouts" entries={layoutEntries}
            trigger={<button type="button" className="strip-btn slides-more" aria-label="Choose a layout" title="Add a slide from a layout"><Icon d={ICON.chevron} /></button>} />
        </ToolbarItem>
        <button type="button" className="strip-btn" aria-label="Duplicate slide" title="Duplicate slide (Ctrl+D)" aria-keyshortcuts="Control+D" onClick={() => duplicate()}><Icon d={ICON.duplicate} /></button>
        <button type="button" className="strip-btn" aria-label="Delete slide" title="Delete slide (Delete)" aria-keyshortcuts="Delete" disabled={slides.length <= 1} onClick={() => remove()}><Icon d={ICON.trash} /></button>
        <ToolbarItem priority="low">{barText('Skip', current.skip ? 'This slide is skipped in Play' : 'Leave this slide out of Play', () => toggleSkip(), { pressed: current.skip })}</ToolbarItem>
      </ToolbarControls>
      {onTool && (
        <ToolbarControls label="Mobius">
          <ToolbarItem priority="low" menu={TOOLS.map((t) => ({ label: t.label, disabled: busy, run: () => onTool(t.id, at) }))}>
            <Menu label="With Mobius" entries={TOOLS.map((t) => ({ label: t.label, disabled: busy, run: () => onTool(t.id, at) }))}
              trigger={<button type="button" className="strip-btn bar-text-btn" title="Things Mobius can do with this deck">With Mobius…</button>} />
          </ToolbarItem>
        </ToolbarControls>
      )}
      <ToolbarControls label="Play">
        <ToolbarItem priority="keep" menu={[{ label: 'Play', run: () => setPlaying(at) }]}>
          <button type="button" className="slides-play-btn" title="Play (Ctrl+Enter)" aria-keyshortcuts="Control+Enter" onClick={() => setPlaying(at)}><Icon d={ICON.play} /><span>Play</span></button>
        </ToolbarItem>
      </ToolbarControls>
      {/* Insert: a picture, and a slide from each layout. */}
      {canPicture && (
        <ToolbarControls label="Picture" tab="insert">
          <Menu label="Picture" entries={pictureFrom('Picture', 'on')} trigger={barText(adding ? 'Adding…' : 'Picture…', 'Put a picture on this slide', () => undefined, { disabled: adding })} />
          <ToolbarItem><Menu label="Background picture" entries={pictureFrom('Background', 'behind')} trigger={barText('Background picture…', 'Put a picture behind this whole slide', () => undefined, { disabled: adding })} /></ToolbarItem>
          {current.background && <ToolbarItem>{barText('Remove background', 'Take the picture from behind this slide', () => change({ background: undefined }), { danger: true })}</ToolbarItem>}
        </ToolbarControls>
      )}
      <ToolbarControls label="Boxes" tab="insert">
        {(['text', 'rect', 'ellipse', 'line', 'chart', 'table'] as const).map((k) => <ToolbarItem key={k}>{barText(BOX_NAMES[k], `Put a ${BOX_NAMES[k].toLowerCase()} on this slide`, () => addBox(k))}</ToolbarItem>)}
        {canPicture && <ToolbarItem>{barText('Video', 'Put a clip on this slide (MP4, WebM or QuickTime, up to 20 MB)', () => { videoFor.current = null; videoPicker.current?.click(); }, { disabled: addingVideo })}</ToolbarItem>}
      </ToolbarControls>
      <ToolbarControls label="Layouts" tab="insert">
        {LAYOUTS.map((l) => <ToolbarItem key={l.id}>{barText(l.name, `Add a ${l.name} slide after this one`, () => pickLayout(l))}</ToolbarItem>)}
      </ToolbarControls>
      {/* Design: the deck's theme, the slide's style, the same for every slide, and how it comes in. */}
      <ToolbarControls label="Theme" tab="design">
        <ToolbarItem priority="keep" menu={themeEntries}>
          <Menu label="Theme" entries={themeEntries}
            trigger={<button type="button" className="strip-btn bar-text-btn" title="The deck's colors and fonts">Theme: {PALETTE_NAMES[deckTheme.palette]}</button>} />
        </ToolbarItem>
      </ToolbarControls>
      <ToolbarControls label="Style" tab="design">
        {SLIDE_STYLES.map((st) => <ToolbarItem key={st}>{barText(STYLE_NAMES[st], `The ${STYLE_NAMES[st]} style for this slide`, () => change({ style: st }), { pressed: current.style === st })}</ToolbarItem>)}
        <ToolbarItem priority="low">{barText('Use on every slide', `Give every slide the ${STYLE_NAMES[current.style]} style`, () => save(slides.map((x) => ({ ...x, style: current.style }))), { disabled: slides.every((x) => x.style === current.style) })}</ToolbarItem>
      </ToolbarControls>
      <ToolbarControls label="Transition" tab="design">
        {TRANSITIONS.map((tr) => <ToolbarItem key={tr}>{barText(TRANSITION_NAMES[tr], `${TRANSITION_NAMES[tr]} into this slide in Play`, () => change({ transition: tr }), { pressed: current.transition === tr })}</ToolbarItem>)}
      </ToolbarControls>
      <ToolbarControls label="Build" tab="design">
        {barText('Bullets one at a time', current.bullets.length ? 'In Play, bring this slide’s bullets in one at a time' : 'This slide has no bullets to bring in', () => change({ build: !current.build }), { pressed: Boolean(current.build), disabled: current.bullets.length === 0 && !current.build })}
      </ToolbarControls>
      {/* Play: from here or the start, and practice with Mobius. */}
      <ToolbarControls label="Present" tab="play">
        {barText('From this slide', 'Play from this slide (Ctrl+Enter)', () => setPlaying(at))}
        {barText('From the start', 'Play from slide 1', () => setPlaying(0))}
        <span className="slides-play-facts" aria-hidden="true">{slides.length === 1 ? '1 slide' : `${slides.length} slides`} · about {talkMinutes(slides)} min</span>
      </ToolbarControls>
      {onTool && (
        <ToolbarControls label="Practice" tab="play">
          {TOOLS.filter((t) => t.id === 'notes' || t.id === 'rehearse').map((t) => <ToolbarItem key={t.id}>{barText(t.label, `Ask Mobius: ${t.label.toLowerCase()}`, () => onTool(t.id, at), { disabled: busy })}</ToolbarItem>)}
        </ToolbarControls>
      )}
      {/* The Shape (or Text box) tab, while a box is picked: its colour, its words' size, its place in the stack. */}
      {pickedBox !== null && (() => {
        const alignEntries: MenuEntry[] = [
          ...ALIGNS.map((a) => ({ label: a.name, run: () => lineUp(a.id) })),
          { label: 'Distribute across', detail: 'Three or more boxes', disabled: boxGroup.length < 3, run: () => spaceOut(true) },
          { label: 'Distribute down', detail: 'Three or more boxes', disabled: boxGroup.length < 3, run: () => spaceOut(false) },
        ];
        const b = current.boxes[pickedBox]!;
        const colourOf = b.kind === 'text' ? b.color : b.fill;
        return (
          <>
            {b.kind === 'table' && b.table && (() => {
              const t = b.table;
              const cell = tableCell && tableCell.r < t.rows.length && tableCell.c < (t.rows[0]?.length ?? 0) ? tableCell : { r: t.rows.length - 1, c: (t.rows[0]?.length ?? 1) - 1 };
              const reshape = (how: Parameters<typeof reshapeTable>[1]) => changeBox({ table: reshapeTable(t, how) });
              const full = t.rows.length >= MAX_TABLE_ROWS, wide = (t.rows[0]?.length ?? 0) >= MAX_TABLE_COLS;
              return (
                <>
                  <ToolbarControls label="Rows and columns" tab="table">
                    {barText('Row above', `Add a row above row ${cell.r + 1}`, () => reshape({ add: 'row', at: cell.r }), { disabled: full })}
                    {barText('Row below', `Add a row below row ${cell.r + 1}`, () => reshape({ add: 'row', at: cell.r + 1 }), { disabled: full })}
                    {barText('Column before', `Add a column before column ${cell.c + 1}`, () => reshape({ add: 'column', at: cell.c }), { disabled: wide })}
                    {barText('Column after', `Add a column after column ${cell.c + 1}`, () => reshape({ add: 'column', at: cell.c + 1 }), { disabled: wide })}
                    <ToolbarItem priority="low">{barText('Delete row', `Take out row ${cell.r + 1}`, () => reshape({ remove: 'row', at: cell.r }), { disabled: t.rows.length <= 1, danger: true })}</ToolbarItem>
                    <ToolbarItem priority="low">{barText('Delete column', `Take out column ${cell.c + 1}`, () => reshape({ remove: 'column', at: cell.c }), { disabled: (t.rows[0]?.length ?? 0) <= 1, danger: true })}</ToolbarItem>
                  </ToolbarControls>
                  <ToolbarControls label="Table" tab="table">
                    {barText('Header row', 'The first row names the columns', () => changeBox({ table: { ...t, header: !t.header } }), { pressed: t.header })}
                    {barText('Edit cells', 'Type in the table (Enter)', () => editBox(pickedBox))}
                    {barText('Paste cells…', 'Paste cells from Sheets or Excel, or type them with commas', () => setTablePasting(pickedBox))}
                  </ToolbarControls>
                </>
              );
            })()}
            {b.kind === 'chart' && b.chart && (
              <ToolbarControls label="Chart type" tab="chart">
                {CHART_TYPES.map((t) => <Fragment key={t}>{barText(CHART_NAMES[t], `Show it as a ${CHART_NAMES[t].toLowerCase()} chart`, () => changeBox({ chart: { ...b.chart!, type: t } }), { pressed: b.chart!.type === t })}</Fragment>)}
                {barText('Edit data…', 'Type or paste the numbers', () => setChartEditing(pickedBox))}
              </ToolbarControls>
            )}
            {b.kind === 'video' && (
              <ToolbarControls label="Playback" tab="video">
                {barText('Start on its own', 'In Play, the clip starts when its slide comes up', () => changeBox(b.autoplay ? { autoplay: undefined } : { autoplay: true }), { pressed: !!b.autoplay })}
                {barText('Loop', 'In Play, the clip plays round until the slide changes', () => changeBox(b.loop ? { loop: undefined } : { loop: true }), { pressed: !!b.loop })}
                {barText('Replace video…', 'Put another clip in this box', () => { videoFor.current = pickedBox; videoPicker.current?.click(); }, { disabled: addingVideo })}
              </ToolbarControls>
            )}
            {b.kind !== 'chart' && b.kind !== 'video' && b.kind !== 'picture' && <ToolbarControls label={b.kind === 'text' ? 'Text color' : b.kind === 'line' ? 'Line color' : b.kind === 'table' ? 'Header color' : 'Fill'} tab={boxTab(b.kind)}>
              {BOX_COLOURS.map((c) => (
                <button key={c.value} type="button" className="strip-btn slides-colour" aria-label={c.name} title={c.name} aria-pressed={colourOf === c.value} style={{ '--swatch': c.value } as CSSProperties}
                  onMouseDown={(e) => e.preventDefault()} onClick={() => changeBox(b.kind === 'text' ? { color: c.value } : { fill: c.value })} />
              ))}
              {barText('Automatic', 'The color the slide\'s style gives it', () => { const { fill: _f, color: _c, ...rest } = b; setBoxes(current.boxes.map((x, j) => (j === pickedBox ? rest : x))); }, { pressed: colourOf === undefined })}
            </ToolbarControls>}
            {b.kind === 'table' && (
              <ToolbarControls label="Words" tab="table">
                {barText('Smaller', 'Make the words smaller', () => changeBox({ size: Math.max(0.3, Math.round(((b.size ?? 1) / 1.25) * 100) / 100) }), { disabled: (b.size ?? 1) <= 0.3 })}
                {barText('Bigger', 'Make the words bigger', () => changeBox({ size: Math.min(12, Math.round((b.size ?? 1) * 1.25 * 100) / 100) }), { disabled: (b.size ?? 1) >= 12 })}
              </ToolbarControls>
            )}
            {b.kind !== 'line' && b.kind !== 'chart' && b.kind !== 'table' && b.kind !== 'video' && b.kind !== 'picture' && (
              <ToolbarControls label="Words" tab={boxTab(b.kind)}>
                {barText('Smaller', 'Make the words smaller', () => changeBox({ size: Math.max(0.3, Math.round(((b.size ?? 1) / 1.25) * 100) / 100) }), { disabled: (b.size ?? 1) <= 0.3 })}
                {barText('Bigger', 'Make the words bigger', () => changeBox({ size: Math.min(12, Math.round((b.size ?? 1) * 1.25 * 100) / 100) }), { disabled: (b.size ?? 1) >= 12 })}
                {barText('Edit words', 'Type in this box (Enter)', () => editBox(pickedBox))}
              </ToolbarControls>
            )}
            {b.kind === 'line' && (
              <ToolbarControls label="Direction" tab={boxTab(b.kind)}>
                {barText('Turn the other way', 'Run the line between the other two corners', () => changeBox({ flip: !b.flip }), { pressed: !!b.flip })}
              </ToolbarControls>
            )}
            <ToolbarControls label="Arrange" tab={boxTab(b.kind)}>
              <ToolbarItem priority="keep" menu={alignEntries}>
                <Menu label="Align" entries={alignEntries} trigger={<button type="button" className="strip-btn bar-text-btn" title={boxGroup.length > 1 ? `Line up the ${boxGroup.length} picked boxes (Shift+click picks more)` : 'Line the box up on the slide (Shift+click picks more boxes)'} onMouseDown={(e) => e.preventDefault()}>{boxGroup.length > 1 ? `Align ${boxGroup.length}` : 'Align'}</button>} />
              </ToolbarItem>
              {barText('Bring forward', 'In front of the box above it', () => orderBox(1), { disabled: boxGroup.length > 1 || pickedBox >= current.boxes.length - 1 })}
              {barText('Send backward', 'Behind the box below it', () => orderBox(-1), { disabled: boxGroup.length > 1 || pickedBox === 0 })}
              {barText('Delete', boxGroup.length > 1 ? 'Take the picked boxes off the slide (Delete)' : 'Take this box off the slide (Delete)', () => { setBoxes(current.boxes.filter((_, j) => !boxGroup.includes(j))); pickBox(null); }, { danger: true })}
            </ToolbarControls>
          </>
        );
      })()}
      {/* The Picture tab, while this slide has a picture. */}
      {current.picture && (
        <ToolbarControls label="Picture" tab="picture">
          {canPicture && <Menu label="Replace picture" entries={pictureFrom('Replace picture', 'replace')} trigger={barText('Replace…', 'Put another picture here', () => undefined, { disabled: adding })} />}
          {barText('Remove picture', 'Take the picture off this slide', () => change({ picture: '' }), { danger: true })}
        </ToolbarControls>
      )}
      </>}
      <input ref={picker} type="file" accept="image/*" hidden onChange={(e) => { void addPicture(e.target.files?.[0], placing.current); e.target.value = ''; }} />
      <input ref={videoPicker} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.m4v,.webm,.mov" hidden aria-label="Video file" onChange={(e) => { void addVideo(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="slides-body">
        <PanelLayout app="slides" mode="edit" panels={slidesPanels}>
        <div className="slides-work" data-strip={strip || undefined}>
        {!one && nav}
        <main className="slides-main">
          {one && notices}
          <div className="slides-stage">
            <div ref={canvasRef} className="slides-canvas" data-bare={!(current.kicker || current.title || current.text || current.bullets.length || current.picture || current.background || current.boxes.length) || undefined} data-proposed={proposing && changed.has(at) ? true : undefined}
              onPointerDown={(e) => { if (pickedBox !== null && !(e.target as Element).closest('.slide-box')) pickBox(null); }}
              data-dropping={dropPicture || undefined}
              onDragOver={(e) => { if (canPicture && dragFrom === null && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropPicture(true); } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropPicture(false); }}
              onDrop={(e) => { const f = pictureIn(e.dataTransfer.files); setDropPicture(false); if (f) { e.preventDefault(); void addPicture(f); } }}
              onPaste={(e) => { const f = pictureIn(e.clipboardData?.items); if (f) { e.preventDefault(); void addPicture(f); } }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDraft(null); }}>
              <SlideGlow slide={current} />
              <SlideFace slide={current} boxes={<EditBoxes boxes={current.boxes} picked={pickedBox} group={boxGroup} onPick={pickBox} onToggle={toggleBox} editing={editingBox} onEdit={editBox} commit={setBoxes} onCell={setTableCell} />}>
                <input key={`kicker ${key}`} className="slide-kicker" aria-label="Small heading" placeholder="Small heading" value={current.kicker} onChange={(e) => change({ kicker: e.target.value }, 'kicker')} />
                <textarea key={`title ${key}`} ref={titleRef} className="slide-title" aria-label="Title" placeholder="Title" rows={1} value={current.title} onChange={(e) => change({ title: e.target.value.replace(/\n/g, ' ') }, 'title')} />
                {/* The field sits over a list of the same lines, so each bullet keeps its dot as it is typed, as on the slide. */}
                <div className="slide-bullets-field" data-empty={current.bullets.length === 0 || undefined}>
                  <ul className="slide-bullets" aria-hidden="true">{current.bullets.map((b, i) => <li key={i}><span>{b || '\u200b'}</span></li>)}</ul>
                  <textarea key={`bullets ${key}`} className="slide-bullets-edit" aria-label="Bullets, one a line" placeholder="Bullets, one a line" rows={1} value={current.bullets.join('\n')} onChange={(e) => change({ bullets: e.target.value === '' ? [] : e.target.value.split('\n') }, 'bullets')}
                    onKeyDown={(e) => markKeys(e, (v) => change({ bullets: v === '' ? [] : v.split('\n') }, 'bullets'))} />
                </div>
                <textarea key={`text ${key}`} className="slide-text-edit" aria-label="Body text" placeholder="Body text" rows={Math.max(1, current.text.split('\n').length)} value={current.text} onChange={(e) => change({ text: e.target.value }, 'text')}
                  onKeyDown={(e) => markKeys(e, (v) => change({ text: v }, 'text'))} />
              </SlideFace>
            </div>
          </div>
          {strip && notesView.current}
          {strip && nav}
        </main>
        </div>
        </PanelLayout>
        <PanelTab id="format" name="Format" {...(strip ? { shown: false } : {})}><SlidesFormat slides={slides} at={at} current={current} change={change} toggleSkip={toggleSkip} adding={adding} replace={pictureFrom('Replace picture', 'replace')} onPlay={setPlaying} onTool={onTool} busy={busy} deckTheme={deckTheme} setTheme={setTheme} /></PanelTab>
      </div>
      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={`Slide ${menu.i + 1}`} items={menuFor(menu.i)} onClose={() => setMenu(null)} />, document.body)}
      {tablePasting !== null && current.boxes[tablePasting]?.table && (
        <TablePasteDialog table={current.boxes[tablePasting]!.table!} onClose={() => setTablePasting(null)}
          onDone={(table) => { const i = tablePasting; setTablePasting(null); setBoxes(current.boxes.map((x, j) => (j === i ? { ...x, table } : x))); }} />
      )}
      {chartEditing !== null && current.boxes[chartEditing]?.chart && (
        <ChartDataDialog chart={current.boxes[chartEditing]!.chart!} onClose={() => setChartEditing(null)}
          onDone={(chart) => { const i = chartEditing; setChartEditing(null); setBoxes(current.boxes.map((x, j) => (j === i ? { ...x, chart } : x))); }} />
      )}
      {playing !== null && <Playing.Provider value><Play slides={slides} start={Math.min(playing, slides.length - 1)} onClose={() => setPlaying(null)} /></Playing.Provider>}
    </section>
    </ThemeVars.Provider>
    </DeckPath.Provider>
  );
}
