/** A game's light: its sky, chosen from small pictures and seen in the game before it is taken, and the sun in it. */
import { useEffect, useRef } from 'react';
import { Switch } from '../../ui';
import { LIGHTS, lightOf, type Sky } from './play-format';
import { inPlaceOf, SKIES, skyOf, sunFrom, sunHigh } from './play-skies';
import { Amount, ColourOf, rounded } from './PlayPanels';

const PICTURES = Object.fromEntries(Object.entries(import.meta.glob<string>('../../assets/skies/*.webp', { eager: true, query: '?url', import: 'default' })).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -5), url]));
/** How long one rests on a sky before it is seen in the game, in milliseconds. */
const RESTS = 200;
const PAINTED = 'Painted';
const ALL = [
  ...SKIES.map((s) => ({ id: s.id, name: s.name, group: s.group, sky: { real: s.id } as Sky, look: `url("${PICTURES[s.id]}") center / cover` })),
  ...LIGHTS.map((l) => ({ id: l.id, name: l.name, group: PAINTED, sky: l.sky, look: `linear-gradient(${l.sky.top}, ${l.sky.middle} 45%, ${l.sky.horizon} 75%, ${l.sky.below} 80%)` })),
];
const GROUPS = [...new Set(ALL.map((s) => s.group))];
const often = (v: number) => `${Math.round(v * 100)}%`;

export function Light({ sky, facing, onHandle, onSky, onTry }: { sky: Sky | undefined; /** The way one faces at the start, beside which the sun is said to stand. */ facing: number | undefined; /** The sun can be dragged in the picture for as long as this is open. */ onHandle: (on: boolean) => void; onSky: (sky: Sky) => void; /** It is looked at in the game, and nothing is changed by it. */ onTry: (sky: Sky | null) => void }) {
  const is = lightOf(sky), now = skyOf(sky), { sun } = now;
  const wait = useRef<number | undefined>(undefined), leave = useRef(onTry);
  leave.current = onTry;
  const rest = (to: Sky | null) => { window.clearTimeout(wait.current); wait.current = window.setTimeout(() => leave.current(to), RESTS); };
  useEffect(() => () => { window.clearTimeout(wait.current); leave.current(null); }, []);
  useEffect(() => { onHandle(true); return () => onHandle(false); }, [onHandle]);
  const set = (to: Sky) => onSky({ ...sky, ...to }), shine = (to: Sky['sun']) => set({ sun: { ...sky?.sun, ...to } });
  return (
    <>
      <div className="play-skies" onPointerLeave={() => rest(null)}>
        {GROUPS.map((group) => (
          <section key={group} aria-label={group}><h3>{group}</h3>
            <div>{ALL.filter((s) => s.group === group).map((s) => <button key={s.id} type="button" aria-pressed={s.id === is} onPointerEnter={() => rest(inPlaceOf(sky, s.sky))} onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) rest(inPlaceOf(sky, s.sky)); }} onBlur={() => rest(null)}
              onClick={() => { window.clearTimeout(wait.current); onSky(inPlaceOf(sky, s.sky)); }}><i style={{ background: s.look }} /><span>{s.name}</span></button>)}</div>
          </section>
        ))}
      </div>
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
      <Switch label="Light bounces off things" detail="Lights a room through its window. Off is faster." checked={now.bounces} onChange={(bounces) => { const { bounces: _, ...rest } = sky ?? {}; onSky(bounces ? rest : { ...rest, bounces }); }} />
    </>
  );
}
