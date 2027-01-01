/** CAD's stress check at the right: what the part is made of, where it is held and pushed, and whether it holds. */
import { useState } from 'react';
import type { Part, StressPlace, StressSetup } from './cad-format';
import { DIRECTIONS, MATERIALS, PRINTED, pushed, pushOf, setMaterial, three, verdictOf, type Direction, type StressAnswer } from './cad-stress';
import { Button, Select, Switch } from '../../ui';

export type StressPick = 'held' | 'loads' | null;

function Newtons({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <label className="cad-field"><span>Newtons</span>
      <input type="text" inputMode="decimal" aria-label={label} value={text ?? String(value)} onBlur={() => setText(null)}
        onChange={(e) => { setText(e.target.value); const v = Number(e.target.value); if (e.target.value.trim() && v > 0 && v <= 1e7) onChange(v); }} />
    </label>
  );
}

export function StressPanel({ part, setup, edit, onCheckOther, pick, onPick, answer, busy, failed, onCheck, bend, times, onBend, onDone }: {
  part: Part;
  setup: StressSetup;
  edit: (fn: (s: StressSetup) => void) => void;
  onCheckOther: (component: string) => void;
  pick: StressPick;
  onPick: (pick: StressPick) => void;
  answer: StressAnswer | null;
  busy: boolean;
  failed: string | null;
  onCheck: () => void;
  bend: boolean;
  times: number;
  onBend: (on: boolean) => void;
  onDone: () => void;
}) {
  const own = part.components?.filter((c) => !c.like) ?? [];
  const known = MATERIALS.some((m) => m.name === setup.material.name);
  const materials = [...MATERIALS.map((m) => ({ value: m.name as string, label: m.name as string })), ...(known ? [] : [{ value: setup.material.name, label: setup.material.name }])];
  const list = (key: 'held' | 'loads', title: string, empty: string, row: (p: StressPlace, i: number) => React.ReactNode) => (
    <div className="cad-group" role="group" aria-label={title}>
      <strong>{title}</strong>
      {setup[key].length === 0 && pick !== key && <p className="muted">{empty}</p>}
      {setup[key].map(row)}
      <div className="cad-row"><Button kind="quiet" pressed={pick === key} onClick={() => onPick(pick === key ? null : key)}>{pick === key ? 'Done choosing' : 'Choose faces'}</Button></div>
    </div>
  );
  const remove = (key: 'held' | 'loads', i: number) => <button type="button" className="cad-stress-off" aria-label={`Take away ${key === 'held' ? 'held' : 'pushed'} face ${i + 1}`} title="Take away" onClick={() => edit((s) => { s[key].splice(i, 1); })}>×</button>;
  const verdict = answer && verdictOf(answer.safety);
  return (
    <div className="cad-inspector" aria-label="Stress check">
      <div className="cad-title"><strong>Stress check</strong><p className="muted">Whether the part holds what it has to carry</p></div>
      {answer && verdict && (
        <div className="cad-stress-says" data-how={verdict.how} role="status" aria-label="Result">
          <strong>{verdict.says}</strong>
          <dl className="cad-facts">
            <div><dt>Bends for good at</dt><dd>{three(answer.safety)} times this load</dd></div>
            <div><dt>Highest stress</dt><dd>{three(answer.most)} of {three(setup.material.yields)} MPa</dd></div>
            <div><dt>Moves at most</dt><dd>{three(answer.furthest)} mm</dd></div>
          </dl>
          <div className="cad-stress-scale" aria-hidden="true"><i /><span>0</span><span>{three(answer.most)} MPa</span></div>
          {times > 1 && <Switch label={`Bend shown ${times.toLocaleString('en-US')} times larger`} checked={bend} onChange={onBend} />}
          {PRINTED.has(setup.material.name) && <p className="muted">A 3D print is weaker between its layers, often by half.</p>}
          <p className="muted">An estimate for a steady load, not a stand-in for an engineer’s check where someone could get hurt.</p>
        </div>
      )}
      {failed && <p className="cad-bad" role="alert">{failed}</p>}
      <div className="cad-lines" role="group" aria-label="What is checked">
        {own.length > 0 && <Select label="Component" value={setup.of ?? own[0]!.id} choices={own.map((c) => ({ value: c.id, label: c.name }))} onChange={onCheckOther} />}
        <Select label="Material" value={setup.material.name} choices={materials} onChange={(v) => edit((s) => setMaterial(s, v))} />
      </div>
      {list('held', 'Held at', 'The faces that cannot move: where it is screwed on, clamped or stands.', (_, i) => <div key={i} className="cad-stress-face"><span>Face {i + 1}</span>{remove('held', i)}</div>)}
      {list('loads', 'Pushed at', 'The faces something pushes, pulls or hangs on.', (p, i) => {
        const now = pushOf(p);
        return (
          <div key={i} className="cad-stress-load" role="group" aria-label={`Pushed face ${i + 1}`}>
            <div className="cad-stress-face"><span>Face {i + 1}, <span className="muted">the weight of {three(now.newtons / 9.81)} kg</span></span>{remove('loads', i)}</div>
            <div className="cad-row">
              <Newtons label={`Newtons on face ${i + 1}`} value={now.newtons} onChange={(v) => edit((s) => { s.loads[i] = pushed(s.loads[i]!, v, now.direction); })} />
              <Select<Direction> label="Direction" value={now.direction} choices={[...DIRECTIONS, ...(now.direction === 'own' ? [{ value: 'own' as const, label: 'Its own way' }] : [])]} onChange={(d) => edit((s) => { s.loads[i] = pushed(s.loads[i]!, now.newtons, d); })} />
            </div>
          </div>
        );
      })}
      <div className="cad-row">
        <Button kind="primary" disabled={busy || !setup.held.length || !setup.loads.length || !!answer} onClick={onCheck}>{busy ? 'Working it out…' : 'Check it'}</Button>
        <Button kind="quiet" onClick={onDone}>Close</Button>
      </div>
    </div>
  );
}
