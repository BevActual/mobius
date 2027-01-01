/** A circuit as a picture: for the lists, to save, and as a table of its parts. */
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { boundsOf, kindOf, settingOf, valueWords, inWords, numberOf, type Circuit, type Vec2 } from './circuit-format';
import { dots, routes } from './circuit-route';
import { PartDrawing } from './CircuitSymbol';

/** The wires' colors while it runs, told apart in light and dark. */
export const NET_COLORS = { ground: '#4a78c9', power: '#d9534a', others: ['#d98a1f', '#8a63d2', '#2f9c8a', '#c2559b', '#7f8f2a', '#8a7462', '#4f9fc4'] } as const;
export const wirePath = (way: readonly Vec2[]): string => way.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');

/** The whole circuit, still. */
export function CircuitPicture({ circuit: c }: { circuit: Circuit }) {
  const way = routes(c), { min, max } = boundsOf(c, way);
  const [w, h] = [max[0] - min[0] + 3, max[1] - min[1] + 3];
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="circ-picture" viewBox={`${min[0] - 1.5} ${min[1] - 1.5} ${w} ${h}`} aria-hidden="true">
      {[...way].map(([id, path]) => <path key={id} d={wirePath(path)} className="circ-wire" />)}
      {dots(c).map((d) => <circle key={d.end} cx={d.at[0]} cy={d.at[1]} r={0.2} className="circ-dot" />)}
      {c.parts.map((p) => <PartDrawing key={p.id} part={p} />)}
    </svg>
  );
}

const PRINTED = '.circ-wire,.circ-line,.circ-body{fill:none;stroke:#1d1d1f;stroke-width:.11;stroke-linecap:round;stroke-linejoin:round}.circ-body{fill:#fff}.circ-solid{fill:#1d1d1f;stroke:#1d1d1f;stroke-width:.08;stroke-linejoin:round}.circ-node{fill:#fff;stroke:#1d1d1f;stroke-width:.1}.circ-thin{stroke-width:.09}.circ-dot{fill:#1d1d1f}text{font-family:Inter,system-ui,sans-serif;fill:#1d1d1f}.circ-name{font-size:.72px;font-weight:600}.circ-value{font-weight:400;fill:#6b6b70}.circ-pin{font-size:.62px;font-weight:500}.circ-number{font-size:.5px;fill:#6b6b70}.circ-net{font-size:.72px;font-weight:600}';
/** The same as a file of its own: black on white, 24 pixels a square. */
export function circuitSvg(c: Circuit): string {
  const at = document.createElement('div'), root = createRoot(at);
  flushSync(() => root.render(<CircuitPicture circuit={c} />));
  const svg = at.querySelector('svg')!;
  const [x, y, w, h] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
  svg.setAttribute('width', String(Math.round(w * 24)));
  svg.setAttribute('height', String(Math.round(h * 24)));
  svg.removeAttribute('aria-hidden');
  svg.insertAdjacentHTML('afterbegin', `<style>${PRINTED}</style><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/>`);
  const text = new XMLSerializer().serializeToString(svg);
  root.unmount();
  return text;
}

/** What to buy: the same parts together, with how many and where they are. The first row names the columns. */
export function partsRows(c: Circuit): string[][] {
  const rows = new Map<string, { value: string; name: string; at: string[] }>();
  for (const p of c.parts) {
    const k = kindOf(p.kind)!;
    if (k.quiet || p.kind === 'signal') continue;
    const watts = p.kind === 'resistor' ? `, ${inWords(numberOf(p, 'watts'), 'W')}` : '';
    const value = `${k.named ? String(settingOf(p, 'label')) : valueWords(p)}${watts}`;
    const key = `${p.kind}\n${value}`;
    const row = rows.get(key) ?? { value, name: k.name, at: [] };
    row.at.push(p.id);
    rows.set(key, row);
  }
  return [['Part', 'Value', 'How many', 'Where'], ...[...rows.values()].map((r) => [r.name, r.value, String(r.at.length), r.at.join(', ')])];
}
