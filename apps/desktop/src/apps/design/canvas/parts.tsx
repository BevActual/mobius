// Types, choices and small pieces that several parts of Design's canvas use.
import { STAR_INNER, polyPoints } from '../design-shapes';
import { useState, useRef, useEffect, type CSSProperties } from 'react';
import { turnId, keptTurns, KEPT_EVENT, keepTurn } from '../../../review/ReviewStrip';
import { turnShown } from '../../../review/shown-turn';
import { readBefore } from '../../../review/readBefore';
import { type DesignNode, type DesignDoc, type TextRun, type Decoration, type Shadow, type DesignFrame, parseDesign, type NodeType, type Blend, shadowsOf, resolveColor, typeOf, fontStack, gradientCss } from '../design-format';
import type { Guide, Handle } from '../design-view';
import { measurer, wrapText } from '../design-export';
import { rangeHas, styleRange, pieces, fitText } from '../design-text';
import { type PathPoint, pathPoints, segsD, shapeSegs } from '../design-path';
import { discardFiles } from '../../../review/discard-file';
import { ColorField, eyeDropper } from './inspector';


/** A path's points where they are in its frame, in px. */
export const placedPoints = (n: DesignNode): PathPoint[] => pathPoints(n).map((q) => q.map((v, i) => v + (i % 2 === 0 ? n.x : n.y)) as PathPoint);

/** Another design shared as a library: where it is, its name, and what it holds. */
export interface Library { path: string; title: string; doc: DesignDoc }

/** A new line: solid, 2 wide, in ink, with no arrowheads until they are asked for. */
export const lineNode = (id: string, box: { x: number; y: number; w: number; h: number; flip?: true }): DesignNode =>
  ({ id, type: 'line', name: 'Line', ...box, fill: 'transparent', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: '#1d1d1f', strokeWidth: 2 });

/** A picture file as base64, and its size in pixels. */
export async function readPicture(file: Blob): Promise<{ base64: string; dataUrl: string; w: number; h: number }> {
  const dataUrl = await new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.onerror = () => fail(new Error('That picture could not be read.')); r.readAsDataURL(file); });
  const size = await new Promise<{ w: number; h: number }>((done) => { const img = new Image(); img.onload = () => done({ w: img.naturalWidth || 200, h: img.naturalHeight || 200 }); img.onerror = () => done({ w: 200, h: 200 }); img.src = dataUrl; });
  return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), dataUrl, ...size };
}

export let measureCache: ((text: string, font: string) => number) | null | undefined;
/** Text widths as the canvas measures them, or null where there is no canvas to ask. */
/** Whether a text layer reads and sets the same as before an edit, so its box need not be fitted to its words again. */
/** From this many frames on a page, frames far outside the view are drawn without their layers. */
export const CULL_FROM = 12;
export const TYPE_KEYS = ['text', 'size', 'weight', 'font', 'letter', 'lineHeight', 'case', 'autoSize', 'w', 'h', 'textStyle'] as const;
export function sameType(a: DesignNode, b: DesignNode): boolean {
  return TYPE_KEYS.every((k) => a[k] === b[k]) && JSON.stringify(a.runs) === JSON.stringify(b.runs);
}

export function textMeasure(): ((text: string, font: string) => number) | null {
  if (measureCache === undefined) { try { measureCache = measurer(); } catch { measureCache = null; } }
  return measureCache;
}

/** A text layer's box fitted to its words where it follows them, in the type it is drawn in. */
export function fitWords(n: DesignNode, doc: DesignDoc): void {
  const measure = n.autoSize ? textMeasure() : null;
  if (!measure) return;
  const t = typeOf(n, doc);
  const wide = (x: string, weight: number) => measure(x, `${weight} ${t.size}px ${fontStack(t.font)}`) + t.letter * x.length;
  // Lines are broken by the heaviest part, so a bold word never leaves the last line outside the box.
  const heaviest = Math.max(t.weight, ...(n.runs ?? []).map((r) => r.weight ?? 0));
  fitText(n, doc, (x) => wide(x, n.autoSize === 'height' ? heaviest : t.weight), (x, w) => wrapText(x, w, (s) => wide(s, heaviest)), (p) => wide(p.text, p.weight ?? t.weight));
}

/**
 * A text layer's words, and the look of the part picked in them: bold, italic, underlined or coloured (Ctrl+B, Ctrl+I,
 * Ctrl+U), over the layer's own.
 */
export function RichTextFields({ node, doc, onText, onRuns }: { node: DesignNode; doc: DesignDoc; onText: (text: string) => void; onRuns: (runs: TextRun[]) => void }) {
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const area = useRef<HTMLTextAreaElement>(null);
  const [from, to] = range[1] > range[0] ? range : [0, 0];
  const picked = to > from;
  const toggle = (key: 'weight' | 'italic' | 'decoration', on: number | boolean | Decoration) => {
    if (!picked) return;
    const has = rangeHas(node.text, node.runs, from, to, key, on);
    onRuns(styleRange(node.text, node.runs, from, to, { [key]: has ? null : on }));
    requestAnimationFrame(() => area.current?.setSelectionRange(from, to));
  };
  const keep = () => { const a = area.current; if (a) setRange([a.selectionStart, a.selectionEnd]); };
  const colour = pieces(node.text, node.runs).find((p) => p.from <= from && p.from + p.text.length > from)?.color ?? node.color;
  return (
    <>
      <label className="design-text"><span>Text</span>
        <textarea ref={area} aria-label="Text" value={node.text} rows={3} maxLength={2000} onSelect={keep} onKeyUp={keep} onMouseUp={keep}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
            const k = e.key.toLowerCase();
            if (k === 'b') { e.preventDefault(); toggle('weight', 700); }
            else if (k === 'i') { e.preventDefault(); toggle('italic', true); }
            else if (k === 'u') { e.preventDefault(); toggle('decoration', 'underline'); }
          }} />
      </label>
      <div className="design-row" role="group" aria-label="Picked words">
        <button type="button" className="btn" disabled={!picked} aria-pressed={picked && rangeHas(node.text, node.runs, from, to, 'weight', 700)} aria-label="Bold" title="Bold the picked words (Ctrl+B)" onClick={() => toggle('weight', 700)}><b>B</b></button>
        <button type="button" className="btn" disabled={!picked} aria-pressed={picked && rangeHas(node.text, node.runs, from, to, 'italic', true)} aria-label="Italic" title="Italic (Ctrl+I)" onClick={() => toggle('italic', true)}><i>I</i></button>
        <button type="button" className="btn" disabled={!picked} aria-pressed={picked && rangeHas(node.text, node.runs, from, to, 'decoration', 'underline')} aria-label="Underline" title="Underline (Ctrl+U)" onClick={() => toggle('decoration', 'underline')}><u>U</u></button>
        {node.runs?.length ? <button type="button" className="btn" title="Set all the words in the layer's own look" onClick={() => onRuns([])}>Clear</button> : null}
      </div>
      {picked && <ColorField label="Picked words" value={colour} doc={doc} onChange={(c) => onRuns(styleRange(node.text, node.runs, from, to, { color: c === node.color ? null : c }))} />}
    </>
  );
}

/** A layer's or frame's shadows set: the first as its shadow, the rest after it. */
export function setShadows(n: { shadow?: Shadow; shadows?: Shadow[] }, list: readonly Shadow[]): void {
  if (list[0]) n.shadow = list[0]; else delete n.shadow;
  if (list.length > 1) n.shadows = list.slice(1); else delete n.shadows;
}

/** A layer that a click or a box on the canvas can pick: not hidden, not locked. */
export const canPick = (n: DesignNode) => !n.hidden && !n.locked;

export function findNode(doc: DesignDoc, id: string | null): { frame: DesignFrame; node: DesignNode | null } | null {
  for (const frame of doc.frames) {
    if (frame.id === id) return { frame, node: null };
    const node = frame.children.find((c) => c.id === id);
    if (node) return { frame, node };
  }
  return null;
}

/** What Mobius changed in the open design in its last turn: kept, or the design as it was before. */
export function useDesignReview(review: { conversation: string } | null | undefined, file: string | null, version: unknown) {
  const [kept, setKept] = useState(false);
  const [before, setBefore] = useState<DesignDoc | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const check = async () => {
      if (!review) { setKept(false); return; }
      const last = await window.mobius.changes?.lastTurn(review.conversation).catch(() => null);
      const id = last && 'checkpoint' in last ? turnId(review.conversation, last.checkpoint) : null;
      if (live) setKept(id !== null && keptTurns('design').includes(id));
    };
    void check();
    window.addEventListener(KEPT_EVENT, check);
    return () => { live = false; window.removeEventListener(KEPT_EVENT, check); };
  }, [review?.conversation, file, version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!review || kept || !file) { setBefore(undefined); return; }
    return readBefore(review.conversation, file, (text) => {
      const parsed = text === null ? null : parseDesign(text);
      setBefore(parsed === null ? null : 'doc' in parsed ? parsed.doc : undefined);
    });
  }, [review?.conversation, kept, file, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = async () => {
    if (!review) return;
    const id = await turnShown(review.conversation, 'design');
    if (id) keepTurn(id, 'design');
    setKept(true);
  };
  const discard = async () => {
    if (!review || !file) return;
    await discardFiles(review.conversation, [file]);
  };
  return { before, keep, discard };
}

/** A polygon or star layer: a closed path that keeps its sides, so they can be changed later. */
export function polyNode(id: string, kind: 'polygon' | 'star', box: { x: number; y: number; w: number; h: number }): DesignNode {
  const shape = kind === 'star' ? { sides: 5, inner: STAR_INNER } : { sides: 3 };
  return { id, type: 'path', name: kind === 'star' ? 'Star' : 'Polygon', ...box, fill: '#d9d9de', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0, points: polyPoints(shape), closed: true, shape };
}
/** A colour picked from anywhere on screen as #rrggbb, or null when the eyedropper was closed (Esc) or there is none. */
export async function pickFromScreen(): Promise<string | null> {
  const Dropper = eyeDropper();
  if (!Dropper) return null;
  try {
    const hex = (await new Dropper().open()).sRGBHex;
    // Some systems give rgb(…) rather than hex.
    const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(hex);
    return rgb ? `#${[rgb[1], rgb[2], rgb[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('')}` : hex.toLowerCase();
  } catch { return null; }
}

export type Tool = 'move' | 'frame' | 'rect' | 'ellipse' | 'polygon' | 'star' | 'line' | 'text' | 'pen' | 'comment';
/** The picture kind Export makes, remembered between designs. */
export const EXPORT_FORMAT_KEY = 'mobius.design.exportFormat';
export const TOOL_KEYS: Record<string, Tool> = { v: 'move', f: 'frame', a: 'frame', r: 'rect', o: 'ellipse', l: 'line', t: 'text', p: 'pen', c: 'comment' };
/** The pictures a design can take: what a browser can show. */
export const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp|svg\+xml)$/;

export type Drag =
  | { kind: 'pan'; startX: number; startY: number; panX: number; panY: number }
  | { kind: 'move'; ids: string[]; startX: number; startY: number; dx: number; dy: number; guides: Guide[]; frame: string | null; moved: boolean }
  | { kind: 'resize'; id: string; handle: Handle; startX: number; startY: number; dx: number; dy: number; keep: boolean }
  | { kind: 'guide'; axis: 'x' | 'y'; frame: string | null; index: number | null; x: number; y: number }
  | { kind: 'draw'; tool: Exclude<Tool, 'move' | 'pen' | 'comment'>; frame: string | null; x0: number; y0: number; x1: number; y1: number; snap?: boolean }
  | { kind: 'pen'; x0: number; y0: number }
  | { kind: 'point'; id: string; i: number; part: 0 | 1 | 2; startX: number; startY: number; dx: number; dy: number }
  | { kind: 'pick'; frame: string | null; x0: number; y0: number; x1: number; y1: number; add: string[]; moved: boolean };

export const ICON = {
  find: 'M8.5 3.5a5 5 0 1 0 0 10 5 5 0 1 0 0-10zM12.2 12.2 16.5 16.5',
  history: 'M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 1 0 0-13zM10 6.5V10l2.5 1.5',
  eyedrop: 'M13.5 3.5l3 3-2 2-3-3zM11.5 5.5l3 3L7 16H4v-3z',
  move: 'M5 3l10 6.5-4.5 1L13 16l-2 1-2.5-5.5L5 15z',
  frame: 'M6 3v14M14 3v14M3 6h14M3 14h14',
  rect: 'M4 5h12v10H4z',
  ellipse: 'M10 4.5c3.6 0 6.5 2.5 6.5 5.5s-2.9 5.5-6.5 5.5S3.5 13 3.5 10 6.4 4.5 10 4.5z',
  polygon: 'M10 3.5l6.5 12h-13z',
  comment: 'M4 15.5V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7.5z',
  star: 'M10 3l2.1 4.5 4.9.6-3.6 3.4.9 4.9L10 14l-4.3 2.4.9-4.9L3 8.1l4.9-.6z',
  text: 'M5 5h10M10 5v11M8 16h4',
  line: 'M4 16 16 4',
  path: 'M4 15c2-8 5-10 8-10M12 5l4 4M16 9c-3 0-5 3-5 7',
  pen: 'M10 3l5 9-5 5-5-5zM10 3v7M10 10.5a1 1 0 1 0 0-.01',
  play: 'M6 4l10 6-10 6z',
  union: 'M3 3h9v5h5v9H8v-5H3z', subtract: 'M3 3h9v5H8v4H3zM8 8h9v9H8z', intersect: 'M3 3h9v9H3zM8 8h9v9H8zM8 8h4v4H8z', exclude: 'M3 3h9v9H3zM8 8h9v9H8z',
  image: 'M3.5 4.5h13v11h-13zM3.5 13l4-4 3 3 2-2 4 4M13 8.2a1.2 1.2 0 1 0 0-.01',
  alignLeft: 'M4 3v14M7 6h9M7 11h5', alignCenter: 'M10 3v14M5 6h10M7 12h6', alignRight: 'M16 3v14M4 6h9M8 11h5',
  alignTop: 'M3 4h14M6 7v9M11 7v5', alignMiddle: 'M3 10h14M6 5v10M12 7v6', alignBottom: 'M3 16h14M6 4v9M11 8v5',
  spreadX: 'M3 4v12M17 4v12M8 7h4v6H8z', spreadY: 'M4 3h12M4 17h12M7 8h6v4H7z',
  shown: 'M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5zM10 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z',
  hidden: 'M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5zM3.5 3.5l13 13',
  locked: 'M5.5 9h9v7.5h-9zM7.5 9V6.5a2.5 2.5 0 0 1 5 0V9',
  unlocked: 'M5.5 9h9v7.5h-9zM7.5 9V6.5a2.5 2.5 0 0 1 4.9-.7',
  component: 'M10 2.5 13.5 6 10 9.5 6.5 6zM10 10.5l3.5 3.5-3.5 3.5-3.5-3.5zM2.5 10 6 6.5 9.5 10 6 13.5zM10.5 10 14 6.5l3.5 3.5-3.5 3.5z',
  instance: 'M10 3l7 7-7 7-7-7z',
  group: 'M3.5 5.5h13v9h-13zM3.5 5.5l2-2h4l2 2',
  stackColumn: 'M4 3.5h12v5H4zM4 11.5h12v5H4z',
  mask: 'M3.5 3.5h13v13h-13zM10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7',
  stackRow: 'M3.5 4h5v12h-5zM11.5 4h5v12h-5z',
  fit: 'M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4',
  front: 'M6 3h8v6H6zM4 12h12M4 15h12', forward: 'M10 15V5M6 9l4-4 4 4', backward: 'M10 5v10M6 11l4 4 4-4', back: 'M4 5h12M4 8h12M6 11h8v6H6z',
} as const;
export const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;
export const KIND: Record<NodeType, string> = { path: 'Path', text: 'Text', ellipse: 'Ellipse', rect: 'Rectangle', instance: 'Copy', image: 'Image', line: 'Line' };

/**
 * A layer's or frame's effects as CSS: turned about its middle, its drop shadow (a box shadow on a shape, so it can
 * spread; on text and lines, around what is drawn), and blurred.
 */
export function effectCss(n: { type?: NodeType; rotate?: number; shadow?: Shadow; shadows?: Shadow[]; blur?: number; blend?: Blend; backdrop?: number }, doc: DesignDoc): CSSProperties {
  const out: CSSProperties = {};
  if (n.rotate) out.transform = `rotate(${n.rotate}deg)`;
  const filters: string[] = [];
  const boxes: string[] = [];
  for (const sh of shadowsOf(n)) {
    const c = resolveColor(sh.color, doc.styles);
    // Text, lines and paths draw no box: their shadow follows what is drawn, and has no inside.
    if (n.type === 'text' || n.type === 'line' || n.type === 'path') { if (!sh.inner) filters.push(`drop-shadow(${sh.x}px ${sh.y}px ${sh.blur / 2}px ${c})`); }
    else boxes.push(`${sh.inner ? 'inset ' : ''}${sh.x}px ${sh.y}px ${sh.blur}px ${sh.spread}px ${c}`);
  }
  if (boxes.length) out.boxShadow = boxes.join(', ');
  if (n.blur) filters.push(`blur(${n.blur}px)`);
  if (filters.length) out.filter = filters.join(' ');
  if (n.blend) out.mixBlendMode = n.blend;
  if (n.backdrop) out.backdropFilter = `blur(${n.backdrop}px)`;
  return out;
}

/** A text layer's look on the canvas: its type (or its text style's), colour, alignment, decoration and case. */
export function textCss(n: DesignNode, doc: DesignDoc): CSSProperties {
  const t = typeOf(n, doc);
  return {
    color: resolveColor(n.color, doc.styles), fontFamily: fontStack(t.font), fontSize: t.size, fontWeight: t.weight, textAlign: n.align, lineHeight: t.lineHeight,
    ...(t.letter ? { letterSpacing: t.letter } : {}),
    ...(n.decoration ? { textDecoration: n.decoration === 'strike' ? 'line-through' : 'underline' } : {}),
    ...(n.case ? { textTransform: n.case === 'upper' ? 'uppercase' : 'lowercase' } : {}),
  };
}

/** A border drawn inside the edge, as Figma's inside stroke: an outline pulled in by its own width, so it follows the corners. */
export function strokeStyle(t: { stroke: string; strokeWidth: number }, doc: DesignDoc): CSSProperties {
  if (t.strokeWidth <= 0 || t.stroke === 'transparent') return {};
  return { outline: `${t.strokeWidth}px solid ${resolveColor(t.stroke, doc.styles)}`, outlineOffset: -t.strokeWidth };
}

/** A layer's or frame's new name, typed in the layer list (double-click). */
/** The design's pages, above its layers: one is shown; + adds one, a double-click renames one, × deletes one and its frames. */
/** A layer's own picture in the list: its shape in its color, its photo, or a letter for text. */
export function LayerMark({ node, doc, pictures }: { node: DesignNode; doc: DesignDoc; pictures: Readonly<Record<string, string>> }) {
  const src = node.type === 'image' && node.src ? pictures[node.src] : undefined;
  if (src) return <span className="design-layer-kind" aria-hidden="true"><img src={src} alt="" draggable={false} /></span>;
  const top = node.fills?.[node.fills.length - 1];
  const paint = node.gradient ?? (top && 'gradient' in top ? top.gradient : undefined);
  const flat = resolveColor(node.fill, doc.styles);
  const line = node.strokeWidth > 0 ? resolveColor(node.stroke, doc.styles) : undefined;
  if ((node.type === 'rect' || node.type === 'ellipse') && (paint || flat !== 'transparent' || line)) {
    const background = paint ? gradientCss(paint, doc.styles) : flat;
    // Its own proportions, in the room a row has.
    const wide = node.w / Math.max(1, node.h), w = wide >= 1 ? 16 : Math.max(6, 16 * wide), h = wide >= 1 ? Math.max(6, 16 / wide) : 16;
    return <span className="design-layer-kind" aria-hidden="true"><span className="design-layer-swatch" style={{ width: w, height: h, background, borderRadius: node.type === 'ellipse' ? '50%' : Math.min(5, Math.max(1, (node.radius / Math.max(1, node.w)) * w)), ...(line ? { borderColor: line } : {}) }} /></span>;
  }
  if (node.type === 'path' && node.w > 0 && node.h > 0) {
    const m = Math.max(node.w, node.h) * 0.06;
    return <span className="design-layer-kind" aria-hidden="true"><svg className="design-layer-path" viewBox={`${-m} ${-m} ${node.w + m * 2} ${node.h + m * 2}`}><path d={segsD(shapeSegs(node))} style={{ fill: flat === 'transparent' ? 'none' : flat, stroke: line ?? 'none', strokeWidth: Math.max(node.strokeWidth, m) }} /></svg></span>;
  }
  return <span className="design-layer-kind" aria-hidden="true" data-component={node.type === 'instance' || undefined}><Icon d={ICON[node.type]} /></span>;
}

export function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(name);
  return <input className="design-rename" aria-label="Layer name" autoFocus value={text} maxLength={80} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} onBlur={() => onDone(text.trim() || null)} onKeyDown={(e) => { if (e.key === 'Enter') onDone(text.trim() || null); if (e.key === 'Escape') onDone(null); }} />;
}
