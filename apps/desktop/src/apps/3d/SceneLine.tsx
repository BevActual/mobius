/** A line in the scene (scene-line.ts): its points over the view to drag, drawing one by hand, and its lines in the Inspector. */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { matrixOf, type Line, type LinePoint, type SceneObject, type Vec3 } from './scene-format';
import { invertAffine } from './scene-edit';
import { LINE_FORMS, along, isClosed, pointBetween } from './scene-line';
import { Button, Segmented, Slider, Switch } from '../../ui';

type Ray = { o: Vec3; d: Vec3 };
type ToScreen = (p: Vec3) => [number, number];
const put = (m: ArrayLike<number>, p: Vec3): Vec3 => [0, 1, 2].map((k) => m[k]! * p[0] + m[4 + k]! * p[1] + m[8 + k]! * p[2] + m[12 + k]!) as Vec3;
const round = (p: Vec3): Vec3 => p.map((v) => Math.round(v * 1e4) / 1e4) as Vec3;
const path = (pts: readonly [number, number][]) => pts.map((p) => p.map((v) => v.toFixed(1)).join()).join(' ');

/** The line's points: drag one, press between two for a new one, double-click for a sharp turn, Delete takes one out. */
export function LineLayer({ o, chosen, onChoose, ray, facing, toScreen, onPoints }: {
  o: SceneObject & { line: Line }; chosen: number | null; onChoose: (i: number | null) => void; ray: (x: number, y: number) => Ray; facing: (x: number, y: number, p: Vec3) => Vec3; toScreen: ToScreen;
  onPoints: (points: LinePoint[], drag?: string) => void;
}) {
  const { line } = o, m = matrixOf(o), inv = invertAffine(m), closed = isClosed(line), n = line.points.length, strokes = useRef(0);
  const now = useRef({ line, chosen, onPoints, onChoose });
  now.current = { line, chosen, onPoints, onChoose };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const { line: l, chosen: i } = now.current;
      if (i === null || (e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); now.current.onChoose(null); }
      if ((e.key === 'Delete' || e.key === 'Backspace' || e.key.toLowerCase() === 'x') && !e.ctrlKey && !e.metaKey && l.points.length > 2) { e.preventDefault(); e.stopPropagation(); now.current.onPoints(l.points.filter((_, k) => k !== i)); now.current.onChoose(null); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  /** Where the pointer takes a point: across the view, or over the plane a flat or a turned line lies in. */
  const at = (x: number, y: number, p: Vec3): Vec3 => {
    const flat = line.form === 'flat' ? 2 : line.form === 'turned' ? 1 : null;
    if (flat === null) return round(put(inv, facing(x, y, put(m, p))));
    const r = ray(x, y), from = put(inv, r.o), to = put(inv, [r.o[0] + r.d[0], r.o[1] + r.d[1], r.o[2] + r.d[2]]), d = to[flat]! - from[flat]!, t = -from[flat]! / d;
    if (Math.abs(d) < 0.02 || t <= 0) return p;
    const q = [0, 1, 2].map((k) => from[k]! + (to[k]! - from[k]!) * t) as Vec3; q[flat] = 0;
    if (line.form === 'turned') q[0] = Math.max(0, q[0]);
    return round(q);
  };
  const take = (e: ReactPointerEvent, i: number, points: LinePoint[]) => {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation();
    onChoose(i);
    const drag = `line point ${++strokes.current}`, x0 = e.clientX, y0 = e.clientY, was = points[i]!.at, grab = at(x0, y0, was);
    let moved = points !== line.points;
    if (moved) onPoints(points, drag);
    const move = (ev: PointerEvent) => { moved ||= Math.hypot(ev.clientX - x0, ev.clientY - y0) > 2; if (!moved) return; const q = at(ev.clientX, ev.clientY, was); onPoints(points.map((p, k) => (k === i ? { ...p, at: round([was[0] + q[0] - grab[0], was[1] + q[1] - grab[1], was[2] + q[2] - grab[2]]) } : p)), drag); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', () => window.removeEventListener('pointermove', move), { once: true });
  };
  const run = along(line).map((s) => toScreen(put(m, s.p)));
  if (closed && run.length) run.push(run[0]!);
  return (
    <svg className="scene-bones scene-line-points" aria-label={`Points of ${o.name}`}>
      <polyline points={path(run)} />
      {line.points.slice(0, closed ? n : n - 1).map((_, i) => {
        const made = pointBetween(line, i), [x, y] = toScreen(put(m, made.at));
        return <g key={`m${i}`} className="scene-joint" transform={`translate(${x} ${y})`} role="button" aria-label={`Add a point after ${i + 1}`} onPointerDown={(e) => take(e, i + 1, [...line.points.slice(0, i + 1), made, ...line.points.slice(i + 1)])}><circle r={10} className="scene-joint-reach" /><circle r={2.5} className="scene-line-between" /></g>;
      })}
      {line.points.map((p, i) => {
        const [x, y] = toScreen(put(m, p.at));
        return <g key={i} className="scene-joint" data-held={chosen === i || undefined} transform={`translate(${x} ${y})`} role="button" aria-label={`Point ${i + 1}`} onPointerDown={(e) => take(e, i, line.points)}
          onDoubleClick={(e) => { e.stopPropagation(); onPoints(line.points.map((q, k) => { if (k !== i) return q; const { sharp, ...rest } = q; return sharp ? rest : { ...rest, sharp: true }; })); }}>
          <circle r={13} className="scene-joint-reach" />{p.sharp ? <rect x={-4.500} y={-4.500} width={9} height={9} className="scene-joint-dot" /> : <circle r={5} className="scene-joint-dot" />}</g>;
      })}
    </svg>
  );
}

/** Fewer points that say the same line, to within `off` pixels. */
export function thinned(pts: readonly [number, number][], off: number): number[] {
  const keep = new Set([0, pts.length - 1]), cut = (a: number, b: number) => {
    let far = off, at = -1; const [x0, y0] = pts[a]!, [x1, y1] = pts[b]!, l = Math.hypot(x1 - x0, y1 - y0);
    for (let i = a + 1; i < b; i++) { const [x, y] = pts[i]!, d = l < 1e-6 ? Math.hypot(x - x0, y - y0) : Math.abs((x - x0) * (y1 - y0) - (y - y0) * (x1 - x0)) / l; if (d > far) { far = d; at = i; } }
    if (at > 0) { keep.add(at); cut(a, at); cut(at, b); }
  };
  if (pts.length > 2) cut(0, pts.length - 1);
  return [...keep].sort((a, b) => a - b);
}

/** Drawing a line over the scene: click from place to place, or draw it by hand; it lies on whatever is under the pointer. */
export function LineDraw({ on, toScreen, onDone, onLeave }: { /** What is under the pointer: a shape, or the floor. */ on: (x: number, y: number) => Vec3 | null; toScreen: ToScreen; onDone: (points: Vec3[], closed: boolean) => void; onLeave: () => void }) {
  const [points, setPoints] = useState<Vec3[]>([]), [at, setAt] = useState<Vec3 | null>(null), [hand, setHand] = useState<Vec3[]>([]);
  const now = useRef({ points, onDone, onLeave }), held = useRef<{ spots: { p: Vec3; s: [number, number] }[] } | null>(null);
  now.current = { points, onDone, onLeave };
  const end = (all: Vec3[], closed = false) => { if (all.length > 1) now.current.onDone(all, closed); else now.current.onLeave(); };
  const finish = useRef(end);
  finish.current = end;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); now.current.onLeave(); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish.current(now.current.points); }
      else if (e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); setPoints((p) => p.slice(0, -1)); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  const spot = (e: ReactPointerEvent) => { const r = e.currentTarget.getBoundingClientRect(), p = on(e.clientX, e.clientY); return p && { p, s: [e.clientX - r.left, e.clientY - r.top] as [number, number] }; };
  const shown = [...points, ...hand, ...(at && !hand.length ? [at] : [])], first = points[0] && toScreen(points[0]);
  return (
    <svg className="scene-lines scene-knife scene-draw-line" role="application" aria-label="Draw a line"
      onPointerDown={(e) => {
        if (e.button) { end(points); return; }
        const s = spot(e);
        if (!s) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        if (points.length > 2 && first && Math.hypot(first[0] - s.s[0], first[1] - s.s[1]) < 10) { end(points, true); return; }
        held.current = { spots: [s] };
      }}
      onPointerMove={(e) => { const s = spot(e); setAt(s?.p ?? null); const h = held.current; if (!h || !s) return; const l = h.spots.at(-1)!.s; if (Math.hypot(l[0] - s.s[0], l[1] - s.s[1]) > 5) { h.spots.push(s); setHand(h.spots.map((x) => x.p)); } }}
      onPointerUp={() => {
        const h = held.current; held.current = null; setHand([]);
        if (!h) return;
        // A line drawn by hand is done when the pointer is let go; a click is one point of it.
        if (h.spots.length < 4) { setPoints([...points, h.spots[0]!.p]); return; }
        const s = h.spots.map((x) => x.s), a = s[0]!, b = s.at(-1)!, round_ = !points.length && s.length > 12 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 14, keep = thinned(s, 3).map((i) => h.spots[i]!.p);
        end([...points, ...(round_ ? keep.slice(0, -1) : keep)], round_ && keep.length > 3);
      }}
      onDoubleClick={() => end(points.slice(0, Math.max(2, points.length - 1)))} onContextMenu={(e) => e.preventDefault()}>
      <rect width="100%" height="100%" />
      <polyline points={path(shown.map(toScreen))} />
      {points.map((p, i) => { const [x, y] = toScreen(p); return <circle key={i} cx={x} cy={y} r={4} data-on={i === 0 || undefined} />; })}
    </svg>
  );
}

const long = (v: number) => (v < 0.01 ? `${Math.round(v * 10000) / 10} mm` : v < 1 ? `${Math.round(v * 1000) / 10} cm` : `${Math.round(v * 100) / 100} m`);
export function LineGroup({ line, chosen, onLine }: { line: Line; chosen: number | null; onLine: (fn: (l: Line) => void, drag?: string) => void }) {
  const i = chosen !== null && line.points[chosen] ? chosen : null, p = i === null ? null : line.points[i]!;
  return (
    <div className="scene-group" role="group" aria-label="Line">
      <strong>Line</strong>
      <Segmented<Line['form']> label="What stands along it" wide value={line.form} choices={LINE_FORMS} onChange={(form) => onLine((l) => { l.form = form; if (form === 'ribbon') l.width ??= l.thick * 5; })} />
      {line.form === 'ribbon' && <Slider label="Width" value={line.width ?? line.thick * 10} min={0.005} max={20} step={0.001} scale="log" format={long} onChange={(v) => onLine((l) => { l.width = v; }, 'line width')} />}
      <Slider label={line.form === 'turned' ? 'Wall' : line.form === 'flat' ? 'Depth' : 'Thickness'} value={line.thick} min={0.001} max={5} step={0.001} scale="log" format={long} onChange={(v) => onLine((l) => { l.thick = v; }, 'line thickness')} />
      {(line.form === 'pipe' || line.form === 'ribbon') && line.points.length > 2 && <Switch label="Joined end to end" checked={!!line.closed} onChange={(v) => onLine((l) => { if (v) l.closed = true; else delete l.closed; })} />}
      {i === null || !p ? <p className="muted">Drag its points. Press between two for one more, double-click one for a sharp turn.</p> : <>
        <Switch label={`Sharp turn at point ${i + 1}`} checked={!!p.sharp} onChange={(v) => onLine((l) => { const q = l.points[i]; if (q) { if (v) q.sharp = true; else delete q.sharp; } })} />
        {(line.form === 'pipe' || line.form === 'ribbon') && <Slider label="Thickness there" value={p.wide ?? 1} min={0.05} max={5} step={0.05} scale="log" reset={1} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => onLine((l) => { const q = l.points[i]; if (q) { if (Math.abs(v - 1) > 1e-3) q.wide = v; else delete q.wide; } }, 'line there')} />}
        <Button kind="quiet" disabled={line.points.length <= 2} title="Take this point out (Delete)" onClick={() => onLine((l) => { l.points.splice(i, 1); })}>Take the point out</Button>
      </>}
    </div>
  );
}
