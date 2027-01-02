/** A game's light: its sky, chosen from small pictures and seen in the game before it is taken or made by rule, and the sun in it. */
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, IconButton, Switch } from '../../ui';
import { LIGHTS, lightOf, type Sky } from './play-format';
import { atTime, clock, inPlaceOf, little, MADE, madeFrom, share, SKIES, skyOf, sunFrom, sunHigh, USUAL, windy } from './play-skies';
import { Amount, ColourOf, rounded } from './PlayPanels';

const PICTURES = Object.fromEntries(Object.entries(import.meta.glob<string>('../../assets/skies/*.webp', { eager: true, query: '?url', import: 'default' })).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -5), url]));
/** How long one rests on a sky before it is seen in the game, in milliseconds. */
const RESTS = 200;
const PAINTED = 'Painted';
const ALL = [
  ...SKIES.map((s) => ({ id: s.id, name: s.name, group: s.group, sky: { real: s.id } as Sky, look: `url("${PICTURES[s.id]}") center / cover` })),
  ...LIGHTS.map((l) => ({ id: l.id, name: l.name, group: PAINTED, sky: l.sky, look: `linear-gradient(${l.sky.top}, ${l.sky.middle} 45%, ${l.sky.horizon} 75%, ${l.sky.below} 80%)` })),
];
interface Shown { id: string; name: string; sky: Sky; look: string }
const STARTS: readonly Shown[] = MADE.map((m) => ({ id: m.id, name: m.name, sky: { made: m.made }, look: `url("${PICTURES[`made-${m.id}`]}") center / cover` }));
/** The day from midnight to midnight, as its sky is. */
const DAY = 'linear-gradient(90deg, #0f1a33, #1b2a52 20%, #e08a4c 26%, #9cc4ec 34%, #5b93d6 50%, #9cc4ec 67%, #e08a4c 74%, #1b2a52 80%, #0f1a33)';
const BACK = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5.500 7.500 10l4.500 4.500" /></svg>, AGAIN = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15 10a5 5 0 1 1-1.600-3.700M13.800 3.500v3h-3" /></svg>;
const GROUPS = [...new Set(ALL.map((s) => s.group))];
const often = (v: number) => `${Math.round(v * 100)}%`;

export function Light({ sky, facing, onHandle, onSky, onTry }: { sky: Sky | undefined; /** The way one faces at the start, beside which the sun is said to stand. */ facing: number | undefined; /** The sun can be dragged in the picture for as long as this is open. */ onHandle: (on: boolean) => void; onSky: (sky: Sky) => void; /** It is looked at in the game, and nothing is changed by it. */ onTry: (sky: Sky | null) => void }) {
  const [making, setMaking] = useState(!!sky?.made);
  const is = lightOf(sky), now = skyOf(sky), { sun } = now;
  const wait = useRef<number | undefined>(undefined), leave = useRef(onTry);
  leave.current = onTry;
  const rest = (to: Sky | null) => { window.clearTimeout(wait.current); wait.current = window.setTimeout(() => leave.current(to), RESTS); };
  useEffect(() => () => { window.clearTimeout(wait.current); leave.current(null); }, []);
  useEffect(() => { onHandle(true); return () => onHandle(false); }, [onHandle]);
  const set = (to: Sky) => onSky({ ...sky, ...to }), shine = (to: Sky['sun']) => set({ sun: { ...sky?.sun, ...to } });
  const few = (all: readonly Shown[], pressed: string | null, label: string, become: (to: Sky) => Sky): ReactNode => (
    <section aria-label={label}><h3>{label}</h3>
      <div>{all.map((s) => <button key={s.id} type="button" aria-pressed={s.id === pressed} onPointerEnter={() => rest(become(s.sky))} onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) rest(become(s.sky)); }} onBlur={() => rest(null)}
        onClick={() => { window.clearTimeout(wait.current); onSky(become(s.sky)); }}><i style={{ background: s.look }} /><span>{s.name}</span></button>)}</div>
    </section>
  );
  const bounces = <Switch label="Light bounces off things" detail="Lights a room through its window. Off is faster." checked={now.bounces} onChange={(on) => { const { bounces: _, ...rest } = sky ?? {}; onSky(on ? rest : { ...rest, bounces: on }); }} />;
  if (making) {
    const made = sky?.made, m = { ...USUAL, ...made }, be = (to: Partial<typeof m>) => set({ made: { ...made, ...to } });
    return (
      <>
        <div className="play-own-sky"><IconButton label="All skies" icon={BACK} onClick={() => { rest(null); setMaking(false); }} /><h3>Your sky</h3></div>
        {/* The sun stays on the side it is on. */}
        <div className="play-skies" onPointerLeave={() => rest(null)}>{few(STARTS, madeFrom(made), 'Start from', (to) => inPlaceOf(sky, sky ? { ...to, sun: { from: Math.round(now.sun.from) } } : to))}</div>
        {made && sky && <>
          <div className="play-group">
            <h3>Sun and moon</h3>
            <Amount label="Time of day" value={m.time} min={0} max={24} step={0.05} tint={DAY} format={clock} onSet={(time) => onSky(atTime(sky, time))} />
            <Amount label="Where it stands" value={((now.sun.from % 360) + 360) % 360} min={0} max={359} step={1} format={(v) => sunFrom(v, facing)} onSet={(from) => shine({ from })} />
          </div>
          <div className="play-group">
            <h3>Clouds</h3>
            <Amount label="How many" value={m.clouds} min={0} max={1} step={0.01} format={share} onSet={(clouds) => be({ clouds: rounded(clouds) })} />
            <Amount label="How tall" value={m.tall} min={0.3} max={8} step={0.1} scale="log" format={(v) => `${rounded(v, 10)} km`} onSet={(tall) => be({ tall: rounded(tall, 10) })} />
            <Amount label="How low" value={m.low} min={0.3} max={5} step={0.1} scale="log" format={(v) => `${rounded(v, 10)} km up`} onSet={(low) => be({ low: rounded(low, 10) })} />
            <Amount label="Thin high ones" value={m.thin} min={0} max={1} step={0.01} format={little} onSet={(thin) => be({ thin: rounded(thin) })} />
            <Button disabled={m.clouds + m.thin === 0} onClick={() => be({ seed: (m.seed * 7 + 3) % 997 })}>{AGAIN}Other clouds</Button>
          </div>
          <div className="play-group">
            <h3>Air</h3>
            <Amount label="Haze" value={m.haze} min={0} max={1} step={0.01} format={little} onSet={(haze) => be({ haze: rounded(haze) })} />
            <Amount label="Wind" value={m.wind} min={0} max={1} step={0.01} format={windy} onSet={(wind) => be({ wind: rounded(wind) })} />
            <Amount label="Light from the sky" value={now.strength} min={0} max={2} step={0.05} format={often} onSet={(v) => set({ strength: rounded(v) })} />
          </div>
        </>}
        {bounces}
      </>
    );
  }
  return (
    <>
      <Button onClick={() => { rest(null); setMaking(true); }}>{sky?.made ? 'Change your sky' : 'Make your own sky'}</Button>
      <div className="play-skies" onPointerLeave={() => rest(null)}>
        {GROUPS.map((group) => <Fragment key={group}>{few(ALL.filter((s) => s.group === group), is, group, (to) => inPlaceOf(sky, to))}</Fragment>)}
      </div>
      {!sky?.made && <>
      <div className="play-group">
        <h3>Sun</h3>
        <Amount label="How high it is" value={sun.height} min={2} max={89} step={1} format={sunHigh} onSet={(height) => shine({ height })} />
        <Amount label="Where it stands" value={((sun.from % 360) + 360) % 360} min={0} max={359} step={1} format={(v) => sunFrom(v, facing)} onSet={(from) => shine({ from })} />
        <Amount label="Sunlight" value={sun.strength} min={0} max={2} step={0.05} format={often} onSet={(v) => shine({ strength: rounded(v) })} />
        <div className="play-surface"><span>Color</span><div><ColourOf label="Color of the sunlight" value={sun.colour} onSet={(colour) => shine({ colour })} /></div></div>
      </div>
      <div className="play-group">
        <h3>Air</h3>
        <Amount label="Light from the sky" value={now.strength} min={0} max={2} step={0.05} format={often} onSet={(v) => set({ strength: rounded(v) })} />
        <Amount label="How far you see" value={now.clear} min={30} max={2000} step={10} scale="log" format={(v) => `${Math.round(v)} m`} onSet={(v) => set({ clear: Math.round(v / 10) * 10 })} />
      </div>
      </>}
      {bounces}
    </>
  );
}
