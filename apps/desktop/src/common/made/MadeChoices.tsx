import { useState, type KeyboardEvent } from 'react';
import type { MadeCard } from '@mobius/shared';
import { appName } from '../../apps';
import { Slider } from '../../ui/Slider';
import { cheapest, comesTo, countWords, moneyWords, priceWords } from './made-format';
import { GONE, useLead } from './MadeParts';

/**
 * Two to four things side by side to pick one of (docs/design/made-for-you.md). What each comes to and which is
 * cheapest is worked out here, as the person slides how many; the button says what they chose to Mobius.
 */
export function ChoicesPart({ card, onSay }: { card: MadeCard; onSay: (words: string) => void }) {
  const { choices = [], count } = card;
  const [many, setMany] = useState(count?.start ?? 1);
  const [picked, setPicked] = useState<number | null>(null);
  const money = (n: number) => moneyWords(n, card.money);
  const least = cheapest(choices, many);
  // Until one is pressed the cheapest is the one chosen, whichever that is as the number changes.
  const chosen = picked ?? least ?? 0;
  const priced = choices.some((c) => c.price !== undefined);
  const said = `Choose ${choices[chosen]!.name}${count && priced ? ` for ${countWords(count, many)}` : ''}`;
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const to = (chosen + by + choices.length) % choices.length;
    setPicked(to);
    e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
  };
  return (
    <div className="made-pick">
      <div className="made-choices" role="radiogroup" aria-label={card.title} onKeyDown={onKey} data-many={choices.length}>
        {choices.map((c, i) => {
          const made = priceWords(c, count, money);
          return (
            <div key={i} className="made-choice" data-chosen={i === chosen || undefined}>
              <button type="button" role="radio" aria-checked={i === chosen} tabIndex={i === chosen ? 0 : -1} onClick={() => setPicked(i)}>
                <span className="made-choice-name">{c.name}{least === i && <em>Cheapest</em>}</span>
                {c.price !== undefined && <><b>{money(comesTo(c, many))}</b>{count && <span>for {countWords(count, many)}</span>}</>}
                {(made || c.note) && <span className="made-choice-note">{made && <span>{made}</span>}{c.note && <span>{c.note}</span>}</span>}
              </button>
              <From name={c.name} place={c.open} />
            </div>
          );
        })}
      </div>
      <div className="made-pick-foot">
        {count && priced && <Slider label={`How many ${count.unit}?`} value={many} min={1} max={count.to ?? Math.max(10, count.start * 3)} step={1} origin={1} reset={count.start} onChange={setMany} format={(n) => countWords(count, n)} />}
        <button type="button" className="made-button" data-first title="Say this to Mobius" onClick={() => onSay(said)}>{said}</button>
      </div>
    </div>
  );
}

/** Where a choice was found, a press away. */
function From({ name, place }: { name: string; place: string | undefined }) {
  const { to, gone, go } = useLead(place);
  if (!to) return null;
  return gone ? <span className="made-choice-note">{GONE}</span> : <button type="button" className="made-more" aria-label={`See ${name} in ${appName(to.app)}`} onClick={go}>From {appName(to.app)}</button>;
}
