import { useEffect, useState } from 'react';
import { Button, Knob, NumberField, Select, Switch } from './ui';
import { DRUMS, noteName, type SongNote } from './song-format';
import { stepPitch } from './studio-clips';
import {
  CHORD_KINDS, GENERATORS, GENERATOR_DEFAULTS, SHAPES, generate, mergeGenerated, patternCount,
  type ChordKind, type GeneratorId, type GeneratorSettings, type ShapeKind,
} from './studio-generate';

const store = (drums: boolean) => `mobius.music.generate.${drums ? 'drums' : 'notes'}`;
const DEGREES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const LENGTHS = [{ value: '0.125', label: '1/32' }, { value: '0.25', label: '1/16' }, { value: '0.5', label: '1/8' }, { value: '1', label: '1/4' }, { value: '2', label: '1/2' }];

/** The settings a melody starts from: Rhythm on the key's root, Euclidean's voices on its root, fifth, octave and third. */
function melodic(key: string): GeneratorSettings {
  const d = GENERATOR_DEFAULTS;
  const at = [[0, 3], [4, 3], [0, 4], [2, 4]] as const;
  return { ...d, rhythm: { ...d.rhythm, pitch: stepPitch(key, 0, 4) }, euclidean: { ...d.euclidean, voices: d.euclidean.voices.map((v, i) => ({ ...v, pitch: stepPitch(key, at[i]![0], at[i]![1]) })) } };
}

/** The last generator and settings used, kept apart for drums and for melodies so each keeps pitches that suit it. */
function load(drums: boolean, key: string): { id: GeneratorId; all: GeneratorSettings } {
  const d = drums ? GENERATOR_DEFAULTS : melodic(key);
  try {
    const v = JSON.parse(window.localStorage.getItem(store(drums)) ?? 'null') as { id?: GeneratorId; all?: Partial<GeneratorSettings> } | null;
    if (v && GENERATORS.some((g) => g.id === v.id)) {
      return { id: v.id!, all: { rhythm: { ...d.rhythm, ...v.all?.rhythm }, seed: { ...d.seed, ...v.all?.seed }, shape: { ...d.shape, ...v.all?.shape }, stacks: { ...d.stacks, ...v.all?.stacks }, euclidean: { ...d.euclidean, ...v.all?.euclidean } } };
    }
  } catch { /* the defaults */ }
  return { id: drums ? 'euclidean' : 'stacks', all: d };
}

/**
 * The Generate panel (Live 12 manual, 11.3 "Generative Tools"; studio-generate.ts): a generator and its settings, writing
 * notes over the clip (or the open Arrange clip) as each setting moves, as Live's Auto Apply does (11.1). New notes
 * replace those of the same pitch they overlap and leave the rest. Apply keeps them; Cancel puts the notes back as they
 * were when it opened. It works on its own, with no model.
 */
export function StudioGenerate({ notes, from, span, songKey, drums, onSet, onClose }: {
  /** The notes as they are when it opens, in song (or clip) time. */
  notes: readonly SongNote[];
  /** Where the stretch it fills starts, and how long it is, in beats. */
  from: number;
  span: number;
  songKey: string;
  drums: boolean;
  onSet: (notes: SongNote[]) => void;
  onClose: () => void;
}) {
  const [base] = useState(() => notes.map((n) => ({ ...n })));
  const [{ id, all }, setState] = useState(() => load(drums, songKey));
  const [touched, setTouched] = useState(false);
  useEffect(() => { try { window.localStorage.setItem(store(drums), JSON.stringify({ id, all })); } catch { /* not kept */ } }, [id, all, drums]);
  const run = (nextId: GeneratorId, next: GeneratorSettings) => {
    setState({ id: nextId, all: next });
    setTouched(true);
    const made = generate(nextId, next, span, songKey).map((n) => ({ ...n, start: Math.round((n.start + from) * 1e4) / 1e4 }));
    onSet(mergeGenerated(base, made));
  };
  const set = <K extends GeneratorId>(k: K, patch: Partial<GeneratorSettings[K]>) => run(id, { ...all, [k]: { ...all[k], ...patch } });
  const pitchFormat = (v: number) => (drums ? DRUMS.find((d) => d.pitch === Math.round(v))?.name ?? noteName(Math.round(v)) : noteName(Math.round(v)));
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const vel = (v: number) => String(Math.round(v * 127));
  const knob = (label: string, value: number, min: number, max: number, step: number, onChange: (v: number) => void, format?: (v: number) => string) => (
    <Knob label={label} value={value} min={min} max={max} step={step} reset={min} format={format ?? ((v) => String(Math.round(v)))} onChange={onChange} />
  );
  const r = all.rhythm, sd = all.seed, sh = all.shape, st = all.stacks, eu = all.euclidean;
  const about = GENERATORS.find((g) => g.id === id)?.about ?? '';
  return (
    <div className="studio-generate" role="region" aria-label="Generate">
      <div className="studio-generate-head">
        <Select inline label="Generator" value={id} choices={GENERATORS.map((g) => ({ value: g.id, label: g.name }))} onChange={(v) => run(v, all)} />
        <span className="studio-none">{about}, over {Math.round(span / 4 * 100) / 100} {span === 4 ? 'bar' : 'bars'}{id === 'seed' || id === 'shape' || id === 'stacks' ? ` in ${songKey}` : ''}.</span>
        <span className="studio-gap" />
        {(id === 'rhythm' || id === 'seed' || id === 'shape') && <Button kind="quiet" title="The same settings with another roll of the dice" onClick={() => set(id, { seed: (all[id].seed % 9973) + 1 } as Partial<GeneratorSettings[typeof id]>)}>New seed</Button>}
        <Button kind="quiet" disabled={!touched} title="Put the notes back as they were" onClick={() => { onSet(base.map((n) => ({ ...n }))); onClose(); }}>Cancel</Button>
        <Button title="Keep these notes" onClick={() => { if (!touched) run(id, all); onClose(); }}>{touched ? 'Apply' : 'Generate'}</Button>
      </div>
      {id === 'rhythm' && (
        <div className="studio-generate-params" role="group" aria-label="Rhythm settings">
          {knob(drums ? 'Drum' : 'Pitch', r.pitch, drums ? 36 : 24, drums ? 46 : 96, 1, (v) => set('rhythm', { pitch: Math.round(v) }), pitchFormat)}
          {knob('Steps', r.steps, 1, 16, 1, (v) => set('rhythm', { steps: Math.round(v), density: Math.min(r.density, Math.round(v)), pattern: 0 }))}
          {knob('Density', r.density, 0, r.steps, 1, (v) => set('rhythm', { density: Math.round(v), pattern: 0 }))}
          {knob('Pattern', r.pattern, 0, Math.max(0, patternCount(r.steps, r.density) - 1), 1, (v) => set('rhythm', { pattern: Math.round(v) }), (v) => `${Math.round(v) + 1}`)}
          <Select label="Step" value={String(r.step)} choices={LENGTHS} onChange={(v) => set('rhythm', { step: Number(v) })} />
          {knob('Split', r.split, 0, 1, 0.01, (v) => set('rhythm', { split: v }), pct)}
          {knob('Shift', r.shift, -r.steps, r.steps, 1, (v) => set('rhythm', { shift: Math.round(v) }))}
          {knob('Velocity', r.velocity, 0.01, 1, 0.01, (v) => set('rhythm', { velocity: v }), vel)}
          {knob('Accent', r.accent, 0.01, 1, 0.01, (v) => set('rhythm', { accent: v }), vel)}
          {knob('Accent every', r.accentEvery, 0, Math.max(0, r.density), 1, (v) => set('rhythm', { accentEvery: Math.round(v) }), (v) => (Math.round(v) ? String(Math.round(v)) : 'Off'))}
          {knob('Accent offset', r.accentOffset, 0, Math.max(0, r.density), 1, (v) => set('rhythm', { accentOffset: Math.round(v) }))}
        </div>
      )}
      {id === 'seed' && (
        <div className="studio-generate-params" role="group" aria-label="Seed settings">
          {knob('Lowest', sd.low, 24, 108, 1, (v) => set('seed', { low: Math.round(v) }), pitchFormat)}
          {knob('Highest', sd.high, 24, 108, 1, (v) => set('seed', { high: Math.round(v) }), pitchFormat)}
          <Select label="Shortest" value={String(sd.shortest)} choices={LENGTHS} onChange={(v) => set('seed', { shortest: Number(v) })} />
          <Select label="Longest" value={String(sd.longest)} choices={LENGTHS} onChange={(v) => set('seed', { longest: Number(v) })} />
          {knob('Softest', sd.softest, 0.01, 1, 0.01, (v) => set('seed', { softest: v }), vel)}
          {knob('Loudest', sd.loudest, 0.01, 1, 0.01, (v) => set('seed', { loudest: v }), vel)}
          {knob('Voices', sd.voices, 1, 8, 1, (v) => set('seed', { voices: Math.round(v) }))}
          {knob('Density', sd.density, 0, 1, 0.01, (v) => set('seed', { density: v }), pct)}
          <Switch label="In key" checked={sd.inKey} onChange={(v) => set('seed', { inKey: v })} />
        </div>
      )}
      {id === 'shape' && (
        <div className="studio-generate-params" role="group" aria-label="Shape settings">
          <Select label="Shape" value={sh.shape} choices={SHAPES.map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => set('shape', { shape: v as ShapeKind })} />
          {knob('Lowest', sh.low, 24, 108, 1, (v) => set('shape', { low: Math.round(v) }), pitchFormat)}
          {knob('Highest', sh.high, 24, 108, 1, (v) => set('shape', { high: Math.round(v) }), pitchFormat)}
          <Select label="Rate" value={String(sh.rate)} choices={LENGTHS} onChange={(v) => set('shape', { rate: Number(v) })} />
          {knob('Tie', sh.tie, 0, 1, 0.01, (v) => set('shape', { tie: v }), pct)}
          {knob('Density', sh.density, 0, 1, 0.01, (v) => set('shape', { density: v }), pct)}
          {knob('Jitter', sh.jitter, 0, 1, 0.01, (v) => set('shape', { jitter: v }), pct)}
          <Switch label="In key" checked={sh.inKey} onChange={(v) => set('shape', { inKey: v })} />
        </div>
      )}
      {id === 'stacks' && (
        <div className="studio-generate-params" role="group" aria-label="Stacks settings">
          <div className="studio-generate-chords" role="group" aria-label="Chords">
            {st.roots.map((root, i) => (
              <Select key={i} label={`Chord ${i + 1}`} value={String(root)} choices={DEGREES.map((d, k) => ({ value: String(k), label: d }))} onChange={(v) => set('stacks', { roots: st.roots.map((x, j) => (j === i ? Number(v) : x)) })} />
            ))}
            <Button kind="quiet" disabled={st.roots.length >= 8} title="Add a chord" onClick={() => set('stacks', { roots: [...st.roots, st.roots[st.roots.length - 1] ?? 0] })}>Add chord</Button>
            <Button kind="quiet" disabled={st.roots.length <= 1} title="Take the last chord off" onClick={() => set('stacks', { roots: st.roots.slice(0, -1) })}>Remove chord</Button>
          </div>
          <Select label="Chord" value={st.kind} choices={CHORD_KINDS.map((c) => ({ value: c.id, label: c.name }))} onChange={(v) => set('stacks', { kind: v as ChordKind })} />
          {knob('Inversion', st.inversion, -4, 4, 1, (v) => set('stacks', { inversion: Math.round(v) }))}
          {knob('Octave', st.octave, 1, 7, 1, (v) => set('stacks', { octave: Math.round(v) }))}
          {knob('Length', st.length, 0.125, 1, 0.125, (v) => set('stacks', { length: v }), (v) => `${Math.round(v * 8)}/8`)}
          {knob('Offset', st.offset, 0, 7, 1, (v) => set('stacks', { offset: Math.round(v) }), (v) => `${Math.round(v)}/8`)}
        </div>
      )}
      {id === 'euclidean' && (
        <div className="studio-generate-params" role="group" aria-label="Euclidean settings">
          {knob('Steps', eu.steps, 1, 32, 1, (v) => set('euclidean', { steps: Math.round(v) }))}
          <Select label="Division" value={String(eu.division)} choices={LENGTHS} onChange={(v) => set('euclidean', { division: Number(v) })} />
          <div className="studio-generate-voices" role="group" aria-label="Voices">
            <span /><span className="ui-field-label">{drums ? 'Drum' : 'Pitch'}</span><span className="ui-field-label">Hits</span><span className="ui-field-label">Rotation</span>
            {eu.voices.map((v, i) => {
              const put = (patch: Partial<typeof v>) => set('euclidean', { voices: eu.voices.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
              return [
                <Switch key={`on${i}`} label={`Voice ${i + 1}`} checked={v.on} onChange={(on) => put({ on })} />,
                <NumberField key={`p${i}`} label={`Voice ${i + 1} ${drums ? 'drum' : 'pitch'}`} hideLabel value={v.pitch} min={0} max={127} step={1} decimals={0} width={4} disabled={!v.on} onChange={(p) => put({ pitch: Math.round(p) })} />,
                <NumberField key={`h${i}`} label={`Voice ${i + 1} hits`} hideLabel value={v.pulses} min={0} max={eu.steps} step={1} decimals={0} width={3} disabled={!v.on} onChange={(p) => put({ pulses: Math.round(p) })} />,
                <NumberField key={`r${i}`} label={`Voice ${i + 1} rotation`} hideLabel value={v.rotation} min={0} max={eu.steps - 1} step={1} decimals={0} width={3} disabled={!v.on} onChange={(p) => put({ rotation: Math.round(p) })} />,
              ];
            })}
          </div>
        </div>
      )}
    </div>
  );
}
