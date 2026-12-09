import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button, Dialog } from './ui';
import { OUTLINES, crossesItself } from './cad-format';
import { evaluate, isPlainNumber } from './cad-params';
import { CONSTRAINT_MARKS, afterInsert, afterRemove, arcOf, describe, edgeMiddle, edgesOf, expandOutline, outlinePath, roundCorner, solve, type Constraint } from './cad-sketch';

type Pt = [number, number];

/**
 * Model's outline editor: a prism's outline seen from above (x, y), or a turned shape's half side (r out from the axis,
 * z up) shown with its mirror greyed so the whole silhouette reads. Click to add a point after the chosen one, drag to
 * move (0.5 mm steps; Alt for 0.1), click a + on an edge to put a point in, Delete takes the chosen point out.
 *
 * It is also CAD's sketcher: click an edge (Shift+click a second) to give it rules (a length, horizontal, vertical,
 * equal, parallel, at right angles) or a point to fix it. The rules hold as points are dragged; the outline turns from
 * blue to black once nothing is left free, as SolidWorks shows a fully defined sketch.
 *
 * An edge can bow out as an arc (its bulge, as DXF has it), a corner can be rounded with an arc that runs smoothly into
 * both edges, and arcs take a radius rule; "smooth here" keeps two edges running on into each other at a point.
 */
/** One edge as an SVG path, from `a` to `b`, an arc when it bows. */
function edgePath(a: Pt, b: Pt, bulge: number): string {
  const arc = arcOf(a, b, bulge);
  return arc ? `M${a[0]},${-a[1]} A${arc.r},${arc.r} 0 ${Math.abs(arc.sweep) > Math.PI ? 1 : 0} ${arc.sweep > 0 ? 0 : 1} ${b[0]},${-b[1]}` : `M${a[0]},${-a[1]} L${b[0]},${-b[1]}`;
}
/** The bulge of each half of an arc cut in two at its middle. */
const halfBulge = (b: number) => Math.tan(Math.atan(b) / 2);

export function OutlineDialog({ open, onOpenChange, kind, points, constraints = [], bulges = [], guide, values = {}, onDone }: {
  open: boolean; onOpenChange: (o: boolean) => void; kind: 'prism' | 'turned'; points: readonly Pt[]; constraints?: readonly Constraint[]; bulges?: readonly number[];
  /** The part's parameters, so a length or radius can be a sum of them (width - 2 * wall) that follows them. */
  values?: Readonly<Record<string, number>>;
  /** The edges of the face it is drawn on, in its own frame, shown under it to draw against. */
  guide?: readonly (readonly Pt[])[];
  onDone: (points: Pt[], constraints: Constraint[], bulges: number[]) => void;
}) {
  const [pts, setPts] = useState<Pt[]>(() => points.map((p) => [p[0], p[1]]));
  /** Each edge's bow: 0 straight. */
  const [bl, setBl] = useState<number[]>(() => points.map((_, e) => bulges[e] ?? 0));
  const [rules, setRules] = useState<Constraint[]>(() => [...constraints]);
  const [chosen, setChosen] = useState<number | null>(null);
  /** Chosen edges, for rules: one or two. */
  const [edges, setEdges] = useState<number[]>([]);
  const [lengthText, setLengthText] = useState('');
  const [radiusText, setRadiusText] = useState('3');
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ i: number; moved: boolean } | null>(null);
  useEffect(() => { if (open) { setPts(points.map((p) => [p[0], p[1]])); setBl(points.map((_, e) => bulges[e] ?? 0)); setRules([...constraints]); setChosen(null); setEdges([]); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const solved = useMemo(() => solve(pts, rules, undefined, bl), [pts, rules, bl]);
  /** The outline (points, bows, rules) set together, moved so the rules hold. */
  const setAll = (p: Pt[], b: number[], next: Constraint[]) => { const s = solve(p, next, undefined, b); setRules(next); setPts(s.points); setBl(s.bulges); };
  const setRulesAndSolve = (next: Constraint[]) => setAll(pts, bl, next);
  /** A typed length or radius: a number, or a sum of the part's parameters kept with the rule. Null when it does not work out. */
  const sized = (text: string): { value: number; expr?: string } | null => {
    const t = text.trim();
    if (!t) return null;
    if (isPlainNumber(t)) { const v = Number(t); return v > 0 ? { value: v } : null; }
    try { const v = evaluate(t, values); return v > 0 ? { value: v, expr: t } : null; } catch { return null; }
  };
  const sizeRule = (kind: 'length' | 'radius', e: number, text: string) => { const got = sized(text); if (got) addRule({ kind, edge: e, ...got }); };
  const SUM_HINT = 'A number, or a sum of the part’s parameters (as width - 2 * wall) that follows them';
  const addRule = (c: Constraint) => {
    // A new length on an edge takes the old one's place; the same rule twice is kept once.
    const same = (x: Constraint) => x.kind === c.kind && JSON.stringify(edgesOf(x).sort()) === JSON.stringify(edgesOf(c).sort()) && (!('point' in c) || ('point' in x && x.point === c.point));
    setRulesAndSolve([...rules.filter((x) => !same(x)), c]);
  };
  const edgeLength = (e: number) => { const a = pts[e]!, b = pts[(e + 1) % pts.length]!; return Math.hypot(b[0] - a[0], b[1] - a[1]); };
  const edgeRadius = (e: number) => arcOf(pts[e]!, pts[(e + 1) % pts.length]!, bl[e] ?? 0)?.r ?? 0;
  /** Which way is out: an arc made from a straight edge bows away from the inside. */
  const outward = useMemo(() => { let a = 0; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]!; a += p[0] * q[1] - q[0] * p[1]; }); return a >= 0 ? 1 : -1; }, [pts]);
  const makeArc = (e: number) => setAll(pts, bl.map((b, k) => (k === e ? 0.4 * outward : b)), rules);
  const makeStraight = (e: number) => setAll(pts, bl.map((b, k) => (k === e ? 0 : b)), rules.filter((c) => !(c.kind === 'radius' && c.edge === e)));
  const bowOtherWay = (e: number) => setAll(pts, bl.map((b, k) => (k === e ? -b : b)), rules);
  /** Rounds the corner at point i: two points where the arc meets the edges, an arc between running smoothly into both. */
  const roundAt = (i: number, r: number) => {
    const n = pts.length, before = (i - 1 + n) % n;
    if (bl[before] || bl[i]) return;
    const made = roundCorner(pts, i, r);
    if (!made) return;
    const nextPts = [...pts.slice(0, i), made.a, made.b, ...pts.slice(i + 1)];
    const nextBl = [...bl.slice(0, i), made.bulge, ...bl.slice(i)];
    // The edges either side keep their direction rules but not their lengths; what was on the corner point goes.
    const e = (x: number) => (x >= i ? x + 1 : x);
    const kept = rules.flatMap((c): Constraint[] => {
      if (c.kind === 'fix' || c.kind === 'tangent') return c.point === i ? [] : [{ ...c, point: e(c.point) }];
      if (c.kind === 'length' && (c.edge === before || c.edge === i)) return [];
      if ('edge' in c) return [{ ...c, edge: e(c.edge) }];
      return [{ ...c, edges: [e(c.edges[0]), e(c.edges[1])] }];
    });
    setAll(nextPts, nextBl, [...kept, { kind: 'tangent', point: i }, { kind: 'tangent', point: i + 1 }, { kind: 'radius', edge: i, value: r }]);
    setChosen(null);
    setEdges([i]);
    setRadiusText(String(r));
  };
  const turned = kind === 'turned';
  const [x0, y0, w, h] = useMemo(() => {
    const seen = [...pts, ...(guide ?? []).flat()];
    const xs = [0, ...seen.map((p) => p[0]), ...(turned ? pts.map((p) => -p[0]) : [])], ys = [0, ...seen.map((p) => p[1])];
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const span = Math.max(30, maxX - minX, maxY - minY) * 1.3;
    // Arcs bowing out past the points are not counted: the frame still has room round the outline for most.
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
  const drawn = useMemo(() => (bl.some(Boolean) ? expandOutline(pts, bl, 2) : pts), [pts, bl]);
  const crossed = crossesItself(drawn);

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
    // The edge the point goes into is made straight on both sides of it.
    setBl((list) => [...list.slice(0, after), 0, 0, ...list.slice(after + 1)]);
    setRules((r) => afterInsert(r, after).filter((c) => !(c.kind === 'radius' && (c.edge === after || c.edge === after + 1))));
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
      if (!rulesNow.current.length) { setPts((list) => list.map((q, k) => (k === drag.current!.i ? p : q))); return; }
      const s = solve(ptsNow.current, rulesNow.current, { point: drag.current.i, to: p }, blNow.current);
      ptsNow.current = s.points;
      blNow.current = s.bulges;
      setPts(s.points);
      setBl(s.bulges);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', () => { window.removeEventListener('pointermove', move); drag.current = null; }, { once: true });
  };
  const insert = (e: ReactPointerEvent, i: number) => {
    e.stopPropagation();
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!, bow = bl[i] ?? 0;
    // On an arc the point goes on the curve, and each half stays part of the same circle.
    const m = edgeMiddle(a, b, bow);
    const mid: Pt = bow ? [Math.round(m[0] * 1000) / 1000, Math.round(m[1] * 1000) / 1000] : [Math.round(m[0] * 10) / 10, Math.round(m[1] * 10) / 10];
    setPts((list) => [...list.slice(0, i + 1), mid, ...list.slice(i + 1)]);
    setBl((list) => [...list.slice(0, i), halfBulge(bow), halfBulge(bow), ...list.slice(i + 1)]);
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
    if (bl[i]) setRadiusText(String(Math.round(edgeRadius(i) * 1000) / 1000));
  };
  const removeChosen = () => {
    if (chosen === null || pts.length <= 3) return;
    setRules((r) => afterRemove(r, chosen, pts.length));
    // The two edges that met there become one straight edge.
    const n = pts.length, before = (chosen - 1 + n) % n;
    setBl((list) => list.flatMap((b, k) => (k === chosen ? [] : k === before ? [0] : [b])));
    setPts((list) => list.filter((_, k) => k !== chosen));
    setChosen(null);
  };
  const rulesNow = useRef(rules);
  rulesNow.current = rules;
  const ptsNow = useRef(pts);
  ptsNow.current = pts;
  const blNow = useRef(bl);
  blNow.current = bl;
  const toSvg = (p: Pt) => `${p[0]},${-p[1]}`;
  const defined = rules.length > 0 && solved.free === 0 && !solved.broken.length;
  // The marks along each edge: its rules' letters, and its length or radius when it has one.
  const marks = pts.map((_, e) => {
    const on = rules.filter((c) => (c.kind === 'horizontal' || c.kind === 'vertical' || c.kind === 'equal' || c.kind === 'parallel' || c.kind === 'perpendicular') && edgesOf(c).includes(e));
    const size = rules.find((c): c is Extract<Constraint, { kind: 'length' | 'radius' }> => (c.kind === 'length' || c.kind === 'radius') && c.edge === e);
    return { text: on.map((c) => CONSTRAINT_MARKS[c.kind as 'horizontal']).join(' '), len: size ? `${size.kind === 'radius' ? 'R' : ''}${Math.round(size.value * 100) / 100}` : '' };
  });
  const smoothAt = new Set(rules.flatMap((c) => (c.kind === 'tangent' ? [c.point] : [])));
  const names = turned ? ['Out from the axis (R)', 'Height (Z)'] : ['X', 'Y'];
  const sel = chosen !== null ? pts[chosen] : undefined;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} wide className="cad-outline-dialog"
      title={turned ? 'Draw the side to turn' : 'Draw the outline'}
      description={turned ? 'Half the side of the shape, out from the axis it spins round. Click to add points, drag to move them.' : guide ? 'The shape on the face you clicked, seen from outside the part, with the face’s edges to draw against. Click to add points, drag to move them.' : 'The shape seen from above, pulled up to its height. Click to add points, drag to move them.'}
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={crossed} onClick={() => { onDone(pts.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]), rules, bl.map((b) => Math.round(b * 1e6) / 1e6)); onOpenChange(false); }}>Done</Button></>}>
      <div className="cad-outline">
        <div className="cad-outline-starts" role="group" aria-label="Start from">
          {OUTLINES[kind].map((o) => <Button key={o.name} kind="quiet" onClick={() => { setPts(o.points.map((p) => [p[0], p[1]])); setBl(o.points.map(() => 0)); setRules([]); setChosen(null); setEdges([]); }}>{o.name}</Button>)}
        </div>
        <svg ref={svg} className="cad-outline-draw" role="application" aria-label={turned ? 'Side' : 'Outline'} viewBox={`${x0} ${y0} ${w} ${h}`} preserveAspectRatio="xMidYMid meet"
          tabIndex={0} onPointerDown={pressBack} onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); removeChosen(); } }}>
          {grid.map((g, i) => g.across
            ? <line key={i} x1={x0} x2={x0 + w} y1={-g.v} y2={-g.v} className="cad-outline-grid" data-major={g.major || undefined} strokeWidth={unit} />
            : <line key={i} y1={y0} y2={y0 + h} x1={g.v} x2={g.v} className="cad-outline-grid" data-major={g.major || undefined} strokeWidth={unit} />)}
          <line x1={x0} x2={x0 + w} y1={0} y2={0} className="cad-outline-axis" strokeWidth={unit * 1.5} />
          <line y1={y0} y2={y0 + h} x1={0} x2={0} className="cad-outline-axis" data-spin={turned || undefined} strokeWidth={unit * 1.5} strokeDasharray={turned ? `${unit * 8} ${unit * 5}` : undefined} />
          {turned && <path d={outlinePath(pts.map((p) => [-p[0], p[1]]), bl.map((b) => -b))} className="cad-outline-ghost" strokeWidth={unit} />}
          {guide?.map((loop, i) => <path key={`f${i}`} d={`M${loop.map((p) => `${p[0]} ${-p[1]}`).join(' L')} Z`} className="cad-outline-face" strokeWidth={unit * 1.5} aria-hidden />)}
          <path d={outlinePath(pts, bl)} className="cad-outline-shape" data-crossed={crossed || undefined} data-defined={defined || undefined} strokeWidth={unit * 2} />
          {pts.map((p, i) => {
            const q = pts[(i + 1) % pts.length]!;
            const bad = solved.broken.some((k) => edgesOf(rules[k]!, pts.length).includes(i));
            return <path key={`e${i}`} d={edgePath(p, q, bl[i] ?? 0)} className="cad-outline-edge" data-chosen={edges.includes(i) || undefined} data-bad={bad || undefined} data-arc={bl[i] ? true : undefined} strokeWidth={unit * 10}
              role="button" aria-label={`Edge ${i + 1}${bl[i] ? ' (arc)' : ''}`} aria-pressed={edges.includes(i)} onPointerDown={(e) => pressEdge(e, i)} />;
          })}
          {pts.map((p, i) => {
            const q = pts[(i + 1) % pts.length]!, m = marks[i]!;
            if (!m.text && !m.len) return null;
            // Set off to the outside of the edge a little (past an arc's bow), so it does not sit on the line.
            const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
            const side = (bl[i] ?? 0) < 0 ? -1 : 1;
            const ox = (dy / l) * unit * 14 * side, oy = (-dx / l) * unit * 14 * side;
            const mid = edgeMiddle(p, q, bl[i] ?? 0);
            return <text key={`t${i}`} x={mid[0] + ox} y={-(mid[1] + oy)} className="cad-outline-mark" fontSize={unit * 12} textAnchor={Math.abs(ox) > Math.abs(oy) * 1.5 ? (ox > 0 ? 'start' : 'end') : 'middle'} dominantBaseline="middle">{[m.len, m.text].filter(Boolean).join('  ')}</text>;
          })}
          {pts.map((p, i) => smoothAt.has(i) && <text key={`s${i}`} x={p[0] + unit * 10} y={-p[1] - unit * 10} className="cad-outline-mark" fontSize={unit * 12} dominantBaseline="middle">{CONSTRAINT_MARKS.tangent}</text>)}
          {pts.map((p, i) => {
            const m = edgeMiddle(p, pts[(i + 1) % pts.length]!, bl[i] ?? 0);
            return <circle key={`m${i}`} cx={m[0]} cy={-m[1]} r={unit * 5} className="cad-outline-mid" strokeWidth={unit} onPointerDown={(e) => insert(e, i)}><title>Put a point here</title></circle>;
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
          {edges.length === 1 && bl[edges[0]!] ? <>
            <span className="muted">Edge {edges[0]! + 1}, an arc</span>
            <label className="cad-field">
              <span>Radius (mm)</span>
              <input type="text" inputMode="decimal" spellCheck={false} aria-label="Radius (mm)" title={SUM_HINT} value={radiusText} aria-invalid={radiusText.trim() && !sized(radiusText) ? true : undefined} onChange={(e) => setRadiusText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); sizeRule('radius', edges[0]!, radiusText); } }} />
            </label>
            <Button disabled={!sized(radiusText)} onClick={() => sizeRule('radius', edges[0]!, radiusText)}>Set radius</Button>
            <Button onClick={() => bowOtherWay(edges[0]!)}>Bow the other way</Button>
            <Button onClick={() => makeStraight(edges[0]!)}>Make it straight</Button>
          </> : edges.length === 1 && <>
            <span className="muted">Edge {edges[0]! + 1}</span>
            <label className="cad-field">
              <span>Length (mm)</span>
              <input type="text" inputMode="decimal" spellCheck={false} aria-label="Length (mm)" title={SUM_HINT} value={lengthText} aria-invalid={lengthText.trim() && !sized(lengthText) ? true : undefined} onChange={(e) => setLengthText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); sizeRule('length', edges[0]!, lengthText); } }} />
            </label>
            <Button disabled={!sized(lengthText)} onClick={() => sizeRule('length', edges[0]!, lengthText)}>Set length</Button>
            <Button onClick={() => addRule({ kind: 'horizontal', edge: edges[0]! })}>Horizontal</Button>
            <Button onClick={() => addRule({ kind: 'vertical', edge: edges[0]! })}>Vertical</Button>
            <Button onClick={() => makeArc(edges[0]!)}>Make it an arc</Button>
            <span className="muted">Shift+click another edge for equal, parallel or at right angles.</span>
          </>}
          {edges.length === 2 && <>
            <span className="muted">Edges {edges[0]! + 1} and {edges[1]! + 1}</span>
            <Button onClick={() => addRule({ kind: 'equal', edges: [edges[0]!, edges[1]!] })}>Equal</Button>
            <Button onClick={() => addRule({ kind: 'parallel', edges: [edges[0]!, edges[1]!] })}>Parallel</Button>
            <Button onClick={() => addRule({ kind: 'perpendicular', edges: [edges[0]!, edges[1]!] })}>At right angles</Button>
          </>}
          {chosen !== null && sel && <>
            <Button onClick={() => addRule({ kind: 'fix', point: chosen, at: [sel[0], sel[1]] })}>Fix this point</Button>
            {!bl[chosen] && !bl[(chosen - 1 + pts.length) % pts.length] ? <>
              <label className="cad-field">
                <span>Round (mm)</span>
                <input type="number" aria-label="Corner radius (mm)" min={0.01} step={0.5} value={radiusText} onChange={(e) => setRadiusText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const v = Number(radiusText); if (v > 0) roundAt(chosen, v); } }} />
              </label>
              <Button disabled={!(Number(radiusText) > 0) || !roundCorner(pts, chosen, Number(radiusText))} onClick={() => roundAt(chosen, Number(radiusText))}>Round this corner</Button>
            </> : <Button disabled={smoothAt.has(chosen)} onClick={() => addRule({ kind: 'tangent', point: chosen })}>Smooth here</Button>}
          </>}
          {!edges.length && chosen === null && <span className="muted">Click an edge to give it a length or a direction, or make it an arc; Shift+click a second to make them equal, parallel or at right angles. Click a point to fix it or round its corner.</span>}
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
