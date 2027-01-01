/** CAD's toolpaths at the right: what the part is cut from and with, how long it takes, and its G-code; and, under the view, the cutting played. */
import { useState } from 'react';
import type { MillCutter, MillSetup, Part } from './cad-format';
import { MACHINES, STUFF, stepAt, timeWords, type MillJob } from './cad-mill';
import { Button, Select, Slider, Switch } from '../../ui';

function Amount({ label, says, value, or, unit, min, max, onChange }: { label: string; says?: string; value: number | undefined; /** What is used while it is left empty. */ or?: number; unit: string; min: number; max: number; onChange: (v: number | undefined) => void }) {
  const [text, setText] = useState<string | null>(null);
  const wrong = text !== null && text.trim() !== '' && !(Number(text) >= min && Number(text) <= max);
  return (
    <label className="cad-field"><span>{says ?? label}, <span className="muted">{unit}</span></span>
      <input type="text" inputMode="decimal" aria-label={label} aria-invalid={wrong || undefined} placeholder={or === undefined ? undefined : String(Math.round(or * 1000) / 1000)} value={text ?? (value === undefined ? '' : String(value))} onBlur={() => setText(null)}
        onChange={(e) => { const t = e.target.value; setText(t); if (!t.trim()) { if (or !== undefined) onChange(undefined); } else if (Number(t) >= min && Number(t) <= max) onChange(Number(t)); }} />
    </label>
  );
}

export function MillPanel({ part, setup, edit, onCutOther, job, busy, failed, onWork, onSave, onDone }: {
  part: Part;
  setup: MillSetup;
  edit: (fn: (m: MillSetup) => void) => void;
  onCutOther: (component: string) => void;
  job: MillJob | null;
  busy: boolean;
  failed: string | null;
  onWork: () => void;
  onSave: () => void;
  onDone: () => void;
}) {
  const own = part.components?.filter((c) => !c.like) ?? [];
  const machine = MACHINES.find((m) => m.value === setup.machine)!;
  const cutter = (i: number, fn: (c: MillCutter) => void) => edit((m) => { fn(m.cutters[i]!); });
  const set = (c: MillCutter, k: 'rpm' | 'feed' | 'deep', v: number | undefined) => { if (v === undefined) delete c[k]; else c[k] = v; };
  return (
    <div className="cad-inspector" aria-label="Toolpaths">
      <div className="cad-title"><strong>Toolpaths</strong><p className="muted">How to mill it out of a block, from above</p></div>
      {job && (
        <div className="cad-stress-says" role="status" aria-label="Result">
          <strong>About {timeWords(job.minutes)}</strong>
          <ol className="cad-mill-steps">
            {job.ops.map((o, i) => <li key={i}><span>{o.says}<span className="muted">{job.tools[o.tool]!.name}</span></span><span className="muted">{timeWords(o.minutes)}</span></li>)}
          </ol>
          <div className="cad-row"><Button kind="primary" onClick={onSave}>Save G-code</Button></div>
          <ul className="cad-mill-notes">{job.notes.map((n) => <li key={n}>{n}</li>)}</ul>
          <p className="muted">Speeds are careful starting values. Check them against your cutter’s own, and run the job in the air first.</p>
        </div>
      )}
      {failed && <p className="cad-bad" role="alert">{failed}</p>}
      {!job && <div className="cad-row"><Button kind="primary" disabled={busy} onClick={onWork}>{busy ? 'Working it out…' : 'Work out the paths'}</Button></div>}
      <div className="cad-lines" role="group" aria-label="What is cut">
        {own.length > 0 && <Select label="Component" value={setup.of ?? own[0]!.id} choices={own.map((c) => ({ value: c.id, label: c.name }))} onChange={onCutOther} />}
        <Select label="Material" value={setup.material} choices={STUFF.map((s) => ({ value: s.name, label: s.name }))} onChange={(v) => edit((m) => { m.material = v; })} />
        <Select<MillSetup['machine']> label="Machine" value={setup.machine} choices={MACHINES.map((m) => ({ value: m.value, label: m.label }))} onChange={(v) => edit((m) => { m.machine = v; })} />
        <p className="muted">{machine.says}</p>
      </div>
      <div className="cad-group" role="group" aria-label="Cutters">
        <strong>Cutters</strong>
        {setup.cutters.map((c, i) => {
          const runs = job?.tools.find((t) => !t.drill && t.d === c.d), n = i + 1;
          return (
            <div key={i} className="cad-mill-cutter" role="group" aria-label={`Cutter ${n}`}>
              <div className="cad-row">
                <Amount label={`Cutter ${n} width`} says="Width" unit="mm" value={c.d} min={0.2} max={50} onChange={(v) => { if (v) cutter(i, (x) => { x.d = v; }); }} />
                <Amount label={`Cutter ${n} teeth`} says="Teeth" unit="flutes" value={c.flutes} or={2} min={1} max={12} onChange={(v) => cutter(i, (x) => { if (v === undefined) delete x.flutes; else x.flutes = Math.round(v); })} />
                {setup.cutters.length > 1 && <button type="button" className="cad-stress-off" aria-label={`Take away cutter ${n}`} title="Take away" onClick={() => edit((m) => { m.cutters.splice(i, 1); })}>×</button>}
              </div>
              <details><summary>Speeds</summary>
                <div className="cad-row">
                  <Amount label={`Cutter ${n} turns`} says="Turns" unit="a minute" value={c.rpm} or={runs?.rpm ?? 0} min={1} max={100000} onChange={(v) => cutter(i, (x) => set(x, 'rpm', v))} />
                  <Amount label={`Cutter ${n} feed`} says="Feed" unit="mm/min" value={c.feed} or={runs?.feed ?? 0} min={1} max={20000} onChange={(v) => cutter(i, (x) => set(x, 'feed', v))} />
                  <Amount label={`Cutter ${n} depth`} says="Each pass" unit="mm" value={c.deep} or={runs?.deep ?? 0} min={0.01} max={100} onChange={(v) => cutter(i, (x) => set(x, 'deep', v))} />
                </div>
              </details>
            </div>
          );
        })}
        {setup.cutters.length < 4 && <div className="cad-row"><Button kind="quiet" onClick={() => edit((m) => { m.cutters.push({ d: Math.max(0.5, Math.round(Math.min(...m.cutters.map((c) => c.d)) * 5) / 10) }); })}>Add a smaller cutter</Button></div>}
        <p className="muted">The largest does most of it. A smaller one only goes where that could not.</p>
      </div>
      <div className="cad-group" role="group" aria-label="The block">
        <strong>The block</strong>
        <div className="cad-row">
          <Amount label="Room at the sides" says="At the sides" unit="mm" value={setup.stock?.side} or={10} min={0} max={500} onChange={(v) => edit((m) => { m.stock = { ...m.stock }; if (v === undefined) delete m.stock.side; else m.stock.side = v; })} />
          <Amount label="Room on top" says="On top" unit="mm" value={setup.stock?.top} or={0} min={0} max={200} onChange={(v) => edit((m) => { m.stock = { ...m.stock }; if (v === undefined) delete m.stock.top; else m.stock.top = v; })} />
        </div>
        <Select<'corner' | 'middle'> label="Zero, on top of the block" value={setup.zero ?? 'corner'} choices={[{ value: 'corner', label: 'Front left corner' }, { value: 'middle', label: 'Middle' }]} onChange={(v) => edit((m) => { if (v === 'middle') m.zero = v; else delete m.zero; })} />
        <Switch label="Hold it with tabs" checked={setup.tabs !== false} onChange={(on) => edit((m) => { if (on) delete m.tabs; else m.tabs = false; })} />
        <div className="cad-row">
          <Amount label="Steps on slopes" says="Slopes in steps of" unit="mm" value={setup.slopes} or={0.5} min={0.05} max={20} onChange={(v) => edit((m) => { if (v === undefined) delete m.slopes; else m.slopes = v; })} />
          <Amount label="Fastest spindle" says="Spindle up to" unit="a minute" value={setup.spindle} or={setup.machine === 'grbl' ? 18000 : 10000} min={100} max={100000} onChange={(v) => edit((m) => { if (v === undefined) delete m.spindle; else m.spindle = v; })} />
        </div>
      </div>
      <div className="cad-row"><Button kind="quiet" onClick={onDone}>Close</Button></div>
    </div>
  );
}

/** The cutting played under the view, or moved through by hand. */
export function MillStrip({ job, minute, done, playing, paths, onMinute, onPlay, onPaths }: { job: MillJob; minute: number; done: number; playing: boolean; paths: boolean; onMinute: (m: number) => void; onPlay: () => void; onPaths: (on: boolean) => void }) {
  const op = job.ops[stepAt(job, Math.min(done, job.ends.length - 1))];
  return (
    <div className="cad-views cad-machine cad-mill-strip glass-over" role="group" aria-label="See it cut">
      <button type="button" className="cad-run" aria-pressed={playing} title={playing ? 'Pause it' : 'Play: watch it being cut'} onClick={onPlay}>
        <svg viewBox="0 0 12 12" aria-hidden="true">{playing ? <path d="M3 2h2v8H3zM7 2h2v8H7z" /> : <path d="M3 1.500v9l7-4.500z" />}</svg>{playing ? 'Pause' : 'Play'}
      </button>
      <Slider className="cad-mill-time" label="How far through the job" hideLabel hideValue value={Math.round((minute / job.minutes) * 1000)} min={0} max={1000} format={(v) => `${Math.round(v / 10)}%`} onChange={(v) => onMinute((v / 1000) * job.minutes)} />
      <span className="cad-mill-now">{minute >= job.minutes ? 'Done' : op?.says}</span>
      <button type="button" aria-pressed={paths} title="Paths: the lines the cutter follows" onClick={() => onPaths(!paths)}>Paths</button>
    </div>
  );
}
