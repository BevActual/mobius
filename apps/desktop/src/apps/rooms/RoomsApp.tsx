/**
 * Rooms (docs/design/new-apps.md): a house or flat drawn as walls on a plan, with doors and windows set into them and
 * the rooms they close round named, measured and floored; the same home seen in 3D, saved as a plan, a picture or
 * glTF, or opened in 3D to stage and render. The file is rooms-format.ts; what is worked out from it, rooms-plan.ts.
 */
import { APP_SETTING_EVENT } from '../../settings/app-settings';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { withSteps, isNotesFailure } from '@mobius/shared';
import { onCommand } from '../../common/basics/commands';
import { NotesSidebar, newItemIn, startPage, type SidebarWords } from '../../common/library/NotesSidebar';
import { EmptyState } from '../../common/basics/EmptyState';
import { exampleStart } from '../../common/library/examples';
import { SvgPreview } from '../../common/library/StartChoices';
import { HOME_STARTS } from './home-starts';
import { useUndo } from '../../common/basics/useUndo';
import type { NotesState } from '../../common/library/useNotes';
import { AppMenu, BAR_ICONS, Button, Dialog, Menu, OneBarEnd, OneBarTools, OneTool, FootTools, PanelTab, Segmented, TextRow, ToolbarControls, ToolbarUndoFrom, useNoSide, useOneBar, useShowPanelTab, useToolbarTabs, ValueRow, type BarTool, type MenuEntry, type ToolList } from '../../ui';
import { DOOR, FLOORS, FLOOR_DEFAULT, ROOF, ROOF_COLOURS, STAIR, WALL_HEIGHT, WINDOW, freshId, parseHome, wallLength, writeHome, type Home, type Level, type Opening, type OpeningKind, type Roof, type RoofKind, type Stair, type StairShape, type Vec2, type Wall } from './rooms-format';
import {
  FOOT, ROOMS_UNITS_KEY, areaWords, arcPath, readRoomsUnits, roomsUnits, setRoomsUnits, type RoomsUnits, boundsOf, lengthMark, lengthWords, sizeWords, openingMarks, pathOf, planSvg, spanOf, summaryOf, totalsOf, wallOutline,
} from './rooms-plan';
import { EPS, frameOf, inside, nearOnSegment, roomsOf, type Room } from './rooms-walls';
import { toScene, wallsInTheWay } from './rooms-scene';
import { besideWalls, layStairs, levelAbove, onStairs, stairMarks, stairsOn } from './rooms-stairs';
import { eavesOn } from './rooms-roofs';
import { openingsWorkbook, shoppingWorkbook } from './rooms-lists';
import { footprint, measureAt, saidAcross, softPath } from './rooms-space';
import { PIECE_COLOURS, PieceCard } from './PieceCard';
import { Num } from './RoomsFields';
import { WalkAround } from './WalkAround';
import { useCovered } from './useCovered';
import type { SheetStart } from '../../common/library/starts';
import { FOV, VIEWS, framing, type Camera } from '../cad/cad-view';
import { PICTURE, SceneRenderer, cameraFrame, geometryCache, throughCamera } from '../3d/scene-view';
import { geometryOf, writeScene, type SceneDoc, type Vec3 } from '../3d/scene-format';
import { homeGlb, homePicture, homeShape, surfaceBytes } from './rooms-give';
import { useInEntry } from '../../common/between/handing';
import { FURNITURE, FURNITURE_GROUPS, FURNITURE_KINDS, againstWall, onPiece, planParts, toneColour, turned, type FurnitureKind, type Piece } from './rooms-furniture';
import { SceneRendered } from '../3d/SceneRendered';
import { warmTracer } from '../3d/scene-trace-gl';
import { useDraw } from '../../common/basics/useDraw';
import { PictureMaker, renderShape } from '../3d/scene-render';
import { surfacePicture } from './rooms-surfaces';
import { FIRST_LIGHT, LAST_LIGHT, atHour, daylight, hourWords } from './rooms-day';
import { Slider } from '../../ui/Slider';
import './rooms-app.css';

export const ROOMS_WORDS: SidebarWords = {
  app: 'Rooms', group: 'folder', groups: 'Folders', item: 'home', items: 'homes', defaultGroup: 'Homes',
  about: 'Homes are kept as JSON files in your workspace: walls, doors, windows and room names in meters, so Mobius can read and change them too.',
};

export function RoomsSidebar(props: { rooms: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { rooms, ...rest } = props;
  return <NotesSidebar notes={rooms} words={ROOMS_WORDS} {...rest} />;
}

type Tool = 'select' | 'wall' | 'door' | 'window' | 'stairs' | 'furniture' | 'measure';
const TOOLS: { id: Tool; label: string; key: string; title: string; icon: ReactNode }[] = [
  { id: 'select', label: 'Select', key: 'V', title: 'Choose and move walls, doors, windows, stairs and room names (V)', icon: <path d="M5 3l10 6-4.5 1.2L13 16l-2 1-2.4-5.7L5 14z" /> },
  { id: 'wall', label: 'Wall', key: 'W', title: 'Draw walls: click each corner, Esc or double-click to stop (W)', icon: <><path d="M3 15V5h14" /><path d="M3 15h4M3 11h4M3 7h4M7 5v4M11 5v4M15 5v4" opacity="0.5" /></> },
  { id: 'door', label: 'Door', key: 'D', title: 'Put a door in a wall: click the wall (D)', icon: <><path d="M3 16h14" /><path d="M6 16V6M6 6a10 10 0 0 1 10 10" strokeDasharray="2 1.5" /></> },
  { id: 'window', label: 'Window', key: 'N', title: 'Put a window in a wall: click the wall (N)', icon: <><rect x="3" y="8" width="14" height="4" /><path d="M3 10h14" /></> },
  { id: 'stairs', label: 'Stairs', key: 'S', title: 'Put stairs to the level above: click where they go (S)', icon: <path d="M3 16h3.500v-3H10v-3h3.500V7H17V4" /> },
];
const ROOMS_TABS = [{ id: 'home', label: 'Draw', key: 'D' }, { id: 'make', label: 'Make', key: 'K' }] as const;
function RoomsTabs() { useToolbarTabs(ROOMS_TABS); return null; }
const SOFA = <path d="M3 15v-5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v5M3 12h14M5 8V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2M4 15v1.500M16 15v1.500" />;
const RENDERED = <><circle cx="10" cy="10" r="6.500" /><path d="M6.200 8.200a4.500 4.500 0 0 1 3-2.400" /><path d="M4.500 13.500c3.500 1.800 8.500 1 11-3" /></>;
const INSIDE = <><path d="M3 16V6l7-3 7 3v10" opacity="0.5" /><path d="M3 16h14M3 12.500h14M8 16v-3.500" /></>;
const LEVELS = <path d="m10 3.500 7 3.500-7 3.500L3 7zM3 10.500l7 3.500 7-3.500M3 13.500l7 3.500 7-3.500" />;
/** The furniture most homes are filled with, at the foot of the plan; Find has all of it. */
const AT_HAND: readonly (readonly [FurnitureKind, string])[] = [['sofa', 'Sofa'], ['double-bed', 'Bed'], ['table', 'Table'], ['chair', 'Chair'], ['shelves', 'Shelf'], ['floor-lamp', 'Lamp'], ['plant', 'Plant']];
/** A piece as the plan draws it, small enough for a tool. */
function PieceIcon({ kind }: { kind: FurnitureKind }) {
  const { w, d, h } = FURNITURE[kind], k = 15 / Math.max(w, d, 0.6);
  return <svg viewBox="0 0 20 20" aria-hidden="true">{planParts({ id: '', level: '', kind, at: [0, 0], w: Math.max(w, 0.3) * k, d: Math.max(d, 0.3) * k, h, turn: 0 }).map((p, i) => <path key={i} d={`M${p.outline.map(([x, y]) => `${(10 + x).toFixed(1)} ${(10 - y).toFixed(1)}`).join('L')}Z`} />)}</svg>;
}
/** Pieces whose cushions are of the piece's own cloth. */
const CUSHIONED: ReadonlySet<FurnitureKind> = new Set<FurnitureKind>(['sofa', 'armchair']);
const RULER = <><rect x="1.500" y="6.500" width="17" height="7" rx="1.200" transform="rotate(-45 10 10)" /><path d="m6.600 9.500 1.500 1.500M9 7.100l2.100 2.100M11.400 4.700l1.500 1.500" /></>;
/** The column at the right the chosen piece's settings and the small picture stand in, and the smallest stage that has room for the picture. */
const ASIDE = 296, AROUND_FROM = [900, 620] as const;
const FIND = <><circle cx="9" cy="9" r="5" /><path d="m12.800 12.800 3.700 3.700" /></>;
const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;

/** The plan on screen: `k` pixels a metre, the page's origin at (x, y) pixels. */
interface PlanView { x: number; y: number; k: number }
type Chosen = { kind: 'wall' | 'opening' | 'piece' | 'stairs'; id: string } | { kind: 'room'; at: Vec2 } | null;
type Gesture =
  | { kind: 'pan'; sx: number; sy: number; view: PlanView; moved: boolean }
  | { kind: 'wall'; id: string; start: Vec2; moved: boolean }
  | { kind: 'end'; id: string; end: 'a' | 'b'; moved: boolean }
  | { kind: 'opening'; id: string; moved: boolean }
  | { kind: 'label'; id: string; start: Vec2; at0: Vec2; moved: boolean }
  | { kind: 'stairs'; id: string; start: Vec2; at0: Vec2; moved: boolean }
  | { kind: 'piece'; id: string; start: Vec2; at0: Vec2; turn0: number; moved: boolean };

const GRID = 0.05;
const snapGrid = (v: number, step = GRID) => Math.round(v / step) * step;
const same = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < EPS;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Every wall end on the level at `p`: moving a corner moves all the walls that meet there. */
function endsAt(home: Home, level: string, p: Vec2, but?: string): { id: string; end: 'a' | 'b' }[] {
  return home.walls.filter((w) => w.level === level && w.id !== but).flatMap((w) => [...(same(w.a, p) ? [{ id: w.id, end: 'a' as const }] : []), ...(same(w.b, p) ? [{ id: w.id, end: 'b' as const }] : [])]);
}
/** Doors and windows kept inside their wall after it changes length. */
function keepOpenings(home: Home, wallId: string) {
  const w = home.walls.find((x) => x.id === wallId);
  if (!w) return;
  const len = wallLength(w);
  for (const o of home.openings) if (o.wall === wallId) { o.width = Math.min(o.width, Math.max(0.1, len)); o.at = Math.min(Math.max(o.at, o.width / 2), Math.max(o.width / 2, len - o.width / 2)); }
}
/** Walls shorter than a centimetre are taken away, with their openings. */
function dropTiny(home: Home) {
  const gone = new Set(home.walls.filter((w) => wallLength(w) < 0.01).map((w) => w.id));
  if (!gone.size) return;
  home.walls = home.walls.filter((w) => !gone.has(w.id));
  home.openings = home.openings.filter((o) => !gone.has(o.wall));
}

/** What Mobius is asked when the person says what to draw or change. */
export function roomsPrompt(words: string, home: Home, level: Level | undefined, chosen: string | null = null): string {
  const rooms = home.levels.flatMap((l) => roomsOf(home, l.id).map((r) => `${r.label?.name ?? 'an unnamed room'} (${l.name}, ${areaWords(r.area)})`));
  return [
    `Change this home: "${words.trim()}".`,
    `It has ${summaryOf(home)}${rooms.length ? `: ${rooms.join(', ')}` : ''}.`,
    level ? `The level shown is ${level.name} (id ${level.id}).` : '',
    chosen ? `Chosen: ${chosen}.` : '',
    'Read skills.read app:rooms for the file format, then change the walls, openings, room names, stairs and roof in the file. Meters, x east, y north; walls meet where their ends touch. Keep the ids of things you leave alone.',
  ].filter(Boolean).join(' ');
}
export const ROOMS_IDEAS = [
  'A two-bedroom apartment of about 70 m² with an open kitchen and living room',
  'Split the living room with a wall and a door to make a study',
  'Add a window to every outside wall that has none',
  'A first floor above the ground floor with three bedrooms and a bathroom, stairs up to it and a gable roof',
];

export function RoomsView({ rooms: notes, onAsk, onOpenScene, onSheet }: { rooms: NotesState; onAsk?: (prompt: string) => void; onOpenScene?: (path: string, title: string) => void; /** Makes a workbook in Sheets and opens it. */ onSheet?: (start: SheetStart) => void }) {
  const path = notes.page?.path ?? null;
  const parsed = useMemo(() => (notes.page ? parseHome(notes.text) : null), [notes.page, notes.text]);
  const home = parsed && 'home' in parsed ? parsed.home : null;
  const one = useOneBar(), foot = useNoSide(), showPanel = useShowPanelTab();
  const [levelId, setLevelId] = useState<string | null>(null);
  const level = home?.levels.find((l) => l.id === levelId) ?? home?.levels[0];
  const [tool, setTool] = useState<Tool>('select');
  /** The furniture the Furniture tool puts down. */
  const [placing, setPlacing] = useState<FurnitureKind>('sofa');
  /** How the Stairs tool turns them. */
  const [stairTurn, setStairTurn] = useState(0);
  const [show, setShow] = useState<'plan' | '3d'>('plan');
  const [chosen, setChosen] = useState<Chosen>(null);
  const [view, setView] = useState<PlanView | null>(null);
  const [size, setSize] = useState<[number, number]>([800, 600]);
  const [hover, setHover] = useState<{ p: Vec2; snapped: 'corner' | 'wall' | 'grid' | 'free' } | null>(null);
  /** The corner the wall being drawn starts from, and where this run of walls began (clicking it again closes the run). */
  const [chain, setChain] = useState<{ from: Vec2; first: Vec2 } | null>(null);
  const [typed, setTyped] = useState('');
  /** What the Measure tool has between its two ends; `done` once the second is set. */
  const [measured, setMeasured] = useState<{ a: Vec2; b: Vec2; done: boolean } | null>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [draft, setDraft] = useState<Home | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  // Metres or feet and inches, for what is shown; files keep metres. Settings > Rooms changes it too.
  const [units, setUnitsState] = useState<RoomsUnits>(() => { const u = readRoomsUnits(); setRoomsUnits(u); return u; });
  const setUnits = (u: RoomsUnits) => {
    try { window.localStorage.setItem(ROOMS_UNITS_KEY, u); } catch { /* Not kept. */ }
    setRoomsUnits(u);
    setUnitsState(u);
  };
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<string>).detail === ROOMS_UNITS_KEY) { const u = readRoomsUnits(); setRoomsUnits(u); setUnitsState(u); } };
    window.addEventListener(APP_SETTING_EVENT, on);
    return () => window.removeEventListener(APP_SETTING_EVENT, on);
  }, []);
  const svg = useRef<SVGSVGElement>(null);
  const root = useRef<HTMLElement>(null);
  const covered = useCovered(root, foot, path);
  useEffect(() => { setChosen(null); setChain(null); setTyped(''); setMeasured(null); setView(null); setLevelId(null); setDraft(null); setGesture(null); }, [path]);
  useEffect(() => { if (tool !== 'measure') setMeasured(null); }, [tool]);
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 4000); return () => window.clearTimeout(t); }, [note]);

  const history = useUndo('rooms', path, notes.text, notes.edit);
  /** `live` shows the change without keeping it, while a number is dragged. */
  const change = useCallback((fn: (h: Home) => void, live?: boolean) => {
    if (!home) return;
    const next = structuredClone(home);
    fn(next);
    dropTiny(next);
    setDraft(live ? next : null);
    if (live) return;
    const text = writeHome(next);
    if (text === notes.text) return;
    history.record(notes.text, text);
    notes.edit(text);
  }, [home, notes, history]);
  const historyNow = useRef(history);
  historyNow.current = history;
  useEffect(() => {
    const offUndo = onCommand('undo', () => { historyNow.current.undo(); });
    const offRedo = onCommand('redo', () => { historyNow.current.redo(); });
    return () => { offUndo(); offRedo(); };
  }, []);

  const shown = draft ?? home;
  const lv = level?.id ?? 'l1';
  const roomList = useMemo(() => (shown ? roomsOf(shown, lv) : []), [shown, lv]);
  const stairsHere = useMemo(() => (shown ? stairsOn(shown, lv) : []), [shown, lv]);
  const eaves = useMemo(() => (shown ? eavesOn(shown, lv) : []), [shown, lv]);
  const below = useMemo(() => {
    if (!shown || !level) return null;
    const under = [...shown.levels].filter((l) => l.z < level.z).sort((a, b) => b.z - a.z)[0];
    return under ? shown.walls.filter((w) => w.level === under.id) : null;
  }, [shown, level]);

  // The plan's size on screen, and its first fit.
  useEffect(() => {
    const el = svg.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(() => setSize([el.clientWidth || 800, el.clientHeight || 600]));
    watch.observe(el);
    setSize([el.clientWidth || 800, el.clientHeight || 600]);
    return () => watch.disconnect();
  }, [path, show]);
  /** The small picture of the home in 3D has a place beside the plan: with the Desk on, where the plan leaves room for it. */
  const around = foot && size[0] >= AROUND_FROM[0] && size[1] >= AROUND_FROM[1] && !!home?.walls.length;
  const fit = useCallback(() => {
    if (!home) return;
    const { min, max } = boundsOf(home, lv);
    // Above the tools at the foot.
    const tall = size[1] - (foot ? 72 : 0), wide = size[0] - (around ? ASIDE : 0);
    const k = Math.max(8, Math.min(400, Math.min(wide / (max[0] - min[0]), tall / (max[1] - min[1])) * (foot ? 0.98 : 0.9)));
    setView({ k, x: wide / 2 - ((min[0] + max[0]) / 2) * k, y: tall / 2 + ((min[1] + max[1]) / 2) * k });
  }, [home, lv, size, foot, around]);
  /** Until the person moves or zooms the plan, it keeps the whole home in sight as the panel changes size. */
  const following = useRef(true);
  useEffect(() => { following.current = true; }, [path, lv]);
  useEffect(() => { if ((!view || following.current) && home && size[0] > 1) fit(); }, [size, lv, path, around]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!view && home && size[0] > 1) fit(); }, [view, home, size, fit]);
  const v = view ?? { x: size[0] / 2, y: size[1] / 2, k: 50 };
  const toPlan = (clientX: number, clientY: number): Vec2 => {
    const r = svg.current!.getBoundingClientRect();
    return [(clientX - r.left - v.x) / v.k, -(clientY - r.top - v.y) / v.k];
  };
  const toScreen = (p: Vec2): [number, number] => [v.x + p[0] * v.k, v.y - p[1] * v.k];

  const wallsHere = shown?.walls.filter((w) => w.level === lv) ?? [];
  /** Where a click lands: on a wall corner, along a wall, on the grid, or (Alt) just where it is. */
  const snap = (p: Vec2, from: Vec2 | null, free: boolean, but?: string): { p: Vec2; snapped: 'corner' | 'wall' | 'grid' | 'free' } => {
    if (free) return { p, snapped: 'free' };
    const tol = 10 / v.k;
    let best: Vec2 | null = null, bestD = tol;
    for (const w of wallsHere) for (const c of [w.a, w.b]) { const d = Math.hypot(c[0] - p[0], c[1] - p[1]); if (d < bestD && w.id !== but) { best = c; bestD = d; } }
    if (best) return { p: [...best], snapped: 'corner' };
    let q: Vec2 = [snapGrid(p[0]), snapGrid(p[1])];
    if (from) {
      // Square and 45° walls: the way snaps when it is within 7° of one; the length goes to the grid.
      const dx = p[0] - from[0], dy = p[1] - from[1], len = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx), step = Math.PI / 4, near = Math.round(ang / step) * step;
      const a = Math.abs(ang - near) < (7 * Math.PI) / 180 ? near : ang;
      const l = snapGrid(len);
      q = [from[0] + Math.cos(a) * l, from[1] + Math.sin(a) * l];
    }
    // Onto a wall near it (a wall meeting another's side).
    for (const w of wallsHere) {
      if (w.id === but) continue;
      const near = nearOnSegment(p, w.a, w.b);
      if (near.d < tol + w.thickness / 2) {
        const f = frameOf(w);
        let s = near.t * f.len;
        if (from) {
          // Where the snapped way meets the wall's line, if it does near here.
          const d: Vec2 = [q[0] - from[0], q[1] - from[1]];
          const den = d[0] * f.d[1] - d[1] * f.d[0];
          if (Math.abs(den) > 1e-9) {
            const t = ((w.a[0] - from[0]) * f.d[1] - (w.a[1] - from[1]) * f.d[0]) / den;
            const hit: Vec2 = [from[0] + d[0] * t, from[1] + d[1] * t];
            const on = nearOnSegment(hit, w.a, w.b);
            if (on.d < EPS && Math.hypot(hit[0] - p[0], hit[1] - p[1]) < tol * 2) return { p: hit, snapped: 'wall' };
          }
        } else s = snapGrid(s);
        s = Math.max(0, Math.min(f.len, s));
        return { p: [w.a[0] + f.d[0] * s, w.a[1] + f.d[1] * s], snapped: 'wall' };
      }
    }
    return { p: q, snapped: 'grid' };
  };

  /** The wall nearest a point, within reach of the pointer. */
  const wallNear = (p: Vec2): Wall | null => {
    let best: Wall | null = null, bestD = Infinity;
    for (const w of wallsHere) { const d = nearOnSegment(p, w.a, w.b).d - w.thickness / 2; if (d < 8 / v.k && d < bestD) { best = w; bestD = d; } }
    return best;
  };
  /** A door or window as it would go into `w` at the point nearest `p`. */
  const openingAt = (w: Wall, p: Vec2, kind: OpeningKind): Opening | null => {
    const f = frameOf(w), d = kind === 'door' ? DOOR : WINDOW;
    if (f.len < d.width + 0.02) return null;
    const s = snapGrid((p[0] - w.a[0]) * f.d[0] + (p[1] - w.a[1]) * f.d[1]);
    return { id: 'new', wall: w.id, kind, at: Math.min(Math.max(s, d.width / 2), f.len - d.width / 2), ...d };
  };
  /** A piece of `kind` put down at `p`: on the grid, or back against a wall near it (Alt: just where it is). */
  const pieceAt = (kind: FurnitureKind, p: Vec2, free: boolean, turn = 0): Piece => {
    const t = FURNITURE[kind];
    const at: Vec2 = free ? p : [snapGrid(p[0]), snapGrid(p[1])];
    const piece: Piece = { id: 'new', level: lv, kind, at, w: t.w, d: t.d, h: t.h, turn };
    const wall = free || kind === 'rug' ? null : againstWall({ at: p, d: t.d }, wallsHere);
    return wall ? { ...piece, at: [r3(wall.at[0]), r3(wall.at[1])], turn: wall.turn } : piece;
  };
  /** Stairs put down at `p`: on the grid, a side against a wall near it (Alt: just where it is). */
  const stairsAt = (p: Vec2, free: boolean): Stair => {
    const s: Stair = { id: 'new', level: lv, shape: 'straight', at: free ? p : [snapGrid(p[0]), snapGrid(p[1])], turn: stairTurn, ...STAIR };
    return free || !shown ? s : { ...s, at: besideWalls(s, levelAbove(shown, lv).height, wallsHere) };
  };
  const piecesHere = shown?.furniture.filter((f) => f.level === lv) ?? [];
  const hitAt = (p: Vec2): Chosen => {
    const tol = 5 / v.k;
    if (!shown) return null;
    // Furniture first, the one drawn last (on top) before the rest; rugs last of all.
    const piece = [...piecesHere].reverse().sort((a, b) => Number(a.kind === 'rug') - Number(b.kind === 'rug')).find((x) => onPiece(x, p));
    if (piece) return { kind: 'piece', id: piece.id };
    const stairs = stairsHere.find((s) => s.up && onStairs(s.lies, p));
    if (stairs) return { kind: 'stairs', id: stairs.stair.id };
    for (const o of shown.openings) {
      const w = wallsHere.find((x) => x.id === o.wall);
      if (!w) continue;
      const f = frameOf(w), s = (p[0] - w.a[0]) * f.d[0] + (p[1] - w.a[1]) * f.d[1], t = (p[0] - w.a[0]) * f.n[0] + (p[1] - w.a[1]) * f.n[1];
      const [s0, s1] = spanOf(o);
      if (Math.abs(t) <= w.thickness / 2 + tol && s >= s0 && s <= s1) return { kind: 'opening', id: o.id };
    }
    const w = wallNear(p);
    if (w && nearOnSegment(p, w.a, w.b).d <= w.thickness / 2 + tol) return { kind: 'wall', id: w.id };
    const room = roomList.filter((r) => inside(p, r.outline)).sort((a, b) => a.area - b.area)[0];
    return room ? { kind: 'room', at: room.label?.at ?? p } : null;
  };
  const chosenRoom: Room | null = chosen?.kind === 'room' ? roomList.filter((r) => inside(chosen.at, r.outline)).sort((a, b) => a.area - b.area)[0] ?? null : null;
  const chosenWall = chosen?.kind === 'wall' ? shown?.walls.find((w) => w.id === chosen.id) ?? null : null;
  const chosenOpening = chosen?.kind === 'opening' ? shown?.openings.find((o) => o.id === chosen.id) ?? null : null;
  const chosenPiece = chosen?.kind === 'piece' ? shown?.furniture.find((f) => f.id === chosen.id) ?? null : null;

  const chosenStairs = chosen?.kind === 'stairs' ? shown?.stairs.find((s) => s.id === chosen.id) ?? null : null;
  const chosenIs = chosenPiece ? `the ${FURNITURE[chosenPiece.kind].name.toLowerCase()} (furniture id ${chosenPiece.id})` : chosenWall ? `the wall with id ${chosenWall.id}` : chosenOpening ? `the ${chosenOpening.kind} with id ${chosenOpening.id}`
    : chosenStairs ? `the stairs with id ${chosenStairs.id}` : chosenRoom ? chosenRoom.label?.name ?? 'the unnamed room' : null;

  /** The wall being drawn ends at `p`: it is added, and the next one starts there (unless the run closed). */
  const placeWall = (p: Vec2) => {
    if (!chain || !home || !level) return;
    if (Math.hypot(p[0] - chain.from[0], p[1] - chain.from[1]) < 0.05) return;
    const closing = same(p, chain.first);
    change((h) => { h.walls.push({ id: freshId(h, 'w'), level: level.id, a: chain.from, b: p, thickness: lastThickness.current }); });
    setTyped('');
    setChain(closing ? null : { from: p, first: chain.first });
  };
  const lastThickness = useRef(0.15);

  const press = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!shown || !level) return;
    const p = toPlan(e.clientX, e.clientY);
    svg.current?.setPointerCapture?.(e.pointerId);
    root.current?.focus({ preventScroll: true });
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey && tool === 'select') || e.altKey && tool === 'select') {
      setGesture({ kind: 'pan', sx: e.clientX, sy: e.clientY, view: v, moved: false });
      return;
    }
    if (e.button !== 0) return;
    if (tool === 'measure') {
      if (measured && !measured.done) { setMeasured({ ...measured, b: measureAt(shown, lv, p, 10 / v.k, measured.a, e.altKey).at, done: true }); return; }
      const a = measureAt(shown, lv, p, 10 / v.k, null, e.altKey).at;
      setMeasured({ a, b: a, done: false });
      return;
    }
    if (tool === 'wall') {
      const s = snap(p, chain?.from ?? null, e.altKey);
      if (!chain) { setChain({ from: s.p, first: s.p }); return; }
      if (e.detail >= 2) { setChain(null); return; }
      placeWall(s.p);
      return;
    }
    if (tool === 'door' || tool === 'window') {
      const w = wallNear(p);
      const o = w && openingAt(w, p, tool);
      if (!o) { setNote(w ? `This wall is too short for a ${tool}.` : `Click a wall to put a ${tool} in it.`); return; }
      const id = freshId(shown, 'o');
      change((h) => { h.openings.push({ ...o, id }); });
      setChosen({ kind: 'opening', id });
      return;
    }
    if (tool === 'stairs') {
      const id = freshId(shown, 's'), s = stairsAt(p, e.altKey);
      change((h) => { h.stairs.push({ ...s, at: [r3(s.at[0]), r3(s.at[1])], id }); });
      setChosen({ kind: 'stairs', id });
      setTool('select'); setHover(null);
      return;
    }
    if (tool === 'furniture') {
      const piece = pieceAt(placing, p, e.altKey);
      const id = freshId(shown, 'f');
      change((h) => { h.furniture.push({ ...piece, id }); });
      setChosen({ kind: 'piece', id });
      setTool('select'); setHover(null);
      return;
    }
    // Select: a corner of the chosen wall, a room's name, then whatever is under the pointer.
    if (chosenWall) {
      for (const end of ['a', 'b'] as const) {
        const [sx, sy] = toScreen(chosenWall[end]);
        const r = svg.current!.getBoundingClientRect();
        if (Math.hypot(sx + r.left - e.clientX, sy + r.top - e.clientY) < 8) { setGesture({ kind: 'end', id: chosenWall.id, end, moved: false }); return; }
      }
    }
    const label = shown.rooms.find((l) => l.level === lv && Math.hypot(l.at[0] - p[0], l.at[1] - p[1]) < 14 / v.k);
    const underPiece = hitAt(p);
    if (underPiece?.kind === 'piece' && !(label && chosenPiece?.id !== underPiece.id && Math.hypot(label.at[0] - p[0], label.at[1] - p[1]) < 8 / v.k)) {
      const was = shown.furniture.find((f) => f.id === underPiece.id)!;
      setChosen(underPiece);
      setGesture({ kind: 'piece', id: was.id, start: p, at0: was.at, turn0: was.turn, moved: false });
      return;
    }
    if (label) { setChosen({ kind: 'room', at: label.at }); setGesture({ kind: 'label', id: label.id, start: p, at0: label.at, moved: false }); return; }
    const hit = hitAt(p);
    setChosen(hit);
    if (hit?.kind === 'wall') setGesture({ kind: 'wall', id: hit.id, start: p, moved: false });
    else if (hit?.kind === 'stairs') setGesture({ kind: 'stairs', id: hit.id, start: p, at0: shown.stairs.find((s) => s.id === hit.id)!.at, moved: false });
    else if (hit?.kind === 'opening') setGesture({ kind: 'opening', id: hit.id, moved: false });
    else if (!hit) setGesture({ kind: 'pan', sx: e.clientX, sy: e.clientY, view: v, moved: false });
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!home || !level) return;
    const p = toPlan(e.clientX, e.clientY);
    if (!gesture) {
      if (tool === 'measure') {
        const m = measureAt(shown ?? home, lv, p, 10 / v.k, measured && !measured.done ? measured.a : null, e.altKey);
        setHover({ p: m.at, snapped: m.on === 'corner' ? 'corner' : m.on === 'side' ? 'wall' : 'free' });
        if (measured && !measured.done) setMeasured({ ...measured, b: m.at });
      } else if (tool === 'wall') setHover(snap(p, chain?.from ?? null, e.altKey));
      else if (tool === 'door' || tool === 'window') setHover({ p, snapped: 'free' });
      else if (tool === 'furniture' || tool === 'stairs') setHover({ p, snapped: e.altKey ? 'free' : 'grid' });
      else if (hover) setHover(null);
      return;
    }
    const g = { ...gesture, moved: true };
    if (g.kind === 'pan') {
      following.current = false;
      setView({ ...g.view, x: g.view.x + e.clientX - g.sx, y: g.view.y + e.clientY - g.sy });
      setGesture(g);
      return;
    }
    const next = structuredClone(home);
    if (g.kind === 'wall') {
      const w = next.walls.find((x) => x.id === g.id)!, was = home.walls.find((x) => x.id === g.id)!;
      const d: Vec2 = e.altKey ? [p[0] - g.start[0], p[1] - g.start[1]] : [snapGrid(p[0] - g.start[0]), snapGrid(p[1] - g.start[1])];
      for (const end of ['a', 'b'] as const) {
        const to: Vec2 = [was[end][0] + d[0], was[end][1] + d[1]];
        for (const j of endsAt(home, lv, was[end], g.id)) next.walls.find((x) => x.id === j.id)![j.end] = to;
        w[end] = to;
      }
      for (const x of next.walls) keepOpenings(next, x.id);
    } else if (g.kind === 'end') {
      const was = home.walls.find((x) => x.id === g.id)!;
      const other = was[g.end === 'a' ? 'b' : 'a'];
      const joined = endsAt(home, lv, was[g.end], g.id);
      const s = snap(p, other, e.altKey, g.id);
      const to = s.p;
      for (const j of joined) next.walls.find((x) => x.id === j.id)![j.end] = to;
      next.walls.find((x) => x.id === g.id)![g.end] = to;
      for (const x of next.walls) keepOpenings(next, x.id);
    } else if (g.kind === 'opening') {
      const o = next.openings.find((x) => x.id === g.id)!;
      const w = next.walls.find((x) => x.id === o.wall)!;
      const f = frameOf(w);
      const s = (p[0] - w.a[0]) * f.d[0] + (p[1] - w.a[1]) * f.d[1];
      o.at = Math.min(Math.max(e.altKey ? s : snapGrid(s), o.width / 2), f.len - o.width / 2);
    } else if (g.kind === 'label') {
      const l = next.rooms.find((x) => x.id === g.id)!;
      l.at = [g.at0[0] + p[0] - g.start[0], g.at0[1] + p[1] - g.start[1]];
    } else if (g.kind === 'stairs') {
      const s = next.stairs.find((x) => x.id === g.id)!, to: Vec2 = [g.at0[0] + p[0] - g.start[0], g.at0[1] + p[1] - g.start[1]];
      s.at = e.altKey ? to : [snapGrid(to[0]), snapGrid(to[1])];
      if (!e.altKey) s.at = besideWalls(s, levelAbove(next, s.level).height, wallsHere);
      s.at = [r3(s.at[0]), r3(s.at[1])];
    } else if (g.kind === 'piece') {
      const f = next.furniture.find((x) => x.id === g.id)!;
      const to: Vec2 = [g.at0[0] + p[0] - g.start[0], g.at0[1] + p[1] - g.start[1]];
      const wall = e.altKey || f.kind === 'rug' ? null : againstWall({ at: to, d: f.d }, next.walls.filter((w) => w.level === lv));
      f.at = wall ? [r3(wall.at[0]), r3(wall.at[1])] : e.altKey ? to : [snapGrid(to[0]), snapGrid(to[1])];
      f.turn = wall ? wall.turn : g.turn0;
    }
    setDraft(next);
    setGesture(g);
  };
  const release = () => {
    // Dragged from one end to the other, a measure is done when let go; clicked, it waits for the second click.
    if (tool === 'measure' && measured && !measured.done && Math.hypot(measured.b[0] - measured.a[0], measured.b[1] - measured.a[1]) * v.k > 8) setMeasured({ ...measured, done: true });
    const g = gesture;
    setGesture(null);
    if (g && g.kind !== 'pan' && g.moved && draft) {
      const moved = draft;
      if (g.kind === 'label') setChosen({ kind: 'room', at: moved.rooms.find((l) => l.id === g.id)!.at });
      change((h) => { Object.assign(h, structuredClone(moved)); });
    }
    setDraft(null);
  };
  // Wheel zooms round the pointer.
  useEffect(() => {
    const el = svg.current;
    if (!el) return undefined;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      following.current = false;
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      setView((was) => {
        const now = was ?? v;
        const k = Math.max(4, Math.min(800, now.k * Math.exp(-e.deltaY * 0.0015)));
        return { k, x: mx - ((mx - now.x) * k) / now.k, y: my - ((my - now.y) * k) / now.k };
      });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const remove = () => {
    if (chosen?.kind === 'wall') change((h) => { h.walls = h.walls.filter((w) => w.id !== chosen.id); h.openings = h.openings.filter((o) => o.wall !== chosen.id); });
    else if (chosen?.kind === 'opening') change((h) => { h.openings = h.openings.filter((o) => o.id !== chosen.id); });
    else if (chosen?.kind === 'stairs') change((h) => { h.stairs = h.stairs.filter((s) => s.id !== chosen.id); });
    else if (chosen?.kind === 'piece') change((h) => { h.furniture = h.furniture.filter((f) => f.id !== chosen.id); });
    else if (chosenRoom?.label) { const id = chosenRoom.label.id; change((h) => { h.rooms = h.rooms.filter((r) => r.id !== id); }); }
    setChosen(null);
  };
  const editWall = (id: string, fn: (w: Wall, h: Home) => void, live?: boolean) => change((h) => { const w = h.walls.find((x) => x.id === id); if (w) { fn(w, h); keepOpenings(h, id); } }, live);
  const editStairs = (id: string, fn: (s: Stair) => void, live?: boolean) => change((h) => { const s = h.stairs.find((x) => x.id === id); if (s) fn(s); }, live);
  const editPiece = (id: string, fn: (f: Piece) => void, live?: boolean) => change((h) => { const f = h.furniture.find((x) => x.id === id); if (f) fn(f); }, live);
  const editOpening = (id: string, fn: (o: Opening) => void, live?: boolean) => change((h) => { const o = h.openings.find((x) => x.id === id); if (o) fn(o); keepOpenings(h, o?.wall ?? ''); }, live);
  /** The chosen room's name and floor, making its label if it has none. */
  const editRoom = (fn: (l: { name: string; floor?: string }) => void) => {
    if (!chosenRoom || !level) return;
    const at = chosenRoom.at;
    change((h) => {
      let l = chosenRoom.label ? h.rooms.find((x) => x.id === chosenRoom.label!.id) : undefined;
      if (!l) { l = { id: freshId(h, 'r'), level: level.id, name: 'Room', at }; h.rooms.push(l); }
      fn(l);
    });
  };
  const addLevel = () => {
    if (!home) return;
    const top = [...home.levels].sort((a, b) => b.z - a.z)[0]!;
    const id = freshId(home, 'l');
    const names = ['Ground floor', 'First floor', 'Second floor', 'Third floor', 'Fourth floor'];
    change((h) => { h.levels.push({ id, name: names[h.levels.length] ?? `Level ${h.levels.length + 1}`, z: r3(top.z + top.height + 0.3), height: WALL_HEIGHT }); });
    setLevelId(id); setChosen(null); setChain(null);
  };

  // ---- Saving ----
  const sceneDoc = useMemo(() => (home ? toScene(home) : null), [home]);
  const geometry = useMemo(() => geometryCache(geometryOf), []);
  // How the home in 3D is seen; kept on this computer, not in the home.
  const [look3d, setLook3dNow] = useState<Look3D>(readLook3D);
  const setLook3d = (to: Partial<Look3D>) => setLook3dNow((l) => { const next = { ...l, ...to }; try { window.localStorage.setItem(LOOK_KEY, JSON.stringify(next)); } catch { /* Not kept. */ } return next; });
  /** What the 3D view shows by the moment, for a picture of just that. */
  const seen = useRef<Seen | null>(null);
  const [taking, setTaking] = useState(false);
  const keep = async (file: string, base64: string, what: string) => {
    const api = window.mobius.rooms;
    if (!api?.keep || !path) return;
    const got = await api.keep(path, file, base64);
    setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this home’s files${what}.`);
  };
  const title = notes.page?.title ?? 'Home';
  const savePlan = () => { if (home) void keep(`${title} plan.svg`, base64(new TextEncoder().encode(planSvg(home, lv))), ''); };
  const savePicture = () => {
    if (!sceneDoc || taking) return;
    // From where it is seen in 3D, in that light; from the plan, the home from the south-west.
    const now = show === '3d' ? seen.current : null;
    if (now?.rendered) { void takeRendered(now); return; }
    const c = document.createElement('canvas');
    c.width = PICTURE[0]; c.height = PICTURE[1];
    let r: SceneRenderer;
    try { r = new SceneRenderer(c); } catch { setNote('This computer could not draw in 3D here (WebGL is off).'); return; }
    const cam = sceneDoc.objects.find((o) => o.kind === 'camera')!;
    r.look = 'lit'; r.clean = true; r.pictures = surfacePicture;
    r.draw(now?.doc ?? atHour(sceneDoc, look3d.hour), geometry, now?.cam ?? throughCamera(cam), now ? FOV : cameraFrame(cam.camera?.lens ?? 35, ...PICTURE).fov, PICTURE);
    const url = c.toDataURL('image/png');
    r.dispose();
    void keep(`${title}.png`, url.slice(url.indexOf(',') + 1), '');
  };
  /** The Rendered look at full size: a minute or so on most computers. */
  const takeRendered = async (now: Seen) => {
    setTaking(true);
    setNote('Making the picture…');
    const size: [number, number] = [PICTURE[0] * 2, PICTURE[1] * 2];
    try {
      const maker = new PictureMaker(size, 256, geometryCache(renderShape), surfacePicture);
      try {
        const camera = { lens: 35, exposure: exposureAt(look3d.hour) };
        const c = await maker.take(now.doc, null, { cam: now.cam, fov: FOV }, new AbortController().signal, (u) => setNote(`Making the picture, ${Math.round(u * 100)}%…`), camera);
        const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
        if (!blob) throw new Error('The picture could not be made.');
        await keep(`${title}.png`, base64(new Uint8Array(await blob.arrayBuffer())), '');
      } finally { maker.dispose(); }
    } catch (e) { setNote(e instanceof Error ? e.message : String(e)); } finally { setTaking(false); }
  };
  const saveGltf = () => {
    if (!sceneDoc) return;
    void keep(`${title}.glb`, base64(homeGlb(sceneDoc, title)), ', for Blender, SketchUp and other 3D apps');
  };
  const openInScene = async () => {
    const api = window.mobius.scene;
    if (!api || !sceneDoc || !notes.page) return;
    const folder = path?.split('/')[0] ?? 'Homes';
    // A Scene folder of the same name as the home's, made if Scene has none yet; a scene of the same name gets a number.
    const books = await api.list();
    if (!isNotesFailure(books) && !books.some((b) => b.name === folder)) {
      const madeFolder = await api.createNotebook(folder);
      if (isNotesFailure(madeFolder)) { setNote(madeFolder.message); return; }
    }
    const made = await api.createPage(folder, title);
    if (isNotesFailure(made)) { setNote(made.message); return; }
    // Its surfaces go along as pictures kept with the scene.
    const kept = new Map<string, string>();
    for (const ref of new Set(sceneDoc.objects.flatMap((o) => o.material?.texture ?? []))) {
      const bytes = surfaceBytes(ref), got = bytes && api.attach ? await api.attach(made.path, `${ref.split(':')[1]}.png`, base64(bytes)) : null;
      if (got && !isNotesFailure(got)) kept.set(ref, got.ref);
    }
    const whole: SceneDoc = { ...sceneDoc, objects: sceneDoc.objects.map((o) => { if (!o.material?.texture) return o; const { texture, ...plain } = o.material, ref = kept.get(texture); return { ...o, material: ref ? { ...plain, texture: ref } : plain }; }) };
    const saved = await api.save(made.path, writeScene(whole), null);
    if (isNotesFailure(saved)) { setNote(saved.message); return; }
    onOpenScene?.(made.path, made.path.split('/').pop()?.replace(/\.json$/i, '') ?? title);
  };

  // Keys: V W D N S pick the tool, Esc stops a run of walls (then lets go of what is chosen), Delete removes,
  // F fits the plan, typed numbers then Enter set the next wall's length, Ctrl+Z and Ctrl+Y undo and redo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (!root.current?.isConnected || !home) return;
      if (el && (el.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]'))) return;
      // Keys work from the plan and from the Inspector's buttons (after Turn the door, V still picks Select).
      if (el && el !== document.body && !root.current.contains(el) && !el.closest('.rooms-inspector')) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 'z' || k === 'y')) { e.preventDefault(); if (k === 'y' || e.shiftKey) history.redo(); else history.undo(); return; }
      if (e.ctrlKey || e.metaKey) return;
      if (chain && /^[\d.]$/.test(e.key)) { e.preventDefault(); setTyped((t) => (t + e.key).slice(0, 8)); return; }
      if (chain && e.key === 'Backspace' && typed) { e.preventDefault(); setTyped((t) => t.slice(0, -1)); return; }
      if (chain && e.key === 'Enter') {
        e.preventDefault();
        const len = Number(typed) * (roomsUnits() === 'imperial' ? FOOT : 1);
        if (typed && Number.isFinite(len) && len > 0 && hover) {
          const d = Math.hypot(hover.p[0] - chain.from[0], hover.p[1] - chain.from[1]) || 1;
          placeWall([r3(chain.from[0] + ((hover.p[0] - chain.from[0]) / d) * len), r3(chain.from[1] + ((hover.p[1] - chain.from[1]) / d) * len)]);
        } else setChain(null);
        return;
      }
      if (e.key === 'Escape') { e.preventDefault(); if (chain) { setChain(null); setTyped(''); } else if (measured) setMeasured(null); else if (tool !== 'select') setTool('select'); else setChosen(null); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { if (chosen) { e.preventDefault(); remove(); } return; }
      if (k === 'r' && chosenPiece) { e.preventDefault(); editPiece(chosenPiece.id, (f) => { f.turn = turned(f.turn, e.shiftKey ? -15 : 90); }); return; }
      if (k === 'r' && (chosenStairs || (tool === 'stairs' && show === 'plan'))) {
        e.preventDefault();
        if (tool === 'stairs') setStairTurn((t) => turned(t, 90)); else if (chosenStairs) editStairs(chosenStairs.id, (s) => { s.turn = turned(s.turn, e.shiftKey ? -15 : 90); });
        return;
      }
      if (k === 'm' && foot && show === 'plan') { e.preventDefault(); setTool('measure'); setMeasured(null); setChain(null); setTyped(''); return; }
      if (k === 'u' && show === 'plan') { e.preventDefault(); setTool('furniture'); setChain(null); setTyped(''); return; }
      const t = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (t && show === 'plan') { e.preventDefault(); setTool(t.id); setChain(null); setTyped(''); setHover(null); return; }
      if (k === 'f') { e.preventDefault(); following.current = true; fit(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!notes.page) {
    return (
      <section className="rooms-view rooms-empty-view" aria-label="Rooms">
        <EmptyState waiting={!notes.arrived} app="rooms" label="No home open" title={notes.notebooks.some((n) => n.pages.length) ? 'No home open' : 'No homes yet'} line="Draw a house or flat: walls, doors and windows, rooms with their areas, and see it in 3D." action={{ label: 'New home', run: () => newItemIn(notes, null, ROOMS_WORDS.defaultGroup), keys: 'Ctrl+N' }}
          starts={[exampleStart('rooms', notes, ROOMS_WORDS.defaultGroup ?? 'Homes'), ...HOME_STARTS.map((s) => ({ id: s.id, name: s.name, preview: <SvgPreview svg={planSvg(s.home, 'l1')} />, run: () => void startPage(notes, { id: s.id, name: s.name, title: s.name, content: writeHome(s.home) }, ROOMS_WORDS.defaultGroup ?? 'Homes') }))]} />
      </section>
    );
  }
  if (!home || !shown || !level) return <section className="rooms-view" aria-label="Rooms"><p className="rooms-problem" role="alert">{parsed && 'problem' in parsed ? parsed.problem : 'This home could not be read.'}</p></section>;

  const levels = [...home.levels].sort((a, b) => a.z - b.z);
  const levelRows: MenuEntry[] = [...levels.map((l) => ({ label: l.name, checked: l.id === level.id, run: () => { setLevelId(l.id); setChosen(null); setChain(null); } })), { label: 'Add a level', run: addLevel, separated: true }];
  const shopping = () => onSheet?.(shoppingWorkbook(title, home));
  const atHome = () => { setChosen(null); showPanel('inspector'); };
  const doorsList = () => onSheet?.(openingsWorkbook(title, home));
  const saves: MenuEntry[] = [
    useInEntry(() => (sceneDoc && path ? { from: { title, path: `rooms/${path}` }, picture: () => homePicture(sceneDoc, title, look3d.hour), shape: () => homeShape(sceneDoc, title) } : null), { detail: 'A picture on a page, or the home in a 3D scene' }),
    { label: 'Save the plan (SVG)', run: savePlan },
    { label: 'Save a picture', run: savePicture },
    { label: 'Export for other 3D apps (glTF)', run: saveGltf },
    { label: 'Open in 3D', disabled: !window.mobius.scene, run: () => void openInScene() },
    ...(onSheet ? [{ label: 'Doors and windows in Sheets', disabled: !home.openings.length, run: doorsList }] : []),
    ...(foot && onSheet ? [{ label: 'Shopping list in Sheets', disabled: !home.furniture.length, run: shopping }] : []),
  ];
  const menu: MenuEntry[] = foot ? [
    ...levelRows,
    { label: home.roof ? 'Change the roof' : 'Add a roof', disabled: !home.walls.length, run: () => { if (!home.roof) change((h) => { h.roof = { ...ROOF }; }); atHome(); } },
    { label: 'Rooms and sizes', run: atHome, separated: true },
    ...saves.filter((e) => / in Sheets$/.test(e.label)),
    { label: 'Save the plan to print (1:50)', run: savePlan },
    { label: 'Fit the plan', run: () => { following.current = true; fit(); }, separated: true },
    { label: units === 'metric' ? 'Show feet and inches' : 'Show meters', run: () => setUnits(units === 'metric' ? 'imperial' : 'metric') },
    ...(onAsk ? [{ label: 'Rooms with Mobius…', run: () => setAsking(true) }] : []),
    { label: 'Delete', disabled: !chosen || (chosen.kind === 'room' && !chosenRoom?.label), danger: true, run: remove },
  ] : [
    ...(onAsk ? [{ label: 'Rooms with Mobius…', run: () => setAsking(true) }] : []),
    ...saves,
    { label: 'Add a level', run: addLevel, separated: true },
    { label: 'Fit the plan', run: () => { following.current = true; fit(); } },
    { label: units === 'metric' ? 'Show feet and inches' : 'Show meters', run: () => setUnits(units === 'metric' ? 'imperial' : 'metric') },
    { label: 'Delete', disabled: !chosen || (chosen.kind === 'room' && !chosenRoom?.label), danger: true, run: remove },
  ];
  const ghost = (() => {
    if (show !== 'plan' || gesture || !hover) return null;
    if (tool === 'wall' && chain) return { kind: 'wall' as const, a: chain.from, b: hover.p };
    if (tool === 'door' || tool === 'window') { const w = wallNear(hover.p); const o = w && openingAt(w, hover.p, tool); return o && w ? { kind: 'opening' as const, w, o } : null; }
    if (tool === 'stairs') return { kind: 'stairs' as const, marks: stairMarks(layStairs(stairsAt(hover.p, hover.snapped === 'free'), levelAbove(shown, lv).height)) };
    if (tool === 'furniture') return { kind: 'piece' as const, piece: pieceAt(placing, hover.p, hover.snapped === 'free') };
    return null;
  })();
  const ink = 'var(--rooms-wall)';
  // The plan has the keys from here on, wherever the tool was picked: Esc puts it down.
  const pickTool = (id: Tool) => { root.current?.focus({ preventScroll: true }); setTool(id); setMeasured(null); setChain(null); setTyped(''); setHover(null); };
  const chooseShow = (s: 'plan' | '3d') => { setShow(s); setMeasured(null); setChain(null); setHover(null); };
  const furniture: MenuEntry[] = FURNITURE_GROUPS.flatMap((g, gi) => FURNITURE_KINDS.filter((kd) => FURNITURE[kd].group === g).map((kd, i) => ({ label: FURNITURE[kd].name, detail: i === 0 ? g : undefined, separated: i === 0 && gi > 0, run: () => { setPlacing(kd); pickTool('furniture'); } })));
  /** Which level the plan is of, or in 3D, the highest one seen inside. */
  const levelTool = () => ({ label: 'Level', name: `Level: ${level.name}`, title: show === 'plan' ? `The level on the plan: ${level.name}` : `The highest level seen: ${level.name}`, icon: <Icon>{LEVELS}</Icon>, menu: levelRows });
  const drawTools: BarTool[] = TOOLS.map((t) => ({ label: t.label, title: t.title, icon: <Icon>{t.icon}</Icon>, pressed: tool === t.id, run: () => pickTool(t.id) }));
  const measureTool: BarTool = { label: 'Measure', title: 'Measure from one place on the plan to another (M)', icon: <Icon>{RULER}</Icon>, pressed: tool === 'measure', run: () => pickTool(tool === 'measure' ? 'select' : 'measure') };
  // As many pieces at the foot as fit, each with its name; Find has them all.
  const room = Math.max(0, Math.min(AT_HAND.length, Math.floor((size[0] - 48) / 56) - TOOLS.length - 1));
  const footTools: BarTool[] = [
    ...drawTools,
    ...AT_HAND.slice(0, room).map(([kind, label]): BarTool => ({ label, title: `${FURNITURE[kind].name}: click where it goes`, icon: <PieceIcon kind={kind} />, pressed: tool === 'furniture' && placing === kind, run: () => { setPlacing(kind); pickTool('furniture'); } })),
    { label: 'Find', name: 'Furniture', title: 'All furniture (U)', icon: <Icon>{FIND}</Icon>, pressed: tool === 'furniture' && !AT_HAND.slice(0, room).some(([k]) => k === placing), menu: furniture },
  ];
  /** Every tool by name for Ctrl+K, wherever it stands. */
  const asRow = (t: BarTool): MenuEntry => ({ label: t.label, icon: t.icon, run: t.run ?? (() => undefined) });
  const found: ToolList[] | undefined = foot && show === 'plan' ? [{ label: 'Draw', entries: [...drawTools, measureTool].map(asRow) }, { label: 'Furniture', entries: furniture.map(({ label, run }) => ({ label, run })) }] : undefined;
  const long = foot ? sizeWords : lengthWords;
  return (
    <section ref={root} className="rooms-view" aria-label={`Home: ${notes.page.title}`} tabIndex={-1}>
      <ToolbarUndoFrom undo={() => history.undo()} redo={() => history.redo()} canUndo={history.canUndo} canRedo={history.canRedo} />
      {one && <>
        <OneBarTools app="rooms" name={menu} modes={{ label: 'Show', now: show, choose: (s) => chooseShow(s as 'plan' | '3d'), items: [{ id: 'plan', label: 'Plan' }, { id: '3d', label: '3D' }] }}
          {...(found ? { tools: found } : {})}
          groups={show === 'plan' ? foot ? levels.length > 1 ? [[levelTool()]] : [] : [
            [
              ...TOOLS.map((t) => ({ label: t.label, title: t.title, icon: <Icon>{t.icon}</Icon>, pressed: tool === t.id, run: () => pickTool(t.id) })),
              { label: 'Furniture', title: 'Put furniture in a room: choose a piece, then click where it goes (U)', icon: <Icon>{SOFA}</Icon>, pressed: tool === 'furniture', menu: furniture },
            ],
            [levelTool()],
          ] : [[
            { label: 'Rendered', title: 'Rendered: light followed ray by ray, with soft shadows and reflections', icon: <Icon>{RENDERED}</Icon>, pressed: look3d.rendered, run: () => setLook3d({ rendered: !look3d.rendered }) },
            { label: 'See inside', title: 'See inside: walls in the way are cut down', icon: <Icon>{INSIDE}</Icon>, pressed: look3d.inside, run: () => setLook3d({ inside: !look3d.inside }) },
          ], ...(look3d.inside && levels.length > 1 ? [[levelTool()]] : [])]} />
        {foot && show === 'plan' && <OneBarEnd><OneTool align="end" tool={measureTool} /></OneBarEnd>}
        <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: save the plan, a picture or the home in 3D', icon: BAR_ICONS.share, menu: saves }} /></OneBarEnd>
      </>}
      {!one && <>
      <RoomsTabs />
      <ToolbarControls label="Draw">
        {TOOLS.map((t) => (
          <button key={t.id} type="button" className="strip-btn bar-tool-btn" title={t.title} aria-pressed={tool === t.id} disabled={show !== 'plan'} onClick={() => pickTool(t.id)}><Icon>{t.icon}</Icon><span>{t.label}</span></button>
        ))}
        <Menu label="Furniture" entries={furniture}
          trigger={<button type="button" className="strip-btn bar-tool-btn" title="Put furniture in a room: choose a piece, then click where it goes (U)" aria-pressed={tool === 'furniture'} disabled={show !== 'plan'}><Icon>{SOFA}</Icon><span>Furniture</span></button>} />
      </ToolbarControls>
      <ToolbarControls label="Show">
        <Segmented label="Show" value={show} onChange={chooseShow} choices={[{ value: 'plan', label: 'Plan' }, { value: '3d', label: '3D' }]} />
      </ToolbarControls>
      <ToolbarControls label="Level">
        <Menu label="Level" entries={levelRows}
          trigger={<button type="button" className="strip-btn bar-text-btn" title="The level shown on the plan">{level.name} ▾</button>} />
      </ToolbarControls>
      {onAsk && <ToolbarControls label="Mobius">
        <button type="button" className="strip-btn bar-text-btn" title="Say what to draw or change; Mobius changes the home" onClick={() => setAsking(true)}>With Mobius…</button>
      </ToolbarControls>}
      <ToolbarControls label="Save" tab="make">
        <button type="button" className="strip-btn bar-text-btn" title="The plan at 1:50, with rooms, areas and wall lengths" onClick={savePlan}>Plan (SVG)</button>
        <button type="button" className="strip-btn bar-text-btn" title="A picture of the home in 3D" onClick={savePicture}>Picture</button>
        <button type="button" className="strip-btn bar-text-btn" title="The home in 3D as a glTF file, for Blender, SketchUp and others" onClick={saveGltf}>glTF</button>
        <button type="button" className="strip-btn bar-text-btn" title="Make a 3D scene of the home, to furnish, light and render" disabled={!window.mobius.scene} onClick={() => void openInScene()}>Open in 3D</button>
      </ToolbarControls>
      <AppMenu label="Rooms" entries={menu} />
      </>}
      <div className="rooms-body" style={covered ? { paddingRight: covered } : undefined}>
        {show === 'plan' ? (
          <div className="rooms-stage" data-tool={tool} data-desk={foot || undefined} data-gesture={gesture?.moved ? gesture.kind : undefined}>
            <svg ref={svg} className="rooms-plan" role="application" aria-label="Plan" data-view={`${r3(v.x)} ${r3(v.y)} ${r3(v.k)}`} onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={release} onPointerLeave={() => { if (!gesture) setHover(null); }} onContextMenu={(e) => e.preventDefault()}>
              <defs>
                <pattern id="rooms-grid" width={v.k} height={v.k} patternUnits="userSpaceOnUse" x={v.x} y={v.y}>
                  <path d={`M${v.k} 0H0V${v.k}`} className="rooms-grid-line" />
                </pattern>
              </defs>
              {v.k >= 12 && (!foot || tool !== 'select' || gesture) && <rect width="100%" height="100%" fill="url(#rooms-grid)" />}
              <g transform={`translate(${v.x} ${v.y}) scale(${v.k})`}>
                {below?.map((w) => <path key={`below-${w.id}`} d={pathOf(wallOutline(shown, w))} className="rooms-below" />)}
                {roomList.map((r, i) => (
                  <path key={`floor-${i}`} d={pathOf(r.floor)} className="rooms-floor" fill={r.label?.floor ?? FLOOR_DEFAULT} data-chosen={chosenRoom === r || undefined} />
                ))}
                {stairsHere.map(({ stair, lies, up, marks }) => (
                  <g key={`stairs-${stair.id}`} className="rooms-stairs" data-up={up || undefined} data-chosen={(up && chosenStairs?.id === stair.id) || undefined}>
                    <title>{up ? 'Stairs up' : 'Stairs from below'}</title>
                    {(up ? [lies.outline] : lies.holes).map((o, i) => <path key={i} d={pathOf(o)} className="rooms-stairs-floor" />)}
                    {marks.lines.map((l, i) => <path key={`l${i}`} d={pathOf(l, false)} className="rooms-stairs-line" vectorEffect="non-scaling-stroke" />)}
                    <path d={pathOf(marks.arrow, false)} className="rooms-stairs-way" vectorEffect="non-scaling-stroke" />
                  </g>
                ))}
                {wallsHere.map((w) => <path key={w.id} d={pathOf(wallOutline(shown, w))} fill={ink} className="rooms-wall" data-chosen={chosenWall?.id === w.id || undefined} />)}
                {shown.openings.map((o) => {
                  const w = wallsHere.find((x) => x.id === o.wall);
                  if (!w) return null;
                  const m = openingMarks(w, o);
                  return (
                    <g key={o.id} className="rooms-opening" data-kind={o.kind} data-chosen={chosenOpening?.id === o.id || undefined}>
                      <path d={pathOf(m.gap)} className="rooms-gap" />
                      {m.lines.map((l, i) => <path key={i} d={pathOf(l, false)} className="rooms-mark" vectorEffect="non-scaling-stroke" />)}
                      {m.arc && <path d={arcPath(m.arc)} className="rooms-swing" vectorEffect="non-scaling-stroke" />}
                    </g>
                  );
                })}
                {piecesHere.map((f) => (
                  <g key={f.id} className="rooms-piece" data-kind={f.kind} data-chosen={chosenPiece?.id === f.id || undefined}>
                    <title>{FURNITURE[f.kind].name}</title>
                    {foot && chosenPiece?.id === f.id && <path d={softPath(footprint({ ...f, w: f.w + 0.16, d: f.d + 0.16 }), 0.1)} className="rooms-ring" vectorEffect="non-scaling-stroke" />}
                    {planParts(f).map((part, i) => <path key={i} d={foot && part.outline.length === 4 ? softPath(part.outline, 0.05) : pathOf(part.outline)} fill={part.tone === 'glass' ? 'none' : foot && part.tone === 'soft' && CUSHIONED.has(f.kind) ? `color-mix(in srgb, ${toneColour(f)} 72%, #fff)` : toneColour(f, part.tone)} className="rooms-piece-part" vectorEffect="non-scaling-stroke" />)}
                  </g>
                ))}
                {eaves.map((e, i) => <path key={`eaves-${i}`} d={pathOf(e)} className="rooms-eaves" vectorEffect="non-scaling-stroke" />)}
                {ghost?.kind === 'stairs' && <g className="rooms-stairs" data-chosen>{[...ghost.marks.lines, ghost.marks.arrow].map((l, i) => <path key={i} d={pathOf(l, false)} className="rooms-stairs-line" vectorEffect="non-scaling-stroke" />)}</g>}
                {ghost?.kind === 'piece' && <g className="rooms-ghost-piece">{planParts(ghost.piece).map((part, i) => <path key={i} d={pathOf(part.outline)} className="rooms-ghost" vectorEffect="non-scaling-stroke" />)}</g>}
                {ghost?.kind === 'wall' && <path d={pathOf(wallOutline({ ...shown, walls: [] }, { id: 'ghost', level: lv, a: ghost.a, b: ghost.b, thickness: lastThickness.current }))} className="rooms-ghost" />}
                {ghost?.kind === 'opening' && <path d={pathOf(openingMarks(ghost.w, ghost.o).gap)} className="rooms-ghost" />}
              </g>
              {v.k >= 25 && wallsHere.map((w) => {
                const m = lengthMark(w, roomList);
                if ((m.inner || (foot && saidAcross(w, wallsHere))) && chosenWall?.id !== w.id) return null;
                const [x, y] = toScreen(m.at);
                return <text key={`len-${w.id}`} x={x} y={y} className="rooms-length" textAnchor="middle" dominantBaseline="middle" transform={`rotate(${m.deg} ${x} ${y})`}>{long(wallLength(w))}</text>;
              })}
              {roomList.map((r, i) => {
                const [x, y] = toScreen(r.at);
                return (
                  <g key={`label-${i}`} className="rooms-label" data-named={!!r.label || undefined}>
                    <text x={x} y={y - 7} textAnchor="middle" className="rooms-name">{r.label?.name ?? 'Room'}</text>
                    <text x={x} y={y + 9} textAnchor="middle" className="rooms-area">{areaWords(r.area)}</text>
                  </g>
                );
              })}
              {chosenWall && (['a', 'b'] as const).map((end) => { const [x, y] = toScreen(chosenWall[end]); return <circle key={end} cx={x} cy={y} r={5} className="rooms-handle" />; })}
              {tool === 'wall' && hover && !gesture && (() => { const [x, y] = toScreen(hover.p); return <circle cx={x} cy={y} r={hover.snapped === 'corner' ? 6 : 4} className="rooms-snap" data-snapped={hover.snapped} />; })()}
              {tool === 'measure' && hover && !measured?.done && (() => { const [x, y] = toScreen(hover.p); return <circle cx={x} cy={y} r={hover.snapped === 'corner' ? 6 : 4} className="rooms-snap" data-snapped={hover.snapped} />; })()}
              {measured && (() => {
                const [x0, y0] = toScreen(measured.a), [x1, y1] = toScreen(measured.b), px = Math.hypot(x1 - x0, y1 - y0);
                if (px < 2) return <circle cx={x0} cy={y0} r={4} className="rooms-snap" />;
                const nx = (-(y1 - y0) / px) * 6, ny = ((x1 - x0) / px) * 6;
                return <g className="rooms-measure"><path d={`M${x0} ${y0}L${x1} ${y1}M${x0 - nx} ${y0 - ny}L${x0 + nx} ${y0 + ny}M${x1 - nx} ${y1 - ny}L${x1 + nx} ${y1 + ny}`} />
                  <text x={(x0 + x1) / 2} y={(y0 + y1) / 2 - 10} textAnchor="middle" className="rooms-typed" role="status">{sizeWords(Math.hypot(measured.b[0] - measured.a[0], measured.b[1] - measured.a[1]))}</text></g>;
              })()}
              {ghost?.kind === 'wall' && (() => {
                const len = Math.hypot(ghost.b[0] - ghost.a[0], ghost.b[1] - ghost.a[1]);
                const [x, y] = toScreen([(ghost.a[0] + ghost.b[0]) / 2, (ghost.a[1] + ghost.b[1]) / 2]);
                return <text x={x} y={y - 12} textAnchor="middle" className="rooms-typed">{typed ? `${typed} ${roomsUnits() === 'imperial' ? 'ft' : 'm'}` : long(len)}</text>;
              })()}
            </svg>
            {foot && <FootTools label="Draw and furnish" words tools={footTools} />}
            {around && <WalkAround home={home} busy={!!draft || !!gesture} geometry={geometry} onOpen={() => chooseShow('3d')} />}
            <div className="rooms-status" aria-live="polite">
              {home.levels.length > 1 && <span>{level.name}</span>}
              {tool === 'measure' && !measured && <span className="rooms-tip" role="status">Click where to measure from, then where to (Alt: just where you click)</span>}
              {tool === 'wall' && <span className="rooms-tip" role="status">{chain ? (typed ? `Length ${typed} ${roomsUnits() === 'imperial' ? 'ft' : 'm'}, Enter to place` : 'Click the next corner, type a length, or Esc to stop') : 'Click where the wall starts'}</span>}
              {(tool === 'door' || tool === 'window') && <span className="rooms-tip" role="status">Click a wall to put a {tool} in it</span>}
              {tool === 'stairs' && <span className="rooms-tip" role="status">Click where the stairs go; R turns them (Alt: just where you click)</span>}
              {tool === 'furniture' && <span className="rooms-tip" role="status">Click where the {FURNITURE[placing].name.toLowerCase()} goes: near a wall it stands back against it (Alt: just where you click)</span>}
            </div>
          </div>
        ) : (
          <Rooms3D home={home} upTo={look3d.inside ? level.id : undefined} doc={sceneDoc} geometry={geometry} look={look3d} onLook={setLook3d} seen={seen} paused={taking} onFail={(why) => { setLook3d({ rendered: false }); setNote(why); }} />
        )}
      </div>
      {note && <div className="rooms-note ui-undo" role="status"><span className="ui-undo-text">{note}</span></div>}
      <PanelTab id="inspector" name={foot ? 'Rooms and sizes' : 'Inspector'} shown beside={chosenPiece ? FURNITURE[chosenPiece.kind].name : chosenWall ? 'Wall' : chosenOpening ? (chosenOpening.kind === 'door' ? 'Door' : 'Window') : chosenStairs ? 'Stairs' : chosenRoom ? chosenRoom.label?.name ?? 'Room' : null} onSay={onAsk && chosenIs ? (words) => onAsk(withSteps(words, roomsPrompt(words, home, level, chosenIs))) : undefined}>
        {chosenPiece && foot ? <PieceCard key={chosenPiece.id} f={chosenPiece} home={shown} onEdit={(fn, live) => editPiece(chosenPiece.id, fn, live)} onDelete={remove} />
          : chosenPiece ? <PieceInspector f={chosenPiece} onEdit={(fn, live) => editPiece(chosenPiece.id, fn, live)} onDelete={remove} />
          : chosenWall ? <WallInspector w={chosenWall} level={level} onEdit={(fn, live) => editWall(chosenWall.id, fn, live)} onThickness={(t) => { lastThickness.current = t; }} onDelete={remove} />
          : chosenOpening ? <OpeningInspector o={chosenOpening} wall={shown.walls.find((w) => w.id === chosenOpening.wall)} onEdit={(fn, live) => editOpening(chosenOpening.id, fn, live)} onDelete={remove} />
          : chosenStairs ? <StairsInspector s={chosenStairs} home={shown} onEdit={(fn, live) => editStairs(chosenStairs.id, fn, live)} onAddLevel={addLevel} onDelete={remove} />
          : chosenRoom ? <RoomInspector room={chosenRoom} onEdit={editRoom} onDelete={chosenRoom.label ? remove : undefined} />
          : <HomeInspector home={shown} level={level} rooms={roomList} onRoom={(at) => setChosen({ kind: 'room', at })} onLevel={(fn, live) => change((h) => { const l = h.levels.find((x) => x.id === level.id); if (l) fn(l); }, live)} onAddLevel={addLevel}
              onRoof={(fn, live) => { change((h) => { h.roof = fn(h.roof); if (!h.roof) delete h.roof; }, live); if (show === '3d' && look3d.inside && !live) setLook3d({ inside: false }); }}
              onDeleteLevel={home.levels.length > 1 ? () => { change((h) => { const gone = new Set(h.walls.filter((w) => w.level === level.id).map((w) => w.id)); h.levels = h.levels.filter((l) => l.id !== level.id); h.walls = h.walls.filter((w) => !gone.has(w.id)); h.openings = h.openings.filter((o) => !gone.has(o.wall)); h.rooms = h.rooms.filter((r) => r.level !== level.id); h.furniture = h.furniture.filter((f) => f.level !== level.id); h.stairs = h.stairs.filter((s) => s.level !== level.id); }); setLevelId(null); } : undefined}
              />}
      </PanelTab>
      {onAsk && <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => { setAsking(false); onAsk(withSteps(words, roomsPrompt(words, home, level))); }} />}
    </section>
  );
}

/** The 3D view's first look: from the south-west and high, into the rooms as into a doll's house. */
const LOOK = { yaw: VIEWS['3d'].yaw, pitch: (50 * Math.PI) / 180 };
const hexOf = (css: string): string | null => { const m = /^rgba?\((\d+), (\d+), (\d+)/.exec(css); return m ? `#${[1, 2, 3].map((i) => Number(m[i]).toString(16).padStart(2, '0')).join('')}` : null; };
/** How the home in 3D is seen. */
interface Look3D { hour: number; rendered: boolean; inside: boolean }
const LOOK_KEY = 'mobius.rooms.look3d';
function readLook3D(): Look3D {
  let o: Partial<Look3D> = {};
  try { o = JSON.parse(window.localStorage.getItem(LOOK_KEY) ?? '{}') as Partial<Look3D>; } catch { /* As at first. */ }
  return { hour: typeof o.hour === 'number' ? Math.max(FIRST_LIGHT, Math.min(LAST_LIGHT, o.hour)) : 10, rendered: o.rendered !== false, inside: o.inside !== false };
}
interface Seen { doc: SceneDoc; cam: Camera; rendered: boolean }
/** An evening is seen with wider eyes, in stops. */
const exposureAt = (hour: number) => Math.round((0.25 + 0.9 * daylight(hour).lamps) * 100) / 100;
/** An hour that glides to where it is set, so the sun moves across the home and doesn't jump a quarter of an hour. */
function useGliding(to: number): number {
  const [now, setNow] = useState(to), at = useRef(to);
  useEffect(() => {
    const land = () => { at.current = to; setNow(to); };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { land(); return undefined; }
    let last = performance.now(), frame = 0;
    const step = (t: number) => {
      const gap = to - at.current;
      if (Math.abs(gap) < 0.01) { if (gap) land(); return; }
      at.current += gap * (1 - Math.exp(-Math.max(1, t - last) / 80));
      last = t;
      setNow(at.current);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return now;
}

/** The home in 3D: drag to turn round it, Shift or right-drag to move, wheel to come closer; the hour sets its light. */
function Rooms3D({ home, upTo, doc: plain, geometry, look, onLook, seen, paused, onFail }: {
  home: Home; /** The highest level seen. */ upTo?: string; doc: SceneDoc | null; geometry: ReturnType<typeof geometryCache>; look: Look3D; onLook: (to: Partial<Look3D>) => void;
  seen: { current: Seen | null }; paused: boolean; onFail: (why: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<SceneRenderer | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useMemo(() => {
    const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const o of plain?.objects ?? []) {
      const p = o.mesh?.positions ?? [];
      for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k]!, p[i + k]!); max[k] = Math.max(max[k]!, p[i + k]!); }
    }
    return min[0] === Infinity ? { min: [0, 0, 0] as Vec3, max: [6, 4, 2.7] as Vec3 } : { min, max };
  }, [plain]);
  const [cam, setCam] = useState<Camera>(() => framing(box.min, box.max, LOOK, 1.5, 4));
  // Which walls are in the way goes by the side it is seen from, in steps, so the home is not built again at every turn.
  const side = Math.round((cam.yaw * 180) / Math.PI / 15) * 15;
  const cut = useMemo(() => (look.inside ? wallsInTheWay(home, side, upTo) : null), [home, side, look.inside, upTo]);
  const cutKey = cut ? JSON.stringify([...cut]) : '';
  const [ground, setGround] = useState('#e9e4da');
  useEffect(() => {
    // The ground is the window's own background, so the home stands in it.
    const read = () => { const el = canvas.current; if (el) setGround(hexOf(getComputedStyle(el.parentElement!).backgroundColor) ?? '#e9e4da'); };
    read();
    const watch = new MutationObserver(read);
    watch.observe(document.documentElement, { attributes: true });
    // With the theme following the computer's, nothing on the page changes but its colors.
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    dark.addEventListener('change', read);
    return () => { watch.disconnect(); dark.removeEventListener('change', read); };
  }, []);
  // The home is built once for all hours: only its light changes with them.
  const built = useMemo(() => toScene(home, { cut: cut ?? undefined, ground, upTo }), [home, cutKey, ground, upTo]); // eslint-disable-line react-hooks/exhaustive-deps
  const hour = useGliding(look.hour);
  const doc = useMemo(() => atHour(built, hour), [built, hour]);
  seen.current = { doc, cam, rendered: look.rendered };
  const [pictured, setPictured] = useState(false);
  const camera = useMemo(() => ({ lens: 35, exposure: exposureAt(hour) }), [hour]);
  const drag = useRef<{ x: number; y: number; cam: Camera; pan: boolean } | null>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    try { view.current = new SceneRenderer(el); view.current.look = 'lit'; view.current.clean = true; view.current.pictures = surfacePicture; } catch { setFailed(true); }
    const a = el.clientWidth / Math.max(1, el.clientHeight);
    const c = framing(box.min, box.max, LOOK, a, 4);
    // A home is flat and wide: it can stand closer than the box round it.
    setCam({ ...c, dist: c.dist * 0.94 });
    return () => { view.current?.dispose(); view.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  /** Behind the Rendered picture nobody sees this view, so it is left as it is: the graphics card is that one's. */
  const behind = look.rendered && pictured;
  const draw = useCallback(() => {
    const el = canvas.current, v = view.current;
    if (!el || !v || behind) return;
    const w = el.clientWidth, h = el.clientHeight;
    if (el.width !== Math.round(w * devicePixelRatio)) { el.width = Math.round(w * devicePixelRatio); el.height = Math.round(h * devicePixelRatio); }
    v.draw(doc, geometry, cam, FOV);
  }, [doc, geometry, cam, behind]);
  useDraw(draw);
  // In sight again, it shows the home as it is now from its first frame.
  const drawNow = useRef(draw);
  drawNow.current = draw;
  useLayoutEffect(() => { if (!behind) drawNow.current(); }, [behind]);
  // Rendered is prepared once the scene has been open for a moment, so it is there when it is chosen.
  useEffect(() => { const t = window.setTimeout(warmTracer, 1500); return () => window.clearTimeout(t); }, []);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(() => draw());
    watch.observe(el);
    const wheel = (e: WheelEvent) => { e.preventDefault(); setCam((c) => ({ ...c, dist: Math.max(1, Math.min(500, c.dist * Math.exp(e.deltaY * 0.0015))) })); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { watch.disconnect(); el.removeEventListener('wheel', wheel); };
  }, [draw]);
  return (
    <div className="rooms-stage rooms-3d">
      {look.rendered && !failed && <SceneRendered doc={doc} cam={cam} fov={FOV} camera={camera} pictures={surfacePicture} picturesIn={0} busy={false} paused={paused} keep onPicture={setPictured} onFail={onFail} />}
      <canvas ref={canvas} className="rooms-canvas" role="application" aria-label="3D view" data-behind={behind || undefined} onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, cam, pan: e.button !== 0 || e.shiftKey }; }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (!d.pan) { setCam({ ...d.cam, yaw: d.cam.yaw - dx * 0.008, pitch: Math.max(-1.55, Math.min(1.55, d.cam.pitch + dy * 0.008)) }); return; }
          const per = (2 * d.cam.dist * Math.tan(FOV / 2)) / (canvas.current?.clientHeight || 1);
          const { yaw, pitch } = d.cam;
          const right: Vec3 = [-Math.sin(yaw), Math.cos(yaw), 0];
          const up: Vec3 = [-Math.sin(pitch) * Math.cos(yaw), -Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch)];
          setCam({ ...d.cam, target: [0, 1, 2].map((k) => d.cam.target[k]! - (right[k]! * dx - up[k]! * dy) * per) as Vec3 });
        }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
      {failed && <p className="rooms-problem" role="alert">This computer could not draw in 3D here (WebGL is off), but the plan can still be drawn and saved.</p>}
      <div className="rooms-day glass-over">
        <Slider label="Time of day" value={look.hour} min={FIRST_LIGHT} max={LAST_LIGHT} step={0.25} bigStep={1} reset={10} format={hourWords} onChange={(hour) => onLook({ hour })} />
      </div>
    </div>
  );
}

function WallInspector({ w, level, onEdit, onThickness, onDelete }: { w: Wall; level: Level; onEdit: (fn: (w: Wall, h: Home) => void, live?: boolean) => void; onThickness: (t: number) => void; onDelete: () => void }) {
  const len = wallLength(w);
  return (
    <div className="rooms-inspector" aria-label="This wall">
      <strong data-own-name>Wall</strong>
      <Num label="Length" value={len} min={0.05} max={200} onChange={(v, live) => onEdit((x) => { const f = frameOf(x); x.b = [r3(x.a[0] + f.d[0] * v), r3(x.a[1] + f.d[1] * v)]; }, live)} />
      <Num label="Thickness" value={w.thickness} step={0.01} min={0.02} max={2} onChange={(v, live) => { onThickness(v); onEdit((x) => { x.thickness = v; }, live); }} />
      <Num label="Height" value={w.height ?? level.height} min={0.1} max={50} onChange={(v, live) => onEdit((x) => { if (Math.abs(v - level.height) < 1e-6) delete x.height; else x.height = v; }, live)} />
      <div className="rooms-row"><Button danger onClick={onDelete}>Delete wall</Button></div>
    </div>
  );
}

function PieceInspector({ f, onEdit, onDelete }: { f: Piece; onEdit: (fn: (f: Piece) => void, live?: boolean) => void; onDelete: () => void }) {
  const t = FURNITURE[f.kind];
  const colour = toneColour(f);
  return (
    <div className="rooms-inspector" aria-label={`This ${t.name.toLowerCase()}`}>
      <strong data-own-name>{t.name}</strong>
      <Num label="Width" value={f.w} min={0.05} max={20} onChange={(v, live) => onEdit((x) => { x.w = v; }, live)} />
      <Num label="Depth" value={f.d} min={0.05} max={20} onChange={(v, live) => onEdit((x) => { x.d = v; }, live)} />
      <Num label="Height" value={f.h} min={0.005} max={10} onChange={(v, live) => onEdit((x) => { x.h = v; }, live)} />
      <Num label="Turn" value={f.turn} step={15} min={-360} max={720} unit="°" onChange={(v, live) => onEdit((x) => { x.turn = turned(v, 0); }, live)} />
      <div className="rooms-row"><Button title="Turn a quarter (R)" onClick={() => onEdit((x) => { x.turn = turned(x.turn, 90); })}>Turn 90°</Button></div>
      <div className="rooms-group" role="group" aria-label="Color">
        <span className="muted">Color</span>
        <div className="rooms-swatches">
          {PIECE_COLOURS.map(([c]) => <button key={c} type="button" className="rooms-swatch" style={{ background: c }} aria-label={c} aria-pressed={colour === c} onClick={() => onEdit((x) => { x.colour = c; })} />)}
          <input type="color" aria-label="Furniture color" value={colour} onChange={(e) => onEdit((x) => { x.colour = e.target.value; })} />
        </div>
      </div>
      <div className="rooms-row"><Button onClick={() => onEdit((x) => { x.w = t.w; x.d = t.d; x.h = t.h; delete x.colour; })}>Usual size and color</Button><Button danger onClick={onDelete}>Delete</Button></div>
    </div>
  );
}

function OpeningInspector({ o, wall, onEdit, onDelete }: { o: Opening; wall: Wall | undefined; onEdit: (fn: (o: Opening) => void, live?: boolean) => void; onDelete: () => void }) {
  const len = wall ? wallLength(wall) : 10;
  const turn = () => onEdit((x) => { const next = (((x.swing ?? 0) + 1) % 4) as 0 | 1 | 2 | 3; if (next) x.swing = next; else delete x.swing; });
  return (
    <div className="rooms-inspector" aria-label={o.kind === 'door' ? 'This door' : 'This window'}>
      <strong data-own-name>{o.kind === 'door' ? 'Door' : 'Window'}</strong>
      <Num label="Width" value={o.width} min={0.1} max={len} onChange={(v, live) => onEdit((x) => { x.width = v; }, live)} />
      <Num label="Height" value={o.height} min={0.1} max={10} onChange={(v, live) => onEdit((x) => { x.height = v; }, live)} />
      {o.kind === 'window' && <Num label="Sill" value={o.sill} min={0} max={10} onChange={(v, live) => onEdit((x) => { x.sill = v; }, live)} />}
      <Num label="From the wall’s start" value={o.at - o.width / 2} min={0} max={Math.max(0, len - o.width)} onChange={(v, live) => onEdit((x) => { x.at = v + x.width / 2; }, live)} />
      {o.kind === 'door' && <div className="rooms-row"><Button title="Changes the side and the end it opens from" onClick={turn}>Turn the door</Button></div>}
      <div className="rooms-row"><Button danger onClick={onDelete}>Delete {o.kind}</Button></div>
    </div>
  );
}

function RoomInspector({ room, onEdit, onDelete }: { room: Room; onEdit: (fn: (l: { name: string; floor?: string }) => void) => void; onDelete?: () => void }) {
  const [name, setName] = useState(room.label?.name ?? '');
  useEffect(() => { setName(room.label?.name ?? ''); }, [room.label?.name, room.label?.id]);
  const floor = room.label?.floor ?? FLOOR_DEFAULT;
  const perimeter = room.floor.reduce((s, p, i) => { const q = room.floor[(i + 1) % room.floor.length]!; return s + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
  return (
    <div className="rooms-inspector" aria-label="This room">
      <strong data-own-name>Room</strong>
      <TextRow label="Name" value={name} placeholder="Kitchen" maxLength={80} onChange={setName}
        onBlur={() => { if (name.trim() && name.trim() !== room.label?.name) onEdit((l) => { l.name = name.trim(); }); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) onEdit((l) => { l.name = name.trim(); }); }} />
      <dl className="rooms-facts">
        <div><dt>Floor area</dt><dd>{areaWords(room.area)}</dd></div>
        <div><dt>Round the walls</dt><dd>{lengthWords(perimeter)}</dd></div>
      </dl>
      <div className="rooms-group" role="group" aria-label="Floor">
        <span className="muted">Floor</span>
        <div className="rooms-swatches">
          {FLOORS.map((f) => <button key={f.name} type="button" className="rooms-swatch" style={{ background: f.colour }} aria-label={f.name} title={f.name} aria-pressed={floor === f.colour} onClick={() => onEdit((l) => { l.floor = f.colour; })} />)}
          <input type="color" aria-label="Floor color" value={floor} onChange={(e) => onEdit((l) => { l.floor = e.target.value; })} />
        </div>
      </div>
      {onDelete && <div className="rooms-row"><Button onClick={onDelete}>Forget the name</Button></div>}
    </div>
  );
}

const ROOFS: { value: RoofKind; label: string }[] = [{ value: 'gable', label: 'Gable' }, { value: 'hip', label: 'Hip' }, { value: 'shed', label: 'Shed' }, { value: 'flat', label: 'Flat' }];
function RoofRows({ roof, onRoof }: { roof: Roof | undefined; onRoof: (fn: (r: Roof | undefined) => Roof | undefined, live?: boolean) => void }) {
  const edit = (to: Partial<Roof>, live?: boolean) => onRoof((r) => ({ ...(r ?? ROOF), ...to }), live);
  return (
    <div className="rooms-group rooms-roof" role="group" aria-label="Roof">
      <strong>Roof</strong>
      {!roof ? <div className="rooms-row"><Button onClick={() => edit({})}>Add a roof</Button></div> : <>
        <Segmented label="Kind of roof" value={roof.kind} choices={ROOFS} onChange={(kind) => edit({ kind })} />
        {roof.kind !== 'flat' && <ValueRow label="Pitch" value={Math.round(roof.pitch)} unit="°" step={1} min={5} max={60} onChange={(pitch, live) => edit({ pitch }, live)} />}
        <Num label="Overhang" value={roof.overhang} step={0.05} min={0} max={1.5} onChange={(overhang, live) => edit({ overhang }, live)} />
        <div className="rooms-swatches">
          {ROOF_COLOURS.map((c) => <button key={c.name} type="button" className="rooms-swatch" style={{ background: c.colour }} aria-label={c.name} title={c.name} aria-pressed={roof.colour === c.colour} onClick={() => edit({ colour: c.colour })} />)}
          <input type="color" aria-label="Roof color" value={roof.colour} onChange={(e) => edit({ colour: e.target.value })} />
        </div>
        <div className="rooms-row">
          {roof.kind === 'shed' && <Button title="Changes the side it falls to" onClick={() => onRoof((r) => { const { turn, ...rest } = r ?? ROOF, next = (((turn ?? 0) + 1) % 4) as 0 | 1 | 2 | 3; return next ? { ...rest, turn: next } : rest; })}>Turn the slope</Button>}
          <Button danger onClick={() => onRoof(() => undefined)}>Remove the roof</Button>
        </div>
      </>}
    </div>
  );
}

const SHAPES: { value: StairShape; label: string }[] = [{ value: 'straight', label: 'Straight' }, { value: 'l', label: 'L' }, { value: 'u', label: 'U' }, { value: 'spiral', label: 'Spiral' }];
function StairsInspector({ s, home, onEdit, onAddLevel, onDelete }: { s: Stair; home: Home; onEdit: (fn: (s: Stair) => void, live?: boolean) => void; onAddLevel: () => void; onDelete: () => void }) {
  const { above, height } = levelAbove(home, s.level), lies = layStairs(s, height);
  return (
    <div className="rooms-inspector" aria-label="These stairs">
      <strong data-own-name>Stairs</strong>
      <Segmented label="Shape" value={s.shape} choices={SHAPES} onChange={(shape) => onEdit((x) => { x.shape = shape; if (shape === 'straight') delete x.mirror; })} />
      <Num label="Width" value={s.width} min={0.4} max={5} onChange={(v, live) => onEdit((x) => { x.width = v; }, live)} />
      <Num label="Step depth" value={s.step} step={0.01} min={0.1} max={1} onChange={(v, live) => onEdit((x) => { x.step = v; }, live)} />
      <Num label="Turn" value={s.turn} step={15} min={-360} max={720} unit="°" onChange={(v, live) => onEdit((x) => { x.turn = turned(v, 0); }, live)} />
      <div className="rooms-row">
        <Button title="Turn a quarter (R)" onClick={() => onEdit((x) => { x.turn = turned(x.turn, 90); })}>Turn 90°</Button>
        {s.shape !== 'straight' && <Button title="Changes which way they turn going up" onClick={() => onEdit((x) => { if (x.mirror) delete x.mirror; else x.mirror = true; })}>Mirror</Button>}
      </div>
      <dl className="rooms-facts">
        <div><dt>Up to</dt><dd>{above?.name ?? 'No level above yet'}</dd></div>
        <div><dt>Steps</dt><dd>{lies.steps}, each {roomsUnits() === 'imperial' ? `${Math.round((lies.rise / FOOT) * 120) / 10}″` : `${Math.round(lies.rise * 1000) / 10} cm`} high</dd></div>
      </dl>
      <div className="rooms-row">{!above && <Button onClick={onAddLevel}>Add a level</Button>}<Button danger onClick={onDelete}>Delete stairs</Button></div>
    </div>
  );
}

function HomeInspector({ home, level, rooms, onRoom, onLevel, onRoof, onAddLevel, onDeleteLevel }: {
  home: Home; level: Level; rooms: readonly Room[]; onRoom: (at: Vec2) => void; onLevel: (fn: (l: Level) => void, live?: boolean) => void; onRoof: (fn: (r: Roof | undefined) => Roof | undefined, live?: boolean) => void; onAddLevel: () => void; onDeleteLevel?: () => void;
}) {
  const [name, setName] = useState(level.name);
  useEffect(() => { setName(level.name); }, [level.id, level.name]);
  const { area, counts } = totalsOf(home);
  return (
    <div className="rooms-inspector" aria-label="This home">
      <div className="rooms-total"><strong>{areaWords(area)}</strong><span className="muted">{counts}</span></div>
      {rooms.length > 0 && (
        <ul className="rooms-list" aria-label="Rooms on this level">
          {rooms.map((r, i) => (
            <li key={i}><button type="button" onClick={() => onRoom(r.at)}>
              <span className="rooms-list-floor" style={{ background: r.label?.floor ?? FLOOR_DEFAULT }} aria-hidden="true" />
              <span className="rooms-list-name">{r.label?.name ?? 'Room'}</span><span className="muted">{areaWords(r.area)}</span>
            </button></li>
          ))}
        </ul>
      )}
      <div className="rooms-group" role="group" aria-label="Level">
        <strong>Level</strong>
        <TextRow label="Name" value={name} maxLength={80} onChange={setName} onBlur={() => { if (name.trim()) onLevel((l) => { l.name = name.trim(); }); }} />
        <Num label="Above the ground" value={level.z} min={-100} max={1000} onChange={(v, live) => onLevel((l) => { l.z = v; }, live)} />
        <Num label="Wall height" value={level.height} min={0.5} max={50} onChange={(v, live) => onLevel((l) => { l.height = v; }, live)} />
      </div>
      <div className="rooms-row"><Button onClick={onAddLevel}>Add a level</Button>{onDeleteLevel && <Button danger onClick={onDeleteLevel}>Delete this level</Button>}</div>
      {home.walls.length > 0 && <RoofRows roof={home.roof} onRoof={onRoof} />}
    </div>
  );
}

function AskDialog({ open, onOpenChange, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Rooms with Mobius" description="Say what to draw or change. Mobius changes the home, and you keep or discard it."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="rooms-words">
        <span>What should it be?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="A three-bedroom house with a garage" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="rooms-ideas" role="group" aria-label="Ideas">
        {ROOMS_IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}
      </div>
    </Dialog>
  );
}
