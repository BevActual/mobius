/**
 * Circuits (docs/design/circuits.md): a circuit drawn on a grid as parts and the wires between their pins, checked as
 * it is drawn, and tried out: it runs, lights glow, and a wire pressed shows its voltage. The file is circuit-format.ts,
 * where wires run is circuit-route.ts, the board it is made on is CircuitBoard.tsx, and what it does is worked out by crates/mobius-circuit through circuit-run.ts.
 */
import { pictureFile, useInEntry } from '../../common/between/handing';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { withSteps, isNotesFailure } from '@mobius/shared';
import { onCommand } from '../../common/basics/commands';
import { NotesSidebar, newItemIn, startPage, type SidebarWords } from '../../common/library/NotesSidebar';
import { EmptyState } from '../../common/basics/EmptyState';
import { WorkWall, hasWork, useWall } from '../../common/library/WorkWall';
import { useUndo } from '../../common/basics/useUndo';
import type { NotesState } from '../../common/library/useNotes';
import type { SheetStart } from '../../common/library/starts';
import { barHeight, AppMenu, BAR_ICONS, Button, Dialog, FootTools, Menu, OneBarAct, OneBarEnd, OneBarTools, OneTool, PanelLayout, PanelTab, PointMenu, Segmented, ToolbarControls, ToolbarUndoFrom, barIcon, useInspector, useListAside, useNoSide, useOneBar, useShowPanelTab, useStepBack, useToolbarTabs, type BarTool, type MenuEntry, type PanelSpec } from '../../ui';
import { GROUPS, KINDS, boundsOf, endAt, freshId, inWords, kindOf, parseCircuit, pinAt, pinsOf, placed, bodyOf, same, settingOf, valueWords, writeCircuit, type Circuit, type Part, type Turn, type Vec2 } from './circuit-format';
import { addWire, dots, fromLine, joinOnto, moveParts, remove, rename, routes, tidy, touch } from './circuit-route';
import { KindIcon, Leads, PartDrawing, PartMarks, type Working } from './CircuitSymbol';
import { CircuitCard } from './CircuitCard';
import { CircuitFind } from './CircuitFind';
import { doesWords } from './circuit-says';
import { CircuitInspector, Checks, PartInspector, TryPanel } from './CircuitPanels';
import { BoardInspector, BoardPage, useBoard, type BoardFile } from './CircuitBoard';
import { CircuitScope } from './CircuitScope';
import { Runner, firstTraces, litOf, measure, netWords, shapeOf, soundsAt, speedFor, speedWords, WINDOW, type Look, type Problem } from './circuit-run';
import { CircuitPicture, NET_COLORS, circuitSvg, partsRows, wirePath } from './circuit-picture';
import { CIRCUIT_STARTS, startText } from './circuit-starts';
import './circuits-app.css';

export const CIRCUITS_WORDS: SidebarWords = {
  app: 'Circuits', group: 'folder', groups: 'Folders', item: 'circuit', items: 'circuits', defaultGroup: 'Circuits',
  about: 'Circuits are kept as JSON files in your workspace: the parts, their values and the wires between their pins, so Mobius can read and change them too.',
};

export function CircuitsSidebar(props: { circuits: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { circuits, ...rest } = props;
  return <NotesSidebar notes={circuits} words={CIRCUITS_WORDS} {...rest} />;
}

type ViewProps = { circuits: NotesState; /** The list of circuits, from the shell. */ listPanels: readonly PanelSpec[]; onAsk?: (prompt: string) => void; onSheet?: (start: SheetStart) => void; /** Opens a part in CAD. */ onPart?: (path: string, title: string) => void };
type BringIn = { /** Asks for a KiCad schematic, which becomes a new circuit. */ kicad: () => void };
const newCircuit = (notes: NotesState) => newItemIn(notes, null, CIRCUITS_WORDS.defaultGroup);

export function CircuitsView(props: ViewProps) {
  const { circuits: notes } = props;
  const wall = useWall(notes.page?.path);
  const picker = useRef<HTMLInputElement>(null);
  /** What came of the last schematic brought in, when there is something to say about it. */
  const [brought, setBrought] = useState<{ title: string; says: readonly string[] } | null>(null);
  const bring = async (f: File) => {
    try {
      const { fromKicad } = await import('./circuit-kicad-in');
      const got = fromKicad(await f.text());
      if ('problem' in got) { setBrought({ title: 'It could not be opened', says: [got.problem] }); return; }
      const name = f.name.replace(/\.kicad_sch$/i, '');
      wall.hide();
      await startPage(notes, { id: 'kicad', name, title: name, content: got.text }, CIRCUITS_WORDS.defaultGroup ?? 'Circuits');
      setBrought(got.notes.length ? { title: `${name} is open`, says: got.notes } : null);
    } catch { setBrought({ title: 'It could not be opened', says: ['Something in this file could not be read.'] }); }
  };
  const kicad = () => picker.current?.click();
  return (
    <>
      <CircuitPages {...props} wall={wall} kicad={kicad} />
      <input ref={picker} type="file" accept=".kicad_sch" hidden aria-label="KiCad schematic" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void bring(f); }} />
      <Dialog open={!!brought} onOpenChange={(o) => { if (!o) setBrought(null); }} title={brought?.title ?? ''} actions={<Button kind="primary" onClick={() => setBrought(null)}>OK</Button>}>
        <ul className="circ-brought">{brought?.says.map((x) => <li key={x}>{x}</li>)}</ul>
      </Dialog>
    </>
  );
}
function CircuitPages(props: ViewProps & BringIn & { wall: ReturnType<typeof useWall> }) {
  const { circuits: notes, wall } = props;
  if (notes.page && !wall.open) return <OpenCircuit key={notes.page.path} {...props} onAll={wall.show} />;
  const starts = CIRCUIT_STARTS.map((s) => ({ id: s.id, name: s.name, preview: <span className="starts-item-svg"><CircuitPicture circuit={s.circuit} /></span>, run: () => { wall.hide(); void startPage(notes, { id: s.id, name: s.name, title: s.name, content: startText(s) }, CIRCUITS_WORDS.defaultGroup ?? 'Circuits'); } }));
  return (
    <PanelLayout app="circuits" panels={props.listPanels}>
      <section className="circ-view circ-empty empty" data-wall={hasWork(notes) || undefined} aria-label="Circuits">
        {hasWork(notes)
          ? <WorkWall notes={notes} app="circuits" item="circuit" items="circuits" onNew={() => newCircuit(notes)} onOpen={(f) => { wall.hide(); void notes.open(f.path, f.title); }} starts={starts} cover={(f) => <FileCover path={f.path} modified={f.modified} />} />
          : <EmptyState waiting={!notes.loaded} app="circuits" title="No circuits yet" line="Draw a circuit from parts and wires, then try it: see what lights up, and what each wire does." action={{ label: 'New circuit', run: () => newCircuit(notes), keys: 'Ctrl+N' }} also={{ label: 'Open a KiCad schematic…', run: props.kicad }} starts={starts} />}
      </section>
    </PanelLayout>
  );
}
function FileCover({ path, modified }: { path: string; modified: number }) {
  const [circuit, setCircuit] = useState<Circuit | null>(null);
  useEffect(() => {
    let live = true;
    void window.mobius.circuits?.read(path).then((got) => { if (!live || isNotesFailure(got)) return; const read = parseCircuit(got.content); if ('circuit' in read && read.circuit.parts.length) setCircuit(read.circuit); });
    return () => { live = false; };
  }, [path, modified]);
  return <span className="wall-cover circ-cover" data-app="circuits">{circuit && <CircuitPicture circuit={circuit} />}</span>;
}

type Mode = 'circuit' | 'try' | 'board';
const MODES = [{ id: 'circuit', label: 'Circuit', title: 'Circuit: draw it (1)' }, { id: 'try', label: 'Try it', title: 'Try it: see what it does (2)' }, { id: 'board', label: 'Board', title: 'Board: lay it out to be made (3)' }] as const;
/** A window this wide has room for the circuit and a card; CARD is what the card takes of it. */
const CARD_FITS = 860, CARD = 300;
interface View { x: number; y: number; k: number }
/** Where a wire starts or stops: on a pin or a joint, on another wire, or on nothing. */
type Spot = { at: Vec2; end?: string; wire?: string };
type Gesture =
  | { kind: 'pan'; sx: number; sy: number; view: View; moved: boolean }
  | { kind: 'move'; ids: ReadonlySet<string>; start: Vec2; by: Vec2; moved: boolean; /** Pressed with others chosen: let go without moving, it alone is. */ alone: string | null }
  | { kind: 'bend'; wire: string; piece: number; path: Vec2[]; start: Vec2; by: number; moved: boolean }
  | { kind: 'joint'; id: string; at: Vec2; moved: boolean }
  | { kind: 'box'; from: Vec2; to: Vec2; had: ReadonlySet<string>; moved: boolean }
  | { kind: 'wire'; sx: number; sy: number; moved: boolean }
  | { kind: 'hold'; part: string; moved: boolean };

const NOTHING: ReadonlySet<string> = new Set();
const EMPTY_LOOK: Look = { nets: [], problems: [] };
const snap = (p: Vec2): Vec2 => [Math.round(p[0]) + 0, Math.round(p[1]) + 0];
const base64 = (bytes: Uint8Array): string => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
/** What was copied, for this window: parts and the wires among them. */
let copied: Circuit | null = null;

const ICONS = {
  wire: barIcon('M3.500 14.500h5v-9h8M3.500 14.500h.01M16.500 5.500h.01'),
  battery: barIcon('M2.500 10h6M8.500 4.500v11M11.500 7.500v5M11.500 10h6'), find: barIcon('M9 4a5 5 0 1 0 0 10A5 5 0 0 0 9 4M12.800 12.800l3.700 3.700'), stop: barIcon('M6.500 6.500h7v7h-7z'),
  play: barIcon('M7 4.500v11l9-5.500z'), pause: barIcon('M7 4.500v11M13 4.500v11'), again: barIcon('M4.500 10a5.500 5.500 0 1 0 1.700-4M4.500 3.500v3h3'),
  scope: barIcon('M2.500 10h3l2-5.500 4 11 2.500-7 1 1.500h2.500'),
  slow: barIcon('M10 3.500a6.500 6.500 0 1 0 6.500 6.500M10 6.500V10l2.500 1.500M13 3.500v3M16.500 3.500v3'),
  turn: barIcon('M4.500 10a5.500 5.500 0 1 1 1.700 4M4.500 16.500v-3h3'), flip: barIcon('M10 3v14M7 6.500 3 13.500h4zM13 6.500l4 7h-4z'), side: barIcon('M10 3 3 7l7 4 7-4zM3 12l7 4 7-4'), see: barIcon('M2.500 10S5.500 5 10 5s7.500 5 7.500 5-3 5-7.500 5-7.500-5-7.500-5zM10 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4'), bin: barIcon('M4 6h12M8 6V4h4v2M5.500 6l.700 10h7.600l.700-10'),
};

/** The board's tools at its foot, each under a word that fits there. */
const BOARD_WORDS = [['Lay the copper again', 'Copper'], ['Place the parts again', 'Place'], ['From below', 'Below'], ['Copper only', 'Bare'], ['Turn', 'Turn']] as const;
const CHIPS = new Set(['Chips', 'Logic', 'Other']);
const asRows = (tools: readonly BarTool[]): MenuEntry[] => tools.flatMap((t) => (t.menu ? t.menu.map((e) => ({ ...e })) : [{ label: t.label, icon: t.icon, ...(t.disabled ? { disabled: true } : {}), ...(t.pressed === undefined ? {} : { checked: t.pressed }), run: t.run ?? (() => undefined) }]));

/** What Mobius is asked when the person says what to draw or change. */
export function circuitPrompt(words: string, c: Circuit, chosen: readonly string[], problems: readonly Problem[]): string {
  const parts = c.parts.filter((p) => !kindOf(p.kind)?.quiet).map((p) => `${p.id} (${kindOf(p.kind)!.name}${valueWords(p) ? `, ${valueWords(p)}` : ''})`);
  return [
    `Work on this circuit: "${words.trim()}".`,
    parts.length ? `Its parts: ${parts.join(', ')}.` : 'It is empty so far.',
    chosen.length ? `Chosen now: ${chosen.join(', ')}.` : '',
    problems.length ? `What the checks say: ${problems.map((p) => p.says).join(' ')}` : '',
    'Read skills.read app:circuits for the file format. If it is to be changed, change the file, keep the ids of what stays, use circuit.check and circuit.run to see that it does what was asked, and say in a sentence what it does now.',
  ].filter(Boolean).join(' ');
}
const IDEAS = ['Make the light blink twice as fast', 'Add a second light that is on when the first is off', 'What does each part do?', 'Make it run from a 9 V battery'];

const TABS = [{ id: 'home', label: 'Draw', key: 'D' }] as const;
function CircuitTabs() { useToolbarTabs(TABS); return null; }

function OpenCircuit({ circuits: notes, listPanels, onAsk, onSheet, onPart, onAll, kicad }: ViewProps & BringIn & { onAll: () => void }) {
  const one = useOneBar();
  // With the Desk on (docs/design/apps-and-the-desk.md): parts at the foot, a card beside the circuit, Run in the bar.
  const foot = useNoSide(), showPanel = useShowPanelTab(), panelOpen = useInspector().open;
  const aside = useListAside(listPanels);
  const path = notes.page?.path ?? null;
  const parsed = useMemo(() => parseCircuit(notes.text), [notes.text]);
  const file = 'circuit' in parsed ? parsed.circuit : null;
  const [mode, setMode] = useState<Mode>('circuit');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(NOTHING);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [draft, setDraft] = useState<Circuit | null>(null);
  /** A wire being drawn: where it began and the corners clicked since. */
  const [wiring, setWiring] = useState<{ from: Spot | null; via: Vec2[] } | null>(null);
  const [placing, setPlacing] = useState<{ kind: string; turn: Turn; flip: boolean } | null>(null);
  const [hover, setHover] = useState<Vec2 | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [finding, setFinding] = useState(false);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const [look, setLook] = useState<Look>(EMPTY_LOOK);
  /** There is room for a card beside the circuit. */
  const [wide, setWide] = useState(true);
  const root = useRef<HTMLElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 4000); return () => window.clearTimeout(t); }, [note]);

  // ---- Changing it ----
  const history = useUndo('circuits', path, notes.text, notes.edit);
  const change = useCallback((fn: (c: Circuit) => void) => {
    if (!file) return;
    const next = structuredClone(file);
    fn(next);
    const text = writeCircuit(next);
    if (text === notes.text) return;
    history.record(notes.text, text);
    notes.edit(text);
  }, [file, notes, history]);
  const historyNow = useRef(history);
  historyNow.current = history;
  useEffect(() => {
    const offUndo = onCommand('undo', () => { historyNow.current.undo(); });
    const offRedo = onCommand('redo', () => { historyNow.current.redo(); });
    return () => { offUndo(); offRedo(); };
  }, []);
  const c = draft ?? file ?? { parts: [], joints: [], wires: [], rest: {} };
  const paths = useMemo(() => routes(c), [c]);
  const chosenPart = chosen.size === 1 ? c.parts.find((p) => chosen.has(p.id)) ?? null : null;
  const chosenParts = c.parts.filter((p) => chosen.has(p.id));
  // What is gone (an undo, Mobius) is not chosen any more.
  useEffect(() => { if (!file || !chosen.size) return; const all = new Set([...file.parts, ...file.wires, ...file.joints].map((x) => x.id)); if ([...chosen].some((id) => !all.has(id))) setChosen(new Set([...chosen].filter((id) => all.has(id)))); }, [file, chosen]);
  const editPart = (id: string, fn: (p: Part) => void) => change((n) => { const p = n.parts.find((x) => x.id === id); if (p) fn(p); });

  // ---- What is joined to what, and what is wrong: asked of the same code that runs it ----
  const text = useMemo(() => (file ? writeCircuit(c) : ''), [c, file]);
  const settled = draft ? null : text;
  useEffect(() => {
    if (settled === null || !window.mobius.circuits?.look) return undefined;
    let live = true;
    const t = window.setTimeout(() => { void window.mobius.circuits!.look!(settled).then((got) => { if (live && got.ok) setLook({ nets: got.nets, problems: got.problems }); }).catch(() => undefined); }, 120);
    return () => { live = false; window.clearTimeout(t); };
  }, [settled]);

  // ---- The page: where it is and how large ----
  useEffect(() => {
    const el = svg.current;
    if (!el) return undefined;
    const see = () => { setSize([el.clientWidth, el.clientHeight]); setWide((el.closest('.circ-view')?.clientWidth ?? 0) >= CARD_FITS); };
    const watch = new ResizeObserver(see);
    watch.observe(el);
    see();
    return () => watch.disconnect();
  }, []);
  const [scopeShown, setScopeShown] = useState(!foot);
  const scoped = mode === 'try' && scopeShown;
  const following = useRef(true);
  const fit = useCallback(() => {
    if (size[0] < 2) return;
    const { min, max } = boundsOf(c, paths);
    // Clear of the bar over it and of what is at its foot: the scope, the parts.
    const top = one ? barHeight(svg.current) + 8 : 16, under = (scoped ? Math.min(230, size[1] * 0.36) + 24 : 40) + (foot ? scoped ? 76 : 56 : 0);
    const h = Math.max(80, size[1] - top - under), fits = (w: number) => Math.max(5, Math.min(24, w / Math.max(1, max[0] - min[0]), h / Math.max(1, max[1] - min[1])));
    // In the middle, or to the left of where the card stands when it would be under it. The same before and after Run.
    const middle = fits(size[0] - 72), covered = foot && wide && size[0] / 2 + ((max[0] - min[0]) / 2 + 2) * middle > size[0] - CARD;
    const w = covered ? size[0] - CARD : size[0], k = covered ? fits(w - 72) : middle;
    setView({ k, x: w / 2 - ((min[0] + max[0]) / 2) * k, y: top + h / 2 - ((min[1] + max[1]) / 2) * k });
  }, [size, c, paths, scoped, one, foot, wide]);
  useEffect(() => { if (following.current && !gesture) fit(); }, [size, scoped, one, wide]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = view ?? { x: size[0] / 2, y: size[1] / 2, k: 20 };
  const toGrid = (clientX: number, clientY: number): Vec2 => { const r = svg.current!.getBoundingClientRect(); return [(clientX - r.left - v.x) / v.k, (clientY - r.top - v.y) / v.k]; };
  const vNow = useRef(v);
  vNow.current = v;
  useEffect(() => {
    const el = svg.current;
    if (!el) return undefined;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      following.current = false;
      const r = el.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      setView((was) => { const now = was ?? vNow.current, k = Math.max(3, Math.min(90, now.k * Math.exp(-e.deltaY * 0.0015))); return { k, x: mx - ((mx - now.x) * k) / now.k, y: my - ((my - now.y) * k) / now.k }; });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  // ---- What is under the pointer ----
  /** A pin or a joint within reach. */
  const endNear = (p: Vec2, reach = 9): string | null => {
    let best: string | null = null, d = Math.max(0.3, Math.min(0.8, reach / v.k));
    for (const part of c.parts) for (const q of pinsOf(part)) { const at = pinAt(part, q), far = Math.hypot(at[0] - p[0], at[1] - p[1]); if (far < d) { best = `${part.id}.${q.id}`; d = far; } }
    for (const j of c.joints) { const far = Math.hypot(j.at[0] - p[0], j.at[1] - p[1]); if (far <= d) { best = j.id; d = far; } }
    return best;
  };
  const wireNear = (p: Vec2): { id: string; piece: number; at: Vec2 } | null => {
    let best: { id: string; piece: number; at: Vec2 } | null = null, d = Math.min(0.8, 7 / v.k);
    for (const [id, way] of paths) way.slice(1).forEach((b, i) => { const near = fromLine(p, way[i]!, b); if (near.d < d) { best = { id, piece: i, at: near.at }; d = near.d; } });
    return best;
  };
  const partAt = (p: Vec2): Part | null => {
    const more = Math.max(0.35, 5 / v.k);
    return [...c.parts].reverse().find((part) => {
      const { quiet } = kindOf(part.kind)!;
      if (part.kind === 'ground') { const [x, y] = placed({ at: [0, 0], turn: ((360 - part.turn) % 360) as Turn }, [p[0] - part.at[0], p[1] - part.at[1]]); return Math.abs(x) < 1 && y > 0.3 && y < 1.7; }
      if (quiet) return Math.abs(p[0] - part.at[0]) < 1.6 && p[1] < part.at[1] - 0.2 && p[1] > part.at[1] - 1.7;
      const [bx, by] = bodyOf(part), a = placed(part, [-bx, -by]), b = placed(part, [bx, by]);
      return p[0] > Math.min(a[0], b[0]) - more && p[0] < Math.max(a[0], b[0]) + more && p[1] > Math.min(a[1], b[1]) - more && p[1] < Math.max(a[1], b[1]) + more;
    }) ?? null;
  };
  /** Where a wire would start or stop for the pointer at `p`. */
  const spotAt = (p: Vec2): Spot => {
    const end = endNear(p, 12);
    if (end) return { at: endAt(c, end)!.at, end };
    const w = wireNear(p);
    if (w) {
      // On the wire, at a whole square where it has one near.
      const s = snap(w.at), way = paths.get(w.id)!, on = way.slice(1).some((b, i) => fromLine(s, way[i]!, b).d < 0.01);
      if (on) return { at: s, wire: w.id };
    }
    return { at: snap(p) };
  };

  // ---- Wires ----
  const settle = (n: Circuit, spot: Spot): string => {
    if (spot.end) return spot.end;
    if (spot.wire) { const way = routes(n); const on = n.wires.find((w) => (way.get(w.id) ?? []).slice(1).some((b, i) => fromLine(spot.at, way.get(w.id)![i]!, b).d < 0.01)); if (on) return joinOnto(n, on.id, spot.at, way.get(on.id)!); }
    const there = n.joints.find((j) => same(j.at, spot.at));
    if (there) return there.id;
    const id = freshId(n.joints.map((j) => j.id), 'j');
    n.joints.push({ id, at: spot.at });
    return id;
  };
  const drawWire = (n: Circuit, from: Spot, to: Spot, via: readonly Vec2[]): string | null => { const a = settle(n, from), b = settle(n, to); return addWire(n, a, b, via.filter((x) => !same(x, from.at) && !same(x, to.at)))?.id ?? null; };
  const endWire = (to: Spot, via: readonly Vec2[] = wiring?.via ?? []) => {
    const from = wiring?.from;
    if (!from) return;
    if (!same(from.at, to.at) || (from.end && to.end && from.end !== to.end)) change((n) => { drawWire(n, from, to, via); });
    // The tool stays while it was picked, for the next wire; one pulled from a pin is done.
    setWiring(wireTool ? { from: null, via: [] } : null);
  };
  const [wireTool, setWireTool] = useState(false);
  const pickWire = () => { setPlacing(null); setWireTool(true); setWiring({ from: null, via: [] }); setChosen(NOTHING); };
  const letGo = () => { setWireTool(false); setWiring(null); setPlacing(null); };
  const target = wiring && hover ? spotAt(hover) : null;
  /** The wire being drawn, as it would run if it ended here. */
  const ghostWire = useMemo(() => {
    if (!wiring?.from || !target || same(wiring.from.at, target.at)) return null;
    const n = structuredClone(c);
    const id = drawWire(n, wiring.from, target, wiring.via);
    return id ? routes(n).get(id) ?? null : null;
  }, [wiring, target?.at[0], target?.at[1], target?.end, target?.wire, c]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Parts ----
  const place = (kind: string) => { setWireTool(false); setWiring(null); setPlacing({ kind, turn: 0, flip: false }); setChosen(NOTHING); root.current?.focus({ preventScroll: true }); };
  const newPart = (n: Circuit, kind: string, at: Vec2, turn: Turn, flip: boolean): Part => {
    const k = kindOf(kind)!;
    const p: Part = { id: freshId(n.parts.map((x) => x.id), k.letter), kind, at, turn, ...(flip ? { flip } : {}) };
    if (kind === 'chip') p.pins = ['1', '2', '3', '4', '5', '6', '7', '8'];
    if (kind === 'connector') p.pins = ['1', '2'];
    if (kind === 'label') p.net = n.parts.findLast((x) => x.kind === 'label')?.net ?? '5V';
    return p;
  };
  const putDown = (at: Vec2, more: boolean) => {
    if (!placing) return;
    let id = '';
    change((n) => { const p = newPart(n, placing.kind, at, placing.turn, placing.flip); id = p.id; n.parts.push(p); touch(n, new Set([p.id])); });
    setChosen(new Set([id]));
    if (!more) { setPlacing(null); setHover(null); }
  };
  const turnRound = (by: 90 | 270 = 90) => {
    if (placing) { setPlacing({ ...placing, turn: ((placing.turn + by) % 360) as Turn }); return; }
    if (!chosenParts.length) return;
    change((n) => { const these = n.parts.filter((p) => chosen.has(p.id)); const mid = middle(these); for (const p of these) { if (these.length > 1) p.at = snap(placed({ at: mid, turn: by }, [p.at[0] - mid[0], p.at[1] - mid[1]])); p.turn = ((p.turn + by) % 360) as Turn; } loosen(n, chosen); });
  };
  const mirror = () => {
    if (placing) { setPlacing({ ...placing, flip: !placing.flip }); return; }
    change((n) => {
      const these = n.parts.filter((p) => chosen.has(p.id)), mid = middle(these);
      for (const p of these) { p.at = [2 * mid[0] - p.at[0], p.at[1]]; if (p.turn % 180) p.turn = ((p.turn + 180) % 360) as Turn; if (p.flip) delete p.flip; else p.flip = true; }
      loosen(n, chosen);
    });
  };
  const takeAway = () => { if (!chosen.size) return; change((n) => { remove(n, chosen); }); setChosen(NOTHING); };
  const copy = () => { if (chosenParts.length) copied = structuredClone(pick(c, chosen)); };
  const paste = (from: Circuit | null, by: Vec2) => { if (!from) return; let ids: ReadonlySet<string> = NOTHING; change((n) => { ids = putIn(n, from, by); }); setChosen(ids); setWireTool(false); setWiring(null); };
  const duplicate = () => { if (chosenParts.length) paste(structuredClone(pick(c, chosen)), [2, 2]); };

  // ---- Trying it ----
  const [held, setHeld] = useState<string | null>(null);
  const [traces, setTraces] = useState<readonly string[] | null>(null);
  const [probe, setProbe] = useState<{ net: string; at: Vec2 } | null>(null);
  const [, setBeat] = useState(0);
  const runner = useRef<Runner | null>(null);
  const [live, setLive] = useState<ReadonlyMap<string, Working>>(new Map());
  const partsNow = useRef(c.parts);
  partsNow.current = c.parts;
  const running = mode === 'try';
  const tryText = useMemo(() => { if (!running) return ''; return held ? writeCircuit({ ...c, parts: c.parts.map((p) => (p.id === held ? { ...p, on: true } : p)) }) : text; }, [running, held, c, text]);
  const shape = useMemo(() => (running ? shapeOf(c) : ''), [running, c]);
  const lastShape = useRef('');
  const canRun = !!window.mobius.circuits?.run;
  useEffect(() => {
    if (!running || !canRun) return undefined;
    const r = new Runner(window.mobius.circuits!, () => setBeat((n) => n + 1));
    runner.current = r;
    lastShape.current = '';
    let raf = 0, was = performance.now(), said = 0;
    const step = (now: number) => {
      r.tick((now - was) / 1000);
      was = now;
      setLive((old) => {
        const next = new Map<string, Working>();
        for (const p of partsNow.current) {
          const lit = Math.round(litOf(p, r.amps(p.id)) * 20) / 20, on = soundsAt(p, Math.abs(r.amps(p.id)));
          if (lit || on) next.set(p.id, { ...(lit ? { lit } : {}), ...(on ? { on } : {}) });
        }
        return next.size === old.size && [...next].every(([id, w]) => old.get(id)?.lit === w.lit && old.get(id)?.on === w.on) ? old : next;
      });
      // The readings change four times a second: more cannot be read.
      if (now - said > 250) { said = now; setBeat((n) => n + 1); }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); r.stop(); runner.current = null; setLive(new Map()); };
  }, [running, canRun]);
  useEffect(() => {
    const r = runner.current;
    if (!r || !tryText) return;
    const again = shape !== lastShape.current;
    lastShape.current = shape;
    if (again) setTraces(null);
    r.load(tryText, again);
  }, [tryText, shape]);
  useEffect(() => { if (!held) return undefined; const up = () => setHeld(null); window.addEventListener('pointerup', up); window.addEventListener('blur', up); return () => { window.removeEventListener('pointerup', up); window.removeEventListener('blur', up); }; }, [held]);
  const r = runner.current;
  const netMeasure = (i: number) => { const got = r?.past({ net: i }, r.window()) ?? { t: [], v: [] }; return measure(got.t, got.v); };
  /** What to say over the page while it runs: what a part would not live through, or that nothing can run. */
  const alarm = r?.problem ?? r?.stretches.at(-1)?.warnings[0]?.says ?? look.problems.find((p) => p.stops && !p.part && !p.wire)?.says;
  // Chosen once there is a moment to go by, over the whole graph, so that they do not come and go with every change.
  const shownTraces = traces ?? (running && r && r.at > 0 ? firstTraces(look, c, (i) => { const got = r.past({ net: i }, WINDOW * r.speed); return measure(got.t, got.v); }) : []);
  /** Each wire's color while it runs: ground blue, what a supply holds red, the others in turn. */
  const colors = useMemo(() => {
    const out = new Map<string, string>();
    const feeds = new Set(c.parts.filter((p) => p.kind === 'supply').map((p) => `${p.id}.+`));
    let i = 0;
    for (const n of look.nets) if (n.pins.length > 1 || n.ground) out.set(n.name, n.ground ? NET_COLORS.ground : n.pins.some((p) => feeds.has(p)) ? NET_COLORS.power : NET_COLORS.others[i++ % NET_COLORS.others.length]!);
    return out;
  }, [look, c.parts]);
  const netOf = (wire: string) => look.nets.find((n) => n.wires.includes(wire));
  const warnings = r?.stretches.at(-1)?.warnings ?? [];
  const problems = useMemo(() => [...warnings, ...look.problems], [look, r?.stretches.at(-1)]); // eslint-disable-line react-hooks/exhaustive-deps
  const chooseMode = (m: Mode) => { setMode(m); letGo(); setGesture(null); setDraft(null); setProbe(null); if (m !== 'circuit') setChosen((was) => new Set([...was].filter((id) => c.parts.some((p) => p.id === id)))); };
  const pressWire = (id: string, at: Vec2) => {
    const net = netOf(id);
    if (!net) return;
    setProbe({ net: net.name, at });
    if (!net.ground && !shownTraces.includes(net.name)) setTraces([...shownTraces, net.name].slice(-4));
  };
  const toggle = (p: Part) => editPart(p.id, (x) => { x.on = x.on !== true; });

  // ---- The board ----
  const onBoard = mode === 'board';
  const writeBoard = useCallback((b: BoardFile) => change((n) => { n.rest.board = b; }), [change]);
  const board = useBoard(onBoard, file ? text : null, writeBoard);
  const [below, setBelow] = useState(false);
  const [bare, setBare] = useState(false);
  const placedPart = onBoard && chosen.size === 1 ? board.look?.parts.find((p) => chosen.has(p.id)) ?? null : null;
  const turnPlaced = () => void board.change((b) => { for (const p of b.parts) if (chosen.has(p.id)) p.turn = (p.turn + 90) % 360; });

  // ---- The pointer ----
  const press = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!file) return;
    svg.current?.setPointerCapture?.(e.pointerId);
    root.current?.focus({ preventScroll: true });
    const p = toGrid(e.clientX, e.clientY);
    if (e.button === 1 || (e.button === 0 && e.altKey)) { setGesture({ kind: 'pan', sx: e.clientX, sy: e.clientY, view: v, moved: false }); return; }
    if (e.button !== 0) return;
    if (running) {
      const part = partAt(p);
      if (part && !kindOf(part.kind)?.quiet) {
        setChosen(new Set([part.id])); setProbe(null);
        if (part.kind === 'button') { setHeld(part.id); setGesture({ kind: 'hold', part: part.id, moved: false }); } else if (part.kind === 'switch') toggle(part);
        return;
      }
      const end = endNear(p), w = end ? null : wireNear(p);
      const wire = w?.id ?? c.wires.find((x) => x.from === end || x.to === end)?.id;
      if (wire) { pressWire(wire, w?.at ?? endAt(c, end!)!.at); return; }
      setProbe(null);
      setGesture({ kind: 'pan', sx: e.clientX, sy: e.clientY, view: v, moved: false });
      return;
    }
    if (placing) { setHover(p); putDown(snap(p), e.shiftKey); return; }
    if (wiring) {
      const spot = spotAt(p);
      setHover(p);
      if (!wiring.from) { setWiring({ from: spot, via: [] }); setGesture({ kind: 'wire', sx: e.clientX, sy: e.clientY, moved: false }); return; }
      const last = wiring.via.at(-1) ?? wiring.from.at;
      if (spot.end || spot.wire) endWire(spot); else if (same(last, spot.at)) { if (wiring.via.length) endWire(spot, wiring.via.slice(0, -1)); } else setWiring({ ...wiring, via: [...wiring.via, spot.at] });
      return;
    }
    const end = endNear(p);
    const loose = end && c.joints.find((j) => j.id === end);
    if (loose && c.wires.filter((w) => w.from === end || w.to === end).length < 2) { setChosen(new Set([loose.id])); setGesture({ kind: 'joint', id: loose.id, at: loose.at, moved: false }); return; }
    if (end && !e.shiftKey) { setChosen(NOTHING); setWiring({ from: { at: endAt(c, end)!.at, end }, via: [] }); setHover(p); setGesture({ kind: 'wire', sx: e.clientX, sy: e.clientY, moved: false }); return; }
    const part = partAt(p);
    if (part) {
      if (e.shiftKey) { const next = new Set(chosen); if (!next.delete(part.id)) next.add(part.id); setChosen(next); return; }
      const ids = chosen.has(part.id) ? new Set(chosenParts.map((x) => x.id)) : new Set([part.id]);
      if (!chosen.has(part.id)) setChosen(ids);
      setGesture({ kind: 'move', ids, start: p, by: [0, 0], moved: false, alone: ids.size > 1 ? part.id : null });
      return;
    }
    const w = wireNear(p);
    if (w) {
      if (e.shiftKey) { const next = new Set(chosen); if (!next.delete(w.id)) next.add(w.id); setChosen(next); return; }
      setChosen(new Set([w.id]));
      setGesture({ kind: 'bend', wire: w.id, piece: w.piece, path: paths.get(w.id)!, start: p, by: 0, moved: false });
      return;
    }
    if (e.shiftKey) { setGesture({ kind: 'box', from: p, to: p, had: chosen, moved: false }); return; }
    setGesture({ kind: 'pan', sx: e.clientX, sy: e.clientY, view: v, moved: false });
  };
  const move = (e: ReactPointerEvent<SVGSVGElement>) => {
    const p = toGrid(e.clientX, e.clientY), g = gesture;
    if (!file) return;
    if (placing || wiring || !g) { if (placing || wiring) setHover(p); if (!g) return; }
    if (g.kind === 'wire') { if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) > 6) setGesture({ ...g, moved: true }); return; }
    if (g.kind === 'pan') {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 3) return;
      following.current = false;
      setView({ ...g.view, x: g.view.x + e.clientX - g.sx, y: g.view.y + e.clientY - g.sy });
      setGesture({ ...g, moved: true });
    } else if (g.kind === 'move') {
      const by = snap([p[0] - g.start[0], p[1] - g.start[1]]);
      if (same(by, g.by)) return;
      const n = structuredClone(file);
      moveParts(n, g.ids, by);
      setDraft(n);
      setGesture({ ...g, by, moved: true });
    } else if (g.kind === 'joint') {
      const at = snap(p);
      if (same(at, g.at)) return;
      const n = structuredClone(file);
      n.joints.find((j) => j.id === g.id)!.at = at;
      for (const w of n.wires) if (w.from === g.id || w.to === g.id) delete w.via;
      setDraft(n);
      setGesture({ ...g, at, moved: true });
    } else if (g.kind === 'bend') {
      const [a, b] = [g.path[g.piece]!, g.path[g.piece + 1]!], flat = a[1] === b[1];
      const by = Math.round(flat ? p[1] - g.start[1] : p[0] - g.start[0]);
      if (by === g.by) return;
      const shift = (q: Vec2): Vec2 => (flat ? [q[0], q[1] + by] : [q[0] + by, q[1]]);
      const n = structuredClone(file), w = n.wires.find((x) => x.id === g.wire)!;
      w.via = [...g.path.slice(1, g.piece), shift(a), shift(b), ...g.path.slice(g.piece + 2, -1)];
      setDraft(n);
      setGesture({ ...g, by, moved: true });
    } else if (g.kind === 'box') {
      const [x0, x1] = [Math.min(g.from[0], p[0]), Math.max(g.from[0], p[0])], [y0, y1] = [Math.min(g.from[1], p[1]), Math.max(g.from[1], p[1])];
      const inside = (q: Vec2) => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1;
      setChosen(new Set([...g.had, ...c.parts.filter((q) => inside(q.at)).map((q) => q.id), ...[...paths].filter(([, way]) => way.every(inside)).map(([id]) => id)]));
      setGesture({ ...g, to: p, moved: true });
    }
  };
  const release = (e: ReactPointerEvent<SVGSVGElement>) => {
    const g = gesture;
    setGesture(null);
    if (!g) return;
    // Pulled from pin to pin in one go: let go is the end of it.
    if (g.kind === 'wire') { if (g.moved && wiring?.from) endWire(spotAt(toGrid(e.clientX, e.clientY)), []); return; }
    if (g.kind === 'pan' && !g.moved && e.type !== 'pointercancel') setChosen(NOTHING);
    if (g.kind === 'move' && !g.moved && g.alone) setChosen(new Set([g.alone]));
    if (g.moved && draft && e.type !== 'pointercancel') {
      const moved = structuredClone(draft);
      if (g.kind === 'move') touch(moved, g.ids);
      if (g.kind === 'joint') {
        // Let go on a pin or another wire, it is joined there.
        const j = moved.joints.find((x) => x.id === g.id)!, w = moved.wires.find((x) => x.from === g.id || x.to === g.id);
        const rest: Circuit = { ...moved, wires: moved.wires.filter((x) => x !== w), joints: moved.joints.filter((x) => x !== j) };
        const way = routes(rest);
        const pin = rest.parts.flatMap((p) => pinsOf(p).filter((q) => same(pinAt(p, q), j.at)).map((q) => `${p.id}.${q.id}`))[0] ?? rest.joints.find((x) => same(x.at, j.at))?.id;
        const on = pin ? null : rest.wires.find((x) => (way.get(x.id) ?? []).slice(1).some((b, i) => fromLine(j.at, way.get(x.id)![i]!, b).d < 0.01));
        if (w && (pin || on)) { const to = pin ?? joinOnto(rest, on!.id, j.at, way.get(on!.id)!); addWire(rest, w.from === g.id ? w.to : w.from, to); tidy(rest); moved.wires = rest.wires; moved.joints = rest.joints; }
      }
      change((n) => { Object.assign(n, moved); });
    }
    setDraft(null);
  };
  const doubleClick = () => { if (running || wiring || placing) return; if (chosenPart) root.current?.ownerDocument.querySelector<HTMLElement>('.circ-inspector input')?.focus(); };

  // ---- Keys ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (!root.current?.isConnected || !file) return;
      if (el?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return;
      if (el && el !== document.body && !root.current.contains(el) && !el.closest('.circ-inspector, .circ-list')) return;
      const k = e.key.toLowerCase();
      const does = (fn: () => void) => { e.preventDefault(); fn(); };
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (k === 'z' || k === 'y') { does(() => { if (k === 'y' || e.shiftKey) history.redo(); else history.undo(); }); return; }
        if (running || onBoard) return;
        if (k === 'a') does(() => setChosen(new Set([...c.parts, ...c.wires].map((x) => x.id))));
        else if (k === 'd') does(duplicate);
        else if (k === 'c' && chosenParts.length) does(copy);
        else if (k === 'x' && chosenParts.length) does(() => { copy(); takeAway(); });
        else if (k === 'v' && copied) does(() => paste(copied, [2, 2]));
        return;
      }
      if (e.altKey) return;
      if (k === '1' || k === '2' || k === '3') { does(() => chooseMode(k === '1' ? 'circuit' : k === '2' ? 'try' : 'board')); return; }
      if (onBoard) { if (k === 'b') does(() => setBelow(!below)); return; }
      if (k === 'f') { does(() => { following.current = true; fit(); }); return; }
      if (e.key === 'Escape') { does(() => { if (wiring?.from) setWiring(wireTool ? { from: null, via: [] } : null); else if (wiring || placing) letGo(); else if (probe) setProbe(null); else setChosen(NOTHING); }); return; }
      if (running) { if (k === ' ' && r && !el?.closest('button')) does(() => { r.paused = !r.paused; setBeat((n) => n + 1); }); return; }
      if (e.key === 'Enter' && wiring?.from && wiring.via.length) { does(() => endWire({ at: wiring.via.at(-1)! }, wiring.via.slice(0, -1))); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { does(() => { if (wiring?.via.length) setWiring({ ...wiring, via: wiring.via.slice(0, -1) }); else takeAway(); }); return; }
      if (k === 'w') does(pickWire);
      else if (k === 'v') does(letGo);
      else if (k === 'r' && (placing || chosenParts.length)) does(() => turnRound(e.shiftKey ? 270 : 90));
      else if (k === 'm' && (placing || chosenParts.length)) does(mirror);
      else if (k === 'g') does(() => place('ground'));
      else if (e.key.startsWith('Arrow') && chosenParts.length) does(() => { const s = e.shiftKey ? 5 : 1, by: Vec2 = [k === 'arrowleft' ? -s : k === 'arrowright' ? s : 0, k === 'arrowup' ? -s : k === 'arrowdown' ? s : 0]; const ids = new Set(chosenParts.map((p) => p.id)); change((n) => { moveParts(n, ids, by); }); });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // The board is a page of the same circuit: a step back goes to the drawing.
  useStepBack('circuits', foot && onBoard ? { label: 'Drawing', run: () => chooseMode('circuit') } : null);

  if (!file || !notes.page) return (
    <PanelLayout app="circuits" panels={listPanels}><section className="circ-view" aria-label="Circuits"><p className="circ-problem" role="alert">{'problem' in parsed ? parsed.problem : 'This circuit could not be read.'}</p></section></PanelLayout>
  );

  // ---- Saving ----
  const title = notes.page.title;
  const keep = async (name: string, data: string, more = '') => {
    const api = window.mobius.circuits;
    if (!api?.keep || !path) return;
    const got = await api.keep(path, name, data);
    setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this circuit’s files.${more}`);
  };
  /** The circuit with its board as it is shown: what is made is what is in the file. */
  const settledBoard = async (): Promise<string | null> => {
    const now = board.look?.changed ? await board.change(() => undefined) : board.look;
    return now && JSON.stringify({ ...JSON.parse(text) as object, board: now.board });
  };
  const makeCase = async () => {
    const whole = await settledBoard();
    if (!whole) return;
    const got = await window.mobius.circuits!.case!(whole, title);
    if (isNotesFailure(got)) setNote(got.message); else onPart!(got.path, got.path.split('/').pop()!.replace(/\.json$/, ''));
  };
  const makeBoard = async () => {
    const api = window.mobius.circuits;
    if (!api?.make || !path) return;
    const whole = await settledBoard();
    if (!whole) return;
    const got = await api.make(whole, title, Object.fromEntries(c.parts.map((p) => [p.id, kindOf(p.kind)?.named ? String(settingOf(p, 'label')) : valueWords(p)])));
    if (isNotesFailure(got)) setNote(got.message); else await keep(`${title} board.zip`, got.zip);
  };
  /** The schematic, and its board when one can be laid out, as a project KiCad opens. */
  const saveKicad = async () => {
    const api = window.mobius.circuits;
    if (!api?.pack || !api.look || !api.board) return;
    const [{ kicadProject }, joined, laid] = await Promise.all([import('./circuit-kicad'), api.look(text), onBoard ? settledBoard().then((whole) => api.board!(whole ?? text)) : api.board(text)]);
    if (!joined.ok) { setNote(joined.message); return; }
    const made = isNotesFailure(laid) ? null : laid;
    const got = await api.pack(kicadProject(c, { nets: joined.nets, problems: joined.problems }, made, title));
    if (isNotesFailure(got)) setNote(got.message); else await keep(`${title} KiCad.zip`, got.zip, made ? '' : ' It has no board: that could not be laid out.');
  };
  const saveSvg = () => void keep(`${title}.svg`, base64(new TextEncoder().encode(circuitSvg(c))));
  /** The circuit as it is printed, as a PNG's address; null when it could not be drawn. */
  const drawn = async (): Promise<string | null> => {
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(circuitSvg(c))}`;
    try { await img.decode(); } catch { return null; }
    const big = Math.min(4, 2400 / img.width), at = document.createElement('canvas');
    at.width = Math.round(img.width * big); at.height = Math.round(img.height * big);
    at.getContext('2d')!.drawImage(img, 0, 0, at.width, at.height);
    return at.toDataURL('image/png');
  };
  const savePicture = async () => {
    const url = await drawn();
    if (url) await keep(`${title}.png`, url.slice(url.indexOf(',') + 1)); else setNote('The picture could not be made.');
  };
  const rows = partsRows(c);
  const partsList = () => onSheet?.({ id: 'circuit-parts', name: `${title} parts`, cells: rows, styles: { A1: { b: true }, B1: { b: true }, C1: { b: true }, D1: { b: true } }, view: { header: true, freeze: true, widths: { 0: 160, 1: 200 } } });
  const share: MenuEntry[] = [
    useInEntry(() => ({ from: { title, path: `circuits/${path}` }, picture: async () => { const url = await drawn(); if (!url) throw new Error('The picture could not be made.'); return pictureFile(url, title); } }), { disabled: !c.parts.length }),
    { label: 'Save a picture', run: () => void savePicture() }, { label: 'Save as SVG', run: saveSvg },
    ...(window.mobius.circuits?.pack ? [{ label: 'Save for KiCad', disabled: !c.parts.length, run: () => void saveKicad() }] : []),
    ...(onSheet ? [{ label: 'Parts list in Sheets', disabled: rows.length < 2, run: partsList }] : []),
  ];

  // ---- What is drawn ----
  const partRows: MenuEntry[] = GROUPS.flatMap((g, gi) => KINDS.filter((k) => k.group === g).map((k, i) => ({ label: k.name, icon: <KindIcon kind={k.kind} />, detail: i === 0 ? g : undefined, separated: i === 0 && gi > 0, run: () => { if (mode !== 'circuit') chooseMode('circuit'); place(k.kind); } })));
  const quick = (kind: string, label: string): BarTool => ({ label, title: label, icon: <KindIcon kind={kind} />, pressed: placing?.kind === kind, run: () => (placing?.kind === kind ? letGo() : place(kind)) });
  const some = chosenParts.length > 0;
  const partMenu: MenuEntry[] = [
    { label: 'Turn', keys: 'R', disabled: !some, run: () => turnRound() }, { label: 'Mirror', keys: 'M', disabled: !some, run: mirror }, { label: 'Duplicate', keys: 'Ctrl+D', disabled: !some, run: duplicate },
    { label: 'Copy', keys: 'Ctrl+C', disabled: !some, run: copy, separated: true }, { label: 'Paste', keys: 'Ctrl+V', disabled: !copied, run: () => paste(copied, [2, 2]) },
    { label: 'Delete', keys: 'Del', disabled: !chosen.size, danger: true, run: takeAway, separated: true },
  ];
  const listed = c.parts.filter((p) => !kindOf(p.kind)?.quiet);
  const speeds: MenuEntry[] = r ? [
    { label: 'Set by itself', checked: r.auto, run: () => { r.auto = true; void window.mobius.circuits?.pace?.(tryText).then((got) => { if (got.ok) r.setSpeed(speedFor(got.period), true); }); } },
    { label: 'As fast as it really is', checked: !r.auto && r.speed === 1, separated: true, run: () => r.setSpeed(1) },
    { label: 'Ten times slower', run: () => r.setSpeed(Number((r.speed / 10).toPrecision(1))) }, { label: 'Ten times faster', disabled: r.speed >= 100, run: () => r.setSpeed(Number((r.speed * 10).toPrecision(1))) },
  ] : [];
  const playing = !!r && !r.paused;
  const playPause = () => { if (r) { r.paused = !r.paused; setBeat((n) => n + 1); } };
  const again = () => { if (r) { r.paused = false; r.load(tryText, true); } };
  const groups: BarTool[][] = onBoard ? [[
    { label: 'Lay the copper again', title: 'Lay all the copper again', icon: ICONS.wire, disabled: !board.look, run: () => void board.change(() => undefined, 'copper') },
    { label: 'Place the parts again', title: 'Place every part again, then the copper', icon: ICONS.again, disabled: !board.look, run: () => void board.change(() => undefined, 'all') },
    { label: 'From below', title: 'From below: the other side of the board (B)', icon: ICONS.side, pressed: below, run: () => setBelow(!below) },
    { label: 'Copper only', title: 'Copper only: see through the parts', icon: ICONS.see, pressed: bare, disabled: below, run: () => setBare(!bare) },
  ], ...(placedPart ? [[{ label: 'Turn', title: 'Turn (R)', icon: ICONS.turn, run: turnPlaced }]] : [])] : running ? [[
    { label: playing ? 'Pause' : 'Run', title: `${playing ? 'Pause' : 'Run'} (Space)`, icon: playing ? ICONS.pause : ICONS.play, disabled: !canRun, run: playPause },
    { label: 'Start again', title: 'Start again: from the moment it is switched on', icon: ICONS.again, disabled: !canRun, run: again },
    { label: 'Speed', title: r ? speedWords(r.speed) : 'Speed', icon: ICONS.slow, disabled: !canRun, menu: speeds },
    { label: 'Graph', title: 'Graph: what the wires did over time', icon: ICONS.scope, pressed: scopeShown, run: () => setScopeShown(!scopeShown) },
  ]] : [[
    { label: 'Wire', title: 'Wire: click where it starts and stops, or drag from a pin (W)', icon: ICONS.wire, pressed: wireTool, run: () => (wireTool ? letGo() : pickWire()) },
    quick('resistor', 'Resistor'), quick('capacitor', 'Capacitor'), quick('led', 'Light (LED)'), quick('timer', 'Timer (555)'), quick('supply', 'Power supply'), quick('ground', 'Ground'),
  ], ...(some ? [[{ label: 'Turn', title: 'Turn (R)', icon: ICONS.turn, run: () => turnRound() }, { label: 'Mirror', title: 'Mirror (M)', icon: ICONS.flip, run: mirror }]] : [])];
  const menu: MenuEntry[] = [
    ...(onAsk ? [{ label: 'Circuits with Mobius…', run: () => setAsking(true) }] : []),
    { label: 'New circuit', run: () => newCircuit(notes) }, ...(foot ? [] : [{ label: 'Open a KiCad schematic…', run: kicad }]), { label: foot ? 'All circuits as pictures' : 'All circuits', run: onAll }, ...(foot ? [] : [{ label: 'Show the list of circuits', run: aside.show }]),
    ...(foot ? [{ label: 'Drawing', separated: true, checked: !onBoard, run: () => { if (onBoard) chooseMode('circuit'); } }, { label: 'Board', checked: onBoard, run: () => chooseMode('board') },
      ...(onSheet ? [{ label: 'Shopping list', disabled: rows.length < 2, run: partsList }] : []),
      { label: 'Open a KiCad schematic…', separated: true, run: kicad }] : []),
    ...share.filter((e) => !foot || e.label !== 'Parts list in Sheets').map((e, i) => ({ ...e, separated: i === 0 && !foot })),
    { label: 'Fit it in the window', keys: 'F', separated: true, disabled: onBoard, run: () => { following.current = true; fit(); } },
  ];
  const show = (p: Problem) => {
    const id = p.part ?? p.wire ?? p.joint;
    if (!id) return;
    setChosen(new Set([id]));
    if (onBoard) return;
    const at = c.parts.find((x) => x.id === id)?.at ?? c.joints.find((x) => x.id === id)?.at ?? paths.get(id)?.[0];
    if (at) { const [x, y] = [v.x + at[0] * v.k, v.y + at[1] * v.k]; if (x < 40 || y < 80 || x > size[0] - 40 || y > size[1] - 40) { following.current = false; setView({ ...v, x: size[0] / 2 - at[0] * v.k, y: size[1] / 2 - at[1] * v.k }); } }
  };
  const list = (
    <div className="circ-list">
      <section aria-label="Parts">
        {listed.length ? <ul>{listed.map((p) => (
          <li key={p.id}><button type="button" className="circ-row" data-selected={chosen.has(p.id) || undefined} aria-pressed={chosen.has(p.id)} onClick={(e) => { if (e.shiftKey || e.ctrlKey || e.metaKey) { const next = new Set(chosen); if (!next.delete(p.id)) next.add(p.id); setChosen(next); } else { setChosen(new Set([p.id])); setProbe(null); } }}>
            <KindIcon kind={p.kind} /><span className="circ-row-name">{p.id}{p.name && <> {p.name}</>}</span><span className="circ-row-value">{kindOf(p.kind)?.named ? String(settingOf(p, 'label')) : valueWords(p)}</span>
          </button></li>
        ))}</ul> : <p className="muted">None yet. Add puts one on the page.</p>}
      </section>
      <Checks problems={onBoard ? board.look?.problems ?? [] : problems} fine={onBoard ? board.look ? 'Everything is joined' : undefined : 'Everything is connected'} empty={!listed.length} known={!!window.mobius.circuits?.look} onShow={show} />
    </div>
  );
  const partsPanel: PanelSpec = { id: 'parts', name: 'Parts', dock: 'left', group: 'side', shown: !foot, render: () => list };
  const ghostPart: Part | null = placing && hover ? newPart(c, placing.kind, snap(hover), placing.turn, placing.flip) : null;
  const marked = new Set(problems.filter((p) => p.stops).flatMap((p) => [p.part, p.wire, p.joint].filter((x): x is string => !!x)));
  const probeNet = probe && look.nets.findIndex((n) => n.name === probe.net);
  // ---- With the Desk on: what stands at the foot, beside the circuit and at the bar's end ----
  const atFoot = (kind: string, label: string): BarTool => ({ ...quick(kind, label), name: kindOf(kind)!.name, title: `${kindOf(kind)!.name}: click where it goes`, run: () => { if (placing?.kind === kind) { letGo(); return; } if (mode !== 'circuit') chooseMode('circuit'); place(kind); } });
  const wire: MenuEntry = { label: 'Wire', keys: 'W', icon: ICONS.wire, checked: wireTool, run: () => { if (mode !== 'circuit') chooseMode('circuit'); if (wireTool) letGo(); else pickWire(); } };
  const runOrStop = () => chooseMode(running ? 'circuit' : 'try');
  const footTools: BarTool[] = onBoard ? BOARD_WORDS.flatMap(([label, short]) => groups.flat().filter((t) => t.label === label).map((t) => ({ ...t, name: label, label: short }))) : [
    atFoot('resistor', 'Resistor'), atFoot('capacitor', 'Capacitor'), atFoot('led', 'Light'), atFoot('switch', 'Switch'), atFoot('npn', 'Transistor'), { ...atFoot('supply', 'Battery'), name: 'Battery or power supply', title: 'Battery or power supply: click where it goes', icon: ICONS.battery },
    { label: 'Chip', title: 'Chips and logic', icon: <KindIcon kind="chip" />, pressed: !!placing && CHIPS.has(kindOf(placing.kind)!.group), menu: KINDS.filter((k) => CHIPS.has(k.group)).map((k, i, all) => ({ label: k.name, icon: <KindIcon kind={k.kind} />, separated: i > 0 && all[i - 1]!.group !== k.group, run: () => { if (mode !== 'circuit') chooseMode('circuit'); place(k.kind); } })) },
    { label: 'Find', name: 'All parts', title: 'Every part, and a wire', icon: ICONS.find, pressed: finding, run: () => setFinding(!finding) },
  ];
  const beside = onBoard ? placedPart?.id ?? (wide ? 'Board' : null) : chosenPart ? kindOf(chosenPart.kind)!.quiet ? kindOf(chosenPart.kind)!.name : `${chosenPart.id}, ${kindOf(chosenPart.kind)!.name}`
    : running ? (wide && canRun ? 'While it runs' : null) : chosen.size > 1 ? `${chosen.size} chosen` : chosen.size ? 'Wire' : null;
  // Where there is no room for the card, its sentence stands over the parts and opens it.
  const does = foot && running && !beside && !panelOpen && r ? doesWords(c, look, r) : null;
  const turning = {
    onDraft: (id: string, key: string, value: number) => { const n = structuredClone(file); n.parts.find((p) => p.id === id)![key] = value; setDraft(n); }, onDone: () => { if (draft) { const n = structuredClone(draft); change((x) => { Object.assign(x, n); }); setDraft(null); } },
    onSet: (id: string, key: string, value: number | string | boolean) => editPart(id, (p) => { p[key] = value; }), onHold: setHeld, held,
    onNet: (name: string) => { setProbe(null); setTraces(shownTraces.includes(name) ? shownTraces.filter((x) => x !== name) : [...shownTraces, name].slice(-4)); }, traces: shownTraces,
  };
  const word = placing ? `Click where the ${kindOf(placing.kind)!.name.toLowerCase()} goes. R turns it, Shift+click puts down more.`
    : wiring ? (wiring.from ? 'Click a pin or a wire to end it, or the page to turn a corner. Esc stops.' : 'Click a pin, a wire or the page to start.') : null;

  return (
    <PanelLayout app="circuits" {...(one ? { mode: 'edit' } : {})} panels={one ? [...aside.panels, partsPanel] : listPanels}>
      <section ref={root} className="circ-view" aria-label={`Circuit: ${title}`} tabIndex={-1}>
        <ToolbarUndoFrom undo={() => history.undo()} redo={() => history.redo()} canUndo={history.canUndo} canRedo={history.canRedo} />
        {one ? <>
          {foot ? <OneBarTools app="circuits" name={menu} tools={[{ label: 'Run', entries: [{ label: running ? 'Stop' : 'Run', keys: running ? '1' : '2', disabled: !canRun || !listed.length, run: runOrStop }, ...asRows(running || onBoard ? groups.flat() : [])] }, { label: 'Add', entries: [wire, ...partRows] }, ...(onBoard ? [] : [{ label: 'Part', entries: partMenu }])]} />
            : <OneBarTools app="circuits" add={partRows} name={menu} modes={{ label: 'Work on', now: mode, items: MODES, choose: (id) => chooseMode(id as Mode) }} groups={groups} tools={onBoard ? [] : [{ label: 'Part', entries: partMenu }]} />}
          {foot && <OneBarAct label={running ? 'Stop' : 'Run'} icon={running ? ICONS.stop : ICONS.play} title={running ? 'Stop, and change it (1)' : 'Run: see what it does (2)'} disabled={!canRun || !listed.length} run={runOrStop} />}
          <OneBarEnd last><OneTool align="end" tool={{ label: 'Share', title: 'Share: a picture of it, its parts list, or files for KiCad', icon: BAR_ICONS.share, menu: share }} /></OneBarEnd>
        </> : <>
          <CircuitTabs />
          <ToolbarControls label="Work on"><Segmented label="Work on" value={mode} onChange={chooseMode} choices={MODES.map((m) => ({ value: m.id, label: m.label }))} /></ToolbarControls>
          <ToolbarControls label="Tools">
            <Menu label="Add a part" entries={partRows} trigger={<button type="button" className="strip-btn bar-text-btn">Add a part ▾</button>} />
            {groups.flat().map((t) => (t.menu ? <Menu key={t.label} label={t.label} entries={t.menu} trigger={<button type="button" className="strip-btn bar-tool-btn" title={t.title} disabled={t.disabled}>{t.icon}<span>{t.label}</span></button>} />
              : <button key={t.label} type="button" className="strip-btn bar-tool-btn" title={t.title} aria-pressed={t.pressed} disabled={t.disabled} onClick={t.run}>{t.icon}<span>{t.label}</span></button>))}
          </ToolbarControls>
          <AppMenu label="Circuits" entries={menu} />
        </>}
        <div className="circ-stage" data-one={one || undefined} data-foot={foot || undefined} data-mode={mode} data-busy={placing || wiring ? 'draw' : gesture?.moved ? gesture.kind : undefined}>
          <svg ref={svg} className="circ-page" role="application" aria-label="Circuit" data-view={`${v.x.toFixed(2)} ${v.y.toFixed(2)} ${v.k.toFixed(3)}`} onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={release}
            onPointerLeave={() => { if (!gesture) setHover(null); }} onDoubleClick={doubleClick}
            onContextMenu={(e) => { e.preventDefault(); if (running || wiring || placing) { if (wiring || placing) letGo(); return; } const p = toGrid(e.clientX, e.clientY); const id = partAt(p)?.id ?? wireNear(p)?.id; if (id && !chosen.has(id)) setChosen(new Set([id])); setMenuAt({ x: e.clientX, y: e.clientY }); }}>
            <defs><pattern id="circ-grid" width={v.k} height={v.k} patternUnits="userSpaceOnUse" x={v.x - v.k / 2} y={v.y - v.k / 2}><circle cx={v.k / 2} cy={v.k / 2} r={0.9} className="circ-grid-dot" /></pattern></defs>
            {v.k >= 9 && <rect width="100%" height="100%" fill="url(#circ-grid)" />}
            <g transform={`translate(${v.x} ${v.y}) scale(${v.k})`} className="circ-drawing" data-colored={running || undefined}>
              {[...paths].map(([id, way]) => { const net = running ? netOf(id) : undefined; return <path key={id} d={wirePath(way)} className="circ-wire" data-wire={id} data-chosen={chosen.has(id) || (probe && net?.name === probe.net) || undefined} data-wrong={marked.has(id) || undefined} style={net ? { stroke: colors.get(net.name) } : undefined} />; })}
              {dots(c).map((d) => { const net = running ? look.nets.find((n) => n.pins.includes(d.end) || n.joints.includes(d.end)) : undefined; return <circle key={d.end} cx={d.at[0]} cy={d.at[1]} r={0.2} className="circ-dot" style={net ? { fill: colors.get(net.name) } : undefined} />; })}
              {c.joints.filter((j) => c.wires.filter((w) => w.from === j.id || w.to === j.id).length < 2).map((j) => <circle key={j.id} cx={j.at[0]} cy={j.at[1]} r={0.22} className="circ-loose" data-chosen={chosen.has(j.id) || undefined} />)}
              {c.parts.map((p) => <PartDrawing key={p.id} part={p} chosen={chosen.has(p.id)} valueFirst={foot} working={running ? { ...live.get(p.id), ...(p.kind === 'switch' || p.kind === 'button' ? { on: held === p.id || p.on === true } : {}) } : undefined} wrong={marked.has(p.id)} />)}
              {running && <Leads circuit={c} colorOf={(end) => { const n = look.nets.find((x) => x.pins.includes(end)); return n && (n.pins.length > 1 || n.ground) ? colors.get(n.name) : undefined; }} />}
              {!running && <PartMarks circuit={c} />}
              {ghostWire && <path d={wirePath(ghostWire)} className="circ-wire circ-ghost-wire" />}
              {ghostPart && <PartDrawing part={ghostPart} valueFirst={foot} ghost />}
              {target && <circle cx={target.at[0]} cy={target.at[1]} r={0.36} className="circ-target" data-on={target.end || target.wire ? true : undefined} />}
              {gesture?.kind === 'box' && <rect x={Math.min(gesture.from[0], gesture.to[0])} y={Math.min(gesture.from[1], gesture.to[1])} width={Math.abs(gesture.to[0] - gesture.from[0])} height={Math.abs(gesture.to[1] - gesture.from[1])} className="circ-box" />}
            </g>
          </svg>
          {onBoard && <BoardPage state={board} circuit={c} chosen={chosen} onChoose={setChosen} back={below} bare={bare} root={root} one={!!one} foot={foot} wide={wide} onProblem={board.can ? board.problem : 'Laying out a board needs the Mobius app.'} />}
          {running && probe && probeNet !== null && probeNet >= 0 && r && <output className="circ-probe" style={{ left: v.x + probe.at[0] * v.k, top: v.y + probe.at[1] * v.k, ['--net' as string]: colors.get(probe.net) }}>{inWords(settledVolts(r.volts(probeNet)), 'V', 3)}</output>}
          {!c.parts.length && !placing && !onBoard && <p className="circ-first">{foot ? 'Take a part from the foot and click where it goes.' : 'Add puts a part on the page.'} Drag from pin to pin to wire them.</p>}
          {foot && <FootTools label={onBoard ? 'The board' : 'Parts'} words tools={footTools} />}
          {does && !alarm && <button type="button" className="circ-word circ-say" title="What it does, with its wave and values" onClick={() => showPanel('inspector')}>{does}</button>}
          {word && <p className="circ-word" role="status">{word}</p>}
          {running && !canRun && <p className="circ-word" role="alert">Trying a circuit needs the Mobius app.</p>}
          {running && canRun && alarm && <p className="circ-word circ-stopped" role="alert">{alarm}</p>}
          {scoped && canRun && r && <CircuitScope runner={r} traces={shownTraces.flatMap((name) => { const i = look.nets.findIndex((n) => n.name === name); return i < 0 ? [] : [{ net: i, name, words: netWords(look.nets[i]!, c), color: colors.get(name)! }]; })} onRemove={(name) => setTraces(shownTraces.filter((x) => x !== name))} />}
        </div>
        {finding && <CircuitFind where={() => (root.current!.querySelector('.ui-foot-tools button:last-of-type') ?? root.current!).getBoundingClientRect()} wire={ICONS.wire} onPart={(kind) => { if (mode !== 'circuit') chooseMode('circuit'); place(kind); }} onWire={wire.run} onClose={() => setFinding(false)} />}
        {menuAt && <PointMenu label="Part" x={menuAt.x} y={menuAt.y} entries={partMenu} onClose={() => setMenuAt(null)} />}
        {note && <div className="circ-note ui-undo" role="status"><span className="ui-undo-text">{note}</span></div>}
        <PanelTab id="inspector" name="Inspector" shown beside={beside} onSay={onAsk && chosen.size > 0 && !onBoard && !running ? (words) => onAsk(withSteps(words, circuitPrompt(words, c, [...chosen], problems))) : undefined}>
          {onBoard ? <BoardInspector state={board} part={placedPart} onMake={() => void makeBoard()} {...(onPart && window.mobius.circuits?.case ? { onCase: () => void makeCase() } : {})} onTurn={turnPlaced} />
            : running
            ? foot && r && canRun ? <CircuitCard circuit={c} part={chosenPart} runner={r} look={look} colors={colors} measure={netMeasure} shape={shape} probe={probe?.net ?? null} problems={problems} tools={groups.flat()} onShow={show} {...turning} />
              : <TryPanel circuit={c} part={chosenPart} runner={canRun ? r : null} look={look} colors={colors} measure={netMeasure} probe={probe?.net ?? null} {...turning} />
            : chosenPart ? <PartInspector key={chosenPart.id} part={chosenPart} onEdit={(fn) => editPart(chosenPart.id, fn)} onPins={(pins) => change((n) => { const p = n.parts.find((x) => x.id === chosenPart.id)!; const was = p.pins ?? []; p.pins = pins; repin(n, p, was); })}
                onRename={(now) => { let ok = false; change((n) => { ok = rename(n, chosenPart.id, now); }); if (ok) setChosen(new Set([now])); else setNote(`${now} can’t be its name: it is taken, or has a space or a point in it.`); }} onTurn={() => turnRound()} onMirror={mirror} onDelete={takeAway} />
            : <CircuitInspector circuit={c} chosen={chosen.size} onDelete={takeAway} onTry={() => chooseMode('try')} canTry={canRun && listed.length > 0} more={foot && some ? <><Button onClick={() => turnRound()}>Turn</Button><Button onClick={mirror}>Mirror</Button></> : null} checks={one && !foot ? null : <Checks problems={problems} empty={!listed.length} known={!!window.mobius.circuits?.look} onShow={show} />} />}
        </PanelTab>
        {onAsk && <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => { setAsking(false); onAsk(withSteps(words, circuitPrompt(words, c, [...chosen], problems))); }} />}
      </section>
    </PanelLayout>
  );
}

const settledVolts = (x: number) => (Math.abs(x) < 5e-4 ? 0 : x);
const middle = (parts: readonly Part[]): Vec2 => { const xs = parts.map((p) => p.at[0]), ys = parts.map((p) => p.at[1]); return snap([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]); };
/** The corners put into wires to these parts go: they were for where the pins were. */
function loosen(n: Circuit, ids: ReadonlySet<string>): void { for (const w of n.wires) if (w.via && [w.from, w.to].some((e) => ids.has(e.slice(0, Math.max(0, e.indexOf('.')))))) delete w.via; }
/** These parts, and the wires and joints that are wholly among them. */
function pick(c: Circuit, ids: ReadonlySet<string>): Circuit {
  const parts = c.parts.filter((p) => ids.has(p.id)), pins = new Set(parts.map((p) => p.id));
  const holds = (e: string) => pins.has(e.slice(0, Math.max(0, e.indexOf('.')))) || c.joints.some((j) => j.id === e);
  const out: Circuit = { parts, joints: [...c.joints], wires: c.wires.filter((w) => holds(w.from) && holds(w.to)), rest: {} };
  // Wires that only led to parts left behind go, end by end.
  for (let more = true; more;) {
    const loose = new Set(out.joints.filter((j) => out.wires.filter((w) => w.from === j.id || w.to === j.id).length < 2).map((j) => j.id));
    more = loose.size > 0;
    out.joints = out.joints.filter((j) => !loose.has(j.id));
    out.wires = out.wires.filter((w) => !loose.has(w.from) && !loose.has(w.to));
  }
  return out;
}
/** Put those into a circuit under names that are free, moved by `by`; answers the new parts. */
function putIn(n: Circuit, from: Circuit, by: Vec2): ReadonlySet<string> {
  const name = new Map<string, string>();
  const off = (p: Vec2): Vec2 => [p[0] + by[0], p[1] + by[1]];
  for (const p of from.parts) { const id = freshId(n.parts.map((x) => x.id), kindOf(p.kind)!.letter); name.set(p.id, id); n.parts.push({ ...structuredClone(p), id, at: off(p.at) }); }
  for (const j of from.joints) { const id = freshId(n.joints.map((x) => x.id), 'j'); name.set(j.id, id); n.joints.push({ id, at: off(j.at) }); }
  const end = (e: string) => { const dot = e.indexOf('.'); return dot < 0 ? name.get(e)! : `${name.get(e.slice(0, dot))}${e.slice(dot)}`; };
  for (const w of from.wires) addWire(n, end(w.from), end(w.to), w.via?.map(off));
  return new Set([...from.parts.map((p) => name.get(p.id)!)]);
}
/** A chip's pins were named anew: wires go along by place, and those on pins that are gone are taken away. */
function repin(n: Circuit, p: Part, was: readonly string[]): void {
  const now = p.pins ?? [];
  const to = (e: string): string | null => { if (!e.startsWith(`${p.id}.`)) return e; const pin = e.slice(p.id.length + 1); if (now.includes(pin)) return e; const at = was.indexOf(pin); return now.length === was.length && now[at] ? `${p.id}.${now[at]}` : null; };
  n.wires = n.wires.flatMap((w) => { const [a, b] = [to(w.from), to(w.to)]; return a && b ? [{ ...w, from: a, to: b }] : []; });
  tidy(n);
}

function AskDialog({ open, onOpenChange, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Circuits with Mobius" description="Say what it should do, or ask about it. Mobius changes the circuit, and you keep or discard it."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="circ-words">
        <span>What should it do?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="A light that fades in when I press a button" onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="circ-ideas" role="group" aria-label="Ideas">{IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}</div>
    </Dialog>
  );
}
