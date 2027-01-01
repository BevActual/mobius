/**
 * How each kind of part is drawn (docs/design/circuits.md): our own symbols, after IEC 60617 and ANSI Y32 where the two
 * agree or people know one better (a resistor is the zigzag). In squares of the grid, before the part is turned.
 */
import type { ReactNode } from 'react';
import { bodyOf, kindOf, pinAt, pinsOf, placed, settingOf, valueWords, type Circuit, type Part, type Vec2 } from './circuit-format';

const ZIGZAG = 'M-1.250 0l.200-.450.420.900.420-.900.420.900.420-.900.420.900.200-.450';
const ARROW = (x: number, y: number, dx: number, dy: number) => { const l = Math.hypot(dx, dy), [u, v] = [dx / l, dy / l]; const [tx, ty] = [x + dx, y + dy]; return `M${x} ${y}L${tx} ${ty}M${tx - 0.3 * u - 0.16 * v} ${ty - 0.3 * v + 0.16 * u}L${tx} ${ty}L${tx - 0.3 * u + 0.16 * v} ${ty - 0.3 * v - 0.16 * u}`; };
/** A filled head for transistors' arrows, its point at x, y going dx, dy. */
const HEAD = (x: number, y: number, dx: number, dy: number) => { const l = Math.hypot(dx, dy), [u, v] = [dx / l, dy / l]; return `M${x} ${y}L${x - 0.5 * u - 0.22 * v} ${y - 0.5 * v + 0.22 * u}L${x - 0.5 * u + 0.22 * v} ${y - 0.5 * v - 0.22 * u}Z`; };
const LEADS = (to: number) => `M-2 0H${-to}M${to} 0H2`;
const TRIANGLE = 'M-.650-.700V.700L.550 0Z';

const line = (d: string, key?: string) => <path key={key} d={d} className="circ-line" />;
const solid = (d: string, key?: string) => <path key={key} d={d} className="circ-solid" />;

/** The gate's shape, its input side at x = -1.6. */
const GATE: Record<string, { d: string; end: number; bubble: boolean }> = {
  not: { d: 'M-1.500-1.200V1.200L1.200 0Z', end: 1.2, bubble: true },
  and: { d: 'M-1.500-1.500H.100A1.500 1.500 0 0 1 .100 1.500H-1.500Z', end: 1.6, bubble: false },
  nand: { d: 'M-1.500-1.500H0A1.500 1.500 0 0 1 0 1.500H-1.500Z', end: 1.5, bubble: true },
  or: { d: 'M-1.700-1.500H-.900Q1 -1.400 1.700 0Q1 1.400-.900 1.500H-1.700Q-.800 0-1.700-1.500Z', end: 1.7, bubble: false },
  nor: { d: 'M-1.700-1.500H-.900Q.900-1.400 1.500 0Q.900 1.400-.900 1.500H-1.700Q-.800 0-1.700-1.500Z', end: 1.5, bubble: true },
  xor: { d: 'M-1.500-1.500H-.700Q1.100-1.400 1.700 0Q1.100 1.400-.700 1.500H-1.500Q-.600 0-1.500-1.500ZM-2-1.500Q-1.100 0-2 1.500', end: 1.7, bubble: false },
};

/** What a part looks like while it works: how brightly it is lit, whether it is closed or sounding. */
export interface Working { lit?: number; on?: boolean }

export function SymbolBody({ part: p, working }: { part: Pick<Part, 'kind'> & Partial<Part>; working?: Working | undefined }): ReactNode {
  switch (p.kind) {
    case 'resistor': return line(`${LEADS(1.25)}${ZIGZAG}`);
    case 'pot': return line(`${LEADS(1.25)}${ZIGZAG}${ARROW(0, -2, 0, 1.45)}`);
    case 'light-sensor': return line(`${LEADS(1.25)}${ZIGZAG}${ARROW(-1, -1.7, 0.55, 0.8)}${ARROW(-0.3, -1.7, 0.55, 0.8)}`);
    case 'temperature-sensor': return line(`${LEADS(1.25)}${ZIGZAG}M-1.200 1H-.750L.850-1`);
    case 'capacitor': return line(`${LEADS(0.28)}M-.280-1.050V1.050M.280-1.050V1.050`);
    case 'electrolytic': return line(`${LEADS(0.28)}M-.280-1.050V1.050M.520-1.050Q.040 0 .520 1.050M-1.150-1.150V-.550M-1.450-.850H-.850`);
    case 'inductor': return line(`${LEADS(1.4)}M-1.400 0a.350.400 0 0 1 .700 0a.350.400 0 0 1 .700 0a.350.400 0 0 1 .700 0a.350.400 0 0 1 .700 0`);
    case 'fuse': return <>{line('M-2 0H2')}<rect x={-1.1} y={-0.42} width={2.2} height={0.84} rx={0.12} className="circ-line" /></>;
    case 'switch': case 'button': {
      const closed = working?.on ?? p.on === true;
      return p.kind === 'switch'
        ? <>{line(`${LEADS(0.95)}M-.850 0L${closed ? '.850 0' : '.700-.850'}`)}<circle cx={-0.95} r={0.13} className="circ-node" /><circle cx={0.95} r={0.13} className="circ-node" /></>
        : <>{line(`${LEADS(0.95)}M-1 ${closed ? -0.14 : -0.6}H1M0 ${closed ? -0.14 : -0.6}V${closed ? -0.74 : -1.2}M-.350 ${closed ? -0.74 : -1.2}H.350`)}<circle cx={-0.95} r={0.13} className="circ-node" /><circle cx={0.95} r={0.13} className="circ-node" /></>;
    }
    case 'diode': return <>{line(`${LEADS(0.6)}M.600-.750V.750`)}{solid(TRIANGLE)}</>;
    case 'zener': return <>{line(`${LEADS(0.6)}M.300-1L.600-.750V.750L.900 1`)}{solid(TRIANGLE)}</>;
    case 'led': return <>
      {line(`${LEADS(0.6)}M.600-.750V.750`)}{solid(TRIANGLE)}
      <path d={`${ARROW(0, -0.95, 0.55, -0.7)}${ARROW(0.65, -0.95, 0.55, -0.7)}`} className="circ-line circ-thin" />
    </>;
    case 'lamp': return <><circle r={1} className="circ-body" />{line(`${LEADS(1)}M-.707-.707L.707.707M-.707.707L.707-.707`)}</>;
    case 'buzzer': return <><path d="M-.900.700A.900 1.300 0 0 1 .900.700Z" className="circ-body" />{line('M-2 0H-1.500V1.200H-.450V.700M2 0H1.500V1.200H.450V.700M-1.700-.900V-.300M-2-.600H-1.400')}{working?.on && <path d="M1.250-.900Q1.650-.500 1.550.100M1.700-1.250Q2.300-.700 2.150.100" className="circ-line circ-thin" />}</>;
    case 'supply': return <><circle r={1.3} className="circ-body" />{line('M0-3V-1.300M0 1.300V3M0-.900V-.300M-.300-.600H.300M-.300.600H.300')}</>;
    case 'signal': return <><circle r={1.3} className="circ-body" />{line(`M0-3V-1.300M0 1.300V3${p.shape === 'square' ? 'M-.700.350H-.350V-.400H.350V.350H.700' : p.shape === 'triangle' ? 'M-.750 0L-.375-.450L.375.450L.750 0' : 'M-.700 0Q-.350-.900 0 0T.700 0'}M.450-1.900H.900M.675-2.125V-1.675`)}</>;
    case 'ground': return line('M0 0V.700M-.750.700H.750M-.450 1.050H.450M-.160 1.400H.160');
    case 'label': return null;
    case 'npn': case 'pnp': {
      const npn = p.kind === 'npn';
      return <><circle cx={0.35} r={1.35} className="circ-body" />{line('M-2 0H-.300M-.300-.800V.800M-.300-.350L1-1V-2M-.300.350L1 1V2')}{npn ? solid(HEAD(0.87, 0.935, 1.3, 0.65)) : solid(HEAD(-0.16, -0.42, -1.3, 0.65))}</>;
    }
    case 'nmos': case 'pmos': {
      const n = p.kind === 'nmos';
      return <><circle cx={0.35} r={1.35} className="circ-body" />{line('M-2 0H-.450M-.450-.700V.700M-.150-.950V-.450M-.150-.250V.250M-.150.450V.950M-.150-.700H1V-2M-.150.700H1V2')}{line(n ? 'M-.150 0H1V.700' : 'M-.150 0H1V-.700')}{solid(n ? HEAD(-0.1, 0, -1, 0) : HEAD(0.75, 0, 1, 0))}</>;
    }
    case 'opamp': return <><path d="M-2-2.200V2.200L2 0Z" className="circ-body" />{line('M-3-1H-2M-3 1H-2M2 0H3M0-3V-1.100M0 3V1.100M-1.700-1H-1.200M-1.700 1H-1.200M-1.450.750V1.250')}</>;
    case 'not': case 'and': case 'or': case 'nand': case 'nor': case 'xor': {
      const g = GATE[p.kind]!, into = p.kind === 'or' || p.kind === 'nor' ? -1.32 : p.kind === 'xor' ? -1.62 : -1.5;
      return <><path d={g.d} className="circ-body" />{line(p.kind === 'not' ? 'M-3 0H-1.500' : `M-3-1H${into}M-3 1H${into}`)}{line(`M${g.bubble ? g.end + 0.4 : g.end} 0H3`)}{g.bubble && <circle cx={g.end + 0.2} r={0.2} className="circ-body" />}</>;
    }
    default: {
      // A box with its pins' names: the timer, the regulator, any other chip.
      const part = p as Part;
      if (!part.at) return <rect x={-1} y={-1.3} width={2} height={2.6} rx={0.2} className="circ-line" />;
      const [bx, by] = bodyOf(part);
      return <><rect x={-bx} y={-by} width={2 * bx} height={2 * by} rx={0.4} className="circ-body" />{line(pinsOf(part).map(({ at: [x, y] }) => (Math.abs(x) > bx ? `M${x} ${y}H${Math.sign(x) * bx}` : `M${x} ${y}V${Math.sign(y) * by}`)).join(''))}</>;
    }
  }
}

const LIGHT: Record<string, string> = { red: '#ff5a3c', orange: '#ff8a1f', yellow: '#f5c518', green: '#33c46b', blue: '#3d8bff', white: '#dfe8ff' };
export const lightOf = (p: Part): string => (p.kind === 'lamp' ? '#ffb636' : LIGHT[String(settingOf(p, 'color'))] ?? LIGHT.red!);

/** A part on the drawing, with its name and value beside it, upright however it is turned. */
export function PartDrawing({ part: p, chosen, working, wrong, ghost = false, valueFirst = false }: { part: Part; chosen?: boolean | undefined; working?: Working | undefined; /** A check says it cannot work. */ wrong?: boolean; ghost?: boolean; /** What it is worth stands first, and its name under it. */ valueFirst?: boolean }) {
  const k = kindOf(p.kind)!;
  const boxed = !!k.box || !!k.named;
  const lit = working?.lit ?? 0;
  const color = p.kind === 'led' || p.kind === 'lamp' ? lightOf(p) : undefined;
  const [bx, by] = bodyOf(p);
  const upright = p.turn % 180 !== 0;
  const words = valueWords(p);
  const title = boxed ? String(k.named ? settingOf(p, 'label') : words) : words;
  // "47 kΩ" over "R1"; a part that was given a name, by that.
  const [first, second] = !valueFirst ? [p.id, title] : p.name ? [p.name, title || p.id] : title ? [title, p.id] : [p.id, ''];
  // Beside it when it stands up, over it when it lies down, inside it when it is a box.
  const tall = p.kind === 'supply' || p.kind === 'signal' ? !upright : upright;
  const right = p.kind === 'npn' || p.kind === 'pnp' || p.kind === 'nmos' || p.kind === 'pmos';
  const at: Vec2 = boxed ? [p.at[0], p.at[1] + (k.named && (p.pins?.length ?? 0) > 1 ? -by - 1.35 : p.kind === 'regulator' ? -by - 1.35 : 0)]
    : p.kind === 'label' ? [p.at[0], p.at[1] - 0.45]
    : p.kind === 'opamp' ? [p.at[0] + 1, p.at[1] - 1.75]
    : right ? [p.at[0] + 2.15, p.at[1] - 0.1]
    : tall ? [p.at[0] + (p.kind === 'supply' || p.kind === 'signal' ? 1.8 : p.kind === 'led' || p.kind === 'light-sensor' ? 2.3 : 1.4), p.at[1] - 0.1]
    : [p.at[0], p.at[1] - (['led', 'light-sensor'].includes(p.kind) ? 2.75 : p.kind === 'pot' ? -1.5 : k.group === 'Logic' ? 2.2 : p.kind === 'button' ? 1.75 : p.kind === 'buzzer' || p.kind === 'lamp' || p.kind === 'zener' ? 2.35 : p.kind === 'capacitor' || p.kind === 'electrolytic' ? 2.3 : 1.75)];
  const middle = boxed || p.kind === 'label' || (!tall && !right && p.kind !== 'opamp');
  return (
    <g className="circ-part" data-kind={p.kind} data-id={p.id} data-chosen={chosen || undefined} data-ghost={ghost || undefined} data-wrong={wrong || undefined} style={color ? { '--lit': color } as React.CSSProperties : undefined} data-lit={lit > 0.02 || undefined}>
      {lit > 0.02 && <circle cx={p.at[0]} cy={p.at[1]} r={2.7} className="circ-glow" style={{ opacity: 0.75 * Math.min(1, lit) }} />}
      <g transform={`translate(${p.at[0]} ${p.at[1]})${p.turn ? ` rotate(${p.turn})` : ''}${p.flip ? ' scale(-1 1)' : ''}`}>
        {chosen && !k.quiet && <rect x={-bx - 0.35} y={-by - 0.45} width={2 * bx + 0.7} height={2 * by + 0.9} rx={0.5} className="circ-halo" />}
        <SymbolBody part={p} working={working} />
      </g>
      {boxed && pinsOf(p).map((q, i) => {
        // Names inside, numbers outside beside the leg.
        const inside: Vec2 = Math.abs(q.at[0]) > bx ? [Math.sign(q.at[0]) * (bx - 0.35), q.at[1]] : [q.at[0], Math.sign(q.at[1]) * (by - 0.65)];
        const outside: Vec2 = Math.abs(q.at[0]) > bx ? [Math.sign(q.at[0]) * (bx + 0.6), q.at[1]] : [q.at[0], Math.sign(q.at[1]) * (by + 0.7)];
        const [x, y] = placed(p, inside), [nx, ny] = placed(p, outside);
        const flat = Math.abs(y - p.at[1]) < 0.01 || Math.abs(nx - x) > 0.01;
        const anchor = flat ? (nx < p.at[0] ? 'start' : 'end') : 'middle';
        return <g key={q.id}><text x={x} y={y} className="circ-pin" textAnchor={anchor} dominantBaseline="central">{q.id}</text>
          {p.kind !== 'connector' && p.kind !== 'regulator' && <text x={flat ? nx : nx + 0.25} y={flat ? ny - 0.45 : ny} className="circ-number" textAnchor={flat ? 'middle' : 'start'} dominantBaseline="central">{k.numbers?.[i] ?? i + 1}</text>}</g>;
      })}
      {p.kind === 'label' ? <text x={at[0]} y={at[1]} className="circ-net" textAnchor="middle">{String(settingOf(p, 'net'))}</text>
        : p.kind === 'ground' ? null
        : <text x={at[0]} y={at[1]} className="circ-name" textAnchor={middle ? 'middle' : 'start'}>{first}{second && <tspan x={at[0]} dy={0.95} className="circ-value">{second}</tspan>}</text>}
    </g>
  );
}

/** A ring at every pin that nothing is joined to yet: where a wire can start. */
export function PartMarks({ circuit: c }: { circuit: Circuit }) {
  const on = new Set(c.wires.flatMap((w) => [w.from, w.to]));
  return <>{c.parts.flatMap((p) => pinsOf(p).filter((q) => !on.has(`${p.id}.${q.id}`)).map((q) => { const [x, y] = pinAt(p, q); return <circle key={`${p.id}.${q.id}`} cx={x} cy={y} r={0.2} className="circ-free" />; }))}</>;
}

/** How far in from its middle a part's own drawing begins, along the leg: what lies further out is wire. */
const BEGINS: Record<string, number> = { resistor: 1.25, pot: 1.25, 'light-sensor': 1.25, 'temperature-sensor': 1.25, capacitor: 0.35, electrolytic: 0.35, inductor: 1.45, fuse: 1.15, switch: 1.1, button: 1.1, diode: 0.7, zener: 0.7, led: 0.7, lamp: 1.05, buzzer: 1.5, supply: 1.35, signal: 1.35, opamp: 2.05 };
/** Every leg in the color of the wire it is on, while the circuit runs. */
export function Leads({ circuit: c, colorOf }: { circuit: Circuit; colorOf: (end: string) => string | undefined }) {
  return <>{c.parts.flatMap((p) => pinsOf(p).map((q) => {
    const stroke = colorOf(`${p.id}.${q.id}`), [x, y] = q.at;
    if (!stroke) return null;
    if (p.kind === 'ground') return <g key={p.id} transform={`translate(${p.at[0]} ${p.at[1]}) rotate(${p.turn})`} style={{ '--circ-ink': stroke } as React.CSSProperties}><SymbolBody part={p} /></g>;
    const [bx, by] = bodyOf(p), boxed = kindOf(p.kind)?.box || kindOf(p.kind)?.named;
    // A transistor's collector and emitter come down to where they bend; a gate's legs to its edge.
    const inner: Vec2 = p.kind === 'pot' && y ? [x, -0.7] : boxed ? (Math.abs(x) > bx ? [Math.sign(x) * bx, y] : [x, Math.sign(y) * by])
      : ['npn', 'pnp', 'nmos', 'pmos'].includes(p.kind) ? (y ? [x, Math.sign(y) * (p.kind.endsWith('mos') ? 0.75 : 1.05)] : [p.kind.endsWith('mos') ? -0.5 : -0.35, 0])
      : p.kind === 'opamp' && y && !x ? [0, Math.sign(y) * 1.15]
      : kindOf(p.kind)?.group === 'Logic' ? [Math.sign(x) * (x > 0 ? 1.95 : 1.65), y]
      : x ? [Math.sign(x) * Math.min(BEGINS[p.kind] ?? 2, Math.abs(x)), y] : [x, Math.sign(y) * Math.min(BEGINS[p.kind] ?? 2, Math.abs(y))];
    const a = pinAt(p, q), b = placed(p, inner);
    return <path key={`${p.id}.${q.id}`} d={`M${a[0]} ${a[1]}L${b[0]} ${b[1]}`} className="circ-lead" style={{ stroke }} />;
  }))}</>;
}

/** The symbol alone, as an icon for the bar and the lists. */
export function KindIcon({ kind }: { kind: string }) {
  const tall = ['supply', 'signal', 'opamp', 'timer', 'chip', 'connector', 'regulator'].includes(kind);
  if (kind === 'label') return <svg viewBox="0 0 20 20" className="circ-icon" aria-hidden="true"><path d="M3 7.500h9l4 3-4 3H3z" /></svg>;
  if (kind === 'ground') return <svg viewBox="-1.900 -1.200 3.800 3.800" className="circ-icon" aria-hidden="true"><SymbolBody part={{ kind }} /></svg>;
  const s = tall ? 3 : kindOf(kind)?.group === 'Logic' ? 3 : 2.1;
  return <svg viewBox={`${-s} ${-s} ${2 * s} ${2 * s}`} className="circ-icon" aria-hidden="true"><SymbolBody part={{ kind }} />{(kind === 'timer' || kind === 'chip' || kind === 'regulator') && <path d="M-2.100-.700H-1M-2.100.700H-1M1-.700H2.100M1 .700H2.100" className="circ-line" />}</svg>;
}
