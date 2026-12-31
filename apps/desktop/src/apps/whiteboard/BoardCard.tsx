import { useState } from 'react';
import { AllSettings, Colors, Pictures, Slider } from '../../ui';
import { BOARD_COLORS, COLOR_NAMES, SHAPE_OUTLINES, boundsOf, isBoxed, type Board, type BoardColor, type BoardItem, type ShapeKind } from './board-format';

/** What a note or a shape can be, drawn small. */
const KINDS: readonly { id: ShapeKind | 'note'; name: string; d: string }[] = [
  { id: 'note', name: 'Note', d: 'M14 14H86V66L66 86H14ZM66 86V66H86' }, { id: 'rect', name: 'Box', d: 'M22 20H78Q90 20 90 32V68Q90 80 78 80H22Q10 80 10 68V32Q10 20 22 20Z' },
  { id: 'ellipse', name: 'Oval', d: 'M50 16C96 16 96 84 50 84C4 84 4 16 50 16Z' }, { id: 'diamond', name: 'Diamond', d: SHAPE_OUTLINES.diamond! }, { id: 'pill', name: 'Rounded', d: 'M32 28H68A22 22 0 0 1 68 72H32A22 22 0 0 1 32 28Z' },
  { id: 'data', name: 'Slanted', d: 'M26 24H96L78 76H6Z' }, { id: 'database', name: 'Database', d: SHAPE_OUTLINES.database! }, { id: 'document', name: 'Document', d: SHAPE_OUTLINES.document! },
];
const named = (c: BoardColor) => c.charAt(0).toUpperCase() + c.slice(1);

/** A note made a shape or a shape a note: where it is, its words, color and votes stay. */
export function madeInto(item: BoardItem, kind: ShapeKind | 'note'): BoardItem {
  if (item.type === 'shape' && kind !== 'note') return { ...item, shape: kind };
  if (item.type === 'shape') { const { shape: _shape, ...rest } = item; return { ...rest, type: 'sticky' }; }
  if (item.type === 'sticky' && kind !== 'note') return { ...item, type: 'shape', shape: kind };
  return item;
}

/** Makes a boxed item `scale` times as large as `was`, about its middle. */
export function sized(item: BoardItem, was: { x: number; y: number; w: number; h: number }, scale: number): void {
  if (!isBoxed(item)) return;
  const w = Math.max(16, Math.round(was.w * scale)), h = Math.max(16, Math.round(was.h * scale));
  item.x = Math.round(was.x + (was.w - w) / 2); item.y = Math.round(was.y + (was.h - h) / 2); item.w = w; item.h = h;
}

/**
 * The card beside the board with one thing chosen: what it is, its color and size, and a field to say what to change.
 * Keyed by the item, so its size starts at 100% each time it is chosen.
 */
export function BoardCard({ board, item, onChange, onAll }: {
  board: Board;
  item: BoardItem;
  onChange: (fn: (b: Board) => void) => void;
  onAll: () => void;
}) {
  const [was] = useState(() => boundsOf(item));
  const put = (fn: (x: BoardItem) => void) => onChange((b) => { const x = b.items.find((i) => i.id === item.id); if (x && !x.locked) fn(x); });
  const now = boundsOf(item), kind = item.type === 'sticky' ? 'note' : item.type === 'shape' ? item.shape : null;
  const links = board.items.filter((x) => x.type === 'arrow' && (x.from === item.id || x.to === item.id)).length;
  const facts = [item.type === 'sticky' && item.by ? `By ${item.by}` : '', links ? (links === 1 ? '1 arrow' : `${links} arrows`) : '', 'votes' in item && item.votes ? (item.votes === 1 ? '1 vote' : `${item.votes} votes`) : ''].filter(Boolean).join(', ');
  const fill = 'color' in item ? BOARD_COLORS[item.color] : null;
  return (
    <div className="board-card" role="group" aria-label={item.type === 'ink' ? 'This drawing' : `This ${kind === 'note' ? 'note' : item.type === 'image' ? 'picture' : item.type}`}>
      {facts && <p className="board-card-facts">{facts}</p>}
      {kind && <Pictures label="Shape" value={kind} onPick={(to) => onChange((b) => { b.items = b.items.map((x) => (x.id === item.id && !x.locked ? madeInto(x, to as ShapeKind | 'note') : x)); })}
        choices={KINDS.map((k) => ({ id: k.id, name: k.name, picture: <svg viewBox="-2 -2 104 104" fill={fill?.fill} stroke="currentColor" strokeWidth="5" strokeLinejoin="round"><path d={k.d} /></svg> }))} />}
      {'color' in item && <Colors label="Color" value={item.color} onPick={(c) => put((x) => { if ('color' in x) x.color = c as BoardColor; })} choices={COLOR_NAMES.map((c) => ({ id: c, name: named(c), fill: BOARD_COLORS[c].fill }))} />}
      {isBoxed(item) && was && now && <Slider label="Size" min={25} max={300} step={5} origin={100} value={Math.round((now.w / was.w) * 100)} format={(v) => `${v}%`} disabled={item.locked} onChange={(v) => put((x) => sized(x, was, v / 100))} />}
      {item.type === 'text' && <Slider label="Words" min={8} max={96} value={item.size} disabled={item.locked} onChange={(v) => put((x) => { if (x.type === 'text') x.size = v; })} />}
      <AllSettings all={false} onAll={onAll} note={item.locked ? 'Locked' : undefined} />
    </div>
  );
}
