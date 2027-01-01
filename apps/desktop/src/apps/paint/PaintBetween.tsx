import { Button, Segmented, Select } from '../../ui';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { EASES, MAX_BETWEEN, type Ease } from './paint-between';
import { roomIn } from './paint-doc';
import type { Between, Mouthing, usePaint } from './usePaint';

/** The bar while mouths Mobius put where a voice says them are being tried. */
export function PaintPlaced({ paint, placed }: { paint: ReturnType<typeof usePaint>; placed: Mouthing }) {
  const by = (pose: (p: string) => boolean) => placed.after.filter((l) => l.pose && placed.ids.includes(l.id) && pose(l.pose)).length;
  const mouths = by((p) => p !== 'blink' && p !== 'brows'), blinks = by((p) => p === 'blink');
  const said = [`${mouths} ${mouths === 1 ? 'mouth' : 'mouths'}`, ...(blinks ? [`${blinks} ${blinks === 1 ? 'blink' : 'blinks'}`] : [])].join(' and ');
  return (
    <div className="paint-transform-bar paint-review-bar paint-between-bar" role="group" aria-label="Mouths Mobius placed"
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); paint.discardBetween(); } }}>
      <span className="paint-between-mark"><MobiusMark size={18} /></span>
      <span className="paint-transform-read">Mobius placed {said}</span>
      <Button kind="quiet" onClick={paint.discardBetween}>Discard</Button>
      <Button kind="primary" onClick={paint.keepBetween}>Keep</Button>
    </div>
  );
}

/**
 * The bar under the picture while Mobius's in-between drawings are being tried: how many, whether they slow down, and
 * Keep or Discard. Their path is on the picture, where a dot is dragged to bend it (Paint.tsx).
 */
export function PaintBetween({ paint, between: B }: { paint: ReturnType<typeof usePaint>; between: Between }) {
  const most = Math.min(MAX_BETWEEN, roomIn(B.before));
  return (
    <div className="paint-transform-bar paint-review-bar paint-between-bar" role="group" aria-label="In-between drawings"
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); paint.discardBetween(); } }}>
      <span className="paint-between-mark"><MobiusMark size={18} /></span>
      <Select label="How many between" hideLabel value={String(B.count)} choices={Array.from({ length: most }, (_, i) => ({ value: String(i + 1), label: `${i + 1} between` }))} onChange={(v) => paint.setBetween({ count: Number(v) })} />
      <Segmented<Ease> label="How they are spaced" value={B.ease} onChange={(ease) => paint.setBetween({ ease })} choices={EASES} />
      {B.motion.alone > 0 && <span className="paint-transform-read" title="A line or area that only one of the two drawings has stays until halfway, or starts there.">{B.motion.alone === 1 ? '1 line in only one drawing' : `${B.motion.alone} lines in only one drawing`}</span>}
      <Button kind="quiet" onClick={paint.discardBetween}>Discard</Button>
      <Button kind="primary" onClick={paint.keepBetween}>Keep</Button>
    </div>
  );
}
