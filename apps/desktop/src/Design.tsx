import { styleFromColor, usedColors } from './design-used';
import { cornersCss, polyPoints, STAR_INNER, MIN_SIDES, MAX_SIDES, type Corners } from './design-shapes';
import { createPortal } from 'react-dom';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { newItemIn, NotesSidebar, type SidebarWords } from './NotesSidebar';
import { newestPage, pageKey, type NotesState } from './useNotes';
import { HereNow, PeopleOnCanvas, useRoom, type Person } from './shared-people';
import { Checkbox, PanelLayout, ToolbarControls, useListAside, useOneBar, useToolbarTabs, BAR_ICONS, ToolbarUndoFrom, type PanelSpec } from './ui';
import { DesignBar, type DesignPart } from './DesignBar';
import { EmptyState } from './EmptyState';
import { RowCover, WorkWall, hasWork, useWall } from './WorkWall';
import { KEPT_EVENT, keepTurn, keptTurns, turnId } from './ReviewStrip';
import { readBefore } from './readBefore';
import { bringAllStyles, bringIn, outOfDate, shared, takeUpdates } from './design-library';
import { GradientEditor } from './DesignGradient';
import { fading } from './design-gradient';
import { addressOf, addMode, colourIn, inMode, isMask, masksOf, removeMode, renameMode, FITS, type Fit, type LayoutGrid, type Paint, type Transition } from './design-format';
import { bindProp, freshPropName, propsOf, renameProp, type PropKind, addVariant, pickVariant, pinned, swapVariant, variantProps, variantsOf, type Pin, type PinX, type PinY, addPage, deletePage, moveToPage, pageOf, pagesOf, changedIds, componentOf, contrast, copyOf, detach, fontStack, gradientCircle, gradientCss, gradientLine, gradientStops, type Gradient, type Shadow, FONTS, freshId, setType, typeOf, groupLayers, groupChain, layoutFrame, membersOf, orderByPlace, placedBy, stackLayers, tidyGroups, ungroup, withGroup, type DesignGroup, type Stretch, lineEnds, lineFrom, makeComponent, moveLayer, nextFramePlace, withOverride, parseDesign, resolveColor, writeDesign, type DesignDoc, type DesignFrame, type DesignNode, type Layout, type LineEnds, type NodeType, type TextRun, type Decoration, type Limits, type Blend, BLENDS, shadowsOf } from './design-format';
import type { Guest } from './guest-pages';
import { onCommand } from './commands';
import { useUndo } from './useUndo';
import { ReviewActions, WhyThis } from './ReviewBar';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { distances, gridBoxes, rulerStep, turnedResize, unturn, alignBoxes, around, boxFrom, boxesTouching, distributeBoxes, HANDLES, resizeBox, snapBox, zoomOnto, type AlignHow, type Guide, type Handle } from './design-view';
import { placeSvg, readSvg } from './design-svg-import';
import { EXPORT_ALBUM, IMAGE_FORMATS, exportFrame, exportLayer, exportPdf, exportSvg, exportTokens, loadPictures, measurer, wrapText, type ImageFormat } from './design-export';
import { frameReact, layerCss } from './design-react';
import { reactToFrame } from './design-react-import';
import { frameSvg } from './design-svg';
import { pictureFromUrl } from './picture';
import { fitText, pieces, rangeHas, shiftRuns, styleRange } from './design-text';
import { BOOL_NAME, BOOL_OPS, boundsOf, fitPath, movePathPoint, outlined, pathPoints, placedSegs, pointSegs, segsD, shapeSegs, type BoolOp, type PathPoint } from './design-path';

/** A path's points where they are in its frame, in px. */
const placedPoints = (n: DesignNode): PathPoint[] => pathPoints(n).map((q) => q.map((v, i) => v + (i % 2 === 0 ? n.x : n.y)) as PathPoint);
import { Present } from './design-present';
import { SITE_WIDTHS, SitePanel, SiteStage, useDesignSite } from './DesignSite';
import { DesignHistory } from './design-history';
import { FindReplaceDialog } from './FindReplace';
import { onFindKey } from './ui/find-box';
import { findText, replaceAllText } from './design-find';
import { lookOf, matchingLayers, pasteLook, type Look } from './design-look';
import { CommentList, CommentPins, commentAt, freshCommentId, type CommentDraft } from './design-comments';
import { discardFiles } from './discard-file';
import './design.css';

/** Another design shared as a library: where it is, its name, and what it holds. */
interface Library { path: string; title: string; doc: DesignDoc }
export const DESIGN_WORDS: SidebarWords = { app: 'Design', group: 'folder', groups: 'Folders', item: 'design', items: 'designs', about: 'Designs are kept as JSON files in your workspace, frames and their layers, so the agent can read and change them too.', defaultGroup: 'Designs' };

export function DesignSidebar(props: { designs: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('./SideNew').Start[]; onStart?: (prompt: string) => void; /** Typefaces, in the same folders. */ guests?: readonly Guest[]; icon?: ReactNode; onHost?: () => void }) {
  const { designs, ...rest } = props;
  return <NotesSidebar notes={designs} words={DESIGN_WORDS} picture={(p) => <RowCover kind="designs" app="design" path={p.path} modified={p.modified} way={p.way} />} {...rest} />;
}

/** A new line: solid, 2 wide, in ink, with no arrowheads until they are asked for. */
const lineNode = (id: string, box: { x: number; y: number; w: number; h: number; flip?: true }): DesignNode =>
  ({ id, type: 'line', name: 'Line', ...box, fill: 'transparent', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: '#1d1d1f', strokeWidth: 2 });

/** A picture file as base64, and its size in pixels. */
async function readPicture(file: Blob): Promise<{ base64: string; dataUrl: string; w: number; h: number }> {
  const dataUrl = await new Promise<string>((done, fail) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.onerror = () => fail(new Error('That picture could not be read.')); r.readAsDataURL(file); });
  const size = await new Promise<{ w: number; h: number }>((done) => { const img = new Image(); img.onload = () => done({ w: img.naturalWidth || 200, h: img.naturalHeight || 200 }); img.onerror = () => done({ w: 200, h: 200 }); img.src = dataUrl; });
  return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), dataUrl, ...size };
}

let measureCache: ((text: string, font: string) => number) | null | undefined;
/** Text widths as the canvas measures them, or null where there is no canvas to ask. */
/** Whether a text layer reads and sets the same as before an edit, so its box need not be fitted to its words again. */
/** From this many frames on a page, frames far outside the view are drawn without their layers. */
const CULL_FROM = 12;
/** Below this zoom, on such a page, frames are drawn as a picture each. */
const THUMB_BELOW = 0.3;
const TYPE_KEYS = ['text', 'size', 'weight', 'font', 'letter', 'lineHeight', 'case', 'autoSize', 'w', 'h', 'textStyle'] as const;
function sameType(a: DesignNode, b: DesignNode): boolean {
  return TYPE_KEYS.every((k) => a[k] === b[k]) && JSON.stringify(a.runs) === JSON.stringify(b.runs);
}

function textMeasure(): ((text: string, font: string) => number) | null {
  if (measureCache === undefined) { try { measureCache = measurer(); } catch { measureCache = null; } }
  return measureCache;
}

/** A text layer's words: with parts set apart, each in a span of its look. */
function TextBody({ node, doc }: { node: DesignNode; doc: DesignDoc }) {
  if (!node.runs?.length) return <>{node.text}</>;
  return <>{pieces(node.text, node.runs).map((p) => <span key={p.from} style={{ ...(p.weight ? { fontWeight: p.weight } : {}), ...(p.italic ? { fontStyle: 'italic' } : {}), ...(p.color ? { color: resolveColor(p.color, doc.styles) } : {}), ...(p.decoration ? { textDecoration: p.decoration === 'strike' ? 'line-through' : 'underline' } : {}) }}>{p.text}</span>)}</>;
}

/**
 * A text layer's words, and the look of the part picked in them: bold, italic, underlined or coloured (Ctrl+B, Ctrl+I,
 * Ctrl+U), over the layer's own.
 */
function RichTextFields({ node, doc, onText, onRuns }: { node: DesignNode; doc: DesignDoc; onText: (text: string) => void; onRuns: (runs: TextRun[]) => void }) {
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
function setShadows(n: { shadow?: Shadow; shadows?: Shadow[] }, list: readonly Shadow[]): void {
  if (list[0]) n.shadow = list[0]; else delete n.shadow;
  if (list.length > 1) n.shadows = list.slice(1); else delete n.shadows;
}

/** A layer's CSS, as a developer would write it, to read or copy (Figma's Dev Mode inspect). */
function InspectSection({ doc, frame, node, onNotice }: { doc: DesignDoc; frame: DesignFrame; node: DesignNode; onNotice: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const css = open ? layerCss(doc, frame, node.id) : null;
  return (
    <Section title="Code" add={open ? undefined : { label: 'Show CSS', run: () => setOpen(true) }}>
      {!open ? null : css === null ? <p className="design-hint">This layer is drawn as part of its group.</p> : (
        <>
          <pre className="design-code" aria-label="CSS">{css}</pre>
          <div className="design-row">
            <button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(css).then(() => onNotice(`Copied the CSS of ${node.name}`), () => onNotice('The CSS could not be copied.'))}>Copy CSS</button>
            <button type="button" className="btn" onClick={() => setOpen(false)}>Hide</button>
          </div>
        </>
      )}
    </Section>
  );
}

/** A layer that a click or a box on the canvas can pick: not hidden, not locked. */
const canPick = (n: DesignNode) => !n.hidden && !n.locked;

function findNode(doc: DesignDoc, id: string | null): { frame: DesignFrame; node: DesignNode | null } | null {
  for (const frame of doc.frames) {
    if (frame.id === id) return { frame, node: null };
    const node = frame.children.find((c) => c.id === id);
    if (node) return { frame, node };
  }
  return null;
}

/** What Mobius changed in the open design in its last turn: kept, or the design as it was before. */
function useDesignReview(review: { conversation: string } | null | undefined, file: string | null, version: unknown) {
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
    const last = await window.mobius.changes?.lastTurn(review.conversation).catch(() => null);
    const id = last && 'checkpoint' in last ? turnId(review.conversation, last.checkpoint) : null;
    if (id) keepTurn(id, 'design');
    setKept(true);
  };
  const discard = async () => {
    if (!review || !file) return;
    await discardFiles(review.conversation, [file]);
  };
  return { before, keep, discard };
}

function Field({ label, value, onChange, min, step = 1, wide, short }: { label: string; value: number; onChange: (n: number) => void; min?: number; step?: number; wide?: boolean; /** Shown in place of the label where room is short; the label stays its name. */ short?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const done = () => { const n = Number(text); if (Number.isFinite(n) && text.trim() !== '') onChange(min !== undefined ? Math.max(min, n) : n); else setText(String(value)); };
  return (
    <label className="design-field" data-wide={wide || undefined} title={short ? label : undefined}>
      <span>{short ?? label}</span>
      <input aria-label={label} inputMode="decimal" value={text} step={step} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') { done(); (e.target as HTMLInputElement).blur(); } }} />
    </label>
  );
}

/** A polygon or star layer: a closed path that keeps its sides, so they can be changed later. */
function polyNode(id: string, kind: 'polygon' | 'star', box: { x: number; y: number; w: number; h: number }): DesignNode {
  const shape = kind === 'star' ? { sides: 5, inner: STAR_INNER } : { sides: 3 };
  return { id, type: 'path', name: kind === 'star' ? 'Star' : 'Polygon', ...box, fill: '#d9d9de', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0, points: polyPoints(shape), closed: true, shape };
}

const CORNER_NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left'] as const;
const CORNER_SHORT = ['TL', 'TR', 'BR', 'BL'] as const;
/** A rectangle's corners: one radius, or each on its own once "Each corner" is on (as Figma's independent corners). */
function CornerFields({ node, onCorners }: { node: DesignNode; onCorners: (c: Corners | null) => void }) {
  const c = node.corners;
  return (
    <div className="design-corners">
      <button type="button" className="design-corners-toggle" aria-pressed={!!c} title={c ? 'One radius for every corner' : 'Round each corner on its own'} onClick={() => onCorners(c ? null : [node.radius, node.radius, node.radius, node.radius])}>
        <Icon d="M4 9V6a2 2 0 0 1 2-2h3M11 4h3a2 2 0 0 1 2 2v3M16 11v3a2 2 0 0 1-2 2h-3M9 16H6a2 2 0 0 1-2-2v-3" />Each corner
      </button>
      {c && (
        <div className="design-grid" role="group" aria-label="Corners">
          {CORNER_NAMES.map((name, i) => <Field key={name} label={name} short={CORNER_SHORT[i]} value={c[i]!} min={0} onChange={(v) => { const next = [...c] as Corners; next[i] = v; onCorners(next); }} />)}
        </div>
      )}
    </div>
  );
}

/** A polygon's sides, or a star's points and how far in its inner points sit. */
function ShapeFields({ shape, onShape }: { shape: { sides: number; inner?: number }; onShape: (s: { sides: number; inner?: number }) => void }) {
  const star = shape.inner !== undefined;
  return (
    <Section title={star ? 'Star' : 'Polygon'}>
      <div className="design-grid">
        <Field label={star ? 'Points' : 'Sides'} value={shape.sides} min={MIN_SIDES} onChange={(v) => onShape({ ...shape, sides: Math.min(MAX_SIDES, Math.round(v)) })} />
        {star && <Field label="Inner %" value={Math.round(shape.inner! * 100)} min={5} onChange={(v) => onShape({ ...shape, inner: Math.min(100, v) / 100 })} />}
      </div>
    </Section>
  );
}

/** The screen's eyedropper, where the system has one (Chromium and WebView2 do; WebKit does not). */
type EyeDropperLike = { open: () => Promise<{ sRGBHex: string }> };
const eyeDropper = (): (new () => EyeDropperLike) | null => (window as unknown as { EyeDropper?: new () => EyeDropperLike }).EyeDropper ?? null;
/** A colour picked from anywhere on screen as #rrggbb, or null when the eyedropper was closed (Esc) or there is none. */
async function pickFromScreen(): Promise<string | null> {
  const Dropper = eyeDropper();
  if (!Dropper) return null;
  try {
    const hex = (await new Dropper().open()).sRGBHex;
    // Some systems give rgb(…) rather than hex.
    const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(hex);
    return rgb ? `#${[rgb[1], rgb[2], rgb[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('')}` : hex.toLowerCase();
  } catch { return null; }
}

function ColorField({ label, value, doc, onChange, bare }: { label: string; value: string; doc: DesignDoc; onChange: (c: string) => void; bare?: boolean }) {
  const shown = resolveColor(value, doc.styles);
  const plain = /^#[0-9a-f]{6}/i.test(shown) ? shown.slice(0, 7) : '#000000';
  return (
    <div className="design-color">
      {!bare && <span className="design-color-label">{label}</span>}
      <input type="color" aria-label={`${label} color`} value={plain} onChange={(e) => onChange(e.target.value)} />
      {eyeDropper() && (
        <button type="button" className="design-eyedrop" aria-label={`Pick ${label.toLowerCase()} from the screen`} title="Pick a color from anywhere on the screen (I)"
          onClick={() => { void pickFromScreen().then((c) => { if (c) onChange(c); }); }}><Icon d={ICON.eyedrop} /></button>
      )}
      <select aria-label={`${label} style`} value={value.startsWith('style:') ? value : ''} onChange={(e) => onChange(e.target.value || plain)}>
        <option value="">{value === 'transparent' ? 'None' : value.startsWith('style:') ? plain : value}</option>
        {doc.styles.map((s) => <option key={s.name} value={`style:${s.name}`}>{s.name}</option>)}
      </select>
    </div>
  );
}

type Tool = 'move' | 'frame' | 'rect' | 'ellipse' | 'polygon' | 'star' | 'line' | 'text' | 'pen' | 'comment';
/** The picture kind Export makes, remembered between designs. */
const EXPORT_FORMAT_KEY = 'mobius.design.exportFormat';
const TOOL_KEYS: Record<string, Tool> = { v: 'move', f: 'frame', a: 'frame', r: 'rect', o: 'ellipse', l: 'line', t: 'text', p: 'pen', c: 'comment' };
const TOOL_NAME: Record<Exclude<Tool, 'move' | 'pen' | 'comment'>, string> = { frame: 'a frame', rect: 'a rectangle', ellipse: 'an ellipse', polygon: 'a polygon (Shift keeps it even)', star: 'a star (Shift keeps it even)', line: 'a line (Shift keeps it to 45°)', text: 'a text box' };
/** The pictures a design can take: what a browser can show. */
const IMAGE_TYPES = /^image\/(png|jpeg|gif|webp|svg\+xml)$/;

type Drag =
  | { kind: 'pan'; startX: number; startY: number; panX: number; panY: number }
  | { kind: 'move'; ids: string[]; startX: number; startY: number; dx: number; dy: number; guides: Guide[]; frame: string | null; moved: boolean }
  | { kind: 'resize'; id: string; handle: Handle; startX: number; startY: number; dx: number; dy: number; keep: boolean }
  | { kind: 'guide'; axis: 'x' | 'y'; frame: string | null; index: number | null; x: number; y: number }
  | { kind: 'draw'; tool: Exclude<Tool, 'move' | 'pen' | 'comment'>; frame: string | null; x0: number; y0: number; x1: number; y1: number; snap?: boolean }
  | { kind: 'pen'; x0: number; y0: number }
  | { kind: 'point'; id: string; i: number; part: 0 | 1 | 2; startX: number; startY: number; dx: number; dy: number }
  | { kind: 'pick'; frame: string | null; x0: number; y0: number; x1: number; y1: number; add: string[]; moved: boolean };

const DESIGN_TABS = [{ id: 'home', label: 'Draw', key: 'D' }, { id: 'prototype', label: 'Prototype', key: 'P' }, { id: 'handoff', label: 'Hand off', key: 'H' }] as const;
function DesignTabs() {
  useToolbarTabs(DESIGN_TABS);
  return null;
}
const barText = (label: string, title: string, onClick: () => void, disabled = false, pressed?: boolean) => (
  <button type="button" className="strip-btn bar-text-btn" title={title} disabled={disabled}
    {...(pressed === undefined ? {} : { 'aria-pressed': pressed })} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{label}</button>
);

const ICON = {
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
const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;
const KIND: Record<NodeType, string> = { path: 'Path', text: 'Text', ellipse: 'Ellipse', rect: 'Rectangle', instance: 'Copy', image: 'Image', line: 'Line' };

/**
 * A layer's or frame's effects as CSS: turned about its middle, its drop shadow (a box shadow on a shape, so it can
 * spread; on text and lines, around what is drawn), and blurred.
 */
function effectCss(n: { type?: NodeType; rotate?: number; shadow?: Shadow; shadows?: Shadow[]; blur?: number; blend?: Blend; backdrop?: number }, doc: DesignDoc): CSSProperties {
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

/**
 * The mask over a layer as a CSS clip in its own box: the mask's outline moved, and turned back, into the layer's box.
 * CSS takes one clip, so the innermost mask; exports clip by every mask a layer is under.
 */
function maskClip(f: Pick<DesignFrame, 'groups' | 'children'>, n: DesignNode, place: (m: DesignNode) => DesignNode = (m) => m): CSSProperties {
  const m = masksOf(f, n)[0];
  if (!m) return {};
  const a = (-(n.rotate ?? 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), cx = n.w / 2, cy = n.h / 2;
  const local = placedSegs(place(m)).map((sg) => {
    const p: number[] = [];
    for (let i = 0; i < sg.p.length; i += 2) {
      const x = sg.p[i]! - n.x - cx, y = sg.p[i + 1]! - n.y - cy;
      p.push(cx + x * cos - y * sin, cy + x * sin + y * cos);
    }
    return { c: sg.c, p };
  });
  return { clipPath: `path('${segsD(local)}')` };
}

/** A text layer's look on the canvas: its type (or its text style's), colour, alignment, decoration and case. */
function textCss(n: DesignNode, doc: DesignDoc): CSSProperties {
  const t = typeOf(n, doc);
  return {
    color: resolveColor(n.color, doc.styles), fontFamily: fontStack(t.font), fontSize: t.size, fontWeight: t.weight, textAlign: n.align, lineHeight: t.lineHeight,
    ...(t.letter ? { letterSpacing: t.letter } : {}),
    ...(n.decoration ? { textDecoration: n.decoration === 'strike' ? 'line-through' : 'underline' } : {}),
    ...(n.case ? { textTransform: n.case === 'upper' ? 'uppercase' : 'lowercase' } : {}),
  };
}

/**
 * One design, as Sketch and Figma work: frames on a canvas, layers drawn with a tool (V, F, R, O, T) or added from the
 * toolbar, picked with a click, Shift-click or a box, moved with smart guides, sized from any edge, lined up from the
 * inspector, copied and duplicated, text typed on the canvas, and Mobius's changes dashed to keep or discard.
 */
/** No list of the shell's to show at the left (the app shown on its own). */
const NO_LISTS: readonly PanelSpec[] = [];
type DesignProps = { /** Opens a file of the workspace where it belongs: a web page in the Browser. */ onOpenFile?: (path: string) => void; /** Asks Mobius about the open design, with pictures for it to look at (a screenshot to rebuild as layers). */ onAskMobius?: (label: string, prompt: string, images: string[]) => void; designs: NotesState; review?: { conversation: string } | null; /** The app's list, from the frame: its left panel. */ listPanels?: readonly PanelSpec[]; /** Open as React in Code: a frame's component file, put in the open Code project (or a new one) and opened there; says what went wrong, or null. */ onOpenInCode?: (file: string, text: string, design: string) => Promise<string | null> };

export function DesignEditor(props: DesignProps) {
  const { designs } = props;
  const wall = useWall(designs.page?.path);
  // With nothing open (a first visit, or the open design deleted), the newest design opens.
  const newest = newestPage(designs.notebooks.flatMap((n) => n.pages));
  useEffect(() => {
    if (!designs.page && newest) designs.openIfIdle(newest.path, newest.title);
  }, [designs.page, newest?.path]); // eslint-disable-line react-hooks/exhaustive-deps
  if (designs.page && !wall.open) return <OpenDesign {...props} onAll={wall.show} />;
  // Design opens on a design: the last one (useNotes remembers it), else the newest. Its designs as pictures stand here
  // when All designs is asked for; with none at all, New design is right there, as Notes and Sheets have it.
  return (
    <PanelLayout app="design" panels={props.listPanels ?? NO_LISTS}>
      <section className="design-page empty" data-wall={hasWork(designs) || undefined} aria-label="Design">
        {hasWork(designs)
          ? <WorkWall notes={designs} app="design" item="design" items="designs" onNew={() => newItemIn(designs, null, DESIGN_WORDS.defaultGroup)} onOpen={(f) => { wall.hide(); void designs.open(f.path, f.title); }} cover="designs" />
          : <EmptyState waiting={!designs.loaded} icon={<path d={ICON.frame} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />} title="No designs yet" line="A design is frames and their layers, kept as a file Mobius can read and change too." action={{ label: 'New design', run: () => newItemIn(designs, null, DESIGN_WORDS.defaultGroup) }} />}
      </section>
    </PanelLayout>
  );
}

function OpenDesign({ designs, review, listPanels = [], onOpenFile, onOpenInCode, onAskMobius, onAll }: DesignProps & { /** Every design there is, on the wall. */ onAll: () => void }) {
  const aside = useListAside(listPanels);
  const newLook = useOneBar();
  const [part, setPart] = useState<DesignPart>('draw');
  /** The design an edit here just made, with its text: read back without parsing it again (a big design takes long). */
  const made = useRef<{ text: string; doc: DesignDoc } | null>(null);
  const parsed = useMemo(() => (designs.page ? (made.current?.text === designs.text ? { doc: made.current.doc } : parseDesign(designs.text)) : null), [designs.page, designs.text]);
  const doc = parsed && 'doc' in parsed ? parsed.doc : null;
  const [selected, setSelected] = useState<string[]>([]);
  const [tool, setTool] = useState<Tool>('move');
  const [commentOpen, setCommentOpen] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState<CommentDraft | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  useEffect(() => { if (tool !== 'comment') setCommentDraft(null); }, [tool]);
  const [zoom, setZoom] = useState(0.5);
  const [pan, setPan] = useState({ x: 40, y: 40 });
  // Layout grids show (Ctrl+Shift+4); rulers (Shift+R) are off until asked for. Alt over a layer shows its distances.
  const [showGrids, setShowGrids] = useState(true);
  const [rulers, setRulers] = useState(false);
  const [measureTo, setMeasureTo] = useState<{ frame: string; box: { x: number; y: number; w: number; h: number } } | null>(null);
  useEffect(() => {
    const up = (e: KeyboardEvent) => { if (e.key === 'Alt') setMeasureTo(null); };
    window.addEventListener('keyup', up);
    return () => window.removeEventListener('keyup', up);
  }, []);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  /** The path being drawn with the pen: its frame and its points so far, where they are on the canvas. */
  const [pen, setPen] = useState<{ frame: string; points: PathPoint[]; hover?: { x: number; y: number } } | null>(null);
  /** The frame Present started from, while it is open. */
  const [presenting, setPresenting] = useState<string | null>(null);
  /** Version history, over the canvas, while it is open. */
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  useEffect(() => setVersionsOpen(false), [designs.page?.path]);
  /** The path whose points are shown to be moved (double-click a path, or Enter). */
  const [pointsOf, setPointsOf] = useState<string | null>(null);
  const lastPress = useRef<{ id: string; t: number; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [space, setSpace] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  /** The last export: which frame, and where it went or why it did not. */
  const [exported, setExported] = useState<{ frame: string; text: string; bad?: boolean } | null>(null);
  const [exportScale, setExportScale] = useState(2);
  const [exportFormat, setExportFormatNow] = useState<ImageFormat>(() => IMAGE_FORMATS.find((f) => f.id === localStorage.getItem(EXPORT_FORMAT_KEY))?.id ?? 'png');
  const setExportFormat = (f: ImageFormat) => { localStorage.setItem(EXPORT_FORMAT_KEY, f); setExportFormatNow(f); };
  /** A layer being dragged in the layer list, and where it would land. */
  const [moving, setMoving] = useState<{ id: string; target?: string; place?: 'above' | 'below' } | null>(null);
  const copied = useRef<{ frame: string; nodes: DesignNode[] } | null>(null);
  const view = useRef<HTMLDivElement>(null);
  /** On a page of many frames, the layer list shows a frame's layers only when it is opened (or something in it is picked). */
  const [frameOpen, setFrameOpen] = useState<Record<string, boolean>>({});
  /** Pictures of frames, for a big page seen from far out: one picture each in place of its layers, made again only when the frame changes. */
  const thumbs = useRef(new Map<string, { key: string; src: string }>());
  const thumbOf = (f: DesignFrame): string => {
    const key = `${JSON.stringify(f)}|${JSON.stringify(doc?.styles)}|${JSON.stringify(doc?.textStyles ?? [])}|${Object.keys(pictures).length}`;
    const had = thumbs.current.get(f.id);
    if (had?.key === key) return had.src;
    const measure = textMeasure() ?? ((t: string, font: string) => t.length * (Number(/(\d+)px/.exec(font)?.[1]) || 16) * 0.55);
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(frameSvg(doc!, f, pictures, measure))}`;
    thumbs.current.set(f.id, { key, src });
    return src;
  };
  const listOpen = (f: DesignFrame): boolean => frameOpen[f.id] ?? (shownFrames.length <= CULL_FROM || f.children.some((c) => selected.includes(c.id)));
  /** The canvas's size on screen, so frames far outside it are drawn without their layers (a big design stays quick). */
  const [viewSize, setViewSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = view.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(() => setViewSize({ w: el.clientWidth, h: el.clientHeight }));
    watch.observe(el);
    return () => watch.disconnect();
  }, [designs.page?.path]);
  const file = designs.page ? `designs/${designs.page.path}` : null;
  const { before, keep, discard } = useDesignReview(review, file, designs.page?.base);
  const changed = useMemo(() => (doc && before !== undefined ? changedIds(before, doc) : new Set<string>()), [doc, before]);
  const one = selected.length === 1 ? selected[0]! : null;
  // The page shown: its frames are the canvas and the layer list.
  const [pageId, setPageId] = useState<string | null>(null);
  const pages = doc ? pagesOf(doc) : [];
  const page = pages.find((p) => p.id === pageId)?.id ?? pages[0]?.id ?? 'p1';
  // Other people in this design (shared-people.tsx); not in another way being tried, which never leaves this computer.
  const room = useRoom(designs.page?.way ? null : file, { on: page, ids: selected });
  const onPage = useCallback((f: DesignFrame) => !!doc && pageOf(doc, f) === page, [doc, page]);
  const shownFrames = useMemo(() => (doc ? doc.frames.filter(onPage) : []), [doc, onPage]);
  // Points are shown for the one path picked; picking anything else puts them away.
  useEffect(() => { if (pointsOf && one !== pointsOf) setPointsOf(null); }, [one, pointsOf]);
  // Frames Mobius added in its change: when there are several (three takes), each can be kept alone or dropped.
  const takes = useMemo(() => (doc && before ? doc.frames.filter((f) => !before.frames.some((b) => b.id === f.id)).map((f) => f.id) : []), [doc, before]);

  const history = useUndo('design', pageKey(designs.page), designs.text, designs.edit);
  // The other designs shared as libraries, read again when any design changes.
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [libraryEdits, setLibraryEdits] = useState(0);
  useEffect(() => {
    // Read again when another design changes here, or when the window comes back (it may have changed elsewhere).
    const again = () => setLibraryEdits((n) => n + 1);
    window.addEventListener('focus', again);
    const off = window.mobius.designs?.onChanged((c) => { if (c.path !== designs.page?.path) again(); });
    const offWays = window.mobius.ways?.onChanged(again);
    return () => { window.removeEventListener('focus', again); off?.(); offWays?.(); };
  }, [designs.page?.path]);
  const allPages = designs.notebooks.flatMap((n) => n.pages);
  const pagesKey = allPages.map((p) => `${p.path}:${p.modified}`).join('|');
  useEffect(() => {
    const api = window.mobius.designs;
    if (!api) return undefined;
    let gone = false;
    const others = allPages.filter((p) => p.path !== designs.page?.path).slice(0, 200);
    void Promise.all(others.map(async (p): Promise<Library | null> => {
      const got = await api.read(p.path).catch(() => null);
      if (!got || !('content' in got)) return null;
      const r = parseDesign(got.content);
      return 'doc' in r && r.doc.library ? { path: p.path, title: p.title, doc: r.doc } : null;
    })).then((list) => { if (!gone) setLibraries(list.filter((l): l is Library => l !== null)); });
    return () => { gone = true; };
  }, [pagesKey, designs.page?.path, libraryEdits]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = useCallback((fn: (d: DesignDoc) => void) => {
    if (!doc) return;
    const next = structuredClone(doc);
    fn(next);
    // A frame made here is on the page shown.
    const first = pagesOf(next)[0]!.id;
    if (page !== first) for (const f of next.frames) if (!doc.frames.some((x) => x.id === f.id) && !f.page) f.page = page;
    // A frame resized: its layers keep what their constraints say (those moved in the same change stay where they went).
    const before = new Map(doc.frames.map((f) => [f.id, f]));
    const layersBefore = (f: DesignFrame | undefined) => new Map((f?.children ?? []).map((c) => [c.id, c]));
    for (const f of next.frames) {
      const was = before.get(f.id);
      if (!was || f.layout || (was.w === f.w && was.h === f.h)) continue;
      const olds = layersBefore(was);
      for (const c of f.children) {
        const old = olds.get(c.id);
        if (c.pin && old && old.x === c.x && old.y === c.y && old.w === c.w && old.h === c.h) Object.assign(c, pinned(c, was, f));
      }
    }
    // Text: its parts set apart follow what was typed, and a box that follows its words is fitted to them. Sizing it by
    // hand ends that: a wider auto-width box wraps (auto height), a taller one keeps its size.
    const measure = textMeasure();
    // Only text that changed is measured again: a big design has thousands of text layers.
    const stylesSame = JSON.stringify(doc.textStyles ?? []) === JSON.stringify(next.textStyles ?? []);
    for (const f of next.frames) {
      const was = before.get(f.id);
      const olds = layersBefore(was);
      for (const c of f.children) {
        if (c.type !== 'text') continue;
        const old = olds.get(c.id);
        if (old && old.text !== c.text && JSON.stringify(old.runs) === JSON.stringify(c.runs)) { const runs = shiftRuns(old.text, c.text, c.runs); if (runs) c.runs = runs; else delete c.runs; }
        if (old && c.autoSize && old.autoSize === c.autoSize) {
          if (c.h !== old.h) delete c.autoSize;
          else if (c.w !== old.w && c.autoSize === 'width') c.autoSize = 'height';
        }
        if (c.autoSize && measure && !(stylesSame && old && sameType(old, c))) {
          const t = typeOf(c, next);
          const font = `${t.weight} ${t.size}px ${fontStack(t.font)}`;
          const m = (x: string) => measure(x, font) + t.letter * x.length;
          fitText(c, next, m, (x, w) => wrapText(x, w, m));
        }
      }
    }
    // Auto layout frames place their layers again after any change.
    for (const f of next.frames) {
      // A group with no layers left is gone.
      tidyGroups(f);
      layoutFrame(f);
    }
    const text = writeDesign(next);
    made.current = { text, doc: next };
    history.record(designs.text, text);
    designs.edit(text);
  }, [doc, designs, history, page]);
  const dropTake = (id: string) => change((d) => { d.frames = d.frames.filter((f) => f.id !== id); });
  const keepTake = (id: string) => { change((d) => { d.frames = d.frames.filter((f) => f.id === id || !takes.includes(f.id)); }); void keep(); };
  const historyNow = useRef(history);
  historyNow.current = history;
  useEffect(() => {
    const offUndo = onCommand('undo', () => void historyNow.current.undo());
    const offRedo = onCommand('redo', () => void historyNow.current.redo());
    return () => { offUndo(); offRedo(); };
  }, []);

  /** Shows a box of the canvas in the middle of the view. */
  const showBox = useCallback((box: { x: number; y: number; w: number; h: number }, most: number) => {
    if (!view.current) return;
    const { width, height } = view.current.getBoundingClientRect();
    const next = zoomOnto(box, width, height, 50, most);
    setZoom(next.zoom);
    setPan(next.pan);
  }, []);
  const fit = useCallback(() => {
    if (shownFrames.length === 0) return;
    showBox(around(shownFrames)!, 2);
  }, [shownFrames, showBox]);
  /** Shift+2: the picked frames and layers fill the view (a layer's place is inside its frame). */
  const zoomToSelection = useCallback(() => {
    if (!doc) return;
    const boxes = selected.map((id) => findNode(doc, id)).filter((a) => a !== null).map((a) => (a.node ? { x: a.frame.x + a.node.x, y: a.frame.y + a.node.y, w: a.node.w, h: a.node.h } : a.frame));
    const box = around(boxes);
    if (box) showBox(box, 4); else fit();
  }, [doc, selected, showBox, fit]);
  const zoomTo = useCallback((z: number) => {
    const el = view.current;
    const next = Math.max(0.05, Math.min(8, Math.round(z * 100) / 100));
    if (!el) { setZoom(next); return; }
    const { width, height } = el.getBoundingClientRect();
    setPan((p) => ({ x: width / 2 - ((width / 2 - p.x) * next) / zoom, y: height / 2 - ((height / 2 - p.y) * next) / zoom }));
    setZoom(next);
  }, [zoom]);
  const fitted = useRef<string | null>(null);
  // A new frame from the toolbar can land off screen: the view fits again once it is there.
  const fitNext = useRef(false);
  const shownPage = useRef(page);
  useLayoutEffect(() => {
    if (doc && designs.page && fitted.current !== designs.page.path) { fitted.current = designs.page.path; shownPage.current = page; setPageId(null); setSelected([]); setTool('move'); fit(); }
    else if (doc && shownPage.current !== page) { shownPage.current = page; setSelected([]); fit(); }
    else if (doc && fitNext.current) { fitNext.current = false; fit(); }
  }, [doc, designs.page, fit, page]);

  /** A point on the screen as a place on the canvas. */
  const toWorld = (clientX: number, clientY: number) => {
    const r = view.current?.getBoundingClientRect();
    return { x: (clientX - (r?.left ?? 0) - pan.x) / zoom, y: (clientY - (r?.top ?? 0) - pan.y) / zoom };
  };
  /** Where a frame or layer is on the canvas. */
  const boxOf = (id: string) => { const a = doc ? findNode(doc, id) : null; return a ? (a.node ? { x: a.frame.x + a.node.x, y: a.frame.y + a.node.y, w: a.node.w, h: a.node.h } : a.frame) : null; };
  /** Shows what someone else is at: their page, and on this one their pointer or what they have chosen. */
  const goToPerson = (p: Person) => {
    if (p.on && p.on !== page) { if (pages.some((x) => x.id === p.on)) setPageId(p.on); return; }
    const r = view.current?.getBoundingClientRect();
    const b = p.ids?.map(boxOf).find((x) => x);
    const at = p.at ?? (b ? [b.x + b.w / 2, b.y + b.h / 2] as const : null);
    if (r && at) setPan({ x: r.width / 2 - at[0] * zoom, y: r.height / 2 - at[1] * zoom });
  };
  /** Alt held over the canvas with one layer picked: the distances from it to the layer (or frame edge) under the pointer. */
  const measureAt = (e: { altKey: boolean; clientX: number; clientY: number }) => {
    const a = doc && one ? findNode(doc, one) : null;
    if (!e.altKey || drag || !a?.node) { if (measureTo) setMeasureTo(null); return; }
    const p = toWorld(e.clientX, e.clientY), f = a.frame, x = p.x - f.x, y = p.y - f.y;
    if (x < 0 || y < 0 || x > f.w || y > f.h) { if (measureTo) setMeasureTo(null); return; }
    const under = [...f.children].reverse().find((c) => c.id !== one && !c.hidden && x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
    const box = under ? { x: under.x, y: under.y, w: under.w, h: under.h } : { x: 0, y: 0, w: f.w, h: f.h };
    if (measureTo?.frame !== f.id || measureTo.box.x !== box.x || measureTo.box.y !== box.y || measureTo.box.w !== box.w || measureTo.box.h !== box.h) setMeasureTo({ frame: f.id, box });
  };
  const frameAt = (d: DesignDoc, x: number, y: number) => [...d.frames].reverse().find((f) => pageOf(d, f) === page && x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h) ?? null;

  // Pointer moves are followed live and written once, when the pointer is let go.
  useEffect(() => {
    if (!drag || !doc) return;
    const move = (e: PointerEvent) => {
      if (drag.kind === 'pan') { setPan({ x: drag.panX + e.clientX - drag.startX, y: drag.panY + e.clientY - drag.startY }); return; }
      if (drag.kind === 'move') {
        let dx = Math.round((e.clientX - drag.startX) / zoom), dy = Math.round((e.clientY - drag.startY) / zoom);
        let guides: Guide[] = [];
        const moving = drag.ids.map((id) => findNode(doc, id)).filter((a): a is { frame: DesignFrame; node: DesignNode | null } => a !== null);
        const box = around(moving.map((a) => a.node ?? a.frame));
        if (box && !e.altKey) {
          const fr = moving[0]!.frame;
          // Inside a frame: its edges, its other layers, its guides, and its grid's columns and rows when they show.
          const others = drag.frame
            ? [{ x: 0, y: 0, w: fr.w, h: fr.h }, ...fr.children.filter((c) => !drag.ids.includes(c.id)), ...(fr.guides ?? []).map((g) => (g.axis === 'x' ? { x: g.at, y: 0, w: 0, h: fr.h } : { x: 0, y: g.at, w: fr.w, h: 0 })), ...(showGrids ? (fr.grids ?? []).flatMap((g) => gridBoxes(g, fr.w, fr.h)) : [])]
            : shownFrames.filter((f) => !drag.ids.includes(f.id));
          const snap = snapBox({ ...box, x: box.x + dx, y: box.y + dy }, others, 6 / zoom);
          dx += Math.round(snap.dx); dy += Math.round(snap.dy); guides = snap.guides;
        }
        setDrag({ ...drag, dx, dy, guides, moved: drag.moved || Math.abs(e.clientX - drag.startX) + Math.abs(e.clientY - drag.startY) > 2 });
        return;
      }
      if (drag.kind === 'resize') { setDrag({ ...drag, dx: Math.round((e.clientX - drag.startX) / zoom), dy: Math.round((e.clientY - drag.startY) / zoom), keep: e.shiftKey }); return; }
      if (drag.kind === 'point') { setDrag({ ...drag, dx: Math.round((e.clientX - drag.startX) / zoom), dy: Math.round((e.clientY - drag.startY) / zoom) }); return; }
      const p = toWorld(e.clientX, e.clientY);
      if (drag.kind === 'guide') { setDrag({ ...drag, x: Math.round(p.x), y: Math.round(p.y) }); return; }
      if (drag.kind === 'pen') {
        // Dragging out from a new point makes it smooth: its handles follow the pointer, the other one opposite.
        setPen((was) => {
          if (!was?.points.length) return was;
          const pts = was.points.slice();
          const [x, y] = pts[pts.length - 1]!;
          pts[pts.length - 1] = Math.hypot(p.x - x, p.y - y) * zoom < 3 ? [x, y] : [x, y, 2 * x - p.x, 2 * y - p.y, p.x, p.y];
          return { ...was, points: pts, hover: undefined };
        });
        return;
      }
      if (drag.kind === 'draw') setDrag({ ...drag, x1: p.x, y1: p.y, snap: e.shiftKey });
      else setDrag({ ...drag, x1: p.x, y1: p.y, moved: true });
    };
    const up = () => {
      setDrag(null);
      if (drag.kind === 'guide') {
        // A guide lands on the frame under the pointer; one dragged off every frame is gone.
        change((d) => {
          if (drag.frame && drag.index !== null) { const was = d.frames.find((f) => f.id === drag.frame); if (was?.guides) { was.guides.splice(drag.index, 1); if (was.guides.length === 0) delete was.guides; } }
          const f = frameAt(d, drag.x, drag.y);
          if (f) (f.guides ??= []).push({ axis: drag.axis, at: drag.axis === 'x' ? drag.x - f.x : drag.y - f.y });
        });
        return;
      }
      if (drag.kind === 'move' && drag.moved && (drag.dx || drag.dy)) {
        change((d) => {
          for (const id of drag.ids) { const a = findNode(d, id); const t = a?.node ?? a?.frame; if (t) { t.x += drag.dx; t.y += drag.dy; } }
          // In an auto layout (a frame's or a group's) a drag changes the order: the layer lands between the two it was dropped between.
          for (const f of d.frames) if (f.children.some((c) => drag.ids.includes(c.id))) orderByPlace(f, drag.ids);
        });
      } else if (drag.kind === 'resize' && (drag.dx || drag.dy)) {
        change((d) => { const a = findNode(d, drag.id); const t = a?.node ?? a?.frame; if (t) Object.assign(t, turnedResize(t, drag.handle, drag.dx, drag.dy, drag.keep)); });
      } else if (drag.kind === 'draw') {
        draw(drag);
      } else if (drag.kind === 'point' && (drag.dx || drag.dy)) {
        movePoint(drag);
      } else if (drag.kind === 'pick') {
        const box = boxFrom(drag.x0, drag.y0, drag.x1, drag.y1);
        if (!drag.moved) { setSelected(drag.frame ? [drag.frame] : drag.add); return; }
        const f = drag.frame ? doc.frames.find((x) => x.id === drag.frame) : null;
        const hits = f ? boxesTouching(f.children.filter(canPick), { ...box, x: box.x - f.x, y: box.y - f.y }).map((n) => n.id) : boxesTouching(shownFrames, box).map((x) => x.id);
        setSelected([...new Set([...drag.add, ...hits])]);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up, { once: true });
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [drag, zoom, change, doc]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A layer (or frame) drawn with a tool; a click without a drag makes one of the usual size there. */
  const draw = (d: Extract<Drag, { kind: 'draw' }>) => {
    let box = boxFrom(d.x0, d.y0, d.x1, d.y1);
    const tiny = box.w < 4 && box.h < 4;
    change((doc2) => {
      if (d.tool === 'frame') {
        const id = freshId(doc2, 'f');
        if (tiny) box = { x: d.x0, y: d.y0, w: 393, h: 852 };
        doc2.frames.push({ id, name: `Frame ${doc2.frames.length + 1}`, x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h), fill: '#ffffff', radius: 0, stroke: 'transparent', strokeWidth: 0, children: [] });
        setSelected([id]);
        return;
      }
      const f = doc2.frames.find((x) => x.id === d.frame);
      if (!f) return;
      const id = freshId(doc2, 'n');
      if (d.tool === 'line') {
        // A click without a drag lays a flat line of the usual length there.
        const l = tiny ? { x: Math.round(d.x0), y: Math.round(d.y0), w: 120, h: 0 } : lineFrom(d.x0, d.y0, d.x1, d.y1, d.snap);
        f.children.push(lineNode(id, { ...l, x: l.x - f.x, y: l.y - f.y }));
        setSelected([id]);
        return;
      }
      if (d.tool === 'polygon' || d.tool === 'star') {
        const side = tiny ? 100 : d.snap ? Math.max(box.w, box.h) : 0;
        f.children.push(polyNode(id, d.tool, { x: Math.round(box.x - f.x), y: Math.round(box.y - f.y), w: Math.round(side || box.w), h: Math.round(side || box.h) }));
        setSelected([id]);
        return;
      }
      const w = tiny ? (d.tool === 'text' ? 200 : 100) : box.w, h = tiny ? (d.tool === 'text' ? 32 : 100) : box.h;
      const node: DesignNode = { id, type: d.tool, name: KIND[d.tool], x: Math.round(box.x - f.x), y: Math.round(box.y - f.y), w: Math.round(w), h: Math.round(h), fill: d.tool === 'text' ? 'transparent' : '#d9d9de', radius: 0, opacity: 1, text: d.tool === 'text' ? 'Text' : '', size: 20, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0 };
      f.children.push(node);
      setSelected([id]);
      if (d.tool === 'text') setEditing(id);
    });
    setTool('move');
  };

  /** From the toolbar: put one in the middle of the frame picked (or the first), as before. */
  const add = (type: NodeType | 'frame' | 'polygon' | 'star') => change((d) => {
    if (type === 'frame') {
      const id = freshId(d, 'f');
      d.frames.push({ id, name: `Frame ${d.frames.length + 1}`, ...nextFramePlace({ ...d, frames: d.frames.filter((x) => pageOf(d, x) === page) }), w: 393, h: 852, fill: '#ffffff', radius: 0, stroke: 'transparent', strokeWidth: 0, children: [] });
      setSelected([id]);
      fitNext.current = true;
      return;
    }
    const at = findNode(d, one) ?? (d.frames[0] ? { frame: d.frames[0], node: null } : null);
    if (!at) return;
    const id = freshId(d, 'n');
    if (type === 'polygon' || type === 'star') { at.frame.children.push(polyNode(id, type, { x: Math.round((at.frame.w - 120) / 2), y: Math.round((at.frame.h - 120) / 2), w: 120, h: 120 })); setSelected([id]); return; }
    if (type === 'line') { at.frame.children.push(lineNode(id, { x: Math.round((at.frame.w - 120) / 2), y: Math.round(at.frame.h / 2), w: 120, h: 0 })); setSelected([id]); return; }
    const w = type === 'text' ? 200 : 120, h = type === 'text' ? 32 : 120;
    at.frame.children.push({ id, type, name: KIND[type], x: Math.round((at.frame.w - w) / 2), y: Math.round((at.frame.h - h) / 2), w, h, fill: type === 'text' ? 'transparent' : '#d9d9de', radius: 0, opacity: 1, text: type === 'text' ? 'Text' : '', size: 20, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0 });
    setSelected([id]);
  });
  /** The design's pictures, as `data:` addresses to draw, by the `src` each image layer keeps. */
  const [pictures, setPictures] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  /** The layer being given a web address, before it has one. */
  const [addressFor, setAddressFor] = useState<string | null>(null);
  const [siteWidth, setSiteWidth] = useState<number>(SITE_WIDTHS.computer);
  useEffect(() => { if (!notice) return undefined; const t = window.setTimeout(() => setNotice(null), 4000); return () => window.clearTimeout(t); }, [notice]);
  const pagePath = designs.page?.path ?? null;
  const wanted = useMemo(() => [...new Set((doc?.frames ?? []).flatMap((f) => f.children).filter((n) => n.type === 'image' && n.src).map((n) => n.src!))].sort().join('\n'), [doc]);
  useEffect(() => {
    const asset = window.mobius.designs?.asset;
    if (!pagePath || !asset || !wanted) return undefined;
    let live = true;
    for (const src of wanted.split('\n')) {
      if (pictures[src]) continue;
      void asset(pagePath, src).then((r) => { if (live && r && !isNotesFailure(r)) setPictures((was) => ({ ...was, [src]: r.dataUrl })); }).catch(() => undefined);
    }
    return () => { live = false; };
  }, [pagePath, wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  const siteOn = newLook && part === 'site';
  const site = useDesignSite(siteOn, doc, page, pictures, pagePath, setNotice);
  const pickFile = useRef<HTMLInputElement>(null);
  /**
   * Pictures put on the canvas (picked, pasted or dropped): each is kept beside the design and becomes an image layer
   * at its own size, made smaller to fit the frame, centred where it was dropped or in the frame.
   */
  const placePictures = async (files: readonly File[], at?: { x: number; y: number }) => {
    const attach = window.mobius.designs?.attach;
    if (!doc || !pagePath) return;
    if (!attach) { setNotice('Adding pictures needs the Mobius app.'); return; }
    const frame = (at ? frameAt(doc, at.x, at.y) : null) ?? findNode(doc, one)?.frame ?? shownFrames.find((f) => !f.component) ?? shownFrames[0];
    if (!frame) { setNotice('Make a frame first, then add the picture to it.'); return; }
    // SVG comes in as layers you can change; one that has no shapes Design can read is placed as a picture.
    const vectors: string[] = [];
    const pics: File[] = [];
    for (const file of files.filter((f) => IMAGE_TYPES.test(f.type))) {
      const text = file.type === 'image/svg+xml' ? await file.text().catch(() => '') : '';
      const ids = text ? placeSvgText(text, at, file.name.replace(/\.svg$/i, '')) : null;
      if (ids) vectors.push(...ids); else pics.push(file);
    }
    if (pics.length === 0 && vectors.length) { setSelected(vectors); setTool('move'); return; }
    if (pics.length === 0) { setNotice('That is not a picture Design can show (PNG, JPEG, GIF, WebP or SVG).'); return; }
    const placed: { src: string; name: string; w: number; h: number; dataUrl: string }[] = [];
    for (const file of pics.slice(0, 20)) {
      const pic = await readPicture(file).catch(() => null);
      if (!pic) continue;
      const saved = await attach(pagePath, file.name || 'Picture.png', pic.base64).catch(() => null);
      if (!saved || isNotesFailure(saved)) { setNotice((saved && isNotesFailure(saved) && saved.message) || 'The picture could not be kept with the design.'); continue; }
      placed.push({ src: saved.ref, name: (file.name || 'Image').replace(/\.[a-z0-9]+$/i, '').slice(0, 80) || 'Image', w: pic.w, h: pic.h, dataUrl: pic.dataUrl });
    }
    if (placed.length === 0) return;
    setPictures((was) => ({ ...was, ...Object.fromEntries(placed.map((p) => [p.src, p.dataUrl])) }));
    const ids: string[] = [];
    change((d) => {
      const f = d.frames.find((x) => x.id === frame.id);
      if (!f) return;
      placed.forEach((p, i) => {
        const fit = Math.min(1, (f.w * 0.6) / p.w, (f.h * 0.6) / p.h);
        const w = Math.max(1, Math.round(p.w * fit)), h = Math.max(1, Math.round(p.h * fit));
        const cx = at ? at.x - f.x : f.w / 2, cy = at ? at.y - f.y : f.h / 2;
        const id = freshId(d, 'n');
        f.children.push({ id, type: 'image', name: p.name, src: p.src, x: Math.round(cx - w / 2 + i * 16), y: Math.round(cy - h / 2 + i * 16), w, h, fill: 'transparent', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: 'transparent', strokeWidth: 0 });
        ids.push(id);
      });
    });
    setSelected([...vectors, ...ids]);
    setTool('move');
  };
  /** SVG text (pasted, or from a file) placed as layers in the frame under `at` or the picked one. Returns their ids. */
  const placeSvgText = (text: string, at?: { x: number; y: number }, name?: string): string[] | null => {
    if (!doc) return null;
    const frame = (at ? frameAt(doc, at.x, at.y) : null) ?? findNode(doc, one)?.frame ?? shownFrames.find((f) => !f.component) ?? shownFrames[0];
    if (!frame || !readSvg(text)) return null;
    let ids: string[] | null = null;
    change((d) => {
      const f = d.frames.find((x) => x.id === frame.id);
      if (f) ids = placeSvg(d, f, text, at ? { x: at.x - f.x, y: at.y - f.y } : undefined, name || 'Vector');
    });
    return ids;
  };
  /** A React component's code made into a new frame of layers beside the others on this page. */
  const importReact = (text: string, name?: string): boolean => {
    if (!doc) return false;
    let made: ReturnType<typeof reactToFrame> | null = null;
    const measure = textMeasure() ?? ((s: string, font: string) => s.length * (Number(/(\d+)px/.exec(font)?.[1]) || 16) * 0.55);
    change((d) => { made = reactToFrame(d, text, nextFramePlace({ ...d, frames: d.frames.filter((x) => pageOf(d, x) === page) }), measure, name); });
    const got = made as ReturnType<typeof reactToFrame> | null;
    if (!got || 'error' in got) { setNotice(got?.error ?? 'That code could not be read.'); return false; }
    setSelected([got.frame]);
    setTool('move');
    setNotice(got.skipped ? `Made a frame from the component. ${got.skipped === 1 ? 'One part' : `${got.skipped} parts`} worked out as the code runs (a condition, a list or a prop) could not be read and ${got.skipped === 1 ? 'was' : 'were'} left out.` : 'Made a frame from the component.');
    return true;
  };
  const reactFile = useRef<HTMLInputElement>(null);
  /** A picture layer (a screenshot) sent to Mobius to be rebuilt as layers over it. */
  const rebuildPicture = async (id: string) => {
    const found = doc ? findNode(doc, id) : null;
    const node = found?.node;
    if (!found || !node || node.type !== 'image' || !onAskMobius) return;
    const src = node.src ? pictures[node.src] : undefined;
    const picture = src ? await pictureFromUrl(src) : null;
    if (!picture) { setNotice('That picture could not be read.'); return; }
    onAskMobius('Rebuild the picture as layers', `The attached picture is the picture layer "${node.name}" (id ${node.id}) in the frame "${found.frame.name}" of this design, at x ${node.x}, y ${node.y}, ${node.w} by ${node.h}. It is most likely a screenshot of an app or web page. Rebuild what it shows as editable layers in that frame, over the picture, each at the same place and size as in the picture scaled to the layer's box: text as text layers with matching size, weight, color and alignment; boxes, cards, buttons and fields as rectangles with their fill, corner radius and border; round things as ellipses; icons as simple paths or shapes. Use the design's color and text styles where they match, add colors used more than once as styles, group each card or row with a clear name, and give everything new ids. Then hide the picture layer (hidden: true) and keep every other layer as it is. In your reply, say in one line what you rebuilt, in words a designer uses: no ids, coordinates or color codes.`, [picture]);
  };
  const placeRef = useRef(placePictures);
  const svgRef = useRef(placeSvgText);
  const reactRef = useRef(importReact);
  reactRef.current = importReact;
  svgRef.current = placeSvgText;
  placeRef.current = placePictures;
  // A picture pasted from another app. Layers copied here are pasted by Ctrl+V itself, until the window is left.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (!t?.closest('.design-page') && t !== document.body) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (files.length === 0) {
        // SVG copied as text (from a code editor, or an icon site's Copy SVG) comes in as layers.
        const text = e.clipboardData?.getData('text/plain') ?? '';
        // A React component's code comes in as a frame of layers.
        if (!/^\s*<svg[\s>]/i.test(text) && /(return|=>)\s*\(?\s*<[A-Za-z]/.test(text) && /function\s+[A-Z]|const\s+[A-Z]\w*\s*=/.test(text)) { e.preventDefault(); reactRef.current(text); return; }
        if (!/<svg[\s>]/i.test(text)) return;
        e.preventDefault();
        const ids = svgRef.current(text);
        if (ids) { setSelected(ids); setTool('move'); } else setNotice('That SVG has no shapes Design can read, or there is no frame to put it in.');
        return;
      }
      e.preventDefault();
      void placeRef.current(files);
    };
    const onBlur = () => { copied.current = null; };
    window.addEventListener('paste', onPaste);
    window.addEventListener('blur', onBlur);
    return () => { window.removeEventListener('paste', onPaste); window.removeEventListener('blur', onBlur); };
  }, []);
  const remove = useCallback(() => change((d) => {
    // Copies of a component being deleted stay as they look, as plain layers.
    for (const f of d.frames) if (f.component && selected.includes(f.id)) for (const g of d.frames) for (const c of [...g.children]) if (c.type === 'instance' && c.of === f.id && !selected.includes(c.id)) detach(d, c.id);
    d.frames = d.frames.filter((f) => !selected.includes(f.id));
    for (const f of d.frames) f.children = f.children.filter((c) => !selected.includes(c.id));
    setSelected([]);
  }), [change, selected]);
  const nudge = useCallback((dx: number, dy: number) => change((d) => { for (const id of selected) { const at = findNode(d, id); const t = at?.node ?? at?.frame; if (t) { t.x += dx; t.y += dy; } } }), [change, selected]);
  /** Layers copied into the frame they came from (or the one picked), each a little down and right. */
  const pasteNodes = useCallback((from: { frame: string; nodes: DesignNode[] }, offset: number) => change((d) => {
    const target = findNode(d, one)?.frame ?? d.frames.find((f) => f.id === from.frame) ?? d.frames[0];
    if (!target) return;
    const ids: string[] = [];
    for (const n of from.nodes) {
      const id = freshId(d, 'n');
      target.children.push({ ...structuredClone(n), id, name: n.name, x: n.x + offset, y: n.y + offset });
      ids.push(id);
    }
    setSelected(ids);
  }), [change, one]);
  const pickedNodes = (d: DesignDoc) => selected.map((id) => findNode(d, id)).filter((a): a is { frame: DesignFrame; node: DesignNode } => a?.node != null);
  const duplicate = useCallback(() => {
    if (!doc) return;
    const nodes = pickedNodes(doc);
    if (nodes.length > 0) { pasteNodes({ frame: nodes[0]!.frame.id, nodes: nodes.map((a) => a.node) }, 16); return; }
    change((d) => {
      const ids: string[] = [];
      for (const id of selected) {
        const f = d.frames.find((x) => x.id === id);
        if (!f) continue;
        const copy = structuredClone(f);
        copy.id = freshId(d, 'f');
        copy.name = `${f.name} copy`;
        Object.assign(copy, nextFramePlace(d));
        copy.children = copy.children.map((c) => ({ ...c, id: `${copy.id}-${c.id}` }));
        d.frames.push(copy);
        ids.push(copy.id);
      }
      setSelected(ids);
    });
  }, [doc, selected, change, pasteNodes]); // eslint-disable-line react-hooks/exhaustive-deps
  const arrange = (by: 1 | -1 | 'front' | 'back') => change((d) => {
    for (const a of pickedNodes(d)) {
      const list = a.frame.children;
      const i = list.indexOf(a.node);
      list.splice(i, 1);
      const to = by === 'front' ? list.length : by === 'back' ? 0 : Math.max(0, Math.min(list.length, i + by));
      list.splice(to, 0, a.node);
    }
  });
  /** Copy properties: the look of the one layer picked, kept for Paste properties. */
  const look = useRef<Look | null>(null);
  const copyLook = () => {
    const n = doc && one ? findNode(doc, one)?.node : null;
    if (!n || n.type === 'instance') { setNotice('Pick one layer to copy its look from.'); return; }
    look.current = lookOf(n);
    setNotice(`Copied the look of ${n.name}. Ctrl+Alt+V puts it on other layers.`);
  };
  const pasteLookPicked = () => {
    const l = look.current;
    if (!l || selected.length === 0) return;
    change((d) => { for (const a of pickedNodes(d)) pasteLook(a.node, l); });
  };
  /** Select matching layers: every layer on this page that looks like the one picked. */
  const selectMatching = () => {
    const n = doc && one ? findNode(doc, one)?.node : null;
    if (!n) return;
    setSelected(matchingLayers(n, shownFrames.flatMap((f) => f.children)));
  };
  const copyPicked = () => {
    const nodes = doc ? pickedNodes(doc) : [];
    if (nodes.length) copied.current = { frame: nodes[0]!.frame.id, nodes: structuredClone(nodes.map((a) => a.node)) };
    return nodes.length > 0;
  };
  /** Hide or lock the picked layers; if every one already is, show or unlock them all. */
  const toggle = (flag: 'hidden' | 'locked', ids = selected) => change((d) => {
    const nodes = ids.map((id) => findNode(d, id)?.node).filter((n): n is DesignNode => n != null);
    const on = !nodes.every((n) => n[flag]);
    for (const n of nodes) { if (on) n[flag] = true; else delete n[flag]; }
  });
  const dropLayer = () => {
    const m = moving;
    setMoving(null);
    if (!m?.target || !m.place || m.target === m.id) return;
    change((d) => { moveLayer(d, m.id, m.target!, m.place!); });
  };
  const line = (how: AlignHow) => change((d) => {
    const nodes = pickedNodes(d);
    if (nodes.length === 1) { const [a] = nodes; Object.assign(a!.node, alignBoxes([a!.node], how, { x: 0, y: 0, w: a!.frame.w, h: a!.frame.h })[0]); return; }
    const places = alignBoxes(nodes.map((a) => a.node), how);
    nodes.forEach((a, i) => Object.assign(a.node, places[i]));
  });
  /** Ctrl+G: the picked layers of one frame become a group. */
  const groupPicked = () => {
    if (!doc || pickedNodes(doc).length === 0) return;
    let made: string | null = null;
    change((d) => { made = groupLayers(d, pickedNodes(d).map((a) => a.node.id)); });
    if (made) setSelected(pickedNodes(doc).map((a) => a.node.id));
  };
  /** The group the picked layers make up, when they are exactly one group's layers. */
  const pickedGroup = (d: DesignDoc): string | null => {
    const nodes = pickedNodes(d);
    const f = nodes[0]?.frame;
    if (!f || nodes.some((a) => a.frame !== f)) return null;
    const ids = new Set(nodes.map((a) => a.node.id));
    // The outermost group made of exactly these layers.
    return groupChain(f, nodes[0]!.node.group).reverse().find((g) => { const m = membersOf(f, g); return m.length === ids.size && m.every((c) => ids.has(c.id)); }) ?? null;
  };
  /** Ctrl+Shift+G: the picked group's layers stay picked, no longer grouped. */
  const ungroupPicked = () => {
    const g = doc && pickedGroup(doc);
    if (g) change((d) => { ungroup(d, g); });
  };
  /**
   * Shift+A: auto layout on (a column, as Figma starts a stack) or off, on the picked frame or the picked group; on
   * picked layers that are not one group, they become one with auto layout, in a box that hugs them.
   */
  const toggleLayout = () => {
    if (doc && pickedNodes(doc).length > 0) {
      const g = pickedGroup(doc);
      const f = pickedNodes(doc)[0]!.frame;
      const had = g ? f.groups?.find((x) => x.id === g) : undefined;
      if (had?.layout) { change((d) => { const x = d.frames.find((y) => y.id === f.id)?.groups?.find((y) => y.id === g); if (x) delete x.layout; }); return; }
      if (had?.op) return;
      // The box drawn behind them is picked with them.
      let ids: string[] = [];
      change((d) => {
        const made = stackLayers(d, pickedNodes(d).map((a) => a.node.id));
        const x = made ? d.frames.find((y) => y.groups?.some((z) => z.id === made)) : undefined;
        if (x && made) ids = membersOf(x, made).map((c) => c.id);
      });
      if (ids.length) setSelected(ids);
      return;
    }
    const f = doc && one ? doc.frames.find((x) => x.id === one) : null;
    if (!f) return;
    change((d) => { const x = d.frames.find((y) => y.id === f.id)!; if (x.layout) delete x.layout; else x.layout = { dir: 'column', gap: 16, pad: 24, align: 'start' }; });
  };
  /** The pen's path becomes a layer: closed (filled) when it ended on its first point, open (a stroke) otherwise. */
  const finishPen = (closed: boolean) => {
    const p = pen;
    setPen(null);
    setTool('move');
    if (!p || p.points.length < 2) return;
    change((d) => {
      const f = d.frames.find((x) => x.id === p.frame);
      if (!f) return;
      const fit = fitPath(p.points.map((q) => q.map((v, i) => v - (i % 2 === 0 ? f.x : f.y)) as PathPoint));
      const id = freshId(d, 'n');
      f.children.push({ id, type: 'path', name: 'Path', ...fit, ...(closed ? { closed: true } : {}), fill: closed ? '#d9d9de' : 'transparent', radius: 0, opacity: 1, text: '', size: 16, weight: 400, color: '#1d1d1f', align: 'left', stroke: '#1d1d1f', strokeWidth: closed ? 0 : 2 });
      setSelected([id]);
    });
  };
  /** Ctrl+Alt+U, S, I or X: the picked shapes become one boolean group (or the picked boolean group changes how). */
  const boolPicked = (op: BoolOp) => {
    if (!doc) return;
    const nodes = pickedNodes(doc);
    if (nodes.length < 2 || !nodes.every((a) => outlined(a.node.type) && a.frame.id === nodes[0]!.frame.id)) return;
    const was = pickedGroup(doc);
    const ids = nodes.map((a) => a.node.id);
    change((d) => {
      const g = was ?? groupLayers(d, ids);
      const f = d.frames.find((x) => x.groups?.some((y) => y.id === g));
      const group = f?.groups?.find((y) => y.id === g);
      if (!group) return;
      if (!was || /^(Group|Union|Subtract|Intersect|Exclude)( \d+)?$/.test(group.name)) group.name = BOOL_NAME[op];
      group.op = op;
    });
    setSelected(ids);
  };
  /**
   * Ctrl+Alt+M: the picked layers become a mask group, the back-most of them (a shape) clipping the rest, as Figma's
   * Use as mask; on a mask group, the mask comes off and the group stays.
   */
  const maskPicked = () => {
    if (!doc) return;
    const nodes = pickedNodes(doc);
    const f = nodes[0]?.frame;
    if (!f || nodes.some((a) => a.frame !== f)) return;
    const was = pickedGroup(doc);
    const g = was ? f.groups?.find((x) => x.id === was) : undefined;
    if (g?.mask) { change((d) => { const x = d.frames.find((y) => y.id === f.id)?.groups?.find((y) => y.id === was); if (x) delete x.mask; }); return; }
    if (nodes.length < 2) return;
    const back = f.children.find((c) => nodes.some((a) => a.node.id === c.id));
    if (!back || !outlined(back.type)) { setNotice('The back-most picked layer becomes the mask, so it needs to be a rectangle, ellipse or path.'); return; }
    const ids = nodes.map((a) => a.node.id);
    change((d) => {
      const gid = was && !g?.op ? was : groupLayers(d, ids);
      const x = d.frames.find((y) => y.groups?.some((z) => z.id === gid))?.groups?.find((z) => z.id === gid);
      if (!x) return;
      delete x.op;
      x.mask = true;
      if (/^Group( \d+)?$/.test(x.name)) x.name = 'Mask';
    });
    setSelected(ids);
  };
  /** A point (or one of its handles) of a path, moved: the path's box is fitted around its points again. */
  const movePoint = (d: Extract<Drag, { kind: 'point' }>) => change((doc2) => {
    const n = findNode(doc2, d.id)?.node;
    if (!n || n.type !== 'path' || !n.points) return;
    // A point moved by hand makes it a plain path: its sides can no longer be redrawn from a count.
    delete n.shape;
    const [dx, dy] = unturn(n.rotate, d.dx, d.dy);
    const next = fitPath(movePathPoint(placedPoints(n), d.i, d.part, dx, dy));
    // A turned path keeps its turn about its old middle: the new box is placed so nothing else moves on the canvas.
    if (n.rotate) {
      const a = (n.rotate * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
      const cx = next.x + next.w / 2 - (n.x + n.w / 2), cy = next.y + next.h / 2 - (n.y + n.h / 2);
      next.x = Math.round((next.x + cx * cos - cy * sin - cx) * 100) / 100;
      next.y = Math.round((next.y + cx * sin + cy * cos - cy) * 100) / 100;
    }
    Object.assign(n, next);
  });
  const spread = (axis: 'x' | 'y') => change((d) => {
    const nodes = pickedNodes(d);
    const places = distributeBoxes(nodes.map((a) => a.node), axis);
    nodes.forEach((a, i) => Object.assign(a.node, places[i]));
  });

  // Ctrl+F finds words in the design's layers, wherever the keyboard is in the app.
  const canFind = !!doc;
  useEffect(() => (canFind ? onFindKey(() => document.querySelector('.design-page'), () => setFindOpen(true)) : undefined), [canFind]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (!t?.closest('.design-page') && t !== document.body) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && (key === 'z' || key === 'y')) { e.preventDefault(); if (key === 'y' || e.shiftKey) history.redo(); else history.undo(); return; }
      if (mod && e.altKey && key === 'a') { e.preventDefault(); selectMatching(); return; }
      if (mod && e.altKey && key === 'c') { e.preventDefault(); copyLook(); return; }
      if (mod && e.altKey && key === 'v') { e.preventDefault(); pasteLookPicked(); return; }
      if (mod && key === 'a' && doc) { e.preventDefault(); const f = findNode(doc, selected[0] ?? null)?.frame ?? shownFrames[0]; setSelected(f ? f.children.filter(canPick).map((c) => c.id) : []); return; }
      if (mod && e.altKey && key === 'k') { e.preventDefault(); createComponent(); return; }
      if (mod && e.altKey && e.key === 'Enter') { e.preventDefault(); present(); return; }
      if (mod && e.shiftKey && key === 'k') { e.preventDefault(); pickFile.current?.click(); return; }
      if (mod && e.shiftKey && (key === 'h' || key === 'l')) { e.preventDefault(); toggle(key === 'h' ? 'hidden' : 'locked'); return; }
      if (mod && key === 'd') { e.preventDefault(); duplicate(); return; }
      if (mod && key === 'g') { e.preventDefault(); if (e.shiftKey) ungroupPicked(); else groupPicked(); return; }
      if (!mod && e.shiftKey && key === 'a') { e.preventDefault(); toggleLayout(); return; }
      if (!mod && e.shiftKey && !e.altKey && key === 'r') { e.preventDefault(); setRulers((r) => !r); return; }
      if (mod && e.shiftKey && e.code === 'Digit4') { e.preventDefault(); setShowGrids((g) => !g); return; }
      if (mod && e.altKey && key === 'm') { e.preventDefault(); maskPicked(); return; }
      if (mod && e.altKey && (key === 'u' || key === 's' || key === 'i' || key === 'x')) { e.preventDefault(); boolPicked(({ u: 'union', s: 'subtract', i: 'intersect', x: 'exclude' } as const)[key]); return; }
      if (pen && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); finishPen(false); return; }
      if (pen && (e.key === 'Backspace' || e.key === 'Delete')) { e.preventDefault(); setPen(pen.points.length > 1 ? { ...pen, points: pen.points.slice(0, -1) } : null); return; }
      if (pointsOf && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); setPointsOf(null); return; }
      if (mod && key === 'c') { if (copyPicked()) e.preventDefault(); return; }
      if (mod && key === 'x') { if (copyPicked()) { e.preventDefault(); remove(); } return; }
      if (mod && key === 'v' && copied.current) { e.preventDefault(); pasteNodes(copied.current, 16); return; }
      if (mod && (e.key === ']' || e.key === '[')) { e.preventDefault(); arrange(e.key === ']' ? (e.altKey ? 'front' : 1) : (e.altKey ? 'back' : -1)); return; }
      if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoomTo(zoom * 1.25); return; }
      if (mod && e.key === '-') { e.preventDefault(); zoomTo(zoom * 0.8); return; }
      if (e.shiftKey && e.code === 'Digit1') { e.preventDefault(); fit(); return; }
      if (e.shiftKey && e.code === 'Digit2') { e.preventDefault(); zoomToSelection(); return; }
      if (e.shiftKey && e.code === 'Digit0') { e.preventDefault(); zoomTo(1); return; }
      if (e.key === ' ' && !e.repeat) { setSpace(true); e.preventDefault(); return; }
      if (!mod && !e.altKey && !e.shiftKey && key === 'i' && selected.length > 0 && eyeDropper()) { e.preventDefault(); dropColour(); return; }
      if (!mod && !e.altKey && TOOL_KEYS[key] && !e.shiftKey) { e.preventDefault(); if (pen) finishPen(false); setTool(TOOL_KEYS[key]!); return; }
      if (e.key === 'Escape') { if (tool !== 'move') setTool('move'); else setSelected([]); return; }
      if (selected.length === 0) return;
      const step = e.shiftKey ? 10 : 1;
      if (e.key === 'Enter' && one && doc && findNode(doc, one)?.node?.type === 'text') { e.preventDefault(); setEditing(one); }
      if (e.key === 'Enter' && one && doc && findNode(doc, one)?.node?.type === 'path') { e.preventDefault(); setPointsOf(one); }
      if (e.key === 'F2' && one) { e.preventDefault(); setRenaming(one); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); nudge(-step, 0); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); nudge(step, 0); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); nudge(0, -step); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); nudge(0, step); }
    };
    const onUp = (e: KeyboardEvent) => { if (e.key === ' ') setSpace(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onUp); };
  }); // eslint-disable-line react-hooks/exhaustive-deps

  if (!designs.page) return null;
  if (!doc) {
    return (
      <section className="design-page empty" aria-label="Design">
        <p className="note-empty">This design could not be read ({parsed && 'error' in parsed ? parsed.error : 'unknown'}). Fix the file, or put back what Mobius changed.</p>
      </section>
    );
  }

  const at = findNode(doc, one);
  const picked = pickedNodes(doc);
  /** I: the chosen layers take a colour picked from the screen, a text's as its colour and any other's as its fill. */
  const dropColour = () => {
    const ids = [...selected];
    void pickFromScreen().then((c) => {
      if (c) change((d) => { for (const id of ids) { const n = findNode(d, id)?.node; if (n) { if (n.type === 'text') n.color = c; else n.fill = c; } } });
    });
  };
  const setNode = (fn: (n: DesignNode) => void) => change((d) => { const n = findNode(d, one)?.node; if (n) fn(n); });
  const setFrame = (fn: (f: DesignFrame) => void) => change((d) => { const f = findNode(d, one)?.frame; if (f) fn(f); });
  const textContrast = at?.node?.type === 'text' ? contrast(resolveColor(at.node.color, doc.styles), resolveColor(at.frame.fill, doc.styles)) : null;
  const showReview = changed.size > 0;
  const isPicked = (id: string) => selected.includes(id);
  /** Where a frame or layer is drawn right now, with any move or resize under way. */
  const live = (t: { id: string; x: number; y: number; w: number; h: number }) => {
    if (drag?.kind === 'move' && drag.ids.includes(t.id)) return { x: t.x + drag.dx, y: t.y + drag.dy, w: t.w, h: t.h };
    if (drag?.kind === 'resize' && drag.id === t.id) return turnedResize(t, drag.handle, drag.dx, drag.dy, drag.keep);
    // While a frame is resized, its layers follow their constraints as they will when it is let go.
    if (drag?.kind === 'resize' && 'pin' in t && t.pin) {
      const f = doc.frames.find((x) => x.id === drag.id);
      if (f && !f.layout && f.children.some((c) => c.id === t.id)) return pinned(t as DesignNode, f, resizeBox(f, drag.handle, drag.dx, drag.dy, drag.keep));
    }
    return { x: t.x, y: t.y, w: t.w, h: t.h };
  };
  const docNow = doc;
  const nodeStyle = (n: DesignNode, doc: DesignDoc = docNow): CSSProperties => {
    const p = live(n);
    return {
      left: p.x, top: p.y, width: p.w, height: p.h, opacity: n.opacity,
      ...(n.type === 'path' ? {} : n.fills?.length ? {
        // Extra fills over its own: CSS lists backgrounds top first.
        backgroundColor: n.gradient || n.fill === 'transparent' ? undefined : resolveColor(n.fill, doc.styles),
        backgroundImage: [...[...n.fills].reverse().map((p) => ('gradient' in p ? gradientCss(p.gradient, doc.styles) : `linear-gradient(${resolveColor(p.color, doc.styles)}, ${resolveColor(p.color, doc.styles)})`)), ...(n.gradient ? [gradientCss(n.gradient, doc.styles)] : [])].join(', '),
      } : { background: n.gradient ? gradientCss(n.gradient, doc.styles) : n.fill === 'transparent' ? undefined : resolveColor(n.fill, doc.styles) }),
      ...effectCss(n, doc),
      borderRadius: n.type === 'ellipse' ? '50%' : n.type === 'path' ? 0 : cornersCss(n),
      ...(n.type !== 'text' && n.type !== 'line' && n.type !== 'path' ? strokeStyle(n, doc) : {}),
      ...(n.type === 'text' ? textCss(n, doc) : {}),
      // Auto width never wraps: its box is as wide as its longest line.
      ...(n.type === 'text' && n.autoSize === 'width' ? { whiteSpace: 'pre' as const } : {}),
    };
  };
  const pick = (id: string, shift: boolean) => setSelected((was) => (shift ? (was.includes(id) ? was.filter((x) => x !== id) : [...was.filter((x) => findNode(doc, x)?.node != null === (findNode(doc, id)?.node != null)), id]) : [id]));
  const startMove = (e: ReactPointerEvent, id: string, frame: string | null) => {
    if (e.button !== 0 || tool !== 'move' || space) return;
    e.stopPropagation();
    // A second press on a text layer soon after the first starts typing on it. This is counted here rather than left
    // to a double-click event, which a slow page can lose between the two presses.
    const last = lastPress.current;
    lastPress.current = { id, t: e.timeStamp, x: e.clientX, y: e.clientY };
    if (last && last.id === id && e.timeStamp - last.t < 450 && Math.abs(e.clientX - last.x) + Math.abs(e.clientY - last.y) < 6 && findNode(doc, id)?.node?.type === 'text') {
      lastPress.current = null;
      setSelected([id]);
      // Opened once the press is over, so the focus the press moves does not close the field straight away.
      window.addEventListener('pointerup', () => setEditing(id), { once: true });
      return;
    }
    // A layer in a group picks its whole group; Ctrl picks the one layer inside it (Figma's deep select).
    const unit = frame !== null && !(e.ctrlKey || e.metaKey) ? withGroup(doc, id) : [id];
    const deep = frame !== null && (e.ctrlKey || e.metaKey) && !e.shiftKey;
    if (deep) { setSelected([id]); setDrag({ kind: 'move', ids: [id], startX: e.clientX, startY: e.clientY, dx: 0, dy: 0, guides: [], frame, moved: false }); return; }
    const ids = selected.includes(id) && !e.shiftKey ? selected : e.shiftKey ? (selected.includes(id) ? selected.filter((x) => !unit.includes(x)) : [...selected, ...unit]) : unit;
    if (!selected.includes(id) || e.shiftKey) { if (unit.length > 1) setSelected(e.shiftKey ? [...new Set(ids)] : unit); else pick(id, e.shiftKey); }
    if (e.shiftKey && selected.includes(id)) return;
    setDrag({ kind: 'move', ids: ids.filter((x) => (findNode(doc, x)?.node != null) === (frame !== null)), startX: e.clientX, startY: e.clientY, dx: 0, dy: 0, guides: [], frame, moved: false });
  };
  const onCanvasDown = (e: ReactPointerEvent) => {
    view.current?.focus();
    if (e.button === 1 || (e.button === 0 && space)) { e.preventDefault(); setDrag({ kind: 'pan', startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y }); return; }
    if (e.button !== 0) return;
    const p = toWorld(e.clientX, e.clientY);
    const f = frameAt(doc, p.x, p.y);
    if (tool === 'comment') {
      e.preventDefault();
      setCommentOpen(null);
      setCommentDraft(f ? { frame: f.id, x: Math.round(p.x - f.x), y: Math.round(p.y - f.y) } : { x: Math.round(p.x), y: Math.round(p.y) });
      return;
    }
    if (tool === 'pen') {
      const first = pen?.points[0];
      if (pen && first && pen.points.length > 2 && Math.hypot(p.x - first[0], p.y - first[1]) * zoom < 8) { finishPen(true); return; }
      const frame = pen?.frame ?? f?.id;
      if (!frame) return;
      setPen({ frame, points: [...(pen?.points ?? []), [Math.round(p.x), Math.round(p.y)]] });
      setDrag({ kind: 'pen', x0: p.x, y0: p.y });
      return;
    }
    if (tool !== 'move') {
      if (tool !== 'frame' && !f) return;
      setDrag({ kind: 'draw', tool, frame: f?.id ?? null, x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      return;
    }
    // On a frame's empty part a drag picks its layers with a box; on the canvas it picks frames. A click picks the frame, or nothing.
    setDrag({ kind: 'pick', frame: f?.id ?? null, x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: e.shiftKey ? selected : [], moved: false });
  };
  const handleBox = (t: { id: string; x: number; y: number; w: number; h: number }, inFrame: boolean) => {
    const q = live(t);
    const turn = inFrame && 'rotate' in t && typeof t.rotate === 'number' && t.rotate ? { transform: `rotate(${t.rotate}deg)` } : {};
    return inFrame ? { left: q.x, top: q.y, width: q.w, height: q.h, ...turn } : { left: 0, top: 0, width: q.w, height: q.h };
  };
  const pickBox = drag?.kind === 'pick' && drag.moved ? boxFrom(drag.x0, drag.y0, drag.x1, drag.y1) : drag?.kind === 'draw' ? boxFrom(drag.x0, drag.y0, drag.x1, drag.y1) : null;
  const editingNode = editing ? findNode(doc, editing) : null;
  /** A right-click picks what is under the pointer (unless it is already picked) and opens its menu there. */
  const openMenu = (e: React.MouseEvent, id: string | null) => {
    e.preventDefault();
    e.stopPropagation();
    if (id === null) setSelected([]);
    else if (!selected.includes(id)) setSelected([id]);
    setMenu({ x: e.clientX, y: e.clientY });
  };
  /** Draws the frame and saves it as a PNG in Photo's Design exports album. */
  /** A layer alone as a PNG into Photo, at the export size. */
  const exportLayerPng = async (frameId: string, id: string) => {
    const f = doc.frames.find((x) => x.id === frameId);
    if (!f) return;
    setExported({ frame: id, text: 'Exporting…' });
    const done = await loadPictures(pictures).then((loaded) => exportLayer(doc, f, id, exportScale, loaded, exportFormat)).catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'The picture could not be saved.' }));
    setExported('error' in done ? { frame: id, text: done.error, bad: true } : { frame: id, text: `Saved to Photo › ${EXPORT_ALBUM} as ${done.path.slice(EXPORT_ALBUM.length + 1)}` });
  };
  /** The design's styles saved beside it as CSS and JSON tokens. */
  const saveTokens = async () => {
    const path = designs.page?.path;
    if (!path) return;
    const name = (path.split('/').pop() ?? 'Design').replace(/\.json$/i, '');
    const done = await exportTokens(doc, path, name).catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'The tokens could not be saved.' }));
    setNotice('error' in done ? done.error : `Saved beside the design as ${name} tokens.css and .json`);
  };
  const exportPng = async (id: string, format: ImageFormat = exportFormat) => {
    const f = doc.frames.find((x) => x.id === id);
    if (!f) return;
    setExported({ frame: id, text: 'Exporting…' });
    const done = await loadPictures(pictures).then((loaded) => exportFrame(doc, f, exportScale, loaded, format)).catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'The picture could not be saved.' }));
    setExported('error' in done ? { frame: id, text: done.error, bad: true } : { frame: id, text: `Saved to Photo › ${EXPORT_ALBUM} as ${done.path.slice(EXPORT_ALBUM.length + 1)}` });
  };
  /** Saves frames beside the design as an SVG (one frame) or a PDF (a page each), and says where. */
  const exportAs = async (kind: 'svg' | 'pdf', ids: readonly string[], name?: string) => {
    const frames = doc.frames.filter((f) => ids.includes(f.id));
    const path = designs.page?.path;
    if (frames.length === 0 || !path) return;
    const at = frames[0]!.id;
    setExported({ frame: at, text: 'Exporting…' });
    const done = await (kind === 'svg' ? exportSvg(doc, frames[0]!, path, pictures) : loadPictures(pictures).then((loaded) => exportPdf(doc, frames, name ?? frames[0]!.name, path, loaded)))
      .catch((e: unknown) => ({ error: e instanceof Error ? e.message : 'The file could not be saved.' }));
    const msg = 'error' in done ? done.error : `Saved beside the design as ${done.path.split('/').pop()}`;
    setExported('error' in done ? { frame: at, text: msg, bad: true } : { frame: at, text: msg });
    setNotice(msg);
  };
  /** Copies a frame as SVG, to paste into another app. */
  const copySvg = async (id: string) => {
    const f = doc.frames.find((x) => x.id === id);
    if (!f) return;
    await navigator.clipboard.writeText(frameSvg(doc, f, pictures, measurer())).then(() => setNotice(`Copied ${f.name} as SVG`), () => setNotice('The SVG could not be copied.'));
  };
  /** A frame as a React component: copied, or opened in Code. */
  const asReact = async (id: string, to: 'copy' | 'code') => {
    const f = doc.frames.find((x) => x.id === id);
    if (!f) return;
    const made = frameReact(doc, f);
    if (to === 'copy') { await navigator.clipboard.writeText(made.text).then(() => setNotice(`Copied ${f.name} as React`), () => setNotice('The code could not be copied.')); return; }
    const wrong = onOpenInCode ? await onOpenInCode(made.file, made.text, (designs.page?.path.split('/').pop() ?? 'Design').replace(/\.json$/i, '')) : 'Code is not available.';
    if (wrong) setNotice(wrong);
  };
  /** Where Present starts: the frame picked (or the one a picked layer is in), else the page's first. */
  const presentStart = (): string | null => findNode(doc, selected[0] ?? null)?.frame.id ?? shownFrames.find((f) => !f.component)?.id ?? shownFrames[0]?.id ?? null;
  const present = () => { const s = presentStart(); if (s) setPresenting(s); };
  /** Ctrl+Alt+K: the picked layers become a component, with a copy left where they were. */
  const createComponent = () => {
    const nodes = picked.filter((a) => a.node.type !== 'instance');
    if (nodes.length === 0) return;
    // Named after its biggest layer: a button's background, a card's panel.
    const name = [...nodes].sort((x, y) => y.node.w * y.node.h - x.node.w * x.node.h)[0]!.node.name;
    let made: { component: string; copy: string } | null = null;
    change((d) => { made = makeComponent(d, nodes[0]!.frame.id, nodes.filter((a) => a.frame.id === nodes[0]!.frame.id).map((a) => a.node.id), name); });
    if (made) setSelected([(made as { copy: string }).copy]);
  };
  /** A new copy of a component in the middle of the first frame that is not a component. */
  /** A copy of a component placed in the picked frame (or the page's first): one of this design's, or a library's, brought in first. */
  const insertCopy = (componentId: string, lib?: Library) => {
    let id: string | null = null;
    change((d) => {
      const mainId = lib ? bringIn(d, lib.doc, lib.path, componentId) : componentId;
      const main = d.frames.find((f) => f.id === mainId);
      const here = findNode(d, selected[0] ?? null)?.frame;
      const into = here && !here.component ? here : d.frames.find((f) => !f.component && shownFrames.some((x) => x.id === f.id)) ?? d.frames.find((f) => !f.component);
      if (!main || !into) return;
      const copy = copyOf(d, main, (into.w - main.w) / 2, (into.h - main.h) / 2);
      into.children.push(copy);
      id = copy.id;
    });
    if (id) setSelected([id]);
  };
  const goToComponent = (copyId: string) => {
    const n = findNode(doc, copyId)?.node;
    const main = n && componentOf(doc, n);
    if (!main) return;
    setSelected([main.id]);
    showBox(main, 2);
  };
  const detachCopy = (copyId: string) => {
    let ids: string[] = [];
    change((d) => { ids = detach(d, copyId); });
    setSelected(ids);
  };
  const menuItems = (): ContextMenuItem[] => {
    const paste: ContextMenuItem = { action: 'paste', keys: 'Ctrl+V', disabled: !copied.current, run: () => { if (copied.current) pasteNodes(copied.current, 16); } };
    const viewItems: ContextMenuItem[] = [
      { label: rulers ? 'Hide rulers' : 'Show rulers', keys: 'Shift+R', separated: true, run: () => setRulers((r) => !r) },
      { label: showGrids ? 'Hide layout grids' : 'Show layout grids', keys: 'Ctrl+Shift+4', run: () => setShowGrids((g) => !g) },
    ];
    if (selected.length === 0) return [paste, { label: 'Import React component…', run: () => reactFile.current?.click() }, ...viewItems, { label: 'Zoom to fit', keys: 'Shift+1', separated: true, run: fit }, { label: 'Find and replace…', run: () => setFindOpen(true) }, { label: 'Export page as PDF', separated: true, disabled: shownFrames.length === 0, run: () => void exportAs('pdf', shownFrames.map((f) => f.id), pages.find((p) => p.id === page)?.name) }];
    const zoomIn: ContextMenuItem = { label: 'Zoom to selection', keys: 'Shift+2', separated: true, run: zoomToSelection };
    const rename: ContextMenuItem = { action: 'rename', label: 'Rename…', keys: 'F2', disabled: !one, run: () => { if (one) setRenaming(one); } };
    if (picked.length === 0) {
      const exportOne: ContextMenuItem = { label: 'Export as PNG', separated: true, disabled: !one, run: () => { if (one) void exportPng(one, 'png'); } };
      const exportMore: ContextMenuItem[] = [
        { label: 'Export as JPG', disabled: !one, run: () => { if (one) void exportPng(one, 'jpeg'); } },
        { label: 'Export as WebP', disabled: !one, run: () => { if (one) void exportPng(one, 'webp'); } },
        { label: 'Export as SVG', disabled: !one, run: () => { if (one) void exportAs('svg', [one]); } },
        { label: selected.length > 1 ? 'Export as PDF (a page each)' : 'Export as PDF', run: () => void exportAs('pdf', selected) },
        { label: 'Copy as SVG', disabled: !one, run: () => { if (one) void copySvg(one); } },
        { label: 'Copy as React', separated: true, disabled: !one, run: () => { if (one) void asReact(one, 'copy'); } },
        { label: 'Open as React in Code', disabled: !one || !onOpenInCode, run: () => { if (one) void asReact(one, 'code'); } },
      ];
      const frame = one ? doc.frames.find((f) => f.id === one) : null;
      const asComponent: ContextMenuItem = frame?.component
        ? { label: 'Insert a copy', separated: true, disabled: !doc.frames.some((f) => !f.component), run: () => insertCopy(frame.id) }
        : { label: 'Make into component', separated: true, disabled: !frame, run: () => { if (frame) setFrame((f) => { f.component = true; }); } };
      const layout: ContextMenuItem = { label: frame?.layout ? 'Remove auto layout' : 'Add auto layout', keys: 'Shift+A', disabled: !frame, run: toggleLayout };
      const toPages: ContextMenuItem[] = pages.filter((p) => p.id !== page).map((p, i) => ({ label: `Move to ${p.name}`, separated: i === 0, run: () => change((d) => { for (const id of selected) moveToPage(d, id, p.id); }) }));
      return [paste, { action: 'duplicate', keys: 'Ctrl+D', run: duplicate }, rename, asComponent, layout, exportOne, ...exportMore, zoomIn, ...toPages, { action: 'delete', label: selected.length > 1 ? 'Delete frames' : 'Delete frame', keys: 'Delete', danger: true, separated: true, run: remove }];
    }
    const allHidden = picked.every((a) => a.node.hidden), allLocked = picked.every((a) => a.node.locked);
    return [
      { action: 'cut', keys: 'Ctrl+X', run: () => { if (copyPicked()) remove(); } },
      { action: 'copy', keys: 'Ctrl+C', run: () => void copyPicked() },
      paste,
      { action: 'duplicate', keys: 'Ctrl+D', run: duplicate },
      rename,
      { label: 'Copy properties', keys: 'Ctrl+Alt+C', separated: true, disabled: !one || at?.node?.type === 'instance', run: copyLook },
      { label: 'Paste properties', keys: 'Ctrl+Alt+V', disabled: !look.current, run: pasteLookPicked },
      { label: 'Select matching layers', keys: 'Ctrl+Alt+A', disabled: !one, run: selectMatching },
      pickedGroup(doc) ? { label: 'Ungroup', keys: 'Ctrl+Shift+G', separated: true, run: ungroupPicked } : { label: 'Group selection', keys: 'Ctrl+G', separated: true, run: groupPicked },
      { label: (() => { const g = pickedGroup(doc); return g && picked[0]!.frame.groups?.find((x) => x.id === g)?.layout; })() ? 'Remove auto layout' : 'Add auto layout', keys: 'Shift+A', run: toggleLayout },
      { label: (() => { const g = pickedGroup(doc); return g && picked[0]!.frame.groups?.find((x) => x.id === g)?.mask; })() ? 'Remove mask' : 'Use as mask', keys: 'Ctrl+Alt+M', disabled: picked.length < 2 && !pickedGroup(doc), run: maskPicked },
      { label: 'Bring to front', keys: 'Ctrl+Alt+]', separated: true, run: () => arrange('front') },
      { label: 'Send to back', keys: 'Ctrl+Alt+[', run: () => arrange('back') },
      one && at?.node?.type === 'instance'
        ? { label: 'Go to main component', separated: true, disabled: !componentOf(doc, at.node), run: () => goToComponent(one) }
        : { label: 'Create component', keys: 'Ctrl+Alt+K', separated: true, disabled: !picked.some((a) => a.node.type !== 'instance'), run: createComponent },
      ...(one && at?.node?.type === 'instance' ? [{ label: 'Detach', disabled: !componentOf(doc, at.node), run: () => detachCopy(one) }] : []),
      ...(one && at?.node?.type === 'image' && onAskMobius ? [{ label: 'Rebuild as layers with Mobius', separated: true, run: () => void rebuildPicture(one) }] : []),
      { label: allHidden ? 'Show' : 'Hide', keys: 'Ctrl+Shift+H', separated: true, run: () => toggle('hidden') },
      { label: allLocked ? 'Unlock' : 'Lock', keys: 'Ctrl+Shift+L', run: () => toggle('locked') },
      zoomIn,
      { action: 'delete', label: picked.length > 1 ? 'Delete layers' : 'Delete layer', keys: 'Delete', danger: true, separated: true, run: remove },
    ];
  };

  /** A colour style on the picked layers: the fill of a shape or a frame, the colour of text. */
  const applyStyle = (name: string) => change((d) => {
    for (const id of selected) {
      const hit = findNode(d, id);
      if (hit?.node) { if (hit.node.type === 'text') hit.node.color = `style:${name}`; else if (hit.node.type !== 'instance') hit.node.fill = `style:${name}`; }
      else if (hit) hit.frame.fill = `style:${name}`;
    }
  });
  /** A text style on the picked text layers. */
  const applyTextStyle = (name: string) => change((d) => { for (const id of selected) { const n = findNode(d, id)?.node; if (n?.type === 'text') n.textStyle = name; } });
  /** A text style deleted: text that used it keeps the type it had. */
  const deleteTextStyle = (name: string) => change((d) => {
    for (const f of d.frames) for (const n of f.children) if (n.textStyle === name) setType(n, d, typeOf(n, d));
    d.textStyles = (d.textStyles ?? []).filter((t) => t.name !== name);
    if (d.textStyles.length === 0) delete d.textStyles;
  });
  const components = doc.frames.filter((f) => f.component);
  const canPlace = doc.frames.some((f) => !f.component);
  // Assets (left dock, as in Figma): the design's components to place, and its colour styles to use on what is picked.
  const assets: PanelSpec = { id: 'assets', name: 'Assets', dock: 'left', group: 'side', shown: false, render: () => (
    <div className="design-assets">
      <Checkbox label="Share as a library" checked={doc.library === true} onChange={(on) => change((d) => { if (on) d.library = true; else delete d.library; })} />
      {libraries.length > 0 && <div className="design-panel-title">Libraries</div>}
      {libraries.map((lib) => {
        const { components: libComponents } = shared(lib.doc);
        const stale = outOfDate(doc, lib.doc, lib.path).length;
        return (
          <section key={lib.path} className="design-library" aria-label={`Library ${lib.title}`}>
            <div className="design-library-head">
              <span className="design-asset-name">{lib.title}</span>
              {stale > 0 && <button type="button" className="btn" title={`Take ${lib.title}'s changes into the components brought in from it`} onClick={() => change((d) => { takeUpdates(d, lib.doc, lib.path); })}>{stale === 1 ? 'Take 1 update' : `Take ${stale} updates`}</button>}
              <button type="button" className="btn" title={`Add ${lib.title}'s color and text styles to this design`} onClick={() => change((d) => { bringAllStyles(d, lib.doc); })}>Add styles</button>
            </div>
            {libComponents.length > 0 && (
              <ul className="design-asset-list" aria-label={`${lib.title} components`}>
                {libComponents.map((c) => (
                  <li key={c.id}>
                    <button type="button" className="design-asset" disabled={!canPlace} title={canPlace ? `Place a copy of ${c.name} from ${lib.title}` : 'Make a frame first'} aria-label={`Place ${c.name} from ${lib.title}`} onClick={() => insertCopy(c.id, lib)}>
                      <span className="design-asset-name">{c.name}</span>
                      <span className="design-asset-size">{c.w} × {c.h}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      <div className="design-panel-title">Components</div>
      {components.length === 0
        ? <p className="design-hint">None yet. Pick layers and choose Create component to reuse them.</p>
        : (
          <ul className="design-asset-list" aria-label="Components">
            {components.map((c) => (
              <li key={c.id}>
                <button type="button" className="design-asset" disabled={!canPlace} title={canPlace ? `Place a copy of ${c.name}` : 'Make a frame first'} aria-label={`Place ${c.name}`} onClick={() => insertCopy(c.id)}>
                  <span className="design-asset-name">{c.name}</span>
                  <span className="design-asset-size">{c.w} × {c.h}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      <div className="design-panel-title">Color styles</div>
      {doc.styles.length === 0
        ? <p className="design-hint">None yet. Add one in the Inspector with nothing picked.</p>
        : (
          <ul className="design-asset-list" aria-label="Color styles">
            {doc.styles.map((st) => (
              <li key={st.name}>
                <button type="button" className="design-asset" disabled={selected.length === 0} title={selected.length ? `Use ${st.name} on what is picked` : 'Pick a layer or frame first'} aria-label={`Use ${st.name}`} onClick={() => applyStyle(st.name)}>
                  <span className="design-asset-swatch" style={{ background: st.color }} aria-hidden="true" />
                  <span className="design-asset-name">{st.name}</span>
                  <code className="design-asset-size">{st.color}</code>
                </button>
              </li>
            ))}
          </ul>
        )}
      <div className="design-panel-title">Text styles</div>
      {!doc.textStyles?.length
        ? <p className="design-hint">None yet. Pick a text layer and choose + beside Style to make one from its type.</p>
        : (
          <ul className="design-asset-list" aria-label="Text styles">
            {doc.textStyles.map((ts) => (
              <li key={ts.name} className="design-asset-row">
                <button type="button" className="design-asset" disabled={!picked.some((a) => a.node.type === 'text')} title={picked.some((a) => a.node.type === 'text') ? `Use ${ts.name} on the picked text` : 'Pick a text layer first'} aria-label={`Use ${ts.name}`} onClick={() => applyTextStyle(ts.name)}>
                  <span className="design-asset-name" style={{ fontFamily: fontStack(ts.font), fontWeight: ts.weight }}>{ts.name}</span>
                  <span className="design-asset-size">{ts.font} · {ts.size}</span>
                </button>
                <button type="button" className="design-layer-flag" aria-label={`Delete ${ts.name}`} title="Delete the style: text using it keeps its type" onClick={() => deleteTextStyle(ts.name)}><Icon d="M5 5l10 10M15 5 5 15" /></button>
              </li>
            ))}
          </ul>
        )}
    </div>
  ) };
  const trySite = async () => {
    const folder = await site.save();
    if (folder) onOpenFile?.(`${folder}/index.html`);
  };
  // The inspector is a panel in the right dock, beside Mobius, as in the Music mock; it hides from the Panels menu.
  const panels: PanelSpec[] = [{ id: 'inspector', name: siteOn ? 'Website' : 'Inspector', dock: 'right', shown: true, keys: 'mod+alt+i', render: () => (siteOn ? (
    <div className="design-inspector">
      <SitePanel state={site} doc={doc} urls={pictures} onTry={() => void trySite()}
        onWords={(words) => change((d) => { if (Object.keys(words).length) d.site = words; else delete d.site; })}
        onAlt={(src, alt) => change((d) => { for (const f of d.frames) for (const n of f.children) if (n.type === 'image' && n.src === src && !n.alt) n.alt = alt; })}
        onPick={(id) => { setPart('draw'); setSelected([id]); }} />
    </div>
  ) : (
    <div className="design-inspector">
          {selected.length === 0 && (
            <>
              {((doc.comments?.length ?? 0) > 0 || tool === 'comment') && (
                <section className="design-comments-panel" aria-label="Comments list">
                  <div className="design-panel-title">Comments</div>
                  <CommentList doc={doc} resolved={showResolved} onResolved={setShowResolved} onOpen={(id) => {
                    const c = doc.comments?.find((x) => x.id === id);
                    if (!c) return;
                    if (c.done) setShowResolved(true);
                    const w = commentAt(doc, c);
                    if (viewSize.w > 0) setPan({ x: Math.round(viewSize.w / 2 - w.x * zoom), y: Math.round(viewSize.h / 2 - w.y * zoom) });
                    setCommentOpen(id);
                  }} />
                </section>
              )}
              {newLook && part === 'prototype' && <p className="design-hint">Pick a layer, then set where it goes on a click under Prototype here.</p>}
              {newLook && part === 'handoff' && <p className="design-hint">Pick a frame to export it or take it into Code, or a layer to read its sizes and CSS.</p>}
              <section className="design-section" aria-label="Color styles list">
              <SectionHead title="Color styles" add={{ label: 'Add style', run: () => change((d) => { let n = d.styles.length + 1; while (d.styles.some((s) => s.name === `Color ${n}`)) n++; d.styles.push({ name: `Color ${n}`, color: '#5856d6' }); }) }} />
              {doc.styles.length === 0 && <p className="design-hint">None yet. A style is a named color layers can use, so changing it changes them all.</p>}
              {doc.modes && doc.modes.length > 1 && (
                <div className="design-modes" role="group" aria-label="Modes">
                  {doc.modes.map((m, mi) => (
                    <span key={m} className="design-mode">
                      <input aria-label={`Mode ${mi + 1} name`} defaultValue={m} maxLength={40} onBlur={(e) => { const to = e.target.value; if (to !== m) change((d) => { if (!renameMode(d, m, to)) e.target.value = m; }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                      {mi > 0 && <button type="button" className="design-mode-remove" aria-label={`Remove ${m} mode`} title={`Remove ${m}: its colors go`} onClick={() => change((d) => { removeMode(d, m); })}><Icon d="M5 5l10 10M15 5L5 15" /></button>}
                    </span>
                  ))}
                </div>
              )}
              <ul className="design-styles" aria-label="Color styles" data-modes={doc.modes && doc.modes.length > 1 ? doc.modes.length : undefined}>
                {doc.styles.map((s, i) => (
                  <li key={i}>
                    {(doc.modes && doc.modes.length > 1 ? doc.modes : [null]).map((m, mi) => {
                      const c = m ? colourIn(s, doc, m) : s.color;
                      return <input key={m ?? 'one'} type="color" aria-label={m && mi > 0 ? `${s.name} color in ${m}` : `${s.name} color`} value={/^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7) : '#000000'}
                        onChange={(e) => { const v = e.target.value; change((d) => { const st = d.styles[i]!; if (!m || mi === 0) st.color = v; else st.modes = { ...st.modes, [m]: v }; }); }} />;
                    })}
                    <span>{s.name}</span>
                    <code>{s.color}</code>
                  </li>
                ))}
              </ul>
              <div className="design-quiets">
              {doc.modes && doc.modes.length > 1
                ? <button type="button" className="btn design-quiet" onClick={() => change((d) => { addMode(d); })}>Add mode</button>
                : doc.styles.length > 0 && <button type="button" className="btn design-quiet" title="Give each color style a second color, and frames a mode to show them in" onClick={() => change((d) => { addMode(d); })}>Add dark mode</button>}
              {(doc.styles.length > 0 || (doc.textStyles?.length ?? 0) > 0) && <button type="button" className="btn design-quiet" title="Save the color and text styles beside the design as CSS custom properties and design tokens (JSON), for code" onClick={() => void saveTokens()}>Export tokens</button>}
              </div>
              </section>
              {(() => {
                const used = usedColors(doc, shownFrames);
                if (used.length === 0) return null;
                return (
                  <Section title="Colors on this page">
                    <ul className="design-used" aria-label="Colors on this page">
                      {used.slice(0, 24).map((u) => (
                        <li key={u.color}>
                          <button type="button" className="design-used-color" title={`${u.style ?? u.color}: select what uses it`} aria-label={`Select the ${u.count === 1 ? 'layer' : `${u.count} layers`} in ${u.style ?? u.color}`} onClick={() => setSelected(u.ids)}>
                            <span className="design-used-swatch" style={{ background: u.color }} />
                            <span className="design-used-name">{u.style ?? u.color}</span>
                            <span className="design-used-count">{u.count}</span>
                          </button>
                          {!u.style && <button type="button" className="design-section-add" aria-label={`Make ${u.color} a style`} title="Make it a style: the layers in it follow the style from now on" onClick={() => change((d) => { styleFromColor(d, u.color); })}><Icon d="M10 5v10M5 10h10" /></button>}
                        </li>
                      ))}
                    </ul>
                  </Section>
                );
              })()}
            </>
          )}
          {selected.length > 1 && (
            <>
              <div className="design-panel-title">{picked.length > 0 ? `${picked.length} layers` : `${selected.length} frames`}</div>
              {picked.length > 1 && <AlignBar onAlign={line} onSpread={picked.length > 2 ? spread : undefined} />}
              {picked.length > 0 && (pickedGroup(doc)
                ? <button type="button" className="btn" title="Ungroup (Ctrl+Shift+G)" onClick={ungroupPicked}>Ungroup</button>
                : <button type="button" className="btn" title="Group selection (Ctrl+G)" onClick={groupPicked}>Group</button>)}
              {picked.length > 0 && (() => {
                const f = picked[0]!.frame, gid = pickedGroup(doc), g = gid ? f.groups?.find((x) => x.id === gid) : undefined;
                if (g?.op || picked.some((a) => a.frame !== f)) return null;
                const setGroup = (fn: (x: DesignGroup) => void) => change((d) => { const x = d.frames.find((y) => y.id === f.id)?.groups?.find((y) => y.id === gid); if (x) fn(x); });
                return (
                  <>
                    <LayoutSection layout={g?.layout} hint="lays these layers out in a box of their own, inside the frame"
                      onChange={(l) => { if (!l) setGroup((x) => { delete x.layout; }); else if (g?.box) setGroup((x) => { x.layout = l; }); else toggleLayout(); }} />
                    {g && placedBy(f, { group: g.id }) && <StretchSection stretch={g.stretch} onChange={(st) => setGroup((x) => { if (st) x.stretch = st; else delete x.stretch; })} />}
                  </>
                );
              })()}
              {picked.length > 1 && picked.every((a) => outlined(a.node.type) && a.frame.id === picked[0]!.frame.id) && (() => {
                const g = pickedGroup(doc);
                const now = g ? picked[0]!.frame.groups?.find((x) => x.id === g)?.op : undefined;
                return (
                  <Section title="Boolean">
                    <div className="design-align" role="group" aria-label="Boolean">
                      {BOOL_OPS.map((op) => <button key={op} type="button" aria-label={BOOL_NAME[op]} aria-pressed={now === op} title={`${BOOL_NAME[op]} (Ctrl+Alt+${op === 'exclude' ? 'X' : op[0]!.toUpperCase()})`} onClick={() => boolPicked(op)}><Icon d={ICON[op]} /></button>)}
                    </div>
                  </Section>
                );
              })()}
              {picked.some((a) => a.node.type !== 'instance') && <button type="button" className="btn" title="Create component (Ctrl+Alt+K)" onClick={createComponent}>Create component</button>}
              <button type="button" className="btn danger" onClick={remove}>{picked.length > 0 ? 'Delete layers' : 'Delete frames'}</button>
            </>
          )}
          {one && at && !at.node && (
            <>
              <div className="design-panel-title">Frame</div>
              <label className="design-text" data-row><span>Name</span><input aria-label="Name" value={at.frame.name} maxLength={80} onChange={(e) => setFrame((f) => { f.name = e.target.value; })} /></label>
              <Section title="Position">
                <div className="design-grid">
                  <Field label="X" value={at.frame.x} onChange={(v) => setFrame((f) => { f.x = v; })} />
                  <Field label="Y" value={at.frame.y} onChange={(v) => setFrame((f) => { f.y = v; })} />
                  <Field label="W" value={at.frame.w} min={1} onChange={(v) => setFrame((f) => { f.w = v; })} />
                  <Field label="H" value={at.frame.h} min={1} onChange={(v) => setFrame((f) => { f.h = v; })} />
                  <Field label="Radius" value={at.frame.radius} min={0} onChange={(v) => setFrame((f) => { f.radius = v; })} wide />
                </div>
                <div className="design-presets" role="group" aria-label="Size">
                  {[['iPhone', 393, 852], ['iPad', 820, 1180], ['Mac', 1440, 900], ['Square', 1080, 1080]].map(([label, w, h]) => (
                    <button key={label} type="button" aria-pressed={at.frame.w === w && at.frame.h === h} onClick={() => setFrame((f) => { f.w = w as number; f.h = h as number; })}>{label}</button>
                  ))}
                </div>
              </Section>
              {doc.modes && doc.modes.length > 1 && (
                <label className="design-text"><span>Mode</span>
                  <select aria-label="Mode" value={at.frame.mode ?? doc.modes[0]} onChange={(e) => setFrame((f) => { if (e.target.value === doc.modes![0]) delete f.mode; else f.mode = e.target.value; })}>
                    {doc.modes.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
              )}
              <FillSection fill={at.frame.fill} gradient={at.frame.gradient} doc={doc} onFill={(c) => setFrame((f) => { f.fill = c; })} onGradient={(g) => setFrame((f) => { if (g) f.gradient = g; else delete f.gradient; })} />
              <EffectsSection item={at.frame} doc={doc} onShadows={(list) => setFrame((f) => setShadows(f, list))} />
              <LayoutSection layout={at.frame.layout} onChange={(l) => setFrame((f) => { if (l) f.layout = l; else delete f.layout; })} />
              <Section title="Present">
                <Checkbox label="Goes on by itself" checked={at.frame.after !== undefined} onChange={(on) => setFrame((f) => { const to = doc.frames.find((x) => !x.component && x.id !== f.id); if (on && to) f.after = { ms: 2000, to: to.id }; else delete f.after; })} />
                {at.frame.after && (
                  <div className="design-grid">
                    <Field label="After ms" value={at.frame.after.ms} min={0} onChange={(v) => setFrame((f) => { if (f.after) f.after.ms = Math.min(600_000, Math.round(v)); })} />
                    <label className="design-field"><span>To</span>
                      <select aria-label="Goes on to" value={at.frame.after.to} onChange={(e) => setFrame((f) => { if (f.after) f.after.to = e.target.value; })}>
                        {doc.frames.filter((f) => !f.component && f.id !== at.frame.id).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                      </select>
                    </label>
                  </div>
                )}
                <Checkbox label="Scrolls in a shorter screen" checked={at.frame.screen !== undefined} onChange={(on) => setFrame((f) => { if (on) f.screen = Math.min(f.h, 852); else delete f.screen; })} />
                {at.frame.screen !== undefined && <div className="design-grid"><Field label="Screen" value={at.frame.screen} min={1} onChange={(v) => setFrame((f) => { f.screen = Math.max(1, v); })} /></div>}
              </Section>
              <GridSection grids={at.frame.grids ?? []} shown={showGrids} onShow={() => setShowGrids(true)} onChange={(list) => setFrame((f) => { if (list.length) f.grids = list; else delete f.grids; })} />
              <BorderSection item={at.frame} doc={doc} onChange={(stroke, width) => setFrame((f) => { f.stroke = stroke; f.strokeWidth = width; })} />
              <Section title="Component">
                {at.frame.component ? (
                  <>
                    <p className="design-hint">{(() => { const n = doc.frames.reduce((k, f) => k + f.children.filter((c) => c.type === 'instance' && c.of === at.frame.id).length, 0); return n === 0 ? 'No copies yet. Changes here show in every copy.' : n === 1 ? 'One copy. Changes here show in it too.' : `${n} copies. Changes here show in all of them.`; })()}</p>
                    <div className="design-row">
                      <button type="button" className="btn" disabled={!doc.frames.some((f) => !f.component)} onClick={() => insertCopy(at.frame.id)}>Insert a copy</button>
                      <button type="button" className="btn" onClick={() => setFrame((f) => { delete f.component; delete f.variant; })}>Not a component</button>
                    </div>
                    <VariantFields frame={at.frame} doc={doc} onChange={(fn) => change((d) => { const f = d.frames.find((x) => x.id === at.frame.id); if (f) fn(f, d); })}
                      onAdd={() => { let made: string | null = null; change((d) => { made = addVariant(d, at.frame.id); }); if (made) setSelected([made]); }} />
                  </>
                ) : <button type="button" className="btn" onClick={() => setFrame((f) => { f.component = true; })}>Make into component</button>}
              </Section>
              <Section title="Export">
                <div className="design-export">
                  <div className="design-segment" role="radiogroup" aria-label="Export size">
                    {[1, 2, 3].map((x) => <button key={x} type="button" role="radio" aria-checked={exportScale === x} onClick={() => setExportScale(x)}>{x}×</button>)}
                  </div>
                  <FormatPick value={exportFormat} onChange={setExportFormat} />
                  <button type="button" className="btn" onClick={() => void exportPng(at.frame.id)}>Export {IMAGE_FORMATS.find((f) => f.id === exportFormat)!.label}</button>
                </div>
                {exported?.frame === at.frame.id && <p className="design-hint" role="status" data-bad={exported.bad || undefined}>{exported.text}</p>}
              </Section>
              <button type="button" className="btn danger" onClick={remove}>Delete frame</button>
            </>
          )}
          {one && at?.node && (
            <>
              <div className="design-panel-title">{at.node.type === 'instance' ? `Copy of ${componentOf(doc, at.node)?.name ?? 'a missing component'}` : at.node.shape ? (at.node.shape.inner !== undefined ? 'Star' : 'Polygon') : KIND[at.node.type]}</div>
              <AlignBar onAlign={line} />
              <label className="design-text" data-row><span>Name</span><input aria-label="Name" value={at.node.name} maxLength={80} onChange={(e) => setNode((n) => { n.name = e.target.value; })} /></label>
              <Section title="Position">
                <div className="design-grid">
                  <Field label="X" value={at.node.x} onChange={(v) => setNode((n) => { n.x = v; })} />
                  <Field label="Y" value={at.node.y} onChange={(v) => setNode((n) => { n.y = v; })} />
                  <Field label="W" value={at.node.w} min={1} onChange={(v) => setNode((n) => { n.w = v; })} />
                  <Field label="H" value={at.node.h} min={1} onChange={(v) => setNode((n) => { n.h = v; })} />
                  {(at.node.type === 'image' || (at.node.type === 'rect' && !at.node.corners)) && <Field label="Radius" value={at.node.radius} min={0} onChange={(v) => setNode((n) => { n.radius = v; })} />}
                  <Field label="Opacity" value={Math.round(at.node.opacity * 100)} min={0} onChange={(v) => setNode((n) => { n.opacity = Math.min(100, v) / 100; })} />
                  <Field label="Rotation" value={at.node.rotate ?? 0} onChange={(v) => setNode((n) => { const r = Math.round(((((v % 360) + 540) % 360) - 180) * 100) / 100; if (r) n.rotate = r; else delete n.rotate; })} />
                </div>
                {at.node.type === 'rect' && <CornerFields node={at.node} onCorners={(c) => setNode((n) => { if (c) { n.corners = c; n.radius = c[0]; } else { if (n.corners) n.radius = Math.max(...n.corners); delete n.corners; } })} />}
                {at.node.type === 'path' && at.node.shape && <ShapeFields shape={at.node.shape} onShape={(sh) => setNode((n) => { n.shape = sh; n.points = polyPoints(sh); })} />}
              </Section>
              {at.frame.component && <PropSection node={at.node} main={at.frame} onBind={(kind, name) => change((d) => { bindProp(d, at.frame.id, at.node!.id, kind, name); })} onRename={(from, to) => change((d) => renameProp(d, at.frame.id, from, to))} />}
              {at.node.type === 'instance' && <CopySection copy={at.node} main={componentOf(doc, at.node)} doc={doc} onVariant={(prop, value) => setNode((n) => { const from = componentOf(doc, n); if (!from) return; const to = pickVariant(variantsOf(doc, from), from, prop, value); if (to && to.id !== from.id) swapVariant(n, from, to); })} onOverride={(id, o) => setNode((n) => { const next = { ...(n.overrides ?? {}) }; if (o) next[id] = { ...next[id], ...o }; else delete next[id]; n.overrides = next; })} onProp={(name, value) => setNode((n) => { const next = { ...(n.props ?? {}) }; if (value === null) delete next[name]; else next[name] = value; if (Object.keys(next).length) n.props = next; else delete n.props; })} onReset={() => setNode((n) => { n.overrides = {}; delete n.props; })} onGo={() => goToComponent(at.node!.id)} onDetach={() => detachCopy(at.node!.id)} />}
              {at.node.type === 'text' && (
                <Section title="Text">
                  <RichTextFields key={`${pageKey(designs.page)}:${at.node.id}`} node={at.node} doc={doc} onText={(text) => setNode((n) => { n.text = text; })} onRuns={(runs) => setNode((n) => { if (runs.length) n.runs = runs; else delete n.runs; })} />
                  <div className="design-segment" role="radiogroup" aria-label="Text box">
                    {([['width', 'Auto width', 'The box is as wide as its longest line'], ['height', 'Auto height', 'The box keeps its width and grows down with its lines'], [undefined, 'Fixed', 'The box keeps the size you give it']] as const).map(([v, label, hint]) => (
                      <button key={label} type="button" role="radio" title={hint} aria-checked={at.node!.autoSize === v} onClick={() => setNode((n) => { if (v) n.autoSize = v; else delete n.autoSize; })}>{label}</button>
                    ))}
                  </div>
                  <TypeFields node={at.node} doc={doc} onType={(part) => setNode((n) => setType(n, doc, part))} onNode={setNode}
                    onStyle={(name) => setNode((n) => { if (name) n.textStyle = name; else { const t = typeOf(n, doc); delete n.textStyle; setType(n, doc, t); } })}
                    onNewStyle={() => { const t = typeOf(at.node!, doc); let k = (doc.textStyles?.length ?? 0) + 1; while (doc.textStyles?.some((x) => x.name === `Text ${k}`)) k++; const name = `Text ${k}`; change((d) => { d.textStyles = [...(d.textStyles ?? []), { name, ...t }]; const n = findNode(d, one)?.node; if (n) n.textStyle = name; }); }} />
                  <ColorField label="Color" value={at.node.color} doc={doc} onChange={(c) => setNode((n) => { n.color = c; })} />
                  {textContrast !== null && <p className="design-hint" data-bad={textContrast < 4.5 || undefined}>Contrast with the frame {textContrast}:1 · {textContrast >= 4.5 ? 'passes AA' : 'below AA (4.5:1)'}</p>}
                </Section>
              )}
              {at.node.type !== 'instance' && at.node.type !== 'image' && at.node.type !== 'line' && (at.node.type === 'text'
                ? <Section title="Fill"><ColorField label="Fill" bare value={at.node.fill} doc={doc} onChange={(c) => setNode((n) => { n.fill = c; })} /></Section>
                : <FillSection fill={at.node.fill} gradient={at.node.gradient} doc={doc} onFill={(c) => setNode((n) => { n.fill = c; })} onGradient={(g) => setNode((n) => { if (g) n.gradient = g; else delete n.gradient; })}
                    fills={at.node.fills ?? []} onFills={(list) => setNode((n) => { if (list.length) n.fills = list; else delete n.fills; })} />)}
              {at.node.type === 'image' && (
                <Section title="Picture">
                  {onAskMobius && <button type="button" className="btn" title="Mobius looks at the picture (a screenshot) and rebuilds it as layers you can change, over it" onClick={() => void rebuildPicture(at.node!.id)}>Rebuild as layers</button>}
                  <label className="design-text"><span>Fit</span>
                    <select aria-label="Fit" value={at.node.fit ?? 'cover'} onChange={(e) => setNode((n) => { if (e.target.value === 'cover') delete n.fit; else n.fit = e.target.value as Fit; })}>
                      {FITS.map((f) => <option key={f} value={f}>{({ cover: 'Fill, cropped', contain: 'Fit, all of it', stretch: 'Stretch' } as const)[f]}</option>)}
                    </select>
                  </label>
                </Section>
              )}
              {at.node.type === 'path' && (
                <Section title="Path">
                  <Checkbox label="Closed" checked={at.node.closed === true} onChange={(on) => setNode((n) => { if (on) n.closed = true; else delete n.closed; })} />
                  <button type="button" className="btn" aria-pressed={pointsOf === at.node.id} title="Move its points and handles (Enter)" onClick={() => setPointsOf(pointsOf === at.node!.id ? null : at.node!.id)}>{pointsOf === at.node.id ? 'Done' : 'Edit points'}</button>
                </Section>
              )}
              <EffectsSection item={at.node} doc={doc} onShadows={(list) => setNode((n) => setShadows(n, list))} onBlur={(b) => setNode((n) => { if (b > 0) n.blur = b; else delete n.blur; })}
                onBlend={(b) => setNode((n) => { if (b) n.blend = b; else delete n.blend; })}
                onBackdrop={at.node.type === 'rect' || at.node.type === 'ellipse' || at.node.type === 'path' ? (px) => setNode((n) => { if (px > 0) n.backdrop = px; else delete n.backdrop; }) : undefined} />
              <InspectSection doc={doc} frame={at.frame} node={at.node} onNotice={setNotice} />
              <Section title="Export">
                <div className="design-export">
                  <div className="design-segment" role="radiogroup" aria-label="Export size">
                    {[1, 2, 3].map((x) => <button key={x} type="button" role="radio" aria-checked={exportScale === x} onClick={() => setExportScale(x)}>{x}×</button>)}
                  </div>
                  <FormatPick value={exportFormat} onChange={setExportFormat} />
                  <button type="button" className="btn" onClick={() => void exportLayerPng(at.frame.id, at.node!.id)}>Export {IMAGE_FORMATS.find((f) => f.id === exportFormat)!.label}</button>
                </div>
                {exported?.frame === at.node.id && <p className="design-hint" role="status" data-bad={exported.bad || undefined}>{exported.text}</p>}
              </Section>
              {at.node.type !== 'text' && at.node.type !== 'instance' && <BorderSection item={at.node} doc={doc} onChange={(stroke, width) => setNode((n) => { n.stroke = stroke; n.strokeWidth = width; })}
                line={at.node.type === 'line' ? { ends: at.node.ends ?? 'none', dash: at.node.dash === true, onEnds: (ends) => setNode((n) => { if (ends === 'none') delete n.ends; else n.ends = ends; }), onDash: (dash) => setNode((n) => { if (dash) n.dash = true; else delete n.dash; }) } : undefined} />}
              {placedBy(at.frame, { node: at.node }) && <StretchSection stretch={at.node.stretch} onChange={(st) => setNode((n) => { if (st) n.stretch = st; else delete n.stretch; })}
                layer={{ node: at.node, onLimits: (l) => setNode((n) => { if (l) n.limits = l; else delete n.limits; }), onAbsolute: (on) => setNode((n) => { if (on) { n.absolute = true; delete n.stretch; } else delete n.absolute; }) }} />}
              {!at.frame.layout && !placedBy(at.frame, { node: at.node }) && (
                <Section title="Constraints">
                  <div className="design-row">
                    <label className="design-text"><span>Horizontal</span>
                      <select aria-label="Horizontal constraint" value={at.node.pin?.x ?? 'left'} onChange={(e) => setNode((n) => { const pin: Pin = { ...n.pin, x: e.target.value as PinX }; if (pin.x === 'left') delete pin.x; if (pin.x || pin.y) n.pin = pin; else delete n.pin; })}>
                        {([['left', 'Left'], ['right', 'Right'], ['both', 'Left and right'], ['center', 'Center'], ['scale', 'Scale']] as const).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </label>
                    <label className="design-text"><span>Vertical</span>
                      <select aria-label="Vertical constraint" value={at.node.pin?.y ?? 'top'} onChange={(e) => setNode((n) => { const pin: Pin = { ...n.pin, y: e.target.value as PinY }; if (pin.y === 'top') delete pin.y; if (pin.x || pin.y) n.pin = pin; else delete n.pin; })}>
                        {([['top', 'Top'], ['bottom', 'Bottom'], ['both', 'Top and bottom'], ['center', 'Center'], ['scale', 'Scale']] as const).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </label>
                  </div>
                </Section>
              )}
              {at.node.type !== 'line' && (
                <Section title="Prototype">
                  <label className="design-text"><span>On click</span>
                    <select aria-label="On click" value={at.node.href !== undefined || addressFor === at.node.id ? ADDRESS : at.node.link ?? ''} onChange={(e) => { if (e.target.value === ADDRESS) { setAddressFor(at.node!.id); return; } setAddressFor(null); setNode((n) => { delete n.href; if (e.target.value) n.link = e.target.value; else { delete n.link; delete n.transition; delete n.overlay; delete n.trigger; } if (n.link === 'back') delete n.overlay; }); }}>
                      <option value="">Nothing</option>
                      <option value="back">Go back</option>
                      {doc.frames.filter((f) => !f.component && f.id !== at.frame.id).map((f) => <option key={f.id} value={f.id}>Go to {f.name}</option>)}
                      <option value={ADDRESS}>Open a web or email address</option>
                    </select>
                  </label>
                  {(at.node.href !== undefined || addressFor === at.node.id) && <AddressField key={at.node.id} value={at.node.href ?? ''} onSet={(href) => { setAddressFor(null); setNode((n) => { if (href) { n.href = href; delete n.link; delete n.transition; delete n.overlay; delete n.trigger; } else delete n.href; }); }} />}
                  {at.node.link && (
                    <label className="design-text"><span>Starts</span>
                      <select aria-label="Starts" value={at.node.trigger ?? 'click'} onChange={(e) => setNode((n) => { if (e.target.value === 'hover') n.trigger = 'hover'; else delete n.trigger; })}>
                        <option value="click">On click</option><option value="hover">On hover</option>
                      </select>
                    </label>
                  )}
                  {at.node.link && at.node.link !== 'back' && (
                    <>
                      <label className="design-text"><span>Comes in</span>
                        <select aria-label="Comes in" value={at.node.transition ?? 'dissolve'} onChange={(e) => setNode((n) => { if (e.target.value === 'dissolve') delete n.transition; else n.transition = e.target.value as Transition; })}>
                          <option value="dissolve">Fade</option><option value="instant">At once</option><option value="slide">Slide from the right</option><option value="slide-up">Slide up</option><option value="smart">Smart animate</option>
                        </select>
                      </label>
                      <Checkbox label="Open over this frame" checked={at.node.overlay === true} onChange={(on) => setNode((n) => { if (on) n.overlay = true; else delete n.overlay; })} />
                    </>
                  )}
                </Section>
              )}
              <Section title="Arrange">
                <div className="design-align design-arrange" role="group" aria-label="Arrange">
                  {([['front', 'Bring to front (Ctrl+Alt+])', ICON.front], [1, 'Bring forward (Ctrl+])', ICON.forward], [-1, 'Send backward (Ctrl+[)', ICON.backward], ['back', 'Send to back (Ctrl+Alt+[)', ICON.back]] as const).map(([by, label, d]) => (
                    <button key={String(by)} type="button" aria-label={label.replace(/ \(.*/, '')} title={label} onClick={() => arrange(by)}><Icon d={d} /></button>
                  ))}
                </div>
              </Section>
              {at.node.type !== 'instance' && <button type="button" className="btn" title="Create component (Ctrl+Alt+K)" onClick={createComponent}>Create component</button>}
              <button type="button" className="btn danger" onClick={remove}>Delete layer</button>
            </>
          )}
    </div>
  )) }];

  /** A frame's layer list (or a group's), front-most first: layers alone, and each group with its layers and groups under it. */
  type LayerRowT = { kind: 'layer'; node: DesignNode } | { kind: 'group'; group: DesignGroup; nodes: DesignNode[]; rows: LayerRowT[] };
  const layerRows = (f: DesignFrame, gid?: string): LayerRowT[] => {
    const rows: LayerRowT[] = [];
    const seen = new Set<string>();
    for (const n of [...f.children].reverse()) {
      const chain = groupChain(f, n.group);
      const at = gid ? chain.indexOf(gid) : chain.length;
      if (at < 0) continue;
      if (at === 0) { rows.push({ kind: 'layer', node: n }); continue; }
      const top = chain[at - 1]!;
      if (seen.has(top)) continue;
      seen.add(top);
      rows.push({ kind: 'group', group: f.groups?.find((g) => g.id === top) ?? { id: top, name: 'Group' }, nodes: membersOf(f, top).reverse(), rows: layerRows(f, top) });
    }
    return rows;
  };
  const layerRow = (n: DesignNode) => (
    <li key={n.id} role="treeitem" aria-selected={isPicked(n.id)} data-drop={moving?.target === n.id ? moving.place : undefined}
                  draggable={renaming !== n.id} onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.name); setMoving({ id: n.id }); }} onDragEnd={() => setMoving(null)}
                  onDragOver={(e) => { if (!moving) return; e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); const place = e.clientY < r.top + r.height / 2 ? 'above' : 'below'; if (moving.target !== n.id || moving.place !== place) setMoving({ id: moving.id, target: n.id, place }); }}
                  onDrop={(e) => { e.preventDefault(); e.stopPropagation(); dropLayer(); }}>
                  {renaming === n.id ? <RenameField name={n.name} onDone={(name) => { setRenaming(null); if (name && name !== n.name) change((d) => { const x = findNode(d, n.id)?.node; if (x) x.name = name; }); }} /> : (
                    <div className="design-layer-row" aria-current={isPicked(n.id) || undefined} data-hidden={n.hidden || undefined}>
                      <button type="button" className="design-layer" aria-current={isPicked(n.id) || undefined} data-changed={changed.has(n.id) || undefined} onClick={(e) => pick(n.id, e.shiftKey)} onDoubleClick={() => setRenaming(n.id)} onContextMenu={(e) => openMenu(e, n.id)}>
                        <LayerMark node={n} doc={doc} pictures={pictures} /><span className="design-layer-name">{n.name}</span>
                      </button>
                      <button type="button" className="design-layer-flag" data-on={n.locked || undefined} aria-label={`${n.locked ? 'Unlock' : 'Lock'} ${n.name}`} title={n.locked ? 'Unlock (Ctrl+Shift+L)' : 'Lock (Ctrl+Shift+L)'} onClick={() => toggle('locked', [n.id])}><Icon d={n.locked ? ICON.locked : ICON.unlocked} /></button>
                      <button type="button" className="design-layer-flag" data-on={n.hidden || undefined} aria-label={`${n.hidden ? 'Show' : 'Hide'} ${n.name}`} title={n.hidden ? 'Show (Ctrl+Shift+H)' : 'Hide (Ctrl+Shift+H)'} onClick={() => toggle('hidden', [n.id])}><Icon d={n.hidden ? ICON.hidden : ICON.shown} /></button>
                    </div>
                  )}
                </li>
  );
  const rowOf = (f: DesignFrame, row: LayerRowT): ReactNode => row.kind === 'layer' ? layerRow(row.node) : (
                <li key={row.group.id} role="treeitem" aria-selected={row.nodes.every((n) => isPicked(n.id))} aria-expanded>
                  {renaming === row.group.id ? <RenameField name={row.group.name} onDone={(name) => { setRenaming(null); if (name && name !== row.group.name) change((d) => { const g = d.frames.find((x) => x.id === f.id)?.groups?.find((x) => x.id === row.group.id); if (g) g.name = name.slice(0, 80); }); }} /> : (
                    <button type="button" className="design-layer" data-group aria-current={row.nodes.every((n) => isPicked(n.id)) || undefined} onClick={(e) => { const ids = row.nodes.map((n) => n.id); setSelected(e.shiftKey ? [...new Set([...selected, ...ids])] : ids); }} onDoubleClick={() => setRenaming(row.group.id)} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setSelected(row.nodes.map((n) => n.id)); setMenu({ x: e.clientX, y: e.clientY }); }}>
                      <span className="design-layer-kind" aria-hidden="true"><Icon d={ICON[row.group.op ?? (row.group.mask ? 'mask' : row.group.layout ? (row.group.layout.dir === 'row' ? 'stackRow' : 'stackColumn') : 'group')]} /></span><span className="design-layer-name">{row.group.name}</span>
                    </button>
                  )}
                  <ul role="group" className="design-layer-members">{row.rows.map((r) => rowOf(f, r))}</ul>
                </li>
  );
  // Layers (left, under the list of designs): the frames and their layers as a tree, as Figma and Sketch keep them.
  const layersPanel: PanelSpec = { id: 'layers', name: 'Layers', dock: 'left', group: 'side', shown: true, render: () => (
    <nav className="design-layers" aria-label="Layers">
      <PagesList pages={pages} page={page} onPick={setPageId} onAdd={() => { let made = ''; change((d) => { made = addPage(d); }); setPageId(made); }}
        onRename={(id, name) => change((d) => { const p = pagesOf(d).find((x) => x.id === id); if (!p) return; d.pages = pagesOf(d).map((x) => (x.id === id ? { ...x, name: name.slice(0, 80) } : x)); })}
        onDelete={(id) => { change((d) => { deletePage(d, id); }); if (id === page) setPageId(null); }} />
      {shownFrames.length === 0 && (
        <div className="design-layers-empty">
          <p>No frames yet.</p>
          <button type="button" className="btn" title="New frame (F)" onClick={() => add('frame')}>New frame</button>
        </div>
      )}
      <ul role="tree" aria-label="Frames and layers" aria-multiselectable>
        {shownFrames.map((f) => (
          <li key={f.id} role="treeitem" aria-selected={isPicked(f.id)} aria-expanded={listOpen(f)} data-drop={moving?.target === f.id || undefined} onDragOver={(e) => { if (!moving) return; e.preventDefault(); if (moving.target !== f.id) setMoving({ id: moving.id, target: f.id, place: 'above' }); }} onDrop={(e) => { e.preventDefault(); dropLayer(); }}>
            {renaming === f.id ? <RenameField name={f.name} onDone={(name) => { setRenaming(null); if (name && name !== f.name) change((d) => { const x = d.frames.find((y) => y.id === f.id); if (x) x.name = name; }); }} /> : (
              <button type="button" className="design-layer" data-frame aria-current={isPicked(f.id) || undefined} data-changed={changed.has(f.id) || undefined} onClick={(e) => pick(f.id, e.shiftKey)} onDoubleClick={() => setRenaming(f.id)} onContextMenu={(e) => openMenu(e, f.id)}>
                <span className="design-layer-kind" aria-hidden="true" data-component={f.component || undefined}><Icon d={f.component ? ICON.component : ICON.frame} /></span><span className="design-layer-name">{f.name}</span>
                {shownFrames.length > CULL_FROM && <span role="button" tabIndex={-1} className="design-layer-twist" aria-label={`${listOpen(f) ? 'Hide' : 'Show'} the layers of ${f.name}`} data-open={listOpen(f) || undefined} onClick={(e) => { e.stopPropagation(); setFrameOpen((o) => ({ ...o, [f.id]: !listOpen(f) })); }}><Icon d="M8 6l4 4-4 4" /></span>}
              </button>
            )}
            {listOpen(f) && (
              <ul role="group">
                {layerRows(f).map((row) => rowOf(f, row))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  ) };
  // The frames picked (not layers in them): what Hand off exports.
  const pickedFrames = selected.filter((id) => doc.frames.some((f) => f.id === id));
  const oneFrame = one !== null && pickedFrames.includes(one);
  const noFrames = doc.frames.length === 0;
  const zoomTools = <>
    <button type="button" className="strip-btn design-tool" aria-label="Zoom out" title="Zoom out (Ctrl+−)" onClick={() => zoomTo(zoom * 0.8)}><Icon d="M5 10h10" /></button>
    <button type="button" className="design-zoom" aria-label="Zoom" title="Actual size (Shift+0)" onClick={() => zoomTo(1)}>{Math.round(zoom * 100)}%</button>
    <button type="button" className="strip-btn design-tool" aria-label="Zoom in" title="Zoom in (Ctrl+=)" onClick={() => zoomTo(zoom * 1.25)}><Icon d="M5 10h10M10 5v10" /></button>
    <button type="button" className="strip-btn design-tool" aria-label="Fit" title="Fit everything (Shift+1)" onClick={fit}><Icon d={ICON.fit} /></button>
  </>;
  return (
    <section className="design-page" aria-label="Design">
      <ToolbarUndoFrom canUndo={history.canUndo} canRedo={history.canRedo} />
      {newLook && <HereNow room={room} onGo={goToPerson} />}
      {newLook ? <DesignBar part={part} onPart={setPart} grouped={!!pickedGroup(doc)} view={[{ label: rulers ? 'Hide rulers' : 'Show rulers', keys: 'Shift+R', run: () => setRulers((r) => !r) }, { label: showGrids ? 'Hide layout grids' : 'Show layout grids', keys: 'Ctrl+Shift+4', run: () => setShowGrids((g) => !g) }, { label: 'Zoom to fit', keys: 'Shift+1', run: fit }, { label: 'Actual size', keys: 'Shift+0', run: () => zoomTo(1) }]}
        draw={[
          { label: 'Move', title: 'Move (V)', icon: <Icon d={ICON.move} />, pressed: tool === 'move', run: () => setTool('move') },
          { label: 'Frame', title: 'Frame (F): click to add one, or press F and drag on the canvas', icon: <Icon d={ICON.frame} />, pressed: tool === 'frame', run: () => add('frame') },
          { label: 'Pen', title: 'Pen (P): click to add points, drag for curves', icon: <Icon d={ICON.pen} />, pressed: tool === 'pen', disabled: noFrames, run: () => setTool('pen') },
          { label: 'Text', title: 'Text (T): click to add one, or press T and drag', icon: <Icon d={ICON.text} />, pressed: tool === 'text', disabled: noFrames, run: () => add('text') },
          { label: 'Image', title: 'Image (Ctrl+Shift+K): pick a picture, or paste or drop one on a frame', icon: <Icon d={ICON.image} />, disabled: noFrames, run: () => pickFile.current?.click() },
          { label: 'Comment', title: 'Comment (C): click where it should go', icon: <Icon d={ICON.comment} />, pressed: tool === 'comment', run: () => setTool(tool === 'comment' ? 'move' : 'comment') },
        ]}
        shapes={([['rect', 'Rectangle', 'R'], ['ellipse', 'Ellipse', 'O'], ['polygon', 'Polygon'], ['star', 'Star'], ['line', 'Line', 'L']] as const).map(([id, label, keys]) => ({ label, icon: <Icon d={ICON[id]} />, disabled: noFrames, checked: tool === id, ...(keys ? { keys } : {}), run: () => (id === 'polygon' || id === 'star' ? setTool(id) : add(id)) }))}
        act={{ group: { run: pickedGroup(doc) ? ungroupPicked : groupPicked, off: !pickedGroup(doc) && picked.length === 0 }, mask: { run: maskPicked, off: picked.length < 2 && !pickedGroup(doc) },
          component: { run: createComponent, off: !picked.some((x) => x.node.type !== 'instance') }, present: { run: present, off: !presentStart() },
          react: { run: () => { if (one) void asReact(one, 'copy'); }, off: !oneFrame }, code: { run: () => { if (one) void asReact(one, 'code'); }, off: !oneFrame || !onOpenInCode } }}
        arrange={[{ label: 'Bring to front', keys: 'Ctrl+Alt+]', disabled: picked.length === 0, run: () => arrange('front') }, { label: 'Send to back', keys: 'Ctrl+Alt+[', disabled: picked.length === 0, run: () => arrange('back') }]}
        site={{ width: siteWidth, onWidth: setSiteWidth, open: { run: () => void trySite(), off: !site.site?.pages.length || site.busy } }}
        versions={window.mobius.designs?.versions ? { run: () => setVersionsOpen((o) => !o), on: versionsOpen } : null}
        add={[{ label: 'Frame', keys: 'F', icon: <Icon d={ICON.frame} />, run: () => add('frame') }, { label: 'Page', icon: BAR_ICONS.snippet, run: () => { let made = ''; change((d) => { made = addPage(d); }); setPageId(made); } },
          { label: 'Picture…', keys: 'Ctrl+Shift+K', icon: <Icon d={ICON.image} />, disabled: noFrames, run: () => pickFile.current?.click() }, { label: 'React component…', separated: true, run: () => reactFile.current?.click() }]}
        name={[{ label: 'All designs', run: onAll }, { label: 'Find and replace…', keys: 'Ctrl+F', disabled: noFrames, run: () => setFindOpen(true) }, ...(window.mobius.designs?.versions ? [{ label: 'Version history', run: () => setVersionsOpen(true) }] : [])]}
        share={[{ label: 'Export frame as PNG', disabled: !oneFrame, run: () => { if (one) void exportPng(one, 'png'); } }, { label: 'Export frame as SVG', disabled: !oneFrame, run: () => { if (one) void exportAs('svg', [one]); } },
          { label: pickedFrames.length ? 'Export picked frames as PDF' : 'Export page as PDF', disabled: shownFrames.length === 0, run: () => void exportAs('pdf', pickedFrames.length ? pickedFrames : shownFrames.map((f) => f.id), pages.find((x) => x.id === page)?.name) },
          { label: 'Copy frame as React', separated: true, disabled: !oneFrame, run: () => { if (one) void asReact(one, 'copy'); } }]} /> : <>
      <DesignTabs />
      {/* Draw: the tools, how the picked layers sit, and the zoom. */}
      <ToolbarControls label="Designs">
        {barText('Designs', 'Show your designs, to open another one', aside.show)}
        <button type="button" className="strip-btn design-tool" aria-label="Find and replace" title="Find and replace text in every layer of this design" disabled={doc.frames.length === 0} onClick={() => setFindOpen(true)}><Icon d={ICON.find} /></button>
      </ToolbarControls>
      <ToolbarControls label="Tools">
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'move'} aria-label="Move" title="Move (V)" onClick={() => setTool('move')}><Icon d={ICON.move} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'frame'} aria-label="Frame" title="Frame (F): click to add one, or press F and drag on the canvas" onClick={() => add('frame')}><Icon d={ICON.frame} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'rect'} aria-label="Rectangle" title="Rectangle (R): click to add one, or press R and drag" disabled={doc.frames.length === 0} onClick={() => add('rect')}><Icon d={ICON.rect} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'ellipse'} aria-label="Ellipse" title="Ellipse (O): click to add one, or press O and drag" disabled={doc.frames.length === 0} onClick={() => add('ellipse')}><Icon d={ICON.ellipse} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'polygon'} aria-label="Polygon" title="Polygon: click or drag on a frame (Shift keeps it even); set its sides on the right" disabled={doc.frames.length === 0} onClick={() => setTool('polygon')}><Icon d={ICON.polygon} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'star'} aria-label="Star" title="Star: click or drag on a frame (Shift keeps it even); set its points on the right" disabled={doc.frames.length === 0} onClick={() => setTool('star')}><Icon d={ICON.star} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'line'} aria-label="Line" title="Line (L): click to add one, or press L and drag; Shift keeps it to 45°" disabled={doc.frames.length === 0} onClick={() => add('line')}><Icon d={ICON.line} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'pen'} aria-label="Pen" title="Pen (P): click to add points, drag for curves" disabled={doc.frames.length === 0} onClick={() => setTool('pen')}><Icon d={ICON.pen} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'text'} aria-label="Text" title="Text (T): click to add one, or press T and drag" disabled={doc.frames.length === 0} onClick={() => add('text')}><Icon d={ICON.text} /></button>
        <button type="button" className="strip-btn design-tool" aria-pressed={tool === 'comment'} aria-label="Comment" title="Comment (C): click where it should go" onClick={() => setTool(tool === 'comment' ? 'move' : 'comment')}><Icon d={ICON.comment} /></button>
        <button type="button" className="strip-btn design-tool" aria-label="Image" title="Image (Ctrl+Shift+K): pick a picture, or paste or drop one on a frame" disabled={doc.frames.length === 0} onClick={() => pickFile.current?.click()}><Icon d={ICON.image} /></button>
      </ToolbarControls>
      <ToolbarControls label="Arrange">
        {pickedGroup(doc)
          ? barText('Ungroup', 'Ungroup (Ctrl+Shift+G)', ungroupPicked)
          : barText('Group', 'Group the picked layers (Ctrl+G)', groupPicked, picked.length === 0)}
        {barText('Use as mask', 'The back layer clips the others (Ctrl+Alt+M)', maskPicked, picked.length < 2 && !pickedGroup(doc))}
        {barText('Bring to front', 'Bring to front (Ctrl+Alt+])', () => arrange('front'), picked.length === 0)}
        {barText('Send to back', 'Send to back (Ctrl+Alt+[)', () => arrange('back'), picked.length === 0)}
        {barText('Make component', 'The picked layers become a component (Ctrl+Alt+K)', createComponent, !picked.some((x) => x.node.type !== 'instance'))}
      </ToolbarControls>
      <ToolbarControls label="Zoom">
        {zoomTools}
      </ToolbarControls>
      {/* Prototype: play the design; a layer's link and transition are set in its panel. */}
      <ToolbarControls label="Play" tab="prototype">
        {barText('Present', 'Present (Ctrl+Alt+Enter): play the design, its links clickable', present, !presentStart())}
      </ToolbarControls>
      <ToolbarControls label="Links" tab="prototype">
        <span className="design-tab-note">{one && at?.node && at.node.type !== 'line' ? 'Set where this layer goes on click under Prototype, in the panel on the right.' : 'Pick a layer, then set where it goes on click in the panel on the right.'}</span>
      </ToolbarControls>
      {/* Hand off: export, code, and the design's versions. */}
      <ToolbarControls label="Export" tab="handoff">
        {barText('PNG', 'Export the picked frame as PNG', () => { if (one) void exportPng(one, 'png'); }, !oneFrame)}
        {barText('SVG', 'Export the picked frame as SVG', () => { if (one) void exportAs('svg', [one]); }, !oneFrame)}
        {barText('PDF', 'Export the picked frames, or the page, as PDF (a page each)', () => void exportAs('pdf', pickedFrames.length ? pickedFrames : shownFrames.map((f) => f.id), pages.find((x) => x.id === page)?.name), shownFrames.length === 0)}
      </ToolbarControls>
      <ToolbarControls label="Code" tab="handoff">
        {barText('Copy as React', 'Copy the picked frame as a React component', () => { if (one) void asReact(one, 'copy'); }, !oneFrame)}
        {barText('Open in Code', 'Open the picked frame as React in Code', () => { if (one) void asReact(one, 'code'); }, !oneFrame || !onOpenInCode)}
      </ToolbarControls>
      {window.mobius.designs?.versions && (
        <ToolbarControls label="Versions" tab="handoff">
          {barText('Version history', 'Version history: name this version, look back at earlier ones and restore one', () => setVersionsOpen((o) => !o), false, versionsOpen)}
        </ToolbarControls>
      )}
      </>}
      <input ref={reactFile} type="file" accept=".tsx,.jsx,.js,.ts" hidden aria-hidden="true" tabIndex={-1} data-testid="react-file" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void file.text().then((t) => importReact(t, file.name.replace(/\.[jt]sx?$/i, ''))); }} />
      <input ref={pickFile} type="file" accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml" multiple hidden aria-hidden="true" tabIndex={-1} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void placePictures(files); }} />
      <PanelLayout app="design" mode="edit" panels={[...aside.panels, layersPanel, assets, ...panels]}>
      <div className="design-body">
        {siteOn && <SiteStage state={site} width={siteWidth} onWidth={setSiteWidth} say={setNotice} />}
        {siteOn && notice && <span className="design-tool-hint" role="status" data-bad>{notice}</span>}
        {newLook && !siteOn && <div className="design-zoom-over" role="group" aria-label="Zoom">{zoomTools}</div>}
        <div
          className="design-view"
          hidden={siteOn}
          ref={view}
          role="application"
          aria-label="Canvas"
          tabIndex={0}
          data-tool={tool}
          data-panning={space || drag?.kind === 'pan' || undefined}
          onPointerDown={onCanvasDown} onPointerMove={(e) => { if (pen && !drag) setPen({ ...pen, hover: toWorld(e.clientX, e.clientY) }); measureAt(e); const p = toWorld(e.clientX, e.clientY); room?.move(p.x, p.y); }} onPointerLeave={() => { setMeasureTo(null); room?.move(); }}
          onContextMenu={(e) => { const p = toWorld(e.clientX, e.clientY); openMenu(e, frameAt(doc, p.x, p.y)?.id ?? null); }}
          onDragOver={(e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
          onDrop={(e) => { const files = [...e.dataTransfer.files]; if (files.length === 0) return; e.preventDefault(); void placePictures(files, toWorld(e.clientX, e.clientY)); }}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              const rect = e.currentTarget.getBoundingClientRect();
              const z = Math.max(0.05, Math.min(8, zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
              const cx = e.clientX - rect.left, cy = e.clientY - rect.top;
              setPan({ x: cx - ((cx - pan.x) * z) / zoom, y: cy - ((cy - pan.y) * z) / zoom });
              setZoom(Math.round(z * 100) / 100);
            } else setPan((p) => ({ x: p.x - (e.shiftKey ? e.deltaY : e.deltaX), y: p.y - (e.shiftKey ? 0 : e.deltaY) }));
          }}
        >
          {notice && tool === 'move' && <span className="design-tool-hint" role="status" data-bad>{notice}</span>}
          {tool === 'pen' && <span className="design-tool-hint" role="status">{pen ? 'Click to add points, drag for a curve · click the first point to close · Enter to finish' : 'Click on a frame to start a path, drag for a curve'}</span>}
          {tool === 'comment' && !commentDraft && <span className="design-tool-hint" role="status">Click where the comment should go · Esc to stop</span>}
          {tool !== 'move' && tool !== 'pen' && tool !== 'comment' && <span className="design-tool-hint" role="status">Drag on {tool === 'frame' ? 'the canvas' : 'a frame'} to draw {TOOL_NAME[tool]} · Esc to stop</span>}
          <div className="design-world" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, ['--z' as string]: zoom }}>
            {shownFrames.map((f) => {
              const p = live(f);
              // Far outside the view (half a view's margin all round), a frame is drawn without its layers, unless something in it is being worked on.
              const away = viewSize.w > 0 && shownFrames.length > CULL_FROM && !isPicked(f.id) && at?.frame.id !== f.id && !(editing && f.children.some((c) => c.id === editing)) && !changed.has(f.id)
                && (p.x + p.w < (-pan.x - viewSize.w / 2) / zoom || p.y + p.h < (-pan.y - viewSize.h / 2) / zoom || p.x > (-pan.x + viewSize.w * 1.5) / zoom || p.y > (-pan.y + viewSize.h * 1.5) / zoom);
              // Seen from far out on a big page, a frame is one picture of itself until something in it is picked or it is zoomed into.
              const far = !away && zoom < THUMB_BELOW && shownFrames.length > CULL_FROM && !isPicked(f.id) && at?.frame.id !== f.id && !(editing && f.children.some((c) => c.id === editing)) && !changed.has(f.id);
              // Its colour styles as its mode shows them.
              const fd = inMode(doc, f.mode);
              const inThis = one !== null && at?.frame.id === f.id;
              return (
                <div key={f.id} className="design-frame" data-selected={isPicked(f.id) || undefined} data-proposed={changed.has(f.id) || undefined} aria-label={`Frame ${f.name}`} style={{ left: p.x, top: p.y, width: p.w, height: p.h, background: f.gradient ? gradientCss(f.gradient, fd.styles) : resolveColor(f.fill, fd.styles), borderRadius: f.radius, ...effectCss(f, fd) }}>
                  {takes.length > 1 && takes.includes(f.id) && (
                    <div className="design-take" role="group" aria-label={`Take ${f.name}`} style={{ top: `calc(100% + ${8 / zoom}px)`, transform: `scale(${1 / zoom})` }} onPointerDown={(e) => e.stopPropagation()}>
                      <button type="button" className="review-btn" data-kind="keep" onClick={() => keepTake(f.id)}>Keep this one</button>
                      <button type="button" className="review-btn" onClick={() => dropTake(f.id)}>Discard</button>
                    </div>
                  )}
                  <span className="design-frame-name" style={{ fontSize: 12 / zoom, top: -18 / zoom, maxWidth: p.w, ...(p.w * zoom < 24 ? { visibility: 'hidden' as const } : {}) }} onPointerDown={(e) => startMove(e, f.id, null)} onDoubleClick={() => setRenaming(f.id)} onContextMenu={(e) => openMenu(e, f.id)}>{f.name}</span>
                  <div className="design-clip" style={{ borderRadius: f.radius }} data-away={away || undefined}>
                    {far && !away && <img className="design-thumb" src={thumbOf(f)} alt="" draggable={false} />}
                    {(away || far ? [] : f.children).filter((n) => !n.hidden).map((n) => {
                      const bool = n.group ? f.groups?.find((g) => g.id === n.group && g.op) : undefined;
                      const inBool = !!bool && outlined(n.type);
                      return [
                      inBool && f.children.find((c) => c.group === bool.id && !c.hidden && outlined(c.type)) === n && <BoolShape key={`bool-${bool.id}`} frame={{ ...f, children: f.children.map((c) => ({ ...c, ...live(c) })) }} group={bool.id} op={bool.op!} doc={fd} clip={maskClip(f, { ...n, x: 0, y: 0, w: f.w, h: f.h, rotate: 0 }, (m) => ({ ...m, ...live(m) }))} />,
                      <div key={n.id} className="design-node" data-type={n.type} data-in-bool={inBool || undefined} data-mask={isMask(f, n) || undefined} data-locked={n.locked || undefined} data-selected={isPicked(n.id) || undefined} data-proposed={changed.has(n.id) || undefined} data-editing={editing === n.id || undefined} aria-label={`${KIND[n.type]} ${n.name}`} style={{ ...(inBool || isMask(f, n) ? { ...nodeStyle(n, fd), background: undefined, backgroundImage: undefined, boxShadow: undefined, filter: undefined, outline: undefined } : nodeStyle(n, fd)), ...maskClip(f, { ...n, ...live(n) }, (m) => ({ ...m, ...live(m) })) }} onPointerDown={(e) => startMove(e, n.id, f.id)} onContextMenu={(e) => openMenu(e, n.id)} onDoubleClick={() => { if (n.type === 'text' && editing !== n.id) setEditing(n.id); if (n.type === 'path') { setSelected([n.id]); setPointsOf(n.id); } }}>
                        {n.type === 'text' && editing !== n.id ? <TextBody node={n} doc={fd} /> : null}
                        {n.type === 'instance' && <CopyView copy={n} main={componentOf(doc, n)} styleOf={(x) => nodeStyle(x, fd)} doc={fd} pictures={pictures} />}
                        {(n.type === 'image' || n.type === 'line') && <NodeArt node={{ ...n, ...live(n) }} doc={fd} pictures={pictures} hit={12 / zoom} />}
                        {n.type === 'path' && !inBool && !isMask(f, n) && <PathArt node={{ ...n, ...live(n) }} doc={fd} />}
                      </div>,
                      ];
                    })}
                    {editingNode?.node && editingNode.frame.id === f.id && (
                      <TextOnCanvas key={editingNode.node.id} node={editingNode.node} style={nodeStyle(editingNode.node)} onDone={(text) => { const id = editing; setEditing(null); if (text !== null && id) change((d) => { const n = findNode(d, id)?.node; if (n) n.text = text; }); }} />
                    )}
                  </div>
                  {f.strokeWidth > 0 && f.stroke !== 'transparent' && <div className="design-frame-stroke" aria-hidden="true" style={{ borderRadius: f.radius, ...strokeStyle(f, fd) }} />}
                  {showGrids && f.grids?.length ? (
                    <div className="design-grids" aria-hidden="true" style={{ borderRadius: f.radius }}>
                      {f.grids.map((g, gi) => g.type === 'grid'
                        ? <div key={gi} className="design-grid-squares" style={{ backgroundSize: `${g.size}px ${g.size}px` }} />
                        : gridBoxes(g, f.w, f.h).map((b, bi) => <div key={`${gi}-${bi}`} className="design-grid-band" style={{ left: b.x, top: b.y, width: b.w, height: b.h }} />))}
                    </div>
                  ) : null}
                  {f.guides?.map((g, gi) => (drag?.kind === 'guide' && drag.frame === f.id && drag.index === gi ? null : (
                    <span key={gi} className="design-ruler-guide" data-axis={g.axis} role="separator" aria-orientation={g.axis === 'x' ? 'vertical' : 'horizontal'} aria-label={`Guide at ${g.at}`} style={g.axis === 'x' ? { left: g.at } : { top: g.at }}
                      onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); const p = toWorld(e.clientX, e.clientY); setDrag({ kind: 'guide', axis: g.axis, frame: f.id, index: gi, x: Math.round(p.x), y: Math.round(p.y) }); }} />
                  )))}
                  {measureTo?.frame === f.id && inThis && at?.node && distances(at.node, measureTo.box).map((m, mi) => (
                    <span key={mi} className="design-measure" data-axis={m.axis} style={m.axis === 'x' ? { left: m.from, top: m.at, width: m.to - m.from } : { top: m.from, left: m.at, height: m.to - m.from }}>
                      <span className="design-measure-label" style={{ fontSize: 11 / zoom }}>{Math.round(m.to - m.from)}</span>
                    </span>
                  ))}
                  {drag?.kind === 'move' && drag.frame === f.id && drag.guides.map((g, i) => <span key={i} className="design-guide" data-axis={g.axis} style={g.axis === 'x' ? { left: g.at, top: g.from, height: g.to - g.from } : { top: g.at, left: g.from, width: g.to - g.from }} />)}
                  {selected.filter((id) => f.children.some((c) => c.id === id)).length > 1 && f.children.filter((c) => isPicked(c.id)).map((c) => <div key={c.id} className="design-handles" data-many style={handleBox(c, true)} />)}
                  {pointsOf && inThis && at?.node?.id === pointsOf && at.node.type === 'path' && (() => {
                    const n = at.node;
                    const pts = drag?.kind === 'point' && drag.id === n.id ? movePathPoint(placedPoints(n), drag.i, drag.part, ...unturn(n.rotate, drag.dx, drag.dy)) : placedPoints(n);
                    const grab = (e: ReactPointerEvent, i: number, part: 0 | 1 | 2) => { if (e.button !== 0) return; e.stopPropagation(); setDrag({ kind: 'point', id: n.id, i, part, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0 }); };
                    return (
                      <svg className="design-line design-points" role="group" aria-label="Path points" width={1} height={1} onPointerDown={(e) => e.stopPropagation()}>
                        <g transform={n.rotate ? `rotate(${n.rotate} ${n.x + n.w / 2} ${n.y + n.h / 2})` : undefined}>
                        <path d={segsD(pointSegs(pts, !!n.closed))} strokeWidth={1 / zoom} />
                        {pts.map((q, i) => (
                          <g key={i}>
                            {q.length === 6 && <>
                              <line x1={q[2]} y1={q[3]} x2={q[4]} y2={q[5]} strokeWidth={1 / zoom} />
                              <circle data-handle aria-label={`Point ${i + 1} in handle`} cx={q[2]} cy={q[3]} r={3 / zoom} strokeWidth={1 / zoom} onPointerDown={(e) => grab(e, i, 1)} />
                              <circle data-handle aria-label={`Point ${i + 1} out handle`} cx={q[4]} cy={q[5]} r={3 / zoom} strokeWidth={1 / zoom} onPointerDown={(e) => grab(e, i, 2)} />
                            </>}
                            <rect aria-label={`Point ${i + 1}`} x={q[0] - 4 / zoom} y={q[1] - 4 / zoom} width={8 / zoom} height={8 / zoom} strokeWidth={1 / zoom} onPointerDown={(e) => grab(e, i, 0)} />
                          </g>
                        ))}
                        </g>
                      </svg>
                    );
                  })()}
                  {((inThis && at?.node) || one === f.id) && (() => {
                    const t = at!.node ?? at!.frame;
                    const q = live(t);
                    return (
                      <div className="design-handles" style={handleBox(t, at!.node !== null)}>
                        {pointsOf !== t.id && HANDLES.filter((h) => handleShown(h, q.w * zoom, q.h * zoom)).map((h) => <span key={h} className="design-handle" data-handle={h} onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); setDrag({ kind: 'resize', id: t.id, handle: h, startX: e.clientX, startY: e.clientY, dx: 0, dy: 0, keep: e.shiftKey }); }} aria-hidden="true" />)}
                        {drag && (drag.kind === 'move' || drag.kind === 'resize') && <span className="design-size">{drag.kind === 'move' ? `${q.x}, ${q.y}` : `${q.w} × ${q.h}`}</span>}
                      </div>
                    );
                  })()}
                </div>
              );
            })}
            {drag?.kind === 'guide' && <span className="design-ruler-guide" data-axis={drag.axis} data-draft style={drag.axis === 'x' ? { left: drag.x, top: -100000, height: 200000 } : { top: drag.y, left: -100000, width: 200000 }} />}
            {drag?.kind === 'move' && drag.frame === null && drag.guides.map((g, i) => <span key={i} className="design-guide" data-axis={g.axis} style={g.axis === 'x' ? { left: g.at, top: g.from, height: g.to - g.from } : { top: g.at, left: g.from, width: g.to - g.from }} />)}
            {pickBox && !(drag?.kind === 'draw' && drag.tool === 'line') && <div className="design-pick" data-draw={drag?.kind === 'draw' ? drag.tool : undefined} style={{ left: pickBox.x, top: pickBox.y, width: pickBox.w, height: pickBox.h }} />}
            {at?.node?.link && at.node.link !== 'back' && (() => {
              const to = shownFrames.find((f) => f.id === at.node!.link);
              if (!to) return null;
              const n = at.node, x0 = at.frame.x + n.x + n.w, y0 = at.frame.y + n.y + n.h / 2, x1 = to.x, y1 = to.y + Math.min(to.h / 2, 120);
              const bend = Math.max(40, Math.abs(x1 - x0) / 2);
              return (
                <svg className="design-line design-link" aria-hidden="true" width={1} height={1}>
                  <path d={`M${x0} ${y0}C${x0 + bend} ${y0} ${x1 - bend} ${y1} ${x1} ${y1}`} strokeWidth={1.5 / zoom} />
                  <circle cx={x0} cy={y0} r={3 / zoom} />
                  <path className="design-link-head" d={`M${x1} ${y1}l${-8 / zoom} ${-4 / zoom}v${8 / zoom}z`} />
                </svg>
              );
            })()}
            {pen && (() => {
              const pts: PathPoint[] = pen.hover && !drag ? [...pen.points, [pen.hover.x, pen.hover.y]] : pen.points;
              return (
                <svg className="design-line design-pen" aria-hidden="true" width={1} height={1}>
                  <path d={segsD(pointSegs(pts, false))} strokeWidth={1.5 / zoom} />
                  {pen.points.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r={(i === 0 && pen.points.length > 2 ? 5 : 3.5) / zoom} strokeWidth={1.5 / zoom} />)}
                </svg>
              );
            })()}
            {drag?.kind === 'draw' && drag.tool === 'line' && (() => { const l = lineFrom(drag.x0, drag.y0, drag.x1, drag.y1, drag.snap); const e = lineEnds(l); return <svg className="design-line design-line-draft" aria-hidden="true" style={{ left: l.x, top: l.y }} width={Math.max(1, l.w)} height={Math.max(1, l.h)}><line x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} strokeWidth={2} /></svg>; })()}
            <PeopleOnCanvas room={room} zoom={zoom} on={page} boxOf={boxOf} />
          </div>
          <CommentPins doc={doc} pan={pan} zoom={zoom} resolved={showResolved} open={commentOpen} draft={commentDraft} onOpen={setCommentOpen}
            onPost={(text) => { const d0 = commentDraft; if (!d0) return; change((d) => { const id = freshCommentId(d); (d.comments ??= []).push({ id, ...d0, text, at: new Date().toISOString() }); }); setCommentDraft(null); setTool('move'); }}
            onCancelDraft={() => setCommentDraft(null)}
            onEdit={(id, text) => change((d) => { const c = d.comments?.find((x) => x.id === id); if (c) c.text = text; })}
            onResolve={(id, done) => { change((d) => { const c = d.comments?.find((x) => x.id === id); if (c) { if (done) c.done = true; else delete c.done; } }); if (done && !showResolved) setCommentOpen(null); }}
            onDelete={(id) => { change((d) => { d.comments = (d.comments ?? []).filter((x) => x.id !== id); if (!d.comments.length) delete d.comments; }); setCommentOpen(null); }} />
          {rulers && <Rulers pan={pan} zoom={zoom} onGuide={(axis, e) => { e.stopPropagation(); const p = toWorld(e.clientX, e.clientY); setDrag({ kind: 'guide', axis, frame: null, index: null, x: Math.round(p.x), y: Math.round(p.y) }); }} />}
          {showReview && (
            <div className="design-review" role="group" aria-label="Mobius's change" onPointerDown={(e) => e.stopPropagation()}>
              <span className="review-dot" aria-hidden="true" />
              <span>{changed.size === 1 ? 'Mobius changed one layer here, dashed.' : `Mobius changed ${changed.size} layers here, dashed.`}{review && <WhyThis conversation={review.conversation} />}</span>
              <ReviewActions onKeep={keep} onDiscard={discard} />
            </div>
          )}
        </div>
      </div>
      </PanelLayout>
      {versionsOpen && designs.page && (
        <DesignHistory path={designs.page.path} doc={doc} pictures={pictures} flush={designs.flush}
          onRestore={(content) => { history.record(designs.text, content); designs.edit(content); setSelected([]); setVersionsOpen(false); setNotice('Restored that version. Undo puts the design back as it was.'); }}
          onClose={() => setVersionsOpen(false)} />
      )}
      {findOpen && (
        <FindReplaceDialog description="Text in every layer of this design, on every page, and in copies of components."
          search={(find, matchCase) => findText(doc, find, matchCase).map((f) => { const fr = doc.frames.find((x) => x.id === f.frame); return { key: `${f.frame}/${f.layer}/${f.override ?? ''}`, label: fr?.children.find((n) => n.id === f.layer)?.name ?? '', where: fr?.name, count: f.count }; })}
          onReplace={(find, repl, matchCase) => { let done = { count: 0, layers: 0 }; change((d) => { done = replaceAllText(d, find, repl, matchCase); }); setNotice(`Replaced ${done.count} in ${done.layers} ${done.layers === 1 ? 'layer' : 'layers'}. Undo puts them back.`); setFindOpen(false); }}
          onShow={(key) => { const [frame, layer] = key.split('/') as [string, string]; const f = doc.frames.find((x) => x.id === frame); if (f && pageOf(doc, f) !== page) { shownPage.current = pageOf(doc, f); setPageId(pageOf(doc, f)); } setSelected([layer]); if (f) showBox(f, 2); setFindOpen(false); }}
          onClose={() => setFindOpen(false)} />
      )}
      {presenting && <Present doc={doc} start={presenting} order={shownFrames.filter((f) => !f.component).map((f) => f.id)} pictures={pictures} onClose={() => setPresenting(null)} />}
      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} label={one && at ? (at.node?.name ?? at.frame.name) : selected.length ? `${selected.length} selected` : 'Canvas'} items={menuItems()} onClose={() => setMenu(null)} />, document.body)}
    </section>
  );
}

/** Rulers along the canvas's top and left, in canvas px at the zoom; dragging from one makes a guide (top: across, left: down). */
function Rulers({ pan, zoom, onGuide }: { pan: { x: number; y: number }; zoom: number; onGuide: (axis: 'x' | 'y', e: ReactPointerEvent) => void }) {
  const step = rulerStep(zoom);
  const marks = (offset: number, length: number) => {
    const out: number[] = [];
    for (let v = Math.ceil(-offset / zoom / step) * step; v * zoom + offset < length && out.length < 200; v += step) out.push(v);
    return out;
  };
  const span = 4000;
  return (
    <>
      <div className="design-ruler" data-axis="x" role="presentation" title="Drag down onto a frame for a guide" onPointerDown={(e) => { if (e.button === 0) onGuide('y', e); }}>
        {marks(pan.x, span).map((v) => <span key={v} style={{ left: pan.x + v * zoom }}>{v}</span>)}
      </div>
      <div className="design-ruler" data-axis="y" role="presentation" title="Drag across onto a frame for a guide" onPointerDown={(e) => { if (e.button === 0) onGuide('x', e); }}>
        {marks(pan.y, span).map((v) => <span key={v} style={{ top: pan.y + v * zoom }}>{v}</span>)}
      </div>
    </>
  );
}

/**
 * What an image or a line draws inside its layer: the picture filling the box and cropped to it, or the line from
 * corner to corner with its arrowheads. A line also has a wider, unseen stroke to pick it by (`hit`, on the canvas).
 */
function NodeArt({ node, doc, pictures, hit }: { node: DesignNode; doc: DesignDoc; pictures: Readonly<Record<string, string>>; hit?: number }) {
  const marker = useId().replace(/:/g, '');
  if (node.type === 'image') {
    const url = node.src ? pictures[node.src] : undefined;
    return url ? <img className="design-image" src={url} alt="" draggable={false} style={node.fit === 'contain' || node.fit === 'stretch' ? { objectFit: node.fit === 'stretch' ? 'fill' : 'contain' } : undefined} /> : <span className="design-image-missing" aria-hidden="true"><Icon d={ICON.image} /></span>;
  }
  const { x1, y1, x2, y2 } = lineEnds(node);
  const colour = resolveColor(node.stroke, doc.styles);
  const width = Math.max(0, node.strokeWidth);
  const ends = node.ends ?? 'none';
  return (
    <svg className="design-line" aria-hidden="true" width={Math.max(1, node.w)} height={Math.max(1, node.h)}>
      {ends !== 'none' && (
        <defs>
          <marker id={`arrow${marker}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
            <path d="M0 1 9 5 0 9z" fill={colour} />
          </marker>
        </defs>
      )}
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={colour} strokeWidth={width} strokeLinecap={ends === 'none' ? 'round' : 'butt'} strokeDasharray={node.dash ? `${width * 3} ${width * 2}` : undefined}
        markerEnd={ends !== 'none' ? `url(#arrow${marker})` : undefined} markerStart={ends === 'both' ? `url(#arrow${marker})` : undefined} />
      {hit !== undefined && <line className="design-line-hit" x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={Math.max(hit, width + hit / 2)} />}
    </svg>
  );
}

/** A gradient for an SVG fill, running across the box at its angle as CSS draws it. */
function SvgGradient({ id, g, box, doc }: { id: string; g: Gradient; box: { x: number; y: number; w: number; h: number }; doc: DesignDoc }) {
  const stops = gradientStops(g).map((s, i) => <stop key={i} offset={s.at} stopColor={resolveColor(s.color, doc.styles)} />);
  if (g.radial) {
    const c = gradientCircle(g, box.w, box.h);
    return <radialGradient id={id} gradientUnits="userSpaceOnUse" cx={box.x + c.x} cy={box.y + c.y} r={c.r}>{stops}</radialGradient>;
  }
  const l = gradientLine(g.angle, box.w, box.h);
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={box.x + l.x0} y1={box.y + l.y0} x2={box.x + l.x1} y2={box.y + l.y1}>
      {stops}
    </linearGradient>
  );
}

/**
 * A border inside a boolean group's edge: its shape worn away by the border's width, and what was worn away drawn in
 * the border's colour, so only the outline the group makes has one (not the edges of its layers inside it).
 */
function BorderFilter({ id, width, color, w, h }: { id: string; width: number; color: string; w: number; h: number }) {
  return (
    <filter id={id} filterUnits="userSpaceOnUse" x={0} y={0} width={w} height={h}>
      <feMorphology in="SourceAlpha" operator="erode" radius={width} result="inner" />
      <feComposite in="SourceAlpha" in2="inner" operator="out" result="ring" />
      <feFlood floodColor={color} />
      <feComposite in2="ring" operator="in" />
    </filter>
  );
}

/** A path layer: filled when closed, and stroked along its line. */
function PathArt({ node, doc }: { node: DesignNode; doc: DesignDoc }) {
  const id = `grad${useId().replace(/:/g, '')}`;
  const fill = node.gradient ? `url(#${id})` : node.fill === 'transparent' ? 'none' : resolveColor(node.fill, doc.styles);
  return (
    <svg className="design-line" aria-hidden="true" width={Math.max(1, node.w)} height={Math.max(1, node.h)}>
      {node.gradient && <defs><SvgGradient id={id} g={node.gradient} box={{ x: 0, y: 0, w: node.w, h: node.h }} doc={doc} /></defs>}
      {node.fills?.map((p, i) => 'gradient' in p && <defs key={i}><SvgGradient id={`${id}-${i}`} g={p.gradient} box={{ x: 0, y: 0, w: node.w, h: node.h }} doc={doc} /></defs>)}
      <path d={segsD(shapeSegs(node))} fill={fill} stroke={node.fills?.length || node.strokeWidth <= 0 ? 'none' : resolveColor(node.stroke, doc.styles)} strokeWidth={node.strokeWidth} strokeLinejoin="round" strokeLinecap="round" />
      {node.fills?.map((p, i) => <path key={i} d={segsD(shapeSegs(node))} fill={'gradient' in p ? `url(#${id}-${i})` : resolveColor(p.color, doc.styles)} stroke="none" />)}
      {!!node.fills?.length && node.strokeWidth > 0 && <path d={segsD(shapeSegs(node))} fill="none" stroke={resolveColor(node.stroke, doc.styles)} strokeWidth={node.strokeWidth} strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  );
}

/**
 * A boolean group, drawn as one shape in its back-most layer's fill and effects: together (union), the others taken
 * away from it (subtract), only where all overlap (intersect), or where an odd number do (exclude).
 */
function BoolShape({ frame, group, op, doc, clip }: { frame: DesignFrame; group: string; op: BoolOp; doc: DesignDoc; clip?: CSSProperties }) {
  const id = useId().replace(/:/g, '');
  const nodes = frame.children.filter((c) => c.group === group && !c.hidden && outlined(c.type));
  const base = nodes[0];
  if (!base) return null;
  const ds = nodes.map((n) => segsD(placedSegs(n)));
  const box = boundsOf(nodes);
  const edge = base.strokeWidth > 0 && base.stroke !== 'transparent';
  const fill = base.gradient ? `url(#g${id})` : resolveColor(base.fill, doc.styles);
  const [first, ...rest] = ds;
  let body: ReactNode;
  if (op === 'union') body = <g fill={fill}>{ds.map((d, i) => <path key={i} d={d} />)}</g>;
  else if (op === 'exclude') body = <path d={ds.join('')} fill={fill} fillRule="evenodd" />;
  else if (op === 'subtract') body = <path d={first} fill={fill} mask={`url(#m${id})`} />;
  else body = rest.reduce<ReactNode>((inner, _d, i) => <g clipPath={`url(#c${id}-${i})`}>{inner}</g>, <path d={first} fill={fill} />);
  return (
    <svg className="design-line design-bool" aria-hidden="true" width={Math.max(1, frame.w)} height={Math.max(1, frame.h)} style={{ stroke: 'none', opacity: base.opacity, ...effectCss({ type: 'path', shadow: base.shadow, blur: base.blur }, doc), ...clip }}>
      <defs>
        {base.gradient && <SvgGradient id={`g${id}`} g={base.gradient} box={box} doc={doc} />}
        {op === 'subtract' && <mask id={`m${id}`} maskUnits="userSpaceOnUse" x={box.x - 1} y={box.y - 1} width={box.w + 2} height={box.h + 2}><path d={first} fill="white" />{rest.map((d, i) => <path key={i} d={d} fill="black" />)}</mask>}
        {op === 'intersect' && rest.map((d, i) => <clipPath key={i} id={`c${id}-${i}`}><path d={d} /></clipPath>)}
        {edge && <BorderFilter id={`b${id}`} width={base.strokeWidth} color={resolveColor(base.stroke, doc.styles)} w={frame.w} h={frame.h} />}
      </defs>
      {body}
      {edge && <g filter={`url(#b${id})`}>{body}</g>}
    </svg>
  );
}

/** A border drawn inside the edge, as Figma's inside stroke: an outline pulled in by its own width, so it follows the corners. */
function strokeStyle(t: { stroke: string; strokeWidth: number }, doc: DesignDoc): CSSProperties {
  if (t.strokeWidth <= 0 || t.stroke === 'transparent') return {};
  return { outline: `${t.strokeWidth}px solid ${resolveColor(t.stroke, doc.styles)}`, outlineOffset: -t.strokeWidth };
}

/** Border: none until it is added; then its colour and width, and a way to take it off again. */
function BorderSection({ item, doc, onChange, line }: { item: { stroke: string; strokeWidth: number }; doc: DesignDoc; onChange: (stroke: string, width: number) => void; /** A line's stroke: always there, with its ends and dashes. */ line?: { ends: LineEnds; dash: boolean; onEnds: (ends: LineEnds) => void; onDash: (dash: boolean) => void } }) {
  const on = line !== undefined || (item.strokeWidth > 0 && item.stroke !== 'transparent');
  return (
    <section className="design-section" aria-label={line ? 'Stroke' : 'Border'}>
      <div className="design-section-head">
        <div className="design-section-title">{line ? 'Stroke' : 'Border'}</div>
        {!line && <button type="button" className="design-section-add" aria-label={on ? 'Remove border' : 'Add border'} title={on ? 'Remove border' : 'Add border'} onClick={() => (on ? onChange('transparent', 0) : onChange('#1d1d1f', 1))}><Icon d={on ? 'M5 10h10' : 'M5 10h10M10 5v10'} /></button>}
      </div>
      {on && (
        <div className="design-border">
          <ColorField label={line ? 'Stroke' : 'Border'} bare value={item.stroke} doc={doc} onChange={(c) => onChange(c, item.strokeWidth)} />
          <Field label="Width" value={item.strokeWidth} min={line ? 1 : 0} onChange={(v) => onChange(v > 0 || line ? item.stroke : 'transparent', line ? Math.max(1, v) : v)} />
        </div>
      )}
      {line && (
        <div className="design-line-options">
          <div className="design-segment" role="radiogroup" aria-label="Ends">
            {([['none', 'No arrows', 'M3 10h14'], ['end', 'Arrow at the end', 'M3 10h13M12 6l4 4-4 4'], ['both', 'Arrows at both ends', 'M4 10h12M8 6l-4 4 4 4M12 6l4 4-4 4']] as const).map(([value, label, d]) => (
              <button key={value} type="button" role="radio" aria-checked={line.ends === value} aria-label={label} title={label} onClick={() => line.onEnds(value)}><Icon d={d} /></button>
            ))}
          </div>
          <div className="design-segment" role="radiogroup" aria-label="Style">
            <button type="button" role="radio" aria-checked={!line.dash} aria-label="Solid" title="Solid" onClick={() => line.onDash(false)}><Icon d="M3 10h14" /></button>
            <button type="button" role="radio" aria-checked={line.dash} aria-label="Dashed" title="Dashed" onClick={() => line.onDash(true)}><Icon d="M3 10h3M8.5 10h3M14 10h3" /></button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * A copy of a component on the canvas: the component's layers as they are now, scaled to the copy's box, with the
 * copy's own text and colours. A copy whose component was removed says so.
 */
function CopyView({ copy, main, styleOf, doc, pictures, depth = 0 }: { copy: DesignNode; main: DesignFrame | null; styleOf: (n: DesignNode) => CSSProperties; doc: DesignDoc; pictures: Readonly<Record<string, string>>; depth?: number }) {
  if (!main) return <span className="design-copy-missing">Missing component</span>;
  if (depth > 4) return null;
  return (
    <div className="design-copy" aria-hidden="true" style={{ width: main.w, height: main.h, transform: `scale(${copy.w / (main.w || 1)}, ${copy.h / (main.h || 1)})`, background: main.fill === 'transparent' ? undefined : resolveColor(main.fill, doc.styles), borderRadius: main.radius }}>
      {main.children.map((c) => {
        const shown = withOverride(c, copy);
        if (shown.hidden || isMask(main, c)) return null;
        if (shown.type === 'instance') return <div key={c.id} className="design-node" data-type="instance" style={{ left: c.x, top: c.y, width: c.w, height: c.h }}><CopyView copy={shown} main={componentOf(doc, shown)} styleOf={styleOf} doc={doc} pictures={pictures} depth={depth + 1} /></div>;
        return <div key={c.id} className="design-node" data-type={c.type} style={{ ...styleOf(shown), left: c.x, top: c.y, width: c.w, height: c.h, ...maskClip(main, c) }}>{c.type === 'text' ? <TextBody node={shown} doc={doc} /> : null}{(c.type === 'image' || c.type === 'line') && <NodeArt node={shown} doc={doc} pictures={pictures} />}{c.type === 'path' && <PathArt node={shown} doc={doc} />}</div>;
      })}
    </div>
  );
}

/** A copy's own text and colours, layer by layer, and the way back to its component. */
function CopySection({ copy, main, doc, onVariant, onProp, onOverride, onReset, onGo, onDetach }: { copy: DesignNode; main: DesignFrame | null; doc: DesignDoc; onVariant: (prop: string, value: string) => void; onProp: (name: string, value: string | boolean | null) => void; onOverride: (id: string, o: { text?: string; fill?: string; color?: string } | null) => void; onReset: () => void; onGo: () => void; onDetach: () => void }) {
  if (!main) return <Section title="Component"><p className="design-hint" data-bad>Its component is gone.</p></Section>;
  const changedHere = Object.keys(copy.overrides ?? {}).length > 0 || Object.keys(copy.props ?? {}).length > 0;
  const props = propsOf(main);
  const bound = new Set(props.filter((p) => p.kind === 'text').flatMap((p) => p.layers));
  const swaps = doc.frames.filter((f) => f.component && f.id !== main.id);
  return (
    <Section title="Content">
      {main.variant && variantProps(variantsOf(doc, main)).map((p) => (
        <label key={p.name} className="design-text"><span>{p.name}</span>
          <select aria-label={p.name} value={main.variant!.props[p.name] ?? ''} onChange={(e) => onVariant(p.name, e.target.value)}>
            {!(p.name in main.variant!.props) && <option value="">—</option>}
            {p.values.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
      ))}
      {props.map((p) => {
        const v = copy.props?.[p.name];
        if (p.kind === 'text') return <label key={p.name} className="design-text"><span>{p.name}</span><textarea aria-label={p.name} rows={1} maxLength={2000} value={typeof v === 'string' ? v : String(p.value)} onChange={(e) => onProp(p.name, e.target.value === p.value ? null : e.target.value)} /></label>;
        if (p.kind === 'show') return <Checkbox key={p.name} label={p.name} checked={typeof v === 'boolean' ? v : p.value === true} onChange={(on) => onProp(p.name, on === p.value ? null : on)} />;
        return (
          <label key={p.name} className="design-text"><span>{p.name}</span>
            <select aria-label={p.name} value={typeof v === 'string' ? v : String(p.value)} onChange={(e) => onProp(p.name, e.target.value === p.value ? null : e.target.value)}>
              {swaps.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
        );
      })}
      {main.children.filter((c) => c.type === 'text' && !bound.has(c.id)).map((c) => (
        <label key={c.id} className="design-text"><span>{c.name}</span><textarea aria-label={`${c.name} text`} rows={1} maxLength={2000} value={withOverride(c, copy).text} onChange={(e) => onOverride(c.id, e.target.value === c.text ? null : { text: e.target.value })} /></label>
      ))}
      {main.children.filter((c) => c.type === 'rect' || c.type === 'ellipse').map((c) => (
        <ColorField key={c.id} label={c.name} value={withOverride(c, copy).fill} doc={doc} onChange={(col) => onOverride(c.id, { fill: col })} />
      ))}
      <div className="design-row">
        <button type="button" className="btn" title="Select the component this is a copy of" onClick={onGo}>Go to main</button>
        <button type="button" className="btn" onClick={onDetach}>Detach</button>
      </div>
      {changedHere && <button type="button" className="btn" onClick={onReset}>Reset to component</button>}
    </Section>
  );
}

const PROP_KIND: Record<PropKind, { add: string; hint: string }> = {
  text: { add: 'Text property', hint: 'Each copy can set this text' },
  show: { add: 'Show/hide property', hint: 'Each copy can show or hide this layer' },
  swap: { add: 'Swap property', hint: 'Each copy can swap this for another component' },
};

/** A component layer's properties: what each copy may set on it (its text, whether it shows, which component it is). */
function PropSection({ node, main, onBind, onRename }: { node: DesignNode; main: DesignFrame; onBind: (kind: PropKind, name: string | null) => void; onRename: (from: string, to: string) => void }) {
  const kinds = (['text', 'show', 'swap'] as const).filter((k) => k === 'show' || (k === 'text' ? node.type === 'text' : node.type === 'instance'));
  return (
    <Section title="Property">
      {kinds.map((k) => {
        const name = node.bind?.[k];
        if (!name) return <button key={k} type="button" className="btn" title={PROP_KIND[k].hint} onClick={() => onBind(k, freshPropName(main, k === 'text' ? node.name : k === 'show' ? `Show ${node.name}` : node.name))}>{PROP_KIND[k].add}</button>;
        return (
          <div key={k} className="design-row">
            <label className="design-text"><span>{PROP_KIND[k].add}</span>
              <input aria-label={`${PROP_KIND[k].add} name`} defaultValue={name} key={name} onBlur={(e) => { if (e.target.value.trim() && e.target.value.trim() !== name) onRename(name, e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
            </label>
            <button type="button" className="btn" aria-label={`Remove ${PROP_KIND[k].add.toLowerCase()}`} title="Remove" onClick={() => onBind(k, null)}>×</button>
          </div>
        );
      })}
    </Section>
  );
}

/** A component's place in its variant set: the set's name and this version's value for each property. */
function VariantFields({ frame, doc, onChange, onAdd }: { frame: DesignFrame; doc: DesignDoc; onChange: (fn: (f: DesignFrame, d: DesignDoc) => void) => void; onAdd: () => void }) {
  const v = frame.variant;
  if (!v) return <button type="button" className="btn" title="Make another version of this component, such as a hover or a dark one" onClick={onAdd}>Add variant</button>;
  const props = variantProps(variantsOf(doc, frame));
  return (
    <div className="design-variant">
      <label className="design-text"><span>Variant set</span>
        <input aria-label="Variant set" defaultValue={v.set} key={v.set} onBlur={(e) => { const set = e.target.value.trim(); if (set && set !== v.set) onChange((_f, d) => { for (const x of d.frames) if (x.variant?.set === v.set) x.variant.set = set; }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </label>
      {props.map((p) => (
        <label key={p.name} className="design-text"><span>{p.name}</span>
          <input aria-label={`${p.name} value`} defaultValue={v.props[p.name] ?? ''} key={`${frame.id}-${p.name}-${v.props[p.name] ?? ''}`} onBlur={(e) => { const value = e.target.value.trim(); if (value !== (v.props[p.name] ?? '')) onChange((f) => { if (!f.variant) return; if (value) f.variant.props[p.name] = value; else delete f.variant.props[p.name]; }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </label>
      ))}
      <div className="design-row">
        <button type="button" className="btn" onClick={onAdd}>Add variant</button>
        <button type="button" className="btn" onClick={() => onChange((f, d) => { const set = variantsOf(d, f); let k = props.length + 1; while (props.some((p) => p.name === `Property ${k}`)) k++; for (const x of set) if (x.variant) x.variant.props[`Property ${k}`] = 'Default'; })}>Add property</button>
      </div>
    </div>
  );
}

const WEIGHTS = [[100, 'Thin'], [300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Heavy'], [900, 'Black']] as const;

/** A text layer's type: its text style (or none), font, size, weight, line height, letter spacing, decoration and case. */
function TypeFields({ node, doc, onType, onNode, onStyle, onNewStyle }: { node: DesignNode; doc: DesignDoc; onType: (part: Partial<{ font: string; size: number; weight: number; lineHeight: number; letter: number }>) => void; onNode: (fn: (n: DesignNode) => void) => void; onStyle: (name: string | null) => void; onNewStyle: () => void }) {
  const t = typeOf(node, doc);
  const styled = node.textStyle && doc.textStyles?.some((x) => x.name === node.textStyle) ? node.textStyle : '';
  return (
    <>
      <div className="design-row">
        <label className="design-field" data-wide><span>Style</span>
          <select aria-label="Text style" value={styled} onChange={(e) => onStyle(e.target.value || null)}>
            <option value="">None</option>
            {(doc.textStyles ?? []).map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
          </select>
        </label>
        {!styled && <button type="button" className="strip-btn" aria-label="New text style" title="Make a text style from this layer's type" onClick={onNewStyle}><Icon d="M10 4v12M4 10h12" /></button>}
      </div>
      <label className="design-field" data-wide><span>Font</span>
        <select aria-label="Font" value={t.font} onChange={(e) => onType({ font: e.target.value })}>
          {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: fontStack(f) }}>{f}</option>)}
          {!(FONTS as readonly string[]).includes(t.font) && <option value={t.font}>{t.font}</option>}
        </select>
      </label>
      <div className="design-grid">
        <Field label="Size" value={t.size} min={4} onChange={(v) => onType({ size: v })} />
        <label className="design-field"><span>Weight</span>
          <select aria-label="Weight" value={t.weight} onChange={(e) => onType({ weight: Number(e.target.value) })}>
            {WEIGHTS.map(([w, name]) => <option key={w} value={w}>{name}</option>)}
            {!WEIGHTS.some(([w]) => w === t.weight) && <option value={t.weight}>{t.weight}</option>}
          </select>
        </label>
        <Field label="Line height" value={Math.round(t.lineHeight * 100)} min={50} onChange={(v) => onType({ lineHeight: Math.min(400, v) / 100 })} />
        <Field label="Letter" value={t.letter} step={0.1} onChange={(v) => onType({ letter: Math.max(-50, Math.min(200, v)) })} />
      </div>
      <div className="design-row">
        <div className="design-segment" role="radiogroup" aria-label="Decoration">
          {([[undefined, 'None', 'M5 15h10'], ['underline', 'Underline', 'M6 4v6a4 4 0 0 0 8 0V4M5 17h10'], ['strike', 'Strikethrough', 'M6 6.5a4 2.5 0 0 1 8 0M14 13.5a4 2.5 0 0 1-8 0M4 10h12']] as const).map(([d, label, icon]) => (
            <button key={label} type="button" role="radio" aria-checked={node.decoration === d} aria-label={label} title={label} onClick={() => onNode((n) => { if (d) n.decoration = d; else delete n.decoration; })}><Icon d={icon} /></button>
          ))}
        </div>
        <div className="design-segment" role="radiogroup" aria-label="Case">
          {([[undefined, 'As typed', 'Aa'], ['upper', 'Uppercase', 'AA'], ['lower', 'Lowercase', 'aa']] as const).map(([c, label, shown]) => (
            <button key={label} type="button" role="radio" aria-checked={node.case === c} aria-label={label} title={label} onClick={() => onNode((n) => { if (c) n.case = c; else delete n.case; })}>{shown}</button>
          ))}
        </div>
      </div>
    </>
  );
}

/** A shape's or frame's fill: one colour, or a gradient. */
function FillSection({ fill, gradient, doc, onFill, onGradient, fills, onFills }: { fill: string; gradient: Gradient | undefined; doc: DesignDoc; onFill: (c: string) => void; onGradient: (g: Gradient | null) => void; /** More fills over it, for shapes. */ fills?: readonly Paint[]; onFills?: (list: Paint[]) => void }) {
  return (
    <Section title="Fill" add={fills && onFills && fills.length < 8 ? { label: 'Add fill', title: 'another over this one, such as a see-through color to tint it', run: () => onFills([...fills, { color: '#00000040' }]) } : undefined}>
      <div className="design-segment" data-pair role="radiogroup" aria-label="Fill kind">
        <button type="button" role="radio" aria-checked={!gradient} onClick={() => onGradient(null)}>Solid</button>
        <button type="button" role="radio" aria-checked={!!gradient} onClick={() => { if (!gradient) onGradient({ angle: 180, from: fill === 'transparent' ? '#ffffff' : fill, to: '#5856d6' }); }}>Gradient</button>
      </div>
      {gradient ? (
        <GradientEditor gradient={gradient} css={(c) => resolveColor(c, doc.styles)} onChange={onGradient}
          color={(label, value, set) => <ColorField label={label} value={value} doc={doc} onChange={set} />}
          field={(label, value, set) => <Field label={label} value={value} onChange={set} />} />
      ) : <ColorField label="Fill" bare value={fill} doc={doc} onChange={onFill} />}
      {fills && onFills && (
        <>
          {fills.map((p, i) => (
            <div key={i} className="design-row design-fill-more">
              {'gradient' in p
                ? <div className="design-fill-gradient" role="group" aria-label={`Fill ${i + 2}`}>
                    <GradientEditor gradient={p.gradient} css={(c) => resolveColor(c, doc.styles)} onChange={(g) => onFills(fills.map((x, j) => (j === i ? { gradient: g } : x)))}
                      color={(label, value, set) => <ColorField label={label} value={value} doc={doc} onChange={set} />}
                      field={(label, value, set) => <Field label={label} value={value} onChange={set} />} />
                  </div>
                : <ColorField label={`Fill ${i + 2}`} value={p.color} doc={doc} onChange={(c) => onFills(fills.map((x, j) => (j === i ? { color: c } : x)))} />}
              {'color' in p && <button type="button" className="strip-btn" aria-label={`Make fill ${i + 2} a gradient`} title="Make this fill a gradient, fading out"
                onClick={() => onFills(fills.map((x, j) => (j === i ? { gradient: fading(resolveColor(p.color, doc.styles)) } : x)))}><Icon d="M4 4h12v12H4zM4 16 16 4" /></button>}
              <button type="button" className="strip-btn" aria-label={`Remove fill ${i + 2}`} title="Remove this fill" onClick={() => onFills(fills.filter((_, j) => j !== i))}><Icon d="M5 10h10" /></button>
            </div>
          ))}
        </>
      )}
    </Section>
  );
}

/** A drop shadow (offset, blur, spread, colour), added and taken off, and for a layer its own blur. */
const BLEND_NAME: Record<Blend, string> = { multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', darken: 'Darken', lighten: 'Lighten', 'color-dodge': 'Color dodge', 'color-burn': 'Color burn', 'soft-light': 'Soft light', 'hard-light': 'Hard light', difference: 'Difference', exclusion: 'Exclusion', hue: 'Hue', saturation: 'Saturation', color: 'Color', luminosity: 'Luminosity' };

/**
 * A layer's or frame's effects: its shadows (drop or inner, as many as it needs), layer blur, background blur (frosted
 * glass, for a shape over something) and how its colours blend with what is under it.
 */
function EffectsSection({ item, doc, onShadows, onBlur, onBlend, onBackdrop }: { item: { shadow?: Shadow; shadows?: Shadow[]; blur?: number; type?: NodeType; blend?: Blend; backdrop?: number }; doc: DesignDoc; onShadows: (list: Shadow[]) => void; onBlur?: (px: number) => void; onBlend?: (b: Blend | undefined) => void; onBackdrop?: (px: number) => void }) {
  const list = shadowsOf(item);
  const set = (i: number, sh: Shadow | null) => onShadows(sh ? list.map((x, j) => (j === i ? sh : x)) : list.filter((_, j) => j !== i));
  const outlineOnly = item.type === 'text' || item.type === 'line' || item.type === 'path';
  return (
    <Section title="Effects" add={list.length < 8 ? { label: list.length ? 'Add another shadow' : 'Add drop shadow', run: () => onShadows([...list, { x: 0, y: list.length ? 1 : 4, blur: list.length ? 3 : 12, spread: 0, color: list.length ? '#0000001f' : '#00000040' }]) } : undefined}>
      {list.map((sh, i) => {
        const name = `${sh.inner ? 'Inner shadow' : 'Drop shadow'}${list.length > 1 ? ` ${i + 1}` : ''}`;
        return (
          <div key={i} className="design-grid-row" role="group" aria-label={name}>
            <div className="design-row">
              <select aria-label={`${name} kind`} value={sh.inner ? 'inner' : 'drop'} onChange={(e) => { const { inner: _i, ...rest } = sh; set(i, e.target.value === 'inner' ? { ...rest, inner: true } : rest); }}>
                <option value="drop">Drop shadow</option>
                {!outlineOnly && <option value="inner">Inner shadow</option>}
              </select>
              <button type="button" className="strip-btn" aria-label={`Remove ${name.toLowerCase()}`} title="Remove this shadow" onClick={() => set(i, null)}><Icon d="M5 10h10" /></button>
            </div>
            <div className="design-grid">
              <Field label="Offset X" value={sh.x} onChange={(v) => set(i, { ...sh, x: v })} />
              <Field label="Offset Y" value={sh.y} onChange={(v) => set(i, { ...sh, y: v })} />
              <Field label="Blur" value={sh.blur} min={0} onChange={(v) => set(i, { ...sh, blur: v })} />
              {!outlineOnly && <Field label="Spread" value={sh.spread} onChange={(v) => set(i, { ...sh, spread: v })} />}
            </div>
            <ColorField label="Shadow" value={sh.color} doc={doc} onChange={(c) => set(i, { ...sh, color: c })} />
          </div>
        );
      })}
      {(onBlur || onBackdrop) && (
        <div className="design-grid">
          {onBlur && <Field label="Layer blur" value={item.blur ?? 0} min={0} onChange={(v) => onBlur(Math.min(500, v))} />}
          {onBackdrop && <Field label="Background blur" value={item.backdrop ?? 0} min={0} onChange={(v) => onBackdrop(Math.min(200, v))} />}
        </div>
      )}
      {onBlend && (
        <label className="design-text" data-row><span>Blend</span>
          <select aria-label="Blend" value={item.blend ?? ''} onChange={(e) => onBlend((e.target.value || undefined) as Blend | undefined)}>
            <option value="">Normal</option>
            {BLENDS.map((b) => <option key={b} value={b}>{BLEND_NAME[b]}</option>)}
          </select>
        </label>
      )}
    </Section>
  );
}

/** A frame's layout grids: columns, rows or squares, each with its count, gutter and margin (or size), added and taken off. */
function GridSection({ grids, shown, onShow, onChange }: { grids: readonly LayoutGrid[]; shown: boolean; onShow: () => void; onChange: (list: LayoutGrid[]) => void }) {
  const set = (i: number, g: LayoutGrid) => onChange(grids.map((x, j) => (j === i ? g : x)));
  return (
    <Section title="Layout grid" add={{ label: 'Add layout grid', title: 'columns to line layers up on, snapped to as they move', run: () => onChange([...grids, { type: 'columns', count: 4, gutter: 16, margin: 16 }]) }}>
      {grids.map((g, i) => (
        <div key={i} className="design-grid-row">
          <div className="design-row">
            <select aria-label={`Grid ${i + 1} kind`} value={g.type} onChange={(e) => { const t = e.target.value as LayoutGrid['type']; set(i, t === 'grid' ? { type: 'grid', size: 8 } : { type: t, count: g.type === 'grid' ? 4 : g.count, gutter: g.type === 'grid' ? 16 : g.gutter, margin: g.type === 'grid' ? 16 : g.margin }); }}>
              <option value="columns">Columns</option><option value="rows">Rows</option><option value="grid">Squares</option>
            </select>
            <button type="button" className="strip-btn" aria-label={`Remove grid ${i + 1}`} title="Remove this grid" onClick={() => onChange(grids.filter((_, j) => j !== i))}><Icon d="M5 10h10" /></button>
          </div>
          <div className="design-grid">
            {g.type === 'grid'
              ? <Field label="Size" value={g.size} min={1} onChange={(v) => set(i, { ...g, size: Math.max(1, v) })} />
              : (
                <>
                  <Field label="Count" value={g.count} min={1} onChange={(v) => set(i, { ...g, count: Math.max(1, Math.round(v)) })} />
                  <Field label="Gutter" value={g.gutter} min={0} onChange={(v) => set(i, { ...g, gutter: Math.max(0, v) })} />
                  <Field label="Margin" value={g.margin} min={0} onChange={(v) => set(i, { ...g, margin: Math.max(0, v) })} />
                </>
              )}
          </div>
        </div>
      ))}
      {!shown && grids.length > 0 && <p className="design-hint">Grids are hidden. <button type="button" className="link-btn" onClick={onShow}>Show them</button> (Ctrl+Shift+4).</p>}
    </Section>
  );
}

/** How a layer or group in an auto layout takes its size: its own, or all the room the layout has for it, across or along. */
function StretchSection({ stretch, onChange, layer }: { stretch: Stretch | undefined; onChange: (s: Stretch | undefined) => void; /** A layer (not a group): its limits, and whether the layout places it at all. */ layer?: { node: DesignNode; onLimits: (l: Limits | undefined) => void; onAbsolute: (on: boolean) => void } }) {
  const w = stretch === 'w' || stretch === 'both', h = stretch === 'h' || stretch === 'both';
  const set = (nw: boolean, nh: boolean) => onChange(nw && nh ? 'both' : nw ? 'w' : nh ? 'h' : undefined);
  const lim = layer?.node.limits ?? {};
  const setLimit = (k: keyof Limits, v: number) => { const next = { ...lim }; if (v >= 1) next[k] = v; else delete next[k]; layer?.onLimits(Object.keys(next).length ? next : undefined); };
  return (
    <Section title="Resizing">
      {!layer?.node.absolute && <Checkbox label="Fill width" checked={w} onChange={(on) => set(on, h)} />}
      {!layer?.node.absolute && <Checkbox label="Fill height" checked={h} onChange={(on) => set(w, on)} />}
      {layer && !layer.node.absolute && (w || h) && (
        <div className="design-grid">
          {w && <Field label="Min W" value={lim.minW ?? 0} min={0} onChange={(v) => setLimit('minW', v)} />}
          {w && <Field label="Max W" value={lim.maxW ?? 0} min={0} onChange={(v) => setLimit('maxW', v)} />}
          {h && <Field label="Min H" value={lim.minH ?? 0} min={0} onChange={(v) => setLimit('minH', v)} />}
          {h && <Field label="Max H" value={lim.maxH ?? 0} min={0} onChange={(v) => setLimit('maxH', v)} />}
        </div>
      )}
      {layer && <Checkbox label="Ignore auto layout" checked={layer.node.absolute === true} onChange={layer.onAbsolute} />}
    </Section>
  );
}

/** A frame's auto layout (Figma's): which way its layers run, the gap between them, the padding, how they line up across, and whether the frame hugs them. */
function LayoutSection({ layout, hint, onChange }: { layout: Layout | undefined; hint?: string; onChange: (l: Layout | null) => void }) {
  if (!layout) {
    return (
      <Section title="Auto layout" add={{ label: 'Add auto layout', title: `${hint ?? "places this frame's layers one after another, so they move up when one grows"} (Shift+A)`, run: () => onChange({ dir: 'column', gap: 16, pad: 24, align: 'start' }) }} />
    );
  }
  const set = (part: Partial<Layout>) => onChange({ ...layout, ...part });
  return (
    <Section title="Auto layout">
      <div className="design-row">
        <div className="design-segment" role="radiogroup" aria-label="Direction">
          <button type="button" role="radio" aria-checked={layout.dir === 'column'} aria-label="Down" title="One under another" onClick={() => { const { wrap: _w, ...rest } = layout; onChange({ ...rest, dir: 'column' }); }}><Icon d="M10 3v14M6 13l4 4 4-4" /></button>
          <button type="button" role="radio" aria-checked={layout.dir === 'row'} aria-label="Across" title="Side by side" onClick={() => set({ dir: 'row' })}><Icon d="M3 10h14M13 6l4 4-4 4" /></button>
        </div>
        <div className="design-segment" role="radiogroup" aria-label="Line up">
          {(['start', 'center', 'end'] as const).map((a) => (
            <button key={a} type="button" role="radio" aria-checked={layout.align === a} aria-label={a === 'start' ? (layout.dir === 'row' ? 'Top' : 'Left') : a === 'center' ? 'Center' : layout.dir === 'row' ? 'Bottom' : 'Right'} onClick={() => set({ align: a })}>
              <Icon d={layout.dir === 'row' ? (a === 'start' ? ICON.alignTop : a === 'center' ? ICON.alignMiddle : ICON.alignBottom) : (a === 'start' ? ICON.alignLeft : a === 'center' ? ICON.alignCenter : ICON.alignRight)} />
            </button>
          ))}
        </div>
      </div>
      <div className="design-grid">
        <Field label="Gap" value={layout.gap} onChange={(v) => set({ gap: v })} />
        <Field label="Padding" value={layout.pad} min={0} onChange={(v) => set({ pad: v })} />
      </div>
      {layout.dir === 'row' && <Checkbox label="Wrap" checked={layout.wrap === true} onChange={(on) => { const { wrap: _w, ...rest } = layout; onChange(on ? { ...rest, wrap: true } : rest); }} />}
      <Checkbox label="Hug contents" checked={layout.hug === true} onChange={(on) => { const { hug: _h, ...rest } = layout; onChange(on ? { ...rest, hug: true } : rest); }} />
      <button type="button" className="btn" title="Remove auto layout (Shift+A)" onClick={() => onChange(null)}>Remove auto layout</button>
    </Section>
  );
}

function FormatPick({ value, onChange }: { value: ImageFormat; onChange: (f: ImageFormat) => void }) {
  return (
    <div className="design-segment" role="radiogroup" aria-label="Export format">
      {IMAGE_FORMATS.map((f) => <button key={f.id} type="button" role="radio" aria-checked={value === f.id} onClick={() => onChange(f.id)}>{f.label}</button>)}
    </div>
  );
}

interface SectionAdd { label: string; title?: string; run: () => void; disabled?: boolean }
const ADDRESS = 'address:';
/** The web or email address a layer opens on a website: typed as people type them, kept as a link needs them. */
function AddressField({ value, onSet }: { value: string; onSet: (href: string | null) => void }) {
  const [bad, setBad] = useState(false);
  return (
    <label className="design-text"><span>Address</span>
      <input aria-label="Address" defaultValue={value.replace(/^mailto:/i, '')} placeholder="example.com or name@example.com" autoFocus={!value} aria-invalid={bad || undefined}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        onBlur={(e) => { const typed = e.target.value.trim(), href = typed ? addressOf(typed) : null; if (typed && !href) { setBad(true); return; } setBad(false); if (href !== (value || null)) onSet(href); }} />
      {bad && <span className="design-hint" data-bad>That is not a web or email address.</span>}
    </label>
  );
}

function Section({ title, add, children }: { title: string; /** Its plus, at the end of its title. */ add?: SectionAdd | undefined; children?: ReactNode }) {
  return <section className="design-section" aria-label={title}><SectionHead title={title} add={add} />{children}</section>;
}
function SectionHead({ title, add }: { title: string; add?: SectionAdd | undefined }) {
  return (
    <div className="design-section-head">
      <div className="design-section-title">{title}</div>
      {add && <button type="button" className="design-section-add" aria-label={add.label} title={add.title ? `${add.label}: ${add.title}` : add.label} onClick={add.run}><Icon d="M10 5v10M5 10h10" /></button>}
    </div>
  );
}

/** Line layers up: to the frame for one, to each other for several, and equal gaps for three or more. */
function AlignBar({ onAlign, onSpread }: { onAlign: (how: AlignHow) => void; onSpread?: ((axis: 'x' | 'y') => void) | undefined }) {
  const items: [AlignHow, string, string][] = [['left', 'Align left', ICON.alignLeft], ['center', 'Align centers', ICON.alignCenter], ['right', 'Align right', ICON.alignRight], ['top', 'Align tops', ICON.alignTop], ['middle', 'Align middles', ICON.alignMiddle], ['bottom', 'Align bottoms', ICON.alignBottom]];
  return (
    <div className="design-align" role="group" aria-label="Align">
      {items.map(([how, label, d]) => <button key={how} type="button" aria-label={label} title={label} onClick={() => onAlign(how)}><Icon d={d} /></button>)}
      {onSpread && <button type="button" aria-label="Space evenly across" title="Space evenly across" onClick={() => onSpread('x')}><Icon d={ICON.spreadX} /></button>}
      {onSpread && <button type="button" aria-label="Space evenly down" title="Space evenly down" onClick={() => onSpread('y')}><Icon d={ICON.spreadY} /></button>}
    </div>
  );
}

/** A layer's or frame's new name, typed in the layer list (double-click). */
/** The design's pages, above its layers: one is shown; + adds one, a double-click renames one, × deletes one and its frames. */
/** A layer's own picture in the list: its shape in its color, its photo, or a letter for text. */
function LayerMark({ node, doc, pictures }: { node: DesignNode; doc: DesignDoc; pictures: Readonly<Record<string, string>> }) {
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

function PagesList({ pages, page, onPick, onAdd, onRename, onDelete }: { pages: readonly { id: string; name: string }[]; page: string; onPick: (id: string) => void; onAdd: () => void; onRename: (id: string, name: string) => void; onDelete: (id: string) => void }) {
  const [renaming, setRenaming] = useState<string | null>(null);
  return (
    <section className="design-pages" aria-label="Pages" data-one-page={pages.length === 1 || undefined}>
      <div className="design-pages-head">
        <span>Pages</span>
        <button type="button" className="design-layer-flag" data-on aria-label="Add page" title="Add page" onClick={onAdd}><Icon d="M10 5v10M5 10h10" /></button>
      </div>
      <ul>
        {pages.map((p) => (
          <li key={p.id}>
            {renaming === p.id ? <RenameField name={p.name} onDone={(name) => { setRenaming(null); if (name && name !== p.name) onRename(p.id, name); }} /> : (
              <div className="design-layer-row" aria-current={p.id === page || undefined}>
                <button type="button" className="design-layer" aria-current={p.id === page ? 'page' : undefined} onClick={() => onPick(p.id)} onDoubleClick={() => setRenaming(p.id)}><span className="design-layer-name">{p.name}</span></button>
                {pages.length > 1 && <button type="button" className="design-layer-flag" aria-label={`Delete ${p.name}`} title="Delete the page and its frames" onClick={() => onDelete(p.id)}><Icon d="M5 5l10 10M15 5 5 15" /></button>}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RenameField({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(name);
  return <input className="design-rename" aria-label="Layer name" autoFocus value={text} maxLength={80} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} onBlur={() => onDone(text.trim() || null)} onKeyDown={(e) => { if (e.key === 'Enter') onDone(text.trim() || null); if (e.key === 'Escape') onDone(null); }} />;
}

/**
 * Whether a handle is drawn for a layer this big on screen. On a small layer the middle handles would sit over the
 * layer itself and catch the press meant for it, so, as in Figma, only the corners stay.
 */
function handleShown(h: string, w: number, height: number): boolean {
  if (h === 'n' || h === 's') return w >= 40 && height >= 24;
  if (h === 'e' || h === 'w') return height >= 40 && w >= 24;
  return true;
}

/** Text typed straight on the canvas (double-click a text layer, or Enter): Escape or a click away keeps it. */
function TextOnCanvas({ node, style, onDone }: { node: DesignNode; style: CSSProperties; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(node.text);
  const done = useRef(false);
  const finish = (value: string | null) => { if (done.current) return; done.current = true; onDone(value); };
  return (
    <textarea
      className="design-node design-typing"
      aria-label={`Text of ${node.name}`}
      autoFocus
      value={text}
      style={{ ...style, background: 'transparent', minHeight: style.height }}
      onFocus={(e) => e.target.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => finish(text)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); finish(text); }
      }}
    />
  );
}
