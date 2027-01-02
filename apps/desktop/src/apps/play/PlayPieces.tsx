/** What a kind is known by, what there is to put in a game by hand, and what a kind is: its name, its measures, how solid. */
import { Suspense, lazy, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Segmented, TextField, ValueRow } from '../../ui';
import { howMany, nameOf, several, type Game, type Kind } from './play-format';
import { lookOf } from './play-look';
import { ORDERS, SOLID, measures, solidOf, type Order, type Solid } from './play-own';
import { GROUPS, SHOWN } from './play-pieces';
import { rounded } from './PlayPanels';
import { Makers } from './PlayMake';
import { MAKERS } from './play-makers';

/** A small picture of something made of shapes. */
export function Look({ objects, rest = null }: { objects: NonNullable<Kind['look']>['objects']; /** What stands there when it can't be drawn. */ rest?: ReactNode }) {
  const made = useMemo(() => lookOf(objects), [objects]);
  return made ? <img className="play-look" src={made} alt="" draggable={false} /> : rest;
}

const People = lazy(() => import('./PlayPerson').then((m) => ({ default: m.People })));

/** Everything that can be put in a game with one press: what does something in it, and objects to be set as one likes. */
export function Pieces({ find, onPiece, onMake, onPerson }: { /** Only those whose name has this in it. */ find: string; onPiece: (id: string) => void; onMake: (what: string) => void; onPerson: (from: number) => void }) {
  const [now, setNow] = useState<'pieces' | 'objects' | 'people'>('pieces');
  const said = find.trim().toLowerCase(), shown = SHOWN.filter((p) => !said || p.name.toLowerCase().includes(said));
  if (!shown.length && !MAKERS.some((m) => m.name.toLowerCase().includes(said))) return null;
  return (
    <div className="play-pieces" role="group" aria-label="Ready to put in" data-all={!said || undefined}>
      {!said && <Segmented label="What to put in" value={now} choices={[{ value: 'pieces', label: 'Pieces' }, { value: 'objects', label: 'Objects' }, { value: 'people', label: 'People' }]} onChange={setNow} />}
      {(said || now === 'objects') && <Makers find={find} onMake={onMake} />}
      {!said && now === 'people' && <Suspense fallback={null}><People onStart={onPerson} /></Suspense>}
      {(said || now === 'pieces') && GROUPS.filter((group) => shown.some((p) => p.group === group)).map((group) => (
        <section key={group} aria-label={group} style={said ? undefined : { gridColumn: `span ${SHOWN.filter((p) => p.group === group).length}` }}><h3>{group}</h3>
          <div>{shown.filter((p) => p.group === group).map((p) => <button key={p.id} type="button" title={p.about ? `${p.name}: ${p.about.charAt(0).toLowerCase()}${p.about.slice(1)}` : p.name} onClick={() => onPiece(p.id)}><Look objects={p.kind.look?.objects} /><span>{p.name}</span></button>)}</div>
        </section>
      ))}
    </div>
  );
}

const SIDES = ['Across', 'Along', 'High'] as const;
/** What all of a kind are. */
export function OwnPanel({ game: g, kind, onName, onSolid, onMeasure, onOwn, onAway }: { game: Game; kind: string; onName: (name: string) => void; onSolid: (as: Solid) => void; onMeasure: (axis: 0 | 1 | 2, long: number) => void; /** Makes the chosen one a kind of its own. */ /** None when none of it stands here. */ onOwn?: () => void; onAway: () => void }) {
  const k = g.kinds.get(kind), name = nameOf(g, kind), n = howMany(g, kind), long = measures(k);
  const [text, setText] = useState(name), [live, setLive] = useState<{ axis: number; v: number } | null>(null);
  useEffect(() => setText(name), [name]);
  const done = () => { const now = text.trim(); if (now && now !== name) onName(now); else setText(name); };
  return (
    <div className="play-group play-own" role="group" aria-label={`What ${n > 1 ? `all ${several(name).toLowerCase()} are` : 'it is'}`}>
      <h3>{n > 1 ? `All ${n} ${several(name).toLowerCase()}` : 'What it is'}</h3>
      <TextField label="Name" value={text} maxLength={40} onChange={setText} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done(); }} />
      {long && SIDES.map((side, axis) => <ValueRow key={side} label={side} value={rounded(live?.axis === axis ? live.v : long[axis]!)} min={0.05} max={200} step={0.1} unit="m" onChange={(v, moving) => { if (moving) setLive({ axis, v }); else { setLive(null); onMeasure(axis as 0 | 1 | 2, v); } }} />)}
      {!k?.mind && !k?.drive && !k?.look?.ground && <Segmented label="To the touch" value={solidOf(k)} choices={SOLID.map((s) => ({ value: s.id, label: s.name }))} onChange={onSolid} />}
      <div className="play-buttons">{n > 1 && onOwn && <Button onClick={onOwn}>Change only this one</Button>}{n > 1 && <Button danger onClick={onAway}>Delete all {n}</Button>}</div>
    </div>
  );
}

/** Several that are chosen together. */
export function SeveralPanel({ game: g, ids, onOrder, onCopy, onDelete }: { game: Game; ids: readonly string[]; onOrder: (how: Order) => void; onCopy: () => void; onDelete: () => void }) {
  const kinds = new Map<string, number>();
  for (const id of ids) { const t = g.things.find((x) => x.id === id); if (t) kinds.set(t.kind, (kinds.get(t.kind) ?? 0) + 1); }
  return (
    <div className="play-inspector" aria-label={`${ids.length} things`}>
      <header className="play-of"><strong data-own-name>{ids.length} things</strong></header>
      <p className="muted">{[...kinds].map(([k, n]) => `${n} ${(n === 1 ? nameOf(g, k) : several(nameOf(g, k))).toLowerCase()}`).join(', ')}</p>
      <div className="play-orders">{ORDERS.filter((o) => g.file.flat === undefined || o.id !== 'across').map((o) => <Button key={o.id} onClick={() => onOrder(o.id)}>{o.words}</Button>)}</div>
      <div className="play-buttons"><Button onClick={onCopy}>One more of each</Button><Button danger onClick={onDelete}>Delete</Button></div>
      <p className="muted">Drag one to move them all. Press with Shift to choose one more, or one less.</p>
    </div>
  );
}
