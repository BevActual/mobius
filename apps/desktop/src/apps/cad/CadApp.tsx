import { pictureFile, useInEntry } from '../../common/between/handing';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { canvasPicture, copyPicture, dataUrl, svgPicture } from './copy-picture';
import { partShape } from './cad-give';
import { withSteps, isNotesFailure } from '@mobius/shared';
import { onCommand } from '../../common/basics/commands';
import { NotesSidebar, newItemIn, type SidebarWords } from '../../common/library/NotesSidebar';
import { EmptyState } from '../../common/basics/EmptyState';
import { EXAMPLE_LABEL, exampleStart } from '../../common/library/examples';
import { RowCover, WorkWall, hasWork, useWall } from '../../common/library/WorkWall';
import { useUndo } from '../../common/basics/useUndo';
import type { NotesState } from '../../common/library/useNotes';
import { AppMenu, Button, Dialog, Menu, PanelLayout, PanelTab, Segmented, Switch, ToolbarControls, ToolbarUndoFrom, useListAside, useNoSide, useOneBar, useShowPanelTab, useToolbarTabs, type MenuEntry, type PanelSpec } from '../../ui';
import {
  MAX_COMPONENTS, MAX_SHAPES, MODEL_IDEAS, PART_COLOUR, copyBoxes, hitMesh, isFinish, kindName, mm, modelPrompt, newShape, parsePart, partColour, pickShape, readMesh, writePart,
  type Component, type EdgePick, type MillSetup, type StressSetup, type FinishKind, type Part, type PartMesh, type Shape, type ShapeKind, type ShapeOp, type Vec3,
} from './cad-format';
import { OutlineDialog } from './CadOutline';
import { faceAt, hitTriangle, sketchOn } from './cad-face';
import { readDxf, shapesFromDxf, skippedWords } from './cad-dxf';
import { DrawingPanel, DrawingStage, useDrawing } from './CadDrawing';
import { toSvg } from './cad-drawing';
import { stepPieces } from './cad-step';
import { PartsDialog } from './CadParts';
import { PrintDialog } from './CadPrint';
import { MillPanel, MillStrip } from './CadMill';
import { StressPanel, type StressPick } from './CadStress';
import { Block, doneAt, newMill, pathLines, readMill, toolAt, type MillJob } from './cad-mill';
import { bendScale, checkedOf, checkedPart, faceOf, facesFrom, newStress, oneSolid, pushOf, readStress, stressMesh, three, type StressAnswer } from './cad-stress';
import type { SheetStart } from '../../common/library/starts';
import { CadBar, type CadPart } from './CadBar';
import { drawDims, onScreen, wholeDims, type DimId } from './cad-dims';
import { CadMade, CadStrip, checksItself, SizeSlider, useReady } from './CadMade';
import { stepSays } from './cad-steps';
import { alongLine, drawPulls, keepThrough, levelsFor, pulledTo, pullTo, type DrawnPull, type Pull } from './cad-pull';
import { facesOf } from './cad-picked';
import { CadShapes, CadSizes } from './CadShapes';
import { STILL, apartOf, freshComponent, hitComponent, lookOfComponent, poseOf, posedBox, type Pose } from './cad-assembly';
import { CadComponents, ComponentInspector, MachineStrip, assemblyWeight } from './CadMachine';
import { applyExprs, evaluate, fieldOf, isPlainNumber, resolveParams, setField, type ExprKey } from './cad-params';
import { PartView, TOOL, VIEWS, eyeOf, framing, hex, rayAt, snug, viewProj, type Camera, type ViewName } from './cad-view';
import './cad-app.css';

export const MODEL_WORDS: SidebarWords = {
  app: 'CAD', group: 'folder', groups: 'Folders', item: 'part', items: 'parts', defaultGroup: 'Parts',
  about: 'Parts are kept as JSON files in your workspace: the shapes that add, cut and keep, in millimeters, so Mobius can read and change them too.',
};

export function CadSidebar(props: { cad: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { cad, ...rest } = props;
  return <NotesSidebar notes={cad} words={MODEL_WORDS} picture={(p) => <RowCover kind="cad" app="cad" path={p.path} modified={p.modified} />} {...rest} />;
}

const Icon = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 20 20" aria-hidden="true">{children}</svg>;
const ADDS: { kind: ShapeKind | 'cone'; label: string; icon: ReactNode }[] = [
  { kind: 'box', label: 'Box', icon: <><path d="M10 3 16 6v7l-6 3-6-3V6z" /><path d="M4 6l6 3 6-3M10 9v7" /></> },
  { kind: 'cylinder', label: 'Cylinder', icon: <><ellipse cx="10" cy="5.5" rx="5.5" ry="2" /><path d="M4.5 5.5v9c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2v-9" /></> },
  { kind: 'cone', label: 'Cone', icon: <><path d="M10 3 4.5 14.5M10 3l5.5 11.5" /><ellipse cx="10" cy="14.5" rx="5.5" ry="2" /></> },
  { kind: 'sphere', label: 'Sphere', icon: <><circle cx="10" cy="10" r="6.5" /><ellipse cx="10" cy="10" rx="6.5" ry="2.2" /></> },
  { kind: 'torus', label: 'Ring', icon: <><ellipse cx="10" cy="10" rx="7" ry="4" /><ellipse cx="10" cy="10" rx="2.8" ry="1.3" /></> },
  { kind: 'prism', label: 'Drawn shape', icon: <><path d="M4 13 7 7l5 1 4-3v6l-5 5z" /><path d="M4 13v2l7 2 5-5" /></> },
  { kind: 'turned', label: 'Turned shape', icon: <><path d="M10 3v14" strokeDasharray="2 2" /><path d="M10 3h2.5l1 4-2 3 3 5V17H10" /><path d="M10 3H7.5l-1 4 2 3-3 5V17H10" /></> },
  { kind: 'gear', label: 'Gear', icon: <><circle cx="10" cy="10" r="5" /><circle cx="10" cy="10" r="1.6" /><path d="M10 5V2.800M10 17.200V15M5 10H2.800M17.200 10H15M6.460 6.460 4.900 4.900M15.100 15.100l-1.560-1.560M13.540 6.460l1.560-1.560M4.900 15.100l1.560-1.560" /></> },
];
/** The finishes, for the toolbar: what they do to the shapes above them. */
const FINISH_ADDS: { kind: FinishKind; label: string; says: string; icon: ReactNode }[] = [
  { kind: 'fillet', label: 'Round edges', says: 'rounds', icon: <><path d="M4 16.500V11.500a7.500 7.500 0 0 1 7.500-7.500h5" /></> },
  { kind: 'chamfer', label: 'Bevel edges', says: 'bevels', icon: <><path d="M4 16.500V11l7-7h5.500" /></> },
  { kind: 'shell', label: 'Hollow', says: 'hollows', icon: <><path d="M3 6v10h14V6" /><path d="M6 6v7h8V6" /></> },
];
const FINISH_OF = Object.fromEntries(FINISH_ADDS.map((f) => [f.kind, f])) as Record<FinishKind, (typeof FINISH_ADDS)[number]>;
const VIEW_BUTTONS: { id: ViewName; label: string; key: string }[] = [
  { id: '3d', label: '3D', key: '0' }, { id: 'front', label: 'Front', key: '1' }, { id: 'right', label: 'Right', key: '3' }, { id: 'top', label: 'Top', key: '7' },
];
const OP_SAYS: Record<ShapeOp, string> = { add: 'adds', cut: 'cuts', keep: 'keeps' };
/** A part's space before it is built. */
const NO_BOX: { min: Vec3; max: Vec3 } = { min: [0, 0, 0], max: [0, 0, 0] };
/** PLA, the plastic most printers use, in grams a cubic centimetre. */
const PLA = 1.24;

/** A word or a size for the end of a shape's row: what it does, or how much a finish takes. */
const tellsOf = (s: Shape): string => (isFinish(s) ? `${Math.round((s.r ?? s.d ?? s.t ?? 0) * 1000) / 1000} mm` : s.op === 'add' ? 'Add' : s.op === 'cut' ? 'Cut' : 'Keep');

/** A small window, where a panel at the side would lie over the part (new-look.css): it is a strip under the view. */
const SMALL = '(max-width: 1100px)';
function useSmall(): boolean {
  return useSyncExternalStore((heard) => { const m = window.matchMedia?.(SMALL); m?.addEventListener('change', heard); return () => m?.removeEventListener('change', heard); }, () => !!window.matchMedia?.(SMALL).matches, () => false);
}
/** How much of the view a part fills with its sizes round it and the tools at the foot. */
const ROOM = { wide: 0.78, high: 0.7 };

type Gesture =
  | { kind: 'orbit' | 'pan'; x0: number; y0: number; cam: Camera; moved: boolean }
  | { kind: 'pull'; id: string; x0: number; y0: number; pull: Pull; from: number; levels: { name: string; at: number }[]; value: number; level: string | null; moved: boolean }
  | { kind: 'move'; id: string; x0: number; y0: number; z: number; from: Vec3; start: Vec3; delta: Vec3; moved: boolean };

type PartProps = { cad: NotesState; /** The list of parts, from the shell. */ listPanels: readonly PanelSpec[]; onAsk?: (prompt: string) => void; /** Makes a workbook in Sheets and opens it. */ onSheet?: (start: SheetStart) => void };

export function CadView(props: PartProps) {
  const { cad } = props;
  const wall = useWall(cad.page?.path);
  const example = [exampleStart('cad', cad, MODEL_WORDS.defaultGroup ?? 'Parts')];
  if (cad.page && !wall.open) return <OpenPart {...props} onAll={wall.show} />;
  return (
    <PanelLayout app="cad" panels={props.listPanels}>
      <section className="cad-view cad-empty-view empty" data-wall={hasWork(cad) || undefined} aria-label="CAD">
        {hasWork(cad)
          ? <WorkWall notes={cad} app="cad" item="part" items="parts" onNew={() => newItemIn(cad, null, MODEL_WORDS.defaultGroup)} onOpen={(f) => { wall.hide(); void cad.open(f.path, f.title); }} cover="cad" starts={example} />
          : <EmptyState waiting={!cad.loaded} app="cad" title="No parts yet" line="Make parts for 3D printing and making: shapes that add, cut and keep, in millimeters." action={{ label: 'New part', run: () => newItemIn(cad, null, MODEL_WORDS.defaultGroup), keys: 'Ctrl+N' }} starts={example} startsLabel={EXAMPLE_LABEL} />}
      </section>
    </PanelLayout>
  );
}

function OpenPart({ cad, listPanels, onAsk, onSheet, onAll }: PartProps & { /** Every part there is, on the wall. */ onAll: () => void }) {
  /** On the one-row bar: the view runs the window's height, and the part's shapes are in the left panel. */
  const one = useOneBar();
  /** No side bar: the tools are at the foot of the view, and how it's made is the one panel beside it (a strip under it in a small window). */
  const desk = useNoSide() && one, small = useSmall() && desk;
  const showPanel = useShowPanelTab();
  const aside = useListAside(listPanels);
  const [doing, setDoing] = useState<CadPart>('shape');
  /** The size being typed in beside the shape: it stays however small the shape gets. */
  const [typing, setTyping] = useState<DimId | null>(null);
  const [stage, setStage] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const path = cad.page?.path ?? null;
  const parsed = useMemo(() => (cad.page ? parsePart(cad.text) : null), [cad.page, cad.text]);
  const part = parsed && 'part' in parsed ? parsed.part : null;
  const [selected, setSelected] = useState<string | null>(null);
  /** The chosen component of an assembly; a chosen shape is one of its shapes. */
  const [comp, setComp] = useState<string | null>(null);
  /** How far apart the assembly is taken, and how many times the machine has turned. */
  const [apart, setApart] = useState(0);
  const [turned, setTurned] = useState(0);
  const [running, setRunning] = useState(false);
  const [mesh, setMesh] = useState<PartMesh | null>(null);
  /** The part with nothing cut away: what it measures, weighs and prints as, while `mesh` is what the view shows. */
  const [full, setFull] = useState<PartMesh | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [cam, setCam] = useState<Camera>(() => framing([-20, -20, 0], [20, 20, 20], VIEWS['3d']));
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [glFailed, setGlFailed] = useState(false);
  /** The shape whose outline is being drawn. */
  const [outlining, setOutlining] = useState<string | null>(null);
  const [measuring, setMeasuring] = useState(false);
  /** Drawing on a face: the next click on the part starts a drawn shape on the face under it. */
  const [onFace, setOnFace] = useState(false);
  /** The face each shape was drawn on, its edges in the shape's own frame: a guide in the outline drawing. */
  const [faceGuides, setFaceGuides] = useState<Record<string, [number, number][][]>>({});
  const [marks, setMarks] = useState<Vec3[]>([]);
  const [checking, setChecking] = useState(false);
  /** The drawing's sheet stands in place of the 3D view. */
  const [drawing, setDrawing] = useState(false);
  const [listing, setListing] = useState(false);
  const [asking, setAsking] = useState(false);
  /** The stress check while it is open: which faces a click chooses, and the answer with the text it was worked out from. */
  const [stressing, setStressing] = useState<{ pick: StressPick; /** In an assembly, the component checked. */ of?: string } | null>(null);
  const [stressed, setStressed] = useState<{ text: string; answer?: StressAnswer; failed?: string } | null>(null);
  const [stressBusy, setStressBusy] = useState(false);
  const [bend, setBend] = useState(true);
  /** The toolpaths while they are open, what was worked out and the text it was worked out from, and the minute of the job shown. */
  const [milling, setMilling] = useState<{ /** In an assembly, the component cut. */ of?: string } | null>(null);
  const [milled, setMilled] = useState<{ text: string; job?: MillJob; failed?: string } | null>(null);
  const [millBusy, setMillBusy] = useState(false);
  const [minute, setMinute] = useState(0);
  const [cutting, setCutting] = useState(false);
  const [paths, setPaths] = useState(true);
  /** The timeline's marker: how many shapes are built (null: all of them). New shapes go in at it. */
  const [rollAt, setRollAt] = useState<number | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const view = useRef<PartView | null>(null);
  /** Until the person turns, moves or zooms the view, it keeps the whole part in sight as it grows. */
  const following = useRef(true);
  useEffect(() => { setSelected(null); setComp(null); setApart(0); setTurned(0); setRunning(false); setMesh(null); setFull(null); setFailure(null); setMarks([]); setMeasuring(false); setOnFace(false); setFaceGuides({}); setRollAt(null); setStressing(null); setStressed(null); setMilling(null); setMilled(null); setCutting(false); following.current = true; }, [path]);
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 4000); return () => window.clearTimeout(t); }, [note]);

  const history = useUndo('cad', path, cad.text, cad.edit);
  /** A slider is being pulled: all of it is one step to undo. */
  const moving = useRef(false);
  const onMoving = useCallback((on: boolean) => { moving.current = on; }, []);
  const change = useCallback((fn: (p: Part) => void) => {
    if (!part) return;
    const next = structuredClone(part);
    fn(next);
    keepThrough(part, next);
    dropStaleSums(next);
    const text = writePart(next);
    history.record(cad.text, text, moving.current);
    cad.edit(text);
  }, [part, cad, history]);
  const pathNow = useRef(path);
  pathNow.current = path;
  const historyNow = useRef(history);
  historyNow.current = history;
  useEffect(() => {
    const offUndo = onCommand('undo', () => { historyNow.current.undo(); });
    const offRedo = onCommand('redo', () => { historyNow.current.redo(); });
    return () => { offUndo(); offRedo(); };
  }, []);

  /** The stress check as it is set up, or as it starts; the text is what the host works it out from. */
  const stressSetup = useMemo(() => (!part || !stressing ? null : part.stress && part.stress.of === stressing.of ? part.stress : newStress(part, stressing.of)), [part, !stressing, stressing?.of]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawText = useMemo(() => (drawing && part?.shapes.some((s) => !s.hidden) ? writePart({ ...part, stress: undefined, drawing: undefined, mill: undefined }) : null), [drawing, part]);
  const paper = useDrawing({ on: drawing, text: drawText, path, title: cad.page?.title ?? '', tolerances: part?.drawing });
  /** The sheet, while it shows. */
  const sheet = drawing ? paper.sheet : null;
  const stressText = useMemo(() => (part && stressSetup ? writePart(checkedPart(part, stressSetup)) : null), [part, stressSetup]);
  const answer = stressed && stressed.text === stressText && !stressing?.pick ? stressed.answer ?? null : null;
  const millSetup = useMemo(() => (!part || !milling ? null : part.mill && part.mill.of === milling.of ? part.mill : newMill(part, milling.of)), [part, milling]);
  const millText = useMemo(() => (part && millSetup ? writePart({ ...oneSolid(part, millSetup.of), mill: { ...millSetup, of: undefined } }) : null), [part, millSetup]);
  const job = milled && milled.text === millText ? milled.job ?? null : null;
  const cut = useMemo(() => (job ? { block: new Block(job), lines: pathLines(job) } : null), [job]);
  // What is drawn: the part as saved, or as it is while a shape is dragged.
  // Rolled back on the timeline, only the shapes before the marker are built.
  const rolled = part && rollAt !== null && rollAt < part.shapes.length ? rollAt : null;
  const shown = useMemo(() => {
    const upTo = (p: NonNullable<typeof part>) => (rolled === null ? p : { ...p, shapes: p.shapes.slice(0, rolled) });
    if (part && stressSetup) return { ...checkedPart(part, stressSetup), stress: undefined };
    if (part && millSetup) return oneSolid(part, millSetup.of);
    if (!part || (gesture?.kind !== 'move' && gesture?.kind !== 'pull') || !gesture.moved) return part && upTo(part);
    const next = structuredClone(part);
    if (gesture.kind === 'pull') { pullTo(next, gesture.id, gesture.pull, gesture.value); keepThrough(part, next); return upTo(next); }
    const s = next.shapes.find((x) => x.id === gesture.id);
    if (s) s.at = [gesture.start[0] + gesture.delta[0], gesture.start[1] + gesture.delta[1], gesture.start[2]];
    return upTo(next);
  }, [part, gesture, rolled, stressSetup, millSetup?.of, !millSetup]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Puts new shapes in at the timeline's marker (at the end when it is there), the marker moving on past them. */
  const put = (p: NonNullable<typeof part>, ...made: Shape[]) => {
    const at = rolled === null ? p.shapes.length : Math.min(rolled, p.shapes.length);
    // In an assembly a new shape is the chosen component's, or the last one's.
    const home = p.components?.find((c) => c.id === comp) ?? p.components?.at(-1);
    if (home) { for (const s of made) s.in = home.like ?? home.id; setComp(home.id); }
    p.shapes.splice(at, 0, ...made);
    if (rolled !== null) setRollAt(at + made.length);
  };
  const shownText = useMemo(() => (shown ? writePart(shown) : null), [shown]);
  const fullText = useMemo(() => (shown?.section ? writePart({ ...shown, section: undefined }) : shownText), [shown, shownText]);

  // The host builds the part; one build at a time, the newest text next.
  const building = useRef(false);
  const waiting = useRef<{ text: string; whole: string } | null>(null);
  /** The whole part last built, so moving a cut builds only what is seen. */
  const builtFull = useRef<{ text: string; path: string | null | undefined; mesh: PartMesh } | null>(null);
  useEffect(() => {
    const api = window.mobius.cad;
    if (!shownText || !fullText || !api?.mesh) return;
    const run = async ({ text, whole }: { text: string; whole: string }) => {
      building.current = true;
      try {
        const at = pathNow.current, got = await api.mesh(text, at ?? undefined);
        const had = builtFull.current?.text === whole && builtFull.current.path === at ? builtFull.current.mesh : null;
        const all = text === whole || had ? got : await api.mesh(whole, at ?? undefined);
        if (isNotesFailure(got)) { setFailure(got.message); }
        else if (isNotesFailure(all)) { setFailure(all.message); }
        else {
          const seen = readMesh(got), uncut = text === whole ? seen : had ?? readMesh(all);
          builtFull.current = { text: whole, path: at, mesh: uncut };
          setFailure(null); setMesh(seen); setFull(uncut);
        }
      } catch (e) { setFailure(e instanceof Error ? e.message : 'The part could not be built.'); }
      building.current = false;
      const next = waiting.current;
      waiting.current = null;
      if (next !== null) void run(next);
    };
    if (building.current) waiting.current = { text: shownText, whole: fullText };
    else void run({ text: shownText, whole: fullText });
  }, [shownText, fullText]);

  // Choosing a shape or a component goes back to the part.
  useEffect(() => { if (selected || comp) { setStressing(null); setMilling(null); } }, [selected, comp]);
  // The view: made once per canvas, drawn whenever what it shows changes.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    try { view.current = new PartView(el); } catch { setGlFailed(true); return undefined; }
    return () => { view.current?.dispose(); view.current = null; };
  }, [path]);
  const deskNow = useRef(desk);
  deskNow.current = desk;
  const fit = useCallback((name: ViewName | null = null, m: PartMesh | null = mesh) => {
    const el = canvas.current;
    const aspect = el && el.clientHeight ? el.clientWidth / el.clientHeight : 1.5;
    const dir = name ? VIEWS[name] : { yaw: cam.yaw, pitch: cam.pitch };
    const has = m && m.triangles.length > 0;
    following.current = true;
    const box = job ? { min: job.min as Vec3, max: job.max as Vec3 } : has ? posedBox(m, poseNow.current) : null;
    setCam(box ? snug(box.min, box.max, dir, aspect, deskNow.current ? ROOM : undefined) : framing([-20, -20, 0], [20, 20, 20], dir, aspect));
  }, [mesh, job, cam.yaw, cam.pitch]);
  /** Where each component is held: put together, taken apart, or turned as the machine runs. */
  const ways = useMemo(() => (part && mesh?.components ? apartOf(part, mesh.components) : null), [part, mesh]);
  const pose = useCallback((id: string): Pose => poseOf(part?.components?.find((c) => c.id === id), ways?.get(id), apart, turned), [part, ways, apart, turned]);
  const poseNow = useRef(pose);
  poseNow.current = pose;
  useEffect(() => { if (following.current && mesh) fit(null, mesh); }, [apart]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Apart, or together again, in one movement. */
  const gliding = useRef(0);
  const take = () => {
    cancelAnimationFrame(gliding.current);
    const from = apart, to = apart > 0 ? 0 : 1, start = performance.now();
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setApart(to); return; }
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 900), e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      setApart(from + (to - from) * e);
      if (k < 1) gliding.current = requestAnimationFrame(step);
    };
    gliding.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(gliding.current), []);
  useEffect(() => {
    if (!running) return undefined;
    // The quickest component goes round once every four seconds: slow enough to follow the teeth.
    const quickest = Math.max(1, ...(part?.components ?? []).map((c) => Math.abs(c.runs?.turns ?? 0)));
    let was = performance.now(), raf = requestAnimationFrame(function step(now) { const by = Math.min(100, now - was) / 4000 / quickest; was = now; setTurned((t) => t + by); raf = requestAnimationFrame(step); });
    return () => cancelAnimationFrame(raf);
  }, [running]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosenShape = stressing || milling ? null : shown?.shapes.find((s) => s.id === selected) ?? null;
  const faces = useMemo(() => (mesh && stressing && !mesh.components ? facesFrom(mesh) : null), [mesh, !stressing]); // eslint-disable-line react-hooks/exhaustive-deps
  const stressFaces = useMemo(() => new Set(faces && stressSetup ? [...stressSetup.held, ...stressSetup.loads].flatMap((p) => [...faceOf(faces, p)]) : []), [faces, stressSetup]);
  const chosenFaces = useMemo(() => (stressing ? (answer ? new Set<number>() : stressFaces) : mesh && chosenShape && !measuring ? facesOf(mesh, chosenShape) : new Set<number>()), [mesh, chosenShape, measuring, !stressing, answer, stressFaces]); // eslint-disable-line react-hooks/exhaustive-deps
  /** What the view draws: the part, or the stress check's answer over it, bent as much larger as can be seen. */
  const bends = useMemo(() => (answer ? bendScale(answer) : 1), [answer]);
  const drawn = useMemo(() => (answer ? stressMesh(answer, bend ? bends : 0) : mesh && { mesh, heat: null }), [answer, bends, bend, mesh]);
  useEffect(() => {
    const v = view.current;
    if (!v || cut) return;
    v.setPaths(null);
    v.gone = null;
    v.setMesh(drawn?.mesh ?? null, drawn?.heat ?? null);
    v.setFaces(chosenFaces);
    if (mesh && following.current && !gestureNow.current) fit(null, mesh);
  }, [drawn, !cut]); // eslint-disable-line react-hooks/exhaustive-deps
  const doneMoves = job ? doneAt(job, minute) : 0;
  useEffect(() => { view.current?.setPaths(cut?.lines ?? null); if (cut && following.current) fit(); }, [cut]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const v = view.current;
    if (!v || !cut || !job) return;
    cut.block.to(doneMoves);
    const i = Math.min(doneMoves, job.ends.length) - 1, op = job.ops.find((o) => i < o.first + o.count);
    // At the end the tool is out of the way, to see what it made.
    const at = job.moves.slice(Math.max(0, i) * 4, Math.max(0, i) * 4 + 3), tool = op && job.tools[op.tool];
    v.setCutting(cut.block.surface(), tool && doneMoves < job.ends.length ? toolAt(tool, [at[0]!, at[1]!, at[2]!], Math.max(20, (job.max[2] - job.min[2]) * 1.4)) : new Float32Array());
    const cuts = cut.lines.cuts[Math.max(0, i + 1)]!;
    v.gone = paths ? { cut: cuts, air: Math.max(0, i) - cuts } : null;
    const raf = requestAnimationFrame(() => v.draw(camNow.current));
    return () => cancelAnimationFrame(raf);
  }, [cut, job, doneMoves, paths]);
  // Played, any job takes about twenty seconds.
  useEffect(() => {
    if (!cutting || !job) return undefined;
    let last = performance.now(), raf = requestAnimationFrame(function step(now) {
      setMinute((m) => Math.min(job.minutes, m + ((now - last) / 20000) * job.minutes));
      last = now;
      raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [cutting, job]);
  useEffect(() => { if (job && minute >= job.minutes) setCutting(false); }, [job, minute]);
  useEffect(() => { view.current?.setFaces(chosenFaces); }, [chosenFaces]);
  const colour = part ? partColour(part) : PART_COLOUR;
  const looks = useMemo(() => new Map((mesh?.components ?? [{ id: '' }]).map((c) => { const l = part ? lookOfComponent(part, c.id || stressSetup?.of || '') : { colour: PART_COLOUR, metal: 0, rough: 0.45 }; return [c.id, { ...l, colour: hex(l.colour) }]; })), [part, mesh, stressSetup?.of]);
  /** The chosen shape where the view shows it: not when its component is held somewhere else than where it was drawn. */
  const inPlace = (() => { const c = part?.components?.find((x) => x.id === comp); return !c || (!c.at && !c.turn && !c.like && !apart && !turned); })();
  useEffect(() => {
    const v = view.current;
    const el = canvas.current;
    if (!v || !el) return undefined;
    const style = getComputedStyle(el);
    const rgb = (c: string) => (c.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((x) => Number(x) / 255);
    const ink = rgb(style.color), accent = rgb(style.borderTopColor);
    if (ink.length === 3) v.ink = ink as Vec3;
    if (accent.length === 3) v.accent = accent as Vec3;
    v.setColour(colour);
    v.looks = (id) => (cut && job ? (id === TOOL ? { colour: hex('#5b6470'), metal: 0.8, rough: 0.3 } : { colour: hex(job.colour), metal: job.metal, rough: job.rough }) : null) ?? looks.get(id) ?? { colour: hex(colour), metal: 0, rough: 0.45 };
    v.pose = cut ? () => STILL : pose;
    v.box = cut && job ? { min: job.min, max: job.max } : mesh && mesh.triangles.length ? posedBox(mesh, pose) : null;
    v.section = stressing || milling ? null : part?.section ?? null;
    v.picked = chosenShape || stressing || milling ? null : comp;
    // What it cuts or keeps is not there to be seen, so its box is drawn as well as the walls it leaves.
    v.chosen = chosenShape && !chosenShape.hidden && !isFinish(chosenShape) && !measuring && inPlace && (chosenShape.op !== 'add' || !chosenFaces.size) ? copyBoxes(chosenShape) : null;
    v.marks = marks;
    const raf = requestAnimationFrame(() => v.draw(cam));
    return () => cancelAnimationFrame(raf);
  }, [cam, mesh, chosenShape, chosenFaces, colour, marks, measuring, looks, pose, comp, inPlace, part?.section, drawn, !stressing, cut, !milling]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(() => { setStage({ w: el.clientWidth, h: el.clientHeight }); view.current?.draw(camNow.current); });
    watch.observe(el);
    return () => watch.disconnect();
  }, [path]);
  // Its room changed (the panel or Mobius came or went): the part fills it again, unless the person has turned it.
  useEffect(() => { if (deskNow.current && following.current && mesh && stage.w) fit(null, mesh); }, [stage.w, stage.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const camNow = useRef(cam);
  camNow.current = cam;

  const rayFor = (clientX: number, clientY: number, c: Camera = cam) => {
    const r = canvas.current!.getBoundingClientRect();
    return rayAt(c, r.width / Math.max(1, r.height), ((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2);
  };
  /** Where a ray meets the level plane at height z, if it does in front of the eye. */
  const onLevel = (o: Vec3, d: Vec3, z: number): Vec3 | null => {
    if (Math.abs(d[2]) < 0.08) return null;
    const t = (z - o[2]) / d[2];
    return t > 0 ? [o[0] + d[0] * t, o[1] + d[1] * t, z] : null;
  };

  /** What a click in an assembly would choose, once it proves a click and not a turn of the view. */
  const pressed = useRef<{ component: string | null; shape: string | null; face?: { at: Vec3; way: Vec3; tri: number } } | null>(null);
  /** The component's shape that left the triangle met: the last one that did, as it is the one seen. */
  const shapeUnder = (id: string, tri: number): string | null => {
    const source = part?.components?.find((c) => c.id === id)?.like ?? id;
    const here = mesh?.components?.find((c) => c.id === id), there = mesh?.components?.find((c) => c.id === source);
    if (!part || !mesh || !here || !there) return null;
    const at = tri - here.first + there.first;
    return part.shapes.filter((s) => s.in === source && !s.hidden).reverse().find((s) => facesOf(mesh, s).has(at))?.id ?? null;
  };
  const press = (e: ReactPointerEvent) => {
    if (!part) return;
    wrap.current?.focus({ preventScroll: true });
    e.preventDefault();
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey)) { setGesture({ kind: 'pan', x0: e.clientX, y0: e.clientY, cam, moved: false }); return; }
    if (e.button !== 0) return;
    const { o, d } = rayFor(e.clientX, e.clientY);
    if (stressing) {
      setGesture({ kind: 'orbit', x0: e.clientX, y0: e.clientY, cam, moved: false });
      const tri = stressing.pick && mesh && faces ? hitTriangle(mesh, o, d) : null, at = tri === null ? null : hitMesh(mesh!, o, d);
      if (tri !== null && at) pressed.current = { component: null, shape: null, face: { at, way: faces!.normals[tri / 3]!, tri: tri / 3 } };
      return;
    }
    if (milling) { setGesture({ kind: 'orbit', x0: e.clientX, y0: e.clientY, cam, moved: false }); return; }
    // In an assembly the first click chooses the component, and the next one the shape of it under the pointer.
    if (mesh?.components && !((onFace || measuring) && !apart && !turned)) {
      const got = hitComponent(mesh, pose, o, d);
      setGesture({ kind: 'orbit', x0: e.clientX, y0: e.clientY, cam, moved: false });
      pressed.current = { component: got?.id ?? null, shape: got && got.id === comp ? shapeUnder(got.id, got.tri / 3) : null };
      return;
    }
    if (onFace && mesh) {
      const tri = hitTriangle(mesh, o, d);
      if (tri !== null) { drawOnFace(tri); return; }
      setGesture({ kind: 'orbit', x0: e.clientX, y0: e.clientY, cam, moved: false });
      return;
    }
    if (measuring && mesh) {
      const at = hitMesh(mesh, o, d, cam.dist * 0.02);
      if (at) { setMarks((m) => (m.length >= 2 ? [at] : [...m, at])); return; }
      setGesture({ kind: 'orbit', x0: e.clientX, y0: e.clientY, cam, moved: false });
      return;
    }
    const hit = pickShape(part, o, d);
    if (hit) {
      setSelected(hit);
      const s = part.shapes.find((x) => x.id === hit)!;
      const from = onLevel(o, d, s.at[2]);
      if (from) { setGesture({ kind: 'move', id: hit, x0: e.clientX, y0: e.clientY, z: s.at[2], from, start: s.at, delta: [0, 0, 0], moved: false }); return; }
    }
    setGesture({ kind: 'orbit', x0: e.clientX, y0: e.clientY, cam, moved: false });
    if (!hit) setSelected(null);
  };
  /** A change to the stress check, kept in the part's file. */
  const editStress = (fn: (s: StressSetup) => void) => { if (!stressSetup) return; const next = structuredClone(stressSetup); fn(next); change((p) => { p.stress = next; }); };
  /** A face chosen for the stress check, or let go of when it already was. */
  const pickFace = ({ at, way, tri }: { at: Vec3; way: Vec3; tri: number }) => {
    const key = stressing?.pick;
    if (!key || !faces) return;
    editStress((s) => {
      const had = s[key].findIndex((p) => faceOf(faces, p).has(tri));
      if (had >= 0) s[key].splice(had, 1);
      else s[key].push(key === 'held' ? { at, way } : { at, way, force: way.map((v) => v * -100) as Vec3 });
    });
  };
  const editMill = (fn: (m: MillSetup) => void) => { if (!millSetup) return; const next = structuredClone(millSetup); fn(next); change((p) => { p.mill = next; }); };
  const toggleDrawing = () => {
    if (drawing) { setDrawing(false); return; }
    setMilling(null); setCutting(false); setStressing(null); setMeasuring(false); setMarks([]); setOnFace(false); setRunning(false);
    setSelected(null); setComp(null);
    setDrawing(true);
  };
  const openMill = () => {
    if (milling) { setMilling(null); setCutting(false); following.current = true; if (doing === 'drawing') setDrawing(true); return; }
    setDrawing(false);
    setSelected(null); setMeasuring(false); setMarks([]); setOnFace(false); setApart(0); setTurned(0); setRunning(false); setRollAt(null); setStressing(null);
    following.current = true;
    const of = part ? checkedOf(part, comp, part.mill?.of) : undefined;
    setComp(null);
    setMilling(of ? { of } : {});
  };
  const workOut = async () => {
    const api = window.mobius.cad;
    if (!millText || !millSetup || !api?.toolpaths) return;
    const text = millText, material = millSetup.material;
    setMillBusy(true);
    try {
      const got = await api.toolpaths(text, path ?? undefined);
      const done = isNotesFailure(got) ? null : readMill(got, material);
      setMilled(isNotesFailure(got) ? { text, failed: got.message } : { text, job: done! });
      if (done) { setMinute(done.minutes); setCutting(false); }
    } catch (e) { setMilled({ text, failed: e instanceof Error ? e.message : 'The paths could not be worked out.' }); }
    setMillBusy(false);
  };
  const saveGcode = async () => {
    const api = window.mobius.cad;
    if (!job || !path || !api?.saveToolpaths) return;
    const got = await api.saveToolpaths(path, job.files);
    setNote(isNotesFailure(got) ? got.message : got.saved.length === 1 ? `Saved ${got.saved[0]!.split('/').at(-1)!} with the part’s files.` : `Saved ${got.saved.length} files with the part’s files, numbered in the order to run them.`);
  };
  const openStress = () => {
    if (stressing) { setStressing(null); following.current = true; return; }
    setDrawing(false);
    setMilling(null); setCutting(false);
    setSelected(null); setMeasuring(false); setMarks([]); setOnFace(false); setApart(0); setTurned(0); setRunning(false); setRollAt(null);
    following.current = true;
    const of = part ? checkedOf(part, comp) : undefined;
    setComp(null);
    setStressing({ pick: part?.stress?.held.length && part.stress.of === of ? null : 'held', ...(of ? { of } : {}) });
  };
  const checkStress = async () => {
    const api = window.mobius.cad;
    if (!stressText || !api?.stress) return;
    const text = stressText;
    setStressing({ ...stressing, pick: null });
    setStressBusy(true);
    try {
      const got = await api.stress(text, path ?? undefined);
      setStressed(isNotesFailure(got) ? { text, failed: got.message } : { text, answer: readStress(got) });
    } catch (e) { setStressed({ text, failed: e instanceof Error ? e.message : 'The check could not be made.' }); }
    setStressBusy(false);
  };
  /** One size changed by its handle, in one step to undo; a named size it is made of changes instead. */
  const sizeBy = useCallback((id: string, p: Pull, value: number) => {
    if (value === p.value) return;
    let named: string | null = null;
    change((q) => { named = pullTo(q, id, p, value); });
    if (named) setNote(`${named} is now ${mm(value)}, and every size made from it follows`);
  }, [change]);
  const hold = (e: ReactPointerEvent, p: DrawnPull) => {
    if (e.button !== 0 || !part || !selected) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).focus({ preventScroll: true });
    const { o, d } = rayFor(e.clientX, e.clientY);
    const from = alongLine(p.at, p.out, o, d);
    if (from === null) return;
    // The view stays still under the hand, and after.
    following.current = false;
    setGesture({ kind: 'pull', id: selected, x0: e.clientX, y0: e.clientY, pull: p, from, levels: levelsFor(part, selected, p.out), value: p.value, level: null, moved: false });
  };
  const gestureNow = useRef(gesture);
  gestureNow.current = gesture;
  useEffect(() => {
    if (!gesture) return undefined;
    const move = (e: PointerEvent) => {
      const g = gestureNow.current;
      if (!g) return;
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      const moved = g.moved || Math.hypot(dx, dy) > 3;
      if (!moved) return;
      if (g.kind === 'pull') {
        const { o, d } = rayFor(e.clientX, e.clientY, camNow.current);
        const at = alongLine(g.pull.at, g.pull.out, o, d);
        if (at === null) return;
        const c = camNow.current;
        const pixel = (2 * c.dist * Math.tan((35 * Math.PI) / 360)) / (canvas.current?.clientHeight || 1);
        setGesture({ ...g, moved, ...pulledTo(g.pull, at - g.from, e.altKey ? 0.1 : 1, g.levels, e.altKey ? 0 : pixel * 5) });
        return;
      }
      if (g.kind !== 'move') following.current = false;
      if (g.kind === 'orbit') {
        const pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, g.cam.pitch + dy * 0.008));
        setCam({ ...g.cam, yaw: g.cam.yaw - dx * 0.008, pitch });
        setGesture({ ...g, moved });
      } else if (g.kind === 'pan') {
        const h = canvas.current?.clientHeight || 1;
        const per = (2 * g.cam.dist * Math.tan((35 * Math.PI) / 360)) / h;
        const { yaw, pitch } = g.cam;
        const s: Vec3 = [-Math.sin(yaw), Math.cos(yaw), 0];
        const u: Vec3 = [-Math.sin(pitch) * Math.cos(yaw), -Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch)];
        // The view's right (s) and up (u): the part follows the pointer.
        const t = g.cam.target;
        setCam({ ...g.cam, target: [t[0] + (u[0] * dy - s[0] * dx) * per, t[1] + (u[1] * dy - s[1] * dx) * per, t[2] + (u[2] * dy - s[2] * dx) * per] });
        setGesture({ ...g, moved });
      } else if (g.kind === 'move') {
        const { o, d } = rayFor(e.clientX, e.clientY);
        const at = onLevel(o, d, g.z);
        if (!at) return;
        const step = e.altKey ? 0.1 : 1;
        const snap = (x: number) => Math.round(x / step) * step;
        setGesture({ ...g, moved, delta: [snap(at[0] - g.from[0]), snap(at[1] - g.from[1]), 0] });
      }
    };
    const up = () => {
      const g = gestureNow.current;
      setGesture(null);
      const click = pressed.current;
      pressed.current = null;
      if (click?.face) { if (!g?.moved) pickFace(click.face); }
      else if (click && !g?.moved) { setComp(click.component); setSelected(click.shape); }
      if (g?.kind === 'pull' && g.moved) sizeBy(g.id, g.pull, g.value);
      if (g?.kind === 'move' && g.moved && (g.delta[0] || g.delta[1])) {
        change((p) => { const s = p.shapes.find((x) => x.id === g.id); if (s) s.at = [g.start[0] + g.delta[0], g.start[1] + g.delta[1], g.start[2]]; });
      }
    };
    // Escape lets go of a pull, and the size is as it was.
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && gestureNow.current?.kind === 'pull') { e.preventDefault(); e.stopPropagation(); setGesture(null); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('keydown', esc, true); };
    // Started once per gesture; its moves are read from the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gesture?.kind, change, sizeBy]);
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    following.current = false;
    setCam((c) => ({ ...c, dist: Math.max(2, Math.min(20000, c.dist * Math.exp(e.deltaY * 0.0012))) }));
  };
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [path]);

  const add = (kind: ShapeKind | 'cone') => {
    if (!part) return;
    let id = '';
    change((p) => { const s = newShape(p, kind, onTop()); if (!p.shapes.length && !s.colour) s.colour = PART_COLOUR; put(p, s); id = s.id; });
    setSelected(id);
    if (kind === 'prism' || kind === 'turned') setOutlining(id);
  };
  /** A round hole where the part's middle is (or the chosen shape's), from its top down through its floor. */
  const addHole = () => {
    if (!part || !full || !full.triangles.length) return;
    const on = part.shapes.find((s) => s.id === selected && !isFinish(s));
    let id = '';
    change((p) => {
      const s = newShape(p, 'cylinder', [on ? on.at[0] : Math.round((full.min[0] + full.max[0]) / 2), on ? on.at[1] : Math.round((full.min[1] + full.max[1]) / 2), full.min[2]]);
      s.name = 'Hole';
      s.op = 'cut';
      s.r = Math.max(0.5, Math.round(Math.min(full.max[0] - full.min[0], full.max[1] - full.min[1]) / 10));
      s.h = Math.round((full.max[2] - full.min[2]) * 1000) / 1000;
      put(p, s);
      id = s.id;
    });
    setSelected(id);
  };
  /** A drawn shape on the face round triangle `tri`: lying on it, cutting down into the part, its outline opened. */
  const drawOnFace = (tri: number) => {
    if (!mesh) return;
    const face = faceAt(mesh, tri);
    const start = sketchOn(face);
    let id = '';
    change((p) => {
      const s = newShape(p, 'prism', start.at);
      s.name = 'Sketch';
      s.points = start.points;
      s.turn = start.turn;
      s.h = 5;
      s.op = 'cut';
      s.down = true;
      put(p, s);
      id = s.id;
    });
    setFaceGuides((g) => ({ ...g, [id]: face.loops }));
    setOnFace(false);
    setSelected(id);
    setOutlining(id);
  };
  const edit = (id: string, fn: (s: Shape) => void) => change((p) => { const s = p.shapes.find((x) => x.id === id); if (s) fn(s); });
  const remove = (id: string) => {
    const i = part?.shapes.findIndex((s) => s.id === id) ?? -1;
    if (rolled !== null && i >= 0 && i < rolled) setRollAt(rolled - 1);
    change((p) => { p.shapes = p.shapes.filter((s) => s.id !== id); });
    setSelected(null);
  };
  const duplicate = (id: string) => {
    let made = '';
    change((p) => {
      const i = p.shapes.findIndex((s) => s.id === id);
      const s = p.shapes[i];
      if (!s) return;
      const copy: Shape = { ...structuredClone(s), name: `${s.name} copy`.slice(0, 80) };
      copy.id = newShape(p, 'box').id;
      copy.at = [s.at[0] + 10, s.at[1] + 10, s.at[2]];
      delete copy.colour;
      p.shapes.splice(i + 1, 0, copy);
      made = copy.id;
    });
    if (made) setSelected(made);
  };
  /** Past the shape before or after it; in an assembly, of its own component. */
  const shift = (id: string, by: -1 | 1) => change((p) => {
    const i = p.shapes.findIndex((s) => s.id === id);
    let j = i + by;
    while (p.shapes[j] && p.shapes[j]!.in !== p.shapes[i]?.in) j += by;
    if (i < 0 || j < 0 || j >= p.shapes.length) return;
    p.shapes.splice(j, 0, ...p.shapes.splice(i, 1));
  });
  const editComponent = (id: string, fn: (c: Component) => void) => change((p) => { const c = p.components?.find((x) => x.id === id); if (c) fn(c); });
  /** A new, empty component to put shapes in. What the part was until now becomes the first one. */
  const addComponent = () => {
    if (!part || (part.components?.length ?? 0) >= MAX_COMPONENTS) return;
    let id = '';
    change((p) => {
      if (!p.components?.length && p.shapes.length) { p.components = [{ id: 'c1', name: (cad.page?.title ?? 'Component').slice(0, 80), colour: partColour(p) }]; for (const s of p.shapes) s.in = 'c1'; }
      const c = freshComponent(p);
      p.components = [...(p.components ?? []), c];
      id = c.id;
    });
    setComp(id);
    setSelected(null);
  };
  /** The component again beside itself: the same shapes, so changing them changes both. */
  const againComponent = (c: Component) => {
    let id = '';
    change((p) => {
      const copy: Component = { ...structuredClone(c), ...freshComponent(p, `${c.name} copy`.slice(0, 80)), like: c.like ?? c.id };
      const built = full?.components?.find((b) => b.id === c.id);
      copy.at = [(c.at?.[0] ?? 0) + Math.ceil((built ? built.max[0] - built.min[0] : 20) + 5), c.at?.[1] ?? 0, c.at?.[2] ?? 0];
      p.components!.splice(p.components!.findIndex((x) => x.id === c.id) + 1, 0, copy);
      id = copy.id;
    });
    if (id) { setComp(id); setSelected(null); }
  };
  const removeComponent = (id: string) => {
    change((p) => {
      const list = p.components ?? [], heir = list.find((c) => c.like === id);
      // Its shapes go with it, unless a copy still needs them: then they are the copy's.
      if (heir) { for (const s of p.shapes) if (s.in === id) s.in = heir.id; for (const c of list) if (c.like === id && c !== heir) c.like = heir.id; delete heir.like; }
      else p.shapes = p.shapes.filter((s) => s.in !== id);
      p.components = list.filter((c) => c.id !== id);
      if (!p.components.length) delete p.components;
    });
    setComp(null);
    setSelected(null);
  };
  const hide = (id: string) => edit(id, (x) => { if (x.hidden) delete x.hidden; else x.hidden = true; });
  /** Puts a shape before the one now at `to`, counted with it still in its place. */
  const moveTo = (id: string, to: number) => {
    const from = part?.shapes.findIndex((s) => s.id === id) ?? -1;
    if (from < 0 || to === from || to === from + 1) return;
    change((p) => { const [s] = p.shapes.splice(from, 1); p.shapes.splice(to > from ? to - 1 : to, 0, s!); });
  };
  /**
   * A STEP file from another CAD program or a supplier: one solid comes in as a shape, a machine as its components,
   * named and placed as the file has them. True curves are kept, for STEP out and drawings.
   */
  const bringInStep = async (file: File, ref: string) => {
    const api = window.mobius.cad;
    if (!api?.stepSolids || !path || !part) return;
    const got = await api.stepSolids(path, ref);
    if (isNotesFailure(got)) { setNote(`${file.name}: ${got.message}`); return; }
    const name = file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'STEP solid';
    const { shapes, components, left, joined } = stepPieces(part, ref, name, got.solids, onTop());
    const out = left.length ? ` Left out, as the file does not close ${left.length === 1 ? 'it' : 'them'}: ${left.slice(0, 5).join(', ')}${left.length > 5 ? ` and ${left.length - 5} more` : ''}.` : '';
    if (!shapes.length) { setNote(`${file.name} has nothing CAD can bring in.${out}`); return; }
    change((p) => {
      if (components.length) {
        if (!p.components?.length && p.shapes.length) { p.components = [{ id: 'c1', name: (cad.page?.title ?? 'Component').slice(0, 80), colour: partColour(p) }]; for (const s of p.shapes) s.in = 'c1'; }
        // Its own ids are worked out again beside what is there now.
        const made = stepPieces(p, ref, name, got.solids, onTop());
        p.components = [...(p.components ?? []), ...made.components];
        p.shapes.push(...made.shapes);
      } else {
        if (!p.shapes.length) shapes[0]!.colour = PART_COLOUR;
        put(p, shapes[0]!);
      }
    });
    setComp(null);
    setSelected(components.length ? null : shapes[0]!.id);
    if (components.length) setNote(`Brought in ${components.length} components from ${file.name}.${out}`);
    else if (joined) setNote(`${file.name} came in as one shape: ${joined === 'many' ? `it has more solids than a part can have components (${MAX_COMPONENTS})` : 'it is more than two meters across'}.`);
    else if (out) setNote(out.trim());
  };
  const onTop = (): Vec3 => (full?.triangles.length ? [Math.round((full.min[0] + full.max[0]) / 2), Math.round((full.min[1] + full.max[1]) / 2), Math.round(full.max[2] * 100) / 100] : [0, 0, 0]);
  /** An STL, 3MF or STEP file from this computer, kept in the part's files and added as a shape standing on what is there. */
  const bringIn = async (file: File) => {
    if (/\.dxf$/i.test(file.name)) { await bringInDrawing(file); return; }
    const api = window.mobius.cad;
    if (!api?.attach || !path || !part) return;
    if (file.size > 64 * 1024 * 1024) { setNote('That file is too big: 64 MB at most.'); return; }
    const url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); }).catch(() => '');
    if (!url) return;
    const got = await api.attach(path, file.name || 'Mesh.stl', url.slice(url.indexOf(',') + 1));
    if (isNotesFailure(got)) { setNote(got.message); return; }
    if (/\.(step|stp)$/i.test(file.name)) { await bringInStep(file, got.ref); return; }
    // Built alone first, to learn its size and whether it is a closed solid.
    const alone = await api.mesh(writePart({ version: 1, shapes: [{ id: 'm', name: 'Mesh', kind: 'mesh', file: got.ref, at: [0, 0, 0], op: 'add' }] }), path);
    if (isNotesFailure(alone)) { setNote(alone.message); return; }
    if (alone.problems?.length) { setNote(`${file.name}: ${alone.problems[0]!.problem}`); return; }
    const size = [0, 1, 2].map((i) => Math.round(((alone.max[i] ?? 0) - (alone.min[i] ?? 0)) * 1000) / 1000) as Vec3;
    let id = '';
    change((p) => {
      const s = newShape(p, 'mesh', onTop());
      s.name = file.name.replace(/\.[^.]+$/, '').slice(0, 80) || 'Mesh';
      s.file = got.ref;
      s.size = size;
      if (!p.shapes.length) s.colour = PART_COLOUR;
      put(p, s);
      id = s.id;
    });
    setSelected(id);
  };
  /**
   * A DXF drawing from this computer: each closed outline in it a Drawn shape (the ones inside others cut as holes),
   * standing on what is there, so a plate drawn in a 2D program becomes a part in one step.
   */
  const bringInDrawing = async (file: File) => {
    if (!part) return;
    if (file.size > 32 * 1024 * 1024) { setNote('That drawing is too big: 32 MB at most.'); return; }
    const text = await file.text().catch(() => '');
    const drawing = readDxf(text);
    const name = file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Drawing';
    const on = onTop();
    const { shapes, dropped } = shapesFromDxf(drawing, part, name, 10, on[2]);
    const left = [skippedWords(drawing.skipped), drawing.open ? `${drawing.open} open ${drawing.open === 1 ? 'line' : 'lines'}` : '', dropped ? `${dropped} with too many arcs` : ''].filter(Boolean).join(', ');
    if (!shapes.length) { setNote(`${file.name} has no closed outlines to make a shape from${left ? ` (left out: ${left})` : ''}.`); return; }
    if (part.shapes.length + shapes.length > MAX_SHAPES) { setNote(`${file.name} has ${shapes.length} outlines: too many for this part (${MAX_SHAPES} shapes at most).`); return; }
    change((p) => {
      const placed = shapes.map((s): Shape => ({ ...structuredClone(s), at: [s.at[0] + on[0], s.at[1] + on[1], s.at[2]] }));
      if (!p.shapes.length && placed[0]?.op === 'add') placed[0].colour = PART_COLOUR;
      put(p, ...placed);
    });
    setSelected(shapes[0]!.id);
    const holes = shapes.filter((s) => s.op === 'cut').length;
    const solids = shapes.length - holes;
    setNote(`Brought in ${solids} ${solids === 1 ? 'outline' : 'outlines'}${holes ? ` and ${holes} ${holes === 1 ? 'hole' : 'holes'}` : ''} from ${file.name} (${drawing.unit}), 10 mm thick.${left ? ` Left out: ${left}.` : ''}`);
  };
  /** Takes the part alone, without the floor, `wide` pixels along the view's longer side. */
  const pictured = <T,>(wide: number, el: HTMLCanvasElement, take: () => T): T => {
    const grow = wide / Math.max(el.clientWidth, el.clientHeight, 1);
    view.current?.draw(cam, [Math.round(el.clientWidth * grow), Math.round(el.clientHeight * grow)]);
    const got = take();
    view.current?.draw(cam);
    return got;
  };
  const copyView = () => {
    if (sheet) { void copyPicture(svgPicture(toSvg(sheet), sheet)).then((ok) => setNote(ok ? 'Drawing copied, ready to paste on a slide or in a doc.' : 'The drawing could not be copied. Save it as SVG instead.')); return; }
    const el = canvas.current;
    if (el) void copyPicture(pictured(1920, el, () => canvasPicture(el))).then((ok) => setNote(ok ? 'Picture copied, ready to paste on a slide or in a doc.' : 'The picture could not be copied. Save a picture instead.'));
  };
  /** What shows now, the 3D view or the drawing, saved as a PNG with the part's files: for Docs, Slides or a message. */
  const savePicture = async () => {
    const api = window.mobius.cad;
    const el = canvas.current;
    if (!api?.attach || !path || !el || !cad.page) return;
    const url = sheet ? await dataUrl(await svgPicture(toSvg(sheet), sheet)) : pictured(3840, el, () => el.toDataURL('image/png'));
    const got = await api.attach(path, `${cad.page.title}${sheet ? ' drawing' : ''}.png`, url.slice(url.indexOf(',') + 1));
    setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this part’s files.`);
  };
  const exportAs = async (kind: 'stl' | '3mf' | 'obj' | 'step') => {
    const api = window.mobius.cad;
    if (!api?.export || !path || !part) return;
    if (!part.shapes.some((s) => !s.hidden)) { setNote('Add a shape first: there is nothing to export yet.'); return; }
    const got = await api.export(path, kind, writePart(part));
    setNote(isNotesFailure(got) ? got.message : got.saved ? `Saved ${got.saved.length} files with this part’s files, one for each component.` : `Saved ${got.name} with this part’s files.`);
  };

  // Keys inside the view and the Inspector: Delete, Escape, arrows nudge (Shift: 10 mm), Page Up/Down raise and lower,
  // F fits, 0 1 3 7 turn to the 3D, front, right and top views, Ctrl+D duplicates, Ctrl+Z and Ctrl+Y undo and redo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest?.('.cad-view, .cad-inspector, .cad-shapes')) return;
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable;
      if (e.key === 'Escape' && typing) { wrap.current?.focus(); return; }
      if (typing || !part) return;
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 'z' || k === 'y')) {
        e.preventDefault();
        if (k === 'y' || e.shiftKey) historyNow.current.redo(); else historyNow.current.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'd' && selected) { e.preventDefault(); duplicate(selected); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape' && stressing) { if (stressing.pick) setStressing({ ...stressing, pick: null }); else openStress(); return; }
      if (e.key === 'Escape' && milling) { openMill(); return; }
      if (e.key === 'Escape' && onFace) { setOnFace(false); return; }
      if (e.key === 'Escape') { if (measuring || marks.length) { setMeasuring(false); setMarks([]); } else if (selected) setSelected(null); else setComp(null); return; }
      if ((stressing || milling || sheet) && (k === 'm' || k === 'k')) return;
      if (k === 'm') { e.preventDefault(); setMeasuring((x) => !x); setMarks([]); setOnFace(false); return; }
      if (k === 'k') { e.preventDefault(); setOnFace((x) => !x); setMeasuring(false); return; }
      if (k === 'f') { e.preventDefault(); fit(); return; }
      const byKey = VIEW_BUTTONS.find((v) => v.key === e.key);
      if (byKey) { e.preventDefault(); fit(byKey.id); return; }
      if (!selected && comp && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); removeComponent(comp); return; }
      if (!selected) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(selected); return; }
      const step = e.shiftKey ? 10 : 1;
      const d = ({ ArrowLeft: [-step, 0, 0], ArrowRight: [step, 0, 0], ArrowUp: [0, step, 0], ArrowDown: [0, -step, 0], PageUp: [0, 0, step], PageDown: [0, 0, -step] } as Record<string, Vec3>)[e.key];
      if (d && !part?.shapes.some((s) => s.id === selected && isFinish(s))) { e.preventDefault(); edit(selected, (s) => { s.at = [s.at[0] + d[0], s.at[1] + d[1], s.at[2] + d[2]]; }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const ready = useReady(full, !!part && checksItself(part, full) && desk && !stressing && !milling && !drawing, checking);
  if (!cad.page) return null;
  if (!part) return <PanelLayout app="cad" panels={listPanels}><section className="cad-view" aria-label="CAD"><p className="cad-problem" role="alert">{parsed && 'problem' in parsed ? parsed.problem : 'This part could not be read.'}</p></section></PanelLayout>;
  const sel = part.shapes.find((s) => s.id === selected) ?? null;
  const chosenComp = part.components?.find((c) => c.id === comp) ?? null;
  const paramValues = resolveParams(part.params ?? []).values;
  const size = full && full.triangles.length ? ([0, 1, 2].map((i) => full.max[i]! - full.min[i]!) as Vec3) : null;
  const problems = mesh?.problems ?? [];
  const menu: MenuEntry[] = [
    ...(onAsk ? [{ label: 'CAD with Mobius…', run: () => setAsking(true) }] : []),
    { label: 'Check for printing…', run: () => setChecking(true) },
    { label: 'Stress check…', disabled: !part.shapes.length, run: () => { if (!stressing) openStress(); } },
    { label: 'Measure', run: () => { setMeasuring(true); setMarks([]); } },
    { label: 'Bring in STEP, STL, 3MF or DXF…', run: () => picker.current?.click() },
    { label: 'Save a picture of the view', run: () => void savePicture() },
    { label: 'Export for printing (STL)…', run: () => void exportAs('stl') },
    { label: 'Export for printing (3MF)…', run: () => void exportAs('3mf') },
    { label: 'Export for other apps (OBJ)…', run: () => void exportAs('obj') },
    { label: 'Export for other CAD apps (STEP)…', run: () => void exportAs('step') },
    { label: 'Make a drawing…', run: () => { if (!drawing) toggleDrawing(); } },
    { label: 'Toolpaths…', disabled: !part.shapes.length, run: () => { if (!milling) openMill(); } },
    { label: 'Parts list…', disabled: !part.components?.length, run: () => setListing(true) },
    { label: 'Duplicate the shape', disabled: !sel, run: () => { if (sel) duplicate(sel.id); } },
    { label: 'Back one step', separated: true, disabled: !part.shapes.length || rolled === 0, run: () => setRollAt((rolled ?? part.shapes.length) - 1) },
    { label: 'Build all steps', disabled: rolled === null, run: () => setRollAt(null) },
    { label: 'Move earlier', separated: true, disabled: !sel || part.shapes[0]?.id === sel.id, run: () => { if (sel) shift(sel.id, -1); } },
    { label: 'Move later', disabled: !sel || part.shapes.at(-1)?.id === sel.id, run: () => { if (sel) shift(sel.id, 1); } },
    { label: 'Delete the shape', disabled: !sel, danger: true, run: () => { if (sel) remove(sel.id); } },
  ];
  const steps = part.shapes.length;
  const toStep = (to: number) => setRollAt(to >= steps ? null : Math.max(0, to));
  const measure = () => { setMeasuring((x) => !x); setMarks([]); setOnFace(false); };
  const draw = () => { setOnFace((x) => !x); setMeasuring(false); };
  const bring = () => picker.current?.click();
  const exports: MenuEntry[] = [
    useInEntry(() => { const el = canvas.current, title = cad.page?.title ?? 'Part'; if (!el) return null; const png = pictured(1920, el, () => canvasPicture(el)); return { from: { title, path: `cad/${path}` }, picture: async () => pictureFile(await png, title), ...(path ? { shape: () => partShape(path, writePart(part), title) } : {}) }; }, { disabled: !part.shapes.some((s) => !s.hidden) }),
    { label: 'Copy as a picture', detail: 'To paste somewhere else', run: copyView },
    { label: 'STL', detail: 'For a 3D printer', separated: true, run: () => void exportAs('stl') }, { label: '3MF', detail: 'For a 3D printer, with its units', run: () => void exportAs('3mf') },
    { label: 'STEP', detail: 'For other CAD apps', run: () => void exportAs('step') }, { label: 'OBJ', detail: 'For other 3D apps', run: () => void exportAs('obj') },
  ];
  const addEntries: MenuEntry[] = [
    ...ADDS.map((a) => ({ label: a.label, icon: <Icon>{a.icon}</Icon>, run: () => add(a.kind) })),
    ...FINISH_ADDS.map((f, i) => ({ label: f.label, icon: <Icon>{f.icon}</Icon>, separated: i === 0, run: () => add(f.kind) })),
    { label: 'New component', separated: true, run: addComponent },
    { label: 'Bring in STEP, STL, 3MF or DXF…', run: bring },
  ];
  const shapeMenu = (s: Shape): MenuEntry[] => {
    const i = part.shapes.findIndex((x) => x.id === s.id);
    return [
      { label: s.hidden ? 'Show' : 'Hide', run: () => hide(s.id) }, { label: 'Duplicate', keys: 'Ctrl+D', run: () => duplicate(s.id) },
      { label: 'Move earlier', separated: true, disabled: i <= 0, run: () => shift(s.id, -1) }, { label: 'Move later', disabled: i >= steps - 1, run: () => shift(s.id, 1) },
      { label: 'Build up to here', disabled: (rolled ?? steps) === i + 1, run: () => toStep(i + 1) },
      { label: 'Delete', separated: true, danger: true, run: () => remove(s.id) },
    ];
  };
  const componentMenu = (c: Component): MenuEntry[] => [
    { label: c.hidden ? 'Show' : 'Hide', run: () => editComponent(c.id, (x) => { if (x.hidden) delete x.hidden; else x.hidden = true; }) },
    { label: 'Duplicate', run: () => againComponent(c) },
    { label: 'Delete', separated: true, danger: true, run: () => removeComponent(c.id) },
  ];
  const pickShapeRow = (id: string) => { const s = part.shapes.find((x) => x.id === id); setSelected(id); if (part.components?.length) setComp(part.components.find((c) => c.id === comp && (c.like ?? c.id) === s?.in)?.id ?? s?.in ?? null); };
  const saysDoes = (s: Shape) => (isFinish(s) ? FINISH_OF[s.kind].says : OP_SAYS[s.op]);
  const own = sel && isFinish(sel) ? <FinishInspector key={sel.id} shape={sel} compact={desk} edit={(fn) => edit(sel.id, fn)} onDuplicate={() => duplicate(sel.id)} onDelete={() => remove(sel.id)} />
    : sel ? <ShapeInspector key={sel.id} shape={sel} compact={desk} edit={(fn) => edit(sel.id, fn)} onOutline={() => setOutlining(sel.id)} onDuplicate={() => duplicate(sel.id)} onDelete={() => remove(sel.id)} />
    : chosenComp ? <ComponentInspector part={part} component={chosenComp} mesh={full} edit={(fn) => editComponent(chosenComp.id, fn)} onDuplicate={() => againComponent(chosenComp)} onDelete={() => removeComponent(chosenComp.id)} /> : null;
  const shapes = (
    <CadShapes shapes={part.shapes} at={rolled ?? steps} selected={selected} search={one && (!desk || steps > 12)} {...(desk ? { made: { icon: (s: Shape) => <Icon>{[...ADDS, ...FINISH_ADDS].find((a) => a.kind === s.kind)?.icon ?? ADDS[0]!.icon}</Icon>, says: (s: Shape) => stepSays(s, mesh), under: own } } : {})} add={addEntries} does={saysDoes} tells={tellsOf}
      menuFor={shapeMenu} onSelect={setSelected} onRoll={toStep} onHide={hide} onMove={moveTo}
      {...(part.components?.length ? { tree: (asked: string) => <CadComponents part={part} asked={asked} chosen={comp} selected={selected} does={saysDoes} tells={tellsOf} menuFor={componentMenu} shapeMenuFor={shapeMenu}
        onChoose={(id) => { setComp(id); setSelected(null); }} onSelect={pickShapeRow} onHide={(id) => editComponent(id, (x) => { if (x.hidden) delete x.hidden; else x.hidden = true; })} onHideShape={hide} {...(desk ? { under: own } : {})} /> } : {})}>
      {(!desk || !own || !!part.params?.length) && <CadSizes params={part.params ?? []} onChange={(params) => change((p) => { if (params.length) p.params = params; else delete p.params; applyExprs(p.shapes, params); })}
        onRename={(from, to) => change((p) => { renameParam(p, from, to); })} />}
      {desk && !own && steps > 0 && <PartInspector part={part} mesh={full} size={size} colour={colour} onColour={(c) => change((p) => { if (p.shapes[0]) p.shapes[0].colour = c; })} />}
    </CadShapes>
  );
  /** The whole part's sizes on it, where no chosen shape's own size stands in the same place. */
  const whole = desk && size && !sheet && !paper.busy && !stressing && !milling && !measuring && !apart && !turned && gesture?.kind !== 'pan' && !cut
    ? wholeDims(full!.min, full!.max, cam, stage.w, stage.h) : [];
  const shapesPanel: PanelSpec = { id: 'shapes', name: 'Shapes', dock: 'left', group: 'side', shown: true, render: () => shapes };
  const dims = chosenShape && !chosenShape.hidden && inPlace && !measuring && !onFace && gesture?.kind !== 'pan' ? drawDims(chosenShape, cam, stage.w, stage.h, typing ?? (gesture?.kind === 'pull' ? gesture.pull.dim : null)) : [];
  const clear = whole.filter((d) => !dims.some((x) => Math.hypot(x.at[0] - d.at[0], x.at[1] - d.at[1]) < 76));
  const held = gesture?.kind === 'pull' ? gesture : null;
  const pulls = chosenShape && !chosenShape.hidden && inPlace && !measuring && !onFace && gesture?.kind !== 'pan' && gesture?.kind !== 'orbit' && !(gesture?.kind === 'move' && gesture.moved)
    ? drawPulls(chosenShape, cam, stage.w, stage.h, held?.pull.id ?? null).filter((p) => !held || p.id === held.pull.id) : [];
  const nudge = (e: ReactKeyboardEvent, p: DrawnPull) => {
    const by = ({ ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 } as Record<string, number>)[e.key];
    if (!by || !selected || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    const step = e.altKey ? 0.1 : 1;
    sizeBy(selected, p, pulledTo({ ...p, rate: 1 }, by * (e.shiftKey ? 10 : 1) * step, step, [], 0).value);
  };
  const sums = sel ? { values: paramValues, exprs: sel.exprs, setSum: (key: ExprKey, expr: string | null, v: number) => edit(sel.id, (x) => {
    setField(x, key, v);
    if (expr) x.exprs = { ...x.exprs, [key]: expr };
    else if (x.exprs) { delete x.exprs[key]; if (!Object.keys(x.exprs).length) delete x.exprs; }
  }) } : null;
  const strip: PanelSpec | null = small && !stressing && !milling && !drawing ? { id: 'steps', name: 'How it’s made', dock: 'bottom', shown: true, size: 104, min: { height: 96 }, render: () => (
    <CadStrip part={part} chosen={sel} ready={ready} onChoose={(id) => (id ? pickShapeRow(id) : setSelected(null))} onEdit={(fn) => { if (sel) edit(sel.id, fn); }} onMoving={onMoving} onAll={() => showPanel('inspector')} onPrint={() => setChecking(true)} />
  ) } : null;
  /** What the one panel is about now. */
  const panelName = !desk ? 'Inspector' : stressing ? 'Stress check' : milling ? 'Toolpaths' : drawing && !own ? 'Drawing' : 'How it’s made';
  /** Rows of the CAD menu that the bar, Add, Export or a shape's own menu already hold. */
  const placed = new Set(['CAD with Mobius…', 'Check for printing…', 'Stress check…', 'Measure', 'Bring in STEP, STL, 3MF or DXF…', 'Save a picture of the view', 'Make a drawing…', 'Parts list…', 'Toolpaths…', 'Back one step']);
  return (
    <PanelLayout app="cad" {...(one ? { mode: 'edit' } : {})} panels={desk ? (strip ? [...aside.panels, strip] : aside.panels) : one ? [...aside.panels, shapesPanel] : listPanels}>
    <section className="cad-view" aria-label={`Part: ${cad.page.title}`}>
      <ToolbarUndoFrom undo={() => history.undo()} redo={() => history.redo()} canUndo={history.canUndo} canRedo={history.canRedo} />
      {one ? <CadBar part={doing} onPart={(p) => { setDoing(p); if (desk && p !== 'check') setStressing(null); if (desk && p !== 'drawing') { setMilling(null); setCutting(false); } if (p !== 'drawing') setDrawing(false); else if (!drawing && !milling) toggleDrawing(); }} icons={Object.fromEntries([...ADDS, ...FINISH_ADDS].map((a) => [a.kind, <Icon key={a.kind}>{a.icon}</Icon>]))}
        act={{
          box: { run: () => add('box') }, cylinder: { run: () => add('cylinder') }, prism: { run: () => add('prism') }, face: { run: draw, on: onFace, off: !mesh?.triangles.length },
          hole: { run: addHole, off: !mesh?.triangles.length }, fillet: { run: () => add('fillet'), off: !steps }, chamfer: { run: () => add('chamfer'), off: !steps }, shell: { run: () => add('shell'), off: !steps },
          measure: { run: measure, on: measuring }, print: { run: () => setChecking(true) }, stress: { run: openStress, on: !!stressing, off: !part.shapes.length }, back: { run: () => toStep((rolled ?? steps) - 1), off: !steps || rolled === 0 }, on: { run: () => toStep((rolled ?? steps) + 1), off: rolled === null },
          sheet: { run: toggleDrawing, on: drawing }, mill: { run: openMill, on: !!milling, off: !part.shapes.length }, parts: { run: () => setListing(true), off: !part.components?.length }, picture: { run: () => void savePicture() },
        }}
        add={desk ? [...addEntries.slice(0, ADDS.length), { label: 'Draw on a face', keys: 'K', disabled: !mesh?.triangles.length, run: draw }, ...addEntries.slice(ADDS.length)] : addEntries} share={exports}
        {...(desk ? { foot: { choose: { run: () => { setMeasuring(false); setMarks([]); setOnFace(false); }, on: !measuring && !onFace }, look: [...VIEW_BUTTONS.map((v) => ({ label: v.label, keys: v.key, checked: cam.yaw === VIEWS[v.id].yaw && cam.pitch === VIEWS[v.id].pitch, run: () => fit(v.id) })), { label: 'Fit the part in the view', keys: 'F', separated: true, run: () => fit() }] } } : {})}
        name={[{ label: desk ? 'All parts as pictures' : 'All parts', run: onAll }, { label: 'Bring in STEP, STL, 3MF or DXF…', run: bring }, ...(onAsk ? [{ label: 'CAD with Mobius…', run: () => setAsking(true) }] : []),
          ...(desk ? [{ label: 'Drawing sheet', separated: true, run: () => { setDoing('drawing'); if (!drawing) toggleDrawing(); } }, { label: 'Save as STEP', separated: true, run: () => void exportAs('step') }, { label: 'Save as STL', run: () => void exportAs('stl') }, { label: 'Save as 3MF', run: () => void exportAs('3mf') }] : [])]}
        more={menu.filter((e) => !placed.has(e.label) && !e.label.startsWith('Export')).map((e, i) => (i ? e : { ...e, separated: false }))} /> : <>
      <CadTabs />
      <ToolbarControls label="Shapes">
        <button type="button" className="strip-btn bar-text-btn" title="Bring in a STEP file as solids, an STL or 3MF file as a shape, or a DXF drawing as drawn shapes" onClick={() => picker.current?.click()}>Bring in…</button>
        {ADDS.map((a) => (
          <button key={a.kind} type="button" className="strip-btn doc-bar-btn" aria-label={`Add a ${a.label.toLowerCase()}`} title={`Add a ${a.label.toLowerCase()}`} onClick={() => add(a.kind)}><Icon>{a.icon}</Icon></button>
        ))}
      </ToolbarControls>
      <ToolbarControls label="Finish">
        {FINISH_ADDS.map((f) => (
          <button key={f.kind} type="button" className="strip-btn doc-bar-btn" aria-label={`Add ${f.label.toLowerCase()}`} title={`${f.label}: finishes the shapes above it`} onClick={() => add(f.kind)}><Icon>{f.icon}</Icon></button>
        ))}
      </ToolbarControls>
      <ToolbarControls label="Tools">
        <button type="button" className="strip-btn doc-bar-btn" aria-label="Draw on a face" title="Draw a shape on a flat face of the part, to cut into it or add onto it (K)" aria-pressed={onFace} onClick={draw}><Icon><path d="M3 7l7-4 7 4v7l-7 4-7-4z" /><path d="M7 9.5l3 1.7 3-1.7M10 11.2v3" /></Icon></button>
        <button type="button" className="strip-btn doc-bar-btn" aria-label="Measure" title="Measure between two points on the part (M)" aria-pressed={measuring} onClick={() => { setMeasuring((x) => !x); setMarks([]); setOnFace(false); }}><Icon><path d="M3 14 14 3l3 3L6 17z" /><path d="M6 11l1.5 1.5M8.5 8.5 10 10M11 6l1.5 1.5" /></Icon></button>
      </ToolbarControls>
      {onAsk && <ToolbarControls label="Mobius">
        <button type="button" className="strip-btn bar-text-btn" title="Say what to make or change; Mobius changes the shapes" onClick={() => setAsking(true)}>With Mobius…</button>
      </ToolbarControls>}
      {/* Look: where the view looks from. */}
      <ToolbarControls label="Views" tab="look">
        {VIEW_BUTTONS.map((v) => <button key={v.id} type="button" className="strip-btn bar-text-btn" title={`${v.label} view (${v.key})`} onClick={() => fit(v.id)}>{v.label}</button>)}
        <button type="button" className="strip-btn bar-text-btn" title="Fit the part in the view (F)" onClick={() => fit()}>Fit</button>
      </ToolbarControls>
      {/* Make: what the part becomes outside CAD: a print, a drawing, a file. */}
      <ToolbarControls label="Check" tab="make">
        <button type="button" className="strip-btn bar-text-btn" title="What would go wrong printing it" onClick={() => setChecking(true)}>Check for printing…</button>
        <button type="button" className="strip-btn bar-text-btn" title="Whether the part holds what it has to carry" aria-pressed={!!stressing} disabled={!part.shapes.length} onClick={openStress}>Stress check</button>
        <button type="button" className="strip-btn bar-text-btn" title="The part from the front, top and side with its sizes, to print or save as DXF" aria-pressed={drawing} onClick={toggleDrawing}>Drawing</button>
        <button type="button" className="strip-btn bar-text-btn" title="Mill it out of a block, with G-code for the machine" aria-pressed={!!milling} disabled={!part.shapes.length} onClick={openMill}>Toolpaths</button>
      </ToolbarControls>
      <ToolbarControls label="Export" tab="make">
        <Menu label="Export" entries={menu.filter((m) => m.label.startsWith('Export'))} trigger={<button type="button" className="strip-btn bar-text-btn" title="Save the part for a printer or another app">Export ▾</button>} />
      </ToolbarControls>
      <AppMenu label="CAD" entries={menu} />
      </>}
      <SumsOf.Provider value={sums}>
      <div className="cad-body" data-one={one || undefined} data-desk={desk || undefined} data-machine={part.components?.length ? true : undefined}>
        {!one && <div className="cad-side">{shapes}</div>}
        <div className="cad-stage" ref={wrap} tabIndex={-1} data-gesture={gesture?.moved ? gesture.kind : undefined}>
          <canvas ref={canvas} className="cad-canvas" role="application" aria-label="3D view" onPointerDown={press} onContextMenu={(e) => e.preventDefault()} />
          {glFailed && <p className="cad-problem" role="alert">This computer could not draw in 3D here (WebGL is off), but the part can still be changed and exported.</p>}
          {clear.length > 0 && <div aria-hidden="true">
            <svg className="cad-dims cad-whole">{clear.map((d) => <g key={d.id}><path d={`M${d.a} L${d.b}`} /><circle cx={d.a[0]} cy={d.a[1]} r="3" /><circle cx={d.b[0]} cy={d.b[1]} r="3" /></g>)}</svg>
            {clear.map((d) => <span key={d.id} className="cad-dim cad-whole-size glass-over" data-run={d.id} style={{ left: d.at[0], top: d.at[1] }}>{Math.round(d.value * 100) / 100} mm</span>)}
          </div>}
          <div className="cad-status" aria-live="polite">
            {size ? <span aria-label="Size">{size.map((x) => Math.round(x * 100) / 100).join(' × ')} mm</span> : (!desk || steps > 0) && <span className="muted">{!mesh && !failure && part.shapes.length > 0 ? 'Building…' : 'Nothing yet'}</span>}
            {full && full.volume > 0 && <span aria-label="Volume">{(full.volume / 1000).toFixed(2)} cm³</span>}
            {stressing?.pick && <span className="cad-measure" role="status">{stressing.pick === 'held' ? 'Click the faces it is held at' : 'Click the faces that are pushed or pulled'}</span>}
            {onFace && <span className="cad-measure" role="status">Click a flat face of the part to draw on it</span>}
            {measuring && <span className="cad-measure" aria-label="Measured">{marks.length < 2 ? (marks.length ? 'Now click a second point' : 'Click two points on the part') : (() => {
              const [a, b] = marks as [Vec3, Vec3];
              const r = (x: number) => Math.round(x * 100) / 100;
              return `${r(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]))} mm · x ${r(Math.abs(b[0] - a[0]))} · y ${r(Math.abs(b[1] - a[1]))} · z ${r(Math.abs(b[2] - a[2]))}`;
            })()}</span>}
            {rolled !== null && <span className="cad-rolled" title="New shapes go in here. Only the view is rolled back: export and Mobius have the whole part">Built up to {rolled} of {part.shapes.length}</span>}
            {failure && <span className="cad-bad" role="alert">{failure}</span>}
            {problems.map((p) => <span key={p.id} className="cad-bad">{part.shapes.find((s) => s.id === p.id)?.name ?? p.id}: {p.problem}</span>)}
          </div>
          {stressing && stressSetup && <StressMarks setup={stressSetup} cam={cam} w={stage.w} h={stage.h} size={size} mesh={mesh} answer={answer} times={bend ? bends : 0} />}
          {!sheet && dims.length > 0 && sel && <>
            <svg className="cad-dims" aria-hidden="true">{dims.map((d) => <path key={d.id} d={`M${d.a} L${d.b} M${d.from} L${d.a} M${d.to} L${d.b}`} />)}</svg>
            {dims.map((d) => (
              <div key={d.id} className="cad-dim glass-over" data-run={d.id} data-held={held?.pull.dim === d.id || undefined} style={{ left: d.at[0], top: d.at[1] }} onFocus={() => setTyping(d.id)} onBlur={() => setTyping(null)}>
                <NumberField label={`${d.label} on the part`} short={d.mark ?? ''} value={d.value} min={0.01} max={1000} sum={d.sum} onChange={(v) => edit(sel.id, (x) => d.set(x, v))} />
                <span aria-hidden="true">mm</span>
              </div>
            ))}
          </>}
          {!sheet && pulls.length > 0 && sel && <>
            <svg className="cad-dims cad-pull-lines" aria-hidden="true">{pulls.map((p) => <path key={p.id} d={`M${p.from} L${[p.x, p.y]}`} />)}</svg>
            {pulls.map((p) => (
              <button key={p.id} type="button" role="slider" className="cad-pull" data-held={held?.pull.id === p.id || undefined} style={{ left: p.x, top: p.y, '--turn': `${p.turn}deg` } as CSSProperties}
                aria-label={`Pull the ${p.label}`} aria-valuenow={p.value} aria-valuemin={0.1} aria-valuemax={1000} aria-valuetext={`${mm(p.value)}`} title={held ? undefined : `Pull the ${p.label} (Alt for tenths)`}
                onPointerDown={(e) => hold(e, p)} onKeyDown={(e) => nudge(e, p)} />
            ))}
            {held?.level && pulls[0] && <span className="cad-level" role="status" style={{ left: pulls[0].x, top: pulls[0].y }}>Level with {held.level}</span>}
          </>}
          {(sheet || paper.busy) && <DrawingStage drawing={paper} onRest={() => { setSelected(null); setComp(null); }} />}
          {!sheet && !paper.busy && <div className="cad-foot">
            {one && !desk && <div className="cad-views glass-over" role="group" aria-label="Views">
              {VIEW_BUTTONS.map((v) => <button key={v.id} type="button" aria-pressed={cam.yaw === VIEWS[v.id].yaw && cam.pitch === VIEWS[v.id].pitch} title={`${v.label} view (${v.key})`} onClick={() => fit(v.id)}>{v.label}</button>)}
              <button type="button" className="cad-fit" title="Fit the part in the view (F)" onClick={() => fit()}>Fit</button>
            </div>}
            {job && <MillStrip job={job} minute={minute} done={doneMoves} playing={cutting} paths={paths} onMinute={(m) => { setCutting(false); setMinute(m); }} onPaths={setPaths} onPlay={() => { if (!cutting && minute >= job.minutes) setMinute(0); setCutting(!cutting); }} />}
            {!stressing && !milling && (size || part.section) && (!desk || doing === 'check' || !!part.section || !!part.components?.length) && <MachineStrip section={part.section} box={full ?? NO_BOX} onSection={(next) => change((p) => { if (next) p.section = next; else delete p.section; })}
              {...((mesh?.components?.filter((c) => c.count).length ?? 0) > 1 ? { apart } : {})} onApart={setApart} onTake={take}
              {...(part.components?.some((c) => c.runs) ? { running } : {})} onRun={() => setRunning((x) => !x)} />}
          </div>}
        </div>
      </div>
      </SumsOf.Provider>
      <input ref={picker} type="file" accept=".step,.stp,.stl,.3mf,.dxf,model/step,model/stl,model/3mf,image/vnd.dxf" hidden aria-label="STEP, STL, 3MF or DXF file to bring in" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void bringIn(f); }} />
      {note && <div className="cad-note ui-undo" role="status"><span className="ui-undo-text">{note}</span></div>}
      <PanelTab id="inspector" name={panelName} shown {...(desk ? { beside: strip ? null : panelName } : {})} onSay={onAsk && desk && !stressing && !milling ? (words) => onAsk(withSteps(words, modelPrompt(words, part, sel, full))) : undefined}>
        <SumsOf.Provider value={sums}><Sliding.Provider value={desk ? onMoving : null}>
        {stressing && stressSetup ? <StressPanel part={part} setup={stressSetup} edit={editStress} onCheckOther={(of) => { following.current = true; setStressing({ pick: part.stress?.of === of ? null : 'held', of }); }}
          pick={stressing.pick} onPick={(pick) => setStressing({ ...stressing, pick })} answer={answer} busy={stressBusy} failed={stressed?.text === stressText ? stressed?.failed ?? null : null} onCheck={() => void checkStress()}
          bend={bend} times={bends} onBend={setBend} onDone={openStress} />
          : milling && millSetup ? <MillPanel part={part} setup={millSetup} edit={editMill} onCutOther={(of) => { following.current = true; setMilling({ of }); }} job={job} busy={millBusy}
            failed={milled?.text === millText ? milled?.failed ?? null : null} onWork={() => void workOut()} onSave={() => void saveGcode()} onDone={openMill} />
          : own && !desk ? own
          : drawing && !own ? <><DrawingPanel drawing={paper} path={path} tolerances={part.drawing} onCopy={copyView} say={setNote}
            onTolerances={({ sizes, general, surface }) => change((p) => { p.drawing = { ...(sizes && Object.keys(sizes).length ? { sizes } : {}), ...(general ? { general } : {}), ...(surface ? { surface } : {}) }; if (!Object.keys(p.drawing).length) delete p.drawing; })} />
            {/* A step can be chosen beside the sheet too; its sizes then stand here and the sheet follows. */}
            {desk && <details className="cad-copies cad-beside-sheet"><summary>How it’s made</summary>{shapes}</details>}</>
          : desk ? <CadMade part={part} itself={checksItself(part, full)} ready={ready} onPrint={() => setChecking(true)} onAsk={onAsk && (() => setAsking(true))}>{shapes}</CadMade>
          : <PartInspector part={part} mesh={full} size={size} colour={colour} onColour={(c) => change((p) => { if (p.shapes[0]) p.shapes[0].colour = c; })} onExport={(k) => void exportAs(k)} />}
        </Sliding.Provider></SumsOf.Provider>
      </PanelTab>
      {checking && <PrintDialog onOpenChange={setChecking} part={part} path={path} mesh={full} {...(desk ? { onSave: () => void exportAs('3mf') } : {})} />}
      {listing && <PartsDialog onOpenChange={setListing} part={part} path={path} title={cad.page.title} onSheet={onSheet} onChoose={(id) => { setListing(false); setSelected(null); setComp(id); }} onCopied={() => setNote('Copied the parts list.')} />}
      {onAsk && <AskDialog open={asking} onOpenChange={setAsking} chosen={sel?.name ?? null} onAsk={(words) => { setAsking(false); onAsk(withSteps(words, modelPrompt(words, part, sel, full))); }} />}
      {(() => {
        const s = part.shapes.find((x) => x.id === outlining);
        return s && (s.kind === 'prism' || s.kind === 'turned') ? (
          <OutlineDialog open onOpenChange={(o) => { if (!o) setOutlining(null); }} kind={s.kind} points={s.points ?? []} guide={faceGuides[s.id]} values={paramValues} constraints={s.constraints} bulges={s.bulges} onDone={(pts, rules, bows) => edit(s.id, (x) => { x.points = pts; if (rules.length) x.constraints = rules; else delete x.constraints; if (bows.some(Boolean)) x.bulges = bows; else delete x.bulges; })} />
        ) : null;
      })()}
    </section>
    </PanelLayout>
  );
}

/** Where a part is held and pushed, over the view: a dot and a word, an arrow and its newtons; and the most stressed place once it is worked out. */
function StressMarks({ setup, cam, w, h, size, mesh, answer, times }: { setup: StressSetup; cam: Camera; w: number; h: number; size: Vec3 | null; mesh: PartMesh | null; answer: StressAnswer | null; times: number }) {
  if (w < 1 || h < 1) return null;
  const m = viewProj(cam, w / h), long = 0.22 * Math.max(...(size ?? [40, 40, 40]));
  const at = (p: Vec3) => onScreen(m, w, h, p);
  /** Where a place has moved to in the answer: by the corner nearest it. */
  const moved = (p: Vec3): Vec3 => {
    if (!answer || !times) return p;
    let best = Infinity, near = 0;
    for (let i = 0; i < answer.positions.length; i += 3) { const d = Math.hypot(answer.positions[i]! - p[0], answer.positions[i + 1]! - p[1], answer.positions[i + 2]! - p[2]); if (d < best) { best = d; near = i; } }
    return p.map((v, k) => v + answer.moved[near + k]! * times) as Vec3;
  };
  const arrows = setup.loads.flatMap((p) => {
    const f = p.force ?? [0, 0, 0], l = Math.hypot(...f);
    if (!l) return [];
    // A push ends on the face, a pull starts from it.
    const on = moved(p.at), pulls = f[0] * p.way[0] + f[1] * p.way[1] + f[2] * p.way[2] > 0, k = (pulls ? long : -long) / l;
    const other = at(on.map((v, i) => v + f[i]! * k) as Vec3), here = at(on);
    return here && other ? [{ from: pulls ? here : other, to: pulls ? other : here, label: other, says: `${three(pushOf(p).newtons)} N` }] : [];
  });
  const held = setup.held.flatMap((p) => { const dot = at(p.at); return dot ? [dot] : []; });
  const worst = answer && at(moved(answer.mostAt));
  // Behind something, as seen from here: said, as the color under the mark is then another place's.
  const eye = eyeOf(cam), way = answer && (answer.mostAt.map((v, i) => v - eye[i]!) as Vec3), front = mesh && way && hitMesh(mesh, eye, way);
  const behind = !!front && Math.hypot(...front.map((v, i) => v - answer!.mostAt[i]!)) > long * 0.1;
  return <>
    <svg className="cad-dims cad-stress-marks" aria-hidden="true">
      <defs><marker id="cad-push" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" /></marker></defs>
      {arrows.map((a, i) => <path key={i} d={`M${a.from} L${a.to}`} markerEnd="url(#cad-push)" />)}
      {held.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="5" />)}
      {worst && <circle className="cad-stress-worst" data-behind={behind || undefined} cx={worst[0]} cy={worst[1]} r="7" />}
    </svg>
    {arrows.map((a, i) => <span key={i} className="cad-stress-mark glass-over" style={{ left: a.label[0], top: a.label[1] - 14 }}>{a.says}</span>)}
    {!answer && held.map((p, i) => <span key={i} className="cad-stress-mark glass-over" style={{ left: p[0], top: p[1] - 20 }}>Held</span>)}
    {answer && worst && <span className="cad-stress-mark glass-over" style={{ left: worst[0], top: worst[1] - 22 }}>{three(answer.most)} MPa{behind && ', behind here'}</span>}
  </>;
}

/** The shape being inspected, for fields whose size can be a sum of parameters. */
const SumsOf = createContext<{ values: Record<string, number>; exprs?: Record<string, string>; setSum: (key: ExprKey, expr: string | null, value: number) => void } | null>(null);

/** In How it's made a step's sizes have sliders: this is told as one is pulled and let go. */
const Sliding = createContext<((on: boolean) => void) | null>(null);
/** Set round the sizes that get one: a step's own, not its place or its copies. */
const Slides = createContext(false);

/**
 * A size. A field with `sum` also takes a sum of parameters (`wall * 2`, `=width / 2`): the number it comes to is kept,
 * and the sum beside it, so the size follows the parameters. Up and Down step it.
 */
function NumberField({ label, short, value, onChange, step = 1, min, max, sum }: { label: string; short?: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; sum?: ExprKey }) {
  const sums = useContext(SumsOf);
  const expr = sum ? sums?.exprs?.[sum] : undefined;
  const [text, setText] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const shown = Math.round(value * 1000) / 1000;
  const onMoving = useContext(Sliding), sliding = useContext(Slides) && !!onMoving, slides = sliding && !expr;
  const take = (t: string) => {
    setText(t);
    if (isPlainNumber(t)) {
      setWrong(null);
      const v = clamp(Number(t));
      if (sum && expr && sums) sums.setSum(sum, null, v); else onChange(v);
      return;
    }
    if (!sum || !sums) { setWrong('a number'); return; }
    try {
      const v = evaluate(t, sums.values);
      if (v !== clamp(v)) { setWrong(`it comes to ${Math.round(v * 1000) / 1000}, out of range`); return; }
      setWrong(null);
      sums.setSum(sum, t.trim().replace(/^=\s*/, ''), v);
    } catch (e) { setWrong((e as Error).message); }
  };
  const field = (
    <label className="cad-field" data-sum={expr ? true : undefined}>
      <span aria-hidden={short ? true : undefined}>{short ?? label}</span>
      <input type="text" inputMode="decimal" aria-label={label} value={text ?? (expr ?? String(shown))} aria-invalid={wrong ? true : undefined} title={wrong ? `This sum does not work: ${wrong}` : expr ? `${expr} = ${shown}` : undefined}
        onFocus={() => setText(expr ?? String(shown))} onBlur={() => { setText(null); setWrong(null); }}
        onKeyDown={(e) => { if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !expr) { e.preventDefault(); const v = clamp(Math.round((value + (e.key === 'ArrowUp' ? step : -step)) * 1000) / 1000); setText(String(v)); onChange(v); } }}
        onChange={(e) => take(e.target.value)} />
      {expr && <span className="cad-sum-value muted" aria-label={`${label} comes to`}>= {shown}</span>}
    </label>
  );
  // The field keeps its place whether or not there is a slider: a sum typed over with a number gets one while it is typed.
  return sliding ? <div className="cad-sliding">{field}{slides && onMoving && <SizeSlider label={label} value={value} min={min ?? 0} {...(max === undefined ? {} : { max })} onMoving={onMoving} onChange={onChange} />}</div> : field;
}
/** What a step has beyond its sizes: folded away in How it's made, and as it always was elsewhere. */
function Rest({ compact, label = 'Name, place and copies', children }: { compact: boolean | undefined; label?: string; children: ReactNode }) {
  return compact ? <details className="cad-copies cad-rest"><summary>{label}<svg viewBox="0 0 12 12" aria-hidden="true"><path d="m4.500 3 3 3-3 3" /></svg></summary><div className="cad-rest-all">{children}</div></details> : <>{children}</>;
}
function Triple({ legend, unit, value, onChange, min, names = ['X', 'Y', 'Z'], sums, lines }: { /** Each on a line of its own, its name before it. */ lines?: boolean; legend: string; unit: string; value: Vec3; onChange: (v: Vec3) => void; min?: number; names?: [string, string, string]; sums?: 'size' | 'at' | 'turn' }) {
  return (
    <fieldset className={lines ? 'cad-lines' : 'cad-triple'}>
      <legend>{legend} <span className="muted">{unit}</span></legend>
      {[0, 1, 2].map((i) => <NumberField key={i} label={lines ? names[i]! : `${legend} ${names[i]}`} short={names[i]} value={value[i]!} min={min} max={sums === 'turn' ? 3600 : 1000} sum={sums ? (`${sums}.${i}` as ExprKey) : undefined} onChange={(v) => { const n = [...value] as Vec3; n[i] = v; onChange(n); }} />)}
    </fieldset>
  );
}

/** What is chosen: its name, and in a few words what it does. */
function ShapeTitle({ shape: s, edit, says }: { shape: Shape; edit: (fn: (s: Shape) => void) => void; says: string }) {
  return (
    <div className="cad-title">
      <input type="text" className="cad-name" aria-label="Shape name" value={s.name} maxLength={80} onChange={(e) => edit((x) => { x.name = e.target.value.slice(0, 80) || kindName(x); })} />
      <p className="muted">{says}</p>
    </div>
  );
}
function ShapeInspector({ shape: s, compact, edit, onOutline, onDuplicate, onDelete }: { shape: Shape; /** Under its row in How it's made. */ compact?: boolean; edit: (fn: (s: Shape) => void) => void; onOutline: () => void; onDuplicate: () => void; onDelete: () => void }) {
  const topRadius = <NumberField label="Top radius" value={s.r2 ?? s.r ?? 10} min={0} max={1000} sum="r2" onChange={(v) => edit((x) => { if (v === x.r) delete x.r2; else x.r2 = v; })} />;
  const rounding = <>
        {(s.kind === 'box' || s.kind === 'cylinder') && <NumberField label="Round the edges" value={s.round ?? 0} min={0} max={500} step={0.5} sum="round" onChange={(v) => edit((x) => { if (v > 0) x.round = v; else { delete x.round; delete x.edges; } })} />}
        {s.kind === 'box' && !!s.round && <Segmented<'all' | 'upright'> label="Which edges" wide value={s.edges === 'upright' ? 'upright' : 'all'} onChange={(w) => edit((x) => { if (w === 'all') delete x.edges; else x.edges = w; })}
          choices={[{ value: 'all', label: 'All' }, { value: 'upright', label: 'Upright' }]} />}
  </>;
  const about = <>
      <ShapeTitle shape={s} edit={edit} says={s.op === 'add' ? 'Joins the shapes before it' : s.op === 'cut' ? 'Cuts into the shapes before it' : 'Keeps only where it overlaps the shapes before it'} />
      <Segmented<ShapeOp> label="What it does" wide value={s.op} onChange={(op) => edit((x) => { x.op = op; })}
        choices={[{ value: 'add', label: 'Add' }, { value: 'cut', label: 'Cut' }, { value: 'keep', label: 'Keep' }]} />
  </>;
  return (
    <div className="cad-inspector" aria-label={`About the ${kindName(s).toLowerCase()}`}>
      {!compact && about}
      <Slides.Provider value={!!compact}>
      <div className="cad-lines" role="group" aria-label="Size">
        <strong>Size <span className="muted">mm</span></strong>
        {s.kind === 'box' && (['Width', 'Depth', 'Height'] as const).map((name, i) => <NumberField key={name} label={name} value={(s.size ?? [20, 20, 20])[i]!} min={0.01} max={1000} sum={`size.${i}` as ExprKey} onChange={(v) => edit((x) => { const n = [...(x.size ?? [20, 20, 20])] as Vec3; n[i] = v; x.size = n; })} />)}
        {s.kind === 'cylinder' && (
          <>
            <NumberField label="Radius" value={s.r ?? 10} min={0.01} max={1000} sum="r" onChange={(v) => edit((x) => { x.r = v; })} />
            {!compact && topRadius}
            <NumberField label="Height" value={s.h ?? 20} min={0.01} max={1000} sum="h" onChange={(v) => edit((x) => { x.h = v; })} />
          </>
        )}
        {s.kind === 'step' && <p className="muted">{(s.size ?? [0, 0, 0]).map((x) => Math.round(x * 100) / 100).join(' × ')} mm, brought in from {decodeURIComponent((s.file ?? '').split('/').pop() ?? '')}</p>}
        {s.kind === 'mesh' && (
          <>
            <p className="muted">{(s.size ?? [0, 0, 0]).map((x) => Math.round(x * (s.scale ?? 1) * 100) / 100).join(' × ')} mm, brought in from {decodeURIComponent((s.file ?? '').split('/').pop() ?? '')}</p>
            <NumberField label="Scale (%)" value={(s.scale ?? 1) * 100} min={0.1} max={100000} step={5} onChange={(v) => edit((x) => { const k = v / 100; if (Math.abs(k - 1) < 1e-9) delete x.scale; else x.scale = k; })} />
          </>
        )}
        {s.kind === 'gear' && (
          <>
            <NumberField label="Teeth" value={s.teeth ?? 20} min={5} max={200} onChange={(v) => edit((x) => { x.teeth = Math.round(v); })} />
            <NumberField label="Module (tooth size)" value={s.m ?? 1} min={0.1} max={20} step={0.25} onChange={(v) => edit((x) => { x.m = v; })} />
            <NumberField label="Height" value={s.h ?? 10} min={0.01} max={1000} sum="h" onChange={(v) => edit((x) => { x.h = v; })} />
            <NumberField label="Slant (degrees)" value={s.slant ?? 0} min={-45} max={45} step={5} onChange={(v) => edit((x) => { if (v) x.slant = v; else { delete x.slant; delete x.double; } })} />
            {!!s.slant && <Switch label="Slanted both ways (herringbone)" checked={!!s.double} onChange={(on) => edit((x) => { if (on) x.double = true; else delete x.double; })} />}
            <Switch label="Teeth on the inside (a ring)" checked={!!s.inside} onChange={(on) => edit((x) => { if (on) x.inside = true; else delete x.inside; })} />
            <p className="muted">{Math.round((s.teeth ?? 20) * (s.m ?? 1) * 100) / 100} mm across where teeth meet. Two gears of the same module mesh when their middles are half their two sizes apart.</p>
          </>
        )}
        {s.kind === 'sphere' && <NumberField label="Radius" value={s.r ?? 10} min={0.01} max={1000} sum="r" onChange={(v) => edit((x) => { x.r = v; })} />}
        {s.kind === 'torus' && (
          <>
            <NumberField label="Radius" value={s.r ?? 15} min={0.01} max={1000} sum="r" onChange={(v) => edit((x) => { x.r = v; })} />
            <NumberField label="Thickness" value={2 * (s.tube ?? 4)} min={0.02} max={1000} onChange={(v) => edit((x) => { x.tube = v / 2; })} />
          </>
        )}
        {(s.kind === 'prism' || s.kind === 'turned') && (
          <div className="cad-row cad-outline-row">
            <span className="muted">{s.points?.length ?? 0} points{s.bulges?.some(Boolean) ? `, ${s.bulges.filter(Boolean).length} ${s.bulges.filter(Boolean).length === 1 ? 'arc' : 'arcs'}` : ''}{s.kind === 'prism' ? (s.down ? ', pulled down' : ', pulled up') : ', spun round the z axis'}</span>
            <Button onClick={onOutline}>{s.kind === 'prism' ? 'Edit outline…' : 'Edit side…'}</Button>
          </div>
        )}
        {s.kind === 'prism' && <NumberField label={s.down ? 'Depth' : 'Height'} value={s.h ?? 10} min={0.01} max={1000} sum="h" onChange={(v) => edit((x) => { x.h = v; })} />}
        {s.kind === 'prism' && <Switch label="Pull down (into the face it was drawn on)" checked={!!s.down} onChange={(on) => edit((x) => { if (on) x.down = true; else delete x.down; })} />}
        {!compact && rounding}
      </div>
      </Slides.Provider>
      <Rest compact={compact}>
      {compact && about}
      {compact && (s.kind === 'box' || s.kind === 'cylinder') && <div className="cad-lines" role="group" aria-label="Edges">{s.kind === 'cylinder' && topRadius}{rounding}</div>}
      <Triple lines legend="Place" unit="mm" names={['Left, right', 'Front, back', 'Up']} value={s.at} sums="at" onChange={(v) => edit((x) => { x.at = v; })} />
      <details className="cad-copies" open={!!s.turn || undefined}>
        <summary>Turn<span className="muted">{(s.turn ?? [0]).map((n) => `${Math.round(n * 10) / 10}°`).join(', ')}</span></summary>
        <Triple legend="Turn" unit="degrees" value={s.turn ?? [0, 0, 0]} sums="turn" onChange={(v) => edit((x) => { if (v.some((n) => n !== 0)) x.turn = v; else delete x.turn; })} />
      </details>
      <Copies shape={s} edit={edit} />
      <Switch label="Hidden (left out of the part)" checked={!!s.hidden} onChange={(h) => edit((x) => { if (h) x.hidden = true; else delete x.hidden; })} />
      <div className="cad-row">
        <Button kind="quiet" onClick={onDuplicate}>Duplicate</Button>
        <Button kind="quiet" onClick={onDelete}>Delete</Button>
      </div>
      </Rest>
    </div>
  );
}

/** Sizes no longer what their sum comes to (moved by dragging, nudged, typed as a number) keep the number and lose the sum. */
/** CAD's tabs: Model (shapes, finishes, tools), Look (views), Make (print check, drawing, export). */
const CAD_TABS = [{ id: 'home', label: 'Model', key: 'M' }, { id: 'look', label: 'Look', key: 'L' }, { id: 'make', label: 'Make', key: 'K' }] as const;
function CadTabs() {
  useToolbarTabs(CAD_TABS);
  return null;
}

function dropStaleSums(part: Part): void {
  const { values } = resolveParams(part.params ?? []);
  for (const s of part.shapes) {
    if (!s.exprs) continue;
    for (const [key, expr] of Object.entries(s.exprs)) {
      let v: number;
      try { v = evaluate(expr, values); } catch { continue; }
      if (Math.abs((fieldOf(s, key as ExprKey) ?? NaN) - v) > 1e-6 || Number.isNaN(fieldOf(s, key as ExprKey) ?? NaN)) delete s.exprs[key];
    }
    if (!Object.keys(s.exprs).length) delete s.exprs;
  }
  // A length or radius rule set to a plain number, or no longer what its sum comes to, keeps the number alone.
  for (const s of part.shapes) {
    for (const c of s.constraints ?? []) {
      if ((c.kind !== 'length' && c.kind !== 'radius') || !c.expr) continue;
      let v: number;
      try { v = evaluate(c.expr, values); } catch { continue; }
      if (Math.abs(c.value - Math.min(1000, v)) > 1e-6) delete c.expr;
    }
  }
}
/** A parameter renamed everywhere it is used: in other parameters and in every shape's sums. */
function renameParam(part: Part, from: string, to: string): void {
  const word = new RegExp(`(?<![\\w.])${from}(?![\\w])`, 'g');
  part.params = (part.params ?? []).map((p) => ({ name: p.name === from ? to : p.name, expr: p.expr.replace(word, to) }));
  for (const s of part.shapes) {
    if (s.exprs) for (const k of Object.keys(s.exprs)) s.exprs[k] = s.exprs[k]!.replace(word, to);
    for (const c of s.constraints ?? []) if ((c.kind === 'length' || c.kind === 'radius') && c.expr) c.expr = c.expr.replace(word, to);
  }
}

/** A finish's settings: how much, and which edges (or which side is left open). */
function FinishInspector({ shape: s, compact, edit, onDuplicate, onDelete }: { shape: Shape & { kind: FinishKind }; compact?: boolean; edit: (fn: (s: Shape) => void) => void; onDuplicate: () => void; onDelete: () => void }) {
  const title = <ShapeTitle shape={s} edit={edit} says={s.kind === 'shell' ? 'Hollows out the shapes before it, with one side open' : `${s.kind === 'fillet' ? 'Rounds' : 'Bevels'} the edges of the shapes before it`} />;
  return (
    <div className="cad-inspector" aria-label={`About the ${FINISH_OF[s.kind].label.toLowerCase()}`}>
      {!compact && title}
      <Slides.Provider value={!!compact}>
      <div className="cad-lines" role="group" aria-label="Size">
        <strong>Size <span className="muted">mm</span></strong>
      {s.kind === 'fillet' && <NumberField label="Radius" value={s.r ?? 1} min={0.01} max={500} step={0.5} sum="r" onChange={(v) => edit((x) => { x.r = v; })} />}
      {s.kind === 'chamfer' && <NumberField label="Bevel" value={s.d ?? 1} min={0.01} max={500} step={0.5} sum="d" onChange={(v) => edit((x) => { x.d = v; })} />}
      {s.kind === 'shell' && <NumberField label="Wall thickness" value={s.t ?? 2} min={0.01} max={500} step={0.5} sum="t" onChange={(v) => edit((x) => { x.t = v; })} />}
      </div>
      </Slides.Provider>
      {s.kind === 'shell'
        ? <Segmented<'top' | 'bottom'> label="Open at" wide value={s.open ?? 'top'} onChange={(o) => edit((x) => { if (o === 'top') delete x.open; else x.open = o; })}
            choices={[{ value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }]} />
        : <Segmented<EdgePick> label="Which edges" wide value={s.edges ?? 'all'} onChange={(w) => edit((x) => { if (w === 'all') delete x.edges; else x.edges = w; })}
            choices={[{ value: 'all', label: 'All' }, { value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }, { value: 'upright', label: 'Upright' }]} />}
      <Rest compact={compact} label="Name, hide and delete">
      {compact && title}
      <Switch label="Hidden (left out of the part)" checked={!!s.hidden} onChange={(h) => edit((x) => { if (h) x.hidden = true; else delete x.hidden; })} />
      <div className="cad-row">
        <Button kind="quiet" onClick={onDuplicate}>Duplicate</Button>
        <Button kind="quiet" onClick={onDelete}>Delete</Button>
      </div>
      </Rest>
    </div>
  );
}

/** CAD with Mobius: say what to make or change, and the shapes come back to keep or discard. */
function AskDialog({ open, onOpenChange, chosen, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; chosen: string | null; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="CAD with Mobius" description={chosen ? `Say what to make or change. Mobius starts from ${chosen}, the chosen shape.` : 'Say what to make or change, with sizes in millimeters. Mobius changes the shapes, and you keep or discard it.'}
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="cad-words">
        <span>What should it be?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="A phone stand 70 wide, leaning back 15°, with a slot for the cable" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="cad-ideas" role="group" aria-label="Ideas">
        {MODEL_IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}
      </div>
    </Dialog>
  );
}

/** Copies of a shape: in a row, round a circle, mirrored. Holes along a plate, bolts round a flange, both sides of a bracket. */
function Copies({ shape: s, edit }: { shape: Shape; edit: (fn: (s: Shape) => void) => void }) {
  const any = !!(s.repeat || s.around || s.mirror?.length);
  const mirrored = (axis: 'x' | 'y') => !!s.mirror?.includes(axis);
  const setMirror = (axis: 'x' | 'y', on: boolean) => edit((x) => {
    const next = (['x', 'y'] as const).filter((a) => (a === axis ? on : x.mirror?.includes(a)));
    if (next.length) x.mirror = next; else delete x.mirror;
  });
  return (
    <details className="cad-copies" open={any || undefined}>
      <summary>Copies<span className="muted">{any ? `${(s.repeat?.count ?? 1) * (s.around?.count ?? 1) * 2 ** (s.mirror?.length ?? 0)} in all` : 'None'}</span></summary>
      <div className="cad-group" role="group" aria-label="In a row">
        <strong>In a row</strong>
        <div className="cad-row">
          <NumberField label="How many in the row" short="How many" value={s.repeat?.count ?? 1} min={1} max={100} onChange={(v) => edit((x) => { const count = Math.round(v); if (count > 1) x.repeat = { count, step: x.repeat?.step ?? [10, 0, 0] }; else delete x.repeat; })} />
        </div>
        {s.repeat && <Triple legend="Each step" unit="mm" value={s.repeat.step} onChange={(step) => edit((x) => { if (x.repeat) x.repeat.step = step; })} />}
      </div>
      <div className="cad-group" role="group" aria-label="Round a circle">
        <strong>Round a circle <span className="muted">about the z axis</span></strong>
        <div className="cad-row">
          <NumberField label="How many round the circle" short="How many" value={s.around?.count ?? 1} min={1} max={100} onChange={(v) => edit((x) => { const count = Math.round(v); if (count > 1) x.around = { count, angle: x.around?.angle ?? 360 }; else delete x.around; })} />
          {s.around && <NumberField label="Over (degrees)" value={s.around.angle} min={-360} max={360} step={15} onChange={(v) => edit((x) => { if (x.around) x.around.angle = v; })} />}
        </div>
      </div>
      <div className="cad-group" role="group" aria-label="Mirror">
        <strong>Mirror</strong>
        <Switch label="Across left and right (x = 0)" checked={mirrored('x')} onChange={(on) => setMirror('x', on)} />
        <Switch label="Across front and back (y = 0)" checked={mirrored('y')} onChange={(on) => setMirror('y', on)} />
      </div>
    </details>
  );
}

function PartInspector({ part, mesh, size, colour, onColour, onExport }: { part: Part; mesh: PartMesh | null; size: Vec3 | null; colour: string; onColour: (c: string) => void; /** Left out in How it's made: Share and the part's name have it. */ onExport?: (k: 'stl' | '3mf' | 'obj' | 'step') => void }) {
  const cm3 = mesh ? mesh.volume / 1000 : 0;
  return (
    <div className="cad-inspector" aria-label="This part">
      <strong>This part</strong>
      <dl className="cad-facts">
        {part.components && <div><dt>Components</dt><dd>{part.components.length}</dd></div>}
        <div><dt>Shapes</dt><dd>{part.shapes.length}</dd></div>
        {!onExport && cm3 > 0 && <div><dt>Volume</dt><dd>{cm3.toFixed(2)} cm³</dd></div>}
        {part.components && mesh?.components ? <div><dt>Weight</dt><dd title="Each component in what it looks to be made of">about {assemblyWeight(part, mesh)}</dd></div> : onExport && <div><dt>In PLA</dt><dd title="Solid, at 1.24 g a cubic centimetre; printed with infill it weighs less">{cm3 ? `about ${Math.round(cm3 * PLA * 10) / 10} g` : '–'}</dd></div>}
        {mesh && <div><dt>Triangles</dt><dd>{(mesh.triangles.length / 3).toLocaleString()}</dd></div>}
      </dl>
      {part.shapes.length > 0 && !part.components && <label className="cad-field cad-colour"><span>Color</span><input type="color" aria-label="Color" value={colour} onChange={(e) => onColour(e.target.value)} /></label>}
      {onExport && <div className="cad-group" role="group" aria-label="Export">
        <strong title="Saved with the part’s files">Export</strong>
        <div className="cad-row">
          <Button onClick={() => onExport('stl')}>STL</Button>
          <Button onClick={() => onExport('3mf')}>3MF</Button>
          <Button onClick={() => onExport('obj')}>OBJ</Button>
          <Button onClick={() => onExport('step')}>STEP</Button>
        </div>
      </div>}
    </div>
  );
}
