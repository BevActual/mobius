/** What the canvas keeps while a picture is open: the brush, the tool, the view, guides and what is selected. */
import { useState, useRef, useEffect, useCallback } from 'react';
import { type MenuEntry } from '../../../ui';
import type { Dab } from '../paint-doc';
import type { MarkPoint } from '../paint-marks';
import type { LoadedBrush, MediaRun } from '../paint-brush';
import type { PaintPart } from '../PaintBar';
import type { TextSpec } from '../paint-text';
import type { SelectShape, Selection, SelectMode, Placement } from '../paint-select';
import type { Carried } from '../paint-smudge';
import { type LiquifyMode, LIQUIFY_MODES } from '../paint-liquify';
import type { QuickShape } from '../paint-quickshape';
import { isRepeating, keepRepeating } from '../paint-repeat';
import { type Symmetry, SYMMETRIES, SYMMETRY_WORDS } from '../paint-symmetry';
import { SHAPE_KINDS, type ShapeKind } from '../paint-shape';
import { type Perspective, readPerspective, PERSPECTIVE_OFF, PERSPECTIVE_WORDS, PERSPECTIVES, withKind, type Guide } from '../paint-perspective';
import { readyMedium } from '../paint-media';
import type { PaintLayer } from '../usePaint';
import { type Tool, useBrush, SYM_KEY, GRID_KEY, QUICKSHAPE_KEY, LIQUIFY_KEY, MARK_KEY, PERSP_KEY, type Lift, type TextStyle, readTextStyle, TEXT_KEY } from './parts';
import type { PaintCanvasGiven } from './later';

export function usePaintState(w: PaintCanvasGiven) {
  const {
    paint, toVideo,
  } = w;
  const [part, setPart] = useState<PaintPart>('draw');
  const holdRef = useRef<(id: Tool) => void>(() => undefined);
  const open = paint.open!;
  const [brush, setBrush] = useBrush();
  // Symmetry for the brush and eraser, remembered between pictures.
  const [symmetry, setSymmetryState] = useState<Symmetry>(() => { try { const v = window.localStorage.getItem(SYM_KEY); return SYMMETRIES.some((x) => x.value === v) ? (v as Symmetry) : 'off'; } catch { return 'off'; } });
  // The pixel grid shows from GRID_ZOOM up, unless turned off; remembered between pictures.
  const [grid, setGridState] = useState(() => { try { return window.localStorage.getItem(GRID_KEY) !== 'off'; } catch { return true; } });
  const setGrid = (on: boolean) => { setGridState(on); try { window.localStorage.setItem(GRID_KEY, on ? 'on' : 'off'); } catch { /* Not kept. */ } };
  // QuickShape (Procreate's): hold the pen still at the end of a stroke and it becomes a straight line or an ellipse.
  const [quick, setQuickState] = useState(() => { try { return window.localStorage.getItem(QUICKSHAPE_KEY) !== 'off'; } catch { return true; } });
  const setQuick = (on: boolean) => { setQuickState(on); try { window.localStorage.setItem(QUICKSHAPE_KEY, on ? 'on' : 'off'); } catch { /* Not kept. */ } };
  const [liquifyMode, setLiquifyModeState] = useState<LiquifyMode>(() => { try { const v = window.localStorage.getItem(LIQUIFY_KEY); return LIQUIFY_MODES.some((x) => x.id === v) ? (v as LiquifyMode) : 'push'; } catch { return 'push'; } });
  const setLiquifyMode = (v: LiquifyMode) => { setLiquifyModeState(v); try { window.localStorage.setItem(LIQUIFY_KEY, v); } catch { /* Not kept. */ } };
  // The Shape tool: which shape, and whether a box or an oval is filled; remembered between pictures.
  const [mark, setMarkState] = useState<{ kind: ShapeKind; filled: boolean }>(() => { try { const o = JSON.parse(window.localStorage.getItem(MARK_KEY) ?? '{}') as { kind?: string; filled?: boolean }; return { kind: SHAPE_KINDS.find((x) => x.value === o.kind)?.value ?? 'arrow', filled: o.filled === true }; } catch { return { kind: 'arrow', filled: false }; } });
  const setMark = (change: Partial<typeof mark>) => { const next = { ...mark, ...change }; setMarkState(next); try { window.localStorage.setItem(MARK_KEY, JSON.stringify(next)); } catch { /* Not kept. */ } };
  const setSymmetry = (v: Symmetry) => { setSymmetryState(v); try { window.localStorage.setItem(SYM_KEY, v); } catch { /* Not kept. */ } };
  // The picture repeats: paint goes over its edges, and copies of it show around it. Remembered for each picture.
  const [repeating, setRepeating] = useState(() => ({ name: open.name, on: isRepeating(open.name) }));
  if (repeating.name !== open.name) setRepeating({ name: open.name, on: isRepeating(open.name) });
  const repeats = repeating.on;
  const setRepeats = (on: boolean) => { setRepeating({ name: open.name, on }); keepRepeating(open.name, on); };
  // Perspective guides for the brush and eraser: their points and whether strokes snap, remembered between pictures.
  const [persp, setPerspState] = useState<Perspective>(() => { try { return readPerspective(JSON.parse(window.localStorage.getItem(PERSP_KEY) ?? 'null')); } catch { return PERSPECTIVE_OFF; } });
  const setPersp = (v: Perspective) => { setPerspState(v); try { window.localStorage.setItem(PERSP_KEY, JSON.stringify(v)); } catch { /* Not kept. */ } };
  // Symmetry and perspective, in one menu: the toolbar says which are on.
  const guideWords = [repeats ? 'Repeats' : '', symmetry !== 'off' ? SYMMETRY_WORDS[symmetry] : '', persp.kind !== 'off' ? PERSPECTIVE_WORDS[persp.kind] : ''].filter(Boolean).join(', ') || 'Guides';
  const guideRows: MenuEntry[] = [
    ...SYMMETRIES.map((x) => ({ label: x.label, checked: symmetry === x.value, run: () => setSymmetry(x.value) })),
    ...PERSPECTIVES.map((x, i) => ({ label: x.label, separated: i === 0, checked: persp.kind === x.value, run: () => setPersp(withKind(persp, x.value)) })),
    { label: 'Repeat at the edges', separated: true, checked: repeats, run: () => setRepeats(!repeats) },
    { label: 'Snap strokes to perspective', separated: true, disabled: persp.kind === 'off', checked: persp.snap, run: () => setPersp({ ...persp, snap: !persp.snap }) },
    { label: 'QuickShape: hold at a stroke’s end', separated: true, checked: quick, run: () => setQuick(!quick) },
  ];
  /** A vanishing point being dragged. */
  const vpDrag = useRef<{ index: number; points: { x: number; y: number }[] } | null>(null);
  const [tool, setTool] = useState<Tool>('brush');
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  // The canvas turned on screen (degrees, the picture itself unchanged), as Procreate's rotate and Photoshop's R.
  const [angle, setAngle] = useState(0);
  const angleRef = useRef(0);
  angleRef.current = angle;
  const turnView = (by: number | null) => setAngle((a) => (by === null ? 0 : ((((a + by) % 360) + 540) % 360) - 180));
  const viewRef = useRef(view);
  viewRef.current = view;
  const host = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  // The whole picture drawn together, kept between frames; and the stroke being drawn, before it joins its layer.
  const flat = useRef<HTMLCanvasElement | null>(null);
  const stroke = useRef<{ layer: PaintLayer; canvas: HTMLCanvasElement; last: Dab; carry: number; bounds: { x0: number; y0: number; x1: number; y1: number }; erase: boolean; brush: LoadedBrush; alpha: number; pen: boolean; size: number; raw: Dab; onMask: boolean; clone?: { from: HTMLCanvasElement; dx: number; dy: number }; heal?: boolean; media?: MediaRun; sym?: Symmetry; /** It goes over the picture's edges. */ repeats?: boolean; persp?: { from: { x: number; y: number }; guides: Guide[]; guide: Guide | null }; smudge?: { data: ImageData; before: Uint8ClampedArray; carried: Carried | null; R: number; hardness: number; strength: number; inside: Uint8ClampedArray | null; liquify?: { mode: LiquifyMode; from: { x: number; y: number } | null; reverse: boolean; timer: number } }; path?: { x: number; y: number }[]; shape?: QuickShape; /** Where it has gone, for what the drawing is made of. */ trail?: MarkPoint[] } | null>(null);
  /** The painting being made of the picture, and what stops it. */
  const painting = useRef<{ canvas: HTMLCanvasElement; stop: () => void } | null>(null);
  // Each stroke's hairs are its own.
  const strokeSeed = useRef(0);
  // QuickShape's wait: the timer, and where the pen was when it began waiting (screen pixels).
  const holding = useRef<{ timer: number; sx: number; sy: number } | null>(null);
  const stopHolding = () => { if (holding.current) window.clearTimeout(holding.current.timer); holding.current = null; };
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const pan = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const [space, setSpace] = useState(false);
  const [alt, setAlt] = useState(false);
  const shownTool: Tool = space ? 'hand' : alt && (tool === 'brush' || tool === 'eraser') ? 'picker' : tool;
  const layer = paint.layers.find((l) => l.id === paint.current) ?? null;
  const size = tool === 'eraser' ? brush.eraserSize : brush.size;
  const pixelBrush = !!brush.pixel;
  // The paper or canvas a real-paint brush reads is made once Paint has been open a moment, before the first stroke.
  const medium = brush.media?.medium ?? null;
  useEffect(() => {
    if (!medium) return undefined;
    const t = window.setTimeout(() => readyMedium(medium), 60);
    return () => window.clearTimeout(t);
  }, [medium]);
  // Selections: the shape the Select tool draws, the wand's tolerance, the selection and the one before it.
  const [shape, setShape] = useState<SelectShape>('rect');
  const [tolerance, setTolerance] = useState(32);
  // The paint bucket: whether it reads every layer (so line art on its own layer holds the colour in), and how far it
  // tucks under the lines' soft edges.
  const [bucketAll, setBucketAll] = useState(true);
  // The reference layer, when there is one besides the marked layer: the bucket and the wand read its lines.
  const reference = paint.layers.find((l) => l.reference && l.id !== layer?.id) ?? null;
  const referenceNote = reference ? <span className="paint-reference-note" title="The paint bucket and magic wand read this layer's lines (right-click it in Layers to stop)">Reads {reference.name}</span> : null;
  const [bucketGap, setBucketGap] = useState(1);
  const [contiguous, setContiguous] = useState(true);
  // The selection is kept by usePaint, so the Layers panel can make a mask of it.
  const sel = paint.selection;
  const setSelState = paint.setSelection;
  const selRef = useRef(sel);
  selRef.current = sel;
  const lastSel = useRef<Selection | null>(null);
  const draft = useRef<{ shape: SelectShape; points: [number, number][]; mode: SelectMode } | null>(null);
  const grad = useRef<{ layer: PaintLayer; canvas: HTMLCanvasElement; a: { x: number; y: number }; b: { x: number; y: number }; alpha: number; erase: boolean; onMask: boolean; /** A shape being dragged out, not a gradient. */ shape?: ShapeKind } | null>(null);
  // Pixels being moved or transformed, and the handle held.
  const lift = useRef<Lift | null>(null);
  const [lifting, setLifting] = useState<Placement | null>(null);
  const grab = useRef<{ kind: 'move' | 'scale' | 'rotate'; hx: number; hy: number; from: { x: number; y: number }; start: Placement; transient: boolean } | null>(null);
  const [grabHint, setGrabHint] = useState('');
  const [sizing, setSizing] = useState<'canvas' | 'image' | null>(null);
  const [exporting, setExporting] = useState(false);
  const [sending, setSending] = useState(false);
  const videoRow: MenuEntry[] = toVideo ? [{ label: 'Send to Video…', run: () => setSending(true) }] : [];
  // Text: the style new text takes, the text being typed (a new layer's, or a text layer's), and one being dragged.
  const [textStyle, setTextStyleState] = useState<TextStyle>(readTextStyle);
  const [typing, setTyping] = useState<{ id: string | null; spec: TextSpec } | null>(null);
  const typingRef = useRef(typing);
  typingRef.current = typing;
  const textDrag = useRef<{ id: string; start: TextSpec; spec: TextSpec; from: { x: number; y: number } } | null>(null);
  const setTextStyle = (change: Partial<TextStyle>) => {
    setTextStyleState((t) => { const next = { ...t, ...change }; try { window.localStorage.setItem(TEXT_KEY, JSON.stringify(next)); } catch { /* Not kept. */ } return next; });
    setTyping((t) => (t ? { ...t, spec: { ...t.spec, ...change } } : t));
  };
  // Clone stamp: where it copies from (Alt-click), and how far from the brush once a stroke has begun.
  const cloneFrom = useRef<{ x: number; y: number } | null>(null);
  const cloneOffset = useRef<{ dx: number; dy: number } | null>(null);
  const select = useCallback((next: Selection | null) => {
    if (selRef.current) lastSel.current = selRef.current;
    selRef.current = next;
    setSelState(next);
  }, []);
  // A new picture starts with nothing selected and nothing lifted.
  useEffect(() => { selRef.current = null; setSelState(null); lastSel.current = null; lift.current = null; setLifting(null); }, [open.name]);

  // The view's size, and the picture fitted to it when it opens.
  useEffect(() => {
    const el = host.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  return {
    part, setPart, holdRef, open, brush, setBrush, symmetry, repeats, grid, setGrid, quick, mark, setMark, liquifyMode, setLiquifyMode,
    persp, setPerspState, setPersp, guideWords, guideRows, vpDrag, tool, setTool, view, setView, angle, angleRef,
    turnView, viewRef, host, screen, box, flat, stroke, painting, strokeSeed, holding, stopHolding, pointer, pan,
    setSpace, setAlt, shownTool, layer, size, pixelBrush, shape, setShape, tolerance, setTolerance, bucketAll,
    setBucketAll, reference, referenceNote, bucketGap, setBucketGap, contiguous, setContiguous, sel, setSelState,
    selRef, lastSel, draft, grad, lift, lifting, setLifting, grab, grabHint, setGrabHint, sizing, setSizing, exporting,
    setExporting, sending, setSending, videoRow, textStyle, typing, setTyping, typingRef, textDrag, setTextStyle,
    cloneFrom, cloneOffset, select,
  };
}

export type WithPaintState = PaintCanvasGiven & ReturnType<typeof usePaintState>;
