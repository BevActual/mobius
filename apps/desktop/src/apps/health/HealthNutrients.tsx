import { withSteps } from '@mobius/shared';
import { useEffect, useState } from 'react';
import { Button } from '../../ui';
import { AskLine } from './HealthFoot';
import type { Happened, HealthRecord } from './health-format';
import { amountWords, CLOSE, SODIUM_LIMIT, TRACKED, type NutrientId } from './health-nutrients';
import { closeOnes, daysTo, levels, sources, weekOf, whole, type Level } from './health-logic';
import { Amount, Bar } from './health-parts';

export type Range = 'day' | 'week' | 'month';
const RANGE_WORDS: Record<Range, string> = { day: 'On this day', week: 'On an average day this week', month: 'On an average day in the last 30' };
export const rangeDays = (range: Range, date: string): string[] => (range === 'day' ? [date] : range === 'week' ? weekOf(date) : daysTo(date, 30));

export function HealthNutrients({ record, happened, date, range, chosen, onChoose }: { record: HealthRecord; happened: Happened; date: string; range: Range; chosen: NutrientId | null; onChoose: (id: NutrientId | null) => void }) {
  const { days, levels: all, sodium } = levels(happened.food, rangeDays(range, date), record);
  const row = (l: Level) => (
    <li key={l.nutrient.id}><button type="button" aria-pressed={chosen === l.nutrient.id} onClick={() => onChoose(chosen === l.nutrient.id ? null : l.nutrient.id)}>
      <span>{l.nutrient.name}</span><Bar share={l.share} faint={l.share >= CLOSE} /><small>{amountWords(l.amount)} {l.nutrient.unit}</small><b>{Math.round(l.share * 100)}%</b>
    </button></li>
  );
  return (
    <div className="health-one health-nutrients">
      <p className="health-over">{RANGE_WORDS[range]}</p>
      <h2>{days ? `${closeOnes(all)} of ${TRACKED.length} are close or there` : 'Nothing eaten is written down yet'}</h2>
      <p className="health-under">Food only{range !== 'day' && days ? `, from the ${days === 1 ? 'one day' : `${days} days`} with something in ${days === 1 ? 'it' : 'them'}` : ''}. 100% is the amount on US food labels, or your own.</p>
      <div className="health-nutrient-columns">
        <section aria-label="Vitamins"><h3>Vitamins</h3><ul>{all.filter((l) => l.nutrient.group === 'vitamin').map(row)}</ul></section>
        <section aria-label="Minerals and fiber"><h3>Minerals and fiber</h3><ul>{all.filter((l) => l.nutrient.group === 'mineral').map(row)}</ul>
          <p className="health-small">Sodium was {whole(sodium)} mg. The usual advice is to stay under {whole(SODIUM_LIMIT)}.</p></section>
      </div>
    </div>
  );
}

export function NutrientCard({ id, record, happened, date, range, onGoal, onAsk }: { id: NutrientId; record: HealthRecord; happened: Happened; date: string; range: Range; onGoal: (amount: number | undefined) => void; onAsk: (words: string) => void }) {
  const days = rangeDays(range, date), l = levels(happened.food, days, record).levels.find((x) => x.nutrient.id === id)!, { from, unknown } = sources(happened.food, days, id), n = l.nutrient;
  const [rich, setRich] = useState<{ name: string; one: string; amount: number }[]>([]);
  const [changing, setChanging] = useState(false);
  useEffect(() => { let live = true; setChanging(false); void window.mobius.health?.richIn(id).then((r) => { if (live) setRich(r); }); return () => { live = false; }; }, [id]);
  return (
    <div className="health-card">
      <p className="health-card-lead">{amountWords(l.amount)} of {amountWords(l.goal)} {n.unit} a day</p>
      {from.length > 0 && <section><h4>Where it came from</h4><dl>{from.slice(0, 5).map((f) => <div key={f.name}><dt>{f.name}</dt><dd>{amountWords(f.amount)} {n.unit}</dd></div>)}</dl></section>}
      {rich.length > 0 && <section><h4>Foods with a lot</h4><p className="health-chips">{rich.map((f) => <span key={f.name} title={`${amountWords(f.amount)} ${n.unit} in ${f.one}`}>{f.name}</span>)}</p></section>}
      {unknown > 0 && <p className="health-small">{unknown === 1 ? '1 food' : `${unknown} foods`} you ate {unknown === 1 ? 'has' : 'have'} no number for {n.name.toLowerCase().replace(/ ([a-z]\d*)$/, (x) => x.toUpperCase())}, so the real amount may be higher.</p>}
      <AskLine example="A dinner with more of this" onAsk={(words) => onAsk(withSteps(words, `This is about ${n.name} in my food: ${amountWords(l.amount)} of ${amountWords(l.goal)} ${n.unit} on an average day.`))} />
      {changing ? <div className="health-goal"><label>Amount a day<Amount label="Amount a day" value={l.goal} onSet={(v) => onGoal(v && v !== n.daily ? v : undefined)} />{n.unit}</label>{l.goal !== n.daily && <Button kind="quiet" onClick={() => onGoal(undefined)}>As on food labels</Button>}</div>
        : <footer><button type="button" className="health-link" onClick={() => setChanging(true)}>Change the goal</button><span>Food facts: USDA</span></footer>}
    </div>
  );
}
