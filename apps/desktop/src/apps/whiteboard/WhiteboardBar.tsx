import { useLayoutEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { BAR_ICONS as I, barIcon, Menu, OneBarEnd, OneBarTools, OneTool, type BarTool, type MenuEntry } from '../../ui';
import { ARROW_ROUTES, BOARD_COLORS, COLOR_NAMES, type Arrow, type ArrowHeads, type BoardColor, type Rect, type ShapeKind } from './board-format';
import { BoardTimer } from './board-timer';
import type { Tool } from './Whiteboard';
import './whiteboard-bar.css';

/**
 * Board on the one-row bar (docs/design/guide.md, The top bar): picking, writing and drawing as three groups of tools,
 * what is for everyone at the board at the right, and the rest over the board beside what it changes.
 */
const ICONS: Record<Tool, ReactNode> = {
  select: barIcon('M5 3.500l10.500 6-4.600 1.200-2.200 4.300z'),
  sticky: barIcon('M4 4h12v7.500L11.500 16H4zM11.500 16v-4.500H16'),
  shape: barIcon('M10.800 8.200a4 4 0 1 0-2.600 3.600', <rect x="8.500" y="8.500" width="8" height="8" rx="1.500" />),
  text: barIcon('M4.500 6V4.500h11V6M10 4.500v11M8 15.500h4'),
  section: barIcon('M6.500 3.500v13M13.500 3.500v13M3.500 6.500h13M3.500 13.500h13'),
  arrow: barIcon('M4.500 15.500l11-11M9 4.500h6.500V11'),
  pen: barIcon('M13.300 3.900l2.800 2.800L7.300 15.500l-3.600.800.800-3.600zM11.500 5.700l2.800 2.800'),
};
const vote = barIcon('m4.500 10.500 3.500 3.500 7.500-8');
const present = barIcon('M6.500 4.500v11l9-5.500z');

const SHAPE_ICONS: Record<ShapeKind, ReactNode> = {
  rect: <rect x="3.500" y="5" width="13" height="10" rx="1.500" />, ellipse: <ellipse cx="10" cy="10" rx="6.500" ry="5" />, diamond: <path d="M10 3.500 16.500 10 10 16.500 3.500 10z" />,
  pill: <rect x="3" y="6" width="14" height="8" rx="4" />, data: <path d="M6.500 5.500H17L13.500 14.500H3z" />,
  database: <path d="M4.500 6v8c0 1.200 2.500 2 5.500 2s5.500-.8 5.500-2V6M4.500 6c0 1.200 2.500 2 5.500 2s5.500-.8 5.500-2-2.500-2-5.500-2-5.500.8-5.500 2z" />,
  document: <path d="M4 4.500h12V14c-2-1.300-4-1.300-6 0s-4 1.300-6 0z" />,
};
export const shapeIcon = (id: ShapeKind) => <svg viewBox="0 0 20 20" aria-hidden="true">{SHAPE_ICONS[id]}</svg>;

export function WhiteboardBar({ tools, tool, onTool, onPicture, voting, onVote, onPresent, sections, onTimeUp, name, share, more }: {
  tools: readonly { id: Tool; label: string; key: string }[];
  tool: Tool;
  onTool: (tool: Tool) => void;
  onPicture: () => void;
  voting: boolean;
  onVote: () => void;
  onPresent: () => void;
  sections: number;
  onTimeUp: () => void;
  name: readonly MenuEntry[];
  share: readonly MenuEntry[];
  /** What has no place in the bar, for Ctrl+K. */
  more: readonly MenuEntry[];
}) {
  const does = (id: Tool): BarTool => { const t = tools.find((x) => x.id === id)!; return { label: t.label, title: `${t.label} (${t.key.toUpperCase()})`, icon: ICONS[id], pressed: tool === id, run: () => onTool(id) }; };
  const picture: BarTool = { label: 'Add picture', title: 'Picture: from this computer, or paste one', icon: I.picture, run: onPicture };
  const groups = [[does('select')], [does('sticky'), does('shape'), does('text')], [does('section'), does('arrow'), does('pen'), picture]];
  return <>
    <OneBarTools app="board" name={name} groups={groups} tools={[
      { label: 'Board', entries: [...groups.flat().map((t) => ({ label: t.label, icon: t.icon, run: t.run! })), { label: 'Vote', icon: vote, run: onVote }, ...(sections ? [{ label: 'Present', icon: present, run: onPresent }] : []), ...more] },
      { label: 'Export', entries: share },
    ]} />
    <OneBarEnd><span data-board>
      <BoardTimer one onDone={onTimeUp} />
      <OneTool align="end" tool={{ label: 'Vote', title: 'Vote: click an idea to give it a dot, Shift-click to take one back', icon: vote, pressed: voting, run: onVote }} />
      <OneTool align="end" tool={{ label: 'Present', title: sections ? 'Present: the sections one at a time' : 'Present: add a section first', icon: present, run: onPresent, disabled: !sections }} />
    </span></OneBarEnd>
    <OneBarEnd last><OneTool align="end" tool={{ label: 'Export', title: 'Export: by email, as a picture or a drawing', icon: I.share, menu: share }} /></OneBarEnd>
  </>;
}

function Colors({ now, onColor }: { now: BoardColor | null; onColor: (c: BoardColor) => void }) {
  return <div className="board-colors" role="radiogroup" aria-label="Color">{COLOR_NAMES.map((c) => (
    <button key={c} type="button" role="radio" aria-checked={now === c} aria-label={c} title={c === 'ink' ? 'Black' : c.charAt(0).toUpperCase() + c.slice(1)} onClick={() => onColor(c)}><span style={{ background: BOARD_COLORS[c].fill, borderColor: BOARD_COLORS[c].edge }} /></button>
  ))}</div>;
}

/** One choice in a capsule: what it is now, and the others in a menu. */
function Pick<T extends string>({ label, now, options, onPick }: { label: string; now: T; options: readonly { id: T; label: string; icon?: ReactNode }[]; onPick: (id: T) => void }) {
  const at = options.find((o) => o.id === now) ?? options[0]!;
  return <Menu label={label} entries={options.map((o) => ({ label: o.label, checked: o.id === now, ...(o.icon ? { icon: o.icon } : {}), run: () => onPick(o.id) }))}
    trigger={<button type="button" className="board-pick" aria-label={`${label}: ${at.label}`} title={label}>{at.icon ?? at.label}<svg className="board-down" viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8.500 4 4 4-4" /></svg></button>} />;
}

export interface Chosen {
  /** Where it is in the view, in the view's pixels. */
  at: Rect;
  color: BoardColor | null;
  /** Something chosen takes a color. */
  colors: boolean;
  shape: ShapeKind | null;
  size: number | null;
  arrow: Arrow | null;
  /** How many are chosen, and how many of those can stand in a grid. */
  count: number;
  boxes: number;
  /** Votes can go on something chosen. */
  votes: boolean;
}
const SIZES = [{ id: '14', label: 'Small' }, { id: '20', label: 'Body' }, { id: '28', label: 'Heading' }, { id: '40', label: 'Title' }, { id: '64', label: 'Huge' }] as const;

/** A press in a capsule is not a press on the board under it, and leaves the keys with the board (a box to type in takes them). */
const HELD = {
  onPointerDown: (e: ReactPointerEvent) => e.stopPropagation(),
  onMouseDown: (e: ReactMouseEvent) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); },
  onDoubleClick: (e: ReactMouseEvent) => e.stopPropagation(),
};

/** What can be done with what is chosen, in one capsule just under it (over it where there is no room below). */
export function BoardChosen({ chosen, shapes, onColor, onShape, onSize, onArrow, onLabel, onVote, onTidy, onDelete, arrange, ask }: {
  chosen: Chosen;
  shapes: readonly { id: ShapeKind; label: string }[];
  onColor: (c: BoardColor) => void;
  onShape: (s: ShapeKind) => void;
  onSize: (size: number) => void;
  onArrow: (key: 'line' | 'route' | 'heads', value: string) => void;
  onLabel: (text: string) => void;
  onVote: (by: number) => void;
  onTidy: () => void;
  onDelete: () => void;
  arrange: readonly MenuEntry[];
  ask: readonly MenuEntry[];
}) {
  const el = useRef<HTMLDivElement>(null);
  // Placed after each drawing: under what is chosen, inside the view, clear of the bar and of the zoom at its foot.
  useLayoutEffect(() => {
    const own = el.current, view = own?.parentElement;
    if (!own || !view) return;
    const w = own.offsetWidth, h = own.offsetHeight, W = view.clientWidth, H = view.clientHeight, { at } = chosen;
    const below = at.y + at.h + 14, above = at.y - h - 14;
    const top = below + h <= H - 60 ? below : above >= 64 ? above : H - 60 - h;
    own.style.left = `${Math.max(12, Math.min(W - w - 12, at.x + at.w / 2 - w / 2))}px`;
    own.style.top = `${Math.max(64, top)}px`;
  });
  const { arrow } = chosen;
  return (
    <div ref={el} className="board-caps board-chosen glass-over" role="toolbar" aria-label="Chosen" {...HELD}>
      {chosen.count > 1 && <span className="board-count" role="status">{chosen.count} selected</span>}
      {chosen.colors && <Colors now={chosen.color} onColor={onColor} />}
      {arrow && <>
        <Pick label="Line" now={arrow.line ?? 'solid'} options={[{ id: 'solid', label: 'Solid' }, { id: 'dashed', label: 'Dashed' }]} onPick={(v) => onArrow('line', v)} />
        <Pick label="Route" now={arrow.route ?? 'straight'} options={ARROW_ROUTES} onPick={(v) => onArrow('route', v)} />
        <Pick<ArrowHeads> label="Arrow heads" now={arrow.heads ?? 'end'} options={[{ id: 'end', label: 'One head' }, { id: 'both', label: 'Both ends' }, { id: 'none', label: 'No heads' }]} onPick={(v) => onArrow('heads', v)} />
        <input aria-label="Arrow label" placeholder="Label" value={arrow.text} maxLength={200} onChange={(e) => onLabel(e.target.value)} />
      </>}
      {chosen.shape && <Pick label="Shape kind" now={chosen.shape} options={shapes.map((s) => ({ ...s, icon: shapeIcon(s.id) }))} onPick={onShape} />}
      {chosen.size !== null && <Pick label="Text size" now={String(chosen.size)} options={SIZES.some((s) => s.id === String(chosen.size)) ? SIZES : [...SIZES, { id: String(chosen.size), label: `${chosen.size} pt` }]} onPick={(v) => onSize(Number(v))} />}
      <span className="board-words">
        {chosen.votes && <button type="button" title="Give it a dot (Shift-click takes one back)" onClick={(e) => onVote(e.shiftKey ? -1 : 1)}>Vote</button>}
        {chosen.boxes > 1 && <button type="button" title="Line them up in a grid" onClick={onTidy}>Tidy up</button>}
        {ask.length > 0 && <Menu label="Mobius" entries={ask} trigger={<button type="button" title="Ask Mobius about this">Mobius…</button>} />}
      </span>
      <span className="board-words">
        <Menu label="Arrange" align="end" entries={arrange} trigger={<button type="button" className="board-icon" aria-label="Arrange" title="Arrange: order, line up, copy, lock">{barIcon('M10 3.500 3.500 7 10 10.500 16.500 7zM3.500 10.300 10 13.800l6.500-3.500M3.500 13.500 10 17l6.500-3.500')}</button>} />
        <button type="button" className="board-icon" aria-label="Delete" title="Delete" onClick={onDelete}>{I.trash}</button>
      </span>
    </div>
  );
}

/** What the tool in hand will draw: which shape, in which color, and what to do with it. */
export function BoardPaint({ tool, hint, shapes, shape, paint, onShape, onColor }: { tool: Tool; hint: string; shapes: readonly { id: ShapeKind; label: string }[]; shape: ShapeKind; paint: BoardColor; onShape: (s: ShapeKind) => void; onColor: (c: BoardColor) => void }) {
  return (
    <div className="board-caps board-paint glass-over" role="group" aria-label="Tool settings" {...HELD}>
      {tool === 'shape' && <div className="board-shapes" role="radiogroup" aria-label="Shape kind">{shapes.map((s) => <button key={s.id} type="button" role="radio" className="board-icon" aria-checked={shape === s.id} aria-label={s.label} title={s.label} onClick={() => onShape(s.id)}>{shapeIcon(s.id)}</button>)}</div>}
      {tool !== 'arrow' && tool !== 'text' && <Colors now={paint} onColor={onColor} />}
      <span className="board-count">{hint}</span>
    </div>
  );
}

/** How near the board is, at its foot. */
export function BoardZoom({ zoom, onZoom, onFit }: { zoom: number; onZoom: (by: 1 | -1) => void; onFit: () => void }) {
  return (
    <div className="board-caps board-zoom glass-over" role="group" aria-label="View" {...HELD}>
      <button type="button" className="board-icon" aria-label="Zoom out" title="Zoom out" onClick={() => onZoom(-1)}>{barIcon('M6 10h8')}</button>
      <span className="design-zoom" aria-label="Zoom">{Math.round(zoom * 100)}%</span>
      <button type="button" className="board-icon" aria-label="Zoom in" title="Zoom in" onClick={() => onZoom(1)}>{barIcon('M10 6v8M6 10h8')}</button>
      <span className="board-words"><button type="button" title="Show the whole board" onClick={onFit}>Fit</button></span>
    </div>
  );
}
