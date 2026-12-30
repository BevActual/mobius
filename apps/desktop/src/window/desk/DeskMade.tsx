import { useRef } from 'react';
import type { MadeCard } from '@mobius/shared';
import { partApp } from '../../common/made/made-format';
import { MadeBody } from '../../common/made/MadeParts';
import type { useMadeSpot } from '../../common/made/useMadeSpot';
import { keepWidget } from '../../apps/database/views/Views';
import { keepLeaving } from './desk-motion';
import { DeskIcon } from './DeskParts';
import type { DeskNeeds } from './useDeskNeeds';

/** The card Mobius made that waits in this space's spot: used as it is, kept as a widget, or put away. */
export function DeskMade({ made, name, needs, onSay, onProblem }: { made: ReturnType<typeof useMadeSpot>; /** What a new page of widgets is called. */ name: string; needs: DeskNeeds; onSay: (words: string, card: MadeCard) => void; onProblem: (said: string) => void }) {
  const { spot, tick, drop, restore } = made;
  const panel = useRef<HTMLDivElement>(null);
  if (!spot) return null;
  const { card } = spot;
  const keep = () => needs.hold('made', async () => {
    keepLeaving(panel.current);
    const undo = await keepWidget(spot.space, name, card);
    if (!undo) { onProblem(`“${card.title}” could not be kept.`); return; }
    await drop();
    needs.setUndo({ text: `Kept “${card.title}”`, undo: async () => { await undo(); await restore(spot); } });
  });
  const putAway = async () => { await drop(); needs.setUndo({ text: `Put away “${card.title}”`, undo: () => restore(spot) }); };
  return (
    <div className="dk-made-card" aria-label={card.title} role="group">
      <div ref={panel} className="dk-panel">
        <h3>{card.title}{card.shows && <DeskIcon app={partApp(card.shows.from)} />}</h3>
        <MadeBody card={card} onSay={onSay} onTick={tick} />
      </div>
      <div className="dk-made-foot">
        <button type="button" className="dk-pill" data-keep disabled={needs.busy.has('made')} aria-label={`Keep ${card.title}`} title="Keep it here as a widget" onClick={() => void keep()}>Keep</button>
        <button type="button" className="dk-pill" aria-label={`Not now: ${card.title}`} title="Put it away" onClick={() => void putAway()}>Not now</button>
      </div>
    </div>
  );
}
