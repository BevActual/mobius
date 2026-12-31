/**
 * The board a circuit is made on (docs/design/circuits.md): its parts at their real sizes, dragged where they should be,
 * and the copper between them. Where things go, the copper, what is wrong and the maker's files are all worked out by
 * crates/mobius-circuit; the window shows it, and writes what it answers into the file with the person's next change.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { isNotesFailure, type CircuitBoardLook } from '@mobius/shared';
import { barHeight, Button, Select, Switch, TextField } from '../../ui';
import { valueWords, kindOf, type Circuit, type Part, type Vec2 } from './circuit-format';
import { lightOf } from './CircuitSymbol';
import { wirePath } from './circuit-picture';

type Placed = CircuitBoardLook['parts'][number];
/** The part of a circuit's file that is its board, as far as the window changes it. */
export interface BoardFile { size: Vec2; fit?: boolean; screws: boolean; by_hand: boolean; words?: string; parts: { id: string; at: Vec2; turn: number; package?: string }[]; [more: string]: unknown }

export const turned = ([x, y]: Vec2, turn: number): Vec2 => (turn === 90 ? [-y, x] : turn === 180 ? [-x, -y] : turn === 270 ? [y, -x] : [x, y]);
const padAt = (p: Placed, at: Vec2): Vec2 => { const [x, y] = turned(at, p.turn); return [p.at[0] + x, p.at[1] + y]; };
/** The corners of the room a part takes, pads and all, as it stands. */
export function roomOf(p: Placed): [Vec2, Vec2] {
  const xs = [p.body[0][0], p.body[1][0], ...p.pads.flatMap((q) => [q.at[0] - q.size[0] / 2, q.at[0] + q.size[0] / 2])], ys = [p.body[0][1], p.body[1][1], ...p.pads.flatMap((q) => [q.at[1] - q.size[1] / 2, q.at[1] + q.size[1] / 2])];
  const a = padAt(p, [Math.min(...xs), Math.min(...ys)]), b = padAt(p, [Math.max(...xs), Math.max(...ys)]);
  return [[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])]];
}
/** From each of a part's pads to the nearest other place on its wire: what has to be joined where it is now. */
export function strings(look: CircuitBoardLook, p: Placed): [Vec2, Vec2][] {
  return p.pads.flatMap((q) => {
    if (!q.net) return [];
    const from = padAt(p, q.at);
    let best: Vec2 | null = null, d = Infinity;
    for (const o of look.parts) if (o.id !== p.id) for (const x of o.pads) if (x.net === q.net) { const at = padAt(o, x.at), far = Math.hypot(at[0] - from[0], at[1] - from[1]); if (far < d) { d = far; best = at; } }
    return best ? [[from, best] as [Vec2, Vec2]] : [];
  });
}

const circuitOnly = (text: string | null): string => { if (text === null) return ''; const { board: _, ...rest } = JSON.parse(text) as Record<string, unknown>; return JSON.stringify(rest); };
export interface BoardState { look: CircuitBoardLook | null; problem: string | null; busy: boolean; can: boolean; /** Change what the file says of the board; it is completed, and both are one step to undo. */ change: (fn: (b: BoardFile) => void, again?: 'copper' | 'all' | 'fit') => Promise<CircuitBoardLook | null> }
/** The circuit's board, completed, while it is looked at. */
export function useBoard(active: boolean, text: string | null, write: (board: BoardFile) => void): BoardState {
  const [look, setLook] = useState<CircuitBoardLook | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useRef(text);
  now.current = text;
  const known = useRef('');
  const shown = useRef(look);
  shown.current = look;
  /** Changes one after the other, so that a key held down loses none. */
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const api = window.mobius.circuits;
  useEffect(() => {
    if (!active || text === null || !api?.board || known.current === text) return undefined;
    let live = true;
    const slow = window.setTimeout(() => { if (live) setBusy(true); }, 250);
    void api.board(text).then((got) => {
      if (!live) return;
      if (isNotesFailure(got)) { setProblem(got.message); setLook(null); } else { setProblem(null); setLook(got); known.current = text; }
    }).catch(() => { if (live) setProblem('The board could not be worked out.'); }).finally(() => { window.clearTimeout(slow); if (live) setBusy(false); });
    return () => { live = false; window.clearTimeout(slow); setBusy(false); };
  }, [active, text, api]);
  const change = useCallback((fn: (b: BoardFile) => void, again?: 'copper' | 'all' | 'fit') => { const next = line.current.then(async () => {
    const text = now.current;
    if (!shown.current || text === null || !api?.board) return null;
    const board = structuredClone(shown.current.board) as unknown as BoardFile;
    fn(board);
    const slow = window.setTimeout(() => setBusy(true), 250);
    try {
      const got = await api.board(JSON.stringify({ ...JSON.parse(text) as object, board }), again);
      // The circuit itself changed meanwhile: that stands.
      if (circuitOnly(now.current) !== circuitOnly(text)) return null;
      if (isNotesFailure(got)) { setProblem(got.message); return null; }
      setLook(got);
      shown.current = got;
      write(got.board as unknown as BoardFile);
      return got;
    } catch { setProblem('The board could not be worked out.'); return null; } finally { window.clearTimeout(slow); setBusy(false); }
  }); line.current = next; return next; }, [api, write]);
  return { look, problem, busy, can: !!api?.board, change };
}

// ---- Drawing ----
const SHELL: Record<string, string> = { resistor: '#25272c', capacitor: '#b48c62', inductor: '#6d7076', fuse: '#d9d4c4', diode: '#25272c', zener: '#25272c', 'temperature-sensor': '#4b5a4f' };
/** What stands on the board, round its own middle. */
function Body({ part: p, on: b }: { part: Part; on: Placed }): ReactNode {
  const [[x0, y0], [x1, y1]] = b.body, [w, h] = [x1 - x0, y1 - y0];
  const box = (fill: string, rx = 0.15) => <rect x={x0} y={y0} width={w} height={h} rx={rx} fill={fill} />;
  const glow = p.kind === 'led' ? lightOf(p) : null;
  switch (b.package) {
    case '0805': case '1206': case '1210': { const end = w * 0.2; return <><rect x={x0} y={y0} width={w} height={h} rx={0.08} fill="#d5d7da" /><rect x={x0 + end} y={y0} width={w - 2 * end} height={h} fill={glow ?? SHELL[p.kind] ?? '#25272c'} /></>; }
    case 'terminal': { const n = b.pads.length; return <>{box('#2f9168', 0.3)}<path d={`M${x0} ${y1 - 1.6}H${x1}`} stroke="#1f6e4d" strokeWidth={0.25} />{b.pads.slice(0, n).map((q) => <g key={q.name + String(q.at[0])}><circle cx={q.at[0]} cy={-0.6} r={1.55} fill="#cfd2d6" /><rect x={q.at[0] - 1.1} y={-0.8} width={2.2} height={0.4} rx={0.1} fill="#5b6068" /></g>)}</>; }
    case 'header': return <>{box('#25272c', 0.2)}{b.pads.map((q, i) => <rect key={i} x={q.at[0] - 0.32} y={-0.32} width={0.64} height={0.64} fill="#e6c068" />)}</>;
    case 'can': return <>{box('#33363c', 0.4)}<circle r={3} fill="#c9ccd1" /><path d={`M-1.750 -2.500A3.050 3.050 0 0 0 -1.750 2.500Z`} fill="#33363c" transform="rotate(180)" /></>;
    case 'radial': return p.kind === 'electrolytic' ? <><circle r={w / 2} fill="#2c4a7c" /><circle r={w / 2 - 0.45} fill="#c9ccd1" /><path d={`M${w * 0.2} ${-w * 0.46}A${w / 2} ${w / 2} 0 0 1 ${w * 0.2} ${w * 0.46}Z`} fill="#dfe6f2" opacity={0.8} /></> : p.kind === 'inductor' ? <><circle r={w / 2} fill="#25272c" /><circle r={w / 2 - 1} fill="#3c4047" /></> : box(p.kind === 'capacitor' ? '#d98a3a' : '#4b5a4f', h / 2);
    case 'led-5': case 'led-3': return <><circle r={w / 2} fill={glow!} opacity={0.75} /><circle r={w / 2 - 0.45} fill={glow!} /><circle cx={-w * 0.12} cy={-w * 0.14} r={w * 0.1} fill="#fff" opacity={0.7} /></>;
    case 'axial': return p.kind === 'resistor' ? <><path d={`M${b.pads[0]!.at[0]} 0H${b.pads[1]!.at[0]}`} stroke="#c4c7cc" strokeWidth={0.6} />{box('#d8bf94', h * 0.35)}{bands(p).map((c, i) => <rect key={i} x={x0 + w * (0.18 + i * 0.16 + (i === 3 ? 0.08 : 0))} y={y0} width={w * 0.07} height={h} fill={c} />)}</>
      : <><path d={`M${b.pads[0]!.at[0]} 0H${b.pads[1]!.at[0]}`} stroke="#c4c7cc" strokeWidth={0.8} />{box('#25272c', 0.3)}<rect x={x1 - 1} y={y0} width={0.55} height={h} fill="#d5d7da" /></>;
    case 'button': case 'button-flat': return <>{box('#c9ccd1', 0.3)}<circle r={1.75} fill="#25272c" /></>;
    case 'buzzer': return <><circle r={w / 2} fill="#25272c" /><circle r={1.1} fill="#0c0d0f" /></>;
    case 'slide': return <>{box('#c9ccd1', 0.2)}<rect x={-1.9} y={-0.7} width={3.8} height={1.4} fill="#25272c" /><rect x={p.on === true ? -1.8 : 0.4} y={-0.6} width={1.4} height={1.2} fill="#e9eaec" /></>;
    case 'trimmer': return <>{box('#2f62ad', 0.3)}<circle cx={x1 - 1.4} r={0.95} fill="#e6c068" /><path d={`M${x1 - 2.1} 0h1.400`} stroke="#6b5520" strokeWidth={0.25} /></>;
    case 'ldr': return <><rect x={x0} y={y0} width={w} height={h} rx={h / 2} fill="#efe9dc" /><path d="M-1.600-1.200H1.600M1.600-1.200V-.400H-1.600V.400H1.600V1.200H-1.600" stroke="#c0563a" strokeWidth={0.3} fill="none" /></>;
    case 'to-92': return <path d={`M${-w * 0.33} ${y1}H${w * 0.33}A2.600 2.600 0 1 0 ${-w * 0.33} ${y1}Z`} fill="#25272c" />;
    case 'to-220': return <><rect x={-5} y={y0} width={10} height={1.3} fill="#c9ccd1" /><rect x={-5} y={y0 + 1.3} width={10} height={h - 1.3} fill="#25272c" /></>;
    case 'fuse-holder': return <><rect x={x0} y={-2.6} width={w} height={5.2} rx={0.4} fill="#e9eaec" opacity={0.9} /><rect x={x0} y={-2.6} width={w * 0.2} height={5.2} fill="#c9ccd1" /><rect x={x1 - w * 0.2} y={-2.6} width={w * 0.2} height={5.2} fill="#c9ccd1" /></>;
    default: {
      // A chip: its first pin has a dot.
      const first = b.pads[0]!;
      return <>{box('#25272c')}{b.pads.length > 3 && b.package !== 'sot-223' && <circle cx={x0 + 0.55} cy={Math.max(y0 + 0.55, first.at[1])} r={0.22} fill="#7d828a" />}{b.package === 'sod-123' && <rect x={x1 - 0.7} y={y0} width={0.35} height={h} fill="#d5d7da" />}</>;
    }
  }
}
const COLORS = ['#1d1d1f', '#7a4a23', '#c8372d', '#e07b28', '#e3c02c', '#3c8a4a', '#2f62ad', '#7e4aa0', '#7d828a', '#f2f2f2'];
/** A resistor's rings: two figures, how many noughts, and gold for 5%. */
export function bands(p: Part): string[] {
  const v = Number(p.value ?? 1000);
  if (!(v > 0)) return ['#1d1d1f'];
  let ten = Math.floor(Math.log10(v) + 1e-9) - 1, two = Math.round(v / 10 ** ten);
  if (two > 99) { two = 10; ten += 1; }
  return [COLORS[Math.floor(two / 10)]!, COLORS[two % 10]!, ten < 0 ? '#c9a23a' : COLORS[Math.min(9, ten)]!, '#c9a23a'];
}

interface View { x: number; y: number; k: number }
/** The page with the board on it. */
export function BoardPage({ state, circuit: c, chosen, onChoose, back, bare, root, one, foot, wide, onProblem }: {
  state: BoardState; circuit: Circuit; chosen: ReadonlySet<string>; onChoose: (ids: ReadonlySet<string>) => void; /** Seen from below. */ back: boolean; /** Without the parts, to see the copper. */ bare: boolean; root: RefObject<HTMLElement | null>; one: boolean; /** Tools stand at its foot, and a card at its right when it is wide. */ foot: boolean; wide: boolean; onProblem: string | null;
}) {
  const { look } = state;
  const svg = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<Vec2>([0, 0]);
  const [view, setView] = useState<View | null>(null);
  const following = useRef(true);
  const [drag, setDrag] = useState<{ id: string; from: Vec2; was: Vec2; at: Vec2; moved: boolean } | null>(null);
  const [pan, setPan] = useState<{ sx: number; sy: number; view: View; moved: boolean } | null>(null);
  useEffect(() => {
    const el = svg.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(() => setSize([el.clientWidth, el.clientHeight]));
    watch.observe(el);
    setSize([el.clientWidth, el.clientHeight]);
    return () => watch.disconnect();
  }, []);
  const [w, h] = look?.size ?? [40, 30];
  const fit = useCallback(() => {
    if (size[0] < 2) return;
    const top = one ? barHeight(svg.current) + 16 : 24, under = foot ? 128 : 64, room = foot && wide ? size[0] - 300 : size[0], k = Math.max(2, Math.min(30, (room - 80) / w, (size[1] - top - under) / h));
    setView({ k, x: room / 2 - (w * k) / 2, y: top + (size[1] - top - under + 16) / 2 - (h * k) / 2 });
  }, [size, w, h, one, foot, wide]);
  useEffect(() => { if (following.current) fit(); }, [fit]);
  const v = view ?? { x: 40, y: 80, k: 12 };
  const vNow = useRef(v);
  vNow.current = v;
  useEffect(() => {
    const el = svg.current;
    if (!el) return undefined;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      following.current = false;
      const r = el.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      setView((was) => { const now = was ?? vNow.current, k = Math.max(1.5, Math.min(120, now.k * Math.exp(-e.deltaY * 0.0015))); return { k, x: mx - ((mx - now.x) * k) / now.k, y: my - ((my - now.y) * k) / now.k }; });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  /** On the board, in millimeters; from below it is seen mirrored. */
  const on = (e: { clientX: number; clientY: number }): Vec2 => { const r = svg.current!.getBoundingClientRect(), x = (e.clientX - r.left - v.x) / v.k; return [back ? w - x : x, (e.clientY - r.top - v.y) / v.k]; };
  const parts = useMemo(() => (look && drag?.moved ? look.parts.map((p) => (p.id === drag.id ? { ...p, at: drag.at } : p)) : look?.parts ?? []), [look, drag]);
  const partAt = (p: Vec2) => [...parts].reverse().find((x) => { if (back && x.flat) return false; const [a, b] = roomOf(x); return p[0] > a[0] - 0.3 && p[0] < b[0] + 0.3 && p[1] > a[1] - 0.3 && p[1] < b[1] + 0.3; });
  const nudge = (id: string, [x, y]: Vec2) => void state.change((b) => { const p = b.parts.find((q) => q.id === id); if (p) p.at = [p.at[0] + x, p.at[1] + y]; });
  const turn = (by: number) => { const ids = [...chosen].filter((id) => look?.parts.some((p) => p.id === id)); if (ids.length) void state.change((b) => { for (const p of b.parts) if (ids.includes(p.id)) p.turn = (p.turn + by) % 360; }); };
  const press = (e: ReactPointerEvent<SVGSVGElement>) => {
    svg.current?.setPointerCapture?.(e.pointerId);
    root.current?.focus({ preventScroll: true });
    const p = on(e), part = e.button === 0 && !e.altKey ? partAt(p) : undefined;
    if (part) { onChoose(new Set([part.id])); setDrag({ id: part.id, from: p, was: part.at, at: part.at, moved: false }); return; }
    if (e.button <= 1) setPan({ sx: e.clientX, sy: e.clientY, view: v, moved: false });
  };
  const step = (n: number) => Math.round(n * 2) / 2;
  const go = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (drag) { const p = on(e), at: Vec2 = [step(drag.was[0] + p[0] - drag.from[0]), step(drag.was[1] + p[1] - drag.from[1])]; if (at[0] !== drag.at[0] || at[1] !== drag.at[1]) setDrag({ ...drag, at, moved: true }); } else if (pan) { if (!pan.moved && Math.hypot(e.clientX - pan.sx, e.clientY - pan.sy) < 3) return; following.current = false; setView({ ...pan.view, x: pan.view.x + e.clientX - pan.sx, y: pan.view.y + e.clientY - pan.sy }); setPan({ ...pan, moved: true }); }
  };
  const letGo = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (pan && !pan.moved && e.type !== 'pointercancel') onChoose(new Set());
    setPan(null);
    if (!drag?.moved || e.type === 'pointercancel' || (drag.at[0] === drag.was[0] && drag.at[1] === drag.was[1])) { setDrag(null); return; }
    // It stays where it was let go while the copper is laid again.
    void state.change((b) => { const p = b.parts.find((x) => x.id === drag.id); if (p) p.at = drag.at; }).finally(() => setDrag(null));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (!root.current?.isConnected || e.ctrlKey || e.metaKey || e.altKey) return;
      if (el?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"]')) return;
      if (el && el !== document.body && !root.current.contains(el) && !el.closest('.circ-inspector, .circ-list')) return;
      const k = e.key.toLowerCase(), one = chosen.size === 1 ? look?.parts.find((p) => chosen.has(p.id)) : undefined;
      if (k === 'f') { e.preventDefault(); following.current = true; fit(); } else if (k === 'r') { e.preventDefault(); turn(e.shiftKey ? 270 : 90); } else if (e.key === 'Escape') { onChoose(new Set()); } else if (one && e.key.startsWith('Arrow')) { e.preventDefault(); const s = (e.shiftKey ? 5 : 0.5) * (back && (k === 'arrowleft' || k === 'arrowright') ? -1 : 1); nudge(one.id, [k === 'arrowleft' ? -s : k === 'arrowright' ? s : 0, k === 'arrowup' ? -s : k === 'arrowdown' ? s : 0]); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const held = drag?.moved ? parts.find((p) => p.id === drag.id) : undefined;
  const loose = new Set(held?.pads.flatMap((q) => (q.net && q.net !== look?.pour.net ? [q.net] : [])));
  const wrong = new Set(look?.problems.flatMap((p) => (p.stops && p.part ? [p.part] : [])));
  const side = (b: boolean) => look!.tracks.filter((t) => t.back === b).map((t, i) => <path key={i} d={wirePath(t.points)} className="circ-track" data-back={t.back || undefined} data-loose={loose.has(t.net) || undefined} style={{ strokeWidth: t.width }} />);
  return (
    <>
      <svg ref={svg} className="circ-page circ-board" role="application" aria-label="Board" data-view={`${v.x.toFixed(2)} ${v.y.toFixed(2)} ${v.k.toFixed(3)}`} data-busy={drag?.moved ? 'move' : pan?.moved ? 'pan' : undefined}
        onPointerDown={press} onPointerMove={go} onPointerUp={letGo} onPointerCancel={letGo}>
        {look && <g transform={`translate(${v.x} ${v.y}) scale(${v.k})${back ? ` translate(${w} 0) scale(-1 1)` : ''}`}>
          <rect width={w} height={h} rx={look.corner} className="circ-base" />
          {back && <path d={look.pour.runs.map(([x, y, to]) => `M${x} ${y}H${to}`).join('') + look.pour.spokes.map(wirePath).join('')} className="circ-pour" style={{ strokeWidth: look.pour.width }} />}
          {side(!back)}{side(back)}
          {look.vias.map((x, i) => <g key={i}><circle cx={x.at[0]} cy={x.at[1]} r={look.via[0] / 2} className="circ-gold" /><circle cx={x.at[0]} cy={x.at[1]} r={look.via[1] / 2} className="circ-hole" /></g>)}
          {look.screws.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={look.screw / 2} className="circ-screw" />)}
          {parts.map((p) => {
            const was = look.parts.find((x) => x.id === p.id)!, part = c.parts.find((x) => x.id === p.id), [a, b] = roomOf(p);
            const words = part && ['soic', 'dip'].includes(p.package) ? (kindOf(part.kind)?.named ? String(part.label ?? '') : valueWords(part)) : '';
            const long = Math.max(p.body[1][0] - p.body[0][0], p.body[1][1] - p.body[0][1]);
            return <g key={p.id} data-id={p.id} data-at={`${p.at[0]} ${p.at[1]}`} className="circ-placed" data-chosen={chosen.has(p.id) || undefined}>
              {!back && <path d={was.print.map(wirePath).join('')} transform={`translate(${p.at[0] - was.at[0]} ${p.at[1] - was.at[1]})`} className="circ-print" />}
              <g transform={`translate(${p.at[0]} ${p.at[1]}) rotate(${p.turn})`}>
                {p.pads.filter((q) => !back || q.drill > 0).map((q, i) => <g key={i}><rect x={q.at[0] - q.size[0] / 2} y={q.at[1] - q.size[1] / 2} width={q.size[0]} height={q.size[1]} rx={q.round ? q.size[0] / 2 : Math.min(...q.size) * 0.08} className="circ-gold" />{q.drill > 0 && <circle cx={q.at[0]} cy={q.at[1]} r={q.drill / 2} className="circ-hole" />}</g>)}
                {!back && part && <g opacity={bare ? 0.12 : 1}><Body part={part} on={p} /></g>}
              </g>
              {!back && !bare && words && <text transform={`translate(${p.at[0]} ${p.at[1]}) rotate(${p.turn % 180 ? 0 : -90})`} className="circ-marking" style={{ fontSize: Math.min(1.3, (long * 1.25) / words.length) }}>{words}</text>}
              {(chosen.has(p.id) || wrong.has(p.id)) && <rect x={a[0] - 0.5} y={a[1] - 0.5} width={b[0] - a[0] + 1} height={b[1] - a[1] + 1} rx={0.6} className="circ-round" data-wrong={wrong.has(p.id) || undefined} />}
            </g>;
          })}
          {!back && <path d={look.words.map(wirePath).join('')} className="circ-print" style={{ strokeWidth: 0.2 }} />}
          {held ? strings(look, held).map(([a, b], i) => <path key={i} d={wirePath([a, b])} className="circ-string" />) : look.missing.map((m, i) => <path key={i} d={wirePath([m.from, m.to])} className="circ-string" data-wrong />)}
        </g>}
      </svg>
      {look && !onProblem && <p className="circ-size" style={{ top: Math.min(v.y + h * v.k + 14, size[1] - 34), left: v.x + (w * v.k) / 2 }}>{`${w} × ${h} mm, ${back ? 'from below' : 'two layers'}`}</p>}
      {(onProblem ?? state.busy) && <p className="circ-word" role="status">{onProblem ?? 'Laying it out…'}</p>}
    </>
  );
}

const TICK = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.500 10.500 3.500 3.500 7.500-8" /></svg>;
const CROSS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg>;
/** A size or words, taken when done. */
function Field({ label, value, onValue, number = false, max = 60 }: { label: string; value: string; onValue: (v: string) => void; number?: boolean; max?: number }) {
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); }, [value]);
  const n = Number(text.replace(',', '.').replace(/\s*mm$/, '')), ok = !number || (n >= 5 && n <= 500);
  const done = () => { if (ok && text.trim() !== value) onValue(number ? String(n) : text.trim()); else setText(value); };
  return <TextField label={label} value={text} maxLength={max} spellCheck={false} {...(ok ? {} : { error: 'Between 5 and 500 mm.' })} onChange={setText} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') { done(); e.currentTarget.select(); } }} />;
}

/** The panel beside it: the chosen part, or whether the board is ready and how it is made. */
export function BoardInspector({ state, part, onMake, onCase, onTurn }: { state: BoardState; part: Placed | null; onMake: () => void; /** A case for it, made in CAD. */ onCase?: () => void; onTurn: () => void }) {
  const { look } = state;
  if (!look) return <div className="circ-inspector" aria-label="This board"><header><strong>Board</strong><span className="muted">{state.problem ? 'Not yet' : 'Laying it out…'}</span></header></div>;
  if (part) return (
    <div className="circ-inspector" aria-label={`${part.id} on the board`}>
      <header data-own-name=""><strong>{part.id}</strong><span className="muted">{part.flat ? 'Lies flat on the board' : 'Its legs go through the board'}</span></header>
      {part.packages.length > 1 ? <Select label="Made as" value={part.package} choices={part.packages.map((k) => ({ value: k.id, label: k.words }))} onChange={(id) => void state.change((b) => { const p = b.parts.find((x) => x.id === part.id); if (p) p.package = id; })} /> : <div className="circ-group"><h3>Made as</h3><p>{part.words}</p></div>}
      <div className="circ-group"><h3>Where it is</h3><p>{`${part.at[0]} mm across, ${part.at[1]} mm down`}</p></div>
      <div className="circ-buttons"><Button onClick={onTurn}>Turn</Button></div>
      {part.pads.length > 2 && <div className="circ-group"><h3>Before you order</h3><p>Parts with one name can have their legs in another order. Check the data sheet of the one you buy.</p></div>}
    </div>
  );
  const fine = look.problems.every((p) => !p.stops);
  const board = look.board as unknown as BoardFile;
  const resize = (i: 0 | 1, v: string) => void state.change((b) => { b.size[i] = Number(v); delete b.fit; }, 'fit');
  return (
    <div className="circ-inspector" aria-label="This board">
      <header><strong>{fine ? 'Ready to make' : 'Not ready yet'}</strong></header>
      <ul className="circ-ready">{look.ready.map((r) => <li key={r.says} data-ok={r.ok || undefined}>{r.ok ? TICK : CROSS}<span>{r.says}</span></li>)}</ul>
      <div className="circ-buttons"><Button kind="primary" disabled={!fine} onClick={onMake}>Save for a board maker</Button></div>
      <p className="muted">Copper, drill and outline files, a parts list and where each part goes, in one zip.</p>
      {onCase && <>
        <div className="circ-buttons"><Button disabled={!fine} onClick={onCase}>Make a case in CAD</Button></div>
        <p className="muted">A base and a lid to print, with holes for the wires, lights and buttons. Yours to change.</p>
      </>}
      <div className="circ-sizes"><Field label="Width, mm" number value={String(look.size[0])} onValue={(v) => resize(0, v)} /><Field label="Height, mm" number value={String(look.size[1])} onValue={(v) => resize(1, v)} /></div>
      <Select label="Parts" value={board.by_hand ? 'legs' : 'flat'} choices={[{ value: 'flat', label: 'Flat, as makers place them' }, { value: 'legs', label: 'With legs, to solder by hand' }]} onChange={(x) => void state.change((b) => { b.by_hand = x === 'legs'; }, 'all')} />
      <Switch label="Holes for screws" checked={board.screws} onChange={(x) => void state.change((b) => { b.screws = x; }, board.fit ? 'all' : 'fit')} />
      <Field label="Written on it" value={board.words ?? ''} max={40} onValue={(x) => void state.change((b) => { if (x) b.words = x; else delete b.words; })} />
      {board.words && !look.words.length && <p className="muted">There is no room for it between the parts.</p>}
    </div>
  );
}
