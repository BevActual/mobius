/**
 * A circuit as a KiCad project (docs/design/circuits.md): its schematic with our own symbols, its board with the copper
 * as it was laid, and both as KiCad's libraries, so that the project needs nothing else. In the format of KiCad 7, which
 * every later one reads too.
 *
 * A square of our grid is 2.54 mm, twice KiCad's grid for pins, so that its letters come out about as large as ours. Sheets and boards have y down as ours do, symbols
 * have it up. What a thing is called inside (its uuid) comes from its own name, so that a project saved again still fits
 * the one KiCad has open.
 */
import { isValidElement, type ReactNode } from 'react';
import type { CircuitBoardLook } from '@mobius/shared';
import { boundsOf, chipBox, kindOf, pinAt, pinsOf, same, settingOf, valueWords, type Circuit, type Part, type Vec2 } from './circuit-format';
import { dots, fromLine, routes } from './circuit-route';
import type { Look } from './circuit-run';
import { SymbolBody } from './CircuitSymbol';
import { parsePathData } from '../design/design-svg-import';

export interface TextFile { name: string; text: string }
export const SQUARE = 2.54;
const n = (v: number) => String(Number(v.toFixed(4)) + 0);
const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\s+/g, ' ')}"`;

/** The same id for the same words, always. */
export function uuidOf(words: string): string {
  let hex = '';
  for (let k = 0; k < 4; k++) {
    let h = 0x811c9dc5 ^ (k * 0x9e3779b1);
    for (let i = 0; i < words.length; i++) { h ^= words.charCodeAt(i); h = Math.imul(h, 0x01000193); h ^= h >>> 13; }
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h ^= h >>> 13;
    hex += (h >>> 0).toString(16).padStart(8, '0');
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ---- Our symbols, as lines ----
interface Stroke { points: Vec2[]; fill?: 'solid' | 'body' }
function strokesOf(node: ReactNode): Stroke[] {
  if (Array.isArray(node)) return node.flatMap(strokesOf);
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  const p = node.props, cls = String(p.className ?? ''), fill = cls.includes('solid') ? { fill: 'solid' as const } : cls.includes('body') || cls.includes('node') ? { fill: 'body' as const } : {};
  const num = (k: string) => Number(p[k] ?? 0);
  if (node.type === 'circle') return [{ points: Array.from({ length: 33 }, (_, i): Vec2 => [num('cx') + num('r') * Math.cos((i * Math.PI) / 16), num('cy') + num('r') * Math.sin((i * Math.PI) / 16)]), ...fill }];
  if (node.type === 'rect') { const [x, y, w, h] = [num('x'), num('y'), num('width'), num('height')]; return [{ points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]], ...fill }]; }
  if (node.type !== 'path') return strokesOf(p.children as ReactNode);
  const out: Stroke[] = [];
  for (const { c, p: v } of parsePathData(String(p.d))) {
    const on = out.at(-1)?.points, from = on?.at(-1);
    if (c === 'M') out.push({ points: [[v[0]!, v[1]!]], ...fill });
    else if (!on || !from) continue;
    else if (c === 'Z') on.push([...on[0]!]);
    else if (c === 'L') on.push([v[0]!, v[1]!]);
    else for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t; on.push([0, 1].map((k) => u ** 3 * from[k]! + 3 * u * u * t * v[k]! + 3 * u * t * t * v[2 + k]! + t ** 3 * v[4 + k]!) as Vec2); }
  }
  return out.filter((s) => s.points.length > 1);
}

const font = (size = 1.27, more = '') => `(effects (font (size ${n(size)} ${n(size)}))${more})`;
const GATES = ['not', 'and', 'or', 'nand', 'nor', 'xor'];

/** What each net is called in KiCad, by its name here: a ground is GND, a name stays, the rest are named after a pin. */
interface Names { of: Map<string, string>; /** These have a name of their own, which has to stand on the page. */ said: Set<string> }
type Placed = CircuitBoardLook['parts'][number];

/** The pins a part's symbol has: ours, under the numbers of its package's pads. */
interface SymbolPin { number: string; name: string; at: Vec2; /** A second pad of the same leg, or a supply the drawing leaves out. */ hidden?: 'more' | 'power' }
function symbolPins(p: Part, on: Placed | undefined, names: Names): SymbolPin[] {
  const pins = pinsOf(p);
  if (!on) return pins.map((x, i) => ({ number: String(kindOf(p.kind)?.numbers?.[i] ?? i + 1), name: x.id, at: x.at }));
  const seen = new Set<string>(), out: SymbolPin[] = [];
  for (const x of pins) on.pads.filter((d) => d.name === x.id && !seen.has(d.number)).forEach((d, i) => { seen.add(d.number); out.push({ number: d.number, name: x.id, at: x.at, ...(i ? { hidden: 'more' as const } : {}) }); });
  // KiCad joins a hidden supply pin to the net it is named after.
  if (GATES.includes(p.kind)) for (const d of on.pads) if (d.net && !seen.has(d.number) && (d.name === 'VCC' || d.name === 'GND')) out.push({ number: d.number, name: names.of.get(d.net) ?? d.net, at: [0, d.name === 'VCC' ? -2 : 2], hidden: 'power' });
  return out;
}

const refOf = (p: Part, taken: ReadonlySet<string>) => { if (/\d$/.test(p.id)) return p.id; for (let i = 1; ; i++) if (!taken.has(`${p.id}${i}`)) return `${p.id}${i}`; };
const boxed = (p: Part) => !!kindOf(p.kind)?.box || !!kindOf(p.kind)?.named;

/** The symbol of a part, without the name it is kept under. */
function symbolBody(p: Part, pins: readonly SymbolPin[], name: string): string {
  const at = ([x, y]: Vec2) => `${n(x * SQUARE)} ${n(-y * SQUARE)}`;
  const box = boxed(p), [bx, by] = kindOf(p.kind)?.named ? chipBox(p).box : kindOf(p.kind)?.box ?? [0, 0];
  const lines = box ? `(rectangle (start ${at([-bx, -by])}) (end ${at([bx, by])}) (stroke (width 0.25) (type default)) (fill (type background)))`
    : strokesOf(SymbolBody({ part: p })).map((s) => `(polyline (pts ${s.points.map((x) => `(xy ${at(x)})`).join(' ')}) (stroke (width 0.2) (type default)) (fill (type ${s.fill === 'solid' ? 'outline' : s.fill ? 'background' : 'none'})))`).join('\n        ');
  const pin = (x: SymbolPin) => {
    // A box has its legs as KiCad draws them; the others have them in their drawing.
    const side = Math.abs(x.at[0]) > bx, long = box ? (side ? Math.abs(x.at[0]) - bx : Math.abs(x.at[1]) - by) : 0;
    const angle = side ? (x.at[0] < 0 ? 0 : 180) : x.at[1] < 0 ? 270 : 90;
    return `(pin ${x.hidden === 'power' ? 'power_in' : 'passive'} line (at ${at(x.at)} ${angle}) (length ${n(long * SQUARE)})${x.hidden ? ' hide' : ''} (name ${q(x.name)} ${font(0.9)}) (number ${q(x.number)} ${font(0.9)}))`;
  };
  const words = (key: string, value: string, hide = false) => `(property ${q(key)} ${q(value)} (at 0 0 0) ${font(1.27, hide ? ' hide' : '')})`;
  return `${box ? '(pin_names (offset 0.4))' : '(pin_numbers hide) (pin_names (offset 0) hide)'} (in_bom yes) (on_board yes)
      ${words('Reference', kindOf(p.kind)!.letter)} ${words('Value', kindOf(p.kind)!.name)} ${words('Footprint', '', true)} ${words('Datasheet', '~', true)} ${words('ki_description', kindOf(p.kind)!.name, true)}
      (symbol ${q(`${name}_0_1`)}
        ${lines})
      (symbol ${q(`${name}_1_1`)}
        ${pins.map(pin).join('\n        ')})`;
}
const GROUND = `(power) (pin_names (offset 0) hide) (in_bom yes) (on_board yes)
      (property "Reference" "#PWR" (at 0 -3 0) ${font(1.27, ' hide')}) (property "Value" "GND" (at 0 -3 0) ${font()}) (property "Footprint" "" (at 0 0 0) ${font(1.27, ' hide')}) (property "Datasheet" "" (at 0 0 0) ${font(1.27, ' hide')})
      (symbol "ground_0_1"
        ${strokesOf(SymbolBody({ part: { kind: 'ground' } })).map((s) => `(polyline (pts ${s.points.map(([x, y]) => `(xy ${n(x * SQUARE)} ${n(-y * SQUARE)})`).join(' ')}) (stroke (width 0.2) (type default)) (fill (type none)))`).join('\n        ')})
      (symbol "ground_1_1"
        (pin power_in line (at 0 0 270) (length 0) hide (name "GND" ${font()}) (number "1" ${font()})))`;

/** Things with the same body share one name; another body gets the next. */
class Shelf {
  private bodies = new Map<string, string>();
  /** `make` writes the body under a name, which may stand in it. */
  put(base: string, make: (name: string) => string): string {
    for (let i = 1; ; i++) {
      const name = i === 1 ? base : `${base}-${i}`, body = make(name), had = this.bodies.get(name);
      if (had === undefined) this.bodies.set(name, body);
      if (had === undefined || had === body) return name;
    }
  }
  each<T>(f: (name: string, body: string) => T): T[] { return [...this.bodies].map(([a, b]) => f(a, b)); }
}

/** KiCad's name for a net nobody named, so that its board and its schematic agree: after the first of its pins that has a name. */
function pinNet(c: Circuit, pins: readonly string[], ref: (id: string) => string, placed: ReadonlyMap<string, Placed>): string {
  const own = pins.flatMap((x) => {
    const p = c.parts.find((y) => x.startsWith(`${y.id}.`)), name = x.slice(x.indexOf('.') + 1);
    if (!p || kindOf(p.kind)?.quiet) return [];
    const number = placed.get(p.id)?.pads.find((d) => d.name === name)?.number ?? String(kindOf(p.kind)?.numbers?.[pinsOf(p).findIndex((d) => d.id === name)] ?? pinsOf(p).findIndex((d) => d.id === name) + 1);
    return [{ ref: ref(p.id), name: name === number ? null : name.replace(/\//g, '{slash}'), number }];
  });
  if (own.length === 1) return `unconnected-(${[own[0]!.ref, own[0]!.name, `Pad${own[0]!.number}`].filter(Boolean).join('-')})`;
  return own.map((x) => ({ plain: !x.name, says: `Net-(${x.ref}-${x.name ?? `Pad${x.number}`})` })).sort((a, b) => Number(a.plain) - Number(b.plain) || (a.says < b.says ? -1 : 1))[0]?.says ?? '';
}

const PAPERS: [string, number, number][] = [['A4', 297, 210], ['A3', 420, 297], ['A2', 594, 420], ['A1', 841, 594], ['A0', 1189, 841]];

/** The hidden field of a symbol that holds the part's own settings. */
export const SETTINGS = 'Circuits';

/** The whole project. Without a board (nothing to put on one yet) it is the schematic alone. */
export function kicadProject(c: Circuit, look: Look, board: CircuitBoardLook | null, title: string): TextFile[] {
  const file = title.replace(/[^\p{L}\p{N} ._-]+/gu, '_').trim() || 'Circuit';
  const ids = new Set(c.parts.map((p) => p.id)), refs = new Map(c.parts.map((p) => [p.id, refOf(p, ids)])), ref = (id: string) => refs.get(id) ?? id;
  const root = uuidOf(`${file}/sheet`), idOf = (what: string) => uuidOf(`${file}/${what}`);
  const placed = new Map(board?.parts.map((p) => [p.id, p]));

  // ---- What nets are called ----
  const names: Names = { of: new Map(), said: new Set() };
  const labels = new Set(c.parts.filter((p) => p.kind === 'label').map((p) => String(settingOf(p, 'net'))));
  const given = new Set<string>();
  const call = (net: string, want: string, said: boolean) => { let name = want; while (given.has(name)) name += '_'; given.add(name); names.of.set(net, name); if (said) names.said.add(net); };
  const ground = look.nets.find((x) => x.ground)?.name ?? board?.pour.net ?? null;
  if (ground) call(ground, 'GND', true);
  for (const x of look.nets) if (x.name !== ground && labels.has(x.name)) call(x.name, x.name, true);
  // A gate's supply is named, for the pins that are joined to it by name.
  for (const p of c.parts) if (GATES.includes(p.kind)) for (const d of placed.get(p.id)?.pads ?? []) if (d.name === 'VCC' && d.net && !names.of.has(d.net)) call(d.net, `+${String(settingOf(p, 'value')).replace('.', 'V')}${String(settingOf(p, 'value')).includes('.') ? '' : 'V'}`, true);
  for (const x of look.nets) if (!names.of.has(x.name)) call(x.name, pinNet(c, x.pins, ref, placed), false);

  // ---- The page ----
  const symbols = new Shelf(), prints = new Shelf(), footOf = new Map<string, string>();
  for (const p of board?.parts ?? []) footOf.set(p.id, prints.put(footName(p), () => footBody(p)));
  // What is printed round a part stops short of its neighbors' pads: all of one kind get what the freest of them has.
  const printed = new Map<string, string[]>();
  const long = (l: readonly string[]) => l.join('').length;
  for (const p of board?.parts ?? []) { const name = footOf.get(p.id)!, own = marks(p); if (long(own) > long(printed.get(name) ?? [])) printed.set(name, own); }
  const way = routes(c), { min, max } = boundsOf(c, way), size: Vec2 = [(max[0] - min[0]) * SQUARE + 60, (max[1] - min[1]) * SQUARE + 70];
  const paper = PAPERS.find(([, w, h]) => size[0] <= w && size[1] <= h);
  const [w, h] = paper ? [paper[1], paper[2]] : size;
  const shift: Vec2 = [Math.round((w / SQUARE - (max[0] - min[0])) / 2 - min[0]), Math.round((h / SQUARE - (max[1] - min[1])) / 2 - 6 - min[1])];
  const at = ([x, y]: Vec2) => `${n((x + shift[0]) * SQUARE)} ${n((y + shift[1]) * SQUARE)}`;
  const netOfWire = new Map(look.nets.flatMap((x) => x.wires.map((id) => [id, x.name] as const)));
  const netOfPin = new Map(look.nets.flatMap((x) => x.pins.map((id) => [id, x.name] as const)));
  const sheet: string[] = [], tag = (net: string, on: Vec2, key: string) => sheet.push(`(global_label ${q(names.of.get(net) ?? net)} (shape passive) (at ${at(on)} 0) (fields_autoplaced) (effects (font (size 1.27 1.27)) (justify left)) (uuid ${idOf(`label ${key}`)}))`);

  // Where lines only cross, KiCad joins nothing; where the end of one lies on another, it does. Such a wire goes by name.
  const pins = c.parts.flatMap((p) => pinsOf(p).map((x) => ({ net: netOfPin.get(`${p.id}.${x.id}`), at: pinAt(p, x) })));
  const lies = (x: Vec2, path: readonly Vec2[]) => path.slice(1).some((b, i) => fromLine(x, path[i]!, b).d < 0.01);
  const byName = new Set<string>();
  for (const [id, path] of way) {
    const net = netOfWire.get(id);
    if (pins.some((x) => x.net !== net && lies(x.at, path)) || [...way].some(([o, other]) => o !== id && !byName.has(o) && netOfWire.get(o) !== net && (path.some((x) => lies(x, other)) || other.some((x) => lies(x, path))))) byName.add(id);
  }
  for (const [id, path] of way) {
    if (byName.has(id)) { const net = netOfWire.get(id)!; names.said.add(net); tag(net, path[0]!, `${id} from`); tag(net, path.at(-1)!, `${id} to`); continue; }
    path.slice(1).forEach((b, i) => { if (!same(path[i]!, b)) sheet.push(`(wire (pts (xy ${at(path[i]!)}) (xy ${at(b)})) (stroke (width 0) (type default)) (uuid ${idOf(`wire ${id} ${i}`)}))`); });
  }
  for (const d of dots(c)) sheet.push(`(junction (at ${at(d.at)}) (diameter 0) (color 0 0 0 0) (uuid ${idOf(`dot ${d.end}`)}))`);
  // A net whose name nothing on the page says yet: at the supply's leg, or its first pin.
  for (const net of names.said) {
    const own = look.nets.find((x) => x.name === net);
    if (!own || own.pins.some((x) => { const k = c.parts.find((p) => x.startsWith(`${p.id}.`))?.kind; return k === 'label' || k === 'ground'; }) || own.wires.some((x) => byName.has(x))) continue;
    const pin = own.pins.find((x) => ['supply', 'regulator'].includes(c.parts.find((p) => x.startsWith(`${p.id}.`))?.kind ?? '')) ?? own.pins[0];
    const p = c.parts.find((x) => pin?.startsWith(`${x.id}.`)), leg = p && pinsOf(p).find((x) => `${p.id}.${x.id}` === pin);
    if (p && leg) tag(net, pinAt(p, leg), net);
  }
  const wired = new Set(c.wires.flatMap((x) => [x.from, x.to]));
  let powers = 0;
  for (const p of c.parts) {
    if (p.kind === 'label') { tag(netOfPin.get(`${p.id}.1`) ?? String(settingOf(p, 'net')), p.at, p.id); continue; }
    const angle = (360 - p.turn) % 360, quiet = p.kind === 'ground';
    const own = quiet ? [{ number: '1', name: 'GND', at: [0, 0] as Vec2 }] : symbolPins(p, placed.get(p.id), names);
    const lib = quiet ? symbols.put('ground', () => GROUND) : symbols.put(p.kind, (name) => symbolBody(p, own, name));
    const name = quiet ? `#PWR${String(++powers).padStart(2, '0')}` : ref(p.id), value = quiet ? 'GND' : kindOf(p.kind)?.named ? String(settingOf(p, 'label')) : p.kind === 'diode' ? 'Diode' : valueWords(p) || kindOf(p.kind)!.name;
    const [reach, down] = extent(p);
    // Its name and value over it, or beside it when it stands up; upright however it is turned.
    const beside = down > reach || ['npn', 'pnp', 'nmos', 'pmos'].includes(p.kind);
    const spot = (row: number): Vec2 => (quiet ? [p.at[0], p.at[1] + 1.9] : kindOf(p.kind)?.box && p.kind !== 'regulator' ? [p.at[0], p.at[1] - 0.4 + row * 0.8] : beside ? [p.at[0] + reach + (p.kind === 'led' ? 1.1 : 0.6) + Math.max(name.length, value.length) * 0.24, p.at[1] - 0.4 + row * 0.8] : [p.at[0], p.at[1] - down - 1.4 + row * 0.8]);
    const upright = p.turn % 180 ? 90 : 0;
    const words = (key: string, v: string, row: number, hide = false) => `(property ${q(key)} ${q(v)} (at ${at(spot(row))} ${upright}) ${font(1.27, hide ? ' hide' : '')})`;
    // What KiCad has no place for (a light's color, a signal's shape) goes along unseen, for when it comes back.
    const set = (kindOf(p.kind)?.settings ?? []).filter((x) => p[x.key] !== undefined && x.key !== 'label').map((x) => [x.key, p[x.key]] as const);
    sheet.push(`(symbol (lib_id ${q(`Mobius:${lib}`)}) (at ${at(p.at)} ${angle})${p.flip ? ` (mirror ${p.turn % 180 ? 'x' : 'y'})` : ''} (unit 1) (in_bom yes) (on_board yes) (dnp no) (uuid ${idOf(`part ${p.id}`)})
    ${words('Reference', name, 0, quiet)} ${words('Value', value, 1)} ${words('Footprint', footOf.has(p.id) ? `Mobius:${footOf.get(p.id)!}` : '', 1, true)} ${words('Datasheet', '~', 1, true)}${set.length ? ` ${words(SETTINGS, JSON.stringify(Object.fromEntries(set)), 1, true)}` : ''}
    ${own.map((x) => `(pin ${q(x.number)} (uuid ${idOf(`pin ${p.id} ${x.number}`)}))`).join(' ')}
    (instances (project ${q(file)} (path "/${root}" (reference ${q(name)}) (unit 1)))))`);
    for (const x of pinsOf(p)) if (!quiet && !wired.has(`${p.id}.${x.id}`)) sheet.push(`(no_connect (at ${at(pinAt(p, x))}) (uuid ${idOf(`open ${p.id} ${x.id}`)}))`);
  }
  const files: TextFile[] = [
    { name: `${file}.kicad_pro`, text: `${JSON.stringify({ meta: { filename: `${file}.kicad_pro`, version: 1 }, board: { design_settings: { rules: { min_clearance: 0.2, min_track_width: 0.2, min_via_diameter: 0.6, min_through_hole_diameter: 0.3, min_copper_edge_clearance: 0.3 } } }, net_settings: { classes: [{ name: 'Default', clearance: 0.2, track_width: 0.3, via_diameter: 0.6, via_drill: 0.3 }], meta: { version: 3 } }, schematic: {}, sheets: [[root, '']] }, null, 2)}\n` },
    { name: `${file}.kicad_sch`, text: `(kicad_sch (version 20230121) (generator mobius)
  (uuid ${root}) (paper ${paper ? q(paper[0]) : `"User" ${n(size[0])} ${n(size[1])}`})
  (title_block (title ${q(title)}))
  (lib_symbols
    ${symbols.each((name, body) => `(symbol ${q(`Mobius:${name}`)} ${body})`).join('\n    ')})
  ${sheet.join('\n  ')}
  (sheet_instances (path "/" (page "1"))))\n` },
    { name: 'Mobius.kicad_sym', text: `(kicad_symbol_lib (version 20220914) (generator mobius)\n  ${symbols.each((name, body) => `(symbol ${q(name)} ${body})`).join('\n  ')})\n` },
    { name: 'sym-lib-table', text: '(sym_lib_table (version 7)\n  (lib (name "Mobius") (type "KiCad") (uri "${KIPRJMOD}/Mobius.kicad_sym") (options "") (descr "From Circuits in Mobius")))\n' },
  ];
  if (!board) return files;
  files.push({ name: 'fp-lib-table', text: '(fp_lib_table (version 7)\n  (lib (name "Mobius") (type "KiCad") (uri "${KIPRJMOD}/Mobius.pretty") (options "") (descr "From Circuits in Mobius")))\n' });
  files.push(...prints.each((name, body) => ({ name: `Mobius.pretty/${name}.kicad_mod`, text: `(footprint ${q(name)} (version 20221018) (generator mobius) (layer "F.Cu")\n  ${[body, ...(printed.get(name) ?? [])].join('\n  ')}\n  (fp_text reference "REF**" (at 0 0) (layer "F.SilkS") ${font(1)})\n  (fp_text value ${q(name)} (at 0 1.5) (layer "F.Fab") ${font(1)}))\n` })));
  if (board.screws.length) files.push({ name: 'Mobius.pretty/screw.kicad_mod', text: `(footprint "screw" (version 20221018) (generator mobius) (layer "F.Cu")\n  ${screwBody(board)})\n` });
  files.push({ name: `${file}.kicad_pcb`, text: boardText(board, { title, names, footOf, printed, ref, idOf, valueOf: (id) => { const p = c.parts.find((x) => x.id === id); return !p ? '' : kindOf(p.kind)?.named ? String(settingOf(p, 'label')) : valueWords(p); } }) });
  return files;
}

/** How far a part's drawing reaches from its middle, across and down, as it stands. */
function extent(p: Part): Vec2 {
  const all = [...pinsOf(p).map((x) => x.at), ...(boxed(p) ? [kindOf(p.kind)?.named ? chipBox(p).box : kindOf(p.kind)!.box!] : [[1.3, ['supply', 'signal'].includes(p.kind) ? 1.4 : GATES.includes(p.kind) || p.kind === 'opamp' ? 1.6 : 1] as Vec2])];
  const x = Math.max(...all.map((a) => Math.abs(a[0]))), y = Math.max(...all.map((a) => Math.abs(a[1])));
  return p.turn % 180 ? [y, x] : [x, y];
}

// ---- The board ----
const back = ([x, y]: Vec2, turn: number): Vec2 => (turn === 90 ? [y, -x] : turn === 180 ? [-x, -y] : turn === 270 ? [-y, x] : [x, y]);
const footName = (p: Placed) => (['soic', 'dip', 'header', 'terminal'].includes(p.package) ? `${p.package}-${p.pads.length}` : p.package);
const pad = (x: Placed['pads'][number], turn: number, net = '') => {
  const shape = x.round ? 'circle' : 'rect', where = `(at ${n(x.at[0])} ${n(x.at[1])}${turn ? ` ${turn}` : ''}) (size ${n(x.size[0])} ${n(x.size[1])})`;
  return x.drill > 0 ? `(pad ${q(x.number)} thru_hole ${shape} ${where} (drill ${n(x.drill)}) (layers "*.Cu" "*.Mask")${net})` : `(pad ${q(x.number)} smd ${shape} ${where} (layers "F.Cu" "F.Paste" "F.Mask")${net})`;
};
const outline = (p: Placed) => {
  const [[a, b], [x, y]] = p.body;
  return p.round ? `(fp_circle (center ${n((a + x) / 2)} ${n((b + y) / 2)}) (end ${n(x)} ${n((b + y) / 2)}) (stroke (width 0.1) (type solid)) (fill none) (layer "F.Fab"))` : `(fp_rect (start ${n(a)} ${n(b)}) (end ${n(x)} ${n(y)}) (stroke (width 0.1) (type solid)) (fill none) (layer "F.Fab"))`;
};
/** What is printed round it, in its own directions. */
const marks = (p: Placed) => p.print.slice(0, p.marks).flatMap((l) => l.slice(1).map((b, i) => {
  const own = (v: Vec2) => back([v[0] - p.at[0], v[1] - p.at[1]], p.turn), [s, e] = [own(l[i]!), own(b)];
  return `(fp_line (start ${n(s[0])} ${n(s[1])}) (end ${n(e[0])} ${n(e[1])}) (stroke (width 0.15) (type solid)) (layer "F.SilkS"))`;
}));
const kindOfFoot = (p: Placed) => `(attr ${p.flat ? 'smd' : 'through_hole'})`;
/** The footprint on its own, but for what is printed round it. */
const footBody = (p: Placed) => `(descr ${q(p.words)}) ${kindOfFoot(p)}\n  ${[outline(p), ...p.pads.map((x) => pad(x, 0))].join('\n  ')}`;

/** A hole for an M3 screw. Copper keeps away from its head. */
const screwBody = (b: CircuitBoardLook, name = 'REF**') => `(attr exclude_from_pos_files exclude_from_bom)
    (fp_text reference ${q(name)} (at 0 0) (layer "F.Fab") ${font(1)}) (fp_text value "M3" (at 0 1.5) (layer "F.Fab") ${font(1)})
    (pad "" np_thru_hole circle (at 0 0) (size ${n(b.screw)} ${n(b.screw)}) (drill ${n(b.screw)}) (layers "*.Cu" "*.Mask") (clearance ${n(3.2 - b.screw / 2)}))`;

function boardText(b: CircuitBoardLook, { title, names, footOf, printed, ref, idOf, valueOf }: { title: string; names: Names; footOf: ReadonlyMap<string, string>; printed: ReadonlyMap<string, string[]>; ref: (id: string) => string; idOf: (what: string) => string; valueOf: (id: string) => string }): string {
  const [ox, oy] = [Math.round((297 - b.size[0]) / 2), Math.round((210 - b.size[1]) / 2)], at = ([x, y]: Vec2) => `${n(x + ox)} ${n(y + oy)}`;
  const nets = [...new Set([...b.parts.flatMap((p) => p.pads.flatMap((x) => (x.net ? [x.net] : []))), ...b.tracks.map((t) => t.net), ...b.vias.map((v) => v.net)])];
  const num = (net: string) => nets.indexOf(net) + 1, nameOf = (net: string) => names.of.get(net) ?? net;
  const [w, h] = b.size, r = Math.min(b.corner, w / 2, h / 2), k = r * (1 - Math.SQRT1_2), out: string[] = [];
  for (const p of b.parts) {
    const angle = (360 - p.turn) % 360, name = footOf.get(p.id)!, t = p.title;
    // Its name where it was printed; hidden where there was no room.
    const own: Vec2 = t ? back([t.at[0] - p.at[0], t.at[1] - p.at[1]], p.turn) : [0, 0], size = t?.high ?? 1;
    out.push(`(footprint ${q(`Mobius:${name}`)} (layer "F.Cu") (tstamp ${idOf(`foot ${p.id}`)}) (at ${at(p.at)}${angle ? ` ${angle}` : ''})
    (descr ${q(p.words)}) (path "/${idOf(`part ${p.id}`)}") ${kindOfFoot(p)}
    (fp_text reference ${q(ref(p.id))} (at ${n(own[0])} ${n(own[1])} ${t?.up ? 90 : 0}) (layer "F.SilkS")${t ? '' : ' hide'} (effects (font (size ${n(size)} ${n(size)}) (thickness 0.15))))
    (fp_text value ${q(valueOf(p.id))} (at 0 0 ${angle % 180 ? 90 : 0}) (layer "F.Fab") (effects (font (size 0.8 0.8) (thickness 0.12))))
    ${[outline(p), ...(printed.get(name) ?? []), ...p.pads.map((x) => pad(x, angle, x.net ? ` (net ${num(x.net)} ${q(nameOf(x.net))})` : ''))].join('\n    ')})`);
  }
  b.screws.forEach((s, i) => out.push(`(footprint "Mobius:screw" (layer "F.Cu") (tstamp ${idOf(`screw ${i}`)}) (at ${at(s)}) ${screwBody(b, `H${i + 1}`)})`));
  const edge = '(stroke (width 0.1) (type default)) (layer "Edge.Cuts")';
  for (const [s, e] of [[[r, 0], [w - r, 0]], [[w, r], [w, h - r]], [[w - r, h], [r, h]], [[0, h - r], [0, r]]] as [Vec2, Vec2][]) out.push(`(gr_line (start ${at(s)}) (end ${at(e)}) ${edge})`);
  if (r > 0) for (const [s, m, e] of [[[0, r], [k, k], [r, 0]], [[w - r, 0], [w - k, k], [w, r]], [[w, h - r], [w - k, h - k], [w - r, h]], [[r, h], [k, h - k], [0, h - r]]] as [Vec2, Vec2, Vec2][]) out.push(`(gr_arc (start ${at(s)}) (mid ${at(m)}) (end ${at(e)}) ${edge})`);
  for (const l of b.words) l.slice(1).forEach((e, i) => out.push(`(gr_line (start ${at(l[i]!)}) (end ${at(e)}) (stroke (width 0.2) (type solid)) (layer "F.SilkS"))`));
  b.tracks.forEach((t, j) => t.points.slice(1).forEach((e, i) => out.push(`(segment (start ${at(t.points[i]!)}) (end ${at(e)}) (width ${n(t.width)}) (layer "${t.back ? 'B' : 'F'}.Cu") (net ${num(t.net)}) (tstamp ${idOf(`track ${j} ${i}`)}))`)));
  b.vias.forEach((v, i) => out.push(`(via (at ${at(v.at)}) (size ${n(b.via[0])}) (drill ${n(b.via[1])}) (layers "F.Cu" "B.Cu") (net ${num(v.net)}) (tstamp ${idOf(`via ${i}`)}))`));
  if (b.pour.net && nets.includes(b.pour.net)) out.push(`(zone (net ${num(b.pour.net)}) (net_name ${q(nameOf(b.pour.net))}) (layer "B.Cu") (tstamp ${idOf('ground')}) (hatch edge 0.5) (connect_pads (clearance 0.2)) (min_thickness 0.25) (filled_areas_thickness no)
    (fill yes (thermal_gap 0.25) (thermal_bridge_width ${n(b.pour.width)}))
    (polygon (pts ${([[0.3, 0.3], [w - 0.3, 0.3], [w - 0.3, h - 0.3], [0.3, h - 0.3]] as Vec2[]).map((p) => `(xy ${at(p)})`).join(' ')})))`);
  return `(kicad_pcb (version 20221018) (generator mobius)
  (general (thickness 1.6)) (paper "A4") (title_block (title ${q(title)}))
  (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (34 "B.Paste" user) (35 "F.Paste" user) (36 "B.SilkS" user "B.Silkscreen") (37 "F.SilkS" user "F.Silkscreen") (38 "B.Mask" user) (39 "F.Mask" user) (44 "Edge.Cuts" user) (46 "B.CrtYd" user "B.Courtyard") (47 "F.CrtYd" user "F.Courtyard") (48 "B.Fab" user) (49 "F.Fab" user))
  (setup (pad_to_mask_clearance 0.05))
  (net 0 "") ${nets.map((x) => `(net ${num(x)} ${q(nameOf(x))})`).join(' ')}
  ${out.join('\n  ')})\n`;
}
