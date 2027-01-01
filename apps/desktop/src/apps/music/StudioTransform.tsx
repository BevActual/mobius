import { useEffect, useState } from 'react';
import { Button, Knob, Segmented, Select, Switch } from '../../ui';
import type { SongNote } from './song-format';
import {
  ARP_STYLES, RECOMBINE_PARTS, RECOMBINE_WAYS, TRANSFORM_TOOLS, readTransformSettings, runTransform,
  type ArpStyle, type RecombinePart, type RecombineWay, type TransformPlace, type TransformSettings,
} from '../notes/note-transform';

const STORE = 'mobius.music.transform';
export type TransformTool = (typeof TRANSFORM_TOOLS)[number]['id'];

/** Each tool's settings as last used, so the Transform menu's rows play them too. */
export function loadTransformSettings(): { tool: TransformTool; all: TransformSettings } {
  try {
    const v = JSON.parse(window.localStorage.getItem(STORE) ?? 'null') as { tool?: TransformTool; all?: unknown } | null;
    return { tool: TRANSFORM_TOOLS.some((t) => t.id === v?.tool) ? v!.tool! : 'arpeggiate', all: readTransformSettings(v?.all) };
  } catch { return { tool: 'arpeggiate', all: readTransformSettings(null) }; }
}

const RATES = [{ value: '0', label: 'Grid' }, { value: '0.125', label: '1/32' }, { value: '0.25', label: '1/16' }, { value: '0.5', label: '1/8' }, { value: '1', label: '1/4' }, { value: '2', label: '1/2' }];
const SPACINGS = [{ value: '0.03125', label: '1/128' }, { value: '0.0625', label: '1/64' }, { value: '0.125', label: '1/32' }, { value: '0.25', label: '1/16' }];
const pct = (v: number) => `${Math.round(v * 100)}%`;
const beats = (v: number) => `${Math.round(v * 1000) / 1000} beat${v === 1 ? '' : 's'}`;

/**
 * The Transform panel: one of the notes editor's tools with its settings, changing the picked notes (all of them when
 * none are) as each setting moves, the way the Generate panel does. Apply keeps the change; Cancel puts the notes back.
 * Settings are kept for the next time, and the Transform menu uses them.
 */
export function StudioTransform({ notes, picked, place, onSet, onClose }: {
  notes: readonly SongNote[];
  picked: ReadonlySet<number>;
  place: TransformPlace;
  onSet: (out: { notes: SongNote[]; picked: Set<number> }) => void;
  onClose: () => void;
}) {
  const [base] = useState(() => ({ notes: notes.map((n) => ({ ...n })), picked: new Set(picked) }));
  const [{ tool: first, all: saved }] = useState(loadTransformSettings);
  const tools = TRANSFORM_TOOLS.filter((t) => !(place.drums && t.melodic));
  const [tool, setTool] = useState<TransformTool>(tools.some((t) => t.id === first) ? first : 'quantize');
  const [all, setAll] = useState(saved);
  const [seed, setSeed] = useState(1);
  const [touched, setTouched] = useState(false);
  useEffect(() => { try { window.localStorage.setItem(STORE, JSON.stringify({ tool, all })); } catch { /* not kept */ } }, [tool, all]);
  const run = (t: TransformTool, s: TransformSettings, sd: number) => {
    setTool(t); setAll(s); setSeed(sd); setTouched(true);
    onSet(runTransform(t, s, base.notes, base.picked, place, sd));
  };
  const set = <K extends TransformTool>(k: K, patch: Partial<TransformSettings[K]>) => run(tool, { ...all, [k]: { ...all[k], ...patch } }, seed);
  const knob = (label: string, value: number, min: number, max: number, step: number, reset: number, onChange: (v: number) => void, format?: (v: number) => string) => (
    <Knob label={label} value={value} min={min} max={max} step={step} reset={reset} format={format ?? ((v) => String(Math.round(v)))} onChange={onChange} />
  );
  const about = tools.find((t) => t.id === tool);
  const q = all.quantize, a = all.arpeggiate, st = all.strum, c = all.chop, h = all.humanize, o = all.ornament, r = all.recombine;
  const which = base.picked.size ? `${base.picked.size} picked ${base.picked.size === 1 ? 'note' : 'notes'}` : 'all the notes';
  return (
    <div className="studio-generate studio-transform" role="region" aria-label="Transform">
      <div className="studio-generate-head studio-transform-row">
        <span className="studio-transform-tool" title={`${about?.about ?? ''}, on ${which}.`}>
          <Select inline label="Tool" value={tool} choices={tools.map((t) => ({ value: t.id, label: t.name }))} onChange={(v) => run(v, all, seed)} />
        </span>
        {tool === 'quantize' && (
          <div className="studio-generate-params" role="group" aria-label="Quantize settings">
            <Select inline label="To" value={String(q.rate)} choices={RATES} onChange={(v) => set('quantize', { rate: Number(v) })} />
            {knob('Amount', q.amount, 0, 1, 0.01, 1, (v) => set('quantize', { amount: v }), pct)}
            <Switch label="Ends too" checked={q.ends} onChange={(v) => set('quantize', { ends: v })} />
          </div>
        )}
        {tool === 'arpeggiate' && (
          <div className="studio-generate-params" role="group" aria-label="Arpeggiate settings">
            <Select inline label="Style" value={a.style} choices={ARP_STYLES.map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => set('arpeggiate', { style: v as ArpStyle })} />
            <Select inline label="Rate" value={String(a.rate)} choices={RATES} onChange={(v) => set('arpeggiate', { rate: Number(v) })} />
            {knob('Gate', a.gate, 0.1, 1, 0.01, 1, (v) => set('arpeggiate', { gate: v }), pct)}
            {knob('Distance', a.distance, -12, 12, 1, 0, (v) => set('arpeggiate', { distance: Math.round(v) }), (v) => `${Math.round(v) > 0 ? '+' : ''}${Math.round(v)} st`)}
            {knob('Steps', a.steps, 1, 8, 1, 1, (v) => set('arpeggiate', { steps: Math.round(v) }))}
          </div>
        )}
        {tool === 'strum' && (
          <div className="studio-generate-params" role="group" aria-label="Strum settings">
            <Segmented label="Direction" value={st.down ? 'down' : 'up'} choices={[{ value: 'up', label: 'From low' }, { value: 'down', label: 'From high' }]} onChange={(v) => set('strum', { down: v === 'down' })} />
            {knob('Spread', st.amount, 0.0156, 0.5, 0.0078, 0.0625, (v) => set('strum', { amount: v }), beats)}
            {knob('Tension', st.tension, -1, 1, 0.01, 0, (v) => set('strum', { tension: v }), (v) => (Math.abs(v) < 0.005 ? 'Even' : v > 0 ? `Speeds up ${pct(v)}` : `Slows ${pct(-v)}`))}
          </div>
        )}
        {tool === 'chop' && (
          <div className="studio-generate-params" role="group" aria-label="Chop settings">
            <Segmented label="Cut by" value={c.by} choices={[{ value: 'grid', label: 'Step' }, { value: 'parts', label: 'Parts' }]} onChange={(v) => set('chop', { by: v })} />
            {c.by === 'grid'
              ? <Select inline label="Step" value={String(c.rate)} choices={RATES} onChange={(v) => set('chop', { rate: Number(v) })} />
              : knob('Parts', c.parts, 2, 16, 1, 4, (v) => set('chop', { parts: Math.round(v) }))}
            {knob('Gap', c.gap, 0, 0.9, 0.01, 0, (v) => set('chop', { gap: v }), pct)}
          </div>
        )}
        {tool === 'ornament' && (
          <div className="studio-generate-params" role="group" aria-label="Ornament settings">
            {!place.drums && <Segmented label="Kind" value={o.kind} choices={[{ value: 'flam', label: 'Flam' }, { value: 'grace', label: 'Grace notes' }]} onChange={(v) => set('ornament', { kind: v })} />}
            {o.kind === 'grace' && !place.drums && <Segmented label="From" value={o.from} choices={[{ value: 'below', label: 'Below' }, { value: 'above', label: 'Above' }]} onChange={(v) => set('ornament', { from: v })} />}
            <Segmented label="Place" value={o.place} choices={[{ value: 'before', label: 'Before the note' }, { value: 'on', label: 'On the beat' }]} onChange={(v) => set('ornament', { place: v })} />
            {knob('Notes', o.count, 1, 4, 1, 1, (v) => set('ornament', { count: Math.round(v) }))}
            <Select inline label="Spacing" value={String(o.spacing)} choices={SPACINGS} onChange={(v) => set('ornament', { spacing: Number(v) })} />
            {knob('Velocity', o.velocity, 0.1, 1, 0.01, 0.6, (v) => set('ornament', { velocity: v }), pct)}
            {knob('Chance', o.chance, 0, 1, 0.01, 1, (v) => set('ornament', { chance: v }), pct)}
          </div>
        )}
        {tool === 'recombine' && (
          <div className="studio-generate-params" role="group" aria-label="Recombine settings">
            <Segmented label="Move" value={r.part} choices={RECOMBINE_PARTS.map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => set('recombine', { part: v as RecombinePart })} />
            <Segmented label="How" value={r.way} choices={RECOMBINE_WAYS.map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => set('recombine', { way: v as RecombineWay })} />
            {r.way === 'rotate' && knob('By', r.by, -8, 8, 1, 1, (v) => set('recombine', { by: Math.round(v) }), (v) => `${Math.round(v)} ${Math.abs(Math.round(v)) === 1 ? 'place' : 'places'}`)}
          </div>
        )}
        {tool === 'humanize' && (
          <div className="studio-generate-params" role="group" aria-label="Humanize settings">
            {knob('Timing', h.timing, 0, 0.25, 0.005, 0.03, (v) => set('humanize', { timing: v }), beats)}
            {knob('Velocity', h.velocity, 0, 0.5, 0.01, 0.08, (v) => set('humanize', { velocity: v }), (v) => `±${Math.round(v * 127)}`)}
          </div>
        )}
        <span className="studio-gap" />
        {about?.seeded && <Button kind="quiet" title="The same settings with another roll of the dice" onClick={() => run(tool, all, (seed % 9973) + 1)}>New seed</Button>}
        <Button kind="quiet" disabled={!touched} title="Put the notes back as they were" onClick={() => { onSet({ notes: base.notes.map((n) => ({ ...n })), picked: new Set(base.picked) }); onClose(); }}>Cancel</Button>
        <Button title="Keep these notes" onClick={() => { if (!touched) run(tool, all, seed); onClose(); }}>{touched ? 'Apply' : 'Transform'}</Button>
      </div>
    </div>
  );
}
