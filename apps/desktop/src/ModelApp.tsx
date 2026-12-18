import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { onCommand } from './commands';
import { NotesSidebar, newItemIn, type SidebarWords } from './NotesSidebar';
import { EmptyState } from './EmptyState';
import { useUndo } from './useUndo';
import type { NotesState } from './useNotes';
import { AppMenu, Button, Dialog, Menu, PanelTab, Segmented, Switch, TextField, ToolbarControls, ToolbarUndoFrom, useToolbarTabs, type MenuEntry } from './ui';
import {
  MAX_SHAPES, MODEL_IDEAS, OP_NAMES, PART_COLOUR, PRINTERS, copyBoxes, hitMesh, isFinish, kindName, modelPrompt, newShape, printChecks, parsePart, partColour, pickShape, readMesh, writePart,
  type EdgePick, type FinishKind, type Part, type PartMesh, type Shape, type ShapeKind, type ShapeOp, type Vec3,
} from './cad-format';
import { OutlineDialog } from './ModelOutline';
import { faceAt, hitTriangle, sketchOn } from './cad-face';
import { readDxf, shapesFromDxf, skippedWords } from './cad-dxf';
import { DrawingDialog } from './CadDrawing';
import { CadTimeline } from './CadTimeline';
import { applyExprs, evaluate, fieldOf, freshName, goodName, isPlainNumber, namesIn, resolveParams, setField, type ExprKey, type Param } from './cad-params';
import { PartView, VIEWS, framing, rayAt, type Camera, type ViewName } from './cad-view';
import './model-app.css';

export const MODEL_WORDS: SidebarWords = {
  app: 'CAD', group: 'folder', groups: 'Folders', item: 'part', items: 'parts', defaultGroup: 'Parts',
  about: 'Parts are kept as JSON files in your workspace: the shapes that add, cut and keep, in millimetres, so Mobius can read and change them too.',
};

export function ModelSidebar(props: { cad: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('./SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { cad, ...rest } = props;
  return <NotesSidebar notes={cad} words={MODEL_WORDS} {...rest} />;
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
];
/** The finishes, for the toolbar: what they do to the shapes above them. */
const FINISH_ADDS: { kind: FinishKind; label: string; says: string; mark: string; icon: ReactNode }[] = [
  { kind: 'fillet', label: 'Round edges', says: 'rounds', mark: '◜', icon: <><path d="M4 16V9a5 5 0 0 1 5-5h7" /><path d="M4 16h12V4" strokeDasharray="1.5 2" /></> },
  { kind: 'chamfer', label: 'Bevel edges', says: 'bevels', mark: '◸', icon: <><path d="M4 16V8l4-4h8" /><path d="M4 16h12V4" strokeDasharray="1.5 2" /></> },
  { kind: 'shell', label: 'Hollow', says: 'hollows', mark: '▭', icon: <><path d="M3 6v10h14V6" /><path d="M6 6v7h8V6" /></> },
];
const FINISH_OF = Object.fromEntries(FINISH_ADDS.map((f) => [f.kind, f])) as Record<FinishKind, (typeof FINISH_ADDS)[number]>;
const VIEW_BUTTONS: { id: ViewName; label: string; key: string }[] = [
  { id: '3d', label: '3D', key: '0' }, { id: 'front', label: 'Front', key: '1' }, { id: 'right', label: 'Right', key: '3' }, { id: 'top', label: 'Top', key: '7' },
];
const OP_MARK: Record<ShapeOp, string> = { add: '+', cut: '−', keep: '∩' };
const OP_SAYS: Record<ShapeOp, string> = { add: 'adds', cut: 'cuts', keep: 'keeps' };
/** PLA, the plastic most printers use, in grams a cubic centimetre. */
const PLA = 1.24;

type Gesture =
  | { kind: 'orbit' | 'pan'; x0: number; y0: number; cam: Camera; moved: boolean }
  | { kind: 'move'; id: string; x0: number; y0: number; z: number; from: Vec3; start: Vec3; delta: Vec3; moved: boolean };

export function ModelView({ cad, onAsk }: { cad: NotesState; onAsk?: (prompt: string) => void }) {
  const path = cad.page?.path ?? null;
  const parsed = useMemo(() => (cad.page ? parsePart(cad.text) : null), [cad.page, cad.text]);
  const part = parsed && 'part' in parsed ? parsed.part : null;
  const [selected, setSelected] = useState<string | null>(null);
  const [mesh, setMesh] = useState<PartMesh | null>(null);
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
  const [drawing, setDrawing] = useState(false);
  const [asking, setAsking] = useState(false);
  /** The timeline's marker: how many shapes are built (null: all of them). New shapes go in at it. */
  const [rollAt, setRollAt] = useState<number | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const view = useRef<PartView | null>(null);
  /** Until the person turns, moves or zooms the view, it keeps the whole part in sight as it grows. */
  const following = useRef(true);
  useEffect(() => { setSelected(null); setMesh(null); setFailure(null); setMarks([]); setMeasuring(false); setOnFace(false); setFaceGuides({}); setRollAt(null); following.current = true; }, [path]);
  useEffect(() => { if (!note) return undefined; const t = window.setTimeout(() => setNote(null), 4000); return () => window.clearTimeout(t); }, [note]);

  const history = useUndo('cad', path, cad.text, cad.edit);
  const change = useCallback((fn: (p: Part) => void) => {
    if (!part) return;
    const next = structuredClone(part);
    fn(next);
    dropStaleSums(next);
    const text = writePart(next);
    history.record(cad.text, text);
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

  // What is drawn: the part as saved, or as it is while a shape is dragged.
  // Rolled back on the timeline, only the shapes before the marker are built.
  const rolled = part && rollAt !== null && rollAt < part.shapes.length ? rollAt : null;
  const shown = useMemo(() => {
    const upTo = (p: NonNullable<typeof part>) => (rolled === null ? p : { ...p, shapes: p.shapes.slice(0, rolled) });
    if (!part || gesture?.kind !== 'move' || !gesture.moved) return part && upTo(part);
    const next = structuredClone(part);
    const s = next.shapes.find((x) => x.id === gesture.id);
    if (s) s.at = [gesture.start[0] + gesture.delta[0], gesture.start[1] + gesture.delta[1], gesture.start[2]];
    return upTo(next);
  }, [part, gesture, rolled]);
  /** Puts new shapes in at the timeline's marker (at the end when it is there), the marker moving on past them. */
  const put = (p: NonNullable<typeof part>, ...made: Shape[]) => {
    const at = rolled === null ? p.shapes.length : Math.min(rolled, p.shapes.length);
    p.shapes.splice(at, 0, ...made);
    if (rolled !== null) setRollAt(at + made.length);
  };
  const shownText = useMemo(() => (shown ? writePart(shown) : null), [shown]);

  // The host builds the part; one build at a time, the newest text next.
  const building = useRef(false);
  const waiting = useRef<string | null>(null);
  useEffect(() => {
    const api = window.mobius.cad;
    if (!shownText || !api?.mesh) return;
    const run = async (text: string) => {
      building.current = true;
      try {
        const got = await api.mesh(text, pathNow.current ?? undefined);
        if (isNotesFailure(got)) { setFailure(got.message); }
        else { setFailure(null); setMesh(readMesh(got)); }
      } catch (e) { setFailure(e instanceof Error ? e.message : 'The part could not be built.'); }
      building.current = false;
      const next = waiting.current;
      waiting.current = null;
      if (next !== null) void run(next);
    };
    if (building.current) waiting.current = shownText;
    else void run(shownText);
  }, [shownText]);

  // The view: made once per canvas, drawn whenever what it shows changes.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    try { view.current = new PartView(el); } catch { setGlFailed(true); return undefined; }
    return () => { view.current?.dispose(); view.current = null; };
  }, [path]);
  const fit = useCallback((name: ViewName | null = null, m: PartMesh | null = mesh) => {
    const el = canvas.current;
    const aspect = el && el.clientHeight ? el.clientWidth / el.clientHeight : 1.5;
    const dir = name ? VIEWS[name] : { yaw: cam.yaw, pitch: cam.pitch };
    const has = m && m.triangles.length > 0;
    following.current = true;
    setCam(framing(has ? m.min : [-20, -20, 0], has ? m.max : [20, 20, 20], dir, aspect));
  }, [mesh, cam.yaw, cam.pitch]);
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.setMesh(mesh);
    if (mesh && following.current && !gestureNow.current) fit(null, mesh);
  }, [mesh]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosenShape = shown?.shapes.find((s) => s.id === selected) ?? null;
  const colour = part ? partColour(part) : PART_COLOUR;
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
    v.chosen = chosenShape && !chosenShape.hidden && !isFinish(chosenShape) && !measuring ? copyBoxes(chosenShape) : null;
    v.marks = marks;
    const raf = requestAnimationFrame(() => v.draw(cam));
    return () => cancelAnimationFrame(raf);
  }, [cam, mesh, chosenShape, colour, marks, measuring]);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(() => view.current?.draw(camNow.current));
    watch.observe(el);
    return () => watch.disconnect();
  }, [path]);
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

  const press = (e: ReactPointerEvent) => {
    if (!part) return;
    wrap.current?.focus({ preventScroll: true });
    e.preventDefault();
    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.shiftKey)) { setGesture({ kind: 'pan', x0: e.clientX, y0: e.clientY, cam, moved: false }); return; }
    if (e.button !== 0) return;
    const { o, d } = rayFor(e.clientX, e.clientY);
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
      if (g?.kind === 'move' && g.moved && (g.delta[0] || g.delta[1])) {
        change((p) => { const s = p.shapes.find((x) => x.id === g.id); if (s) s.at = [g.start[0] + g.delta[0], g.start[1] + g.delta[1], g.start[2]]; });
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    // Started once per gesture; its moves are read from the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gesture?.kind, change]);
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
    const onTop = mesh && mesh.triangles.length ? ([Math.round((mesh.min[0] + mesh.max[0]) / 2), Math.round((mesh.min[1] + mesh.max[1]) / 2), Math.round(mesh.max[2] * 100) / 100] as Vec3) : ([0, 0, 0] as Vec3);
    let id = '';
    change((p) => { const s = newShape(p, kind, onTop); if (!p.shapes.length && !s.colour) s.colour = PART_COLOUR; put(p, s); id = s.id; });
    setSelected(id);
    if (kind === 'prism' || kind === 'turned') setOutlining(id);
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
  const shift = (id: string, by: -1 | 1) => change((p) => { const i = p.shapes.findIndex((s) => s.id === id); const j = i + by; if (i < 0 || j < 0 || j >= p.shapes.length) return; p.shapes.splice(j, 0, ...p.shapes.splice(i, 1)); });
  /** An STL or 3MF file from this computer, kept in the part's files and added as a shape standing on what is there. */
  const bringIn = async (file: File) => {
    if (/\.dxf$/i.test(file.name)) { await bringInDrawing(file); return; }
    const api = window.mobius.cad;
    if (!api?.attach || !path || !part) return;
    if (file.size > 64 * 1024 * 1024) { setNote('That file is too big: 64 MB at most.'); return; }
    const url = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); }).catch(() => '');
    if (!url) return;
    const got = await api.attach(path, file.name || 'Mesh.stl', url.slice(url.indexOf(',') + 1));
    if (isNotesFailure(got)) { setNote(got.message); return; }
    // Built alone first, to learn its size and whether it is a closed solid.
    const alone = await api.mesh(writePart({ version: 1, shapes: [{ id: 'm', name: 'Mesh', kind: 'mesh', file: got.ref, at: [0, 0, 0], op: 'add' }] }), path);
    if (isNotesFailure(alone)) { setNote(alone.message); return; }
    if (alone.problems?.length) { setNote(`${file.name}: ${alone.problems[0]!.problem}`); return; }
    const size = [0, 1, 2].map((i) => Math.round(((alone.max[i] ?? 0) - (alone.min[i] ?? 0)) * 1000) / 1000) as Vec3;
    const onTop = mesh && mesh.triangles.length ? ([Math.round((mesh.min[0] + mesh.max[0]) / 2), Math.round((mesh.min[1] + mesh.max[1]) / 2), Math.round(mesh.max[2] * 100) / 100] as Vec3) : ([0, 0, 0] as Vec3);
    let id = '';
    change((p) => {
      const s = newShape(p, 'mesh', onTop);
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
    const onTop: Vec3 = mesh && mesh.triangles.length ? [Math.round((mesh.min[0] + mesh.max[0]) / 2), Math.round((mesh.min[1] + mesh.max[1]) / 2), Math.round(mesh.max[2] * 100) / 100] : [0, 0, 0];
    const { shapes, dropped } = shapesFromDxf(drawing, part, name, 10, onTop[2]);
    const left = [skippedWords(drawing.skipped), drawing.open ? `${drawing.open} open ${drawing.open === 1 ? 'line' : 'lines'}` : '', dropped ? `${dropped} with too many arcs` : ''].filter(Boolean).join(', ');
    if (!shapes.length) { setNote(`${file.name} has no closed outlines to make a shape from${left ? ` (left out: ${left})` : ''}.`); return; }
    if (part.shapes.length + shapes.length > MAX_SHAPES) { setNote(`${file.name} has ${shapes.length} outlines: too many for this part (${MAX_SHAPES} shapes at most).`); return; }
    change((p) => {
      const placed = shapes.map((s): Shape => ({ ...structuredClone(s), at: [s.at[0] + onTop[0], s.at[1] + onTop[1], s.at[2]] }));
      if (!p.shapes.length && placed[0]?.op === 'add') placed[0].colour = PART_COLOUR;
      put(p, ...placed);
    });
    setSelected(shapes[0]!.id);
    const holes = shapes.filter((s) => s.op === 'cut').length;
    const solids = shapes.length - holes;
    setNote(`Brought in ${solids} ${solids === 1 ? 'outline' : 'outlines'}${holes ? ` and ${holes} ${holes === 1 ? 'hole' : 'holes'}` : ''} from ${file.name} (${drawing.unit}), 10 mm thick.${left ? ` Left out: ${left}.` : ''}`);
  };
  /** The view as it is now, saved as a PNG with the part's files: for Docs, Slides or a message. */
  const savePicture = async () => {
    const api = window.mobius.cad;
    const el = canvas.current;
    if (!api?.attach || !path || !el || !cad.page) return;
    view.current?.draw(cam);
    const url = el.toDataURL('image/png');
    const got = await api.attach(path, `${cad.page.title}.png`, url.slice(url.indexOf(',') + 1));
    setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this part’s files.`);
  };
  const exportAs = async (kind: 'stl' | '3mf' | 'obj' | 'step') => {
    const api = window.mobius.cad;
    if (!api?.export || !path || !part) return;
    if (!part.shapes.some((s) => !s.hidden)) { setNote('Add a shape first: there is nothing to export yet.'); return; }
    const got = await api.export(path, kind, writePart(part));
    setNote(isNotesFailure(got) ? got.message : `Saved ${got.name} with this part’s files.`);
  };

  // Keys inside the view and the Inspector: Delete, Escape, arrows nudge (Shift: 10 mm), Page Up/Down raise and lower,
  // F fits, 0 1 3 7 turn to the 3D, front, right and top views, Ctrl+D duplicates, Ctrl+Z and Ctrl+Y undo and redo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest?.('.cad-view, .cad-inspector')) return;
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
      if (e.key === 'Escape' && onFace) { setOnFace(false); return; }
      if (e.key === 'Escape') { if (measuring || marks.length) { setMeasuring(false); setMarks([]); } else setSelected(null); return; }
      if (k === 'm') { e.preventDefault(); setMeasuring((x) => !x); setMarks([]); setOnFace(false); return; }
      if (k === 'k') { e.preventDefault(); setOnFace((x) => !x); setMeasuring(false); return; }
      if (k === 'f') { e.preventDefault(); fit(); return; }
      const byKey = VIEW_BUTTONS.find((v) => v.key === e.key);
      if (byKey) { e.preventDefault(); fit(byKey.id); return; }
      if (!selected) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(selected); return; }
      const step = e.shiftKey ? 10 : 1;
      const d = ({ ArrowLeft: [-step, 0, 0], ArrowRight: [step, 0, 0], ArrowUp: [0, step, 0], ArrowDown: [0, -step, 0], PageUp: [0, 0, step], PageDown: [0, 0, -step] } as Record<string, Vec3>)[e.key];
      if (d && !part?.shapes.some((s) => s.id === selected && isFinish(s))) { e.preventDefault(); edit(selected, (s) => { s.at = [s.at[0] + d[0], s.at[1] + d[1], s.at[2] + d[2]]; }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!cad.page) {
    return (
      <section className="cad-view cad-empty-view" aria-label="CAD">
        <EmptyState app="cad" label="No part open" title={cad.notebooks.some((n) => n.pages.length) ? 'No part open' : 'No parts yet'} line="Make parts for 3D printing and making: shapes that add, cut and keep, in millimetres." action={{ label: 'New part', run: () => newItemIn(cad, null, MODEL_WORDS.defaultGroup), keys: 'Ctrl+N' }} />
      </section>
    );
  }
  if (!part) return <section className="cad-view" aria-label="CAD"><p className="cad-problem" role="alert">{parsed && 'problem' in parsed ? parsed.problem : 'This part could not be read.'}</p></section>;
  const sel = part.shapes.find((s) => s.id === selected) ?? null;
  const paramValues = resolveParams(part.params ?? []).values;
  const size = mesh && mesh.triangles.length ? ([0, 1, 2].map((i) => mesh.max[i]! - mesh.min[i]!) as Vec3) : null;
  const problems = mesh?.problems ?? [];
  const menu: MenuEntry[] = [
    ...(onAsk ? [{ label: 'CAD with Mobius…', run: () => setAsking(true) }] : []),
    { label: 'Check for printing…', run: () => setChecking(true) },
    { label: 'Measure', run: () => { setMeasuring(true); setMarks([]); } },
    { label: 'Bring in STL, 3MF or DXF…', run: () => picker.current?.click() },
    { label: 'Save a picture of the view', run: () => void savePicture() },
    { label: 'Export for printing (STL)…', run: () => void exportAs('stl') },
    { label: 'Export for printing (3MF)…', run: () => void exportAs('3mf') },
    { label: 'Export for other apps (OBJ)…', run: () => void exportAs('obj') },
    { label: 'Export for other CAD apps (STEP)…', run: () => void exportAs('step') },
    { label: 'Make a drawing…', run: () => setDrawing(true) },
    { label: 'Duplicate the shape', disabled: !sel, run: () => { if (sel) duplicate(sel.id); } },
    { label: 'Back one step', separated: true, disabled: !part.shapes.length || rolled === 0, run: () => setRollAt((rolled ?? part.shapes.length) - 1) },
    { label: 'Build all steps', disabled: rolled === null, run: () => setRollAt(null) },
    { label: 'Move earlier', separated: true, disabled: !sel || part.shapes[0]?.id === sel.id, run: () => { if (sel) shift(sel.id, -1); } },
    { label: 'Move later', disabled: !sel || part.shapes.at(-1)?.id === sel.id, run: () => { if (sel) shift(sel.id, 1); } },
    { label: 'Delete the shape', disabled: !sel, danger: true, run: () => { if (sel) remove(sel.id); } },
  ];
  return (
    <section className="cad-view" aria-label={`Part: ${cad.page.title}`}>
      <ToolbarUndoFrom undo={() => history.undo()} redo={() => history.redo()} />
      <CadTabs />
      <ToolbarControls label="Shapes">
        <button type="button" className="strip-btn bar-text-btn" title="Bring in an STL or 3MF file as a shape, or a DXF drawing as drawn shapes" onClick={() => picker.current?.click()}>Bring in…</button>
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
        <button type="button" className="strip-btn doc-bar-btn" aria-label="Draw on a face" title="Draw a shape on a flat face of the part, to cut into it or add onto it (K)" aria-pressed={onFace} onClick={() => { setOnFace((x) => !x); setMeasuring(false); }}><Icon><path d="M3 7l7-4 7 4v7l-7 4-7-4z" /><path d="M7 9.5l3 1.7 3-1.7M10 11.2v3" /></Icon></button>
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
        <button type="button" className="strip-btn bar-text-btn" title="The part from the front, top and side with its sizes, to print or save as DXF" onClick={() => setDrawing(true)}>Drawing…</button>
      </ToolbarControls>
      <ToolbarControls label="Export" tab="make">
        <Menu label="Export" entries={menu.filter((m) => m.label.startsWith('Export'))} trigger={<button type="button" className="strip-btn bar-text-btn" title="Save the part for a printer or another app">Export ▾</button>} />
      </ToolbarControls>
      <AppMenu label="CAD" entries={menu} />
      <div className="cad-body">
        <div className="cad-side">
        <div className="cad-shapes" role="list" aria-label="Shapes">
          <div className="cad-shapes-head muted">Shapes <span>in order</span></div>
          {part.shapes.map((s, i) => (
            <div key={s.id} role="listitem" className="cad-shape-row" data-selected={s.id === selected || undefined} data-hidden={s.hidden || undefined} data-after={(rolled !== null && i >= rolled) || undefined}>
              <button type="button" className="cad-shape-name" aria-pressed={s.id === selected} aria-label={`${s.name}, ${isFinish(s) ? FINISH_OF[s.kind].says : OP_SAYS[s.op]}`} onClick={() => setSelected(s.id)}>
                {isFinish(s)
                  ? <span className="cad-op" data-op="finish" title={FINISH_OF[s.kind].label} aria-hidden="true">{FINISH_OF[s.kind].mark}</span>
                  : <span className="cad-op" data-op={s.op} title={OP_NAMES[s.op]} aria-hidden="true">{OP_MARK[s.op]}</span>}{s.name}
              </button>
              <button type="button" className="cad-eye" aria-label={`${s.hidden ? 'Show' : 'Hide'} ${s.name}`} aria-pressed={!!s.hidden} title={s.hidden ? 'Show it' : 'Hide it (left out of the part)'} onClick={() => edit(s.id, (x) => { if (x.hidden) delete x.hidden; else x.hidden = true; })}>
                <Icon>{s.hidden ? <path d="M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5zM4 4l12 12" /> : <><path d="M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" /><circle cx="10" cy="10" r="2" /></>}</Icon>
              </button>
            </div>
          ))}
          {!part.shapes.length && <p className="cad-shapes-empty muted">Add a box, cylinder, cone, sphere or ring from the toolbar to start.</p>}
        </div>
        <ParamsPanel params={part.params ?? []} onChange={(params) => change((p) => { if (params.length) p.params = params; else delete p.params; applyExprs(p.shapes, params); })}
          onRename={(from, to) => change((p) => { renameParam(p, from, to); })} />
        </div>
        <div className="cad-stage" ref={wrap} tabIndex={-1} data-gesture={gesture?.moved ? gesture.kind : undefined} data-timeline={part.shapes.length ? '' : undefined}>
          <canvas ref={canvas} className="cad-canvas" role="application" aria-label="3D view" onPointerDown={press} onContextMenu={(e) => e.preventDefault()} />
          {glFailed && <p className="cad-problem" role="alert">This computer could not draw in 3D here (WebGL is off), but the part can still be changed and exported.</p>}
          <div className="cad-status" aria-live="polite">
            {size ? <span aria-label="Size">{size.map((x) => Math.round(x * 100) / 100).join(' × ')} mm</span> : <span className="muted">Nothing yet</span>}
            {mesh && mesh.volume > 0 && <span aria-label="Volume">{(mesh.volume / 1000).toFixed(2)} cm³</span>}
            {onFace && <span className="cad-measure" role="status">Click a flat face of the part to draw on it</span>}
            {measuring && <span className="cad-measure" aria-label="Measured">{marks.length < 2 ? (marks.length ? 'Now click a second point' : 'Click two points on the part') : (() => {
              const [a, b] = marks as [Vec3, Vec3];
              const r = (x: number) => Math.round(x * 100) / 100;
              return `${r(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]))} mm · x ${r(Math.abs(b[0] - a[0]))} · y ${r(Math.abs(b[1] - a[1]))} · z ${r(Math.abs(b[2] - a[2]))}`;
            })()}</span>}
            {rolled !== null && <span className="cad-rolled" title="Only the view is rolled back: export and Mobius have the whole part">Built up to step {rolled} of {part.shapes.length} · new shapes go in here</span>}
            {failure && <span className="cad-bad" role="alert">{failure}</span>}
            {problems.map((p) => <span key={p.id} className="cad-bad">{part.shapes.find((s) => s.id === p.id)?.name ?? p.id}: {p.problem}</span>)}
          </div>
          {part.shapes.length > 0 && <CadTimeline shapes={part.shapes} at={rolled ?? part.shapes.length} selected={selected} onSelect={setSelected}
            onRoll={(to) => setRollAt(to >= part.shapes.length ? null : to)} sayOf={(s) => (isFinish(s) ? FINISH_OF[s.kind].says : OP_SAYS[s.op])}
            markOf={(s) => (isFinish(s)
              ? <span className="cad-op" data-op="finish" aria-hidden="true">{FINISH_OF[s.kind].mark}</span>
              : <span className="cad-op" data-op={s.op} aria-hidden="true">{OP_MARK[s.op]}</span>)} />}
          <p className="cad-hint muted" aria-hidden="true">Drag to turn · Shift or right‑drag to move the view · wheel to zoom · drag a shape to slide it</p>
        </div>
      </div>
      <input ref={picker} type="file" accept=".stl,.3mf,.dxf,model/stl,model/3mf,image/vnd.dxf" hidden aria-label="STL, 3MF or DXF file to bring in" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void bringIn(f); }} />
      {note && <div className="cad-note ui-undo" role="status"><span className="ui-undo-text">{note}</span></div>}
      <PanelTab id="inspector" name="Inspector" shown>
        <SumsOf.Provider value={sel ? { values: paramValues, exprs: sel.exprs, setSum: (key, expr, v) => edit(sel.id, (x) => {
          setField(x, key, v);
          if (expr) x.exprs = { ...x.exprs, [key]: expr };
          else if (x.exprs) { delete x.exprs[key]; if (!Object.keys(x.exprs).length) delete x.exprs; }
        }) } : null}>
        {sel && isFinish(sel) ? <FinishInspector shape={sel} edit={(fn) => edit(sel.id, fn)} onDuplicate={() => duplicate(sel.id)} onDelete={() => remove(sel.id)} />
          : sel ? <ShapeInspector shape={sel} edit={(fn) => edit(sel.id, fn)} onOutline={() => setOutlining(sel.id)} onDuplicate={() => duplicate(sel.id)} onDelete={() => remove(sel.id)} />
          : <PartInspector part={part} mesh={mesh} size={size} colour={colour} onColour={(c) => change((p) => { if (p.shapes[0]) p.shapes[0].colour = c; })} onExport={(k) => void exportAs(k)} />}
        </SumsOf.Provider>
      </PanelTab>
      <PrintDialog open={checking} onOpenChange={setChecking} mesh={mesh} />
      {drawing && <DrawingDialog open onOpenChange={setDrawing} text={writePart(part)} path={path} title={cad.page?.title ?? ''} onSaved={setNote} />}
      {onAsk && <AskDialog open={asking} onOpenChange={setAsking} chosen={sel?.name ?? null} onAsk={(words) => { setAsking(false); onAsk(modelPrompt(words, part, sel, mesh)); }} />}
      {(() => {
        const s = part.shapes.find((x) => x.id === outlining);
        return s && (s.kind === 'prism' || s.kind === 'turned') ? (
          <OutlineDialog open onOpenChange={(o) => { if (!o) setOutlining(null); }} kind={s.kind} points={s.points ?? []} guide={faceGuides[s.id]} values={paramValues} constraints={s.constraints} bulges={s.bulges} onDone={(pts, rules, bows) => edit(s.id, (x) => { x.points = pts; if (rules.length) x.constraints = rules; else delete x.constraints; if (bows.some(Boolean)) x.bulges = bows; else delete x.bulges; })} />
        ) : null;
      })()}
    </section>
  );
}

/** The shape being inspected, for fields whose size can be a sum of parameters. */
const SumsOf = createContext<{ values: Record<string, number>; exprs?: Record<string, string>; setSum: (key: ExprKey, expr: string | null, value: number) => void } | null>(null);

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
  return (
    <label className="cad-field" data-sum={expr ? true : undefined}>
      <span aria-hidden={short ? true : undefined}>{short ?? label}</span>
      <input type="text" inputMode="decimal" aria-label={label} value={text ?? (expr ?? String(shown))} aria-invalid={wrong ? true : undefined} title={wrong ? `This sum does not work: ${wrong}` : expr ? `${expr} = ${shown}` : undefined}
        onFocus={() => setText(expr ?? String(shown))} onBlur={() => { setText(null); setWrong(null); }}
        onKeyDown={(e) => { if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !expr) { e.preventDefault(); const v = clamp(Math.round((value + (e.key === 'ArrowUp' ? step : -step)) * 1000) / 1000); setText(String(v)); onChange(v); } }}
        onChange={(e) => take(e.target.value)} />
      {expr && <span className="cad-sum-value muted" aria-label={`${label} comes to`}>= {shown}</span>}
    </label>
  );
}
function Triple({ legend, unit, value, onChange, min, names = ['X', 'Y', 'Z'], sums }: { legend: string; unit: string; value: Vec3; onChange: (v: Vec3) => void; min?: number; names?: [string, string, string]; sums?: 'size' | 'at' | 'turn' }) {
  return (
    <fieldset className="cad-triple">
      <legend>{legend} <span className="muted">{unit}</span></legend>
      {[0, 1, 2].map((i) => <NumberField key={i} label={`${legend} ${names[i]}`} short={names[i]} value={value[i]!} min={min} max={sums === 'turn' ? 3600 : 1000} sum={sums ? (`${sums}.${i}` as ExprKey) : undefined} onChange={(v) => { const n = [...value] as Vec3; n[i] = v; onChange(n); }} />)}
    </fieldset>
  );
}

function ShapeInspector({ shape: s, edit, onOutline, onDuplicate, onDelete }: { shape: Shape; edit: (fn: (s: Shape) => void) => void; onOutline: () => void; onDuplicate: () => void; onDelete: () => void }) {
  return (
    <div className="cad-inspector" aria-label={`About the ${kindName(s).toLowerCase()}`}>
      <TextField label="Shape name" value={s.name} maxLength={80} onChange={(name) => edit((x) => { x.name = name.slice(0, 80) || kindName(x); })} />
      <Segmented<ShapeOp> label="What it does" wide value={s.op} onChange={(op) => edit((x) => { x.op = op; })}
        choices={[{ value: 'add', label: 'Add' }, { value: 'cut', label: 'Cut' }, { value: 'keep', label: 'Keep' }]} />
      <p className="muted cad-op-line">{s.op === 'add' ? 'Joins the shapes before it.' : s.op === 'cut' ? 'Takes itself away from the shapes before it.' : 'Keeps only where it overlaps the shapes before it.'}</p>
      <div className="cad-group" role="group" aria-label="Size">
        {s.kind !== 'box' && <strong>Size <span className="muted">mm</span></strong>}
        {s.kind === 'box' && <Triple legend="Size" unit="mm" names={['Width', 'Depth', 'Height']} value={s.size ?? [20, 20, 20]} min={0.01} sums="size" onChange={(v) => edit((x) => { x.size = v; })} />}
        {s.kind === 'cylinder' && (
          <div className="cad-row">
            <NumberField label="Radius" value={s.r ?? 10} min={0.01} max={1000} sum="r" onChange={(v) => edit((x) => { x.r = v; })} />
            <NumberField label="Top radius" value={s.r2 ?? s.r ?? 10} min={0} max={1000} sum="r2" onChange={(v) => edit((x) => { if (v === x.r) delete x.r2; else x.r2 = v; })} />
            <NumberField label="Height" value={s.h ?? 20} min={0.01} max={1000} sum="h" onChange={(v) => edit((x) => { x.h = v; })} />
          </div>
        )}
        {s.kind === 'mesh' && (
          <>
            <p className="muted">{(s.size ?? [0, 0, 0]).map((x) => Math.round(x * (s.scale ?? 1) * 100) / 100).join(' × ')} mm, brought in from {decodeURIComponent((s.file ?? '').split('/').pop() ?? '')}</p>
            <NumberField label="Scale (%)" value={(s.scale ?? 1) * 100} min={0.1} max={100000} step={5} onChange={(v) => edit((x) => { const k = v / 100; if (Math.abs(k - 1) < 1e-9) delete x.scale; else x.scale = k; })} />
          </>
        )}
        {s.kind === 'sphere' && <NumberField label="Radius" value={s.r ?? 10} min={0.01} max={1000} sum="r" onChange={(v) => edit((x) => { x.r = v; })} />}
        {s.kind === 'torus' && (
          <div className="cad-row">
            <NumberField label="Radius" value={s.r ?? 15} min={0.01} max={1000} sum="r" onChange={(v) => edit((x) => { x.r = v; })} />
            <NumberField label="Thickness" value={2 * (s.tube ?? 4)} min={0.02} max={1000} onChange={(v) => edit((x) => { x.tube = v / 2; })} />
          </div>
        )}
        {(s.kind === 'prism' || s.kind === 'turned') && (
          <div className="cad-row cad-outline-row">
            <span className="muted">{s.points?.length ?? 0} points{s.bulges?.some(Boolean) ? `, ${s.bulges.filter(Boolean).length} ${s.bulges.filter(Boolean).length === 1 ? 'arc' : 'arcs'}` : ''}{s.kind === 'prism' ? (s.down ? ', pulled down' : ', pulled up') : ', spun round the z axis'}</span>
            <Button onClick={onOutline}>{s.kind === 'prism' ? 'Edit outline…' : 'Edit side…'}</Button>
          </div>
        )}
        {s.kind === 'prism' && <NumberField label={s.down ? 'Depth' : 'Height'} value={s.h ?? 10} min={0.01} max={1000} sum="h" onChange={(v) => edit((x) => { x.h = v; })} />}
        {s.kind === 'prism' && <Switch label="Pull down (into the face it was drawn on)" checked={!!s.down} onChange={(on) => edit((x) => { if (on) x.down = true; else delete x.down; })} />}
        {(s.kind === 'box' || s.kind === 'cylinder') && <NumberField label="Round the edges" value={s.round ?? 0} min={0} max={500} step={0.5} sum="round" onChange={(v) => edit((x) => { if (v > 0) x.round = v; else delete x.round; })} />}
      </div>
      <Triple legend="Place" unit="mm" value={s.at} sums="at" onChange={(v) => edit((x) => { x.at = v; })} />
      <Triple legend="Turn" unit="degrees" value={s.turn ?? [0, 0, 0]} sums="turn" onChange={(v) => edit((x) => { if (v.some((n) => n !== 0)) x.turn = v; else delete x.turn; })} />
      <Copies shape={s} edit={edit} />
      <Switch label="Hidden (left out of the part)" checked={!!s.hidden} onChange={(h) => edit((x) => { if (h) x.hidden = true; else delete x.hidden; })} />
      <div className="cad-row">
        <Button kind="quiet" onClick={onDuplicate}>Duplicate</Button>
        <Button kind="quiet" onClick={onDelete}>Delete</Button>
      </div>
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

/** The part's parameters: a name, the value or sum it is, and what it comes to. Sizes made from them follow them. */
function ParamsPanel({ params, onChange, onRename }: { params: Param[]; onChange: (p: Param[]) => void; onRename: (from: string, to: string) => void }) {
  const { values, problems } = resolveParams(params);
  return (
    <section className="cad-params" aria-label="Parameters">
      <div className="cad-shapes-head muted">Parameters <button type="button" className="cad-params-add" aria-label="Add a parameter" title="A named size that others can be made from, as wall = 2" onClick={() => onChange([...params, { name: freshName(params), expr: '10' }])}>+</button></div>
      {params.map((p, i) => (
        <div key={i} className="cad-param" data-bad={problems[p.name] ? true : undefined}>
          <ParamName name={p.name} taken={params.filter((_, j) => j !== i).map((q) => q.name)} onRename={(to) => onRename(p.name, to)} />
          <input type="text" className="cad-param-expr" aria-label={`${p.name} is`} value={p.expr} maxLength={200} spellCheck={false}
            onChange={(e) => onChange(params.map((q, j) => (j === i ? { ...q, expr: e.target.value } : q)))} />
          <span className="cad-param-value" aria-label={`${p.name} comes to`} title={problems[p.name] ? `This does not work: ${problems[p.name]}` : undefined}>{problems[p.name] ? '!' : `${Math.round((values[p.name] ?? 0) * 1000) / 1000}`}</span>
          <button type="button" className="cad-param-remove" aria-label={`Remove ${p.name}`} title={namesIn(params.map((q) => q.expr).join(' ')).includes(p.name) ? 'Other parameters use it' : 'Remove it (sizes made from it keep their numbers)'} onClick={() => onChange(params.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      {!params.length && <p className="cad-shapes-empty muted">Name a size once (wall = 2) and type it into any size, as wall or wall * 2.</p>}
    </section>
  );
}
function ParamName({ name, taken, onRename }: { name: string; taken: string[]; onRename: (to: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const ok = (t: string) => goodName(t) && !taken.includes(t);
  return (
    <input type="text" className="cad-param-name" aria-label="Parameter name" value={text ?? name} maxLength={32} spellCheck={false} aria-invalid={text !== null && !ok(text) ? true : undefined}
      title={text !== null && !ok(text) ? 'A name is a word (letters, digits, _), not used already' : undefined}
      onFocus={() => setText(name)} onBlur={() => setText(null)}
      onChange={(e) => { const t = e.target.value; setText(t); if (ok(t) && t !== name) onRename(t); }} />
  );
}

/** A finish's settings: how much, and which edges (or which side is left open). */
function FinishInspector({ shape: s, edit, onDuplicate, onDelete }: { shape: Shape & { kind: FinishKind }; edit: (fn: (s: Shape) => void) => void; onDuplicate: () => void; onDelete: () => void }) {
  return (
    <div className="cad-inspector" aria-label={`About the ${FINISH_OF[s.kind].label.toLowerCase()}`}>
      <TextField label="Shape name" value={s.name} maxLength={80} onChange={(name) => edit((x) => { x.name = name.slice(0, 80) || kindName(x); })} />
      <p className="muted cad-op-line">
        {s.kind === 'shell' ? 'Hollows out the shapes above it, leaving walls this thick and one side open.' : `${s.kind === 'fillet' ? 'Rounds' : 'Bevels'} the edges of the shapes above it.`}
        {' '}Made on CAD’s exact kernel, so the edges stay true in STEP files.
      </p>
      {s.kind === 'fillet' && <NumberField label="Radius" value={s.r ?? 1} min={0.01} max={500} step={0.5} sum="r" onChange={(v) => edit((x) => { x.r = v; })} />}
      {s.kind === 'chamfer' && <NumberField label="Bevel" value={s.d ?? 1} min={0.01} max={500} step={0.5} sum="d" onChange={(v) => edit((x) => { x.d = v; })} />}
      {s.kind === 'shell' && <NumberField label="Wall thickness" value={s.t ?? 2} min={0.01} max={500} step={0.5} sum="t" onChange={(v) => edit((x) => { x.t = v; })} />}
      {s.kind === 'shell'
        ? <Segmented<'top' | 'bottom'> label="Open at" wide value={s.open ?? 'top'} onChange={(o) => edit((x) => { if (o === 'top') delete x.open; else x.open = o; })}
            choices={[{ value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }]} />
        : <Segmented<EdgePick> label="Which edges" wide value={s.edges ?? 'all'} onChange={(w) => edit((x) => { if (w === 'all') delete x.edges; else x.edges = w; })}
            choices={[{ value: 'all', label: 'All' }, { value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }, { value: 'upright', label: 'Upright' }]} />}
      <Switch label="Hidden (left out of the part)" checked={!!s.hidden} onChange={(h) => edit((x) => { if (h) x.hidden = true; else delete x.hidden; })} />
      <div className="cad-row">
        <Button kind="quiet" onClick={onDuplicate}>Duplicate</Button>
        <Button kind="quiet" onClick={onDelete}>Delete</Button>
      </div>
    </div>
  );
}

/** CAD with Mobius: say what to make or change, and the shapes come back to keep or discard. */
function AskDialog({ open, onOpenChange, chosen, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; chosen: string | null; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="CAD with Mobius" description={chosen ? `Say what to make or change. Mobius starts from ${chosen}, the chosen shape.` : 'Say what to make or change, with sizes in millimetres. Mobius changes the shapes, and you keep or discard it.'}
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

const PRINTER_KEY = 'mobius.cad.printer';
/** Check for printing: the part against the printer's space, the floor, its pieces, overhangs, thin walls and footprint. */
function PrintDialog({ open, onOpenChange, mesh }: { open: boolean; onOpenChange: (o: boolean) => void; mesh: PartMesh | null }) {
  const [printer, setPrinter] = useState(() => { try { return localStorage.getItem(PRINTER_KEY) ?? 'bambu'; } catch { return 'bambu'; } });
  const chosen = PRINTERS.find((p) => p.id === printer) ?? PRINTERS[0]!;
  // Worked out while open only: the thin-wall check casts a ray from every face.
  const checks = useMemo(() => (open && mesh && mesh.triangles.length ? printChecks(mesh, chosen.bed) : null), [open, mesh, chosen.bed]);
  const bad = checks?.filter((c) => !c.ok).length ?? 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} wide title="Check for printing" description={checks ? (bad ? `${bad} thing${bad === 1 ? '' : 's'} to look at before printing.` : 'Ready to print: export it as STL or 3MF for your slicer.') : 'There is nothing to check yet: add a shape first.'}
      actions={<Button kind="primary" onClick={() => onOpenChange(false)}>Done</Button>}>
      <label className="cad-field cad-printer">
        <span>Printer</span>
        <select aria-label="Printer" value={chosen.id} onChange={(e) => { setPrinter(e.target.value); try { localStorage.setItem(PRINTER_KEY, e.target.value); } catch { /* kept for this time only */ } }}>
          {PRINTERS.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.bed.join(' × ')} mm)</option>)}
        </select>
      </label>
      {checks && (
        <ul className="cad-checks" aria-label="Checks">
          {checks.map((c) => (
            <li key={c.id} data-ok={c.ok || undefined}>
              <span className="cad-check-mark" aria-hidden="true">{c.ok ? '✓' : '!'}</span>
              <span><strong>{c.title}</strong><span className="muted">{c.detail}</span></span>
            </li>
          ))}
        </ul>
      )}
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
      <summary>Copies{any && <span className="muted"> · {(s.repeat?.count ?? 1) * (s.around?.count ?? 1) * 2 ** (s.mirror?.length ?? 0)} in all</span>}</summary>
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

function PartInspector({ part, mesh, size, colour, onColour, onExport }: { part: Part; mesh: PartMesh | null; size: Vec3 | null; colour: string; onColour: (c: string) => void; onExport: (k: 'stl' | '3mf' | 'obj' | 'step') => void }) {
  const cm3 = mesh ? mesh.volume / 1000 : 0;
  return (
    <div className="cad-inspector" aria-label="This part">
      <strong>This part</strong>
      <dl className="cad-facts">
        <div><dt>Shapes</dt><dd>{part.shapes.length}</dd></div>
        <div><dt>Size</dt><dd>{size ? size.map((x) => Math.round(x * 100) / 100).join(' × ') + ' mm' : '–'}</dd></div>
        <div><dt>Volume</dt><dd>{cm3 ? `${cm3.toFixed(2)} cm³` : '–'}</dd></div>
        <div><dt>In PLA</dt><dd title="Solid, at 1.24 g a cubic centimetre; printed with infill it weighs less">{cm3 ? `about ${Math.round(cm3 * PLA * 10) / 10} g` : '–'}</dd></div>
        {mesh && <div><dt>Triangles</dt><dd>{(mesh.triangles.length / 3).toLocaleString()}</dd></div>}
      </dl>
      {part.shapes.length > 0 && <label className="cad-field cad-colour"><span>Colour</span><input type="color" aria-label="Colour" value={colour} onChange={(e) => onColour(e.target.value)} /></label>}
      <div className="cad-group" role="group" aria-label="Export">
        <strong>Export <span className="muted">saved with the part’s files</span></strong>
        <div className="cad-row">
          <Button onClick={() => onExport('stl')}>STL</Button>
          <Button onClick={() => onExport('3mf')}>3MF</Button>
          <Button onClick={() => onExport('obj')}>OBJ</Button>
          <Button onClick={() => onExport('step')}>STEP</Button>
        </div>
      </div>
      <p className="muted">Add shapes from the toolbar, then choose one here or in the view to size, place and turn it. Shapes apply in order: a cut takes away from what comes before it. Sizes are in millimetres.</p>
    </div>
  );
}
