import { linesOf, pictureFile, useIn, useInEntry } from '../../common/between/handing';
import { useHanded } from '../../common/between/useHanded';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { onCommand } from '../../common/basics/commands';
import { NotesSidebar, newItemIn, type SidebarWords } from '../../common/library/NotesSidebar';
import { EmptyState } from '../../common/basics/EmptyState';
import { RowCover, WorkWall, hasWork, useWall } from '../../common/library/WorkWall';
import { useFileReview } from '../../review/useFileReview';
import { useUndo } from '../../common/basics/useUndo';
import {
  BOARD_COLORS, alignItems, arrange, distributeItems, movingWith, type Align, type ArrowHeads, type ArrowRoute, SHAPE_OUTLINES, arrowPath, boardBounds, boundsOf, changedItems, freshItemId, isBoxed, itemsIn, moveItem, parseBoard, placeNew, removeItems, removedItems, thinPoints, writeBoard,
  pasteItems, tidyItems, insideSection, vote, clearVotes, voteResults, votable, sectionOrder, leanOf, ownName, type Arrow, type Board, type BoardColor, type BoardItem, type Boxed, type Rect, type ShapeKind,
} from './board-format';
import { pageKey, type NotesState } from '../../common/library/useNotes';
import { ReviewActions, WhyThis } from '../../review/ReviewBar';
import { barHeight, AllSettings, PanelTab, PointMenu, SidebarRow, SidebarSection, ToolbarUndoFrom, type MenuEntry } from '../../ui';
import { WhiteboardBar, BoardChosen, BoardFoot, BoardToDo, BoardZoom, type Chosen } from './WhiteboardBar';
import { BOARD_TEMPLATES, addTemplate, type BoardTemplate } from './board-templates';
import { boardSvg } from './board-export';
import { BoardCard } from './BoardCard';
import { TIMER_MINUTES } from './board-timer';
import { addSketch, readSketch, sketchSays, type Sketch } from './board-sketch';
import { MOST_NOTES, addNotes, notesIn, type NoteGroup } from './board-lines';
import { HOLD_MS, HOLD_SLOP } from '../paint/paint-quickshape';
import { isNotesFailure } from '@mobius/shared';
import { EMAIL_NEEDS_ACCOUNT, emailFile } from '../../common/between/email-file';
import { onLanding, takeLanding } from './board-landing';
import { thingsToDo, wordsToDo } from './board-tasks';
import { tasksSaid } from '../../common/time/said-tasks';
import { makeTasks, offerUndo } from '../../common/time/make-tasks';

export const WHITEBOARD_WORDS: SidebarWords = { app: 'Whiteboard', group: 'folder', groups: 'Folders', item: 'board', items: 'boards', about: 'Boards are kept as JSON files in your workspace, one item per line, so the agent can read and change them too.', defaultGroup: 'Boards' };

export function WhiteboardSidebar(props: { boards: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { boards, ...rest } = props;
  return <NotesSidebar notes={boards} words={WHITEBOARD_WORDS} picture={(p) => <RowCover kind="boards" app="board" path={p.path} modified={p.modified} way={p.way} />} inside={<BoardSections boards={boards} />} {...rest} />;
}

const SHOW_SECTION = 'mobius:board-section';
/** The open board's sections in the order they are presented, each with how much is in it; choosing one goes to it. */
function BoardSections({ boards }: { boards: NotesState }) {
  const [open, setOpen] = useState(true);
  const board = useMemo(() => { const p = boards.page ? parseBoard(boards.text) : null; return p && 'board' in p ? p.board : null; }, [boards.page, boards.text]);
  const sections = useMemo(() => (board ? sectionOrder(board).map((s) => { const held = new Set(insideSection(board, s)); return { id: s.id, name: s.text.trim() || 'Section', count: board.items.filter((x) => held.has(x.id) && x.type !== 'arrow').length }; }) : []), [board]);
  if (!sections.length) return null;
  return (
    <SidebarSection title="On this board" foldable open={open} onToggle={setOpen}>
      {sections.map((s) => <SidebarRow key={s.id} label={s.name} count={s.count} title={`Go to ${s.name}`} onSelect={() => window.dispatchEvent(new CustomEvent<string>(SHOW_SECTION, { detail: s.id }))} />)}
    </SidebarSection>
  );
}

export type Tool = 'select' | 'sticky' | 'shape' | 'text' | 'section' | 'arrow' | 'pen';
const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode }[] = [
  { id: 'select', label: 'Select', key: 'v', icon: <path d="M5 3l10 6-4.5 1.2L13 15l-2 1-2.4-4.8L5 14z" /> },
  { id: 'sticky', label: 'Sticky note', key: 'n', icon: <><path d="M4 4h12v8l-4 4H4z" /><path d="M12 16v-4h4" /></> },
  { id: 'shape', label: 'Shape', key: 'r', icon: <rect x="3.5" y="5" width="13" height="10" rx="1.5" /> },
  { id: 'text', label: 'Text', key: 't', icon: <path d="M4 5V4h12v1M10 4v12M7.5 16h5" /> },
  { id: 'section', label: 'Section', key: 'f', icon: <><rect x="3.5" y="5.5" width="13" height="11" rx="1.5" /><path d="M3.5 3.5h5" /></> },
  { id: 'arrow', label: 'Arrow', key: 'a', icon: <><path d="M4 16 15 5" /><path d="M9 5h6v6" /></> },
  { id: 'pen', label: 'Pen', key: 'p', icon: <><path d="M13.5 3.5l3 3L8 15H5v-3z" /><path d="M11.5 5.5l3 3" /></> },
];
const SHAPES: { id: ShapeKind; label: string }[] = [{ id: 'rect', label: 'Box' }, { id: 'ellipse', label: 'Oval' }, { id: 'diamond', label: 'Diamond (decision)' }, { id: 'pill', label: 'Rounded (start or end)' }, { id: 'data', label: 'Slanted (input or output)' }, { id: 'database', label: 'Database' }, { id: 'document', label: 'Document' }];
const NAMES: Record<BoardItem['type'], string> = { sticky: 'Sticky', shape: 'Shape', text: 'Text', arrow: 'Arrow', ink: 'Drawing', section: 'Section', image: 'Picture' };

/** Items copied on a board travel as this beside their words, so they paste on any board, in any window. */
const ITEMS = 'application/x-mobius-board';
/** What was last copied here, for Paste in a menu, which the clipboard tells only the words. */
let copiedThings: { words: string; items: string } | null = null;

/** Pictures read once per board and file, as data: addresses. */
const pictureCache = new Map<string, string>();
async function loadPicture(board: string, src: string): Promise<string | null> {
  const key = `${board}|${src}`;
  const kept = pictureCache.get(key);
  if (kept) return kept;
  const got = await window.mobius.boards?.asset?.(board, src).catch(() => null);
  if (!got || isNotesFailure(got)) return null;
  pictureCache.set(key, got.dataUrl);
  return got.dataUrl;
}
/** A picture on the board: read from the board's files folder, a grey box until it arrives. */
function BoardPicture({ board, src, label }: { board: string; src: string; label: string }) {
  const [url, setUrl] = useState<string | null>(() => pictureCache.get(`${board}|${src}`) ?? null);
  useEffect(() => { let live = true; void loadPicture(board, src).then((u) => { if (live) setUrl(u); }); return () => { live = false; }; }, [board, src]);
  return url ? <img className="canvas-picture" src={url} alt={label} draggable={false} /> : <span className="canvas-picture" data-missing aria-label={label} />;
}
/** What is on `board` as an SVG drawing, its pictures read from beside the board at `path`; null when there is nothing to see. */
async function svgOf(board: Board, path: string): Promise<string | null> {
  const pictures = new Map<string, string>();
  for (const it of board.items) {
    if (it.type !== 'image' || pictures.has(it.src)) continue;
    const got = await loadPicture(path, it.src);
    if (got) pictures.set(it.src, got);
  }
  return boardSvg(board, pictures);
}
/** And as a picture file, for a slide or a page. */
async function pictureOf(board: Board, path: string, title: string): Promise<File> {
  const svg = await svgOf(board, path), png = svg && await svgToPng(svg).catch(() => null);
  if (!png) throw new Error(svg ? 'The picture could not be made.' : `There is nothing to see in “${title}” yet.`);
  return pictureFile(`data:image/png;base64,${png}`, title);
}
/** The chosen things alone, with the arrows that join two of them. */
function onlyChosen(board: Board, chosen: readonly string[]): Board {
  const ids = new Set(chosen), joined = new Set(board.items.flatMap((x) => (x.type === 'arrow' && ids.has(x.id) ? [x.from, x.to] : [])));
  return { version: 1, items: board.items.filter((x) => (x.type === 'arrow' ? ids.has(x.id) || (ids.has(x.from) && ids.has(x.to)) : ids.has(x.id) || joined.has(x.id))) };
}

/** An SVG drawing as a PNG (base64), at twice its size for sharp text. */
function svgToPng(svg: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(2, 8000 / Math.max(img.width, img.height, 1));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const g = c.getContext('2d');
      if (!g) { reject(new Error('no canvas')); return; }
      g.drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL('image/png');
      resolve(url.slice(url.indexOf(',') + 1));
    };
    img.onerror = () => reject(new Error('svg'));
    img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
  });
}

type Gesture =
  | { kind: 'move'; ids: string[]; startX: number; startY: number; dx: number; dy: number }
  | { kind: 'resize'; id: string; startX: number; startY: number; dx: number; dy: number }
  /** An arrow's middle, pulled aside. */
  | { kind: 'bend'; id: string; startX: number; startY: number; dx: number; dy: number }
  | { kind: 'pan'; startX: number; startY: number; panX: number; panY: number }
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'link'; from: string; x: number; y: number }
  /** `made`: what the stroke became when the pen was held still at its end. */
  | { kind: 'ink'; points: [number, number][]; made?: Sketch };

/** What the change bar says: how many items Mobius changed (dashed) and how many it took away. */
export function reviewText(changed: number, removed: number): string {
  const n = (k: number) => (k === 1 ? 'one item' : `${k} items`);
  if (!removed) return `Mobius changed ${n(changed)} here, dashed.`;
  if (!changed) return `Mobius took away ${n(removed)} here.`;
  return `Mobius changed ${n(changed)} here, dashed, and took away ${removed === 1 ? 'one' : removed}.`;
}

type BoardProps = { boards: NotesState; review?: { conversation: string } | null; /** Mail has an account to send from. */ canEmail?: boolean; /** Asks Mobius about the board: sent at once, or put in the box to finish. */ onAsk?: (prompt: string, send: boolean) => void };

/** One board: stickies, shapes, text, arrows between them and pen lines, on a canvas to pan and zoom. Mobius's changes dashed. */
export function WhiteboardEditor(props: BoardProps) {
  const { boards } = props;
  const wall = useWall(boards.page?.path);
  const { hide } = wall;
  useEffect(() => onLanding(hide), [hide]);
  if (boards.page && !wall.open) return <OpenBoard {...props} onAll={wall.show} />;
  return (
    <section className="canvas-page empty" data-wall={hasWork(boards) || undefined} aria-label="Whiteboard">
      {hasWork(boards)
        ? <WorkWall notes={boards} app="board" item="board" items="boards" onNew={() => newItemIn(boards, null, WHITEBOARD_WORDS.defaultGroup)} onOpen={(f) => { wall.hide(); void boards.open(f.path, f.title); }} cover="boards" />
        : <EmptyState waiting={!boards.loaded} app="board" title="No boards yet" line="Notes, shapes, arrows and pictures on a page with no edges." action={{ label: 'New board', run: () => newItemIn(boards, null, WHITEBOARD_WORDS.defaultGroup) }} />}
    </section>
  );
}

function OpenBoard({ boards, review, canEmail = false, onAsk, onAll }: BoardProps & { /** Every board there is, on the wall. */ onAll: () => void }) {
  const parsed = useMemo(() => (boards.page ? parseBoard(boards.text) : null), [boards.page, boards.text]);
  const board = parsed && 'board' in parsed ? parsed.board : null;
  const [tool, setTool] = useState<Tool>('select');
  const [shape, setShape] = useState<ShapeKind>('rect');
  const [paint, setPaint] = useState<BoardColor>('yellow');
  /** How the next arrow runs. */
  const [route, setRoute] = useState<ArrowRoute>('curve');
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [gesture, setGesture] = useState<Gesture | null>(null);
  /** Dot voting: while on, a click on a sticky or shape adds a dot and Shift-click takes one away. */
  const [voting, setVoting] = useState(false);
  /** Which section the presentation is showing, or null when not presenting. */
  const [presenting, setPresenting] = useState<number | null>(null);
  const view = useRef<HTMLDivElement>(null);
  const file = boards.page ? `boards/${boards.page.path}` : null;
  const { before, keep, discard } = useFileReview(review, file, boards.page?.base);
  const beforeBoard = useMemo(() => {
    if (before === undefined) return undefined;
    if (before === null) return null;
    const p = parseBoard(before);
    return 'board' in p ? p.board : undefined;
  }, [before]);
  const changed = useMemo(() => (board && beforeBoard !== undefined ? changedItems(beforeBoard, board) : new Set<string>()), [board, beforeBoard]);
  const removed = useMemo(() => (board && beforeBoard !== undefined ? removedItems(beforeBoard, board) : []), [board, beforeBoard]);

  const history = useUndo('board', pageKey(boards.page), boards.text, boards.edit);
  /** What was last typed in, letter by letter: more typed there is the same step of undo, until the keys go elsewhere. */
  const typing = useRef<string | null>(null);
  const change = useCallback((fn: (b: Board) => void, typed: string | null = null) => {
    if (!board) return;
    const next = structuredClone(board);
    fn(next);
    const text = writeBoard(next);
    history.record(boards.text, text, typed !== null && typing.current === typed);
    typing.current = typed;
    boards.edit(text);
  }, [board, boards, history]);
  // Undo and redo from the keyboard or the Edit menu.
  const historyNow = useRef(history);
  historyNow.current = history;
  useEffect(() => {
    const offUndo = onCommand('undo', () => { typing.current = null; if (historyNow.current.undo()) setSelected([]); });
    const offRedo = onCommand('redo', () => { typing.current = null; if (historyNow.current.redo()) setSelected([]); });
    return () => { offUndo(); offRedo(); };
  }, []);

  /** The keys go on working on the board after a button in the bar, or once what had them is gone. */
  const focusView = useCallback(() => view.current?.focus({ preventScroll: true }), []);
  /** A point on the screen as a point on the board. */
  const toBoard = useCallback((clientX: number, clientY: number) => {
    const r = view.current?.getBoundingClientRect();
    return { x: Math.round((clientX - (r?.left ?? 0) - pan.x) / zoom), y: Math.round((clientY - (r?.top ?? 0) - pan.y) / zoom) };
  }, [pan, zoom]);
  const centre = useCallback(() => {
    const r = view.current?.getBoundingClientRect();
    return r ? toBoard(r.left + r.width / 2, r.top + r.height / 2) : { x: 0, y: 0 };
  }, [toBoard]);

  /** Zooms and pans so `b` fills the view, `margin` pixels in from its edges; nothing at all centres the origin. */
  const fitTo = useCallback((b: Rect | null, margin: number, most: number) => {
    if (!view.current) return;
    const { width, height: whole } = view.current.getBoundingClientRect();
    // The board runs up behind the one-row bar: what is fitted stands clear of it.
    const bar = barHeight(view.current), height = whole - bar - 44;
    if (!b) { setZoom(1); setPan({ x: width / 2, y: bar + height / 2 }); return; }
    const z = Math.round(Math.max(0.1, Math.min(most, (width - margin) / (b.w || 1), (height - margin) / (b.h || 1))) * 100) / 100;
    setZoom(z);
    setPan({ x: (width - b.w * z) / 2 - b.x * z, y: bar + (height - b.h * z) / 2 - b.y * z });
  }, []);
  const fit = useCallback(() => { if (board) fitTo(boardBounds(board), 120, 1.5); }, [board, fitTo]);
  // A board opens fitted to the window.
  const fitted = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (board && boards.page && fitted.current !== boards.page.path) { fitted.current = boards.page.path; setSelected([]); setEditing(null); setVoting(false); setPresenting(null); fit(); }
  }, [board, boards.page, fit]);

  /** Who a new note is by: the name this person shares with, when they gave one. */
  const signed = useCallback((): { by?: string } => { const by = ownName(); return by ? { by } : {}; }, []);
  const add = useCallback((type: 'sticky' | 'shape' | 'text' | 'section', at: { x: number; y: number }) => {
    if (!board) return;
    const size = type === 'sticky' ? { w: 180, h: 180 } : type === 'shape' ? { w: 200, h: 120 } : type === 'section' ? { w: 640, h: 420 } : { w: 320, h: 40 };
    const place = placeNew(board, at, size);
    const id = freshItemId(board, type);
    change((b) => {
      if (type === 'sticky') b.items.push({ id, type, ...place, ...size, color: paint === 'ink' ? 'yellow' : paint, text: '', ...signed() });
      else if (type === 'shape') b.items.push({ id, type, shape, ...place, ...size, color: paint === 'yellow' ? 'white' : paint === 'ink' ? 'white' : paint, text: '' });
      else if (type === 'section') b.items.unshift({ id, type, ...place, ...size, color: paint === 'yellow' || paint === 'ink' ? 'grey' : paint, text: 'Section' });
      else b.items.push({ id, type, ...place, ...size, text: 'Text', size: 20 });
    });
    setSelected([id]);
    setEditing(id);
    setTool('select');
  }, [board, change, paint, shape, signed]);

  const moved = useCallback((item: Boxed): Rect => {
    if (gesture?.kind === 'move' && gesture.ids.includes(item.id)) return { x: item.x + gesture.dx, y: item.y + gesture.dy, w: item.w, h: item.h };
    if (gesture?.kind === 'resize' && gesture.id === item.id) return { x: item.x, y: item.y, w: Math.max(24, item.w + gesture.dx), h: Math.max(24, item.h + gesture.dy) };
    return item;
  }, [gesture]);

  /** Every arrow's line, worked out again only when something on the board moves. */
  const moving = gesture?.kind === 'move' || gesture?.kind === 'resize' ? moved : undefined, bending = gesture?.kind === 'bend' && (gesture.dx || gesture.dy) ? gesture : null;
  const runs = useMemo(() => new Map((board?.items ?? []).flatMap((x) => {
    if (x.type !== 'arrow') return [];
    const arrow = bending?.id === x.id ? pull(board!, { ...x }, bending.dx, bending.dy, 8 / zoom) : x, run = arrowPath(board!, arrow, moving);
    return run ? [[x.id, run] as const] : [];
  })), [board, moving, bending, zoom]);

  const resting = useRef<{ x: number; y: number; timer: number } | null>(null);
  const boardNow = useRef(board);
  boardNow.current = board;
  // What a gesture does follows the pointer and is written once, when it is let go. Listened for as soon as it starts
  // (a layout effect), so a quick drag is not missed.
  useLayoutEffect(() => {
    if (!gesture) return;
    // The pen held still at the end of a stroke: the wait starts again each time it moves more than a little.
    const rest = (e: PointerEvent) => {
      const was = resting.current;
      if (was && Math.hypot(e.clientX - was.x, e.clientY - was.y) <= HOLD_SLOP) return;
      if (was) window.clearTimeout(was.timer);
      resting.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => setGesture((g) => {
        if (g?.kind !== 'ink' || g.made || !boardNow.current) return g;
        const made = readSketch(boardNow.current, g.points, 1 / zoom);
        return made ? { ...g, made } : g;
      }), HOLD_MS) };
    };
    const onMove = (e: PointerEvent) => {
      if (gesture.kind === 'pan') setPan({ x: gesture.panX + e.clientX - gesture.startX, y: gesture.panY + e.clientY - gesture.startY });
      else if (gesture.kind === 'move' || gesture.kind === 'resize' || gesture.kind === 'bend') setGesture({ ...gesture, dx: Math.round((e.clientX - gesture.startX) / zoom), dy: Math.round((e.clientY - gesture.startY) / zoom) });
      else if (gesture.kind === 'marquee') { const p = toBoard(e.clientX, e.clientY); setGesture({ ...gesture, x1: p.x, y1: p.y }); }
      else if (gesture.kind === 'link') { const p = toBoard(e.clientX, e.clientY); setGesture({ ...gesture, x: p.x, y: p.y }); }
      else if (gesture.kind === 'ink') { const p = toBoard(e.clientX, e.clientY); if (!gesture.made) { rest(e); setGesture({ kind: 'ink', points: [...gesture.points, [p.x, p.y]] }); } }
    };
    const onUp = (e: PointerEvent) => {
      if (resting.current) { window.clearTimeout(resting.current.timer); resting.current = null; }
      if (gesture.kind === 'move' && (gesture.dx || gesture.dy)) change((b) => { for (const it of b.items) if (gesture.ids.includes(it.id)) moveItem(it, gesture.dx, gesture.dy); });
      else if (gesture.kind === 'resize' && (gesture.dx || gesture.dy)) change((b) => { const it = b.items.find((x) => x.id === gesture.id); if (it && isBoxed(it)) { it.w = Math.max(24, it.w + gesture.dx); it.h = Math.max(24, it.h + gesture.dy); } });
      else if (gesture.kind === 'bend' && (gesture.dx || gesture.dy)) change((b) => { const it = b.items.find((x) => x.id === gesture.id); if (it?.type === 'arrow') pull(b, it, gesture.dx, gesture.dy, 8 / zoom); });
      else if (gesture.kind === 'marquee') {
        const r = { x: Math.min(gesture.x0, gesture.x1), y: Math.min(gesture.y0, gesture.y1), w: Math.abs(gesture.x1 - gesture.x0), h: Math.abs(gesture.y1 - gesture.y0) };
        if (board && r.w + r.h > 4) setSelected(itemsIn(board, r));
      } else if (gesture.kind === 'link' && board) {
        const target = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-item]')?.dataset.item;
        if (target && target !== gesture.from && board.items.some((x) => x.id === target && isBoxed(x))) {
          const id = freshItemId(board, 'arrow');
          change((b) => { b.items.push({ id, type: 'arrow', from: gesture.from, to: target, text: '', ...(route !== 'straight' ? { route } : {}) }); });
          setSelected([id]);
          setTool('select');
        }
      } else if (gesture.kind === 'ink' && gesture.made) {
        const made = gesture.made;
        change((b) => { addSketch(b, made, paint); });
      } else if (gesture.kind === 'ink' && board && gesture.points.length > 1) {
        const id = freshItemId(board, 'ink');
        const points = thinPoints(gesture.points);
        if (points.length > 1) change((b) => { b.items.push({ id, type: 'ink', color: paint, points }); });
      }
      setGesture(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  }, [gesture, zoom, change, toBoard, board, paint, route]);

  const pressItem = (e: ReactPointerEvent, item: BoardItem) => {
    if (e.button !== 0 || editing === item.id) return;
    // The pen draws over things as over the board: a stroke can begin on a note.
    if (tool === 'pen' && !voting) return;
    e.stopPropagation();
    if (voting) {
      if (votable(item)) change((b) => vote(b, item.id, e.shiftKey ? -1 : 1));
      return;
    }
    if (tool === 'arrow' && isBoxed(item)) { const p = toBoard(e.clientX, e.clientY); setGesture({ kind: 'link', from: item.id, x: p.x, y: p.y }); return; }
    if (tool !== 'select') setTool('select');
    const ids = e.shiftKey ? (selected.includes(item.id) ? selected.filter((x) => x !== item.id) : [...selected, item.id]) : selected.includes(item.id) ? selected : [item.id];
    setSelected(ids);
    if (editing && editing !== item.id) setEditing(null);
    // A section carries what is inside it; a locked item stays where it is.
    if (item.type === 'arrow' && !item.locked && ids.length === 1) { setGesture({ kind: 'bend', id: item.id, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0 }); return; }
    const carried = board ? movingWith(board, ids) : ids;
    if (carried.length) setGesture({ kind: 'move', ids: carried, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0 });
  };
  /** Something was just put down by this press: its box to write in has the keys, and the press must not give them to the board. */
  const placed = useRef(false);
  const pressEmpty = (e: ReactPointerEvent) => {
    placed.current = false;
    if (e.button === 1 || (e.button === 0 && e.altKey)) { e.preventDefault(); setGesture({ kind: 'pan', startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y }); return; }
    if (e.button !== 0) return;
    setEditing(null);
    const p = toBoard(e.clientX, e.clientY);
    if (tool === 'sticky' || tool === 'shape' || tool === 'text' || tool === 'section') { placed.current = true; add(tool, p); return; }
    if (tool === 'pen') { setSelected([]); setGesture({ kind: 'ink', points: [[p.x, p.y]] }); return; }
    setSelected([]);
    if (e.shiftKey) setGesture({ kind: 'marquee', x0: p.x, y0: p.y, x1: p.x, y1: p.y });
    else setGesture({ kind: 'pan', startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y });
  };

  // The Board menu's New sticky note puts one in the middle of the view.
  const addLatest = useRef(() => add('sticky', centre()));
  addLatest.current = () => add('sticky', centre());
  useEffect(() => onCommand('new-sticky', () => addLatest.current()), []);

  const remove = useCallback(() => {
    const ids = new Set(selected.filter((id) => !board?.items.find((x) => x.id === id)?.locked));
    if (!ids.size) return;
    change((b) => removeItems(b, ids)); setSelected([]); focusView();
  }, [board, change, focusView, selected]);
  const nudge = useCallback((dx: number, dy: number) => { if (!board) return; const ids = movingWith(board, selected); change((b) => { for (const it of b.items) if (ids.includes(it.id)) moveItem(it, dx, dy); }); }, [board, change, selected]);
  const recolor = (c: BoardColor) => {
    setPaint(c);
    if (selected.length) change((b) => { for (const it of b.items) if (selected.includes(it.id) && (it.type === 'sticky' || it.type === 'shape' || it.type === 'ink' || it.type === 'section')) it.color = c; });
  };
  const duplicate = useCallback(() => {
    if (!board || !selected.length) return;
    let copies: string[] = [];
    change((b) => { copies = pasteItems(b, board.items.filter((x) => selected.includes(x.id)), 24, 24); });
    setSelected(copies);
  }, [board, change, selected]);
  /** What was pasted last, and how often: each time lands a little further along, so copies do not hide each other. */
  const pasted = useRef({ text: '', times: 0 });
  /** Notes just put on the board, in order: they arrive one after another. */
  const [fresh, setFresh] = useState<readonly string[]>([]);
  useEffect(() => { if (!fresh.length) return undefined; const t = window.setTimeout(() => setFresh([]), 1200); return () => window.clearTimeout(t); }, [fresh]);
  /** The chosen things on the clipboard: their words for every other app, and themselves for a board. */
  const copyTo = (data: DataTransfer) => {
    if (!board) return;
    const items = board.items.filter((x) => selected.includes(x.id));
    copiedThings = { words: items.flatMap((x) => ('text' in x && x.text.trim() ? [x.text.trim()] : [])).join('\n'), items: writeBoard({ version: 1, items }) };
    data.setData('text/plain', copiedThings.words);
    data.setData(ITEMS, copiedThings.items);
    pasted.current = { text: '', times: 0 };
  };
  const pasteFrom = (data: DataTransfer): boolean => pasteThings(data.getData('text/plain'), data.getData(ITEMS));
  /** Things from a board or words as notes, a little beside where they came from, or around `at`. */
  const pasteThings = (text: string, own: string, at?: { x: number; y: number }): boolean => {
    const held = own ? parseBoard(own) : null;
    if (held && 'board' in held && held.board.items.length) {
      const box = at && boardBounds(held.board);
      if (!box) pasted.current = { text: own, times: pasted.current.text === own ? pasted.current.times + 1 : 1 };
      const off = 24 * pasted.current.times, [dx, dy] = box ? [Math.round(at.x - box.x - box.w / 2), Math.round(at.y - box.y - box.h / 2)] : [off, off];
      let copies: string[] = [];
      change((b) => { copies = pasteItems(b, held.board.items, dx, dy); });
      setSelected(copies);
      return true;
    }
    const groups = notesIn(text);
    if (groups.length) putNotes(groups, at);
    return groups.length > 0;
  };
  /** Words as notes in the middle of the view, chosen, as one step of undo. */
  const putNotes = (groups: readonly NoteGroup[], at = centre()) => {
    let made: ReturnType<typeof addNotes> | null = null;
    change((b) => { made = addNotes(b, groups, at, paint); for (const x of b.items) if (x.type === 'sticky' && made.ids.includes(x.id)) Object.assign(x, signed()); });
    const { ids, box, left } = made!;
    setFresh(ids);
    setSelected(ids);
    setTool('select');
    if (left) setNote(`The first ${MOST_NOTES} are here; ${left} more did not fit.`);
    // Gone to when some of it is out of sight.
    const r = view.current?.getBoundingClientRect();
    if (r && (pan.x + box.x * zoom < 0 || pan.y + box.y * zoom < 60 || pan.x + (box.x + box.w) * zoom > r.width || pan.y + (box.y + box.h) * zoom > r.height - 84)) fitTo(box, 200, 1);
  };

  const pressedHere = useRef(false);
  useEffect(() => {
    const onPress = (e: PointerEvent) => { const t = e.target as Element | null; pressedHere.current = Boolean(t?.closest('.canvas-page')) || (pressedHere.current && Boolean(t?.closest('[role="menu"], [role="toolbar"]'))); };
    window.addEventListener('pointerdown', onPress, true);
    return () => window.removeEventListener('pointerdown', onPress, true);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const steps = (e.metaKey || e.ctrlKey) && !e.altKey && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y');
      const again = e.key.toLowerCase() === 'y' || e.shiftKey;
      // Words typed beside the board are a step of the board: one undo takes back what was typed, and the field stays.
      if (steps && t?.closest('.canvas-page [data-own-undo]')) { e.preventDefault(); typing.current = null; if (again) history.redo(); else history.undo(); return; }
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      // What had the keys can go (a note put behind another, a menu that closed): they stay the board's while it was the last thing pressed.
      if (!t?.closest('.canvas-page') && !(t === document.body && pressedHere.current)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (presentingNow.current !== null) {
        if (e.key === 'Escape') { e.preventDefault(); setPresenting(null); }
        else if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); stepLatest.current(1); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); stepLatest.current(-1); }
        return;
      }
      if (e.key === 'Escape' && votingNow.current) { e.preventDefault(); setVoting(false); return; }
      if (steps) {
        e.preventDefault();
        typing.current = null;
        if (again ? history.redo() : history.undo()) setSelected([]);
        return;
      }
      if (mod && e.key.toLowerCase() === 'a' && board) { e.preventDefault(); setSelected(board.items.map((x) => x.id)); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); return; }
      if (mod && (e.key === ']' || e.key === '[' || e.key === '}' || e.key === '{') && selected.length) {
        e.preventDefault();
        const up = e.key === ']' || e.key === '}';
        const ids = new Set(selected);
        change((b) => arrange(b, ids, e.shiftKey ? (up ? 'front' : 'back') : (up ? 'forward' : 'backward')));
        return;
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'l' && selected.length && board) {
        e.preventDefault();
        const ids = new Set(selected);
        const locked = board.items.some((x) => ids.has(x.id) && x.locked);
        change((b) => { for (const it of b.items) if (ids.has(it.id)) { if (locked) delete it.locked; else it.locked = true; } });
        return;
      }
      if (!mod && !e.altKey) {
        const picked = TOOLS.find((x) => x.key === e.key.toLowerCase());
        if (picked) { setTool(picked.id); return; }
      }
      if (e.key === 'Escape') { setSelected([]); setTool('select'); return; }
      if (!selected.length) return;
      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); }
      else if (e.key === 'Enter' && selected.length === 1) { e.preventDefault(); setEditing(selected[0]!); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(-step, 0); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); nudge(step, 0); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(0, -step); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(0, step); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, remove, nudge, duplicate, board, history, change]);

  // Presenting walks the sections in order, fitting each to the view.
  const sections = useMemo(() => (board ? sectionOrder(board) : []), [board]);
  const presentingNow = useRef(presenting);
  presentingNow.current = presenting;
  const votingNow = useRef(voting);
  votingNow.current = voting;
  const show = useCallback((i: number) => {
    const s = sections[i];
    if (!s) return;
    setPresenting(i); setSelected([]); setEditing(null); setVoting(false); focusView();
    fitTo(s, 64, 4);
  }, [sections, fitTo, focusView]);
  const stepLatest = useRef((_: number) => undefined as void);
  stepLatest.current = (by: number) => { if (presenting !== null) show(Math.max(0, Math.min(sections.length - 1, presenting + by))); };
  // A section taken away while presenting ends the presentation at the last one there is.
  useEffect(() => { if (presenting !== null && presenting >= sections.length) setPresenting(sections.length ? sections.length - 1 : null); }, [presenting, sections.length]);

  // The list's On this board goes to a section and picks it; a task made from a note, to that note.
  const goTo = useRef((_: string) => undefined as void);
  goTo.current = (id) => {
    const it = board?.items.find((x) => x.id === id);
    const at = it && boundsOf(it);
    if (!at) return;
    setPresenting(null); setVoting(false); setSelected([id]); setEditing(null); setTool('select'); fitTo(at, 200, it.type === 'section' ? 1.5 : 1); focusView();
  };
  useEffect(() => { const on = (e: Event) => goTo.current((e as CustomEvent<string>).detail); window.addEventListener(SHOW_SECTION, on); return () => window.removeEventListener(SHOW_SECTION, on); }, []);
  const openPath = board ? boards.page?.path ?? null : null;
  useEffect(() => {
    if (!openPath) return undefined;
    const land = () => { const id = takeLanding(openPath); if (id) goTo.current(id); };
    land();
    return onLanding(land);
  }, [openPath]);

  // Arrange, align, lock: from the bar's Arrange menu and an item's right-click menu.
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  /** Right-click on the board itself. */
  const [boardAt, setBoardAt] = useState<{ x: number; y: number; /** Asked for again while the last one closes, it is a new menu. */ when: number } | null>(null);
  const [exportAt, setExportAt] = useState<{ x: number; y: number } | null>(null);
  const [templatesAt, setTemplatesAt] = useState<{ x: number; y: number } | null>(null);
  const [timerAt, setTimerAt] = useState<{ x: number; y: number } | null>(null);
  const startTimer = useRef((_: number) => undefined as void);
  /** What the notes say is to be done, once it was asked for. */
  const [toDo, setToDo] = useState<ReturnType<typeof thingsToDo> | null>(null);
  useEffect(() => setToDo(null), [boards.page?.path]);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 6000); return () => window.clearTimeout(t); }, [note]);
  const picker = useRef<HTMLInputElement>(null);
  /** Pictures from this computer (chosen, dropped or pasted) kept beside the board and placed at `at`, side by side. */
  const addPictures = useCallback(async (files: readonly File[], at: { x: number; y: number }) => {
    const api = window.mobius.boards;
    const path = boards.page?.path;
    if (!api?.attach || !path || !board) return;
    let x = at.x;
    const made: { src: string; w: number; h: number }[] = [];
    for (const f of files.filter((f) => f.type.startsWith('image/'))) {
      const url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f); }).catch(() => '');
      if (!url) continue;
      const got = await api.attach(path, f.name || 'Picture.png', url.slice(url.indexOf(',') + 1));
      if (isNotesFailure(got)) { setNote(got.message); continue; }
      const size = await new Promise<{ w: number; h: number }>((res) => { const img = new Image(); img.onload = () => res({ w: img.naturalWidth, h: img.naturalHeight }); img.onerror = () => res({ w: 320, h: 240 }); img.src = url; });
      const scale = Math.min(1, 480 / Math.max(size.w, size.h, 1));
      pictureCache.set(`${path}|${got.ref}`, url);
      made.push({ src: got.ref, w: Math.max(24, Math.round(size.w * scale)), h: Math.max(24, Math.round(size.h * scale)) });
    }
    if (!made.length) return;
    const ids: string[] = [];
    change((b) => {
      for (const m of made) {
        const id = freshItemId(b, 'image');
        b.items.push({ id, type: 'image', x: Math.round(x - m.w / 2), y: Math.round(at.y - m.h / 2), w: m.w, h: m.h, src: m.src, text: '' });
        ids.push(id);
        x += m.w + 24;
      }
    });
    setSelected(ids);
    setTool('select');
  }, [board, boards.page?.path, change]);
  const addPicturesNow = useRef(addPictures), pasteNow = useRef(pasteThings);
  addPicturesNow.current = addPictures; pasteNow.current = pasteThings;
  useHanded('board', boards.page?.path, !!board, ({ files, lines }) => { if (files.length) void addPictures(files, centre()); if (lines.length) putNotes([{ title: null, notes: [...lines] }]); });
  // Copy, cut and paste: pictures (a screenshot, an image from a page), things from a board, and words from anywhere,
  // which become notes.
  const clip = useRef((_: ClipboardEvent) => undefined as void);
  clip.current = (e) => {
    const t = e.target as HTMLElement | null, data = e.clipboardData;
    if (!data || !board || presenting !== null || t?.closest?.('input, textarea, [contenteditable="true"]') || !(t?.closest?.('.canvas-page') || (t === document.body && pressedHere.current))) return;
    if (e.type === 'paste') {
      const files = Array.from(data.files).filter((f) => f.type.startsWith('image/'));
      if (files.length) { e.preventDefault(); void addPictures(files, centre()); } else if (pasteFrom(data)) e.preventDefault();
    } else if (selected.length && !window.getSelection()?.toString()) {
      e.preventDefault();
      copyTo(data);
      if (e.type === 'cut') remove();
    }
  };
  useEffect(() => {
    const on = (e: ClipboardEvent) => clip.current(e);
    const kinds = ['copy', 'cut', 'paste'] as const;
    for (const k of kinds) window.addEventListener(k, on);
    return () => { for (const k of kinds) window.removeEventListener(k, on); };
  }, []);
  /** The board saved as a picture (PNG) or drawing (SVG) into Exports, where Files shows it. With `email` it goes on a new message instead. */
  const exportAs = useCallback(async (kind: 'png' | 'svg', email = false) => {
    if (!board || !boards.page) return;
    const path = boards.page.path;
    const svg = await svgOf(board, path);
    if (!svg) { setNote(`There is nothing on the board to ${email ? 'email' : 'export'}.`); return; }
    let data: string;
    if (kind === 'svg') data = btoa(unescape(encodeURIComponent(svg)));
    else {
      const png = await svgToPng(svg).catch(() => null);
      if (!png) { setNote('The picture could not be made.'); return; }
      data = png;
    }
    const files = window.mobius.files;
    if (!files?.addFile) { setNote('Export is not available here.'); return; }
    await files.newFolder?.('', 'Exports').catch(() => null);
    const name = `${path.split('/').pop()!.replace(/\.json$/i, '')}.${kind}`;
    const done = await files.addFile('Exports', name, data).catch(() => null);
    if (email && done?.ok) { emailFile({ file: done.path, title: boards.page.title }); return; }
    setNote(done && done.ok ? `Saved to Files, ${done.path.replace('/', ' › ')}` : `It could not be saved${done && !done.ok ? `: ${done.error}` : ''}.`);
  }, [board, boards.page]);
  const insertTemplate = useCallback((id: BoardTemplate) => {
    let ids: string[] = [];
    const empty = !board?.items.length;
    change((b) => { ids = addTemplate(b, id, centre()); });
    setSelected(ids);
    if (empty) window.setTimeout(() => fitLatest.current(), 0);
  }, [board, change, centre]);
  const fitLatest = useRef(fit);
  fitLatest.current = fit;

  if (!boards.page) return null;
  if (!board) {
    return (
      <section className="canvas-page empty" aria-label="Whiteboard">
        <p className="note-empty">This board could not be read ({parsed && 'error' in parsed ? parsed.error : 'unknown'}). Fix the file, or put back what Mobius changed.</p>
      </section>
    );
  }

  const one = selected.length === 1 ? board.items.find((x) => x.id === selected[0]) ?? null : null;
  const setText = (id: string, text: string) => change((b) => { const it = b.items.find((x) => x.id === id); if (it && it.type !== 'ink') it.text = text; }, `text ${id}`);
  const boxStyle = (item: Boxed): CSSProperties => {
    const r = moved(item);
    const c = item.type === 'text' || item.type === 'image' ? null : BOARD_COLORS[item.color];
    return { left: r.x, top: r.y, width: r.w, height: r.h, ...(c ? { '--item-fill': c.fill, '--item-edge': c.edge } as CSSProperties : {}), ...(item.type === 'text' ? { fontSize: item.size } : {}), ...(item.type === 'sticky' && editing !== item.id && !selected.includes(item.id) ? { rotate: `${leanOf(item.id)}deg` } : {}) };
  };
  const marquee = gesture?.kind === 'marquee' ? { x: Math.min(gesture.x0, gesture.x1), y: Math.min(gesture.y0, gesture.y1), w: Math.abs(gesture.x1 - gesture.x0), h: Math.abs(gesture.y1 - gesture.y0) } : null;
  const linkFrom = gesture?.kind === 'link' ? board.items.find((x) => x.id === gesture.from) : null;
  const linkStart = linkFrom && isBoxed(linkFrom) ? { x: linkFrom.x + linkFrom.w / 2, y: linkFrom.y + linkFrom.h / 2 } : null;
  const count = board.items.filter((x) => x.type !== 'arrow').length;
  const arrangeEntries = (): MenuEntry[] => {
    const ids = new Set(selected);
    const boxes = board.items.filter((x) => ids.has(x.id) && isBoxed(x)).length;
    const locked = board.items.some((x) => ids.has(x.id) && x.locked);
    const act = (fn: (b: Board) => void) => () => { setMenuAt(null); change(fn); };
    const align = (how: Align, label: string) => ({ label, run: act((b) => alignItems(b, ids, how)) });
    return [
      { label: 'Bring to front', keys: 'Ctrl+Shift+]', run: act((b) => arrange(b, ids, 'front')) },
      { label: 'Bring forward', keys: 'Ctrl+]', run: act((b) => arrange(b, ids, 'forward')) },
      { label: 'Send backward', keys: 'Ctrl+[', run: act((b) => arrange(b, ids, 'backward')) },
      { label: 'Send to back', keys: 'Ctrl+Shift+[', run: act((b) => arrange(b, ids, 'back')) },
      ...(boxes > 1 ? [{ ...align('left', 'Align left'), separated: true }, align('centre', 'Align centers'), align('right', 'Align right'), align('top', 'Align tops'), align('middle', 'Align middles'), align('bottom', 'Align bottoms')] : []),
      ...(boxes > 2 ? [{ label: 'Distribute across', run: act((b) => distributeItems(b, ids, 'across')) }, { label: 'Distribute down', run: act((b) => distributeItems(b, ids, 'down')) }] : []),
      { label: 'Duplicate', keys: 'Ctrl+D', separated: true, run: () => { setMenuAt(null); duplicate(); } },
      { label: locked ? 'Unlock' : 'Lock', keys: 'Ctrl+Shift+L', run: act((b) => { for (const it of b.items) if (ids.has(it.id)) { if (locked) delete it.locked; else it.locked = true; } }) },
      ...(!locked ? [{ label: 'Delete', keys: 'Delete', danger: true, run: () => { setMenuAt(null); remove(); } }] : []),
    ];
  };

  /** Right-click: what can become of the notes, then how they lie. */
  const pointEntries = (): MenuEntry[] => {
    const arrow = one?.type === 'arrow' && one.bend && !one.locked ? [{ label: 'Let go of the bend', detail: 'The arrow finds its own way again', run: () => { setMenuAt(null); patch(one.id, (it) => { if (it.type === 'arrow') delete it.bend; }); } }] : [];
    const tasks = [...arrow, ...taskEntries(), ...useEntries()], [first, ...rest] = arrangeEntries();
    return tasks.length ? [...tasks, { ...first!, separated: true }, ...rest] : [first!, ...rest];
  };
  const pointAt = (e: ReactMouseEvent, id: string) => { e.preventDefault(); e.stopPropagation(); if (!selected.includes(id)) setSelected([id]); setMenuAt({ x: e.clientX, y: e.clientY }); };
  /** Right-click on the empty board: what can come there. */
  const boardEntries = (point: { x: number; y: number }): MenuEntry[] => {
    const at = toBoard(point.x, point.y);
    const then = (run: () => void) => () => { setBoardAt(null); run(); };
    return [
      { label: 'Add a sticky note', run: then(() => add('sticky', at)) },
      { label: 'Paste', keys: 'Ctrl+V', run: then(() => { focusView(); void pasteAt(at); }) },
      { label: 'Select all', keys: 'Ctrl+A', disabled: !board.items.length, run: then(() => { setSelected(board.items.map((x) => x.id)); focusView(); }) },
    ];
  };
  /** Paste without the keys: the clipboard is read here, and what was copied from a board is known by its words. */
  const pasteAt = async (at: { x: number; y: number }) => {
    const got = await navigator.clipboard?.read?.().catch(() => null);
    if (!got) { setNote('The clipboard could not be read. Ctrl+V pastes too.'); return; }
    for (const item of got) {
      const kind = item.types.find((t) => t.startsWith('image/'));
      if (kind) { const blob = await item.getType(kind); await addPicturesNow.current([new File([blob], `Picture.${kind === 'image/jpeg' ? 'jpg' : 'png'}`, { type: kind })], at); return; }
    }
    const words = await got.find((i) => i.types.includes('text/plain'))?.getType('text/plain').then((b) => b.text()) ?? '';
    pasteNow.current(words, copiedThings && copiedThings.words === words ? copiedThings.items : '', at);
  };
  const patch = (id: string, fn: (it: BoardItem) => void) => change((b) => { const it = b.items.find((x) => x.id === id); if (it) fn(it); });
  const setArrow = (id: string, key: 'line' | 'route' | 'heads', v: string) => patch(id, (it) => {
    if (it.type !== 'arrow') return;
    // The usual way is not written in the file.
    if (key === 'line') { if (v === 'dashed') it.line = 'dashed'; else delete it.line; }
    else if (key === 'route') { delete it.bend; if (v === 'straight') delete it.route; else it.route = v as Exclude<ArrowRoute, 'straight'>; }
    else if (v === 'end') delete it.heads; else it.heads = v as ArrowHeads;
  });
  const setKind = (id: string, v: ShapeKind) => patch(id, (it) => { if (it.type === 'shape') it.shape = v; });
  const setSize = (id: string, v: number) => patch(id, (it) => { if (it.type === 'text') { it.size = v; it.h = Math.max(it.h, Math.round(it.size * 1.6)); } });
  const toggleVoting = () => { setVoting((v) => !v); setSelected([]); setEditing(null); setTool('select'); focusView(); };
  const zoomBy = (by: 1 | -1) => setZoom((z) => (by > 0 ? Math.min(4, Math.round(z * 125) / 100) : Math.max(0.1, Math.round(z * 80) / 100)));
  const picked = board.items.filter((x) => selected.includes(x.id));
  const hint = tool === 'arrow' ? 'Drag from one item to another.' : tool === 'pen' ? 'Draw, and hold still at the end to make it a shape or an arrow.' : tool === 'select' ? 'Drag to move around · Shift-drag to select · Double-click to add' : 'Click to place.';
  /** What the capsule beside the chosen things offers, and where they are; nothing while they are being moved. */
  const chosen = (): Chosen | null => {
    if (tool !== 'select' || !picked.length || voting || presenting !== null || (gesture && gesture.kind !== 'pan' && !('dx' in gesture && !gesture.dx && !gesture.dy))) return null;
    const boxes = picked.flatMap((x): Rect[] => { if (x.type !== 'arrow') { const r = boundsOf(x); return r ? [r] : []; } const run = arrowPath(board, x); return run ? [{ x: run.mid.x, y: run.mid.y, w: 0, h: 0 }] : []; });
    if (!boxes.length) return null;
    const x0 = Math.min(...boxes.map((r) => r.x)), y0 = Math.min(...boxes.map((r) => r.y)) - (picked.some((x) => x.type === 'section') ? 46 : 0), x1 = Math.max(...boxes.map((r) => r.x + r.w)), y1 = Math.max(...boxes.map((r) => r.y + r.h));
    const colored = picked.flatMap((x) => ('color' in x ? [x.color] : []));
    return {
      at: { x: pan.x + x0 * zoom, y: pan.y + y0 * zoom, w: (x1 - x0) * zoom, h: (y1 - y0) * zoom }, count: picked.length, boxes: picked.filter(isBoxed).length, votes: picked.some(votable),
      colors: colored.length > 0, color: colored.length && colored.every((c) => c === colored[0]) ? colored[0]! : null,
      arrow: one?.type === 'arrow' ? one : null, shape: one?.type === 'shape' ? one.shape : null, size: one?.type === 'text' ? one.size : null,
    };
  };
  /** The chosen notes as tasks, each leading back to its own note. */
  const taskEntries = (): MenuEntry[] => {
    const { path, title } = boards.page!;
    const now = new Date();
    const said = wordsToDo(board, new Set(selected)).flatMap(({ item, words }) => tasksSaid(words, now).map((t) => ({ ...t, from: { kind: 'board' as const, id: `${path}#${item}`, title } })));
    if (!said.length || !window.mobius.tasks) return [];
    return [{ label: said.length === 1 ? 'Make a task' : `Make ${said.length} tasks`, run: () => { setMenuAt(null); void makeTasks(said).then(offerUndo); } }];
  };
  /** The words of the chosen notes, as lines for another app. */
  const useEntries = (): MenuEntry[] => {
    const { path, title } = boards.page!;
    const lines = wordsToDo(board, new Set(selected)).flatMap(({ words }) => linesOf(words));
    const only = onlyChosen(board, selected), from = { title, path: `boards/${path}` };
    // As it looks, arrows and all, or only its words.
    return [
      ...(boardBounds(only) ? [{ label: 'Use as a picture in…', run: () => { setMenuAt(null); useIn([{ from, picture: () => pictureOf(only, path, title) }]); } }] : []),
      ...(lines.length ? [{ label: 'Use the words in…', run: () => { setMenuAt(null); useIn([{ from, lines }]); } }] : []),
    ];
  };
  const askEntries = (): MenuEntry[] => {
    const said = picked.filter((x) => 'text' in x && x.text.trim());
    if (!onAsk || !said.length) return [];
    const which = said.slice(0, 12).map((x) => `“${label(x)}” (${x.id})`).join(', ') + (said.length > 12 ? ` and ${said.length - 12} more` : '');
    return [
      ...(said.length > 1 ? [
        { label: 'Sort into themes', run: () => onAsk(`On this board, sort these into themes, each in its own section: ${which}.`, true) },
        { label: 'Sum up in one note', run: () => onAsk(`On this board, add one sticky note that sums up these: ${which}. Leave them where they are.`, true) },
      ] : [
        { label: 'More ideas like this', run: () => onAsk(`On this board, add three sticky notes beside ${which} with new ideas in the same direction.`, true) },
        { label: 'Say it shorter', run: () => onAsk(`On this board, make the words of ${which} shorter, keeping what they mean.`, true) },
      ]),
      ...taskEntries().map((t) => ({ ...t, separated: true })),
      { label: 'Ask something else…', separated: true, run: () => onAsk(`About ${which} on this board: `, false) },
    ];
  };
  const bare = !boardBounds(board);
  const exports: MenuEntry[] = [
    useInEntry(() => ({ from: { title: boards.page!.title, path: `boards/${boards.page!.path}` }, picture: () => pictureOf(board, boards.page!.path, boards.page!.title) }), { disabled: bare, detail: bare ? 'The board is empty' : 'As a picture on a slide, a page or whatever takes one' }),
    canEmail ? { label: 'Email as picture', disabled: bare, ...(bare ? { detail: 'The board is empty' } : {}), run: () => void exportAs('png', true) } : EMAIL_NEEDS_ACCOUNT,
    { label: 'PNG picture', separated: true, disabled: bare, run: () => void exportAs('png') }, { label: 'SVG drawing', disabled: bare, run: () => void exportAs('svg') },
  ];
  const templates: MenuEntry[] = BOARD_TEMPLATES.map((t) => ({ label: t.name, detail: t.line, run: () => insertTemplate(t.id) }));
  const beside = chosen();
  const atFoot = () => { const r = view.current!.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.bottom - 72 }; };
  const lookForToDo = () => {
    const found = thingsToDo(board, new Date());
    setToDo(found.length ? found : null);
    setNote(found.length ? null : 'No things to do found. A note counts when it says a day, has a box to tick, or is in a section called To do.');
  };
  const addToDo = () => {
    const { path, title } = boards.page!;
    void makeTasks((toDo ?? []).map(({ item, ...t }) => ({ ...t, from: { kind: 'board' as const, id: `${path}#${item}`, title } }))).then(offerUndo);
    setToDo(null);
  };
  const things: MenuEntry[] = window.mobius.tasks ? [{ label: 'Find things to do', detail: 'In the notes, for you to add to Tasks', separated: true, run: lookForToDo }] : [];
  const more: MenuEntry[] = [
    { label: 'Section', keys: 'F', run: () => { setTool('section'); focusView(); } },
    { label: 'Add a layout…', run: () => setTemplatesAt(atFoot()) },
    { label: 'Vote', checked: voting, separated: true, run: toggleVoting },
    { label: 'Timer…', run: () => setTimerAt(atFoot()) },
    { label: 'Present', disabled: !sections.length, ...(sections.length ? {} : { detail: 'Add a section first' }), run: () => show(0) },
    ...things,
  ];
  const ink = (c: BoardColor) => (c === 'ink' ? 'var(--ink)' : BOARD_COLORS[c].edge);

  return (
    <section className="canvas-page" onFocusCapture={() => { typing.current = null; }} aria-label="Whiteboard" data-tool={tool} data-one data-desk data-voting={voting || undefined} data-presenting={presenting !== null || undefined}>
      <ToolbarUndoFrom canUndo={history.canUndo} canRedo={history.canRedo} />
      <WhiteboardBar timer={startTimer} tools={TOOLS} tool={tool} onTool={(t) => { setTool(t); focusView(); }} onPicture={() => picker.current?.click()} voting={voting} onVote={toggleVoting} sections={sections.length} onPresent={() => show(0)} onTimeUp={() => setNote("Time's up.")}
        name={[{ label: 'Boards as pictures', run: onAll }, { label: 'Add a layout…', run: () => { const r = view.current!.getBoundingClientRect(); setTemplatesAt({ x: r.left + 16, y: r.top + 60 }); } }]} share={exports} more={[...templates, { label: 'Timer', run: () => setTimerAt(atFoot()) }, ...things]} />
      <div
        className="canvas-view"
        ref={view}
        role="application"
        aria-label="Whiteboard"
        aria-roledescription="whiteboard"
        tabIndex={0}
        onPointerDown={pressEmpty}
        onMouseDown={(e) => { if (placed.current) { placed.current = false; e.preventDefault(); } }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
        onDrop={(e) => { const files = Array.from(e.dataTransfer.files); if (files.length) { e.preventDefault(); void addPictures(files, toBoard(e.clientX, e.clientY)); } }}
        onContextMenu={(e) => { if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('canvas-world')) return; e.preventDefault(); if (voting || presenting !== null) return; setSelected([]); setEditing(null); setBoardAt({ x: e.clientX, y: e.clientY, when: e.timeStamp }); }}
        onDoubleClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('canvas-world')) add('sticky', toBoard(e.clientX, e.clientY)); }}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            const rect = e.currentTarget.getBoundingClientRect();
            const z = Math.max(0.1, Math.min(4, zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
            const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
            setPan({ x: cx - ((cx - pan.x) * z) / zoom, y: cy - ((cy - pan.y) * z) / zoom });
            setZoom(Math.round(z * 100) / 100);
          } else setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY }));
        }}
        style={{ backgroundPosition: `${pan.x}px ${pan.y}px`, backgroundSize: `${24 * zoom}px ${24 * zoom}px` }}
      >
        <div className="canvas-world" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
          <svg className="canvas-lines" aria-hidden="true">
            <defs>
              <marker id="canvas-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" /></marker>
            </defs>
            {board.items.map((it) => {
              if (it.type === 'ink') {
                const d = it.points.map((p, i) => `${i ? 'L' : 'M'}${p[0] + (gesture?.kind === 'move' && gesture.ids.includes(it.id) ? gesture.dx : 0)} ${p[1] + (gesture?.kind === 'move' && gesture.ids.includes(it.id) ? gesture.dy : 0)}`).join(' ');
                return <path key={it.id} className="canvas-ink" d={d} stroke={ink(it.color)} data-selected={selected.includes(it.id) || undefined} data-proposed={changed.has(it.id) || undefined} />;
              }
              if (it.type !== 'arrow') return null;
              const run = runs.get(it.id);
              if (!run) return null;
              const heads = it.heads ?? 'end';
              return <path key={it.id} className="canvas-arrow" d={run.d} data-route={it.route ?? 'straight'} markerEnd={heads === 'none' ? undefined : 'url(#canvas-head)'} markerStart={heads === 'both' ? 'url(#canvas-head)' : undefined} data-line={it.line} data-selected={selected.includes(it.id) || undefined} data-proposed={changed.has(it.id) || undefined} />;
            })}
            {gesture?.kind === 'ink' && gesture.made && <SketchLine sketch={gesture.made} board={board} color={ink(paint)} />}
            {gesture?.kind === 'ink' && <path className="canvas-ink" data-made={gesture.made ? true : undefined} d={gesture.points.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ')} stroke={ink(paint)} />}
            {linkStart && gesture?.kind === 'link' && <line className="canvas-arrow" data-drawing x1={linkStart.x} y1={linkStart.y} x2={gesture.x} y2={gesture.y} markerEnd="url(#canvas-head)" />}
          </svg>
          {[...board.items].sort((a, b) => (a.type === 'section' ? 0 : 1) - (b.type === 'section' ? 0 : 1)).map((it) => {
            if (it.type === 'ink') {
              const b = boundsOf(it)!;
              const off = gesture?.kind === 'move' && gesture.ids.includes(it.id) ? gesture : { dx: 0, dy: 0 };
              return <div key={it.id} className="canvas-hit" data-item={it.id} aria-label={NAMES.ink} data-selected={selected.includes(it.id) || undefined} style={{ left: b.x - 6 + off.dx, top: b.y - 6 + off.dy, width: b.w + 12, height: b.h + 12 }} onPointerDown={(e) => pressItem(e, it)} onContextMenu={(e) => pointAt(e, it.id)} />;
            }
            if (it.type === 'arrow') {
              const run = runs.get(it.id);
              if (!run) return null;
              const mx = run.mid.x, my = run.mid.y;
              return (
                <button key={it.id} type="button" className="canvas-arrow-label" data-item={it.id} data-empty={!it.text || undefined} data-selected={selected.includes(it.id) || undefined} data-proposed={changed.has(it.id) || undefined} aria-label={`Arrow${it.text ? `: ${it.text}` : ''}`} title={it.locked || selected.includes(it.id) ? undefined : 'Drag to pull the arrow aside'} style={{ left: mx, top: my }} onPointerDown={(e) => pressItem(e, it)} onContextMenu={(e) => pointAt(e, it.id)}>
                  {it.text}
                </button>
              );
            }
            const isEditing = editing === it.id;
            return (
              <div
                key={it.id}
                className="canvas-item"
                data-item={it.id}
                data-type={it.type}
                data-shape={it.type === 'shape' ? it.shape : undefined}
                data-color={'color' in it ? it.color : undefined}
                data-locked={it.locked || undefined}
                data-fresh={fresh.includes(it.id) || undefined}
                data-showing={presenting !== null && sections[presenting]?.id === it.id ? true : undefined}
                data-selected={selected.includes(it.id) || undefined}
                data-proposed={changed.has(it.id) || undefined}
                role="button"
                tabIndex={-1}
                aria-label={`${NAMES[it.type]}: ${it.text || 'empty'}${it.type === 'sticky' && it.by ? `, by ${it.by === ownName() ? 'you' : it.by}` : ''}`}
                style={fresh.includes(it.id) ? { ...boxStyle(it), '--nth': fresh.indexOf(it.id) } as CSSProperties : boxStyle(it)}
                onPointerDown={(e) => pressItem(e, it)}
                onDoubleClick={(e) => { e.stopPropagation(); setSelected([it.id]); setEditing(it.id); }}
                onContextMenu={(e) => pointAt(e, it.id)}
              >
                {it.type === 'image' && <BoardPicture board={boards.page!.path} src={it.src} label={it.text || 'Picture'} />}
                {votable(it) && it.votes ? <span className="canvas-votes" aria-label={`${it.votes} ${it.votes === 1 ? 'vote' : 'votes'}`}>{it.votes}</span> : null}
                {it.locked && <span className="canvas-lock" aria-label="Locked" title="Locked: unlock it from Arrange to move it" />}
                {it.type === 'shape' && SHAPE_OUTLINES[it.shape] && <svg className="canvas-diamond" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={SHAPE_OUTLINES[it.shape]} vectorEffect="non-scaling-stroke" /></svg>}
                {isEditing ? (
                  <textarea
                    className="canvas-edit"
                    aria-label={`${NAMES[it.type]} text`}
                    autoFocus
                    defaultValue={it.text}
                    onFocus={(e) => e.currentTarget.select()}
                    onPointerDown={(e) => e.stopPropagation()}
                    onBlur={(e) => { if (e.currentTarget.value !== it.text) setText(it.id, e.currentTarget.value); setEditing(null); }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.currentTarget.blur(); view.current?.focus(); }
                    }}
                  />
                ) : it.type === 'image' ? (it.text ? <span className="canvas-caption">{it.text}</span> : null) : (
                  <span className={it.type === 'section' ? 'canvas-section-title' : 'canvas-text'}>{it.text}</span>
                )}
                {it.type === 'sticky' && it.by && <span className="board-by">{it.by === ownName() ? 'You' : it.by}</span>}
                {one?.id === it.id && !isEditing && !it.locked && <span className="canvas-handle" aria-hidden="true" style={{ width: 10 / zoom, height: 10 / zoom, right: -6 / zoom, bottom: -6 / zoom }} onPointerDown={(e) => { e.stopPropagation(); setGesture({ kind: 'resize', id: it.id, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0 }); }} />}
              </div>
            );
          })}
          {marquee && <div className="canvas-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
        </div>
        {count === 0 && tool === 'select' && (
          <div className="canvas-empty">
            <p>Double-click anywhere to add a sticky note.</p>
            <p>Or ask Mobius to start the board for you, or start from a template:</p>
            <div className="canvas-templates" role="group" aria-label="Templates" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
              {BOARD_TEMPLATES.map((t) => <button key={t.id} type="button" className="btn" title={t.line} onClick={() => insertTemplate(t.id)}>{t.name}</button>)}
            </div>
          </div>
        )}
        {(changed.size > 0 || removed.length > 0) && (
          <div className="design-review canvas-review" role="group" aria-label="Mobius's change" onPointerDown={(e) => e.stopPropagation()}>
            <span className="review-dot" aria-hidden="true" />
            <span>{reviewText(changed.size, removed.length)}{review && <WhyThis conversation={review.conversation} />}</span>
            <ReviewActions onKeep={keep} onDiscard={discard} />
          </div>
        )}
        {voting && (
          <div className="canvas-voting" role="group" aria-label="Voting" onPointerDown={(e) => e.stopPropagation()}>
            <span>Click an idea to give it a dot. Shift-click takes one back.</span>
            <button type="button" className="btn" aria-haspopup="menu" onClick={() => setTimerAt(atFoot())}>Timer</button>
            {voteResults(board).length > 0 && <button type="button" className="btn" onClick={() => change(clearVotes)}>Clear votes</button>}
            <button type="button" className="btn btn-primary" onClick={() => setVoting(false)}>Done</button>
          </div>
        )}
        {presenting !== null && sections[presenting] && (
          <div className="canvas-present" role="group" aria-label="Presenting" onPointerDown={(e) => e.stopPropagation()}>
            <button type="button" className="strip-btn" aria-label="Previous section" disabled={presenting === 0} onClick={() => show(presenting - 1)}>‹</button>
            <span className="canvas-present-title">{sections[presenting]!.text || 'Section'}</span>
            <span className="muted">{presenting + 1} of {sections.length}</span>
            <button type="button" className="strip-btn" aria-label="Next section" disabled={presenting === sections.length - 1} onClick={() => show(presenting + 1)}>›</button>
            <button type="button" className="btn" onClick={() => { setPresenting(null); fit(); }}>Done</button>
          </div>
        )}
        <span className="sr-only" role="status">{gesture?.kind === 'ink' && gesture.made ? sketchSays(gesture.made) : ''}</span>
        {beside && <BoardChosen room={76} chosen={beside} shapes={SHAPES} arrange={arrangeEntries()} ask={askEntries()} onDelete={remove} onColor={recolor} onTidy={() => change((b) => tidyItems(b, new Set(selected)))}
          onVote={(by) => change((b) => { for (const x of picked) vote(b, x.id, by); })} onLabel={(text) => one && setText(one.id, text)}
          onShape={(v) => one && setKind(one.id, v)} onSize={(v) => one && setSize(one.id, v)} onArrow={(key, v) => one && setArrow(one.id, key, v)} />}
        {!voting && presenting === null && <BoardFoot tools={TOOLS} tool={tool} onTool={(t) => { setTool(t); focusView(); }} onPicture={() => picker.current?.click()} more={more} shapes={SHAPES} shape={shape} paint={paint} route={route} onShape={setShape} onColor={setPaint} onRoute={setRoute} />}
        {toDo && presenting === null && <BoardToDo notes={board.items.filter((x) => x.type === 'sticky').length} found={toDo} onAdd={addToDo} onLeave={() => { setToDo(null); focusView(); }} />}
        {presenting === null && <BoardZoom zoom={zoom} onZoom={zoomBy} onFit={fit} />}
        <div className="canvas-hint" aria-hidden="true">{voting || presenting !== null || (tool !== 'select') !== true ? '' : hint}</div>
      </div>
      <input ref={picker} type="file" accept="image/*" multiple hidden aria-label="Pictures to add" onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; if (files.length) void addPictures(files, centre()); }} />
      {boardAt && <PointMenu key={boardAt.when} x={boardAt.x} y={boardAt.y} label="Board" onClose={() => setBoardAt(null)} entries={boardEntries(boardAt)} />}
      {menuAt && <PointMenu x={menuAt.x} y={menuAt.y} label="Arrange" onClose={() => setMenuAt(null)} entries={pointEntries()} />}
      {templatesAt && <PointMenu x={templatesAt.x} y={templatesAt.y} label="Templates" onClose={() => setTemplatesAt(null)} entries={templates} />}
      {timerAt && <PointMenu x={timerAt.x} y={timerAt.y} label="Timer" onClose={() => setTimerAt(null)} entries={TIMER_MINUTES.map((m) => ({ label: m === 1 ? '1 minute' : `${m} minutes`, run: () => { setTimerAt(null); startTimer.current(m); } }))} />}
      {exportAt && <PointMenu x={exportAt.x} y={exportAt.y} label="Export" onClose={() => setExportAt(null)} entries={exports} />}
      {note && <div className="canvas-note ui-undo" role="status"><span className="ui-undo-text">{note}</span></div>}
      <PanelTab id="inspector" name="Inspector" shown={false} beside={null} title={one ? label(one) : undefined}
        onSay={onAsk && one ? (words) => onAsk(`On this board, change the item with id ${one.id}: "${words}". Leave everything else as it is.`, true) : undefined}>
        <WhiteboardInspector onChange={change} board={board} selected={selected} onText={setText} onBox={(id, key, v) => change((b) => { const it = b.items.find((x) => x.id === id); if (it && isBoxed(it)) it[key] = key === 'w' || key === 'h' ? Math.max(16, v) : v; }, `${key} ${id}`)} />
      </PanelTab>
    </section>
  );
}

/** What the pen's stroke has become, drawn over it until the pen is let go. */
function SketchLine({ sketch: s, board, color }: { sketch: Sketch; board: Board; color: string }) {
  const at = { className: 'canvas-sketch', stroke: color, style: { color } } as const;
  if (s.kind === 'line') return <path {...at} d={`M${s.points[0].join(' ')}L${s.points[1].join(' ')}`} />;
  if (s.kind === 'arrow') { const run = arrowPath(board, { id: '', type: 'arrow', from: s.from, to: s.to, text: '', ...(s.bent ? { route: 'curve' as const } : {}) }); return run && <path {...at} d={run.d} markerEnd="url(#canvas-head)" />; }
  const { x, y, w, h } = s.box;
  if (s.kind === 'section') return <rect {...at} x={x} y={y} width={w} height={h} rx={18} data-section />;
  if (s.shape === 'ellipse') return <ellipse {...at} cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} />;
  return s.shape === 'rect' ? <rect {...at} x={x} y={y} width={w} height={h} rx={10} /> : <path {...at} d={`M${x + w / 2} ${y}L${x + w} ${y + h / 2}L${x + w / 2} ${y + h}L${x} ${y + h / 2}Z`} />;
}

/** An arrow with its middle pulled this far from where it is; pulled back into line, it lets go and is as its route says. */
function pull(board: Board, arrow: Arrow, dx: number, dy: number, near: number): Arrow {
  const { bend: _bend, ...free } = arrow, now = arrowPath(board, arrow), straight = arrowPath(board, free), a = board.items.find((x) => x.id === arrow.from), b = board.items.find((x) => x.id === arrow.to);
  if (!now || !straight || !a || !b || !isBoxed(a) || !isBoxed(b)) return arrow;
  const x = now.mid.x + dx, y = now.mid.y + dy;
  if (Math.hypot(x - straight.mid.x, y - straight.mid.y) < near) delete arrow.bend;
  else arrow.bend = [Math.round(x - (a.x + a.w / 2 + b.x + b.w / 2) / 2), Math.round(y - (a.y + a.h / 2 + b.y + b.h / 2) / 2)];
  return arrow;
}

const label = (item: BoardItem) => (item.type === 'ink' || !item.text.trim() ? NAMES[item.type] : item.text.trim().split('\n')[0]!.slice(0, 40));

/** The Inspector panel: what the one selected item is and where it sits, or what the board holds. */
export function WhiteboardInspector({ onChange, board, selected, onText, onBox }: {
  onChange?: (fn: (b: Board) => void) => void;
  board: Board;
  selected: readonly string[];
  onText: (id: string, text: string) => void;
  onBox: (id: string, key: 'x' | 'y' | 'w' | 'h', value: number) => void;
}) {
  const one = selected.length === 1 ? board.items.find((x) => x.id === selected[0]) ?? null : null;
  const [all, setAll] = useState(false);
  if (one && onChange && !all && one.type !== 'arrow') return <BoardCard key={one.id} board={board} item={one} onChange={onChange} onAll={() => setAll(true)} />;
  if (!one) {
    const counts = (Object.keys(NAMES) as BoardItem['type'][]).map((t) => [t, board.items.filter((x) => x.type === t).length] as const).filter(([, n]) => n > 0);
    return (
      <div className="canvas-inspector" aria-label={selected.length ? `${selected.length} items` : 'This board'}>
        <strong>{selected.length ? `${selected.length} items selected` : 'This board'}</strong>
        {counts.length ? <dl className="canvas-inspector-facts">{counts.map(([t, n]) => <div key={t}><dt>{NAMES[t]}</dt><dd>{n}</dd></div>)}</dl> : <p className="muted">Nothing on the board yet.</p>}
        {!selected.length && voteResults(board).length > 0 && (
          <div className="canvas-inspector-votes">
            <span>Most votes</span>
            <ol aria-label="Most votes">{voteResults(board).slice(0, 10).map((x) => <li key={x.id}><span>{label(x)}</span><span className="canvas-votes" aria-hidden="true">{x.votes}</span></li>)}</ol>
          </div>
        )}
        {!selected.length && counts.length > 0 && <p className="muted">Select an item to see and change it here.</p>}
      </div>
    );
  }
  const name = (id: string) => { const it = board.items.find((x) => x.id === id); return it ? label(it) : 'Missing'; };
  const links = board.items.filter((x) => x.type === 'arrow' && (x.from === one.id || x.to === one.id)).length;
  return (
    <div className="canvas-inspector" aria-label={`About ${NAMES[one.type]}`}>
      <strong>{NAMES[one.type]}</strong>
      {one.type !== 'ink' && (
        <label className="canvas-inspector-field">
          <span>{one.type === 'arrow' ? 'Label' : 'Text'}</span>
          <textarea rows={one.type === 'arrow' ? 1 : 3} value={one.text} maxLength={4000} data-own-undo="" onChange={(e) => onText(one.id, e.target.value)} />
        </label>
      )}
      {isBoxed(one) && (
        <div className="canvas-inspector-box">
          {(['x', 'y', 'w', 'h'] as const).map((k) => (
            <label key={k} className="canvas-inspector-field">
              <span>{k === 'x' ? 'X' : k === 'y' ? 'Y' : k === 'w' ? 'Width' : 'Height'}</span>
              <input type="number" value={one[k]} onChange={(e) => { const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v)) onBox(one.id, k, Math.round(v)); }} />
            </label>
          ))}
        </div>
      )}
      <dl className="canvas-inspector-facts">
        {one.type === 'arrow' ? (
          <>
            <div><dt>From</dt><dd>{name(one.from)}</dd></div>
            <div><dt>To</dt><dd>{name(one.to)}</dd></div>
          </>
        ) : (
          <>
            {'color' in one && <div><dt>Color</dt><dd>{one.color}</dd></div>}
            {one.type === 'sticky' && one.by && <div><dt>Written by</dt><dd>{one.by}</dd></div>}
            {votable(one) && <div><dt>Votes</dt><dd>{one.votes ?? 0}</dd></div>}
            {one.type === 'ink' ? <div><dt>Points</dt><dd>{one.points.length}</dd></div> : <div><dt>Arrows</dt><dd>{links}</dd></div>}
          </>
        )}
      </dl>
      {one.type !== 'arrow' && <AllSettings all onAll={setAll} />}
    </div>
  );
}
