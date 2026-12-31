import { useEffect, useState } from 'react';
import { Button, Slider } from '../../ui';
import { AskLine } from './HealthFoot';
import type { FoodRow } from './health-format';
import { gramsWords, inWords, reweigh, sum, whole, type Meal } from './health-logic';
import { HealthIcon } from './health-parts';

/** A meal in the card beside the page: its picture, each food with its amount to drag, and Keep when Mobius put it there. */
export function MealCard({ meal, path, saved, hide, onFoods, onKeep, onDiscard, onSave, onAsk, onTime }: { meal: Meal; path: string; /** Kept as a meal of the person's own already. */ saved: boolean; hide: boolean; onFoods: (rows: FoodRow[]) => void; onKeep: () => void; onDiscard: () => void; onSave: () => void; onAsk: (words: string) => void; onTime: (meal: string, time: string) => void }) {
  const [picture, setPicture] = useState<string | null>(null), [moving, setMoving] = useState<{ id: string; grams: number } | null>(null);
  useEffect(() => {
    let live = true;
    setPicture(null);
    if (meal.photo) void window.mobius.health?.asset?.(path, encodeURI(`${path.split('/').pop()!.replace(/\.json$/, '')} files/${meal.photo}`)).then((r) => { if (live && 'dataUrl' in r) setPicture(r.dataUrl); });
    return () => { live = false; };
  }, [meal.photo, path]);
  const rows = meal.rows.map((r) => (moving?.id === r.id ? reweigh(r, moving.grams) : r)), waits = meal.waiting !== null;
  const drop = (id: string) => onFoods(meal.rows.filter((r) => r.id !== id));
  return (
    <div className="health-card">
      {picture && <img className="health-photo" src={picture} alt={`Your photo of ${meal.name.toLowerCase()}`} />}
      <div className="health-card-meal">
        <select aria-label="Which meal" value={meal.name} onChange={(e) => onTime(e.target.value, meal.time)}>{[...new Set(['Breakfast', 'Lunch', 'Dinner', 'Snack', meal.name])].map((m) => <option key={m}>{m}</option>)}</select>
        <input type="time" aria-label="When" value={meal.time} onChange={(e) => { if (e.target.value) onTime(meal.name, e.target.value); }} />
        {!hide && <span>{rows.some((r) => r.about) ? 'about ' : ''}<b>{whole(sum(rows, 'kcal'))}</b> calories</span>}
      </div>
      <ul className="health-foods">{rows.map((r) => (
        <li key={r.id}>
          {r.grams > 0 ? <Slider label={r.food} value={r.grams} min={0} max={Math.max(100, Math.ceil(Math.max(meal.rows.find((x) => x.id === r.id)!.grams * 2.5) / 50) * 50)} step={r.grams < 30 ? 1 : 5} bigStep={25} format={(g) => `${gramsWords({ ...r, grams: g })}${hide || r.has.kcal === undefined ? '' : `, ${whole(r.has.kcal)}`}`} onChange={(grams) => setMoving({ id: r.id, grams })}
            onCommit={(grams) => { setMoving(null); if (grams <= 0) drop(r.id); else if (grams !== meal.rows.find((x) => x.id === r.id)!.grams) onFoods(meal.rows.map((x) => (x.id === r.id ? reweigh(x, grams) : x))); }} />
            : <p><span>{r.food}</span><span>{r.amount}{hide || r.has.kcal === undefined ? '' : `, ${whole(r.has.kcal)}`}</span></p>}
          <button type="button" className="health-x" aria-label={`Take out ${r.food}`} title="Take it out" onClick={() => drop(r.id)}><HealthIcon name="close" /></button>
        </li>
      ))}</ul>
      {meal.waiting && <p className="health-small">{meal.waiting}</p>}
      {waits && <div className="health-card-buttons"><Button onClick={onDiscard}>Discard</Button><Button kind="primary" onClick={onKeep}>Keep</Button></div>}
      <AskLine example={rows.length > 1 ? `There was no ${inWords(rows.at(-1)!.food)}` : 'It had milk in it too'} onAsk={onAsk} />
      <footer>{rows.some((r) => r.usda) && !saved && <button type="button" className="health-link" onClick={onSave}>Save as a meal</button>}{!waits && <button type="button" className="health-link" onClick={onDiscard}>Delete</button>}{rows.some((r) => r.usda) && <span>Food facts: USDA</span>}</footer>
    </div>
  );
}
