import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Fall, Hang, Held, Made, Run } from './scene-anim';
import { CLOTHS, CLOTH_NAMES, MAX_PUFF, MAX_WIND, isRope, sheetOf } from './scene-cloth';
import { MADES, MADE_OF, MAX_PUSH, WEIGHTS, plainKg, stuffOf } from './scene-falls';
import type { SceneObject, Vec3 } from './scene-format';
import { Button, Select, Slider } from '../../ui';

const kg = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString('en', { maximumSignificantDigits: 3 })} t` : v >= 1 ? `${Number(v.toPrecision(3))} kg` : `${Number((v * 1000).toPrecision(2))} g`);
const speed = (push: Vec3) => Math.round(Math.hypot(...push) * 10) / 10;

/** What an object does when the scene plays: stays, falls, hangs like cloth or rope, or follows its keys; and what it is made of. */
export function FallInspector({ o, name, change, set, hang, changeHang, onKeepShape, drawing, onDraw, onPlay, onKeep, sideways }: {
  o: SceneObject; /** What is chosen, in a sentence. */ name: string;
  /** The chosen things falling (`falls`), or not. */ set: (falls: boolean) => void;
  hang: () => void; changeHang: (fn: (h: Hang) => void, drag?: string) => void; /** The cloth kept as it hangs now. */ onKeepShape: () => void;
  change: (fn: (f: Fall) => void, drag?: string) => void; drawing: boolean; onDraw: () => void; onPlay: () => void; onKeep: () => void;
  /** To the right as the view has it, along the floor: the way of a push that has none yet. */ sideways: Vec3;
}) {
  const keyed = !!o.keys?.length, rope = isRope(o), now = o.hangs ? 'hangs' : o.falls ? 'falls' : keyed ? 'keys' : 'stays', s = stuffOf(o), v = speed(s.push);
  const choice = (id: typeof now, label: string, about: string, off: string | null, run: () => void) => (
    <button type="button" role="radio" aria-checked={now === id} disabled={!!off} title={off ?? undefined} onClick={run}><span>{label}</span><small className="muted">{off ?? about}</small></button>
  );
  const push = (to: Vec3, drag?: string) => change((f) => { if (to.some((x) => x)) f.push = to; else delete f.push; }, drag);
  return (
    <div className="scene-group scene-falls" role="group" aria-label="When it plays">
      <strong>When it plays, {name}</strong>
      <div className="scene-choices" role="radiogroup" aria-label={`When it plays, ${name}`}>
        {choice('stays', 'Stays where it is', 'Others land on it and bounce off', keyed ? 'It has keys, so it follows them' : null, () => set(false))}
        {choice('falls', 'Falls, rolls and bounces', 'Gravity and what it hits decide', null, () => set(true))}
        {choice('hangs', rope ? 'Swings like a rope' : 'Hangs like cloth', rope ? 'Held by an end, or by nothing' : 'It folds, and lies over things', null, hang)}
        {choice('keys', 'Follows its keys', 'And pushes what is in its way', keyed ? null : 'It has none yet: I adds one', () => set(false))}
      </div>
      {o.hangs && <HangInspector o={o} rope={rope} change={changeHang} onPlay={onPlay} onKeep={onKeepShape} sideways={sideways} />}
      {o.falls && <>
        <strong>Made of</strong>
        <div className="scene-made" role="group" aria-label="Made of">
          {MADES.map((m: Made) => <button key={m} type="button" aria-pressed={s.made === m} title={`${MADE_OF[m].label}: its weight, bounce and grip. How it looks stays as it is.`} data-made={m} onClick={() => change((f) => { f.made = m; delete f.kg; delete f.bounce; delete f.grip; })}><i aria-hidden="true" /><span>{MADE_OF[m].label}</span></button>)}
        </div>
        <Slider label="Weight" value={s.kg} min={WEIGHTS[0]} max={WEIGHTS[1]} step={0.001} scale="log" format={kg} onChange={(x) => change((f) => { f.kg = plainKg(x); }, 'kg')} />
        <Slider label="Bounce" value={s.bounce} min={0} max={1} step={0.05} reset={MADE_OF[s.made].bounce} onChange={(x) => change((f) => { f.bounce = x; }, 'bounce')} />
        <Slider label="Grip" value={s.grip} min={0} max={1} step={0.05} reset={MADE_OF[s.made].grip} onChange={(x) => change((f) => { f.grip = x; }, 'grip')} />
        <strong>Start it moving</strong>
        <Slider label="Push" value={v} min={0} max={30} step={0.5} reset={0} format={(x) => `${x} m/s`} onChange={(x) => push((v ? s.push.map((p) => (p / Math.hypot(...s.push)) * x) : sideways.map((p) => p * x)).map((p) => Math.round(p * 1000) / 1000) as Vec3, 'push')} />
        <Button aria-pressed={drawing} onClick={onDraw}>{drawing ? 'Drag from it, the way it goes' : 'Draw the push in the view'}</Button>
        <div className="scene-row"><Button kind="quiet" onClick={onPlay}>Play again</Button><Button kind="primary" onClick={onKeep}>Keep as keys</Button></div>
        <p className="muted scene-empty-line">The same every time. Kept as keys, everything that fell can be slowed down, trimmed and changed by hand.</p>
      </>}
    </div>
  );
}

const HELD: { id: Held | 'none'; cloth: string; rope: string }[] = [{ id: 'none', cloth: 'Nothing', rope: 'Nothing' }, { id: 'edge', cloth: 'Its top edge', rope: 'One end' }, { id: 'corners', cloth: 'Its corners', rope: 'Both ends' }, { id: 'touching', cloth: 'What it touches', rope: 'What it touches' }];
/** What a cloth or a rope is made of, what holds it, and the wind on it. */
function HangInspector({ o, rope, change, onPlay, onKeep, sideways }: { o: SceneObject; rope: boolean; change: (fn: (h: Hang) => void, drag?: string) => void; onPlay: () => void; onKeep: () => void; sideways: Vec3 }) {
  const h = o.hangs!, wind = speed(h.wind ?? [0, 0, 0]), blow = (x: number) => ((h.wind ? h.wind.map((v) => (v / Math.hypot(...h.wind!)) * x) : sideways.map((v) => v * x)).map((v) => Math.round(v * 1000) / 1000)) as Vec3;
  return <>
    {!rope && <>
      <strong>Made of</strong>
      <div className="scene-made" data-five role="group" aria-label="Made of">
        {CLOTH_NAMES.map((m) => <button key={m} type="button" aria-pressed={h.made === m} title={`${CLOTHS[m].label}: how heavy it is, and how it folds. How it looks stays as it is.`} data-made={m === 'rubber' ? 'rubber' : `cloth-${m}`} onClick={() => change((x) => { x.made = m; })}><i aria-hidden="true" /><span>{CLOTHS[m].label}</span></button>)}
      </div>
    </>}
    <Select label="Held by" value={h.held ?? 'none'} choices={HELD.map((x) => ({ value: x.id, label: rope ? x.rope : x.cloth }))} onChange={(v) => change((x) => { if (v === 'none') delete x.held; else x.held = v as Held; })} />
    <Slider label="Wind" value={wind} min={0} max={MAX_WIND} step={0.5} reset={0} format={(x) => `${x} m/s`} onChange={(x) => change((y) => { if (x) y.wind = blow(x); else delete y.wind; }, 'wind')} />
    {!rope && sheetOf(o).closed && <Slider label="Blown up" value={h.puff ?? 0} min={0} max={MAX_PUFF} step={0.05} reset={1} format={(x) => (x ? `${Math.round(x * 100)}%` : 'Empty')} onChange={(x) => change((y) => { if (x) y.puff = x; else delete y.puff; }, 'puff')} />}
    <div className="scene-row"><Button kind="quiet" onClick={onPlay}>Play again</Button><Button onClick={onKeep}>Keep this shape</Button></div>
    <p className="muted scene-empty-line">The same every time. Keep this shape stops it as it hangs at this frame.</p>
  </>;
}

/** Pixels of the drag for each metre a second of the push. */
const PER = 18;
/** The ways things fall, dotted over the view, and the push being drawn. */
export function FallPaths({ objects, run, chosen, toScreen, facing, drawing, onPush }: {
  objects: readonly SceneObject[]; run: Run | undefined; chosen: readonly string[]; toScreen: (p: Vec3) => [number, number];
  /** Where the pointer is on the plane through `p` that faces the eye. */ facing: (clientX: number, clientY: number, p: Vec3) => Vec3;
  /** The object whose push is being drawn. */ drawing: SceneObject | null; onPush: (push: Vec3) => void;
}) {
  const [at, setAt] = useState<{ x: number; y: number; push: Vec3 } | null>(null);
  const line = (p: Float64Array) => {
    const every = Math.max(1, Math.floor(p.length / 6 / 240)) * 6, out: string[] = [];
    let was: [number, number] | null = null;
    for (let i = 0; i < p.length; i += every) {
      const q = toScreen([p[i]!, p[i + 1]!, p[i + 2]!]);
      if (Math.abs(q[0]) > 1e4 || Math.abs(q[1]) > 1e4 || (was && Math.hypot(q[0] - was[0], q[1] - was[1]) < 1)) continue;
      out.push(`${q[0].toFixed(1)},${q[1].toFixed(1)}`);
      was = q;
    }
    return out.length > 1 ? out.join(' ') : '';
  };
  const start = drawing ? toScreen(drawing.at) : null;
  const take = (e: ReactPointerEvent<SVGRectElement>) => {
    if (e.button !== 0 || !drawing) return;
    e.preventDefault(); e.stopPropagation();
    const box = e.currentTarget.getBoundingClientRect(), from = drawing.at;
    let last: Vec3 | null = null;
    const move = (ev: PointerEvent) => {
      const x = ev.clientX - box.left, y = ev.clientY - box.top, [sx, sy] = toScreen(from), p = facing(ev.clientX, ev.clientY, from), d = p.map((v, k) => v - from[k]!) as Vec3, l = Math.hypot(...d) || 1;
      const v = Math.min(MAX_PUSH, Math.round((Math.hypot(x - sx, y - sy) / PER) * 2) / 2);
      last = d.map((c) => Math.round((c / l) * v * 100) / 100) as Vec3;
      setAt({ x, y, push: last });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', () => { window.removeEventListener('pointermove', move); setAt(null); if (last) onPush(last); }, { once: true });
  };
  const pushed = objects.filter((o) => o.falls?.push && chosen.includes(o.id)).at(-1);
  const mark = !at && !drawing && pushed ? toScreen(pushed.at) : null;
  return (
    <svg className="scene-fall-paths" aria-label="How things fall" data-drawing={!!drawing || undefined}>
      {run && objects.slice(0, 400).map((o) => { const p = o.falls && run.paths.get(o.id), d = p ? line(p) : ''; return d ? <polyline key={o.id} data-on={chosen.includes(o.id) || undefined} points={d} /> : null; })}
      {drawing && <rect width="100%" height="100%" onPointerDown={take} />}
      {start && at && <><line className="scene-push" x1={start[0]} y1={start[1]} x2={at.x} y2={at.y} /><circle className="scene-push-end" cx={at.x} cy={at.y} r={5} /></>}
      {start && !at && <circle className="scene-push-end" cx={start[0]} cy={start[1]} r={7} />}
      {at ? <text x={at.x} y={at.y - 14} textAnchor="middle">Pushed at {speed(at.push)} m a second</text> : mark && <text x={mark[0]} y={mark[1] - 16} textAnchor="middle">Pushed at {speed(pushed!.falls!.push!)} m a second</text>}
    </svg>
  );
}
