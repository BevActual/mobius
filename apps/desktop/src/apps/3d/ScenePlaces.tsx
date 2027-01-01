import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { SceneDoc, Vec3 } from './scene-format';
import { GROUNDS, mistWords, patterns, type Dab, type GroundLook, type Place } from './scene-places';
import { timeLabel } from '../../common/time/dates';
import { WEATHERS, cloudWords, fallsWords, hourWords, weatherOf, type Weather } from './scene-weather';
import { Button, Segmented, Select, Slider, Switch } from '../../ui';

export interface Light {
  world: SceneDoc['world']; /** The hour its sun and sky are set to; null when they are the person's own. */ hour: number | null;
  onHour: (h: number) => void; onWeather: (w: Weather) => void; /** Clouds, mist, or how much falls. */ onHow: (what: 'clouds' | 'mist' | 'falls', v: number) => void;
}
/** What the time and the weather are, in a few words. */
export const lightWords = ({ hour }: Light): string => (hour === null ? 'Your own light' : hourWords(hour));
export function HourSlider({ hour, onHour }: Pick<Light, 'hour' | 'onHour'>) {
  return <Slider className="scene-time" label="Time" value={hour ?? 12} min={0} max={23.75} step={0.25} format={(v) => (hour === null ? 'Your own' : timeLabel(new Date(2000, 0, 1, Math.floor(v), Math.round((v % 1) * 60))))} onChange={onHour} />;
}
/** The time of day, which sets the sun and the sky, and the weather. `season` is a place's own. */
export function LightAndWeather({ world, hour, onHour, onWeather, onHow, season }: Light & { season?: ReactNode }) {
  return (
    <div className="scene-group scene-light" role="group" aria-label="Time and weather">
      {!season && <strong>Time and weather</strong>}
      <HourSlider hour={hour} onHour={onHour} />
      {season}
      <Segmented<Weather> label="Weather" wide value={weatherOf(world)} onChange={onWeather} choices={(Object.keys(WEATHERS) as Weather[]).map((w) => ({ value: w, label: WEATHERS[w].label }))} />
      {world.falls && <Slider label="How much" value={world.falls.much} min={0.05} max={1} step={0.05} format={(much) => fallsWords({ what: world.falls!.what, much })} onChange={(v) => onHow('falls', v)} />}
      {weatherOf(world) !== 'clear' && <Slider label="Clouds" value={world.clouds ?? 0} min={0.05} max={1} step={0.05} format={cloudWords} onChange={(v) => onHow('clouds', v)} />}
      <Slider label="Mist" value={world.mist ?? 0} min={0} max={1} step={0.05} reset={0} format={mistWords} onChange={(v) => onHow('mist', v)} />
    </div>
  );
}

const LOOKS: Record<GroundLook, string> = { meadow: 'Meadow', rock: 'Rock', sand: 'Sand', snow: 'Snow' };
const metres = (v: number) => (v < 1 ? `${Math.round(v * 100)} cm` : `${Number(v.toPrecision(3))} m`);

/** What grows over the ground: on what, how many and how far apart, and where it was painted. */
export function PlaceInspector({ place, doc, title, change, planting, onPlant, brush, onBrush, light, onGround, onAsk, onStop }: {
  place: Place; doc: SceneDoc; title: ReactNode; change: (fn: (p: Place) => void, drag?: string) => void;
  /** The brush in use: painting more (1), rubbing out (-1), or none. */ planting: 1 | -1 | null; onPlant: (way: 1 | -1 | null) => void;
  /** How wide the brush is: metres from its middle. */ brush: number; onBrush: (r: number) => void; light: Light; onGround: (look: GroundLook) => void; onAsk?: (words: string) => void; onStop: () => void;
}) {
  const [words, setWords] = useState('');
  const grow = patterns(doc), lands = doc.objects.filter((o) => o.kind !== 'light' && o.kind !== 'camera' && !(o.group && grow.has(o.group))), ground = doc.objects.find((o) => o.id === place.on);
  const kinds = place.kinds?.length ?? 1, look = (Object.keys(GROUNDS) as GroundLook[]).find((k) => GROUNDS[k].colour === ground?.material?.colour && !ground.material.texture);
  return (
    <div className="scene-inspector" aria-label={`About ${place.name}`}>
      <div className="scene-title">
        {title}
        <p className="muted">{kinds > 1 ? `${kinds} kinds, scattered over “${ground?.name}”` : `Scattered over “${ground?.name}”`}</p>
      </div>
      <div className="scene-group scene-grow" role="group" aria-label="Where it grows">
        <Select label="Grow on" inline value={place.on} onChange={(id) => change((p) => { p.on = id; if (p.off?.id === id) delete p.off; delete p.paint; })} choices={lands.map((o) => ({ value: o.id, label: o.name }))} />
        <Select label="Keep off" inline value={place.off?.id ?? ''} onChange={(id) => change((p) => { if (id) p.off = { id, by: p.off?.by ?? 1 }; else delete p.off; })} choices={[{ value: '', label: 'Nothing' }, ...lands.filter((o) => o.id !== place.on).map((o) => ({ value: o.id, label: o.name }))]} />
        {place.off && <Slider label="By" value={place.off.by} min={0} max={5} step={0.05} format={metres} onChange={(v) => change((p) => { if (p.off) p.off.by = v; }, 'by')} />}
        <Slider label="How many" value={Math.max(1, place.many)} min={1} max={20_000} step={1} scale="log" format={(v) => Math.round(v).toLocaleString('en')} onChange={(v) => change((p) => { p.many = Math.round(v); }, 'many')} />
        <Slider label="Apart" value={place.apart} min={0.02} max={20} step={0.01} scale="log" format={metres} onChange={(v) => change((p) => { p.apart = v; }, 'apart')} />
        <Slider label="Size varies" value={place.vary} min={0} max={0.9} step={0.05} format={(v) => `±${Math.round(v * 100)}%`} onChange={(v) => change((p) => { p.vary = v; }, 'vary')} />
        <Slider label="Lean" value={place.lean} min={0} max={45} step={1} format={(v) => `${v}°`} onChange={(v) => change((p) => { p.lean = v; }, 'lean')} />
        <Switch label="Fewer on steep ground" checked={!!place.flat} onChange={(on) => change((p) => { if (on) p.flat = true; else delete p.flat; })} />
        <div className="scene-row">
          <Button aria-pressed={planting === 1} onClick={() => onPlant(planting === 1 ? null : 1)}>Paint more</Button>
          <Button aria-pressed={planting === -1} onClick={() => onPlant(planting === -1 ? null : -1)}>Rub out</Button>
        </div>
        {planting && <Slider label="Brush" value={brush} min={0.1} max={20} step={0.05} scale="log" format={metres} onChange={onBrush} />}
        <div className="scene-row">
          <Button kind="quiet" title="The same numbers, standing in other places" onClick={() => change((p) => { p.seed = (p.seed ?? 1) + 1; })}>Scatter again</Button>
          {!!place.paint?.length && <Button kind="quiet" onClick={() => change((p) => { delete p.paint; })}>Clear painting</Button>}
        </div>
      </div>
      <div className="scene-group" role="group" aria-label="The ground">
        <strong>The ground</strong>
        <div className="scene-made" role="group" aria-label="How the ground looks">
          {(Object.keys(LOOKS) as GroundLook[]).map((k) => <button key={k} type="button" aria-pressed={look === k} data-ground={k} onClick={() => onGround(k)}><i aria-hidden="true" />{LOOKS[k]}</button>)}
        </div>
      </div>
      <LightAndWeather {...light} />
      {onAsk && <label className="scene-words scene-group">
        <strong>Or ask for it</strong>
        <textarea rows={2} aria-label="Say what the place should be" value={words} maxLength={1000} placeholder="A pine forest on a hill with a path up it, low evening sun" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); setWords(''); } }} />
      </label>}
      <div className="scene-group"><Button kind="quiet" title="Only the pattern stays, as a group" onClick={onStop}>Stop growing</Button></div>
    </div>
  );
}

/** The brush over the ground: a ring where it would paint, and a dab for every half of it the pointer goes. */
/** Each stroke of a brush has its own number, so that each is one step to take back. */
let strokes = 0;
export function PlantBrush({ name, way, size, onSize, ground, toScreen, onDabs, onLeave, says }: {
  name: string; /** What it does, where that is not painting or rubbing out plants. */ says?: string; way: 1 | -1; /** Metres from its middle to its edge. */ size: number; onSize: (r: number) => void;
  /** Where the pointer is on the ground, or null beside it. */ ground: (clientX: number, clientY: number) => Vec3 | null; toScreen: (p: Vec3) => [number, number];
  onDabs: (dabs: Dab[], drag: string) => void; onLeave: () => void;
}) {
  const [at, setAt] = useState<Vec3 | null>(null);
  const now = useRef({ ground, onDabs, onLeave });
  now.current = { ground, onDabs, onLeave };
  const leave = useRef(() => undefined as void);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); now.current.onLeave(); } };
    window.addEventListener('keydown', key, true);
    const stop = leave;
    return () => { window.removeEventListener('keydown', key, true); stop.current(); };
  }, []);
  const press = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const first = now.current.ground(e.clientX, e.clientY);
    if (!first) return;
    e.preventDefault(); e.stopPropagation();
    // One stroke is one step to take back; what it grows is shown at most ten times a second.
    const drag = `paint ${++strokes}`, r = size;
    let last = first, waiting: Dab[] = [], timer = 0;
    const dab = (p: Vec3) => { waiting.push([Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100, r, way]); last = p; };
    const send = () => { timer = 0; if (waiting.length) { const all = waiting; waiting = []; now.current.onDabs(all, drag); } };
    const move = (ev: PointerEvent) => {
      const p = now.current.ground(ev.clientX, ev.clientY);
      setAt(p);
      if (!p || Math.hypot(p[0] - last[0], p[1] - last[1]) < r / 2) return;
      dab(p);
      if (!timer) timer = window.setTimeout(send, 100);
    };
    const end = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.clearTimeout(timer); leave.current = () => undefined; send(); };
    leave.current = () => { waiting = []; end(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    dab(first); send();
  };
  const ring = at && Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2; return toScreen([at[0] + Math.cos(a) * size, at[1] + Math.sin(a) * size, at[2] + 0.02]); });
  const c = at && toScreen(at), low = ring && Math.max(...ring.map((p) => p[1]));
  const words = says ?? (way > 0 ? `Paint where ${name} grows` : `Rub out ${name}`);
  return (
    <svg className="scene-plant" aria-label={words} onPointerMove={(e) => setAt(ground(e.clientX, e.clientY))} onPointerLeave={() => setAt(null)} onPointerDown={press}
      onWheel={(e) => { if (e.shiftKey || e.ctrlKey) { e.stopPropagation(); onSize(Math.min(20, Math.max(0.1, Math.round(size * (e.deltaY + e.deltaX < 0 ? 1.15 : 1 / 1.15) * 100) / 100))); } }}>
      <rect width="100%" height="100%" />
      {ring && c && low !== null && <><polygon points={ring.map((p) => p.map((v) => v.toFixed(1)).join()).join(' ')} data-way={way} /><circle cx={c[0]} cy={c[1]} r={3} /><text x={c[0]} y={low + 24} textAnchor="middle">{words}</text></>}
    </svg>
  );
}
