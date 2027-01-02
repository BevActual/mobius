/** The cards of what goes on wheels and of the road it goes on: sentences whose words are pressed, and the few numbers. */
import { useId } from 'react';
import { Button, Switch } from '../../ui';
import { nameOf, type Game, type Patch, type Stroke } from './play-format';
import { DRIVE, GRIPS, KG, QUICK, RACE, SLIDES, SURFACES, WHO, againstWords, changeRoad, gripWords, laneWords, onFoot, racers, removeRoad, wheelWords, wheelsOf, whoOf, wordOf, type Drive, type RoadAt, type Who, type Word } from './play-drive';
import { Amount, Pick, rounded } from './PlayPanels';

const choices = (all: readonly Word[]) => all.map((w) => [w.id, w.words] as const);

/** One on wheels: who drives it, and how it goes. It is for all of its kind. */
export function CarPanel({ game: g, kind, onWho, onDrive, onWeight }: { game: Game; kind: string; onWho: (who: Who) => void; onDrive: (to: Partial<Drive>) => void; onWeight: (kg: number) => void }) {
  const k = g.kinds.get(kind), d = { ...DRIVE, ...k?.drive }, who = whoOf(g, kind), goes = who !== 'stands';
  // Who one drives oneself can only be left when there is somebody to be on foot.
  const can = (Object.keys(WHO) as Who[]).filter((w) => w === who || who !== 'you' || onFoot(g)).filter((w) => w !== 'enter' || w === who || who === 'you' || !g.kinds.get(g.file.play)?.drive || onFoot(g));
  const set = (key: 'quick' | 'grip' | 'slides', all: readonly Word[]) => (id: string) => onDrive({ [key]: all.find((w) => w.id === id)!.is });
  const wheel = { you: ['You', 'drive', 'it.'], enter: ['You can', 'get in and out', 'of it.'], itself: ['It', 'drives by itself', 'along the nearest road.'], stands: ['It', 'only stands there', '.'] }[who];
  return (
    <div className="play-group play-car" role="group" aria-label={`How the ${nameOf(g, kind).toLowerCase()} goes`}>
      <div className="play-says"><p>
        {wheel[0]} <Pick label="Who drives it" value={who} shown={wheel[1]!} choices={can.map((w) => [w, WHO[w]] as const)} onPick={onWho} />{wheel[2] === '.' ? '.' : ` ${wheel[2]}`}
        {goes && <> It is <Pick label="It is" value={wordOf(QUICK, d.quick).id} choices={choices(QUICK)} onPick={set('quick', QUICK)} />, it grips <Pick label="It grips" value={wordOf(GRIPS, d.grip).id} choices={choices(GRIPS)} onPick={set('grip', GRIPS)} /> and it <Pick label="In a sharp bend it" value={wordOf(SLIDES, d.slides).id} choices={choices(SLIDES)} onPick={set('slides', SLIDES)} /> in a sharp bend.</>}
      </p></div>
      {goes && <>
        <Amount label="Top speed" value={Math.round(d.speed * 3.6)} min={20} max={300} step={5} scale="log" format={(v) => `${Math.round(v)} km/h`} onSet={(v) => onDrive({ speed: rounded(v / 3.6, 10) })} />
        <Amount label="Grip" value={d.grip} min={0.3} max={1.6} step={0.05} format={gripWords} onSet={(v) => onDrive({ grip: rounded(v) })} />
        <Amount label="Weight" value={k?.body?.kg ?? KG} min={100} max={10000} step={50} scale="log" format={(v) => `${Math.round(v)} kg`} onSet={(v) => onWeight(Math.round(v / 50) * 50)} />
        <p className="play-fact"><span>Wheels</span><span className="muted">{wheelWords(wheelsOf(k))}</span></p>
      </>}
    </div>
  );
}

/** The road that is chosen: what it is made of, how wide it is, and the race along it. */
export function RoadPanel({ game: g, at, road, onChange, onCar }: { game: Game; at: RoadAt; road: Stroke; onChange: (patch: Patch) => void; /** Gives the game a car to drive. */ onCar: () => void }) {
  const name = useId(), race = road.race, laps = race?.laps ?? RACE.laps, flags = race?.flags ?? RACE.flags, others = race?.others ?? [];
  const set = (change: (s: Stroke) => void) => onChange(changeRoad(g, at, change));
  const drives = !!g.kinds.get(g.file.play)?.drive;
  const numbers = (from: number, to: number, one: string, many: string) => Array.from({ length: to - from + 1 }, (_, i) => [String(from + i), from + i === 1 ? one : `${from + i} ${many}`] as const);
  return (
    <div className="play-inspector" aria-label="This road">
      <fieldset className="play-made"><legend className="sr-only">What it is made of</legend>
        {SURFACES.map((s) => <label key={s.id}><input type="radio" name={name} checked={(road.of ?? 'asphalt') === s.id} onChange={() => set((r) => { if (s.id === 'asphalt') delete r.of; else r.of = s.id; })} /><span data-of={s.id} />{s.name}</label>)}
      </fieldset>
      <Amount label="Width" value={road.wide ?? 2} min={3} max={16} step={0.5} format={(v) => `${rounded(v, 10)} m, ${laneWords(v)}`} onSet={(wide) => set((r) => { r.wide = wide; })} />
      <Switch label="Ends where it begins" checked={!!road.round} disabled={road.along.length < 3} onChange={(on) => set((r) => { if (on) r.round = true; else delete r.round; })} />
      <div className="play-says" role="group" aria-label="The race along it">
        {race ? <p>It is a race of <Pick label="Laps" value={road.round ? String(laps) : 'way'} choices={[...(road.round ? numbers(1, 10, 'one lap', 'laps') : [['way', 'one way'] as const]), ['none', 'no race'] as const]} onPick={(v) => set((r) => { if (v === 'none') delete r.race; else if (v !== 'way') r.race = { ...r.race, laps: Number(v) }; })} /> past <Pick label="Flags on the way" value={String(flags)} choices={numbers(0, 12, 'one flag', 'flags').map(([v, l]) => [v, v === '0' ? 'no flags' : l] as const)} onPick={(v) => set((r) => { r.race = { ...r.race, flags: Number(v) }; })} />, against <Pick label="Against" value={String(others.length)} choices={numbers(0, 7, 'one other', 'others').map(([v, l]) => [v, v === '0' ? 'nobody' : v === '1' && others.length === 1 ? againstWords(g, others) : l] as const)} onPick={(v) => set((r) => { const many = Number(v); r.race = { ...r.race, others: many <= others.length ? others.slice(0, many) : [...others, ...racers(g, many).slice(others.length)] }; })} />.</p>
          : <p>There is <Pick label="The race along it" value="none" choices={[['none', 'no race'], ['race', 'a race']]} onPick={(v) => { if (v === 'race') set((r) => { r.race = { ...RACE, others: racers(g, 2) }; }); }} /> on it.</p>}
        {race && !drives && <p className="muted">It begins once you drive a car.</p>}
      </div>
      <div className="play-buttons">{!drives && <Button onClick={onCar}>Drive a car</Button>}<Button danger onClick={() => onChange(removeRoad(g, at))}>Delete</Button></div>
      <p className="muted">Drag a point to bend it, or beside it to draw another road.</p>
    </div>
  );
}
