// Tools, saved choices and small pieces that several parts of Paint's canvas use.
import { useState, type ReactNode, useRef } from 'react';
import type { MenuEntry } from '../../../ui';
import { type BrushSettings, brushById, readBrush, hexToRgb, BRUSH_SIZES } from '../paint-doc';
import { type TextSpec, type TextAlign, FONTS, TEXT_SIZES } from '../paint-text';
import type { SelectShape, Box, Placement, Selection } from '../paint-select';
import type { PaintLayer } from '../usePaint';


/** Smudge's dabs, a fraction of the brush's width apart: close, so the colour is pulled smoothly. */
export const SMUDGE_SPACING = 0.08;
export const SYM_KEY = 'mobius.paint.symmetry';
export const LIQUIFY_KEY = 'mobius.paint.liquify';
/** Twirl, pinch and bloat keep working while the brush is held still, a dab this often (ms). */
export const LIQUIFY_REPEAT = 40;
export type Tool = 'move' | 'select' | 'wand' | 'brush' | 'eraser' | 'smudge' | 'liquify' | 'clone' | 'heal' | 'gradient' | 'bucket' | 'text' | 'shape' | 'picker' | 'hand';
export const TOOLS: readonly { id: Tool; name: string; key: string; icon: string }[] = [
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
  { id: 'shape', name: 'Shape', key: 'U', icon: 'M3.5 10.5h7v6h-7zM9 8l7.5-4.500M12.500 3.300l4 .2-1.800 3.500' },
  { id: 'picker', name: 'Eyedropper', key: 'I', icon: 'M12.5 3.5l4 4M14.5 5.5l-8.8 8.8-2.2.5.5-2.2 8.8-8.8M11 7l2 2' },
  { id: 'hand', name: 'Hand', key: 'H', icon: 'M7 10V4.8a1.1 1.1 0 0 1 2.2 0V9M9.2 8.5V3.8a1.1 1.1 0 0 1 2.2 0v4.7M11.4 8.6V4.8a1.1 1.1 0 0 1 2.2 0v5M13.6 9.4V7.2a1.1 1.1 0 0 1 2.2 0V12c0 2.8-2 4.5-4.6 4.5H10c-1.6 0-2.6-.6-3.5-1.8L4 11.2a1.1 1.1 0 0 1 1.8-1.3L7 11.5' },
];
export const BRUSH_KEY = 'mobius.paint.brush';
export const GRID_KEY = 'mobius.paint.grid';
export const QUICKSHAPE_KEY = 'mobius.paint.quickshape';
/** The shape last drawn with the Shape tool, and whether boxes and ovals are filled. */
export const MARK_KEY = 'mobius.paint.shape';
export const PERSP_KEY = 'mobius.paint.perspective';
/** How near, in screen pixels, a press must be to a vanishing point to drag it. */
export const HANDLE_REACH = 10;
/** The zoom from which the pixel grid shows. */
export const GRID_ZOOM = 8;
export const TEXT_KEY = 'mobius.paint.text';
export type TextStyle = Pick<TextSpec, 'font' | 'size' | 'bold' | 'italic' | 'align'>;
export const ALIGNS: readonly { value: TextAlign; label: string }[] = [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }];
export function readTextStyle(): TextStyle {
  const d: TextStyle = { font: 'sans', size: 48, bold: false, italic: false, align: 'left' };
  try {
    const o = JSON.parse(window.localStorage.getItem(TEXT_KEY) ?? '{}') as Partial<TextStyle>;
    return { font: FONTS.some((f) => f.id === o.font) ? o.font! : d.font, size: typeof o.size === 'number' ? Math.min(TEXT_SIZES.max, Math.max(TEXT_SIZES.min, o.size)) : d.size, bold: o.bold === true, italic: o.italic === true, align: o.align === 'center' || o.align === 'right' ? o.align : 'left' };
  } catch { return d; }
}
export const SHAPES: readonly { value: SelectShape; label: string }[] = [{ value: 'rect', label: 'Rectangle' }, { value: 'ellipse', label: 'Ellipse' }, { value: 'lasso', label: 'Lasso' }];
/** The transform's handles: which side each is on, corners and edges' middles. */
export const HANDLES: readonly [number, number][] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
export const HANDLE_CURSOR: Record<string, string> = { '-1,-1': 'nwse-resize', '1,1': 'nwse-resize', '1,-1': 'nesw-resize', '-1,1': 'nesw-resize', '0,-1': 'ns-resize', '0,1': 'ns-resize', '-1,0': 'ew-resize', '1,0': 'ew-resize' };
/** Pixels lifted off a layer to move or transform: the layer without them, them, the selection's part, and where they go. */
export interface Lift { layer: PaintLayer; base: HTMLCanvasElement; content: HTMLCanvasElement; mask: HTMLCanvasElement | null; src: Box; t: Placement; label: string }
/** A point between the four corners (tl, tr, br, bl) by side: −1, 0 or 1 across and down. */
export const along = (c: [number, number][], hx: number, hy: number): [number, number] => {
  const u = (hx + 1) / 2, v = (hy + 1) / 2;
  const top = [c[0]![0] + (c[1]![0] - c[0]![0]) * u, c[0]![1] + (c[1]![1] - c[0]![1]) * u];
  const bottom = [c[3]![0] + (c[2]![0] - c[3]![0]) * u, c[3]![1] + (c[2]![1] - c[3]![1]) * u];
  return [top[0]! + (bottom[0]! - top[0]!) * v, top[1]! + (bottom[1]! - top[1]!) * v];
};
/** Black and white diagonal stripes, 4 px each, to draw a selection's outline with. */
export let stripes: HTMLCanvasElement | null = null;
export const antsPattern = (g: CanvasRenderingContext2D): CanvasPattern => {
  if (!stripes) {
    stripes = document.createElement('canvas');
    stripes.width = stripes.height = 8;
    const sg = stripes.getContext('2d')!;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { sg.fillStyle = (x + y) % 8 < 4 ? '#000' : '#fff'; sg.fillRect(x, y, 1, 1); }
  }
  return g.createPattern(stripes, 'repeat')!;
};
/** The selection's outline as a path, made once per selection. */
export const outlines = new WeakMap<Selection, Path2D>();
export const outlineOf = (sel: Selection): Path2D => {
  let p = outlines.get(sel);
  if (!p) {
    p = new Path2D();
    for (let i = 0; i < sel.edges.length; i += 4) { p.moveTo(sel.edges[i]!, sel.edges[i + 1]!); p.lineTo(sel.edges[i + 2]!, sel.edges[i + 3]!); }
    outlines.set(sel, p);
  }
  return p;
};
export const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;
export const PLUS = 'M10 4v12M4 10h12';
export const FOLDER = 'M3 5.5h5l1.5 1.5H17v8.5H3z';
export const EYE = 'M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5zM10 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z';
export const EYE_SHUT = 'M3.5 3.5l13 13M8 5.3c.6-.2 1.3-.3 2-.3 4.7 0 7.5 5 7.5 5s-.8 1.4-2.3 2.8M12.3 14.5c-.7.3-1.5.5-2.3.5-4.7 0-7.5-5-7.5-5s1-1.8 2.9-3.2';
export const ADJUST = 'M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM10 3.5v13M10 6.5h4.8M10 10h6.5M10 13.5h4.8';
export const inField = (t: EventTarget | null) => t instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable);

/** The brush in hand: its preset and settings (changed from the preset's as the person likes), colour and recent colours. */
export type BrushState = BrushSettings & { preset: string; color: string; eraserSize: number; recent: string[] };
export function readBrushState(saved: unknown): BrushState {
  const o = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const preset = brushById(typeof o.preset === 'string' ? o.preset : 'round');
  return {
    ...readBrush(o, preset), preset: preset.id,
    color: typeof o.color === 'string' && hexToRgb(o.color) ? o.color : '#1f2430',
    eraserSize: Math.min(BRUSH_SIZES.max, Math.max(BRUSH_SIZES.min, Number(o.eraserSize) || 40)),
    recent: Array.isArray(o.recent) ? o.recent.filter((c): c is string => typeof c === 'string' && !!hexToRgb(c)).slice(0, 10) : [],
  };
}
export function useBrush(): [BrushState, (b: Partial<BrushState>) => void] {
  const [b, setB] = useState<BrushState>(() => { try { return readBrushState(JSON.parse(window.localStorage.getItem(BRUSH_KEY) ?? '{}')); } catch { return readBrushState({}); } });
  return [b, (change) => setB((was) => { const next = { ...was, ...change }; try { window.localStorage.setItem(BRUSH_KEY, JSON.stringify(next)); } catch { /* Not kept. */ } return next; })];
}
export const OverItem = ({ children }: { children: ReactNode; priority?: string; menu?: MenuEntry[] }) => <span className="paint-over-item">{children}</span>;

/** A name typed in place: Enter keeps it, Escape or leaving puts the old one back. */
export function NameField({ label, value, onDone }: { label: string; value: string; onDone: (name: string | null) => void }) {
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
