import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button, Dialog } from './ui';
import { OUTLINES, crossesItself } from './cad-format';
import { CONSTRAINT_MARKS, afterInsert, afterRemove, describe, edgesOf, solve, type Constraint } from './cad-sketch';

type Pt = [number, number];

/**
 * Model's outline editor: a prism's outline seen from above (x, y), or a turned shape's half side (r out from the axis,
 * z up) shown with its mirror greyed so the whole silhouette reads. Click to add a point after the chosen one, drag to
 * move (0.5 mm steps; Alt for 0.1), click a + on an edge to put a point in, Delete takes the chosen point out.
 *
 * It is also CAD's sketcher: click an edge (Shift+click a second) to give it rules (a length, horizontal, vertical,
 * equal, parallel, at right angles) or a point to fix it. The rules hold as points are dragged; the outline turns from
 * blue to black once nothing is left free, as SolidWorks shows a fully defined sketch.
 */
export function OutlineDialog({ open, onOpenChange, kind, points, constraints = [], onDone }: {
  open: boolean; onOpenChange: (o: boolean) => void; kind: 'prism' | 'turned'; points: readonly Pt[]; constraints?: readonly Constraint[]; onDone: (points: Pt[], constraints: Constraint[]) => void;
}) {
  const [pts, setPts] = useState<Pt[]>(() => points.map((p) => [p[0], p[1]]));
  const [rules, setRules] = useState<Constraint[]>(() => [...constraints]);
  const [chosen, setChosen] = useState<number | null>(null);
  /** Chosen edges, for rules: one or two. */
  const [edges, setEdges] = useState<number[]>([]);
  const [lengthText, setLengthText] = useState('');
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ i: number; moved: boolean } | null>(null);
  useEffect(() => { if (open) { setPts(points.map((p) => [p[0], p[1]])); setRules([...constraints]); setChosen(null); setEdges([]); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const solved = useMemo(() => solve(pts, rules), [pts, rules]);
  /** The rules added to or taken from, and the points moved so they hold. */
  const setRulesAndSolve = (next: Constraint[]) => { setRules(next); setPts(solve(pts, next).points); };
  const addRule = (c: Constraint) => {
    // A new length on an edge takes the old one's place; the same rule twice is kept once.
    const same = (x: Constraint) => x.kind === c.kind && JSON.stringify(edgesOf(x).sort()) === JSON.stringify(edgesOf(c).sort()) && (c.kind !== 'fix' || (x.kind === 'fix' && x.point === c.point));
    setRulesAndSolve([...rules.filter((x) => !same(x)), c]);
  };
  const edgeLength = (e: number) => { const a = pts[e]!, b = pts[(e + 1) % pts.length]!; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
  const turned = kind === 'turned';
  const [x0, y0, w, h] = useMemo(() => {
    const xs = [0, ...pts.map((p) => p[0]), ...(turned ? pts.map((p) => -p[0]) : [])], ys = [0, ...pts.map((p) => p[1])];
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const span = Math.max(30, maxX - minX, maxY - minY) * 1.3;
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    return [cx - span * 0.75, -(cy + span / 2), span * 1.5, span];
    // The frame is kept while dragging so the drawing does not slide away under the pointer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pts.length, kind]);
  const unit = w / 600;
  const grid = useMemo(() => {
    const every = w > 160 ? 5 : 1;
    const lines: { v: number; major: boolean; across: boolean }[] = [];
    for (let v = Math.ceil(x0 / every) * every; v <= x0 + w; v += every) lines.push({ v, major: Math.round(v) % 10 === 0, across: false });
    for (let v = Math.ceil(-(y0 + h) / every) * every; v <= -y0; v += every) lines.push({ v, major: Math.round(v) % 10 === 0, across: true });
    return lines;
  }, [x0, y0, w, h]);
  const crossed = crossesItself(pts);

  const at = (e: { clientX: number; clientY: number; altKey: boolean }): Pt => {
    const m = svg.current?.getScreenCTM();
    if (!m) return [0, 0];
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const step = e.altKey ? 0.1 : 0.5;
    const snap = (v: number) => Math.round(v / step) * step;
    return [turned ? Math.max(0, snap(p.x)) : snap(p.x), snap(-p.y)];
  };
  const pressBack = (e: ReactPointerEvent) => {
    if (e.button !== 0 || pts.length >= 500) return;
    const p = at(e);
    const after = chosen ?? pts.length - 1;
    setPts((list) => [...list.slice(0, after + 1), p, ...list.slice(after + 1)]);
    setRules((r) => afterInsert(r, after));
    setChosen(after + 1);
    setEdges([]);
  };
  const pressPoint = (e: ReactPointerEvent, i: number) => {
    e.stopPropagation();
    e.preventDefault();
    setChosen(i);
    setEdges([]);
    drag.current = { i, moved: false };
    const move = (ev: PointerEvent) => {
      if (!drag.current) return;
      drag.current.moved = true;
      const p = at(ev);
      // The rules hold as it moves: the point goes as near the pointer as they let it.
      setPts((list) => (rulesNow.current.length ? solve(list, rulesNow.current, { point: drag.current!.i, to: p }).points : list.map((q, k) => (k === drag.current!.i ? p : q))));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', () => { window.removeEventListener('pointermove', move); drag.current = null; }, { once: true });
  };
  const insert = (e: ReactPointerEvent, i: number) => {
    e.stopPropagation();
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    const mid: Pt = [Math.round((a[0] + b[0]) * 5) / 10, Math.round((a[1] + b[1]) * 5) / 10];
    setPts((list) => [...list.slice(0, i + 1), mid, ...list.slice(i + 1)]);
    setRules((r) => afterInsert(r, i));
    setChosen(i + 1);
    setEdges([]);
  };
  const pressEdge = (e: ReactPointerEvent, i: number) => {
    e.stopPropagation();
    e.preventDefault();
    setChosen(null);
    setEdges((list) => (e.shiftKey || e.ctrlKey || e.metaKey ? (list.includes(i) ? list.filter((x) => x !== i) : [...list, i].slice(-2)) : [i]));
    setLengthText(String(Math.round(edgeLength(i) * 1000) / 1000));
  };
  const removeChosen = () => {
    if (chosen === null || pts.length <= 3) return;
    setRules((r) => afterRemove(r, chosen, pts.length));
    setPts((list) => list.filter((_, k) => k !== chosen));
    setChosen(null);
  };
  const rulesNow = useRef(rules);
  rulesNow.current = rules;
  const toSvg = (p: Pt) => `${p[0]},${-p[1]}`;
  const defined = rules.length > 0 && solved.free === 0 && !solved.broken.length;
  // The marks along each edge: its rules' letters, and its length when it has one.
  const marks = pts.map((_, e) => {
    const on = rules.filter((c) => c.kind !== 'fix' && c.kind !== 'length' && edgesOf(c).includes(e));
    const len = rules.find((c): c is Extract<Constraint, { kind: 'length' }> => c.kind === 'length' && c.edge === e);
    return { text: on.map((c) => CONSTRAINT_MARKS[c.kind as Exclude<Constraint['kind'], 'length'>]).join(' '), len: len ? `${Math.round(len.value * 100) / 100}` : '' };
  });
  const names = turned ? ['Out from the axis (R)', 'Height (Z)'] : ['X', 'Y'];
  const sel = chosen !== null ? pts[chosen] : undefined;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} wide className="cad-outline-dialog"
      title={turned ? 'Draw the side to turn' : 'Draw the outline'}
      description={turned ? 'Half the side of the shape, out from the axis it spins round. Click to add points, drag to move them.' : 'The shape seen from above, pulled up to its height. Click to add points, drag to move them.'}
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={crossed} onClick={() => { onDone(pts.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]), rules); onOpenChange(false); }}>Done</Button></>}>
      <div className="cad-outline">
        <div className="cad-outline-starts" role="group" aria-label="Start from">
          {OUTLINES[kind].map((o) => <Button key={o.name} kind="quiet" onClick={() => { setPts(o.points.map((p) => [p[0], p[1]])); setRules([]); setChosen(null); setEdges([]); }}>{o.name}</Button>)}
        </div>
        <svg ref={svg} className="cad-outline-draw" role="application" aria-label={turned ? 'Side' : 'Outline'} viewBox={`${x0} ${y0} ${w} ${h}`} preserveAspectRatio="xMidYMid meet"
          tabIndex={0} onPointerDown={pressBack} onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); removeChosen(); } }}>
          {grid.map((g, i) => g.across
            ? <line key={i} x1={x0} x2={x0 + w} y1={-g.v} y2={-g.v} className="cad-outline-grid" data-major={g.major || undefined} strokeWidth={unit} />
            : <line key={i} y1={y0} y2={y0 + h} x1={g.v} x2={g.v} className="cad-outline-grid" data-major={g.major || undefined} strokeWidth={unit} />)}
          <line x1={x0} x2={x0 + w} y1={0} y2={0} className="cad-outline-axis" strokeWidth={unit * 1.5} />
          <line y1={y0} y2={y0 + h} x1={0} x2={0} className="cad-outline-axis" data-spin={turned || undefined} strokeWidth={unit * 1.5} strokeDasharray={turned ? `${unit * 8} ${unit * 5}` : undefined} />
          {turned && <polygon points={pts.map((p) => toSvg([-p[0], p[1]])).join(' ')} className="cad-outline-ghost" strokeWidth={unit} />}
          <polygon points={pts.map(toSvg).join(' ')} className="cad-outline-shape" data-crossed={crossed || undefined} data-defined={defined || undefined} strokeWidth={unit * 2} />
          {pts.map((p, i) => {
            const q = pts[(i + 1) % pts.length]!;
            const bad = solved.broken.some((k) => edgesOf(rules[k]!).includes(i));
            return <line key={`e${i}`} x1={p[0]} y1={-p[1]} x2={q[0]} y2={-q[1]} className="cad-outline-edge" data-chosen={edges.includes(i) || undefined} data-bad={bad || undefined} strokeWidth={unit * 10}
              role="button" aria-label={`Edge ${i + 1}`} aria-pressed={edges.includes(i)} onPointerDown={(e) => pressEdge(e, i)} />;
          })}
          {pts.map((p, i) => {
            const q = pts[(i + 1) % pts.length]!, m = marks[i]!;
            if (!m.text && !m.len) return null;
            // Set off to the outside of the edge a little, so it does not sit on the line.
            const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
            const ox = (dy / l) * unit * 14, oy = (-dx / l) * unit * 14;
            return <text key={`t${i}`} x={(p[0] + q[0]) / 2 + ox} y={-((p[1] + q[1]) / 2 + oy)} className="cad-outline-mark" fontSize={unit * 12} textAnchor={Math.abs(ox) > Math.abs(oy) * 1.5 ? (ox > 0 ? 'start' : 'end') : 'middle'} dominantBaseline="middle">{[m.len, m.text].filter(Boolean).join('  ')}</text>;
          })}
          {pts.map((p, i) => {
            const q = pts[(i + 1) % pts.length]!;
            return <circle key={`m${i}`} cx={(p[0] + q[0]) / 2} cy={-(p[1] + q[1]) / 2} r={unit * 5} className="cad-outline-mid" strokeWidth={unit} onPointerDown={(e) => insert(e, i)}><title>Put a point here</title></circle>;
          })}
          {pts.map((p, i) => (
            <circle key={i} cx={p[0]} cy={-p[1]} r={unit * 7} className="cad-outline-point" data-chosen={i === chosen || undefined} data-fixed={rules.some((c) => c.kind === 'fix' && c.point === i) || undefined} strokeWidth={unit * 1.5}
              role="button" aria-label={`Point ${i + 1}`} aria-pressed={i === chosen} onPointerDown={(e) => pressPoint(e, i)} />
          ))}
        </svg>
        <div className="cad-outline-foot">
          {sel ? (
            <>
              <span className="muted">Point {chosen! + 1} of {pts.length}</span>
              {[0, 1].map((k) => (
                <label key={k} className="cad-field">
                  <span>{names[k]}</span>
                  <input type="number" aria-label={names[k]} step={0.5} value={sel[k]} min={turned && k === 0 ? 0 : undefined}
                    onChange={(e) => { const v = Number(e.target.value); if (e.target.value === '' || !Number.isFinite(v)) return; setPts((list) => list.map((q, i) => (i === chosen ? (k === 0 ? [turned ? Math.max(0, v) : v, q[1]] : [q[0], v]) : q))); }} />
                </label>
              ))}
              <Button kind="quiet" disabled={pts.length <= 3} onClick={removeChosen}>Remove the point</Button>
            </>
          ) : <span className="muted">{pts.length} points. Choose one to type its place, or start from a shape above.</span>}
          {crossed && <span className="cad-bad" role="alert">The outline crosses itself: move a point so it doesn’t.</span>}
        </div>
        <div className="cad-outline-rules" role="group" aria-label="Rules">
          {edges.length === 1 && <>
            <span className="muted">Edge {edges[0]! + 1}</span>
            <label className="cad-field">
              <span>Length (mm)</span>
              <input type="number" aria-label="Length (mm)" min={0.01} step={0.5} value={lengthText} onChange={(e) => setLengthText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const v = Number(lengthText); if (v > 0) addRule({ kind: 'length', edge: edges[0]!, value: v }); } }} />
            </label>
            <Button onClick={() => { const v = Number(lengthText); if (v > 0) addRule({ kind: 'length', edge: edges[0]!, value: v }); }}>Set length</Button>
            <Button onClick={() => addRule({ kind: 'horizontal', edge: edges[0]! })}>Horizontal</Button>
            <Button onClick={() => addRule({ kind: 'vertical', edge: edges[0]! })}>Vertical</Button>
            <span className="muted">Shift+click another edge for equal, parallel or at right angles.</span>
          </>}
          {edges.length === 2 && <>
            <span className="muted">Edges {edges[0]! + 1} and {edges[1]! + 1}</span>
            <Button onClick={() => addRule({ kind: 'equal', edges: [edges[0]!, edges[1]!] })}>Equal</Button>
            <Button onClick={() => addRule({ kind: 'parallel', edges: [edges[0]!, edges[1]!] })}>Parallel</Button>
            <Button onClick={() => addRule({ kind: 'perpendicular', edges: [edges[0]!, edges[1]!] })}>At right angles</Button>
          </>}
          {chosen !== null && sel && <Button onClick={() => addRule({ kind: 'fix', point: chosen, at: [sel[0], sel[1]] })}>Fix this point</Button>}
          {!edges.length && chosen === null && <span className="muted">Click an edge to give it a length or a direction; Shift+click a second to make them equal, parallel or at right angles.</span>}
        </div>
        {rules.length > 0 && (
          <div className="cad-outline-list">
            <span className="cad-outline-state" data-defined={defined || undefined} data-bad={solved.broken.length > 0 || undefined} role="status">
              {solved.broken.length ? 'Some rules disagree: take one away.' : defined ? 'Fully defined' : `${solved.free} more to hold it still`}
            </span>
            <ul aria-label="The outline’s rules">
              {rules.map((c, k) => (
                <li key={k} data-bad={solved.broken.includes(k) || undefined}>
                  <span>{describe(c)}</span>
                  <button type="button" className="cad-outline-unrule" aria-label={`Take away: ${describe(c)}`} title="Take this rule away" onClick={() => setRulesAndSolve(rules.filter((_, j) => j !== k))}>×</button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}
