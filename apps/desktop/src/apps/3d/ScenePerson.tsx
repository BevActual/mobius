import { useEffect, useState, type ReactNode } from 'react';
import type { SceneObject } from './scene-format';
import { HairLines } from './SceneHair';
import { WAYS, type Hair, type HairWay } from './scene-hair';
import { LOOKS, lookNamed } from './scene-express';
import { withLook } from './PersonLook';
import { AS_MADE, CUTS, MOODS, NEW_STRANDS, PARTS, STARTERS, STRANDS, WORN, cutNamed, dressed, grown, lookOf, ourPicture, startFrom, toneOf, wornOf, type EyeColour, type Mood, type Person, type Tone } from './scene-people';
import { Button, Segmented, Select, Slider, Switch } from '../../ui';

const NONE = 'none', OWN_LOOK = 'own';
const TONES: { value: Tone; label: string }[] = [{ value: 'light', label: 'Light' }, { value: 'tan', label: 'Tan' }, { value: 'dark', label: 'Dark' }];
const EYES: { value: EyeColour; label: string }[] = [{ value: 'brown', label: 'Brown' }, { value: 'blue', label: 'Blue' }, { value: 'green', label: 'Green' }, { value: 'grey', label: 'Gray' }];
const named = (kind: Parameters<typeof wornOf>[0]) => wornOf(kind).map((value) => ({ value, label: WORN[value]!.name }));
const part = (v: number) => `${Math.round(v * 100)}%`;

type SetPerson = (more: Partial<Person>, drag?: string) => void;
/** The sliders of one part of it (`PARTS`), and whether its two sides go together. */
export function PartSliders({ p, id, apart, onApart, set, short = false }: { /** Under its part's name, a slider need not say it again. */ short?: boolean; p: Person; id: string; apart: boolean; onApart: (apart: boolean) => void; set: SetPerson }) {
  const g = PARTS[id]!, on = g.on, now = p[on] ?? {}, touched = touchedIn(p, id), sided = Object.values(g.has).some((s) => s.sides);
  const give = (k: string, v: number, both: string[] = []) => { const next = Object.fromEntries(Object.entries(now).filter(([x]) => x !== k && !both.includes(x))); if (v || k.includes(':')) next[k] = v; set({ [on]: next }, k); };
  return <>
    {Object.entries(g.has).flatMap(([k, s]) => (s.sides && apart ? (['l', 'r'] as const).map((side) => ({ k: `${k}:${side}`, name: `${s.name}, ${side === 'l' ? 'left' : 'right'}`, v: now[`${k}:${side}`] ?? now[k] ?? 0, up: s.up, both: [] as string[] })) : [{ k, name: s.name, v: now[k] ?? now[`${k}:l`] ?? 0, up: s.up, both: [`${k}:l`, `${k}:r`] }]))
      .map((s) => <Slider key={s.k} label={short ? called(g.name, s.name) : s.name} value={s.v} min={s.up ? 0 : -1} max={1} step={0.02} origin={0} reset={0} format={part} onChange={(v) => give(s.k, v, s.both)} />)}
    {sided && <label className="scene-line"><span>Both sides together</span><Switch label="Both sides together" checked={!apart} onChange={(v) => onApart(!v)} /></label>}
    {touched.length > 0 && <Button onClick={() => set({ [on]: Object.fromEntries(Object.entries(now).filter(([k]) => !touched.includes(k))) })}>Put back as it was</Button>}
  </>;
}
const called = (of: string, name: string) => { const rest = name.startsWith(`${of} `) ? name.slice(of.length + 1) : name; return `${rest[0]!.toUpperCase()}${rest.slice(1)}`; };
/** Those of its sliders that are not where they began. */
export const touchedIn = (p: Person, id: string) => Object.keys(p[PARTS[id]!.on] ?? {}).filter((k) => k.replace(/:[lr]$/, '') in PARTS[id]!.has);
/** The parts of a body or a face, one open at a time, each with its few sliders. */
function PartsOfIt({ p, on, set }: { p: Person; on: 'build' | 'face'; set: SetPerson }) {
  const [open, setOpen] = useState<string | null>(null), [apart, setApart] = useState(false);
  return (
    <div className="scene-group" role="group" aria-label={on === 'build' ? 'Parts of the body' : 'Parts of the face'}>
      {Object.entries(PARTS).filter(([, g]) => g.on === on).map(([id, g]) => {
        const touched = touchedIn(p, id);
        return (
          <details key={id} className="scene-part" data-apart={(Object.values(g.has).some((s) => s.sides) && apart) || undefined} open={open === id}>
            <summary onClick={(e) => { e.preventDefault(); setOpen(open === id ? null : id); setApart(touched.some((k) => k.includes(':'))); }}>{g.name}{touched.length > 0 && <span className="scene-part-touched">Changed</span>}</summary>
            {open === id && <PartSliders p={p} id={id} apart={apart} onApart={setApart} set={set} />}
          </details>
        );
      })}
    </div>
  );
}
/** Faces to start from, and a mix of two. */
function FacesOfIt({ p, set, onPerson }: { p: Person; set: (more: Partial<Person>, drag?: string) => void; onPerson: (p: Person) => void }) {
  const real = p.real, [first, second] = real?.faces ?? [];
  const pick = (face: number) => STARTERS.findIndex((s) => s.person.real!.faces[0]!.face === face);
  const mixing = second ? second.share / (first!.share + second.share) : 0;
  return (
    <div className="scene-group" role="group" aria-label="Start from a face">
      <div className="scene-faces">
        {STARTERS.map((s, i) => <button key={s.name} type="button" aria-label={s.name} title={s.name} aria-pressed={first !== undefined && pick(first.face) === i} onClick={() => onPerson(startFrom(p, s.person))}><img src={ourPicture(`people:start-${i + 1}`) as string} alt="" draggable={false} /></button>)}
      </div>
      <Button onClick={() => set({ real: { skin: 0.3, ...real, faces: [{ face: 100 + Math.floor(Math.random() * 1e6), share: 1 }] } })}>Another face</Button>
      {real && first && <>
        <Select label="Mix with" value={second ? String(second.face) : NONE} choices={[{ value: NONE, label: 'Nobody' }, ...(second && pick(second.face) < 0 ? [{ value: String(second.face), label: 'Another face' }] : []), ...STARTERS.filter((s) => s.person.real!.faces[0]!.face !== first.face).map((s) => ({ value: String(s.person.real!.faces[0]!.face), label: s.name }))]}
          onChange={(v) => set({ real: { ...real, faces: v === NONE ? [{ face: first.face, share: 1 }] : [{ face: first.face, share: 0.5 }, { face: Number(v), share: 0.5 }] } })} />
        {second && <Slider label="How much" value={mixing} min={0.02} max={0.98} step={0.02} reset={0.5} format={part} onChange={(v) => set({ real: { ...real, faces: [{ face: first.face, share: 1 - v }, { face: second.face, share: v }] } }, 'mix')} />}
      </>}
    </div>
  );
}

/** How old, tall, heavy and strong it is. */
export function BodyOf({ p, set, skin = false }: { p: Person; set: SetPerson; skin?: boolean }) {
  return (
    <div className="scene-group" role="group" aria-label="Body">
      <Slider label="Age" value={p.age} min={18} max={90} step={1} onChange={(age) => set({ age }, 'age')} />
      <Slider label="Height" value={p.height} min={1.4} max={2.1} step={0.01} format={(v) => `${v.toFixed(2)} m`} onChange={(height) => set({ height }, 'height')} />
      <Slider label="Weight" value={p.weight} min={0} max={1} step={0.01} reset={0.5} format={part} onChange={(weight) => set({ weight }, 'weight')} />
      <Slider label="Muscle" value={p.muscle} min={0} max={1} step={0.01} reset={0.5} format={part} onChange={(muscle) => set({ muscle }, 'muscle')} />
      <Slider label="Sex" value={p.sex} min={0} max={1} step={0.01} format={(v) => (v <= 0.2 ? 'Woman' : v >= 0.8 ? 'Man' : 'Between')} onChange={(sex) => set({ sex }, 'sex')} />
      {skin && (p.real ? <Slider label="Skin" value={p.real.skin} min={0} max={1} step={0.01} format={part} onChange={(skin) => set({ tone: toneOf(skin), real: { ...p.real!, skin } }, 'skin')} /> : <Select label="Skin" value={p.tone} choices={TONES} onChange={(v) => set({ tone: v as Tone })} />)}
    </div>
  );
}
/** Its hair: a style, or strand by strand. `swatch`: how its color is picked, when that is not the person's own. */
export function HairOf({ p, set, onPerson, swatch }: { p: Person; set: SetPerson; onPerson: (p: Person) => void; swatch: ReactNode }) {
  const now = { ...NEW_STRANDS, ...p.hair?.strands }, give = (strands: Omit<Hair, 'colour'>, drag?: string) => set({ hair: { ...p.hair!, strands } }, drag);
  return (
    <>
      <div className="scene-worn">
        <Select label="Hair" value={p.hair?.style ?? NONE} choices={[{ value: NONE, label: 'None' }, ...named('hair'), { value: STRANDS, label: 'Strand by strand' }]} onChange={(v) => { const { hair, ...rest } = p; onPerson(v === NONE ? rest : { ...rest, hair: { style: v, colour: hair?.colour ?? '#4a3527', ...(v === STRANDS ? { strands: NEW_STRANDS } : {}) } }); }} />
        {p.hair && (swatch === null ? <input type="color" aria-label="Color of the hair" title="Color" value={p.hair.colour} onChange={(e) => set({ hair: { ...p.hair!, colour: e.target.value } }, 'hair colour')} /> : swatch)}
      </div>
      {p.hair && grown(p) && <>
        <div className="scene-worn"><Select label="Cut" value={cutNamed(now) ?? NONE} choices={[...(cutNamed(now) ? [] : [{ value: NONE, label: 'Your own' }]), ...Object.entries(CUTS).map(([value, c]) => ({ value, label: c.name }))]} onChange={(v) => { if (v !== NONE) set({ hair: { ...p.hair!, strands: CUTS[v]!.hair } }); }} /></div>
        <div className="scene-worn"><Select label="Worn" value={now.way ?? NONE} choices={[{ value: NONE, label: 'As it grows' }, ...Object.entries(WAYS).map(([value, label]) => ({ value, label }))]} onChange={(v) => { const { way: _way, ...rest } = now; give(v === NONE ? rest : { ...rest, way: v as HairWay }); }} /></div>
        <Slider label="Sides and back" value={now.sides ?? 1} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => { const { sides: _sides, ...rest } = now; give(v < 1 ? { ...rest, sides: v } : rest, 'hair sides'); }} />
        {(now.way === 'side' || (!now.way && now.long >= 0.07)) && <Slider label="Parting" value={now.part ?? 0.3} min={-1} max={1} step={0.01} format={(v) => (Math.abs(v) < 0.05 ? 'Middle' : `${Math.round(Math.abs(v) * 100)}% ${v > 0 ? 'left' : 'right'}`)} onChange={(part) => give({ ...now, part }, 'hair part')} />}
        <HairLines hair={now} most={1.2} change={(to, drag) => give({ ...now, ...to }, drag)} />
      </>}
    </>
  );
}

/** A whole person in the Inspector: its build, its face, and what it wears. */
export function PersonInspector({ name, title, person: p, things, onPerson, onColour, onFace, onLeave, onShape }: {
  /** Opens the person maker. */ onShape?: () => void;
  name: string; /** Its name, to change in place. */ title: ReactNode; person: Person; /** Its parts as they are now, for their colors. */ things: readonly SceneObject[];
  /** The view goes to its face, or back to all of it. */ onFace: (face: boolean) => void; onLeave: () => void; onPerson: (p: Person, drag?: string) => void; onColour: (part: string, colour: string) => void;
}) {
  const [tab, setTab] = useState<'body' | 'face' | 'wears'>('body');
  useEffect(() => onLeave, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (more: Partial<Person>, drag?: string) => onPerson({ ...p, ...more }, drag);
  const colour = (what: string, label: string) => {
    const now = things.find((o) => o.person?.part === what)?.material?.colour ?? AS_MADE;
    return <input type="color" aria-label={`Color of the ${label.toLowerCase()}`} title="Color (white leaves it as it is made)" value={now} onChange={(e) => onColour(what, e.target.value)} />;
  };
  /** One of a kind of thing to wear; `none` when it may be left off. */
  const wears = (label: string, kinds: readonly ('top' | 'bottom' | 'outfit' | 'shoes' | 'hat')[], none?: string) => {
    const now = p.wear.find((w) => kinds.includes(WORN[w.what]!.kind as 'top')), rest = p.wear.filter((w) => w !== now);
    return (
      <div className="scene-worn">
        <Select label={label} value={now?.what ?? NONE} choices={[...(none ? [{ value: NONE, label: none }] : []), ...kinds.flatMap(named)]} onChange={(v) => set({ wear: dressed(v === NONE ? rest : [...rest, { what: v }]) })} />
        {now && colour(now.what, WORN[now.what]!.name)}
      </div>
    );
  };
  const outfit = p.wear.some((w) => WORN[w.what]!.kind === 'outfit');
  return (
    <div className="scene-inspector" aria-label={name}>
      <div className="scene-title">{title}<span className="muted">Person</span></div>
      {onShape && <Button onClick={onShape}>Shape it by hand…</Button>}
      <Segmented<'body' | 'face' | 'wears'> label="Body, face or clothes" wide value={tab} onChange={(to) => { if ((to === 'face') !== (tab === 'face')) onFace(to === 'face'); setTab(to); }} choices={[{ value: 'body', label: 'Body' }, { value: 'face', label: 'Face' }, { value: 'wears', label: 'Clothes' }]} />
      {tab === 'body' ? <>
        <BodyOf p={p} set={set} skin />
        <PartsOfIt p={p} on="build" set={set} />
      </> : tab === 'face' ? <>
        <FacesOfIt p={p} set={set} onPerson={onPerson} />
        <div className="scene-group" role="group" aria-label="Face">
          {p.real ? <Select label="Expression" value={lookOf(p) ? lookNamed(lookOf(p)) ?? OWN_LOOK : NONE} choices={[{ value: NONE, label: 'At ease' }, ...(lookOf(p) && !lookNamed(lookOf(p)) ? [{ value: OWN_LOOK, label: 'Your own' }] : []), ...Object.entries(LOOKS).map(([value, l]) => ({ value, label: l.name }))]} onChange={(v) => { if (v !== OWN_LOOK) onPerson(withLook(p, v === NONE ? undefined : LOOKS[v]!.face)); }} />
          : <Select label="Expression" value={p.mood ?? NONE} choices={[{ value: NONE, label: 'At ease' }, ...(Object.keys(MOODS) as Mood[]).map((value) => ({ value, label: MOODS[value].name }))]}
            onChange={(v) => { const { mood: _mood, ...rest } = p; onPerson(v === NONE ? rest : { ...rest, mood: v as Mood }); }} />}
          {p.real && <Slider label="Freckles" value={p.real.freckles ?? 0} min={0} max={1} step={0.02} format={part} onChange={(freckles) => set({ real: { ...p.real!, freckles } }, 'freckles')} />}
          <Select label="Eyes" value={p.eyes} choices={EYES} onChange={(v) => set({ eyes: v as EyeColour })} />
          <HairOf p={p} set={set} onPerson={onPerson} swatch={p.hair && !grown(p) ? colour(p.hair.style, 'hair') : null} />
        </div>
        <PartsOfIt p={p} on="face" set={set} />
      </> : (
        <div className="scene-group" role="group" aria-label="Clothes">
          {wears(outfit ? 'Outfit' : 'Top', ['top', 'outfit'])}
          {!outfit && wears('Bottom', ['bottom'])}
          {wears('Shoes', ['shoes'], 'Barefoot')}
          {wears('Hat', ['hat'], 'None')}
        </div>
      )}
    </div>
  );
}
