import type { LineShape } from '../../ui';

/**
 * A track's automation as it is drawn over its clips (docs/design/looks 96-music, 2-song): the line in hand in white, the
 * track's others thin in colors of their own, and ready shapes on a piece of glass by the stretch that is picked.
 */
const TINTS = ['yellow', 'teal', 'pink', 'green', 'violet', 'blue'] as const;
/** The color of a track's `k`th line: the one being drawn is ink. */
export const lineTint = (k: number, on: boolean): string => (on ? 'var(--ink)' : `var(--c-${TINTS[k % TINTS.length]})`);

const SHAPES: { shape: LineShape; name: string; d: string }[] = [
  { shape: 'rise', name: 'Rise', d: 'M3 17C13 16 18 12 21 4' }, { shape: 'open', name: 'Open up', d: 'M3 16H6L18 5H21' }, { shape: 'fall', name: 'Fall', d: 'M3 5C12 5 18 10 21 17' },
  { shape: 'out', name: 'Drop out', d: 'M3 5H11V16H21' }, { shape: 'sine', name: 'Wobble', d: 'M3 11C5 3 8 3 10 11S15 19 17 11 20 5 21 6' },
];

/** Ready shapes for the stretch picked, and drawing by hand. The rest are on the line's right-click menu. */
export function LineShapes({ left, draw, onDraw, onShape }: { left: number; draw: boolean; onDraw: () => void; onShape: (shape: LineShape) => void }) {
  return (
    <div className="studio-shapes" role="toolbar" aria-label="Shapes for this stretch" style={{ left }} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
      {SHAPES.map((s) => (
        <button key={s.shape} type="button" title={`${s.name}, over the stretch picked`} onClick={() => onShape(s.shape)}>
          <svg viewBox="0 0 24 22" aria-hidden="true"><path d={s.d} /></svg>{s.name}
        </button>
      ))}
      <i aria-hidden="true" />
      <button type="button" aria-pressed={draw} title="Draw by hand (B)" onClick={onDraw}><svg viewBox="0 0 24 22" aria-hidden="true"><path d="M5 17l1-4L16 3l3 3L9 16ZM14 5l3 3" /></svg>Draw</button>
    </div>
  );
}
