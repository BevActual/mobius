/**
 * Paint (docs/design/paint.md): painting and drawing with brushes, in layers, kept as OpenRaster files. The Pictures
 * panel lists them; the page is the picture, with the tools in the window's toolbar and the Layers panel at the right.
 */
import { createPortal } from 'react-dom';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { ContextMenu, contextEntries, type ContextMenuItem } from '../../common/basics/ContextMenu';
import { EmptyState } from '../../common/basics/EmptyState';
import { SideNew } from '../../common/library/SideNew';
import { AppMenu, AppSidebar, Button, Checkbox, Dialog, Menu, PanelLayout, Segmented, Select, SidebarSearch, Slider, TextField, ToolbarControls, ToolbarItem, ToolbarUndoFrom, useListAside, useOneBar, useToolbarTabs, type MenuEntry, type PanelSpec } from '../../ui';
import { BLENDS, BRUSH_SIZES, MAX_LAYERS, MAX_SIDE, SIZES, brushById, pixelSquare, clampZoom, clipRect, dabsAlong, fitZoom, hexOf, hexToRgb, readBrush, stabilise, withRecent, zoomStep, zoomWords, type BrushSettings, type Dab, roomIn } from './paint-doc';
import { moved, simplify, traceOf, type LineMark, type Mark, type MarkPoint } from './paint-marks';
import { along as howFar, onPath } from './paint-between';
import { PaintBetween, PaintPlaced } from './PaintBetween';
import { PaintMouths } from './PaintMouths';
import { useVoiceWords } from './useVoiceWords';
import { beginMedia, loadBrush, runMedia, stampDabs, widthAt, type LoadedBrush, type MediaRun } from './paint-brush';
import { BrushPicker, ColorPicker } from './PaintPickers';
import { PaintBar, type PaintPart } from './PaintBar';
import { FONTS, LINE_HEIGHT, TEXT_SIZES, fontOf, textBox, type TextAlign, type TextSpec } from './paint-text';
import { alphaBounds, applyPlacement, clipTo, combine, cornersOf, degrees, dragHandle, floodMask, insidePolygon, isUnmoved, maskFrom, modeOf, placedAt, placedBounds, placementOf, selectAll, selectionOf, shapeMask, turnTo, type Box, type Placement, type SelectMode, type SelectShape, type Selection } from './paint-select';
import { healStroke } from './paint-heal';
import { smudgeDab, type Carried } from './paint-smudge';
import { LIQUIFY_MODES, liquifyDab, type LiquifyMode } from './paint-liquify';
import { bucketMask } from './paint-bucket';
import { groupSpan } from './paint-groups';
import { HOLD_MS, HOLD_SLOP, dragShape, quickShape, shapePath, type QuickShape } from './paint-quickshape';
import { SYMMETRIES, SYMMETRY_WORDS, symmetric, symmetryGuides, type Symmetry } from './paint-symmetry';
import { PERSPECTIVES, PERSPECTIVE_OFF, PERSPECTIVE_WORDS, PICK_AFTER, guidesOf, nearestGuide, onGuide, perspectiveGuides, pointsIn, readPerspective, withKind, type Guide, type Perspective } from './paint-perspective';
import { SHADOW, STROKE_SIZE, type LayerStyle } from './paint-style';
import { readyMedium } from './paint-media';
import { PAINTING_STYLES, startPainting, type PaintingStyle } from './paint-by-hand';
import { applyFilter, FILTERS, within, type FilterKind } from './paint-filter';
import { fillName, fillRegion } from './paint-fill';
import { canvasLayers, readPsdFile } from './paint-psd';
import { ONION_TINT, onionAlpha } from './paint-animation';
import { covers, drawingsOf, isMaster, layersAt, lengthOf, onionOf, rowOf, runsOf } from './paint-timeline';
import { useFrame, usePlaying } from './paint-playhead';
import { PaintTimeline } from './PaintTimeline';
import { FILL_MAX } from '../photo/photo-edit';
import { ADJUST_SLIDERS, isPlainAdjust, plainAdjust } from './paint-adjust';
import { MAX_SOUNDS } from './paint-sound';
import { PaintToVideo, type ToVideo } from './PaintToVideo';
import { blankCanvas, composite, masked, textCanvas, type PaintExportFormat, type PaintLayer, type PaintState } from './usePaint';
import { onCommand } from '../../common/basics/commands';
import './paint.css';

/** Smudge's dabs, a fraction of the brush's width apart: close, so the colour is pulled smoothly. */
const SMUDGE_SPACING = 0.08;
const SYM_KEY = 'mobius.paint.symmetry';
const LIQUIFY_KEY = 'mobius.paint.liquify';
/** Twirl, pinch and bloat keep working while the brush is held still, a dab this often (ms). */
const LIQUIFY_REPEAT = 40;
type Tool = 'move' | 'select' | 'wand' | 'brush' | 'eraser' | 'smudge' | 'liquify' | 'clone' | 'heal' | 'gradient' | 'bucket' | 'text' | 'picker' | 'hand';
const TOOLS: readonly { id: Tool; name: string; key: string; icon: string }[] = [
  { id: 'move', name: 'Move', key: 'V', icon: 'M10 2.5v15M2.5 10h15M10 2.5 8 4.5M10 2.5l2 2M10 17.5l-2-2M10 17.5l2-2M2.5 10l2-2M2.5 10l2 2M17.5 10l-2-2M17.5 10l-2 2' },
  { id: 'select', name: 'Select', key: 'M', icon: 'M3.5 6V3.5H6M9 3.5h2M14 3.5h2.5V6M16.5 9v2M16.5 14v2.5H14M11 16.5H9M6 16.5H3.5V14M3.5 11V9' },
  { id: 'wand', name: 'Magic wand', key: 'W', icon: 'M3.5 16.5l9-9M11 6l1.5-1.5M14.5 3v2M17 5.5h-2M14.5 8v-.5M9 3.5v1.5M17 11h-1.5' },
  { id: 'brush', name: 'Brush', key: 'B', icon: 'M15.8 3.6a1.4 1.4 0 0 1 0 2l-6.3 6.3-2-2 6.3-6.3a1.4 1.4 0 0 1 2 0zM7.5 9.9c-1.6-.4-3 .7-3 2.4 0 1.5-.7 2.4-1.5 2.9 2.2.9 5.5.5 6.3-1.6.4-1 .1-2.1-.6-2.7' },
  { id: 'eraser', name: 'Eraser', key: 'E', icon: 'M8 16.5h8M3.8 12.2l7.4-7.4a1.5 1.5 0 0 1 2.1 0l2.9 2.9a1.5 1.5 0 0 1 0 2.1l-6.7 6.7H6.8zM8 8l5 5' },
  { id: 'smudge', name: 'Smudge', key: 'R', icon: 'M8.2 11V4.6a1.2 1.2 0 0 1 2.4 0V10M10.6 9.2V7.4a1.2 1.2 0 0 1 2.4 0v2M13 9.4a1.2 1.2 0 0 1 2.4 0v2.3c0 2.8-1.9 4.8-4.6 4.8-2 0-3.2-.9-4.2-2.6l-1.4-2.4a1.1 1.1 0 0 1 1.9-1.1l1.1 1.6M2.5 6.5c1.5-.6 2.8-.6 4 0' },
  { id: 'liquify', name: 'Liquify', key: 'L', icon: 'M3 6.5c2.5-2 4.5 2 7 0s4.5-2 7 0M3 10.5c2.5-2 4.5 2 7 0s4.5-2 7 0M3 14.5c2.5-2 4.5 2 7 0s4.5-2 7 0' },
  { id: 'clone', name: 'Clone stamp', key: 'S', icon: 'M7.5 9.5V7a2.5 2.5 0 0 1 5 0v2.5M5 9.5h10v3H5zM4 15.5h12' },
  { id: 'heal', name: 'Healing brush', key: 'J', icon: 'M6.2 13.8 13.8 6.2a2.4 2.4 0 0 1 3.4 3.4l-7.6 7.6a2.4 2.4 0 0 1-3.4-3.4zM2.8 10.4 10.4 2.8a2.4 2.4 0 0 1 3.4 3.4M9 10l1 1M11 8l1 1M8 12l1 1' },
  { id: 'gradient', name: 'Gradient', key: 'G', icon: 'M3.5 3.5h13v13h-13zM3.5 16.5l13-13M7.5 16.5l9-9M11.5 16.5l5-5' },
  { id: 'bucket', name: 'Paint bucket', key: 'F', icon: 'M4 9.5 9.5 4l6 6-5.5 5.5a1.4 1.4 0 0 1-2 0l-4-4a1.4 1.4 0 0 1 0-2zM4 10h11.5M16.5 13s1.5 1.8 1.5 2.8a1.5 1.5 0 0 1-3 0c0-1 1.5-2.8 1.5-2.8z' },
  { id: 'text', name: 'Text', key: 'T', icon: 'M4.5 5.5V4h11v1.5M10 4v12M7.5 16h5' },
  { id: 'picker', name: 'Eyedropper', key: 'I', icon: 'M12.5 3.5l4 4M14.5 5.5l-8.8 8.8-2.2.5.5-2.2 8.8-8.8M11 7l2 2' },
  { id: 'hand', name: 'Hand', key: 'H', icon: 'M7 10V4.8a1.1 1.1 0 0 1 2.2 0V9M9.2 8.5V3.8a1.1 1.1 0 0 1 2.2 0v4.7M11.4 8.6V4.8a1.1 1.1 0 0 1 2.2 0v5M13.6 9.4V7.2a1.1 1.1 0 0 1 2.2 0V12c0 2.8-2 4.5-4.6 4.5H10c-1.6 0-2.6-.6-3.5-1.8L4 11.2a1.1 1.1 0 0 1 1.8-1.3L7 11.5' },
];
const BRUSH_KEY = 'mobius.paint.brush';
const GRID_KEY = 'mobius.paint.grid';
const QUICKSHAPE_KEY = 'mobius.paint.quickshape';
const PERSP_KEY = 'mobius.paint.perspective';
/** How near, in screen pixels, a press must be to a vanishing point to drag it. */
const HANDLE_REACH = 10;
/** The zoom from which the pixel grid shows. */
const GRID_ZOOM = 8;
const TEXT_KEY = 'mobius.paint.text';
type TextStyle = Pick<TextSpec, 'font' | 'size' | 'bold' | 'italic' | 'align'>;
const ALIGNS: readonly { value: TextAlign; label: string }[] = [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }];
function readTextStyle(): TextStyle {
  const d: TextStyle = { font: 'sans', size: 48, bold: false, italic: false, align: 'left' };
  try {
    const o = JSON.parse(window.localStorage.getItem(TEXT_KEY) ?? '{}') as Partial<TextStyle>;
    return { font: FONTS.some((f) => f.id === o.font) ? o.font! : d.font, size: typeof o.size === 'number' ? Math.min(TEXT_SIZES.max, Math.max(TEXT_SIZES.min, o.size)) : d.size, bold: o.bold === true, italic: o.italic === true, align: o.align === 'center' || o.align === 'right' ? o.align : 'left' };
  } catch { return d; }
}
const SHAPES: readonly { value: SelectShape; label: string }[] = [{ value: 'rect', label: 'Rectangle' }, { value: 'ellipse', label: 'Ellipse' }, { value: 'lasso', label: 'Lasso' }];
/** The transform's handles: which side each is on, corners and edges' middles. */
const HANDLES: readonly [number, number][] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
const HANDLE_CURSOR: Record<string, string> = { '-1,-1': 'nwse-resize', '1,1': 'nwse-resize', '1,-1': 'nesw-resize', '-1,1': 'nesw-resize', '0,-1': 'ns-resize', '0,1': 'ns-resize', '-1,0': 'ew-resize', '1,0': 'ew-resize' };
/** Pixels lifted off a layer to move or transform: the layer without them, them, the selection's part, and where they go. */
interface Lift { layer: PaintLayer; base: HTMLCanvasElement; content: HTMLCanvasElement; mask: HTMLCanvasElement | null; src: Box; t: Placement; label: string }
/** A point between the four corners (tl, tr, br, bl) by side: −1, 0 or 1 across and down. */
const along = (c: [number, number][], hx: number, hy: number): [number, number] => {
  const u = (hx + 1) / 2, v = (hy + 1) / 2;
  const top = [c[0]![0] + (c[1]![0] - c[0]![0]) * u, c[0]![1] + (c[1]![1] - c[0]![1]) * u];
  const bottom = [c[3]![0] + (c[2]![0] - c[3]![0]) * u, c[3]![1] + (c[2]![1] - c[3]![1]) * u];
  return [top[0]! + (bottom[0]! - top[0]!) * v, top[1]! + (bottom[1]! - top[1]!) * v];
};
/** Black and white diagonal stripes, 4 px each, to draw a selection's outline with. */
let stripes: HTMLCanvasElement | null = null;
const antsPattern = (g: CanvasRenderingContext2D): CanvasPattern => {
  if (!stripes) {
    stripes = document.createElement('canvas');
    stripes.width = stripes.height = 8;
    const sg = stripes.getContext('2d')!;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { sg.fillStyle = (x + y) % 8 < 4 ? '#000' : '#fff'; sg.fillRect(x, y, 1, 1); }
  }
  return g.createPattern(stripes, 'repeat')!;
};
/** The selection's outline as a path, made once per selection. */
const outlines = new WeakMap<Selection, Path2D>();
const outlineOf = (sel: Selection): Path2D => {
  let p = outlines.get(sel);
  if (!p) {
    p = new Path2D();
    for (let i = 0; i < sel.edges.length; i += 4) { p.moveTo(sel.edges[i]!, sel.edges[i + 1]!); p.lineTo(sel.edges[i + 2]!, sel.edges[i + 3]!); }
    outlines.set(sel, p);
  }
  return p;
};
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;
const PLUS = 'M10 4v12M4 10h12';
const FOLDER = 'M3 5.5h5l1.5 1.5H17v8.5H3z';
const EYE = 'M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5zM10 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z';
const EYE_SHUT = 'M3.5 3.5l13 13M8 5.3c.6-.2 1.3-.3 2-.3 4.7 0 7.5 5 7.5 5s-.8 1.4-2.3 2.8M12.3 14.5c-.7.3-1.5.5-2.3.5-4.7 0-7.5-5-7.5-5s1-1.8 2.9-3.2';
const ADJUST = 'M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM10 3.5v13M10 6.5h4.8M10 10h6.5M10 13.5h4.8';
const inField = (t: EventTarget | null) => t instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);

/** The brush in hand: its preset and settings (changed from the preset's as the person likes), colour and recent colours. */
type BrushState = BrushSettings & { preset: string; color: string; eraserSize: number; recent: string[] };
function readBrushState(saved: unknown): BrushState {
  const o = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const preset = brushById(typeof o.preset === 'string' ? o.preset : 'round');
  return {
    ...readBrush(o, preset), preset: preset.id,
    color: typeof o.color === 'string' && hexToRgb(o.color) ? o.color : '#1f2430',
    eraserSize: Math.min(BRUSH_SIZES.max, Math.max(BRUSH_SIZES.min, Number(o.eraserSize) || 40)),
    recent: Array.isArray(o.recent) ? o.recent.filter((c): c is string => typeof c === 'string' && !!hexToRgb(c)).slice(0, 10) : [],
  };
}
function useBrush(): [BrushState, (b: Partial<BrushState>) => void] {
  const [b, setB] = useState<BrushState>(() => { try { return readBrushState(JSON.parse(window.localStorage.getItem(BRUSH_KEY) ?? '{}')); } catch { return readBrushState({}); } });
  return [b, (change) => setB((was) => { const next = { ...was, ...change }; try { window.localStorage.setItem(BRUSH_KEY, JSON.stringify(next)); } catch { /* Not kept. */ } return next; })];
}

/** The pictures, newest first, each with a small picture of itself. */
const PAINT_TABS = [{ id: 'home', label: 'Draw', key: 'D' }, { id: 'select', label: 'Select', key: 'S' }, { id: 'adjust', label: 'Adjust', key: 'A' }, { id: 'image', label: 'Image', key: 'I' }] as const;
const OverItem = ({ children }: { children: ReactNode; priority?: string; menu?: MenuEntry[] }) => <span className="paint-over-item">{children}</span>;
function PaintTabs() {
  useToolbarTabs(PAINT_TABS);
  return null;
}
const barText = (label: string, title: string, onClick: () => void, disabled = false, pressed?: boolean) => (
  <button type="button" className="strip-btn bar-text-btn" title={title} disabled={disabled}
    {...(pressed === undefined ? {} : { 'aria-pressed': pressed })} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{label}</button>
);

export function PaintSidebar({ paint }: { paint: PaintState }) {
  const [query, setQuery] = useState('');
  const [making, setMaking] = useState(false);
  const [menu, setMenu] = useState<{ name: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const shown = query.trim() ? paint.list.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase())) : paint.list;
  const thumbs = useThumbs(paint);
  return (
    <AppSidebar label="Pictures" className="paint-side">
      <SideNew item="picture" onNew={() => setMaking(true)} />
      <SidebarSearch label="Search pictures" placeholder="Search pictures" value={query} onChange={setQuery} />
      <nav aria-label="Pictures">
        {query.trim() && shown.length === 0 && <p className="side-empty">No pictures match.</p>}
        {/* No "Pictures" heading under a panel already called Pictures; an empty list says nothing, the page does. */}
        {shown.length > 0 && <ul role="list" className="ui-side-list">
        {shown.map((p) => (
          <li key={p.name}>
            {renaming === p.name ? (
              <div className="list-row paint-row" data-renaming>
                <NameField label="Picture name" value={p.name} onDone={(n) => { setRenaming(null); if (n) void paint.rename(p.name, n); }} />
              </div>
            ) : (
              <button type="button" className="list-row paint-row" aria-current={paint.open?.name === p.name ? 'page' : undefined} onClick={() => void paint.openPicture(p.name)}
                onContextMenu={(e) => { e.preventDefault(); setMenu({ name: p.name, x: e.clientX, y: e.clientY }); }}
                onKeyDown={(e) => { if (e.key === 'F2') { e.preventDefault(); setRenaming(p.name); } }}>
                <span className="paint-thumb" aria-hidden="true">{thumbs(p) && <img src={thumbs(p)} alt="" />}</span>
                <span className="list-name">{p.name}</span>
                {p.width && p.height ? <span className="paint-size">{p.width} × {p.height}</span> : null}
              </button>
            )}
          </li>
        ))}
        </ul>}
      </nav>
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={menu.name} onClose={() => setMenu(null)} items={[
          { action: 'open', label: 'Open', run: () => void paint.openPicture(menu.name) },
          { action: 'rename', label: 'Rename', keys: 'F2', run: () => setRenaming(menu.name) },
          { action: 'delete', label: 'Delete', danger: true, separated: true, run: () => void paint.remove(menu.name) },
        ]} />,
        document.body,
      )}
      {making && <NewPicture paint={paint} onClose={() => setMaking(false)} />}
    </AppSidebar>
  );
}

const THUMBS = new Map<string, string>();
function useThumbs(paint: PaintState) {
  const [, setStamp] = useState(0);
  const key = paint.list.map((p) => `${p.name}@${p.modified}`).join('|');
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const p of paint.list) {
        const k = `${p.name}@${p.modified}`;
        if (THUMBS.has(k)) continue;
        const got = await window.mobius?.paint?.thumbnail(p.name).catch(() => null);
        if (!live) return;
        if (got && !isNotesFailure(got)) { THUMBS.set(k, `data:image/png;base64,${got.data}`); setStamp((n) => n + 1); }
      }
    })();
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (p: { name: string; modified: number }) => THUMBS.get(`${p.name}@${p.modified}`);
}

/** A name typed in place: Enter keeps it, Escape or leaving puts the old one back. */
function NameField({ label, value, onDone }: { label: string; value: string; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(value);
  const done = useRef(false);
  const finish = (name: string | null) => { if (done.current) return; done.current = true; onDone(name); };
  const keep = () => finish(text.trim() && text.trim() !== value ? text.trim() : null);
  return (
    <input className="paint-rename" aria-label={label} value={text} maxLength={120} autoFocus onFocus={(e) => e.currentTarget.select()} onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()} onBlur={keep}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); keep(); } else if (e.key === 'Escape') { e.preventDefault(); finish(null); } }} />
  );
}

/** New picture: a name and a size (a preset, or typed). */
function NewPicture({ paint, onClose }: { paint: PaintState; onClose: () => void }) {
  const [name, setName] = useState('Untitled picture');
  const [preset, setPreset] = useState(SIZES[0]!.id);
  const [w, setW] = useState(String(SIZES[0]!.width));
  const [h, setH] = useState(String(SIZES[0]!.height));
  const width = Math.round(Number(w)), height = Math.round(Number(h));
  const ok = width >= 1 && height >= 1 && width <= MAX_SIDE && height <= MAX_SIDE;
  const make = async () => { if (!ok) return; onClose(); await paint.create(name, width, height); };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="New picture" className="paint-new"
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={() => void make()}>Create</Button></>}>
      <TextField label="Name" value={name} maxLength={80} autoFocus onFocus={(e) => e.currentTarget.select()} onChange={setName} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void make(); } }} />
      <Select label="Size" value={preset} choices={[...SIZES.map((s) => ({ value: s.id, label: s.label })), { value: 'own', label: 'Your own size' }]}
        onChange={(v: string) => { setPreset(v); const s = SIZES.find((x) => x.id === v); if (s) { setW(String(s.width)); setH(String(s.height)); } }} />
      <div className="paint-new-size">
        <TextField label="Width" unit="px" inputMode="numeric" value={w} onChange={(v) => { setW(v.replace(/\D/g, '')); setPreset('own'); }} error={width > MAX_SIDE ? 'At most 8192.' : undefined} />
        <TextField label="Height" unit="px" inputMode="numeric" value={h} onChange={(v) => { setH(v.replace(/\D/g, '')); setPreset('own'); }} error={height > MAX_SIDE ? 'At most 8192.' : undefined} />
      </div>
    </Dialog>
  );
}

const ANCHORS: readonly [number, number, string][] = [[0, 0, 'Top left'], [0.5, 0, 'Top'], [1, 0, 'Top right'], [0, 0.5, 'Left'], [0.5, 0.5, 'Middle'], [1, 0.5, 'Right'], [0, 1, 'Bottom left'], [0.5, 1, 'Bottom'], [1, 1, 'Bottom right']];

/**
 * Canvas size (more or less room round the picture, kept where the anchor says) or Image size (the picture scaled,
 * its proportions kept unless unlinked).
 */
function SizeDialog({ paint, kind, onClose }: { paint: PaintState; kind: 'canvas' | 'image'; onClose: () => void }) {
  const open = paint.open!;
  const [w, setW] = useState(String(open.width));
  const [h, setH] = useState(String(open.height));
  const [linked, setLinked] = useState(kind === 'image');
  const [anchor, setAnchor] = useState(4);
  // Pixel art scaled up stays blocky: each pixel a square, no blending.
  const [sharp, setSharp] = useState(false);
  const width = Math.round(Number(w)), height = Math.round(Number(h));
  const ok = width >= 1 && height >= 1 && width <= MAX_SIDE && height <= MAX_SIDE && (width !== open.width || height !== open.height);
  const setWidth = (v: string) => { const d = v.replace(/\D/g, ''); setW(d); if (linked && Number(d)) setH(String(Math.max(1, Math.round((Number(d) * open.height) / open.width)))); };
  const setHeight = (v: string) => { const d = v.replace(/\D/g, ''); setH(d); if (linked && Number(d)) setW(String(Math.max(1, Math.round((Number(d) * open.width) / open.height)))); };
  const apply = () => {
    if (!ok) return;
    onClose();
    if (kind === 'image') {
      const k = width / open.width, kh = height / open.height;
      paint.resizePicture('Image size', width, height, (g, from) => { g.imageSmoothingEnabled = !sharp; g.drawImage(from, 0, 0, width, height); }, (t) => ({ ...t, x: t.x * k, y: t.y * kh, size: Math.max(4, t.size * Math.min(k, kh)) }));
      return;
    }
    const [ax, ay] = ANCHORS[anchor]!;
    const ox = Math.round((width - open.width) * ax), oy = Math.round((height - open.height) * ay);
    paint.resizePicture('Canvas size', width, height, (g, from, isMask) => {
      // New room on a mask shows the layer, as the rest of the mask's white does.
      if (isMask) { g.fillRect(0, 0, width, height); g.clearRect(ox, oy, open.width, open.height); }
      g.drawImage(from, ox, oy);
    }, (t) => ({ ...t, x: t.x + ox, y: t.y + oy }));
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={kind === 'canvas' ? 'Canvas size' : 'Image size'} className="paint-new"
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!ok} onClick={apply}>{kind === 'canvas' ? 'Change size' : 'Resize'}</Button></>}>
      <p className="paint-size-now">Now {open.width} × {open.height} px</p>
      <div className="paint-new-size">
        <TextField label="Width" unit="px" inputMode="numeric" value={w} autoFocus onFocus={(e) => e.currentTarget.select()} onChange={setWidth} error={width > MAX_SIDE ? 'At most 8192.' : undefined} />
        <TextField label="Height" unit="px" inputMode="numeric" value={h} onChange={setHeight} error={height > MAX_SIDE ? 'At most 8192.' : undefined} />
      </div>
      <Checkbox label="Keep proportions" checked={linked} onChange={setLinked} />
      {kind === 'image' && <Checkbox label="Keep pixels sharp" checked={sharp} onChange={setSharp} />}
      {kind === 'canvas' && (
        <div className="paint-anchor" role="radiogroup" aria-label="Anchor">
          {ANCHORS.map(([, , name], i) => <button key={name} type="button" role="radio" aria-checked={anchor === i} aria-label={name} title={name} className="paint-anchor-cell" onClick={() => setAnchor(i)} />)}
        </div>
      )}
    </Dialog>
  );
}

/** What drawing on a mouth changes besides the one seen. */
function usedOn(layers: readonly PaintLayer[], canvas: HTMLCanvasElement): string {
  const n = layers.filter((l) => l.cel && l.canvas === canvas).length;
  return n === 0 ? 'A mouth, not on any frame yet' : n === 1 ? 'Used once' : `Used ${n} times: a change shows on all of them`;
}

/** The open picture, with the Pictures and Layers panels, and the timeline under it when it is an animation. With none open there are no layers, so no Layers panel. */
export function PaintEditor({ paint, toVideo, listPanels, onOpenVoice }: { /** Opens Settings where who listens is chosen. */ onOpenVoice?: () => void; paint: PaintState; toVideo?: ToVideo; listPanels: readonly PanelSpec[] }) {
  const animated = !!paint.open?.animation;
  const timeline: PanelSpec = useMemo(() => ({ id: 'timeline', name: 'Timeline', dock: 'bottom', shown: true, size: 236, min: { height: 150 }, reveal: paint.revealTimeline, render: () => <PaintTimeline paint={paint} /> }), [paint]);
  const layersPanel: PanelSpec = useMemo(() => ({ id: 'layers', name: 'Layers', dock: 'right', shown: true, size: 280, render: () => <LayersPanel paint={paint} />, ...(animated ? { group: 'paint-side' } : {}) }), [paint, animated]);
  const voice = useVoiceWords(paint);
  const { reveal } = paint.mouthsPanel;
  const mouths: PanelSpec = useMemo(() => ({ id: 'mouths', name: 'Mouths', dock: 'right', size: 280, group: 'paint-side', reveal, render: () => <PaintMouths paint={paint} voice={voice} onOpenVoice={onOpenVoice} /> }), [paint, voice, onOpenVoice, reveal]);
  // A picture open is Paint's studio layout: the list of pictures steps aside, and Pictures in the tool row shows it.
  const aside = useListAside(listPanels);
  // In the new look the list stays: the left panel is there anyway, with the open work.
  const one = useOneBar();
  return <PanelLayout app="canvas" {...(paint.open ? { mode: 'edit' } : {})} panels={[...(paint.open && !one ? aside.panels : listPanels), ...(paint.open ? [layersPanel] : []), ...(animated ? [mouths, timeline] : [])]}><PaintPage paint={paint} toVideo={toVideo} onPictures={aside.show} /></PanelLayout>;
}

/** Opens a .psd (with its layers) or a PNG, JPEG or WebP (as one layer) as a new picture. */
async function openFile(paint: PaintState, file: File): Promise<void> {
  const name = file.name.replace(/\.[^.]+$/, '') || 'Opened picture';
  try {
    if (/\.psd$/i.test(file.name)) {
      const pic = await readPsdFile(await file.arrayBuffer());
      await paint.createFromLayers(name, pic.width, pic.height, canvasLayers(pic));
      return;
    }
    const bmp = await createImageBitmap(file).catch(() => { throw new Error('That file is not a picture Paint can open.'); });
    if (bmp.width > MAX_SIDE || bmp.height > MAX_SIDE) throw new Error(`That picture is ${bmp.width} × ${bmp.height}; Paint opens pictures up to ${MAX_SIDE} on a side.`);
    const c = blankCanvas(bmp.width, bmp.height);
    c.getContext('2d')!.drawImage(bmp, 0, 0);
    bmp.close();
    await paint.createFrom(name, c, undefined, 'Background');
  } catch (e) {
    paint.setMessage((e as Error).message);
  }
}

function PaintPage({ paint, toVideo, onPictures }: { paint: PaintState; toVideo?: ToVideo; /** Shows the list of pictures, put aside while one is open. */ onPictures: () => void }) {
  const [making, setMaking] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const onOpen = () => picker.current?.click();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || inField(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === 'n') { e.preventDefault(); setMaking(true); }
      if (k === 'o') { e.preventDefault(); picker.current?.click(); }
    };
    window.addEventListener('keydown', onKey);
    const stop = onCommand('new-picture', () => setMaking(true));
    return () => { window.removeEventListener('keydown', onKey); stop(); };
  }, []);
  // Edit › Undo and Redo in the title row's menus.
  useEffect(() => {
    // Undo is the canvas's own (it lets go of a transform first).
    const stopRedo = onCommand('redo', () => paint.redo());
    return () => { stopRedo(); };
  }, [paint]);
  return (
    <section className="paint-page" aria-label="Paint">
      {!paint.open && <AppMenu label="Paint" entries={fileEntries(paint, () => setMaking(true), onOpen)} />}
      <input ref={picker} type="file" hidden aria-label="Open PSD or image" accept=".psd,image/png,image/jpeg,image/webp"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void openFile(paint, f); }} />
      {paint.open ? <PaintCanvas paint={paint} toVideo={toVideo} onNew={() => setMaking(true)} onOpen={onOpen} onPictures={onPictures} /> : (
        <EmptyState app="canvas" title={paint.list.length ? 'No picture open' : 'No pictures yet'} line={paint.list.length ? 'Open one from Pictures, or start a new one.' : 'Start a picture to paint on, in layers.'}
          action={{ label: 'New picture', run: () => setMaking(true) }} />
      )}
      {paint.message && <p className="paint-message" role="status">{paint.message}</p>}
      {making && <NewPicture paint={paint} onClose={() => setMaking(false)} />}
    </section>
  );
}

/** The Canvas menu's picture rows: new, open, and export. */
const fileEntries = (paint: PaintState, onNew: () => void, onOpen: () => void, onExport?: () => void): MenuEntry[] => [
  { label: 'New picture…', keys: 'Ctrl+N', run: onNew },
  { label: 'Open PSD or image…', keys: 'Ctrl+O', run: onOpen },
  // Opened from Photo (Edit in Paint): kept beside that photo, over what was saved there before.
  ...(paint.open?.source ? [{ label: 'Save back to Photo', keys: 'Ctrl+S', separated: true, run: () => void paint.saveBack() }] : []),
  ...(onExport ? [{ label: 'Export…', disabled: !paint.open, separated: true, run: onExport }] : []),
  { label: 'Export as PNG to Photo', disabled: !paint.open, separated: !onExport, run: () => void paint.exportPicture('png') },
  { label: 'Export as JPEG to Photo', disabled: !paint.open, run: () => void paint.exportPicture('jpg') },
  { label: 'Save as Photoshop (.psd)', disabled: !paint.open, run: () => void paint.exportPsd() },
];

const EXPORT_KEY = 'mobius.paint.export';
const EXPORT_FORMATS: readonly { value: PaintExportFormat; label: string }[] = [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPEG' }, { value: 'webp', label: 'WebP' }];
const EXPORT_SCALES = ['0.25', '0.5', '1', '2'] as const;
/** Export As, as Photoshop's: the kind of picture, its size, and whether it goes to Photo or to a file in Exports. */
function ExportDialog({ paint, onClose }: { paint: PaintState; onClose: () => void }) {
  const open = paint.open!;
  const was = (() => { try { return JSON.parse(localStorage.getItem(EXPORT_KEY) ?? '{}') as { format?: string; scale?: string; to?: string }; } catch { return {}; } })();
  const [format, setFormat] = useState<PaintExportFormat>(EXPORT_FORMATS.some((f) => f.value === was.format) ? was.format as PaintExportFormat : 'png');
  const [scale, setScale] = useState<(typeof EXPORT_SCALES)[number]>(EXPORT_SCALES.includes(was.scale as never) ? was.scale as (typeof EXPORT_SCALES)[number] : '1');
  const [to, setTo] = useState<'photo' | 'file'>(was.to === 'file' ? 'file' : 'photo');
  const [busy, setBusy] = useState(false);
  const size = (x: string) => `${Math.max(1, Math.round(open.width * +x))} × ${Math.max(1, Math.round(open.height * +x))}`;
  const go = async () => {
    localStorage.setItem(EXPORT_KEY, JSON.stringify({ format, scale, to }));
    setBusy(true);
    const done = await paint.exportPicture(format, { scale: +scale, to });
    setBusy(false);
    if (done) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Export" description="The picture flattened, its layers merged."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={busy} onClick={() => void go()}>{busy ? 'Exporting…' : 'Export'}</Button></>}>
      <div className="paint-export">
        <div className="paint-export-row"><span>Format</span><Segmented<PaintExportFormat> label="Format" wide value={format} onChange={setFormat} choices={EXPORT_FORMATS} /></div>
        <Select label="Size" value={scale} onChange={setScale} choices={EXPORT_SCALES.map((x) => ({ value: x, label: `${+x * 100}% (${size(x)} px)` }))} />
        <div className="paint-export-row"><span>Save to</span><Segmented<'photo' | 'file'> label="Save to" wide value={to} onChange={setTo} choices={[{ value: 'photo', label: 'Photo' }, { value: 'file', label: 'A file in Exports' }]} /></div>
        {format === 'jpg' && <p className="paint-size-now">JPEG has no see-through parts: they come out white.</p>}
      </div>
    </Dialog>
  );
}

/** The picture itself: drawn at the view's zoom, painted on with the pointer (a pen's pressure sets the width). */
function PaintCanvas({ paint, toVideo, onNew, onOpen, onPictures }: { paint: PaintState; toVideo?: ToVideo; onNew: () => void; onOpen: () => void; onPictures: () => void }) {
  const one = useOneBar();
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
  const setSymmetry = (v: Symmetry) => { setSymmetryState(v); try { window.localStorage.setItem(SYM_KEY, v); } catch { /* Not kept. */ } };
  // Perspective guides for the brush and eraser: their points and whether strokes snap, remembered between pictures.
  const [persp, setPerspState] = useState<Perspective>(() => { try { return readPerspective(JSON.parse(window.localStorage.getItem(PERSP_KEY) ?? 'null')); } catch { return PERSPECTIVE_OFF; } });
  const setPersp = (v: Perspective) => { setPerspState(v); try { window.localStorage.setItem(PERSP_KEY, JSON.stringify(v)); } catch { /* Not kept. */ } };
  // Symmetry and perspective, in one menu: the toolbar says which are on.
  const guideWords = [symmetry !== 'off' ? SYMMETRY_WORDS[symmetry] : '', persp.kind !== 'off' ? PERSPECTIVE_WORDS[persp.kind] : ''].filter(Boolean).join(', ') || 'Guides';
  const guideRows: MenuEntry[] = [
    ...SYMMETRIES.map((x) => ({ label: x.label, checked: symmetry === x.value, run: () => setSymmetry(x.value) })),
    ...PERSPECTIVES.map((x, i) => ({ label: x.label, separated: i === 0, checked: persp.kind === x.value, run: () => setPersp(withKind(persp, x.value)) })),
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
  const stroke = useRef<{ layer: PaintLayer; canvas: HTMLCanvasElement; last: Dab; carry: number; bounds: { x0: number; y0: number; x1: number; y1: number }; erase: boolean; brush: LoadedBrush; alpha: number; pen: boolean; size: number; raw: Dab; onMask: boolean; clone?: { from: HTMLCanvasElement; dx: number; dy: number }; heal?: boolean; media?: MediaRun; sym?: Symmetry; persp?: { from: { x: number; y: number }; guides: Guide[]; guide: Guide | null }; smudge?: { data: ImageData; before: Uint8ClampedArray; carried: Carried | null; R: number; hardness: number; strength: number; inside: Uint8ClampedArray | null; liquify?: { mode: LiquifyMode; from: { x: number; y: number } | null; reverse: boolean; timer: number } }; path?: { x: number; y: number }[]; shape?: QuickShape; /** Where it has gone, for what the drawing is made of. */ trail?: MarkPoint[] } | null>(null);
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
  const grad = useRef<{ layer: PaintLayer; canvas: HTMLCanvasElement; a: { x: number; y: number }; b: { x: number; y: number }; alpha: number; erase: boolean; onMask: boolean } | null>(null);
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
  const fit = useCallback(() => {
    if (!box.w || !box.h) return;
    const z = fitZoom(open.width, open.height, box.w, box.h);
    const v = { zoom: z, x: (box.w - open.width * z) / 2, y: (box.h - open.height * z) / 2 };
    fitView.current = v;
    setView(v);
  }, [box.w, box.h, open.width, open.height]);
  // While the view is still as fitted (not zoomed or moved since), it fits again when the view's size changes: a
  // picture opened while Paint was out of sight (Edit in Paint from Photo) is fitted to the room it then gets.
  const fitView = useRef<typeof view | null>(null);
  useEffect(() => { if (box.w && view === fitView.current) fit(); }, [box.w, box.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const fitted = useRef<string | null>(null);
  // Fitted again when another picture opens or this one changes size (crop, canvas size).
  const fitKey = `${open.name}:${open.width}x${open.height}`;
  useEffect(() => { if (box.w && fitted.current !== fitKey) { fitted.current = fitKey; fit(); } }, [box.w, fitKey, fit]);
  /** Zooms to `z`, keeping the picture's point under (`sx`, `sy`) of the view where it is. */
  const zoomTo = useCallback((z: number, sx = box.w / 2, sy = box.h / 2) => {
    setView((v) => { const nz = clampZoom(z); const px = (sx - v.x) / v.zoom, py = (sy - v.y) / v.zoom; return { zoom: nz, x: sx - px * nz, y: sy - py * nz }; });
  }, [box.w, box.h]);

  // Animation (paint-timeline.ts): the drawings on the frame showing, with the ones either side of it in the same row
  // faint behind (onion skin). While it plays, a drawing held for several frames is drawn once.
  const anim = open.animation ?? null;
  const playing = usePlaying(paint.playhead);
  const starts = useMemo(() => (anim && playing ? runsOf(paint.layers, lengthOf(paint.layers, anim.length)).map((r) => r.at) : []), [anim, playing, paint.layers]);
  const frameNow = useFrame(paint.playhead, (f) => (starts.length ? starts.reduce((was, at) => (at <= f ? at : was), 1) : f));
  // A mouth being drawn shows on the frame in place of its row's own, over another one, faint.
  const posing = !playing && layer?.pose && !layer.cel ? layer : null;
  const onionOn = !!anim && !playing && (!!layer?.cel || !!posing) && anim.before + anim.after > 0;
  const viewLayers = useMemo(() => {
    if (!anim) return paint.layers.filter((l) => !isMaster(l));
    const now = layersAt(paint.layers, frameNow, posing?.id);
    if (!onionOn || !layer) return now;
    if (posing) {
      const others = paint.layers.filter((l) => isMaster(l) && l !== posing && rowOf(l) === rowOf(posing) && paint.isDrawn(l.canvas));
      const other = others.find((l) => l.pose === 'rest') ?? others[others.length - 1];
      const at = now.indexOf(posing);
      return other ? [...now.slice(0, at + 1), { ...other, canvas: tinted(other.canvas, -1, paint.stampOf(other.canvas)), opacity: onionAlpha(1), clip: false }, ...now.slice(at + 1)] : now;
    }
    const row = rowOf(layer);
    const ghosts = onionOf(paint.layers, row, frameNow, anim.before, anim.after).sort((a, b) => a.away - b.away)
      .map(({ layer: l, side, away }): PaintLayer => ({ ...l, canvas: tinted(l.canvas, side, paint.stampOf(l.canvas)), opacity: l.opacity * onionAlpha(away), blend: 'source-over', style: null, adjust: null, clip: false }));
    // Under the row's own drawing, and under what that is clipped to.
    let at = now.findIndex((l) => l.cel && rowOf(l) === row);
    while (now[at]?.clip) at += 1;
    return [...now.slice(0, at + 1), ...ghosts, ...now.slice(at + 1)];
  }, [anim, frameNow, onionOn, layer, paint.layers, paint.version]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The picture without onion skin, for what reads its colors: only what is really on this frame counts. */
  const asKept = () => (onionOn ? composite(layersAt(paint.layers, frameNow, posing?.id), open.width, open.height, undefined, undefined, paint.version) : flat.current);
  const toggleAnimation = () => { if (anim) paint.stopAnimation(); else paint.startAnimation(); };

  // Drawing: the picture flattened (again only when its pixels change), then put on screen at the view.
  const draw = useCallback(() => {
    const c = screen.current;
    if (!c || !box.w) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(box.w * dpr) || c.height !== Math.round(box.h * dpr)) { c.width = Math.round(box.w * dpr); c.height = Math.round(box.h * dpr); }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, box.w, box.h);
    const v = viewRef.current;
    const s = stroke.current ?? grad.current;
    const L = lift.current;
    const reuse = flat.current?.width === open.width && flat.current.height === open.height ? flat.current : undefined;
    const T = typingRef.current, D = textDrag.current;
    flat.current = composite(viewLayers, open.width, open.height, reuse, T?.id ? {
      // The words being typed show in the text box over the picture, not twice.
      id: T.id,
      draw: () => undefined,
    } : D ? {
      id: D.id,
      draw: (fg, l) => { fg.globalAlpha = l.opacity; fg.globalCompositeOperation = l.blend; fg.drawImage(masked(l, textCanvas(D.spec, open.width, open.height)), 0, 0); },
    } : L ? {
      id: L.layer.id,
      draw: (fg, l) => {
        // The layer without the lifted pixels, and them where they are going.
        const tmp = blankCanvas(open.width, open.height);
        const tg = tmp.getContext('2d')!;
        tg.drawImage(L.base, 0, 0);
        tg.save();
        applyPlacement(tg, L.t, L.src.w, L.src.h);
        tg.imageSmoothingQuality = 'high';
        tg.drawImage(L.content, 0, 0);
        tg.restore();
        fg.globalAlpha = l.opacity; fg.globalCompositeOperation = l.blend;
        fg.drawImage(masked(l, tmp), 0, 0);
      },
    } : s ? (() => {
      // The layer's pixels (or its mask) with the stroke on it so far.
      const stroked = (on: HTMLCanvasElement) => {
        const tmp = blankCanvas(open.width, open.height);
        const tg = tmp.getContext('2d')!;
        tg.drawImage(on, 0, 0);
        tg.globalAlpha = s.alpha;
        tg.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
        tg.drawImage('clone' in s && s.clone ? cloned(s.canvas, s.clone) : s.canvas, 0, 0);
        return tmp;
      };
      return {
        id: s.layer.id,
        // On a mask, the layer is joined as ever with the mask as it is so far (an adjustment layer too).
        asLayer: s.onMask ? (l: PaintLayer) => (l.mask ? { ...l, mask: stroked(l.mask), maskOff: false } : null) : undefined,
        draw: (fg: CanvasRenderingContext2D, l: PaintLayer) => { fg.globalAlpha = l.opacity; fg.globalCompositeOperation = l.blend; fg.drawImage(masked(l, stroked(l.canvas)), 0, 0); },
      };
    })() : undefined, paint.version);
    const w = open.width * v.zoom, h = open.height * v.zoom;
    // See-through parts show a checkerboard, as every paint app does.
    g.save();
    g.beginPath(); g.rect(v.x, v.y, w, h); g.clip();
    const cell = 8;
    g.fillStyle = '#ffffff'; g.fillRect(v.x, v.y, w, h);
    g.fillStyle = '#e6e6e6';
    for (let y = Math.max(0, Math.floor(-v.y / cell)) * cell; y < Math.min(h, box.h - v.y); y += cell) {
      for (let x = Math.max(0, Math.floor(-v.x / cell)) * cell + ((y / cell) % 2) * cell; x < Math.min(w, box.w - v.x); x += cell * 2) g.fillRect(v.x + x, v.y + y, cell, cell);
    }
    g.imageSmoothingEnabled = v.zoom < 2;
    g.imageSmoothingQuality = 'high';
    g.drawImage(flat.current, v.x, v.y, w, h);
    // The painting being made, over the picture it is made from.
    if (painting.current) g.drawImage(painting.current.canvas, v.x, v.y, w, h);
    // The pixel grid, close up (pixel art).
    if (grid && v.zoom >= GRID_ZOOM) {
      g.beginPath();
      const x0 = Math.max(0, Math.floor(-v.x / v.zoom)), x1 = Math.min(open.width, Math.ceil((box.w - v.x) / v.zoom));
      const y0 = Math.max(0, Math.floor(-v.y / v.zoom)), y1 = Math.min(open.height, Math.ceil((box.h - v.y) / v.zoom));
      for (let x = x0; x <= x1; x++) { const sx = Math.round(v.x + x * v.zoom) + 0.5; g.moveTo(sx, v.y + y0 * v.zoom); g.lineTo(sx, v.y + y1 * v.zoom); }
      for (let y = y0; y <= y1; y++) { const sy = Math.round(v.y + y * v.zoom) + 0.5; g.moveTo(v.x + x0 * v.zoom, sy); g.lineTo(v.x + x1 * v.zoom, sy); }
      g.lineWidth = 1; g.strokeStyle = 'rgba(128,128,128,0.35)'; g.stroke();
    }
    g.restore();
    const scr = (x: number, y: number): [number, number] => [v.x + x * v.zoom, v.y + y * v.zoom];
    const ants = (path: () => void) => {
      g.save();
      g.lineWidth = 1;
      g.setLineDash([]); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); path(); g.stroke();
      g.setLineDash([4, 4]); g.strokeStyle = 'rgba(0,0,0,0.9)'; g.beginPath(); path(); g.stroke();
      g.restore();
    };
    // The selection's outline, at the view's zoom.
    const cur = selRef.current;
    if (cur && !L) {
      g.save();
      g.translate(v.x, v.y); g.scale(v.zoom, v.zoom);
      g.lineWidth = 1 / v.zoom;
      // The outline is many short pieces, so a dash pattern would start again on each: diagonal black and white
      // stripes laid over the view give the marching-ants look whatever the pieces.
      const ants = antsPattern(g);
      ants.setTransform(new DOMMatrix().scale(1 / v.zoom).translate(-v.x, -v.y));
      g.strokeStyle = ants; g.stroke(outlineOf(cur));
      g.restore();
    }
    // A selection being drawn.
    const d = draft.current;
    if (d && d.points.length) {
      const [a, b] = [d.points[0]!, d.points[d.points.length - 1]!];
      ants(() => {
        if (d.shape === 'lasso') d.points.forEach(([x, y], i) => { const [px, py] = scr(x, y); if (i) g.lineTo(px, py); else g.moveTo(px, py); });
        else {
          const [x0, y0] = scr(Math.min(a[0], b[0]), Math.min(a[1], b[1])), [x1, y1] = scr(Math.max(a[0], b[0]), Math.max(a[1], b[1]));
          if (d.shape === 'rect') g.rect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0);
          else g.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, Math.PI * 2);
        }
      });
    }
    // The gradient's line while it is dragged.
    const gr = grad.current;
    if (gr) ants(() => { const [ax, ay] = scr(gr.a.x, gr.a.y), [bx, by] = scr(gr.b.x, gr.b.y); g.moveTo(ax, ay); g.lineTo(bx, by); });
    // The transform's box and handles.
    if (L) {
      const c = cornersOf(L.t, L.src.w, L.src.h).map(([x, y]) => scr(x, y));
      ants(() => { c.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); });
      g.save();
      g.fillStyle = '#ffffff'; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.lineWidth = 1;
      for (const [hx, hy] of HANDLES) { const [x, y] = along(c, hx, hy); g.fillRect(x - 4, y - 4, 8, 8); g.strokeRect(x - 3.5, y - 3.5, 7, 7); }
      g.restore();
    }
    // The path the in-between drawings go along, a dot for each: drag one to bend it.
    const B = paint.between?.kind === 'between' ? paint.between : null;
    if (B && !paint.playhead.playing) {
      const at = (u: number) => { const [x, y] = onPath(B.motion, B.mid, u); return scr(x, y); };
      g.save();
      for (const [c, width] of [['rgba(0,0,0,0.45)', 3.5], ['rgba(255,255,255,0.95)', 1.5]] as const) {
        g.strokeStyle = c; g.lineWidth = width; g.beginPath();
        for (let i = 0; i <= 32; i++) g.lineTo(...at(i / 32));
        g.stroke();
      }
      g.lineWidth = 1.5;
      for (let i = 0; i <= B.count + 1; i++) {
        const end = i === 0 || i > B.count, now = !end && B.ids[i - 1] === paint.current;
        g.fillStyle = end ? '#d9582b' : now ? '#1b1b1a' : '#ffffff'; g.strokeStyle = end || now ? '#ffffff' : 'rgba(0,0,0,0.75)';
        g.beginPath(); g.arc(...at(end ? (i ? 1 : 0) : howFar(i, B.count, B.ease)), end ? 6 : 4.5, 0, Math.PI * 2); g.fill(); g.stroke();
      }
      g.restore();
    }
    // The brush's outline where the pointer is.
    const p = pointer.current;
    // Where the clone stamp copies from.
    if (p && shownTool === 'clone') {
      const off = cloneOffset.current, from = cloneFrom.current;
      const src = off ? { x: p.x - off.dx * v.zoom, y: p.y - off.dy * v.zoom } : from ? { x: v.x + from.x * v.zoom, y: v.y + from.y * v.zoom } : null;
      if (src) {
        g.save();
        g.lineWidth = 1;
        for (const [c, o] of [['rgba(255,255,255,0.95)', 1], ['rgba(0,0,0,0.85)', 0]] as const) {
          g.strokeStyle = c; g.beginPath();
          g.moveTo(src.x - 8 + o, src.y + o); g.lineTo(src.x + 8 + o, src.y + o); g.moveTo(src.x + o, src.y - 8 + o); g.lineTo(src.x + o, src.y + 8 + o);
          g.stroke();
        }
        g.restore();
      }
    }
    // Symmetry's lines, faint and dashed, while the brush or eraser is out.
    if ((shownTool === 'brush' || shownTool === 'eraser') && symmetry !== 'off') {
      g.save();
      g.beginPath(); g.rect(v.x, v.y, open.width * v.zoom, open.height * v.zoom); g.clip();
      g.lineWidth = 1; g.setLineDash([6, 6]);
      for (const [c, off] of [['rgba(255,255,255,0.7)', 6], ['rgba(0,0,0,0.45)', 0]] as const) {
        g.strokeStyle = c; g.lineDashOffset = off; g.beginPath();
        for (const [x1, y1, x2, y2] of symmetryGuides(symmetry, open.width, open.height)) { g.moveTo(v.x + x1 * v.zoom, v.y + y1 * v.zoom); g.lineTo(v.x + x2 * v.zoom, v.y + y2 * v.zoom); }
        g.stroke();
      }
      g.restore();
    }
    // Perspective: faint lines fanning out of each vanishing point, the horizon a little stronger, and the points as
    // handles to drag (they may sit past the picture's edges).
    if ((shownTool === 'brush' || shownTool === 'eraser') && persp.kind !== 'off') {
      const guides = perspectiveGuides(persp, open.width, open.height);
      g.save();
      g.beginPath(); g.rect(v.x, v.y, open.width * v.zoom, open.height * v.zoom); g.clip();
      g.lineWidth = 1;
      guides.forEach(([x1, y1, x2, y2], i) => {
        for (const [c, o] of [['rgba(255,255,255,0.35)', 1], [i === 0 ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.22)', 0]] as const) {
          g.strokeStyle = c; g.beginPath();
          g.moveTo(v.x + x1 * v.zoom + o, v.y + y1 * v.zoom + o); g.lineTo(v.x + x2 * v.zoom + o, v.y + y2 * v.zoom + o);
          g.stroke();
        }
      });
      g.restore();
      for (const q of pointsIn(persp, open.width, open.height)) {
        const [hx, hy] = scr(q.x, q.y);
        g.lineWidth = 1.5;
        g.fillStyle = 'rgba(255,255,255,0.95)'; g.strokeStyle = 'rgba(0,0,0,0.7)';
        g.beginPath(); g.arc(hx, hy, 5.5, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = 'rgba(0,0,0,0.7)'; g.beginPath(); g.arc(hx, hy, 1.6, 0, Math.PI * 2); g.fill();
      }
    }
    if (p && pixelBrush && (shownTool === 'brush' || shownTool === 'eraser')) {
      // The Pixel brush shows the whole pixels it will paint.
      const q = pixelSquare((p.x - v.x) / v.zoom, (p.y - v.y) / v.zoom, size);
      const [sx, sy] = scr(q.x, q.y), side = q.w * v.zoom;
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(0,0,0,0.6)'; g.strokeRect(Math.round(sx) - 0.5, Math.round(sy) - 0.5, side + 1, side + 1);
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.strokeRect(Math.round(sx) + 0.5, Math.round(sy) + 0.5, Math.max(0, side - 1), Math.max(0, side - 1));
    } else if (p && (shownTool === 'brush' || shownTool === 'eraser' || shownTool === 'smudge' || shownTool === 'liquify' || shownTool === 'clone' || shownTool === 'heal')) {
      const r = Math.max(1.5, (size * v.zoom) / 2);
      g.lineWidth = 1;
      g.strokeStyle = 'rgba(0,0,0,0.55)'; g.beginPath(); g.arc(p.x, p.y, r + 0.5, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.9)'; g.beginPath(); g.arc(p.x, p.y, Math.max(0.5, r - 0.5), 0, Math.PI * 2); g.stroke();
    }
  }, [box.w, box.h, open.width, open.height, paint.layers, viewLayers, paint.version, shownTool, size, pixelBrush, sel, lifting, typing, symmetry, persp, grid]);
  const frame = useRef(0);
  // The frame draws with the newest `draw`, so a change made since asking (new layers, say) isn't drawn over.
  const drawRef = useRef(draw);
  drawRef.current = draw;
  const redraw = useCallback(() => { if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; drawRef.current(); }); }, []);
  useEffect(() => { draw(); }, [draw, view, paint.version]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  /** A pointer's place on the canvas (`sx`, `sy`, before the view's turn) and in the picture (`x`, `y`). */
  const toPicture = (e: { clientX: number; clientY: number }) => {
    const c = screen.current!;
    const r = host.current!.getBoundingClientRect();
    const v = viewRef.current;
    const [dx, dy] = unturn(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
    const sx = c.offsetWidth / 2 + dx, sy = c.offsetHeight / 2 + dy;
    return { sx, sy, x: (sx - v.x) / v.zoom, y: (sy - v.y) / v.zoom };
  };
  /** A screen movement as it is on the turned canvas. */
  const unturn = (dx: number, dy: number): [number, number] => {
    const a = (-angleRef.current * Math.PI) / 180;
    return a === 0 ? [dx, dy] : [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
  };
  /** The in-between drawing (from 1) whose dot on the path is under a place on the screen; 0 for none. */
  const bending = useRef(0);
  const betweenDot = (sx: number, sy: number): number => {
    const B = paint.between?.kind === 'between' ? paint.between : null, v = viewRef.current;
    if (!B) return 0;
    for (let i = 1; i <= B.count; i++) {
      const [x, y] = onPath(B.motion, B.mid, howFar(i, B.count, B.ease));
      if (Math.hypot(v.x + x * v.zoom - sx, v.y + y * v.zoom - sy) <= HANDLE_REACH) return i;
    }
    return 0;
  };
  /** QuickShape: the stroke so far put back as the clean shape it was meant to be. */
  const drawShape = (s: NonNullable<typeof stroke.current>) => {
    if (!s.shape) return;
    s.canvas.getContext('2d')!.clearRect(0, 0, open.width, open.height);
    s.media?.stroke.clear();
    s.bounds = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    const width = s.raw.width, pressure = s.raw.pressure;
    const pts = shapePath(s.shape, 2);
    if (s.trail) s.trail = pts.map((q) => [q.x, q.y, width, pressure ?? 1]);
    let last: Dab = { ...pts[0]!, width, pressure }, carry = 0;
    stamp(s, dabsAlong(last, last, 0, s.brush.settings.spacing).dabs);
    for (const q of pts.slice(1)) {
      const to: Dab = { ...q, width, pressure };
      const along = dabsAlong(last, to, carry, s.brush.settings.spacing);
      stamp(s, along.dabs);
      carry = along.carry; last = to;
    }
    s.last = last;
    redraw();
  };
  const pick = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= open.width || y >= open.height) return;
    const from = asKept();
    if (!from) return;
    const d = from.getContext('2d')!.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
    if (d[3]! > 0) setBrush({ color: hexOf(d[0]!, d[1]!, d[2]!) });
  };
  const stamp = (s: NonNullable<typeof stroke.current>, dabs: readonly Dab[]) => {
    const S = s.smudge;
    if (S) {
      // Smudge changes the layer as it goes: each dab drags what the brush carries on to the next.
      let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
      for (const d of dabs) {
        const L = S.liquify;
        if (L) {
          // Liquify moves the pixels under each dab: push by the way from the dab before, the rest about its centre.
          const b = liquifyDab(S.data.data, S.data.width, S.data.height, L.mode, { x: d.x, y: d.y, r: d.width / 2 }, L.from, S.hardness, S.strength, S.inside, L.reverse);
          L.from = { x: d.x, y: d.y };
          if (b) box = box ? { x0: Math.min(box.x0, b.x0), y0: Math.min(box.y0, b.y0), x1: Math.max(box.x1, b.x1), y1: Math.max(box.y1, b.y1) } : b;
          continue;
        }
        const r = smudgeDab(S.data.data, S.data.width, S.data.height, S.carried, { x: d.x, y: d.y, r: d.width / 2 }, S.R, S.hardness, S.strength, S.inside);
        S.carried = r.carried;
        if (r.box) box = box ? { x0: Math.min(box.x0, r.box.x0), y0: Math.min(box.y0, r.box.y0), x1: Math.max(box.x1, r.box.x1), y1: Math.max(box.y1, r.box.y1) } : r.box;
      }
      if (!box) return;
      s.layer.canvas.getContext('2d')!.putImageData(S.data, 0, 0, box.x0, box.y0, box.x1 - box.x0 + 1, box.y1 - box.y0 + 1);
      s.bounds.x0 = Math.min(s.bounds.x0, box.x0); s.bounds.y0 = Math.min(s.bounds.y0, box.y0);
      s.bounds.x1 = Math.max(s.bounds.x1, box.x1 + 1); s.bounds.y1 = Math.max(s.bounds.y1, box.y1 + 1);
      return;
    }
    const sg = s.canvas.getContext('2d')!;
    const all = s.sym ? symmetric(dabs, s.sym, open.width, open.height) : dabs;
    const b = s.media ? runMedia(sg, s.media, s.brush.settings, all, dabs.length ? all.length / dabs.length : 1) : stampDabs(sg, s.brush, all);
    if (b) painted(s, b);
  };
  /** What a stroke has just laid: kept inside the selection, and counted in its bounds. */
  const painted = (s: NonNullable<typeof stroke.current>, b: { x0: number; y0: number; x1: number; y1: number }) => {
    const sg = s.canvas.getContext('2d')!;
    // Painting keeps inside the selection.
    if (selRef.current && b.x1 > b.x0) clipTo(sg, selRef.current, { x: Math.floor(b.x0), y: Math.floor(b.y0), w: Math.ceil(b.x1 - b.x0) + 2, h: Math.ceil(b.y1 - b.y0) + 2 });
    s.bounds.x0 = Math.min(s.bounds.x0, b.x0); s.bounds.y0 = Math.min(s.bounds.y0, b.y0);
    s.bounds.x1 = Math.max(s.bounds.x1, b.x1); s.bounds.y1 = Math.max(s.bounds.y1, b.y1);
  };
  /** The stroke on to `to`: through the stabiliser (unless `exact`), then dabs spaced along the way. */
  const lineTo = (s: NonNullable<typeof stroke.current>, to: Dab, exact = false) => {
    const at = exact ? to : { ...to, ...stabilise(s.last, to, s.brush.settings.stabiliser) };
    const along = dabsAlong(s.last, at, s.carry, s.smudge ? Math.min(s.brush.settings.spacing, SMUDGE_SPACING) : s.brush.settings.spacing);
    stamp(s, along.dabs);
    s.carry = along.carry;
    s.last = at;
    s.trail?.push([at.x, at.y, at.width, at.pressure ?? 1]);
  };
  /** The line just drawn as a drawing keeps it, and its copies when the brush is mirrored. */
  const linesOf = (s: NonNullable<typeof stroke.current>): LineMark[] => {
    const points = simplify(s.trail!, 0.25);
    const { stabiliser: _s, ...settings } = s.brush.settings;
    const line = { kind: 'line' as const, brush: { ...settings, stabiliser: 0 }, color: s.brush.color, alpha: s.alpha, erase: s.erase };
    if (!s.sym) return [{ ...line, points }];
    const all = points.map(([x, y, width, pressure]) => symmetric([{ x, y, width, pressure }], s.sym!, open.width, open.height));
    return all[0]!.map((_, i) => ({ ...line, points: all.map((c) => [c[i]!.x, c[i]!.y, c[i]!.width, c[i]!.pressure ?? 1] as const) }));
  };
  /** Whether the marked layer can be changed now; says why not when it can't. */
  const usable = (l: PaintLayer | null): l is PaintLayer => {
    if (!l) return false;
    if (anim && l.cel && !covers(l.cel, paint.playhead.frame)) { paint.setMessage(`There is no drawing on frame ${paint.playhead.frame} yet. Draw there with the brush, or press N.`); return false; }
    if (!l.visible || l.locked) { paint.setMessage(l.locked ? `${l.name} is locked.` : `${l.name} is hidden: show it to change it.`); return false; }
    if (l.adjust && !l.mask) { paint.setMessage(`${l.name} is an adjustment layer: add a mask to paint where it applies.`); return false; }
    if (l.text && !(paint.editMask && l.mask)) { paint.setMessage(`${l.name} is text: edit it with the Text tool, or right-click it in Layers and choose Turn into pixels to paint on it.`); return false; }
    return true;
  };
  /** The clone stamp's copy: the layer as it was, moved by the offset, kept only where the stroke went. */
  const cloned = (mask: HTMLCanvasElement, c: { from: HTMLCanvasElement; dx: number; dy: number }) => {
    const out = blankCanvas(open.width, open.height);
    const og = out.getContext('2d')!;
    og.drawImage(c.from, c.dx, c.dy);
    og.globalCompositeOperation = 'destination-in';
    og.drawImage(mask, 0, 0);
    return out;
  };
  // Text: typing on the picture, then kept as a text layer.
  const commitTyping = () => {
    const t = typingRef.current;
    if (!t) return;
    typingRef.current = null;
    setTyping(null);
    const blank = !t.spec.text.trim();
    if (t.id === null) { if (!blank) paint.addTextLayer(t.spec); }
    else if (blank) paint.deleteLayer(t.id);
    else {
      const was = paint.layers.find((l) => l.id === t.id)?.text;
      if (was && JSON.stringify(was) !== JSON.stringify(t.spec)) paint.setTextLayer(t.id, t.spec);
    }
    redraw();
  };
  /** The top text layer whose words are under (`x`, `y`). */
  const textAt = (x: number, y: number) => paint.layers.find((l) => {
    if (!l.text || !l.visible) return false;
    const b = textBox(l.text);
    return x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 4;
  });
  /** Draws `over` on to `target` (inside `area`) as one step that can be undone. */
  const commitOver = (target: PaintLayer, over: HTMLCanvasElement, alpha: number, erase: boolean, area: { x0: number; y0: number; x1: number; y1: number }, label: string, onMask = false, remark?: (was: readonly Mark[]) => readonly Mark[] | null) => {
    const r = clipRect(area, open.width, open.height);
    if (!r) { redraw(); return; }
    const pixels = onMask && target.mask ? target.mask : target.canvas;
    const g = pixels.getContext('2d')!;
    const before = g.getImageData(r.x, r.y, r.w, r.h);
    g.save();
    g.globalAlpha = alpha;
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    g.drawImage(over, 0, 0);
    g.restore();
    const after = g.getImageData(r.x, r.y, r.w, r.h);
    paint.recordPixels(target, r.x, r.y, before, after, pixels === target.canvas ? label : `${label} on mask`, pixels, pixels === target.canvas ? remark : undefined);
  };
  /** Whether painting goes on the marked layer's mask: then the brush hides the layer and the eraser shows it again. */
  const onMask = !!(layer?.mask && (paint.editMask || layer.adjust));
  const boxArea = (b: Box) => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h });
  const whole = () => ({ x0: 0, y0: 0, x1: open.width, y1: open.height });

  // Moving and transforming: the pixels are lifted off the layer, placed, then put down as one step.
  const beginLift = (label: string): Lift | null => {
    if (lift.current) return lift.current;
    if (!usable(layer)) return null;
    const W = open.width, H = open.height;
    const s = selRef.current;
    const src = s ? s.bounds : alphaBounds(layer.canvas.getContext('2d')!.getImageData(0, 0, W, H).data, W, H);
    if (!src) { paint.setMessage(`${layer.name} has nothing on it to move.`); return null; }
    const content = blankCanvas(src.w, src.h);
    const cg = content.getContext('2d')!;
    cg.drawImage(layer.canvas, -src.x, -src.y);
    let mask: HTMLCanvasElement | null = null;
    if (s) {
      cg.globalCompositeOperation = 'destination-in'; cg.drawImage(s.mask, -src.x, -src.y);
      mask = blankCanvas(src.w, src.h); mask.getContext('2d')!.drawImage(s.mask, -src.x, -src.y);
    }
    const base = blankCanvas(W, H);
    const bg = base.getContext('2d')!;
    bg.drawImage(layer.canvas, 0, 0);
    bg.globalCompositeOperation = 'destination-out';
    if (s) bg.drawImage(s.mask, 0, 0); else bg.fillRect(src.x, src.y, src.w, src.h);
    const L: Lift = { layer, base, content, mask, src, t: placementOf(src), label };
    lift.current = L;
    setLifting(L.t);
    return L;
  };
  const place = (t: Placement) => { const L = lift.current; if (!L) return; L.t = t; setLifting(t); redraw(); };
  const cancelLift = () => { lift.current = null; grab.current = null; setLifting(null); redraw(); };
  const commitLift = () => {
    const L = lift.current;
    if (!L) return;
    lift.current = null; grab.current = null; setLifting(null);
    if (isUnmoved(L.t, L.src)) { redraw(); return; }
    const pb = placedBounds(L.t, L.src.w, L.src.h);
    const r = clipRect({ x0: Math.min(L.src.x, pb.x), y0: Math.min(L.src.y, pb.y), x1: Math.max(L.src.x + L.src.w, pb.x + pb.w), y1: Math.max(L.src.y + L.src.h, pb.y + pb.h) }, open.width, open.height);
    if (r) {
      const g = L.layer.canvas.getContext('2d')!;
      const before = g.getImageData(r.x, r.y, r.w, r.h);
      g.save();
      g.clearRect(r.x, r.y, r.w, r.h);
      g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip();
      g.drawImage(L.base, 0, 0);
      applyPlacement(g, L.t, L.src.w, L.src.h);
      g.imageSmoothingQuality = 'high';
      g.drawImage(L.content, 0, 0);
      g.restore();
      paint.recordPixels(L.layer, r.x, r.y, before, g.getImageData(r.x, r.y, r.w, r.h), L.label, L.layer.canvas,
        // Moved, sized or turned whole, its lines went the same way.
        L.mask ? undefined : (was) => was.map((m) => moved(m, ([x, y]) => placedAt(L.t, L.src, x, y), Math.sqrt(Math.abs(L.t.sx * L.t.sy)))));
    }
    // The selection goes where its pixels went.
    if (L.mask) {
      const m = blankCanvas(open.width, open.height);
      const mg = m.getContext('2d')!;
      applyPlacement(mg, L.t, L.src.w, L.src.h);
      mg.drawImage(L.mask, 0, 0);
      selRef.current = selectionOf(m);
      setSelState(selRef.current);
    }
    redraw();
  };
  /** Flips or turns a quarter: the transform being made, or the selection (or layer) at once. */
  const reshape = (label: string, change: (t: Placement) => Placement) => {
    const was = lift.current;
    const L = was ?? beginLift(label);
    if (!L) return;
    place(change(L.t));
    if (!was) commitLift();
  };
  /** What the pointer is over while transforming: a handle, inside (move) or outside (turn). */
  const grabAt = (sx: number, sy: number): { kind: 'move' | 'scale' | 'rotate'; hx: number; hy: number } | null => {
    const L = lift.current;
    if (!L) return null;
    const v = viewRef.current;
    const c = cornersOf(L.t, L.src.w, L.src.h).map(([x, y]) => [v.x + x * v.zoom, v.y + y * v.zoom] as [number, number]);
    for (const [hx, hy] of HANDLES) { const [x, y] = along(c, hx, hy); if (Math.abs(sx - x) <= 7 && Math.abs(sy - y) <= 7) return { kind: 'scale', hx, hy }; }
    return insidePolygon(c, sx, sy) ? { kind: 'move', hx: 0, hy: 0 } : { kind: 'rotate', hx: 0, hy: 0 };
  };
  const hintFor = (h: ReturnType<typeof grabAt>) => (!h ? '' : h.kind === 'scale' ? HANDLE_CURSOR[`${h.hx},${h.hy}`]! : h.kind);

  // Selecting.
  const finishDraft = () => {
    const d = draft.current;
    draft.current = null;
    if (!d) return;
    const [a, b] = [d.points[0]!, d.points[d.points.length - 1]!];
    const tiny = d.shape === 'lasso' ? d.points.length < 3 : Math.abs(a[0] - b[0]) < 1 || Math.abs(a[1] - b[1]) < 1;
    // A click without a drag lets go of the selection, as in every paint app.
    if (tiny) { if (d.mode === 'replace') select(null); redraw(); return; }
    select(combine(selRef.current, shapeMask(open.width, open.height, d.shape, d.points), d.mode));
  };
  const wandAt = (x: number, y: number, mode: SelectMode) => {
    if (!layer) return;
    const W = open.width, H = open.height;
    const data = (reference ?? layer).canvas.getContext('2d')!.getImageData(0, 0, W, H).data;
    select(combine(selRef.current, maskFrom(floodMask(data, W, H, x, y, tolerance, contiguous), W, H), mode));
  };
  /** The paint bucket: the area like the pixel clicked filled with the brush colour, on the marked layer, inside any selection. */
  const bucketAt = (x: number, y: number) => {
    const on = paint.layerToPaint();
    if (!usable(on)) return;
    if ((onMask && on === layer) || on.adjust) { paint.setMessage('The paint bucket fills a layer\'s own pixels: pick a picture layer.'); return; }
    const W = open.width, H = open.height;
    const from = reference ? reference.canvas : (bucketAll && asKept()) || on.canvas;
    const data = from.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
    const got = bucketMask(data, W, H, x, y, tolerance, bucketGap);
    if (!got) return;
    const [r, g, b] = hexToRgb(brush.color) ?? [0, 0, 0];
    const over = blankCanvas(W, H);
    const og = over.getContext('2d')!;
    const img = og.createImageData(W, H);
    for (let i = 0; i < W * H; i++) if (got.mask[i]) { img.data[i * 4] = r; img.data[i * 4 + 1] = g; img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255; }
    og.putImageData(img, 0, 0);
    if (selRef.current) clipTo(og, selRef.current);
    setBrush({ recent: withRecent(brush.recent, brush.color) });
    const shape = selRef.current ? null : traceOf(got.mask, W, H);
    let area = 0;
    for (const m of got.mask) if (m) area++;
    commitOver(on, over, brush.opacity / 100, false, got.box, 'Fill', false, (was) => (shape ? [...was, { kind: 'fill', color: brush.color, alpha: brush.opacity / 100, at: [Math.floor(x), Math.floor(y)], tolerance, gap: bucketGap, shape: simplify(shape, 0.7), area }] : null));
  };
  const fillGradient = (G: NonNullable<typeof grad.current>) => {
    const gg = G.canvas.getContext('2d')!;
    gg.clearRect(0, 0, open.width, open.height);
    const [r, gn, bl] = hexToRgb(brush.color) ?? [0, 0, 0];
    const lg = gg.createLinearGradient(G.a.x, G.a.y, G.b.x, G.b.y);
    lg.addColorStop(0, `rgba(${r},${gn},${bl},1)`);
    lg.addColorStop(1, `rgba(${r},${gn},${bl},0)`);
    gg.fillStyle = lg;
    gg.fillRect(0, 0, open.width, open.height);
    if (selRef.current) clipTo(gg, selRef.current);
  };

  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (filt || repaint) return;
    // Playing: a press stops it, on the frame it is on.
    if (playing && e.button === 0 && shownTool !== 'hand') { paint.play(false); return; }
    if (e.button === 1 || (e.button === 0 && shownTool === 'hand')) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      pan.current = { x: e.clientX, y: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y };
      return;
    }
    if (e.button !== 0) return;
    const p = toPicture(e);
    const L = lift.current;
    if (L) {
      const h = grabAt(p.sx, p.sy)!;
      e.currentTarget.setPointerCapture(e.pointerId);
      grab.current = { ...h, from: { x: p.x, y: p.y }, start: L.t, transient: false };
      return;
    }
    if (paint.between) {
      // A press on one of the in-between drawings' dots bends their path.
      const i = betweenDot(p.sx, p.sy);
      if (i) { e.currentTarget.setPointerCapture(e.pointerId); bending.current = i; return; }
    }
    if ((shownTool === 'brush' || shownTool === 'eraser') && persp.kind !== 'off') {
      // A press on a vanishing point drags it instead of painting.
      const v = viewRef.current;
      const pts = pointsIn(persp, open.width, open.height);
      const index = pts.findIndex((q) => Math.hypot(v.x + q.x * v.zoom - p.sx, v.y + q.y * v.zoom - p.sy) <= HANDLE_REACH);
      if (index >= 0) {
        e.currentTarget.setPointerCapture(e.pointerId);
        vpDrag.current = { index, points: [...persp.points] };
        return;
      }
    }
    if (shownTool === 'picker') { pick(p.x, p.y); return; }
    const mode = modeOf(e.shiftKey, e.altKey);
    if (shownTool === 'select') {
      e.currentTarget.setPointerCapture(e.pointerId);
      draft.current = { shape, points: [[p.x, p.y]], mode };
      return;
    }
    if (shownTool === 'wand') { wandAt(p.x, p.y, mode); return; }
    if (shownTool === 'bucket') { bucketAt(p.x, p.y); return; }
    if (shownTool === 'text') {
      if (typingRef.current) { commitTyping(); return; }
      const hit = textAt(p.x, p.y);
      if (hit?.text) {
        if (hit.locked) { paint.setMessage(`${hit.name} is locked.`); return; }
        paint.setCurrent(hit.id); paint.setEditMask(false);
        setTyping({ id: hit.id, spec: hit.text });
      } else {
        setTyping({ id: null, spec: { ...textStyle, text: '', color: brush.color, x: Math.round(p.x), y: Math.round(p.y - (textStyle.size * LINE_HEIGHT) / 2) } });
      }
      return;
    }
    if (shownTool === 'move' && layer?.text && !selRef.current) {
      // A text layer moves as words: where its box is changes, and it stays text.
      if (!layer.visible || layer.locked) { usable(layer); return; }
      e.currentTarget.setPointerCapture(e.pointerId);
      textDrag.current = { id: layer.id, start: layer.text, spec: layer.text, from: { x: p.x, y: p.y } };
      redraw();
      return;
    }
    if (shownTool === 'move') {
      const M = beginLift('Move');
      if (!M) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      grab.current = { kind: 'move', hx: 0, hy: 0, from: { x: p.x, y: p.y }, start: M.t, transient: true };
      return;
    }
    // On a frame the row has no drawing for, painting starts one.
    const on = shownTool === 'brush' || shownTool === 'gradient' ? paint.layerToPaint() : layer;
    if (!usable(on)) return;
    const masking = onMask && on === layer;
    if (shownTool === 'gradient') {
      e.currentTarget.setPointerCapture(e.pointerId);
      grad.current = { layer: on, canvas: blankCanvas(open.width, open.height), a: { x: p.x, y: p.y }, b: { x: p.x, y: p.y }, alpha: brush.opacity / 100, erase: masking, onMask: masking };
      redraw();
      return;
    }
    let clone: { from: HTMLCanvasElement; dx: number; dy: number } | undefined;
    if (shownTool === 'clone') {
      if (e.altKey) { cloneFrom.current = { x: p.x, y: p.y }; cloneOffset.current = null; redraw(); return; }
      if (!cloneFrom.current) { paint.setMessage('Alt-click where to copy from first.'); return; }
      // The offset is set by the first stroke after Alt-click and kept, so strokes line up with each other.
      if (!cloneOffset.current) cloneOffset.current = { dx: p.x - cloneFrom.current.x, dy: p.y - cloneFrom.current.y };
      const from = blankCanvas(open.width, open.height);
      from.getContext('2d')!.drawImage(on.canvas, 0, 0);
      clone = { from, ...cloneOffset.current };
    }
    const heal = shownTool === 'heal';
    if (heal && (masking || on.adjust)) { paint.setMessage('The healing brush works on a layer\'s own pixels: pick a picture layer.'); return; }
    const liquifying = shownTool === 'liquify';
    const smudging = shownTool === 'smudge' || liquifying;
    if (smudging && (masking || on.adjust)) { paint.setMessage(`${liquifying ? 'Liquify' : 'Smudge'} works on a layer's own pixels: pick a picture layer.`); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    const pen = e.pointerType === 'pen';
    const eraser = shownTool === 'eraser';
    // On a mask the brush hides (takes the mask away) and the eraser shows again (puts it back).
    const erase = masking ? !eraser : eraser;
    // The eraser is a firm round brush of its own size; the brush is the preset as changed.
    // With the Pixel brush the eraser takes whole pixels too.
    const settings: BrushSettings = eraser ? (brush.pixel ? brushById('pixel') : { ...brushById('round'), hardness: 80, opacity: 100, flow: 100, pressureOpacity: false, stabiliser: brush.stabiliser }) : brush;
    // The healing brush shows where it has been in grey; the healing is done when it is lifted.
    const loaded = loadBrush(settings, masking ? '#000000' : heal ? '#7c8594' : brush.color, erase);
    const pressure = pen ? e.pressure : 1;
    const first: Dab = { x: p.x, y: p.y, width: widthAt(settings, size, pressure, pen), pressure };
    const s = { layer: on, canvas: blankCanvas(open.width, open.height), last: first, carry: 0, bounds: { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, erase, brush: loaded, alpha: settings.opacity / 100, pen, size, raw: first, onMask: clone || heal ? false : masking, ...(clone ? { clone, erase: false } : {}), ...(heal ? { heal, erase: false, alpha: 0.55 } : {}) };
    if (smudging) {
      const data = on.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height);
      const sel = selRef.current;
      const inside = sel ? sel.mask.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height).data : null;
      // Dabs close together, so the colour is pulled smoothly; the brush's opacity is how strongly it pulls.
      // Liquify's strength is the brush's opacity too; Alt turns a twirl the other way.
      const L = liquifying ? { mode: liquifyMode, from: null as { x: number; y: number } | null, reverse: e.altKey, timer: 0 } : undefined;
      Object.assign(s, { erase: false, alpha: 1, smudge: { data, before: data.data.slice(), carried: null, R: Math.ceil(widthAt(settings, size, 1, false) / 2), hardness: settings.hardness, strength: Math.min(L ? 1 : 0.95, settings.opacity / 100), inside, ...(L ? { liquify: L } : {}) } });
      if (L) {
        if (L.mode !== 'push') L.timer = window.setInterval(() => { const now = stroke.current; if (now?.smudge?.liquify === L) { stamp(now, [now.last]); redraw(); } }, LIQUIFY_REPEAT);
      }
    }
    if ((shownTool === 'brush' || shownTool === 'eraser') && symmetry !== 'off') Object.assign(s, { sym: symmetry });
    if ((shownTool === 'brush' || shownTool === 'eraser') && quick && !(persp.kind !== 'off' && persp.snap)) Object.assign(s, { path: [{ x: p.x, y: p.y }] });
    if ((shownTool === 'brush' || shownTool === 'eraser') && persp.kind !== 'off' && persp.snap) Object.assign(s, { persp: { from: { x: p.x, y: p.y }, guides: guidesOf(persp, open.width, open.height), guide: null } });
    if (!smudging && !clone && !heal) {
      // Real paint picks up the layer's own colors as it goes; on a mask there are none.
      const under = settings.media?.medium === 'oil' && settings.media.mix > 0 && !masking ? on.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height).data : null;
      const media = beginMedia(settings, masking ? '#000000' : brush.color, open.width, open.height, under, ++strokeSeed.current);
      if (media) Object.assign(s, { media });
    }
    // The line as it goes, for a drawing's own record of what it is made of; inside a selection it is cut, so not then.
    if (!smudging && !clone && !heal && !masking && !selRef.current) Object.assign(s, { trail: [[first.x, first.y, first.width, pressure]] });
    stroke.current = s;
    const along0 = dabsAlong(first, first, 0, smudging ? Math.min(settings.spacing, SMUDGE_SPACING) : settings.spacing);
    stamp(s, along0.dabs);
    s.carry = along0.carry;
    redraw();
  };
  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = toPicture(e);
    pointer.current = { x: p.sx, y: p.sy };
    if (pan.current) {
      const start = pan.current;
      const [dx, dy] = unturn(e.clientX - start.x, e.clientY - start.y);
      setView((v) => ({ ...v, x: start.vx + dx, y: start.vy + dy }));
      return;
    }
    if (bending.current) { paint.bendBetween(bending.current, [p.x, p.y]); return; }
    const VP = vpDrag.current;
    if (VP) {
      VP.points[VP.index] = { x: p.x / open.width, y: p.y / open.height };
      setPerspState((was) => ({ ...was, points: [...VP.points] }));
      return;
    }
    const TD = textDrag.current;
    if (TD) { TD.spec = { ...TD.start, x: Math.round(TD.start.x + p.x - TD.from.x), y: Math.round(TD.start.y + p.y - TD.from.y) }; redraw(); return; }
    const held = grab.current, L = lift.current;
    if (held && L) {
      if (held.kind === 'move') place({ ...held.start, x: held.start.x + p.x - held.from.x, y: held.start.y + p.y - held.from.y });
      else if (held.kind === 'scale') place(dragHandle(L.t, L.src.w, L.src.h, held.hx, held.hy, p.x, p.y, e.shiftKey));
      else place({ ...L.t, angle: turnTo(held.start, held.start.angle, held.from, p, e.shiftKey) });
      return;
    }
    if (L) { const hint = hintFor(grabAt(p.sx, p.sy)); if (hint !== grabHint) setGrabHint(hint); }
    const d = draft.current;
    if (d) {
      if (d.shape === 'lasso') { const q = d.points[d.points.length - 1]!; if (Math.hypot(q[0] - p.x, q[1] - p.y) * viewRef.current.zoom >= 2) d.points.push([p.x, p.y]); }
      else d.points = [d.points[0]!, [p.x, p.y]];
      redraw();
      return;
    }
    const G = grad.current;
    if (G) { G.b = { x: p.x, y: p.y }; fillGradient(G); redraw(); return; }
    const s = stroke.current;
    if (s) {
      // Every point the pen gave since the last frame, not only the last, so fast curves stay round.
      const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const ev of events.length ? events : [e.nativeEvent]) {
        let q: { x: number; y: number } = toPicture(ev);
        const P = s.persp;
        if (P) {
          // The stroke keeps to the guide nearest the way it first went, picked once it has moved a little.
          if (!P.guide && Math.hypot(q.x - P.from.x, q.y - P.from.y) * viewRef.current.zoom >= PICK_AFTER) P.guide = nearestGuide(P.guides, P.from, q);
          if (!P.guide) continue;
          q = onGuide(P.guide, P.from, q);
        }
        if (s.shape) { s.shape = dragShape(s.shape, q, e.shiftKey); continue; }
        const pressure = s.pen ? ev.pressure : 1;
        s.raw = { x: q.x, y: q.y, width: widthAt(s.brush.settings, s.size, pressure, s.pen), pressure };
        s.path?.push({ x: q.x, y: q.y });
        lineTo(s, s.raw);
      }
      if (s.shape) drawShape(s);
      else if (s.path) {
        // The wait starts again each time the pen moves more than a little.
        const H = holding.current;
        if (!H || Math.hypot(p.sx - H.sx, p.sy - H.sy) > HOLD_SLOP) {
          stopHolding();
          holding.current = { sx: p.sx, sy: p.sy, timer: window.setTimeout(() => {
            holding.current = null;
            const now = stroke.current;
            if (!now?.path || now.shape) return;
            const shape = quickShape(now.path, 12 / viewRef.current.zoom);
            if (shape) { now.shape = shape; drawShape(now); }
          }, HOLD_MS) };
        }
      }
    }
    redraw();
  };
  const onUp = () => {
    pan.current = null;
    if (bending.current) { bending.current = 0; return; }
    if (vpDrag.current) { vpDrag.current = null; setPersp(persp); redraw(); return; }
    const TD = textDrag.current;
    if (TD) {
      textDrag.current = null;
      if (TD.spec.x !== TD.start.x || TD.spec.y !== TD.start.y) paint.setTextLayer(TD.id, TD.spec, 'Move text');
      redraw();
      return;
    }
    const held = grab.current;
    if (held) { grab.current = null; if (held.transient) commitLift(); return; }
    if (draft.current) { finishDraft(); return; }
    const G = grad.current;
    if (G) {
      grad.current = null;
      if (Math.hypot(G.b.x - G.a.x, G.b.y - G.a.y) < 1) { redraw(); return; }
      setBrush({ recent: withRecent(brush.recent, brush.color) });
      commitOver(G.layer, G.canvas, G.alpha, G.erase, selRef.current ? boxArea(selRef.current.bounds) : whole(), 'Gradient', G.onMask);
      return;
    }
    const s = stroke.current;
    if (!s) return;
    stopHolding();
    if (s.smudge?.liquify) window.clearInterval(s.smudge.liquify.timer);
    // The stabilised line catches up with the pen where it was lifted (a QuickShape is already where it should be).
    if (s.brush.settings.stabiliser > 0 && !s.shape) lineTo(s, s.raw, true);
    if (s.media) { const b = runMedia(s.canvas.getContext('2d')!, s.media, s.brush.settings, null); if (b) painted(s, b); }
    stroke.current = null;
    if (s.clone) { commitOver(s.layer, cloned(s.canvas, s.clone), s.alpha, false, s.bounds, 'Clone'); return; }
    if (s.smudge) {
      if (!(s.bounds.x1 > s.bounds.x0)) { redraw(); return; }
      const { x0, y0 } = s.bounds, w = s.bounds.x1 - x0, h = s.bounds.y1 - y0, W0 = open.width;
      const before = new ImageData(w, h), after = new ImageData(w, h);
      for (let y = 0; y < h; y++) {
        const from = ((y0 + y) * W0 + x0) * 4;
        before.data.set(s.smudge.before.subarray(from, from + w * 4), y * w * 4);
        after.data.set(s.smudge.data.data.subarray(from, from + w * 4), y * w * 4);
      }
      paint.recordPixels(s.layer, x0, y0, before, after, s.smudge.liquify ? 'Liquify' : 'Smudge');
      return;
    }
    if (s.heal) {
      const W0 = open.width, H0 = open.height;
      const done = healStroke(s.layer.canvas.getContext('2d')!.getImageData(0, 0, W0, H0).data, W0, H0, s.canvas.getContext('2d')!.getImageData(0, 0, W0, H0).data, s.bounds);
      if (!done) { paint.setMessage('There was nothing nearby to heal from.'); redraw(); return; }
      const g = s.layer.canvas.getContext('2d')!;
      const before = g.getImageData(done.x, done.y, done.w, done.h);
      const after = new ImageData(done.pixels, done.w, done.h);
      g.putImageData(after, done.x, done.y);
      paint.recordPixels(s.layer, done.x, done.y, before, after, 'Heal');
      return;
    }
    if (!s.erase && !s.onMask) setBrush({ recent: withRecent(brush.recent, brush.color) });
    commitOver(s.layer, s.canvas, s.alpha, s.erase, s.bounds, s.onMask ? (s.erase ? 'Hide' : 'Show') : s.erase ? 'Erase' : 'Paint', s.onMask, (was) => (s.trail ? [...was, ...linesOf(s)] : null));
  };

  // Generative fill: the selection filled by the Images model, as a new layer to keep, try again or discard.
  const [fillAsk, setFillAsk] = useState<string | null>(null);
  const [fillBusy, setFillBusy] = useState(false);
  const [fillMade, setFillMade] = useState<string | null>(null);
  const paintNow = useRef(paint);
  paintNow.current = paint;
  const runFill = async (prompt: string, replace?: string) => {
    const S = selRef.current;
    if (!S) { paint.setMessage('Select the part to fill first.'); return; }
    const api = window.mobius?.photos;
    if (!api?.fill) { paint.setMessage('Fill needs the Mobius app.'); return; }
    setFillBusy(true);
    try {
      const r = fillRegion(S.bounds, open.width, open.height, FILL_MAX);
      const pic = blankCanvas(r.sw, r.sh);
      const pg = pic.getContext('2d')!;
      pg.fillStyle = '#ffffff'; pg.fillRect(0, 0, r.sw, r.sh);
      pg.imageSmoothingQuality = 'high';
      pg.drawImage(asKept() ?? composite(paint.layers, open.width, open.height), r.x, r.y, r.w, r.h, 0, 0, r.sw, r.sh);
      const m = blankCanvas(r.sw, r.sh);
      const mg = m.getContext('2d', { willReadFrequently: true })!;
      mg.drawImage(S.mask, r.x, r.y, r.w, r.h, 0, 0, r.sw, r.sh);
      const sel = mg.getImageData(0, 0, r.sw, r.sh).data;
      // As Photo's Fill sends them: see-through where it may change, and that part white on black.
      const clear = new ImageData(r.sw, r.sh), marked = new ImageData(r.sw, r.sh);
      for (let i = 3; i < sel.length; i += 4) {
        const on = sel[i]! > 5;
        clear.data[i] = on ? 0 : 255;
        marked.data[i - 3] = marked.data[i - 2] = marked.data[i - 1] = on ? 255 : 0;
        marked.data[i] = 255;
      }
      const png = (d: ImageData) => { const c = blankCanvas(d.width, d.height); c.getContext('2d')!.putImageData(d, 0, 0); return c.toDataURL('image/png').replace(/^data:[^,]*,/, ''); };
      const made = await api.fill(pic.toDataURL('image/png').replace(/^data:[^,]*,/, ''), png(clear), png(marked), prompt.trim());
      if (!made.ok) { paintNow.current.setMessage(made.message); return; }
      const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('The fill could not be read.')); i.src = `data:image/png;base64,${made.data}`; });
      const out = blankCanvas(open.width, open.height);
      const og = out.getContext('2d')!;
      og.imageSmoothingQuality = 'high';
      og.drawImage(img, r.x, r.y, r.w, r.h);
      og.globalCompositeOperation = 'destination-in';
      og.drawImage(S.mask, 0, 0);
      // The picture as it is now, not as it was when the fill was asked for.
      setFillMade(paintNow.current.addLayerFrom(out, fillName(prompt), 'Generative fill', replace, true));
    } catch (e) {
      paint.setMessage(e instanceof Error ? e.message : 'The fill could not be made.');
    } finally {
      setFillBusy(false);
    }
  };
  // Filters: blur, sharpen or noise on the marked layer (inside the selection), shown as the amount changes, kept on
  // Apply as one step.
  const [filt, setFilt] = useState<{ kind: FilterKind; amount: number; layer: PaintLayer; before: ImageData; inside: Uint8ClampedArray | null } | null>(null);
  const startFilter = (kind: FilterKind) => {
    if (!usable(layer) || !layer) return;
    if (layer.adjust || paint.editMask) { paint.setMessage('Filters work on a layer\'s own pixels: pick a picture layer.'); return; }
    const before = layer.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height);
    const sel = selRef.current;
    const inside = sel ? sel.mask.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height).data : null;
    setFilt({ kind, amount: FILTERS.find((f) => f.kind === kind)!.amount.start, layer, before, inside });
  };
  const filtered = (f: NonNullable<typeof filt>) => {
    const out = applyFilter(f.before.data, f.before.width, f.before.height, f.kind, f.amount);
    if (f.inside) within(f.before.data, out, f.inside);
    return new ImageData(out, f.before.width, f.before.height);
  };
  useEffect(() => {
    if (!filt) return undefined;
    const t = window.setTimeout(() => { filt.layer.canvas.getContext('2d')!.putImageData(filtered(filt), 0, 0); redraw(); }, 40);
    return () => window.clearTimeout(t);
  }, [filt]); // eslint-disable-line react-hooks/exhaustive-deps
  // Turn into a painting: the picture as it shows, painted again stroke by stroke over it, and kept as a layer of its own.
  const [repaint, setRepaint] = useState<{ style: PaintingStyle; detail: number; progress: number | null } | null>(null);
  const endRepaint = (keep: boolean) => {
    const P = painting.current;
    P?.stop();
    painting.current = null;
    if (keep && P && !paint.addLayerFrom(P.canvas, 'Painting', 'Turn into a painting', undefined, true, true)) paint.setMessage(`A picture has at most ${MAX_LAYERS} layers.`);
    setRepaint(null);
    redraw();
  };
  const endRepaintNow = useRef(endRepaint);
  endRepaintNow.current = endRepaint;
  const startRepaint = () => {
    const from = asKept();
    if (!repaint || !from) return;
    const canvas = blankCanvas(open.width, open.height), g = canvas.getContext('2d')!;
    const picture = from.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, open.width, open.height).data;
    const stop = startPainting(picture, open.width, open.height, { style: repaint.style, detail: repaint.detail }, {
      onPart: (at, pixels, progress) => {
        g.putImageData(new ImageData(pixels, at.w, at.h), at.x, at.y);
        if (selRef.current) clipTo(g, selRef.current, at);
        setRepaint((was) => (was ? { ...was, progress } : was));
        redraw();
      },
      onDone: () => endRepaintNow.current(true),
      onFail: (why) => { paint.setMessage(why.message); endRepaintNow.current(false); },
    });
    painting.current = { canvas, stop };
    setRepaint({ ...repaint, progress: 0 });
  };
  // Another picture opened, or Paint left: the painting stops with it.
  useEffect(() => () => { painting.current?.stop(); painting.current = null; }, [open.name]);
  const paintingRow: MenuEntry = { label: 'Turn into a painting…', disabled: !!filt || !!repaint || !roomIn(paint.layers), run: () => setRepaint({ style: 'oil', detail: 0.6, progress: null }) };
  const filterCmd = {
    cancel: () => { if (!filt) return; filt.layer.canvas.getContext('2d')!.putImageData(filt.before, 0, 0); setFilt(null); redraw(); },
    apply: () => {
      if (!filt) return;
      const after = filtered(filt);
      filt.layer.canvas.getContext('2d')!.putImageData(after, 0, 0);
      paint.recordPixels(filt.layer, 0, 0, filt.before, after, FILTERS.find((f) => f.kind === filt.kind)!.name);
      setFilt(null);
    },
  };
  const fillCmd = {
    keep: () => { setFillMade(null); setFillAsk(null); },
    discard: () => { if (fillMade) paint.deleteLayer(fillMade); setFillMade(null); },
    another: () => { void runFill(fillAsk ?? '', fillMade ?? undefined); },
  };

  // The Select menu's commands, and the pixels in the selection.
  const W = open.width, H = open.height;
  const selectCmd = {
    // Adjustment layers (with a mask from the selection, when there is one) and clipping.
    adjust: () => { if (paint.addAdjustLayer(selRef.current?.mask)) select(null); },
    clip: () => { if (layer && paint.layers.indexOf(layer) < paint.layers.length - 1) paint.setLayer(layer.id, { clip: !layer.clip }); },
    group: () => { if (layer && !layer.group) paint.groupLayer(layer.id); },
    /** The marked drawing's row, in playing order. */
    row: () => (layer?.cel ? drawingsOf(paint.layers, rowOf(layer)) : null),
    all: () => select(selectAll(W, H)),
    none: () => select(null),
    again: () => { if (lastSel.current) select(lastSel.current); },
    invert: () => select(selectAll(W, H, selRef.current)),
    clear: () => {
      const s = selRef.current;
      if (!s || !usable(layer)) return;
      // On a mask, clearing hides the layer there.
      commitOver(layer, s.mask, 1, true, boxArea(s.bounds), 'Clear', onMask);
    },
    fill: () => {
      const on = paint.layerToPaint();
      if (!usable(on)) return;
      const onMask = !!(on.mask && (paint.editMask || on.adjust));
      const s = selRef.current;
      const c = blankCanvas(W, H);
      const cg = c.getContext('2d')!;
      cg.fillStyle = onMask ? '#000000' : brush.color; cg.fillRect(0, 0, W, H);
      if (s) clipTo(cg, s);
      // On a mask, filling shows the layer there.
      if (!onMask) setBrush({ recent: withRecent(brush.recent, brush.color) });
      commitOver(on, c, 1, false, s ? boxArea(s.bounds) : whole(), 'Fill', onMask);
    },
    copyToLayer: () => {
      if (!layer) return;
      const s = selRef.current;
      const c = blankCanvas(W, H);
      const cg = c.getContext('2d')!;
      cg.drawImage(layer.canvas, 0, 0);
      if (s) clipTo(cg, s);
      paint.addLayerFrom(c, `${layer.name} copy`, s ? 'Layer via copy' : 'Duplicate layer');
    },
    transform: () => { if (lift.current) commitLift(); else beginLift('Transform'); },
    flipH: () => reshape('Flip', (t) => ({ ...t, sx: -t.sx })),
    flipV: () => reshape('Flip', (t) => ({ ...t, sy: -t.sy })),
    turn: (by: 1 | -1) => reshape('Rotate', (t) => ({ ...t, angle: t.angle + (by * Math.PI) / 2 })),
    crop: () => {
      const s = selRef.current;
      if (!s) return;
      if (lift.current) commitLift();
      const b = s.bounds;
      paint.resizePicture('Crop', b.w, b.h, (g, from) => g.drawImage(from, -b.x, -b.y), (t) => ({ ...t, x: t.x - b.x, y: t.y - b.y }));
    },
    nudge: (dx: number, dy: number) => {
      if (layer?.text && !selRef.current && !lift.current) { paint.setTextLayer(layer.id, { ...layer.text, x: layer.text.x + dx, y: layer.text.y + dy }, 'Move text'); return; }
      reshape('Move', (t) => ({ ...t, x: t.x + dx, y: t.y + dy }));
    },
  };
  const cmd = useRef(selectCmd);
  cmd.current = selectCmd;
  const liftRef = useRef({ commitLift, cancelLift });
  liftRef.current = { commitLift, cancelLift };
  // Changing layer or tool puts down what was being moved.
  useEffect(() => { liftRef.current.commitLift(); }, [paint.current, frameNow]);
  useEffect(() => { if (tool !== 'move') liftRef.current.commitLift(); }, [tool]);
  // Leaving the Text tool, or the picture, keeps what was typed.
  const typingDone = useRef(commitTyping);
  typingDone.current = commitTyping;
  useEffect(() => { if (tool !== 'text') typingDone.current(); }, [tool]);
  useEffect(() => () => typingDone.current(), []);
  // Undo while transforming lets go of the transform first.
  const undo = useCallback(() => { if (lift.current) { liftRef.current.cancelLift(); return; } paint.undo(); }, [paint]);
  useEffect(() => {
    const stopUndo = onCommand('undo', undo);
    return () => stopUndo();
  }, [undo]);

  const onWheel = useCallback((e: WheelEvent) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { const p = toPicture(e); zoomTo(viewRef.current.zoom * Math.exp(-e.deltaY * 0.0025), p.sx, p.sy); return; }
    const [dx, dy] = unturn(e.shiftKey ? e.deltaY : e.deltaX, e.shiftKey ? 0 : e.deltaY);
    setView((v) => ({ ...v, x: v.x - dx, y: v.y - dy }));
  }, [zoomTo]);
  useEffect(() => {
    const c = screen.current;
    c?.addEventListener('wheel', onWheel, { passive: false });
    return () => c?.removeEventListener('wheel', onWheel);
  }, [onWheel]);

  // Keys: tools, size, zoom, undo.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (inField(e.target) || document.querySelector('.ui-dialog')) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (e.key === ' ' && !mod) { e.preventDefault(); setSpace(true); return; }
      if (e.key === 'Alt') { setAlt(true); return; }
      if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) paint.redo(); else undo(); return; }
      const c = cmd.current;
      // Selections and transforms, with Photoshop's keys.
      if (mod && !e.shiftKey && k === 'a') { e.preventDefault(); c.all(); return; }
      if (mod && !e.shiftKey && k === 'd') { e.preventDefault(); c.none(); return; }
      if (mod && e.shiftKey && k === 'd') { e.preventDefault(); c.again(); return; }
      if (mod && e.shiftKey && k === 'i') { e.preventDefault(); c.invert(); return; }
      if (mod && !e.shiftKey && k === 'j') { e.preventDefault(); c.copyToLayer(); return; }
      if (mod && !e.shiftKey && k === 's' && paint.open?.source) { e.preventDefault(); void paint.saveBack(); return; }
      if (mod && e.altKey && !e.shiftKey && k === 'g') { e.preventDefault(); c.clip(); return; }
      if (mod && !e.altKey && !e.shiftKey && k === 'g') { e.preventDefault(); c.group(); return; }
      if (mod && !e.shiftKey && k === 't') { e.preventDefault(); c.transform(); return; }
      if (lift.current && e.key === 'Enter') { e.preventDefault(); liftRef.current.commitLift(); return; }
      if (e.key === 'Escape' && paint.between && !lift.current && !draft.current) { e.preventDefault(); paint.discardBetween(); return; }
      if (e.key === 'Escape' && (lift.current || draft.current)) { e.preventDefault(); draft.current = null; liftRef.current.cancelLift(); return; }
      if (e.altKey && !mod && e.key === 'Backspace') { e.preventDefault(); c.fill(); return; }
      if (!mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace') && selRef.current && !lift.current) { e.preventDefault(); c.clear(); return; }
      const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
      if (arrow && !mod && (lift.current || tool === 'move')) {
        e.preventDefault();
        const by = e.shiftKey ? 10 : 1;
        c.nudge(arrow[0] * by, arrow[1] * by);
        return;
      }
      if (mod && k === 'y') { e.preventDefault(); paint.redo(); return; }
      if (mod && e.shiftKey && k === 'n') { e.preventDefault(); paint.addLayer(); return; }
      if (mod && (k === '0')) { e.preventDefault(); fit(); return; }
      if (mod && (k === '1')) { e.preventDefault(); zoomTo(1); return; }
      if (mod && (k === '=' || k === '+')) { e.preventDefault(); zoomTo(zoomStep(viewRef.current.zoom, 1)); return; }
      if (mod && k === '-') { e.preventDefault(); zoomTo(zoomStep(viewRef.current.zoom, -1)); return; }
      if (mod || e.altKey) return;
      if (paint.open?.animation) {
        // The animation's keys: comma and full stop step a frame (with Shift, a drawing), Enter plays, N draws a new one.
        const row = c.row();
        if (e.key === ',' || e.key === '.') { e.preventDefault(); paint.play(false); paint.goTo(paint.playhead.frame + (e.key === '.' ? 1 : -1)); return; }
        if ((e.key === '<' || e.key === '>') && row) {
          e.preventDefault();
          const f = paint.playhead.frame;
          const to = e.key === '>' ? row.find((l) => l.cel.at > f) : row.filter((l) => l.cel.at < f && !covers(l.cel, f)).pop();
          if (to) { paint.play(false); paint.goTo(to.cel.at); }
          return;
        }
        // On a button, Enter presses it.
        if (e.key === 'Enter' && !(e.target as Element).closest?.('button, a, [role="option"]')) { e.preventDefault(); paint.play(!paint.playhead.playing); return; }
        if (k === 'n') { e.preventDefault(); if (e.shiftKey) paint.startBetween(); else paint.addDrawing(); return; }
      }
      const t = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (t) { e.preventDefault(); holdRef.current(t.id); return; }
      // Turning the canvas on screen, with Krita's keys: 4 and 6 by 15°, 5 straight again.
      if (k === '4' || k === '6') { e.preventDefault(); turnView(k === '4' ? -15 : 15); return; }
      if (k === '5') { e.preventDefault(); turnView(null); return; }
      if (k === '[' || k === ']') {
        e.preventDefault();
        const step = (v: number) => Math.round(Math.min(BRUSH_SIZES.max, Math.max(BRUSH_SIZES.min, k === ']' ? v * 1.2 + 1 : v / 1.2 - 1)));
        if (tool === 'eraser') setBrush({ eraserSize: step(brush.eraserSize) }); else setBrush({ size: step(brush.size) });
        redraw();
      }
    };
    const up = (e: KeyboardEvent) => { if (e.key === ' ') setSpace(false); if (e.key === 'Alt') setAlt(false); };
    const blur = () => { setSpace(false); setAlt(false); };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); };
  }, [paint, fit, zoomTo, tool, brush, setBrush, redraw, undo]);

  // Picking up a tool goes to the group it is in.
  const hold = (id: Tool) => { setTool(id); setPart((p) => (id === 'select' || id === 'wand' || id === 'move' ? 'select' : id === 'hand' ? p : 'draw')); };
  holdRef.current = hold;
  const zoomRows: MenuEntry[] = [{ label: 'Zoom to fit', keys: 'Ctrl+0', run: fit }, { label: 'Actual size', keys: 'Ctrl+1', run: () => zoomTo(1) }, { label: 'Turn canvas left', keys: '4', separated: true, run: () => turnView(-15) }, { label: 'Turn canvas right', keys: '6', run: () => turnView(15) }, { label: 'Straighten canvas', keys: '5', disabled: angle === 0, run: () => turnView(null) }];
  const zoomTools = <>
    <button type="button" className="strip-btn paint-zoom" aria-label="Zoom to fit" title="Zoom to fit (Ctrl+0). Ctrl+1 is actual size." onClick={fit}>{zoomWords(view.zoom)}</button>
    {angle !== 0 && <button type="button" className="strip-btn paint-zoom" aria-label={`Canvas turned ${angle}°: straighten`} title="Straighten the canvas (5). 4 and 6 turn it." onClick={() => turnView(null)}>{`${angle}°`}</button>}
  </>;
  // How the tool in hand works: in the old tool row, and over the picture in the new look.
  const Item = one ? OverItem : ToolbarItem;
  const settings = <>
    <Item priority="keep">
      {!(one && part === 'select') && <BrushPicker brush={brush} color={brush.color} onChange={(b) => { setBrush(b); if (tool !== 'brush') setTool('brush'); }} />}
      <ColorPicker color={brush.color} recent={brush.recent} onChange={(color) => { setBrush({ color }); setTyping((t) => (t ? { ...t, spec: { ...t.spec, color } } : t)); }} />
    </Item>
    {tool === 'select' && (
      <Item priority="normal">
        <Segmented label="Selection shape" choices={SHAPES} value={shape} onChange={setShape} />
      </Item>
    )}
    {(tool === 'text' || typing) && (
      <Item priority="normal">
        <Select label="Font" hideLabel value={typing?.spec.font ?? textStyle.font} choices={FONTS.map((f) => ({ value: f.id, label: f.name }))} onChange={(v: string) => setTextStyle({ font: v })} />
        <Slider className="paint-slider" label="Size" min={TEXT_SIZES.min} max={TEXT_SIZES.max} scale="log" value={typing?.spec.size ?? textStyle.size} format={(v) => `${Math.round(v)} px`} onChange={(v) => setTextStyle({ size: Math.round(v) })} />
        <Checkbox label="Bold" checked={typing?.spec.bold ?? textStyle.bold} onChange={(v) => setTextStyle({ bold: v })} />
        <Segmented label="Text alignment" choices={ALIGNS} value={typing?.spec.align ?? textStyle.align} onChange={(v) => setTextStyle({ align: v })} />
      </Item>
    )}
    {tool === 'bucket' && (
      <Item priority="normal">
        <Slider className="paint-slider" label="Tolerance" min={0} max={255} value={tolerance} onChange={(v) => setTolerance(Math.round(v))} reset={32} />
        <Slider className="paint-slider" label="Gap" min={0} max={4} value={bucketGap} format={(v) => `${Math.round(v)} px`} onChange={(v) => setBucketGap(Math.round(v))} reset={1} />
        {referenceNote ?? <Checkbox label="All layers" checked={bucketAll} onChange={setBucketAll} />}
      </Item>
    )}
    {tool === 'wand' && (
      <Item priority="normal">
        <Slider className="paint-slider" label="Tolerance" min={0} max={255} value={tolerance} onChange={(v) => setTolerance(Math.round(v))} reset={32} />
        <Checkbox label="Contiguous" checked={contiguous} onChange={setContiguous} />
        {referenceNote}
      </Item>
    )}
    {(tool === 'brush' || tool === 'eraser') && <Item priority="normal" menu={guideRows}>
      <Menu label="Guides" entries={guideRows} trigger={
        <button type="button" className="paint-brush-trigger" aria-label={`Guides: ${guideWords}`} title="Symmetry and perspective guides" data-on={symmetry !== 'off' || persp.kind !== 'off' || undefined}>{guideWords}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.5 8 10l3.5-3.5" /></svg></button>
      } />
    </Item>}
    {tool === 'liquify' && <Item priority="normal">
      <Select label="Liquify" hideLabel value={liquifyMode} choices={LIQUIFY_MODES.map((m) => ({ value: m.id, label: m.name }))} onChange={(v: string) => setLiquifyMode(v as LiquifyMode)} />
    </Item>}
    {(tool === 'brush' || tool === 'eraser' || tool === 'smudge' || tool === 'liquify' || tool === 'clone' || tool === 'heal') && <Item priority="normal">
      <Slider className="paint-slider" label="Size" min={BRUSH_SIZES.min} max={BRUSH_SIZES.max} scale="log" value={size} format={(v) => `${Math.round(v)} px`}
        onChange={(v) => (tool === 'eraser' ? setBrush({ eraserSize: Math.round(v) }) : setBrush({ size: Math.round(v) }))} />
    </Item>}
    {(tool === 'brush' || tool === 'eraser' || tool === 'smudge' || tool === 'liquify' || tool === 'clone' || tool === 'heal' || tool === 'gradient') && <Item priority="normal">
      <Slider className="paint-slider" label={tool === 'liquify' ? 'Strength' : 'Opacity'} min={1} max={100} value={brush.opacity} format={(v) => `${Math.round(v)}%`} onChange={(v) => setBrush({ opacity: Math.round(v) })} />
    </Item>}
  </>;
  return (
    <>
      <ToolbarUndoFrom undo={paint.undo} redo={paint.redo} canUndo={paint.canUndo} canRedo={paint.canRedo} {...(paint.undoLabel ? { undoLabel: paint.undoLabel } : {})} />
      {one ? <>
        <PaintBar part={part} onPart={(p) => { setPart(p); if (p === 'draw' && (tool === 'select' || tool === 'wand')) setTool('brush'); if (p === 'select' && tool !== 'move' && tool !== 'wand') setTool('select'); }}
          tool={(id) => { const t = TOOLS.find((x) => x.id === id)!; return { label: t.name, title: `${t.name} (${t.key})`, icon: <Icon d={t.icon} />, pressed: tool === id, run: () => hold(t.id) }; }}
          add={[{ label: 'New layer', keys: 'Ctrl+Shift+N', disabled: !roomIn(paint.layers), run: paint.addLayer }, ...(anim ? [{ label: 'New drawing', keys: 'N', disabled: !roomIn(paint.layers), run: () => { paint.addDrawing(); } }, { label: 'In-between drawings', keys: 'Shift+N', disabled: !roomIn(paint.layers), run: () => paint.startBetween() }, { label: 'Sound…', disabled: (paint.open?.sounds?.length ?? 0) >= MAX_SOUNDS || paint.hearing, run: paint.pickSound }, { label: 'Mouths…', run: () => paint.showMouths() }] : []), { label: 'Text', keys: 'T', run: () => hold('text') },
            { label: 'New picture…', keys: 'Ctrl+N', separated: true, run: onNew }, { label: 'Open PSD or image…', keys: 'Ctrl+O', run: onOpen }]}
          name={[...fileEntries(paint, onNew, onOpen).slice(2), { label: 'Image size…', separated: true, run: () => setSizing('image') }, { label: 'Canvas size…', run: () => setSizing('canvas') },
            ...(anim ? [{ label: 'Export animation to Photo', separated: true, run: () => void paint.exportAnimation() }, ...videoRow] : [])]}
          has={!!sel} clipped={!!layer?.clip} lifting={!!lifting} grid={grid} animated={!!anim} onExport={() => setExporting(true)} view={zoomRows}
          filters={[...FILTERS.map((f) => ({ label: `${f.name}…`, disabled: !!filt || !layer || !!layer.adjust, run: () => startFilter(f.kind) })), { ...paintingRow, separated: true }]}
          act={{ all: { run: selectCmd.all }, none: { run: selectCmd.none, off: !sel }, again: { run: selectCmd.again, off: !!sel || !lastSel.current }, invert: { run: selectCmd.invert },
            fill: { run: selectCmd.fill }, clear: { run: selectCmd.clear, off: !sel }, describe: { run: () => { setFillMade(null); setFillAsk((a) => a ?? ''); }, off: !sel || fillBusy }, copy: { run: selectCmd.copyToLayer }, crop: { run: selectCmd.crop, off: !sel },
            adjust: { run: selectCmd.adjust, off: !roomIn(paint.layers) }, clip: { run: selectCmd.clip, off: !layer || paint.layers.indexOf(layer) >= paint.layers.length - 1 },
            transform: { run: selectCmd.transform }, flipH: { run: selectCmd.flipH }, flipV: { run: selectCmd.flipV }, right: { run: () => selectCmd.turn(1) }, left: { run: () => selectCmd.turn(-1) },
            canvas: { run: () => setSizing('canvas') }, image: { run: () => setSizing('image') }, grid: { run: () => setGrid(!grid) }, animate: { run: toggleAnimation } }} />
        <div className="paint-over" role="toolbar" aria-label="Tool settings">
          {(part === 'draw' || part === 'select') && settings}
          <span className="paint-over-end">{zoomTools}</span>
        </div>
      </> : <>
      <ToolbarControls label="Pictures">
        {barText('Pictures', 'Show your pictures, to open another one', onPictures)}
      </ToolbarControls>
      <ToolbarControls label="Paint">
        <ToolbarItem priority="keep">
          <div className="paint-tools" role="radiogroup" aria-label="Tool">
            {TOOLS.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={tool === t.id} className="strip-btn paint-tool" aria-label={t.name} title={`${t.name} (${t.key})`} onClick={() => setTool(t.id)}><Icon d={t.icon} /></button>
            ))}
          </div>
        </ToolbarItem>
        {settings}
        <span className="paint-tb-spacer" aria-hidden="true" />
        <ToolbarItem priority="low" menu={zoomRows}>
          {zoomTools}
        </ToolbarItem>
      </ToolbarControls>
      <PaintTabs />
      {/* Select: what is picked, and what to do with it. */}
      <ToolbarControls label="Selection" tab="select">
        {barText('Select all', 'Select all (Ctrl+A)', selectCmd.all)}
        {barText('Deselect', 'Deselect (Ctrl+D)', selectCmd.none, !sel)}
        {barText('Reselect', 'Reselect (Ctrl+Shift+D)', selectCmd.again, !!sel || !lastSel.current)}
        {barText('Invert', 'Invert selection (Ctrl+Shift+I)', selectCmd.invert)}
      </ToolbarControls>
      <ToolbarControls label="With the selection" tab="select">
        {barText('Fill with color', 'Fill with the brush color (Alt+Backspace)', selectCmd.fill)}
        {barText('Clear', 'Clear what is selected (Delete)', selectCmd.clear, !sel)}
        {barText('Generative fill…', 'Fill the selection with what you describe, or remove what is there', () => { setFillMade(null); setFillAsk((a) => a ?? ''); }, !sel || fillBusy)}
        {barText(sel ? 'Layer via copy' : 'Duplicate layer', sel ? 'Copy the selection to a new layer (Ctrl+J)' : 'Duplicate the layer (Ctrl+J)', selectCmd.copyToLayer)}
        {barText('Crop to selection', 'Crop the picture to the selection', selectCmd.crop, !sel)}
      </ToolbarControls>
      {/* Adjust: filters on the layer, and adjustment layers. */}
      <ToolbarControls label="Filters" tab="adjust">
        {FILTERS.map((f) => <Fragment key={f.kind}>{barText(`${f.name}…`, `${f.name} the layer${sel ? ', inside the selection' : ''}`, () => startFilter(f.kind), !!filt || !layer || !!layer.adjust)}</Fragment>)}
      </ToolbarControls>
      <ToolbarControls label="Layers" tab="adjust">
        {barText('Adjustment layer', 'A new adjustment layer: levels, color and more, changeable later', selectCmd.adjust, !roomIn(paint.layers))}
        {barText(layer?.clip ? 'Release clip' : 'Clip to below', layer?.clip ? 'Release clipping mask (Ctrl+Alt+G)' : 'Clip to the layer below (Ctrl+Alt+G)', selectCmd.clip, !layer || paint.layers.indexOf(layer) >= paint.layers.length - 1)}
      </ToolbarControls>
      {/* Image: turn, flip and size the picture; grid and frames. */}
      <ToolbarControls label="Transform" tab="image">
        {barText(lifting ? 'Apply transform' : 'Free transform', lifting ? 'Apply transform (Enter)' : 'Free transform (Ctrl+T)', selectCmd.transform)}
        {barText('Flip across', 'Flip horizontal', selectCmd.flipH)}
        {barText('Flip down', 'Flip vertical', selectCmd.flipV)}
        {barText('Rotate right', 'Rotate 90° clockwise', () => selectCmd.turn(1))}
        {barText('Rotate left', 'Rotate 90° anticlockwise', () => selectCmd.turn(-1))}
      </ToolbarControls>
      <ToolbarControls label="Size" tab="image">
        {barText('Canvas size…', 'Change the canvas around the picture', () => setSizing('canvas'))}
        {barText('Image size…', 'Scale the whole picture', () => setSizing('image'))}
      </ToolbarControls>
      <ToolbarControls label="Show" tab="image">
        {barText('Pixel grid', 'Show the pixel grid when zoomed in', () => setGrid(!grid), false, grid)}
        {barText('Animation', 'Draw frame by frame, on a timeline', toggleAnimation, false, !!anim)}
      </ToolbarControls>
      <AppMenu label="Paint" entries={[
        ...fileEntries(paint, onNew, onOpen, () => setExporting(true)),
        { label: 'Select all', keys: 'Ctrl+A', separated: true, run: selectCmd.all },
        { label: 'Deselect', keys: 'Ctrl+D', disabled: !sel, run: selectCmd.none },
        { label: 'Reselect', keys: 'Ctrl+Shift+D', disabled: !!sel || !lastSel.current, run: selectCmd.again },
        { label: 'Invert selection', keys: 'Ctrl+Shift+I', run: selectCmd.invert },
        { label: 'Fill with color', keys: 'Alt+Backspace', separated: true, run: selectCmd.fill },
        { label: 'Clear selection', keys: 'Delete', disabled: !sel, run: selectCmd.clear },
        { label: 'Generative fill…', disabled: !sel || fillBusy, run: () => { setFillMade(null); setFillAsk((a) => a ?? ''); } },
        { label: sel ? 'Layer via copy' : 'Duplicate layer', keys: 'Ctrl+J', run: selectCmd.copyToLayer },
        { label: 'New adjustment layer', disabled: !roomIn(paint.layers), run: selectCmd.adjust },
        { label: layer?.clip ? 'Release clipping mask' : 'Clip to layer below', keys: 'Ctrl+Alt+G', disabled: !layer || paint.layers.indexOf(layer) >= paint.layers.length - 1, run: selectCmd.clip },
        ...FILTERS.map((f, i): MenuEntry => ({ label: `${f.name}…`, separated: i === 0, disabled: !!filt || !layer || !!layer.adjust, run: () => startFilter(f.kind) })),
        paintingRow,
        { label: 'Crop to selection', separated: true, disabled: !sel, run: selectCmd.crop },
        { label: 'Canvas size…', run: () => setSizing('canvas') },
        { label: 'Image size…', run: () => setSizing('image') },
        { label: 'Pixel grid', checked: grid, separated: true, run: () => setGrid(!grid) },
        { label: 'Animation', checked: !!anim, run: toggleAnimation },
        ...(anim ? [{ label: 'Export animation to Photo', run: () => void paint.exportAnimation() }, ...videoRow] : []),
        { label: lifting ? 'Apply transform' : 'Free transform', keys: lifting ? 'Enter' : 'Ctrl+T', separated: true, run: selectCmd.transform },
        { label: 'Flip horizontal', run: selectCmd.flipH },
        { label: 'Flip vertical', run: selectCmd.flipV },
        { label: 'Rotate 90° clockwise', run: () => selectCmd.turn(1) },
        { label: 'Rotate 90° anticlockwise', run: () => selectCmd.turn(-1) },
      ]} />
      </>}
      <div ref={host} className="paint-stage" data-tool={lifting ? 'transform' : shownTool} data-grab={lifting ? grabHint || undefined : undefined} data-panning={pan.current ? true : undefined}>
        <div className="paint-turn" style={angle ? { transform: `rotate(${angle}deg)` } : undefined}>
        <canvas ref={screen} className="paint-screen" role="img" aria-label={`${open.name}, ${open.width} × ${open.height}`}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          // The click that starts text mustn't then take focus from the box it opened.
          onMouseDown={(e) => { if (shownTool === 'text' || typingRef.current) e.preventDefault(); }}
          onPointerLeave={() => { if (!stroke.current) { pointer.current = null; redraw(); } }} onContextMenu={(e) => e.preventDefault()} />
        {typing && (() => {
          const b = textBox(typing.spec);
          const v = view;
          return (
            <textarea
              className="paint-typing" aria-label="Text" autoFocus spellCheck={false} value={typing.spec.text} wrap="off"
              style={{ left: v.x + b.x * v.zoom, top: v.y + b.y * v.zoom, width: b.w * v.zoom + typing.spec.size * v.zoom * 0.6, height: b.h * v.zoom, font: fontOf(typing.spec, v.zoom), lineHeight: LINE_HEIGHT, color: typing.spec.color, textAlign: typing.spec.align }}
              onChange={(e) => { const text = e.target.value.slice(0, 5000); setTyping((t) => (t ? { ...t, spec: { ...t.spec, text } } : t)); }}
              onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); commitTyping(); } }}
            />
          );
        })()}
        </div>
        {!lifting && (fillAsk !== null || fillMade) && (
          <div className="paint-transform-bar paint-fill-bar" role="toolbar" aria-label="Generative fill">
            {fillMade ? (
              <>
                <span className="paint-transform-read">{paint.layers.find((l) => l.id === fillMade)?.name ?? 'Fill'}</span>
                <Button kind="quiet" disabled={fillBusy} onClick={fillCmd.discard}>Discard</Button>
                <Button kind="quiet" disabled={fillBusy} onClick={fillCmd.another}>Try another</Button>
                <Button kind="primary" disabled={fillBusy} onClick={fillCmd.keep}>Keep</Button>
              </>
            ) : (
              <form className="paint-fill-form" onSubmit={(e) => { e.preventDefault(); if (sel) void runFill(fillAsk ?? ''); }}>
                <input className="paint-fill-ask" aria-label="What goes there" placeholder={sel ? 'What goes there? Leave empty to remove' : 'Select the part to fill first'} value={fillAsk ?? ''} maxLength={1000} autoFocus disabled={fillBusy}
                  onChange={(e) => setFillAsk(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setFillAsk(null); } }} />
                <Button kind="quiet" disabled={fillBusy} onClick={() => setFillAsk(null)}>Cancel</Button>
                <Button kind="primary" type="submit" disabled={fillBusy || !sel}>{fillBusy ? 'Filling…' : 'Fill'}</Button>
              </form>
            )}
          </div>
        )}
        {filt && (() => {
          const spec = FILTERS.find((f) => f.kind === filt.kind)!;
          return (
            <div className="paint-transform-bar paint-filter-bar" role="toolbar" aria-label={spec.name}
              onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); filterCmd.cancel(); } else if (e.key === 'Enter') { e.preventDefault(); filterCmd.apply(); } }}>
              <Slider label={spec.amount.label} min={spec.amount.min} max={spec.amount.max} value={filt.amount} format={(v) => `${Math.round(v)}${spec.amount.unit === '%' ? '%' : ` ${spec.amount.unit}`}`} reset={spec.amount.start}
                onChange={(v) => setFilt((f) => (f ? { ...f, amount: Math.round(v) } : f))} />
              <Button kind="quiet" onClick={filterCmd.cancel}>Cancel</Button>
              <Button kind="primary" onClick={filterCmd.apply}>Apply</Button>
            </div>
          );
        })()}
        {repaint && (
          <div className="paint-transform-bar paint-filter-bar" role="toolbar" aria-label="Turn into a painting"
            onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endRepaint(false); } }}>
            {repaint.progress === null ? <>
              <Segmented<PaintingStyle> label="Paint with" value={repaint.style} onChange={(style) => setRepaint({ ...repaint, style })} choices={PAINTING_STYLES} />
              <Slider label="Detail" min={0} max={1} step={0.05} value={repaint.detail} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setRepaint({ ...repaint, detail: v })} reset={0.6} />
              <Button kind="quiet" onClick={() => endRepaint(false)}>Cancel</Button>
              <Button kind="primary" onClick={startRepaint}>Paint</Button>
            </> : <>
              <progress className="paint-progress" aria-label="Painting" max={1} value={repaint.progress} />
              <span className="paint-transform-read">{Math.round(repaint.progress * 100)}%</span>
              <Button kind="quiet" onClick={() => endRepaint(false)}>Cancel</Button>
              <Button onClick={() => endRepaint(true)}>Stop here</Button>
            </>}
          </div>
        )}
        {lifting && lift.current && (
          <div className="paint-transform-bar" role="toolbar" aria-label="Transform">
            <span className="paint-transform-read">
              {Math.round(lift.current.src.w * Math.abs(lifting.sx))} × {Math.round(lift.current.src.h * Math.abs(lifting.sy))} px · {degrees(lifting.angle)}°
            </span>
            <Button kind="quiet" onClick={cancelLift}>Cancel</Button>
            <Button kind="primary" onClick={commitLift}>Apply</Button>
          </div>
        )}
        {!lifting && paint.between?.kind === 'between' && <PaintBetween paint={paint} between={paint.between} />}
        {!lifting && paint.between?.kind === 'mouths' && <PaintPlaced paint={paint} placed={paint.between} />}
        {!lifting && !paint.between && paint.proposed.length > 0 && (
          <div className="paint-transform-bar paint-review-bar" role="group" aria-label="Mobius's change">
            <span className="paint-transform-read">{paint.proposed.length === 1 ? `Mobius added ${paint.proposed[0]!.name}, dashed.` : `Mobius added ${paint.proposed.length} layers, dashed.`}</span>
            <Button kind="quiet" onClick={paint.discardProposed}>Discard</Button>
            <Button kind="primary" onClick={paint.keepProposed}>Keep</Button>
          </div>
        )}
      </div>
      {sizing && <SizeDialog paint={paint} kind={sizing} onClose={() => setSizing(null)} />}
      {sending && anim && <PaintToVideo name={open.name} sound={(open.sounds ?? []).some((s) => !s.muted)} fps={anim.fps} seconds={lengthOf(paint.layers, anim.length) / anim.fps} onSave={paint.save} to={toVideo!} onSay={paint.setMessage} onClose={() => setSending(false)} />}
      {exporting && <ExportDialog paint={paint} onClose={() => setExporting(false)} />}
      <p className="paint-foot" aria-live="polite">
        <span>{open.width} × {open.height}</span>
        {open.source && <span title={open.savedTo ? `Saved back as ${open.savedTo}` : 'Save back to Photo (Ctrl+S) to keep it beside the photo'}>From {open.source.split('/').pop()}</span>}
        {sel && <span>Selection {sel.bounds.w} × {sel.bounds.h}</span>}
        {onMask && <span>Painting on {layer!.name}'s mask</span>}
        <span>{!layer ? '' : anim && !playing && layer.cel && !covers(layer.cel, frameNow) ? 'No drawing on this frame' : layer.name}{layer?.locked ? ' · locked' : ''}</span>
        {anim && layer?.pose && <span>{usedOn(paint.layers, layer.canvas)}</span>}
        <span>{paint.saved ? 'Saved' : 'Saving…'}</span>
      </p>
    </>
  );
}

/** A frame shown faint as onion skin: tinted red (earlier) or green (later), kept while the pixels hold. */
const tints = new WeakMap<HTMLCanvasElement, { stamp: number; side: number; canvas: HTMLCanvasElement }>();
function tinted(c: HTMLCanvasElement, side: -1 | 1, stamp: number): HTMLCanvasElement {
  const kept = tints.get(c);
  if (kept && kept.stamp === stamp && kept.side === side) return kept.canvas;
  const out = blankCanvas(c.width, c.height);
  const g = out.getContext('2d')!;
  g.drawImage(c, 0, 0);
  const [r, gr, b] = ONION_TINT[side];
  g.globalCompositeOperation = 'source-atop'; g.fillStyle = `rgba(${r},${gr},${b},0.75)`; g.fillRect(0, 0, c.width, c.height);
  tints.set(c, { stamp, side, canvas: out });
  return out;
}

/** A row of the layer list: a layer, or a group's own. */
type StackRow = { layer: string } | { group: string };
/** The layers, top first: the one painted on is marked; each can be hidden, renamed, moved and blended. */
function LayersPanel({ paint }: { paint: PaintState }) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const layer = paint.layers.find((l) => l.id === paint.current) ?? null;
  /** The row being dragged, and where it would land. */
  const [moving, setMoving] = useState<{ what: StackRow; target?: StackRow; place?: 'above' | 'below' } | null>(null);
  if (!paint.open) return <p className="paint-layers-empty">Open a picture to see its layers.</p>;
  const full = !roomIn(paint.layers);
  // A group picked in the list (its row, not a layer): its actions are for the whole group and its settings show below.
  const group = picked ? paint.layers.find((l) => l.group?.id === picked)?.group ?? null : null;
  const pickLayer = (id: string) => { setPicked(null); paint.setCurrent(id); paint.setEditMask(false); };
  /** What can be done to a layer, or to a group (`group:` and its id). */
  const entriesOf = (id: string): ContextMenuItem[] => {
    if (id.startsWith('group:')) {
      const gid = id.slice(6), g = paint.layers.find((l) => l.group?.id === gid)?.group, span = groupSpan(paint.layers, gid);
      return g && span ? [
        { action: 'rename', label: 'Rename', run: () => setRenaming(id) },
        { label: g.visible ? 'Hide group' : 'Show group', run: () => paint.setGroup(gid, { visible: !g.visible }) },
        { label: g.closed ? 'Unfold' : 'Fold', run: () => paint.setGroup(gid, { closed: !g.closed }) },
        { label: 'Move up', separated: true, disabled: span[0] <= 0, run: () => paint.moveGroup(gid, -1) },
        { label: 'Move down', disabled: span[1] >= paint.layers.length - 1, run: () => paint.moveGroup(gid, 1) },
        { label: 'Ungroup', separated: true, run: () => { paint.ungroup(gid); setPicked(null); } },
      ] : [];
    }
    const l = paint.layers.find((x) => x.id === id);
    if (!l) return [];
    const at = paint.layers.indexOf(l), last = paint.layers.length - 1;
    // At its group's edge a step takes the layer out of the group.
    const out = (by: -1 | 1) => (l.group && paint.layers[at + by]?.group?.id !== l.group.id ? `, out of ${l.group.name}` : '');
    return [
      { action: 'rename', label: 'Rename', run: () => setRenaming(id) },
      { action: 'duplicate', label: 'Duplicate', keys: paint.selection ? undefined : 'Ctrl+J', disabled: full, run: () => paint.duplicateLayer(id) },
      { label: `Move up${out(-1)}`, separated: true, disabled: at <= 0 && !l.group, run: () => paint.moveLayer(id, -1) },
      { label: `Move down${out(1)}`, disabled: at >= last && !l.group, run: () => paint.moveLayer(id, 1) },
      l.group ? { label: `Ungroup ${l.group.name}`, run: () => paint.ungroup(l.group!.id) } : { label: 'Put in a new group', keys: 'Ctrl+G', run: () => paint.groupLayer(id) },
      ...(l.mask ? [
        { label: l.maskOff ? 'Turn mask on' : 'Turn mask off', separated: true, run: () => paint.setLayer(id, { maskOff: !l.maskOff }) },
        { label: 'Apply mask', run: () => paint.deleteMask(id, true) },
        { label: 'Delete mask', run: () => paint.deleteMask(id, false) },
      ] : [
        { label: 'Add mask', separated: true, run: () => paint.addMask(id) },
        ...(paint.selection ? [{ label: 'Mask from selection', run: () => paint.addMask(id, paint.selection!.mask) }] : []),
      ]),
      { label: l.clip ? 'Release clipping mask' : 'Clip to layer below', keys: 'Ctrl+Alt+G', disabled: at >= last, run: () => paint.setLayer(id, { clip: !l.clip }) },
      ...(l.text ? [{ label: 'Turn into pixels', separated: true, run: () => paint.rasterize(id) }] : []),
      ...(l.adjust ? [{ label: 'Reset adjustment', separated: true, disabled: isPlainAdjust(l.adjust), run: () => paint.setLayer(id, { adjust: plainAdjust() }) }] : []),
      { label: l.reference ? 'Stop using as reference' : 'Use as reference layer', separated: true, run: () => paint.setReference(id) },
      { label: l.locked ? 'Unlock' : 'Lock', run: () => paint.setLayer(id, { locked: !l.locked }) },
      { action: 'delete', label: 'Delete', danger: true, separated: true, disabled: last <= 0, run: () => paint.deleteLayer(id) },
    ];
  };
  const same = (a: StackRow | undefined, b: StackRow) => !!a && ('layer' in a ? 'layer' in b && a.layer === b.layer : 'group' in b && a.group === b.group);
  /** Dragging a row to another place in the stack. */
  const drags = (row: StackRow, name: string, still: boolean) => ({
    draggable: !still,
    'data-drop': moving && same(moving.target, row) ? moving.place : undefined,
    onDragStart: (e: DragEvent) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', name); setMoving({ what: row }); },
    onDragEnd: () => setMoving(null),
    onDragOver: (e: DragEvent) => {
      if (!moving) return;
      e.preventDefault(); e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect(), place = e.clientY < r.top + r.height / 2 ? 'above' as const : 'below' as const;
      if (!same(moving.target, row) || moving.place !== place) setMoving({ what: moving.what, target: row, place });
    },
    onDrop: (e: DragEvent) => {
      if (!moving) return;
      e.preventDefault(); e.stopPropagation();
      if (moving.target && moving.place) paint.placeInStack(moving.what, moving.target, moving.place);
      setMoving(null);
    },
  });
  return (
    <div className="paint-layers">
      {/* What is made here in words; what is done to a layer is in one menu, the same as a right-click on its row. */}
      <div className="paint-layer-tools" role="toolbar" aria-label="Layer tools">
        <button type="button" className="strip-btn paint-layer-new" aria-label="New layer" title="New layer (Ctrl+Shift+N)" disabled={full} onClick={paint.addLayer}><Icon d={PLUS} />Layer</button>
        <button type="button" className="strip-btn paint-layer-new" aria-label="New adjustment layer" title={paint.selection ? 'New adjustment layer, for the selection' : 'New adjustment layer'} disabled={full} onClick={() => { if (paint.addAdjustLayer(paint.selection?.mask)) paint.setSelection(null); }}><Icon d={PLUS} />Adjustment</button>
        <Menu label={group ? 'Group actions' : 'Layer actions'} align="end" entries={contextEntries(entriesOf(group ? `group:${group.id}` : layer?.id ?? ''))}
          trigger={<button type="button" className="strip-btn paint-layer-more" aria-label={group ? 'Group actions' : 'Layer actions'} title={group ? `More for ${group.name}` : layer ? `More for ${layer.name}` : 'Choose a layer first'} disabled={!group && !layer}><Icon d="M5 10h.01M10 10h.01M15 10h.01" /></button>} />
      </div>
      <ul className="paint-layer-list" role="listbox" aria-label="Layers">
        {paint.layers.map((l, i) => {
          const g = l.group;
          const head = g && paint.layers[i - 1]?.group?.id !== g.id ? (
            <li key={`group-${g.id}`} role="option" aria-selected={picked === g.id} aria-label={`Group ${g.name}`} className="paint-group" data-hidden={!g.visible || undefined} {...drags({ group: g.id }, g.name, renaming === `group:${g.id}`)}
              onClick={() => setPicked(g.id)} onDoubleClick={() => setRenaming(`group:${g.id}`)}
              onContextMenu={(e) => { e.preventDefault(); setPicked(g.id); setMenu({ id: `group:${g.id}`, x: e.clientX, y: e.clientY }); }}>
              <button type="button" className="paint-group-fold" aria-label={g.closed ? `Unfold ${g.name}` : `Fold ${g.name}`} aria-expanded={!g.closed} onClick={(e) => { e.stopPropagation(); paint.setGroup(g.id, { closed: !g.closed }); }}>
                <Icon d={g.closed ? 'M8 5.5l4.5 4.5L8 14.5' : 'M5.5 8l4.5 4.5L14.5 8'} />
              </button>
              <button type="button" className="paint-eye" aria-label={g.visible ? `Hide group ${g.name}` : `Show group ${g.name}`} aria-pressed={!g.visible} title={g.visible ? 'Hide the group' : 'Show the group'}
                onClick={(e) => { e.stopPropagation(); paint.setGroup(g.id, { visible: !g.visible }); }}>
                <Icon d={g.visible ? EYE : EYE_SHUT} />
              </button>
              <span className="paint-group-icon" aria-hidden="true"><Icon d={FOLDER} /></span>
              {renaming === `group:${g.id}` ? <NameField label="Group name" value={g.name} onDone={(n) => { setRenaming(null); if (n) paint.setGroup(g.id, { name: n.slice(0, 120) }); }} /> : <span className="paint-layer-name">{g.name}</span>}
              {g.opacity < 1 && <span className="paint-layer-blend">{Math.round(g.opacity * 100)}%</span>}
            </li>
          ) : null;
          if (g?.closed) return head;
          return [head, (
          <li key={l.id} role="option" aria-selected={!picked && l.id === paint.current} className="paint-layer" data-hidden={!l.visible || undefined} data-in-group={g ? true : undefined} data-group-hidden={g && !g.visible ? true : undefined} data-clip={l.clip || undefined} data-proposed={l.proposed ? true : undefined} title={l.proposed ? 'Added by Mobius: keep or discard it below the picture' : undefined}
            {...drags({ layer: l.id }, l.name, renaming === l.id)}
            onClick={() => pickLayer(l.id)} onDoubleClick={() => setRenaming(l.id)}
            onContextMenu={(e) => { e.preventDefault(); pickLayer(l.id); setMenu({ id: l.id, x: e.clientX, y: e.clientY }); }}>
            <button type="button" className="paint-eye" aria-label={l.visible ? `Hide ${l.name}` : `Show ${l.name}`} aria-pressed={!l.visible} title={l.visible ? 'Hide' : 'Show'}
              onClick={(e) => { e.stopPropagation(); paint.setLayer(l.id, { visible: !l.visible }); }}>
              <Icon d={l.visible ? EYE : EYE_SHUT} />
            </button>
            {l.clip && <span className="paint-layer-clip" title="Clipped to the layer below"><Icon d="M5 5h6.5a2 2 0 0 1 2 2v8.5M10.5 12.5l3 3 3-3" /></span>}
            {l.adjust
              ? <span className="paint-layer-adjust" title="An adjustment layer: it changes the layers below"><Icon d={ADJUST} /></span>
              : <LayerThumb layer={l} version={paint.version} width={paint.open!.width} height={paint.open!.height} target={!!l.mask && l.id === paint.current && !paint.editMask} />}
            {l.mask && (
              <button type="button" className="paint-mask-thumb" aria-label={`Paint on ${l.name}'s mask`} aria-pressed={l.id === paint.current && (paint.editMask || !!l.adjust)} data-off={l.maskOff || undefined}
                title={l.maskOff ? 'Mask (turned off)' : 'Mask: the brush hides, the eraser shows'} onClick={(e) => { e.stopPropagation(); paint.setCurrent(l.id); paint.setEditMask(true); }}>
                <LayerThumb layer={{ ...l, canvas: l.mask }} version={paint.version} width={paint.open!.width} height={paint.open!.height} mask />
              </button>
            )}
            {renaming === l.id ? <NameField label="Layer name" value={l.name} onDone={(n) => { setRenaming(null); if (n) paint.setLayer(l.id, { name: n.slice(0, 120) }); }} /> : <span className="paint-layer-name">{l.name}</span>}
            {l.text && <span className="paint-layer-lock" title="A text layer: edit it with the Text tool">Text</span>}
            {l.reference && <span className="paint-layer-lock" title="The reference layer: the paint bucket and magic wand read its lines">Reference</span>}
            {l.locked && <span className="paint-layer-lock" title="Locked">Locked</span>}
            {l.blend !== 'source-over' && <span className="paint-layer-blend">{BLENDS.find((b) => b.value === l.blend)?.label}</span>}
          </li>
          )];
        })}
      </ul>
      {group && (
        <div className="paint-layer-props" role="group" aria-label="Group">
          <Slider label="Group opacity" min={0} max={100} value={Math.round(group.opacity * 100)} format={(v) => `${Math.round(v)}%`} onChange={(v) => paint.setGroup(group.id, { opacity: v / 100 })} />
          <Button kind="quiet" onClick={() => { paint.ungroup(group.id); setPicked(null); }}>Ungroup</Button>
        </div>
      )}
      {layer && !group && (
        <div className="paint-layer-props">
          {layer.adjust && (
            <div className="paint-adjust" role="group" aria-label="Adjustment">
              {ADJUST_SLIDERS.map(({ key, label }) => (
                <Slider key={key} label={label} min={-100} max={100} value={layer.adjust![key]} format={(v) => `${v > 0 ? '+' : ''}${Math.round(v)}`} reset={0}
                  onChange={(v) => paint.setLayer(layer.id, { adjust: { ...layer.adjust!, [key]: Math.round(v) } })} />
              ))}
            </div>
          )}
          <Slider label="Opacity" min={0} max={100} value={Math.round(layer.opacity * 100)} format={(v) => `${Math.round(v)}%`} onChange={(v) => paint.setLayer(layer.id, { opacity: v / 100 })} />
          {!layer.adjust && <Select label="Blend" value={layer.blend} choices={BLENDS.map((b) => ({ value: b.value, label: b.label }))} onChange={(v: GlobalCompositeOperation) => paint.setLayer(layer.id, { blend: v })} />}
          {!layer.adjust && (() => {
            // Layer styles: a drop shadow and an outline, each turned on with its defaults and tuned below.
            const st = layer.style ?? {};
            // The brush's colour as last kept (the toolbar's own state lives with the picture).
            const brush = { color: (() => { try { return readBrushState(JSON.parse(window.localStorage.getItem(BRUSH_KEY) ?? '{}')).color; } catch { return '#1f2430'; } })() };
            const put = (next: LayerStyle) => paint.setLayer(layer.id, { style: next.shadow || next.stroke ? next : null });
            return (
              <div className="paint-style" role="group" aria-label="Layer style">
                <Checkbox label="Drop shadow" checked={!!st.shadow} onChange={(on) => put({ ...st, shadow: on ? { ...SHADOW } : null })} />
                {st.shadow && (
                  <>
                    <Slider label="Distance" min={0} max={100} value={st.shadow.distance} format={(v) => `${Math.round(v)} px`} reset={SHADOW.distance} onChange={(v) => put({ ...st, shadow: { ...st.shadow!, distance: Math.round(v) } })} />
                    <Slider label="Softness" min={0} max={100} value={st.shadow.blur} format={(v) => `${Math.round(v)} px`} reset={SHADOW.blur} onChange={(v) => put({ ...st, shadow: { ...st.shadow!, blur: Math.round(v) } })} />
                    <Slider label="Darkness" min={0} max={100} value={st.shadow.opacity} format={(v) => `${Math.round(v)}%`} reset={SHADOW.opacity} onChange={(v) => put({ ...st, shadow: { ...st.shadow!, opacity: Math.round(v) } })} />
                  </>
                )}
                <Checkbox label="Outline" checked={!!st.stroke} onChange={(on) => put({ ...st, stroke: on ? { size: STROKE_SIZE, color: brush.color } : null })} />
                {st.stroke && (
                  <>
                    <Slider label="Width" min={1} max={50} value={st.stroke.size} format={(v) => `${Math.round(v)} px`} reset={STROKE_SIZE} onChange={(v) => put({ ...st, stroke: { ...st.stroke!, size: Math.round(v) } })} />
                    <div className="paint-style-colour">
                      <span className="paint-style-swatch" style={{ background: st.stroke.color }} aria-hidden="true" />
                      <span>{st.stroke.color}</span>
                      <Button kind="quiet" disabled={st.stroke.color === brush.color} onClick={() => put({ ...st, stroke: { ...st.stroke!, color: brush.color } })}>Use brush color</Button>
                    </div>
                  </>
                )}
              </div>
            );
          })()}
        </div>
      )}
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={menu.id.startsWith('group:') ? 'Group' : 'Layer'} onClose={() => setMenu(null)} items={entriesOf(menu.id)} />,
        document.body,
      )}
    </div>
  );
}

/** A layer, small, on a checkerboard. */
function LayerThumb({ layer, version, width, height, mask, target }: { layer: PaintLayer; version: number; width: number; height: number; mask?: boolean; target?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const s = Math.min(40 / width, 40 / height);
    c.width = Math.max(1, Math.round(width * s)); c.height = Math.max(1, Math.round(height * s));
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    if (mask) {
      // A mask shows as black (hidden) and white (shown).
      g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
      const w = blankCanvas(c.width, c.height);
      const wg = w.getContext('2d')!;
      wg.drawImage(layer.canvas, 0, 0, c.width, c.height);
      wg.globalCompositeOperation = 'source-in'; wg.fillStyle = '#fff'; wg.fillRect(0, 0, c.width, c.height);
      g.drawImage(w, 0, 0);
      return;
    }
    g.drawImage(layer.canvas, 0, 0, c.width, c.height);
  }, [layer, version, width, height, mask]);
  return <canvas ref={ref} className="paint-layer-thumb" data-target={target || undefined} aria-hidden="true" />;
}
