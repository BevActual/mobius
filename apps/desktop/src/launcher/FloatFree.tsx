import { useMemo, useState } from 'react';
import type { CalendarEvent } from '@mobius/shared';
import { clock, localDate } from '../common/time/calendar-view';
import { formatWith } from '../common/time/dates';
import { FreeTime } from '../common/time/FreeTime';
import { saidAsks, type SaidAsk } from '../common/time/said-asks';
import { Segmented } from '../ui';
import { withoutStamps } from './float-things';

const time = (a: SaidAsk) => `${a.day}T${String(Math.floor(a.open / 60)).padStart(2, '0')}:${String(a.open % 60).padStart(2, '0')}`;

/**
 * Under the field, when the words selected in the program below ask for a time ("Thursday at 2?"): whether you are free
 * then. Read on this computer as the field opens, with no model. The reply goes into the box you were typing in, or is
 * copied when you were in none; you send it.
 */
export function FloatFree({ words, onPut, onShow }: { words: string; /** Puts the reply in the program below; not there when no box was in use. Says why when it can't. */ onPut?: ((text: string) => Promise<string | null>) | undefined; onShow?: ((e: CalendarEvent) => void) | undefined }) {
  const said = useMemo(() => {
    const { text, who } = withoutStamps(words), seen = new Set<string>();
    return { who, asks: saidAsks(text, new Date()).filter((a) => !seen.has(time(a)) && seen.add(time(a))).slice(0, 3) };
  }, [words]);
  const [which, setWhich] = useState('0');
  const [told, setTold] = useState<{ text: string; problem?: boolean } | null>(null);
  const ask = said.asks[Number(which)];
  if (!ask) return null;
  const copy = (text: string) => void navigator.clipboard.writeText(text).then(() => setTold({ text: 'Copied. Paste it where you answer.' }), () => setTold({ text: 'It could not be copied.', problem: true }));
  return (
    <section className="float-free" aria-label="Are you free?">
      {said.asks.length > 1 && <Segmented label="Times in it" value={which} onChange={(to) => { setWhich(to); setTold(null); }} choices={said.asks.map((a, i) => ({ value: `${i}`, label: `${formatWith(localDate(a.day), { weekday: 'short' })}, ${a.exact ? clock(time(a)) : words.slice(a.from, a.to).toLowerCase()}` }))} />}
      <FreeTime ask={ask} who={said.who} named={said.asks.length > 1} onShow={onShow}
        reply={onPut
          ? { most: 60, verb: 'Put in', title: 'Puts this where you were typing, for you to send', go: (text) => void onPut(text).then((why) => { if (why) setTold({ text: why, problem: true }); }) }
          : { most: 60, verb: 'Copy', title: 'Copies this, for you to paste and send', go: copy }} />
      {told && <p className="float-free-told" role={told.problem ? 'alert' : 'status'} data-problem={told.problem || undefined}>{told.text}</p>}
    </section>
  );
}
