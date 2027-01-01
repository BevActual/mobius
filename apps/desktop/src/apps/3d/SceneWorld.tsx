import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import type { SceneDoc, SceneObject, Vec3 } from './scene-format';
import { GROWN, type Grown } from './scene-places';
import { FORMS, GROWN_NAMES, HABITS, LOOKS, VILLAGE, WAYS, WIDEST, growsWords, handWords, landWords, pathWords, roughWords, thickWords, villageWords, type Form, type Goes, type Look, type Lost, type World } from './scene-worlds';
import { LightAndWeather, lightWords, type Light } from './ScenePlaces';
import { weatherWords } from './scene-weather';
import { Button, Select, Slider } from '../../ui';

/** What the brush over a place does: clears, plants one kind of thing, or raises and lowers the ground. */
export type Brushing = { way: 'clear' | 'raise' | 'lower' } | { way: 'grow'; what: Grown };
export const brushWords = (b: Brushing): string => ('what' in b ? `Plant ${GROWN[b.what].label.toLowerCase()}` : b.way === 'clear' ? 'Clear what grows' : b.way === 'raise' ? 'Raise the ground' : 'Lower the ground');
const same = (a: Brushing | null, b: Brushing) => !!a && brushWords(a) === brushWords(b);
const metres = (v: number) => (v < 1 ? `${Math.round(v * 100)} cm` : `${Number(v.toPrecision(3))} m`);

/** One rule: its name and what it says in a few words; opened, its settings. */
function Rule({ name, says, open, onOpen, children }: { name: string; says: string; open: boolean; onOpen: () => void; children: ReactNode }) {
  return (
    <section className="scene-rule" data-open={open || undefined}>
      <button type="button" aria-expanded={open} onClick={onOpen}><strong>{name}</strong><span>{says}</span><svg viewBox="0 0 20 20" aria-hidden="true"><path d={open ? 'M5.500 8l4.500 4.500L14.500 8' : 'M8 5.500l4.500 4.500L8 14.500'} /></svg></button>
      {open && <div className="scene-rule-body" role="group" aria-label={name}>{children}</div>}
    </section>
  );
}

/** A place made by rule: what it was asked to be, each rule as a line, and what the person changed on top of them. */
export function PlaceRules({ world, doc, title, open, onOpen, change, light, brushing, onBrushing, brush, onBrush, onDrawPath, onStand, lost, many, houses, problem, onAsk }: {
  world: World; doc: SceneDoc; title: ReactNode; /** The rule that is open. */ open: string | null; onOpen: (rule: string | null) => void;
  change: (fn: (w: World) => void, drag?: string) => void; light: Light;
  brushing: Brushing | null; onBrushing: (b: Brushing | null) => void; /** Metres from the brush's middle to its edge. */ brush: number; onBrush: (r: number) => void;
  /** Draws a path by hand: in place of this one, or one more. */ onDrawPath: (at: number | null) => void; /** Stands something of the scene on the ground. */ onStand: (id: string) => void;
  /** Changes made by hand that have no ground now. */ lost: readonly Lost[]; /** How many of each thing there are. */ many: ReadonlyMap<Grown, number>;
  /** How many houses there was room for. */ houses: number;
  problem: string | null; onAsk?: (words: string) => void;
}) {
  const [words, setWords] = useState('');
  const row = (id: string) => ({ open: open === id, onOpen: () => onOpen(open === id ? null : id) });
  const { land, hand } = world, left = GROWN_NAMES.filter((k) => !world.grows.some((g) => g.what === k)), byHand = handWords(hand, doc.objects);
  const paint = (b: Brushing, label: string) => <Button aria-pressed={same(brushing, b)} onClick={() => onBrushing(same(brushing, b) ? null : b)}>{label}</Button>;
  const size = brushing && <Slider label="Brush" value={brush} min={0.5} max={30} step={0.1} scale="log" format={metres} onChange={onBrush} />;
  const own = doc.objects.filter((o) => !o.place && !o.hidden && o.kind !== 'light' && o.kind !== 'camera' && !hand.yours.some((y) => y.id === o.id)), heads = new Set<string>();
  // A group stands as one: its first thing speaks for it.
  const standable = own.filter((o) => !o.group || (!heads.has(o.group) && !!heads.add(o.group) && !hand.yours.some((y) => doc.objects.find((v) => v.id === y.id)?.group === o.group)));
  const nameOf = (l: Lost) => (l.stand !== undefined ? doc.objects.find((o) => o.id === hand.yours[l.stand!]?.id)?.name ?? 'Something of yours' : `${thingName(l.id ?? '')} you moved`);
  return (
    <div className="scene-inspector scene-world" aria-label={`About ${world.name}`}>
      <div className="scene-title">{title}<p className="muted">{metres(world.wide)} from side to side</p></div>
      {onAsk && <label className="scene-words">
        <textarea rows={2} aria-label="Say what the place should be, or what to change" value={words} maxLength={1000} placeholder="Say what it should be: a pine forest by a lake, low evening sun" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); setWords(''); } }} />
      </label>}
      {problem && <p className="scene-problem" role="alert">{problem}</p>}
      {lost.map((l) => (
        <div key={l.id ?? l.stand} className="scene-lost" role="alert">
          <p>{nameOf(l)} {l.why === 'water' ? 'is under water now.' : 'is beside the place now.'}</p>
          <Button kind="quiet" onClick={() => change((w) => { if (l.stand !== undefined) w.hand.yours.splice(l.stand, 1); else delete w.hand.moved[l.id!]; })}>{l.stand !== undefined ? 'Let it float' : 'Put it back'}</Button>
        </div>
      ))}
      <div className="scene-rules">
        <Rule name="Land" says={landWords(world)} {...row('land')}>
          <Select label="Shape" inline value={land.form} onChange={(v) => change((w) => { w.land.form = v as Form; if ((v === 'bay' || v === 'island') && !w.water) w.water = { level: 0 }; })} choices={(Object.keys(FORMS) as Form[]).map((k) => ({ value: k, label: FORMS[k].label }))} />
          <Slider label="Height" value={land.high} min={0} max={80} step={0.5} format={metres} onChange={(v) => change((w) => { w.land.high = v; }, 'high')} />
          <Slider label="Rough" value={land.rough} min={0} max={1} step={0.05} format={roughWords} onChange={(v) => change((w) => { w.land.rough = v; }, 'rough')} />
          <Slider label="Worn" value={land.worn} min={0} max={1} step={0.05} format={roughWords} onChange={(v) => change((w) => { w.land.worn = v; }, 'worn')} />
          <Slider label="Wide" value={world.wide} min={30} max={WIDEST} step={10} format={metres} onChange={(v) => change((w) => { w.wide = v; }, 'wide')} />
          <div className="scene-row">{paint({ way: 'raise' }, 'Raise')}{paint({ way: 'lower' }, 'Lower')}</div>
          {(brushing?.way === 'raise' || brushing?.way === 'lower') && size}
        </Rule>
        {world.water && <Rule name="Water" says={`Still, ${Math.round(world.water.level * 10) / 10} m up`} {...row('water')}>
          <Slider label="How high" value={world.water.level} min={-10} max={Math.max(10, land.high)} step={0.1} format={(v) => `${v.toFixed(1)} m`} onChange={(v) => change((w) => { if (w.water) w.water.level = v; }, 'level')} />
          <div className="scene-row"><Button kind="quiet" onClick={() => { change((w) => { delete w.water; }); onOpen(null); }}>Take away</Button></div>
        </Rule>}
        {world.paths.map((p, i) => (
          <Rule key={`path ${i}`} name={i ? `Path ${i + 1}` : 'Path'} says={pathWords(p)} {...row(`path ${i}`)}>
            <Select label="Goes" inline value={typeof p.goes === 'string' ? p.goes : ''} onChange={(v) => change((w) => { if (v) w.paths[i]!.goes = v as Goes; })} choices={[...(typeof p.goes === 'string' ? [] : [{ value: '', label: 'As you drew it' }]), ...(Object.keys(WAYS) as Goes[]).map((k) => ({ value: k as string, label: WAYS[k] }))]} />
            <Slider label="Wide" value={p.wide} min={0.5} max={8} step={0.1} format={metres} onChange={(v) => change((w) => { w.paths[i]!.wide = v; }, `path ${i}`)} />
            <div className="scene-row"><Button onClick={() => onDrawPath(i)}>Draw it</Button><Button kind="quiet" onClick={() => { change((w) => { w.paths.splice(i, 1); }); onOpen(null); }}>Take away</Button></div>
          </Rule>
        ))}
        {world.village && <Rule name="Village" says={villageWords(world.village)} {...row('houses')}>
          {houses < world.village.houses && houses > 0 && <p className="muted scene-many">Room for {houses.toLocaleString('en')} of them here.</p>}
          <Slider label="Houses" value={world.village.houses} min={1} max={200} step={1} onChange={(v) => change((w) => { if (w.village) w.village.houses = Math.round(v); }, 'houses')} />
          <Slider label="Apart" value={world.village.apart} min={1} max={30} step={0.5} scale="log" format={metres} onChange={(v) => change((w) => { if (w.village) w.village.apart = v; }, 'houses apart')} />
          <Slider label="Differ" value={world.village.vary} min={0} max={1} step={0.05} format={(v) => (v < 0.1 ? 'Hardly' : v < 0.4 ? 'A little' : v < 0.75 ? 'Some' : 'A lot')} onChange={(v) => change((w) => { if (w.village) w.village.vary = v; }, 'houses differ')} />
          <Slider label="Streets" value={world.village.street} min={1} max={10} step={0.1} format={metres} onChange={(v) => change((w) => { if (w.village) w.village.street = v; }, 'streets')} />
          <Select label="Where" inline value={world.village.near ?? ''} onChange={(v) => change((w) => { if (!w.village) return; delete w.village.at; if (v) w.village.near = v as 'path' | 'water'; else delete w.village.near; })} choices={[{ value: '', label: 'Where it is level' }, { value: 'path', label: 'Beside a path' }, { value: 'water', label: 'By the water' }]} />
          <div className="scene-row"><Button kind="quiet" onClick={() => { change((w) => { delete w.village; }); onOpen(null); }}>Take away</Button></div>
        </Rule>}
        {world.grows.map((g) => {
          const set = (fn: (x: typeof g) => void, drag?: string) => change((w) => { const x = w.grows.find((v) => v.what === g.what); if (x) fn(x); }, drag && `${drag} ${g.what}`);
          return (
            <Rule key={g.what} name={GROWN[g.what].label} says={growsWords(g)} {...row(g.what)}>
              <p className="muted scene-many">{(many.get(g.what) ?? 0).toLocaleString('en')} of them</p>
              <Slider label="How thick" value={g.thick} min={0} max={1} step={0.02} format={thickWords} onChange={(v) => set((x) => { x.thick = v; }, 'thick')} />
              <Slider label="Apart" value={g.apart} min={0.3} max={30} step={0.05} scale="log" format={metres} onChange={(v) => set((x) => { x.apart = v; }, 'apart')} />
              <Slider label="In clumps" value={g.clumps} min={0} max={1} step={0.05} format={(v) => (v < 0.1 ? 'Even' : roughWords(v) === 'Broken' ? 'Very' : v < 0.5 ? 'A little' : 'Yes')} onChange={(v) => set((x) => { x.clumps = v; }, 'clumps')} />
              <Slider label="Size varies" value={g.vary} min={0} max={0.9} step={0.05} format={(v) => `±${Math.round(v * 100)}%`} onChange={(v) => set((x) => { x.vary = v; }, 'vary')} />
              <Select label="Where" inline value={g.near ?? ''} onChange={(v) => set((x) => { if (v) { x.near = v as 'path' | 'water'; x.within ??= HABITS[g.what].within ?? 8; } else { delete x.near; delete x.within; } })} choices={[{ value: '', label: 'Everywhere' }, { value: 'path', label: 'Beside paths' }, { value: 'water', label: 'By the water' }]} />
              {g.near && <Slider label="Within" value={g.within ?? 8} min={1} max={40} step={0.5} format={metres} onChange={(v) => set((x) => { x.within = v; }, 'within')} />}
              <Slider label="Steepest" value={g.steep} min={5} max={80} step={1} format={(v) => `${v}°`} onChange={(v) => set((x) => { x.steep = v; }, 'steep')} />
              <div className="scene-row">{paint({ way: 'grow', what: g.what }, 'Paint more')}<Button kind="quiet" onClick={() => { change((w) => { w.grows = w.grows.filter((x) => x.what !== g.what); }); onOpen(null); }}>Take away</Button></div>
              {brushing?.way === 'grow' && brushing.what === g.what && size}
            </Rule>
          );
        })}
        <Rule name="Weather" says={`${lightWords(light)}, ${LOOKS[world.look].label.toLowerCase()}, ${weatherWords(light.world).toLowerCase()}`} {...row('light')}>
          <LightAndWeather {...light} season={<Select<Look> label="Season" inline value={world.look} onChange={(v) => change((w) => { w.look = v; })} choices={(Object.keys(LOOKS) as Look[]).map((k) => ({ value: k, label: LOOKS[k].label }))} />} />
        </Rule>
        <Rule name="By you" says={byHand.length ? byHand.join(', ').replace(/^./, (c) => c.toUpperCase()) : 'Nothing yet'} {...row('hand')}>
          <p className="muted scene-many">Stays when a rule changes. Click a tree or a house to move it or take it away.</p>
          <div className="scene-row">{paint({ way: 'clear' }, 'Paint a clearing')}</div>
          {brushing?.way === 'clear' && size}
          {!!standable.length && <Select label="Stand on it" inline value="" onChange={(id) => { if (id) onStand(id); }} choices={[{ value: '', label: 'Something of yours…' }, ...standable.map((o) => ({ value: o.id, label: o.group ?? o.name }))]} />}
          <ul className="scene-by-hand">
            {hand.yours.map((y) => <Back key={y.id} name={nameFor(doc.objects, y.id)} onBack={() => change((w) => { w.hand.yours = w.hand.yours.filter((x) => x.id !== y.id); })} />)}
            {Object.keys(hand.moved).map((id) => <Back key={id} name={`${thingName(id)}, moved`} onBack={() => change((w) => { delete w.hand.moved[id]; })} />)}
            {hand.gone.map((id) => <Back key={`gone ${id}`} name={`${thingName(id)}, taken away`} onBack={() => change((w) => { w.hand.gone = w.hand.gone.filter((x) => x !== id); })} />)}
            {!!hand.dabs.length && <Back name="Clearings and planting by brush" onBack={() => change((w) => { w.hand.dabs = []; })} />}
            {!!hand.raised.length && <Back name="Ground raised or lowered" onBack={() => change((w) => { w.hand.raised = []; })} />}
          </ul>
        </Rule>
      </div>
      <div className="scene-row">
        <Button title="The same rules, with what is left to chance another way" onClick={() => change((w) => { w.chance += 1; })}>Another like it</Button>
        <Select label="Add" hideLabel value="" onChange={(v) => {
          if (v === 'houses') { change((w) => { w.village = { ...VILLAGE, houses: Math.max(6, Math.min(40, Math.round(w.wide / 6))) }; }); onOpen('houses'); } else if (v === 'path') { change((w) => { w.paths.push({ goes: w.paths.some((p) => p.goes === 'top') ? 'across' : 'top', wide: 1.8 }); }); onOpen(`path ${world.paths.length}`); } else if (v === 'water') { change((w) => { w.water = { level: Math.round(w.land.high * 0.12 * 10) / 10 }; }); onOpen('water'); } else if (v) { change((w) => { w.grows.push({ what: v as Grown, ...HABITS[v as Grown] }); }); onOpen(v); }
        }} choices={[{ value: '', label: 'Add…' }, ...(world.water ? [] : [{ value: 'water', label: 'Water' }]), { value: 'path', label: 'Path' }, ...(world.village ? [] : [{ value: 'houses', label: 'Village' }]), ...left.map((k) => ({ value: k as string, label: GROWN[k].label }))]} />
      </div>
    </div>
  );
}
const thingName = (id: string) => (id.startsWith('houses') ? 'House' : undefined) ?? GROWN[id.split('_')[0] as Grown]?.label.replace(/ies$/, 'y').replace(/([^s])s$/, '$1').replace(/^Bushe$/, 'Bush') ?? 'Thing';
const nameFor = (objects: readonly SceneObject[], id: string) => { const o = objects.find((v) => v.id === id); return o?.group ?? o?.name ?? 'Something'; };
const Back = ({ name, onBack }: { name: string; onBack: () => void }) => <li><span>{name}</span><Button kind="quiet" aria-label={`Take back: ${name}`} onClick={onBack}>Take back</Button></li>;

/** One tree or stone of a place, chosen: a ring round its foot to drag it by, and what can be done with it. */
export function ThingLayer({ id, at, ground, toScreen, onMove, onGone, onLeave }: {
  id: string; at: Vec3; /** Where the pointer is on the ground, or null beside it. */ ground: (clientX: number, clientY: number) => Vec3 | null; toScreen: (p: Vec3) => [number, number];
  onMove: (to: Vec3) => void; onGone: () => void; onLeave: () => void;
}) {
  const [to, setTo] = useState<Vec3 | null>(null), stop = useRef(() => undefined as void), name = thingName(id).toLowerCase();
  useEffect(() => () => stop.current(), []);
  const press = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    let last: Vec3 | null = null;
    const move = (ev: PointerEvent) => { const p = ground(ev.clientX, ev.clientY); if (p) { last = p; setTo(p); } };
    const end = () => { stop.current(); if (last) onMove(last); };
    stop.current = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); stop.current = () => undefined; setTo(null); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
  };
  const p = to ?? at, ring = Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * Math.PI * 2; return toScreen([p[0] + Math.cos(a) * 0.9, p[1] + Math.sin(a) * 0.9, p[2] + 0.06]); }), c = toScreen(p);
  return (
    <>
      <svg className="scene-thing" aria-label={`The ${name}`}>
        <polygon points={ring.map((q) => q.map((v) => v.toFixed(1)).join()).join(' ')} />
        <circle cx={c[0]} cy={c[1]} r={13} role="button" aria-label={`Move the ${name}`} onPointerDown={press} />
      </svg>
      {!to && <div className="scene-thing-bar" role="toolbar" aria-label={`The ${name}`} style={{ left: c[0], top: c[1] + 26 }}>
        <span>{thingName(id)}: drag to move it</span><Button kind="quiet" onClick={onGone}>Take away</Button><Button kind="quiet" onClick={onLeave}>Done</Button>
      </div>}
    </>
  );
}
