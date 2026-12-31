import { Button } from '../../ui';
import type { FoodRow, Happened, HealthRecord, Routine } from './health-format';
import type { NutrientId } from './health-nutrients';
import { addDays, atNoon, dayWords, gramsWords, inWords, isCardio, kept, latest, lengthWords, levels, lowest, mealsOf, numberWords, readings, routineFor, routineMinutes, sum, timeWords, weekOf, whole, workoutsOf, type Meal } from './health-logic';
import { Bar, Box, Line, Sign, type HealthIconName } from './health-parts';

const list = (names: readonly string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`);
export const mealTitle = (m: Meal): string => (m.rows.length === 1 && m.waiting === null ? m.rows[0]!.food : m.name);
export const mealIcon = (m: Meal): HealthIconName => (/coffee|latte|cappuccino|flat white|tea|espresso|juice|water|milk|beer|wine|soda/i.test(m.rows.length === 1 ? m.rows[0]!.food : '') ? 'cup' : m.name === 'Breakfast' ? 'sun' : m.name === 'Dinner' ? 'moon' : 'food');
export const foodsWords = (rows: readonly FoodRow[]): string => list(rows.map((r) => r.food));

export interface TodayProps {
  record: HealthRecord; happened: Happened; date: string; today: string;
  onDate: (date: string) => void; onMeal: (key: string) => void; onKeep: (m: Meal) => void; onSameAgain: () => void;
  onGoals: () => void; onNumber: (id: string) => void; onNutrients: () => void; onStart: (r: Routine) => void; onWorkout: (key: string) => void; onWorkouts: () => void;
}

/** Today: what was eaten and what is left of the goal at the left, the list of the day at the right. */
export function HealthToday({ record, happened, date, today, onDate, onMeal, onKeep, onSameAgain, onGoals, onNumber, onNutrients, onStart, onWorkout, onWorkouts }: TodayProps) {
  const rows = happened.food.filter((r) => r.date === date), meals = mealsOf(rows), eaten = meals.filter((m) => m.waiting === null), waiting = meals.filter((m) => m.waiting !== null);
  const counted = kept(rows), kcal = sum(counted, 'kcal'), goal = record.goals.kcal, hide = record.hideCalories;
  const day = date === today ? 'today' : `on ${atNoon(date).toLocaleDateString('en-US', date > addDays(today, -7) ? { weekday: 'long' } : { month: 'long', day: 'numeric' })}`;
  const left = goal ? goal - Math.round(kcal) : 0, protein = sum(counted, 'protein');
  const [title, big, about] = hide
    ? [`Protein ${day}`, `${whole(protein)} g`, record.goals.protein ? `Of the ${whole(record.goals.protein)} g you chose.` : 'Calories are hidden.']
    : goal ? [left >= 0 ? `Calories left ${day}` : `Over your goal ${day}`, whole(Math.abs(left)), `${whole(kcal)} so far, of the ${whole(goal)} you chose.`]
      : [`Calories ${day}`, whole(kcal), ''];
  const scale = Math.max(goal ?? 0, kcal) || 1;
  const week = levels(happened.food, weekOf(date), record), low = lowest(week.levels, 3);
  const yesterday = mealsOf(kept(happened.food.filter((r) => r.date === addDays(date, -1))));
  const moved = workoutsOf(happened.sets.filter((s) => s.date === date)), planned = date === today && !record.now ? routineFor(record, date) : undefined, plannedDone = planned && moved.some((w) => w.name === planned.name);
  const tile = (id: string, tone: 'go' | 'sleep' | 'plain', icon: HealthIconName, name: string) => {
    const t = record.numbers.find((n) => n.id === id);
    if (!t) return null;
    const r = id === 'weight' ? latest(happened.numbers.filter((n) => n.date <= date), id) : readings(happened.numbers, id).filter((n) => n.date === date).at(-1);
    return <button key={id} type="button" className="health-tile health-tile-row" onClick={() => onNumber(id)}><Sign tone={tone} icon={icon} /><span><small>{name}</small><b data-none={!r || undefined}>{r ? numberWords(r) : 'Add'}</b></span></button>;
  };
  const macros: [NutrientId & ('protein' | 'carbs' | 'fat'), string, 'lift' | 'go' | 'food'][] = [['protein', 'Protein', 'lift'], ['carbs', 'Carbs', 'go'], ['fat', 'Fat', 'food']];
  return (
    <div className="health-two">
      <div className="health-main">
        <div className="health-day">
          <p>{title}</p>
          <button type="button" aria-label="The day before" title="The day before" onClick={() => onDate(addDays(date, -1))}>‹</button>
          <button type="button" aria-label="The day after" title="The day after" disabled={date >= today} onClick={() => onDate(addDays(date, 1))}>›</button>
          {date !== today && <button type="button" className="health-link" onClick={() => onDate(today)}>Today</button>}
        </div>
        <strong className="health-big">{big}</strong>
        <p className="health-under">{about || <>{counted.length ? 'What you’ve eaten so far.' : 'Nothing written down yet.'} <button type="button" className="health-link" onClick={onGoals}>Set a goal</button> if you want one.</>}</p>
        {!hide && kcal > 0 && <div className="health-mealbar">
          <div aria-hidden="true">{eaten.map((m, i) => <i key={m.key} data-shade={i % 3} style={{ width: `${(sum(m.rows, 'kcal') / scale) * 100}%` }} />)}</div>
          <p>{eaten.map((m) => { const c = sum(m.rows, 'kcal'), share = c / scale; return <span key={m.key} style={{ width: `${share * 100}%` }}>{share > 0.08 ? `${mealTitle(m)}${share > 0.16 ? ` ${whole(c)}` : ''}` : ''}</span>; })}{goal && kcal < goal * 0.88 ? <span data-goal>{whole(goal)}</span> : null}</p>
        </div>}
        <div className="health-tiles">
          {macros.map(([id, name, tone]) => { const g = record.goals[id], n = sum(counted, id); return (
            <button key={id} type="button" className="health-tile" title="Change your goals" onClick={onGoals}><span><b>{name}</b>{g ? <small>of {whole(g)} g</small> : null}</span><strong>{whole(n)} g</strong>{g ? <Bar share={n / g} tone={tone} /> : null}</button>
          ); })}
          {tile('steps', 'go', 'steps', 'Steps')}{tile('sleep', 'sleep', 'moon', 'Slept')}{tile('weight', 'plain', 'scale', 'Weight')}
        </div>
        <Box title="Vitamins and minerals" {...(week.days ? { more: 'See all', onMore: onNutrients } : {})}>
          {week.days ? <><ul className="health-lows">{low.map((l) => <li key={l.nutrient.id}><span>{l.nutrient.name}<small>{Math.round(l.share * 100)}%</small></span><Bar share={l.share} /></li>)}</ul><p className="health-small">The three lowest on an average day this week.</p></>
            : <p className="health-small">Shows how your week looks once there is some food in it.</p>}
        </Box>
      </div>
      <div className="health-side">
        {waiting.map((m) => (
          <section key={m.key} className="health-waiting" aria-label={`${m.name}, not kept yet`}>
            <header><b>{m.photo ? `${m.name}, from your photo` : `${m.name}, from Mobius`}</b>{!hide && <span>about {whole(sum(m.rows, 'kcal'))}</span>}</header>
            <p>{foodsWords(m.rows)}. {m.waiting || (m.photo ? 'The amounts are a guess.' : '')}</p>
            <div><Button onClick={() => onMeal(m.key)}>Edit</Button><Button kind="primary" onClick={() => onKeep(m)}>Keep</Button></div>
          </section>
        ))}
        <Box title="Eaten" {...(yesterday.length ? { more: date === today ? 'Same as yesterday' : 'Same as the day before', onMore: onSameAgain } : {})}>
          {eaten.length ? <ul>{[...eaten].reverse().map((m) => <Line key={m.key} tone={mealIcon(m) === 'cup' ? 'plain' : 'food'} icon={mealIcon(m)} name={mealTitle(m)} about={[timeWords(m.time), m.rows.length > 1 ? m.rows.map((r) => inWords(r.food)).join(', ') : gramsWords(m.rows[0]!)].filter(Boolean).join(', ')} end={hide ? '' : whole(sum(m.rows, 'kcal'))} onOpen={() => onMeal(m.key)} label={`${mealTitle(m)}, ${whole(sum(m.rows, 'kcal'))} calories`} />)}</ul>
            : <p className="health-small">Type what you ate below, or take a photo of it.</p>}
        </Box>
        <Box title="Moved" {...(record.routines.length ? {} : { more: 'Workouts', onMore: onWorkouts })}>
          {planned && !plannedDone || moved.length || record.now ? <ul>
            {record.now && date === today && <Line tone="lift" icon="lift" name={record.now.name} about="Going on now" end={<Button kind="primary" onClick={onWorkouts}>Go on</Button>} />}
            {planned && !plannedDone && <Line tone="lift" icon="lift" name={planned.name} about={`Planned for today, about ${lengthWords(routineMinutes(planned))}`} end={<Button kind="primary" onClick={() => onStart(planned)}>Start</Button>} />}
            {[...moved].reverse().map((w) => { const cardio = isCardio(w, record), s = w.sets[0]!; return <Line key={w.key} tone={cardio ? 'go' : 'lift'} icon={cardio ? 'steps' : 'lift'} name={w.name} about={[timeWords(w.start), cardio ? (s.distance ? `${s.distance} ${s.far}` : '') : `${w.sets.length} sets`].filter(Boolean).join(', ')} end={w.minutes ? lengthWords(w.minutes) : ''} onOpen={() => onWorkout(w.key)} />; })}
          </ul> : <p className="health-small">{dayWords(date, today) === 'Today' ? 'Nothing yet. A walk counts too: type “walked 30 min”.' : 'Nothing written down.'}</p>}
        </Box>
      </div>
    </div>
  );
}
