import { useContext } from 'react';
import type { MadeCard } from '@mobius/shared';
import { partApp } from '../../common/made/made-format';
import { MadeBody } from '../../common/made/MadeParts';
import type { useMadeSpot } from '../../common/made/useMadeSpot';
import { keepWidget } from '../../apps/database/views/Views';
import { passOn } from './desk-glide';
import { AskAbout, DeskIcon } from './DeskParts';
import { TakenContext } from './about';
import type { DeskNeeds } from './useDeskNeeds';

/** The card Mobius made that waits in this space's spot: used as it is, kept as a widget, or put away. */
export function DeskMade({ made, name, needs, onSay, onAbout, onProblem }: { made: ReturnType<typeof useMadeSpot>; /** What a new page of widgets is called. */ name: string; needs: DeskNeeds; onSay: (words: string, card: MadeCard) => void; /** Asks about it. */ onAbout: () => void; onProblem: (said: string) => void }) {
  const taken = useContext(TakenContext) === 'made';
  const { spot, tick, drop, restore } = made;
  if (!spot) return null;
  const { card } = spot;
  const keep = () => needs.hold('made', async () => {
    passOn('made');
    const undo = await keepWidget(spot.space, name, card);
    if (!undo) { onProblem(`“${card.title}” could not be kept.`); return; }
    await drop();
    needs.setUndo({ text: `Kept “${card.title}”`, undo: async () => { passOn(document.querySelector<HTMLElement>('.dk-widget:last-child')?.dataset.glide); await restore(spot); await undo(); } });
  });
  const putAway = async () => { await drop(); needs.setUndo({ text: `Put away “${card.title}”`, undo: () => restore(spot) }); };
  return (
    <div className="dk-made-card" data-glide="made" data-taken={taken || undefined} aria-label={card.title} role="group">
      <div className="dk-panel">
        <h3>{card.title}{card.shows && <DeskIcon app={partApp(card.shows.from)} />}</h3>
        <MadeBody card={card} onSay={onSay} onTick={tick} />
      </div>
      <div className="dk-made-foot">
        <button type="button" className="dk-pill" data-keep disabled={needs.busy.has('made')} aria-label={`Keep ${card.title}`} title="Keep it here as a widget" onClick={() => void keep()}>Keep</button>
        <button type="button" className="dk-pill" aria-label={`Not now: ${card.title}`} title="Put it away" onClick={() => void putAway()}>Not now</button>
        <AskAbout name={card.title} onPress={onAbout} />
      </div>
    </div>
  );
}
