import { useState, type ReactNode } from 'react';
import type { SceneObject } from './scene-format';
import { HairLines } from './SceneHair';
import { AS_MADE, FACE, MOODS, NEW_STRANDS, STRANDS, WORN, dressed, grown, wornOf, type EyeColour, type Mood, type Person, type Tone } from './scene-people';
import { Segmented, Select, Slider } from '../../ui';

const NONE = 'none';
const TONES: { value: Tone; label: string }[] = [{ value: 'light', label: 'Light' }, { value: 'tan', label: 'Tan' }, { value: 'dark', label: 'Dark' }];
const EYES: { value: EyeColour; label: string }[] = [{ value: 'brown', label: 'Brown' }, { value: 'blue', label: 'Blue' }, { value: 'green', label: 'Green' }, { value: 'grey', label: 'Gray' }];
const named = (kind: Parameters<typeof wornOf>[0]) => wornOf(kind).map((value) => ({ value, label: WORN[value]!.name }));
const part = (v: number) => `${Math.round(v * 100)}%`;

/** A whole person in the Inspector: its build, its face, and what it wears. */
export function PersonInspector({ name, title, person: p, things, onPerson, onColour }: {
  name: string; /** Its name, to change in place. */ title: ReactNode; person: Person; /** Its parts as they are now, for their colors. */ things: readonly SceneObject[];
  onPerson: (p: Person, drag?: string) => void; onColour: (part: string, colour: string) => void;
}) {
  const [tab, setTab] = useState<'body' | 'face' | 'wears'>('body');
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
      <Segmented<'body' | 'face' | 'wears'> label="Body, face or clothes" wide value={tab} onChange={setTab} choices={[{ value: 'body', label: 'Body' }, { value: 'face', label: 'Face' }, { value: 'wears', label: 'Clothes' }]} />
      {tab === 'body' ? (
        <div className="scene-group" role="group" aria-label="Body">
          <Slider label="Age" value={p.age} min={18} max={90} step={1} onChange={(age) => set({ age }, 'age')} />
          <Slider label="Height" value={p.height} min={1.4} max={2.1} step={0.01} format={(v) => `${v.toFixed(2)} m`} onChange={(height) => set({ height }, 'height')} />
          <Slider label="Weight" value={p.weight} min={0} max={1} step={0.01} reset={0.5} format={part} onChange={(weight) => set({ weight }, 'weight')} />
          <Slider label="Muscle" value={p.muscle} min={0} max={1} step={0.01} reset={0.5} format={part} onChange={(muscle) => set({ muscle }, 'muscle')} />
          <Slider label="Sex" value={p.sex} min={0} max={1} step={0.01} format={(v) => (v <= 0.2 ? 'Woman' : v >= 0.8 ? 'Man' : 'Between')} onChange={(sex) => set({ sex }, 'sex')} />
          <Select label="Skin" value={p.tone} choices={TONES} onChange={(v) => set({ tone: v as Tone })} />
        </div>
      ) : tab === 'face' ? <>
        <div className="scene-group" role="group" aria-label="Face">
          <Select label="Expression" value={p.mood ?? NONE} choices={[{ value: NONE, label: 'At ease' }, ...(Object.keys(MOODS) as Mood[]).map((value) => ({ value, label: MOODS[value].name }))]}
            onChange={(v) => { const { mood: _mood, ...rest } = p; onPerson(v === NONE ? rest : { ...rest, mood: v as Mood }); }} />
          <Select label="Eyes" value={p.eyes} choices={EYES} onChange={(v) => set({ eyes: v as EyeColour })} />
          <div className="scene-worn">
            <Select label="Hair" value={p.hair?.style ?? NONE} choices={[{ value: NONE, label: 'None' }, ...named('hair'), { value: STRANDS, label: 'Strand by strand' }]} onChange={(v) => { const { hair, ...rest } = p; onPerson(v === NONE ? rest : { ...rest, hair: { style: v, colour: hair?.colour ?? '#4a3527', ...(v === STRANDS ? { strands: NEW_STRANDS } : {}) } }); }} />
            {p.hair && (grown(p) ? <input type="color" aria-label="Color of the hair" title="Color" value={p.hair.colour} onChange={(e) => set({ hair: { ...p.hair!, colour: e.target.value } }, 'hair colour')} /> : colour(p.hair.style, 'hair'))}
          </div>
          {p.hair && grown(p) && <HairLines hair={p.hair.strands ?? NEW_STRANDS} most={1.2} change={(to, drag) => set({ hair: { ...p.hair!, strands: { ...NEW_STRANDS, ...p.hair!.strands, ...to } } }, drag)} />}
        </div>
        <div className="scene-group" role="group" aria-label="Features">
          {(Object.keys(FACE) as (keyof typeof FACE)[]).map((k) => <Slider key={k} label={FACE[k]} value={p.face?.[k] ?? 0} min={-1} max={1} step={0.02} origin={0} reset={0} format={part}
            onChange={(v) => { const { [k]: _was, ...rest } = p.face ?? {}; set({ face: v ? { ...rest, [k]: v } : rest }, k); }} />)}
        </div>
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
