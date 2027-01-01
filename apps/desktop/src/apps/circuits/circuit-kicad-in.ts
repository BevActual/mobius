/**
 * A KiCad schematic brought in as a circuit (docs/design/circuits.md). What is joined is read as KiCad joins it: wires
 * that meet at their ends or at a dot, pins and names that lie on them. Each symbol becomes the part here that does the
 * same, where there is one; any other is a chip with its own pins, drawn and laid out but not worked out.
 *
 * Parts stand where they stood. Wires go from the same place to the same place, and find their own way there, since our
 * symbols are not KiCad's.
 */
import { chipBox, freshId, inWords, kindOf, pinAt, pinsOf, readValue, valueWords, writeCircuit, type Circuit, type Part, type Turn, type Vec2 } from './circuit-format';
import { SETTINGS, SQUARE } from './circuit-kicad';
import { fromLine } from './circuit-route';

type Node = (string | Node)[];
/** KiCad's brackets as lists; a word in quotes and one without are the same. */
export function readBrackets(text: string): Node | null {
  const stack: Node[] = [[]];
  for (const m of text.matchAll(/\s+|([()])|"((?:[^"\\]|\\.)*)"|([^\s()"]+)/gs)) {
    if (m[1] === '(') { const next: Node = []; stack.at(-1)!.push(next); stack.push(next); } else if (m[1] === ')') { if (stack.length < 2) return null; stack.pop(); } else if (m[2] !== undefined) stack.at(-1)!.push(m[2].replace(/\\n/g, ' ').replace(/\\(.)/g, '$1')); else if (m[3] !== undefined) stack.at(-1)!.push(m[3]);
  }
  const top = stack[0]![0];
  return stack.length === 1 && Array.isArray(top) ? top : null;
}
const all = (x: Node | undefined, key: string): Node[] => (x ?? []).filter((y): y is Node => Array.isArray(y) && y[0] === key);
const one = (x: Node | undefined, key: string): Node | undefined => all(x, key)[0];
const word = (x: Node | undefined, i = 1): string => (typeof x?.[i] === 'string' ? x[i] as string : '');
const num = (x: Node | undefined, i: number): number => Number(word(x, i)) || 0;
const property = (x: Node | undefined, key: string): string => word(all(x, 'property').find((p) => word(p) === key), 2);
/** `~{RESET}` is a name with a line over it. */
const plain = (s: string) => s.replace(/~\{([^}]*)\}/g, '$1').replace(/\{slash\}/g, '/').trim();

interface LibPin { number: string; name: string; at: Vec2; unit: number; type: string; hidden: boolean }
interface Lib { pins: LibPin[]; power: boolean; words: string }
function libraries(root: Node): Map<string, Lib> {
  const list = new Map(all(one(root, 'lib_symbols'), 'symbol').map((s) => [word(s), s]));
  return new Map([...list].map(([name, s]) => {
    // One that `extends` another has that one's pins.
    const base = word(one(s, 'extends')), from = base ? list.get(base) ?? list.get(`${name.split(':')[0]}:${base}`) ?? s : s;
    const pins = all(from, 'symbol').flatMap((u) => {
      const [, unit, style] = /_(\d+)_(\d+)$/.exec(word(u)) ?? [];
      // A second style is the same gate drawn the other way.
      return Number(style) > 1 ? [] : all(u, 'pin').map((p) => ({ number: word(one(p, 'number')), name: plain(word(one(p, 'name'))), at: [num(one(p, 'at'), 1), num(one(p, 'at'), 2)] as Vec2, unit: Number(unit) || 0, type: word(p), hidden: p.includes('hide') || word(one(p, 'hide')) === 'yes' }));
    });
    return [name, { pins, power: !!one(s, 'power') || !!one(from, 'power'), words: `${property(s, 'ki_keywords')} ${property(s, 'ki_description')} ${property(s, 'Description')}` }];
  }));
}

/** A place in a symbol (y up) on the sheet (y down): turned anticlockwise, then mirrored. */
function onSheet([x, y]: Vec2, at: Node | undefined, mirror: string): Vec2 {
  const [cx, cy, a] = [num(at, 1), num(at, 2), num(at, 3)];
  let [u, v] = a === 90 ? [-y, -x] : a === 180 ? [-x, y] : a === 270 ? [y, x] : [x, -y];
  if (mirror === 'x') v = -v;
  if (mirror === 'y') u = -u;
  return [cx + u, cy + v];
}

/** Which of ours a symbol is, and which of its pins (by number) are which of ours. */
interface Match { kind: string; pins: Record<string, string>; more?: Partial<Part> }
const voltsIn = (s: string) => { const m = /(\d+(?:[.V]\d+)?)\s*V?/i.exec(s); return m ? Number(m[1]!.toUpperCase().replace('V', '.')) : null; };
function matchOf(lib: string, value: string, ref: string, words: string, pins: readonly LibPin[]): Match | null {
  const [group = '', symbol = ''] = lib.includes(':') ? [lib.slice(0, lib.indexOf(':')), lib.slice(lib.indexOf(':') + 1)] : ['', lib];
  const by = (kind: string, wants: Record<string, RegExp>, more: Partial<Part> = {}): Match | null => {
    const out: Record<string, string> = {}, used = new Set<string>();
    for (const [ours, re] of Object.entries(wants)) for (const p of pins) if (!used.has(p.number) && (re.test(p.name) || (/^(~|)$/.test(p.name) && re.test(p.number)))) { out[p.number] = ours; used.add(p.number); }
    // Every pin has to be one of ours, and every one of ours has to be there.
    return pins.every((p) => out[p.number] || p.type === 'no_connect') && Object.keys(wants).every((x) => Object.values(out).includes(x)) ? { kind, pins: out, more } : null;
  };
  const two = (kind: string, more: Partial<Part> = {}): Match | null => {
    if (pins.length !== 2) return null;
    const [a, b] = kindOf(kind)!.pins.map((x) => x.id) as [string, string];
    const [p, r] = [...pins].sort((x, y) => (x.number < y.number ? -1 : 1)) as [LibPin, LibPin];
    // Pin 1 is +; of a diode it is K, whatever the pins are called.
    const swap = a === 'A' ? !(/^(A|anode|\+)$/i.test(p.name) || /^(K|C|cathode|-)$/i.test(r.name)) : /^(-|minus|neg)$/i.test(p.name);
    return { kind, pins: swap ? { [p.number]: b, [r.number]: a } : { [p.number]: a, [r.number]: b }, more };
  };
  if (group === 'Mobius') {
    const kind = symbol.replace(/-\d+$/, ''), k = kindOf(kind);
    if (!k || k.named) return null;
    const names = new Set(k.pins.map((x) => x.id)), out: Record<string, string> = {};
    // A gate's supply pins are not in its drawing here.
    for (const p of pins) if (names.has(p.name)) out[p.number] = p.name;
    const color = kind === 'led' ? { color: value.toLowerCase() } : {};
    return Object.keys(out).length ? { kind, pins: out, more: color } : null;
  }
  const s = symbol.toUpperCase(), says = words.toLowerCase(), v = `${value} ${symbol}`;
  if (/^R_POTENTIOMETER|^POT/.test(s)) return by('pot', { 1: /^1$/, W: /^2$/, 2: /^3$/ });
  if (/^R_PHOTO|^LDR/.test(s)) return two('light-sensor');
  if (/^THERMISTOR/.test(s)) return /PTC/.test(s) ? null : two('temperature-sensor');
  if (/^(R|R_?SMALL|R_US|R_SMALL_US|RESISTOR)$/.test(s)) return two('resistor');
  if (/^(CP|C_POLARIZED|CAPACITOR_POL)/.test(s)) return two('electrolytic');
  if (/^(C|C_?SMALL|CAP|CAPACITOR)$/.test(s)) return two('capacitor');
  if (/^(L|L_SMALL|L_CORE_\w+|INDUCTOR)$/.test(s)) return two('inductor');
  if (/^(FUSE|FUSE_SMALL|POLYFUSE\w*)$/.test(s)) return two('fuse');
  if (/^LED(_SMALL\w*|_FILLED)?$/.test(s) || (group === 'LED' && pins.length === 2)) return two('led', { color: ['orange', 'yellow', 'green', 'blue', 'white'].find((x) => v.toLowerCase().includes(x)) ?? 'red' });
  if (/^D_ZENER|^ZENER|^BZ[XTV]/.test(s) || (group === 'Diode' && says.includes('zener'))) return two('zener');
  if (/^(D|D_SMALL\w*|D_SCHOTTKY\w*|D_FILLED|DIODE)$/.test(s) || (group === 'Diode' && pins.length === 2 && !/tvs|bidirectional/.test(says))) return two('diode');
  if (/^(SW_PUSH|SW_PUSH_SMALL)$/.test(s)) return two('button');
  if (/^SW_SPST(_SMALL)?$/.test(s)) return two('switch');
  if (/^(BUZZER|SPEAKER_ACTIVE)$/.test(s)) return two('buzzer');
  if (/^LAMP$/.test(s)) return two('lamp');
  if (/^(BATTERY|BATTERY_CELL|VDC)$/.test(s)) return two('supply');
  if (/^(VSIN|VPULSE|VSOURCE)$/.test(s)) return two('signal', s === 'VPULSE' ? { shape: 'square' } : {});
  if (/^(NE|LM|TLC|LMC|SE|SA|NA|ICM|TS|MC1?)?7?555/.test(s)) return by('timer', { GND: /^(GND|1)$/, TRG: /^(TR|TRIG|TRG|2)$/i, OUT: /^(Q|OUT|3)$/i, RST: /^(R|RST|RESET|4)$/i, CTL: /^(CV|CONT|CTRL|CTL|5)$/i, THR: /^(THR|THRES|6)$/i, DIS: /^(DIS|DISCH|7)$/i, VCC: /^(VCC|VDD|V\+|8)$/i });
  // The common ones by name, for libraries that say no more.
  const bjt = /pnp/.test(`${s.toLowerCase()} ${says}`) || /^(BC(30|32|55|56|85|86)\d|2N(3906|2907|5401|4403)|MMBT(3906|2907)|S8550|BD1(36|38|40))/.test(s) ? 'pnp' : /npn/.test(`${s.toLowerCase()} ${says}`) || /^(BC(10|33|54|81|84)\d|2N(3904|2222|5551|4401)|MMBT(3904|2222)|S8050|BD1(35|37|39))/.test(s) ? 'npn' : null;
  if (bjt || group === 'Transistor_BJT') { const kind = bjt; return kind && pins.length === 3 ? by(kind, { B: /^B$/, C: /^C$/, E: /^E$/ }) : null; }
  if (/^(Q_)?[NP]MOS/.test(s) || group === 'Transistor_FET') { const kind = /pmos|p-channel|p-mos/.test(`${s.toLowerCase()} ${says}`) ? 'pmos' : /nmos|n-channel|n-mos/.test(`${s.toLowerCase()} ${says}`) ? 'nmos' : null; return kind ? by(kind, { G: /^G$/, D: /^D$/, S: /^S$/ }) : null; }
  if (group === 'Regulator_Linear') { const fixed = /78[LM]?(\d\d)/i.exec(v)?.[1], volts = fixed ? Number(fixed) : voltsIn(/-(\d+[.V]?\d*)/.exec(v)?.[1] ?? ''); return volts && volts > 0 && !/79|negative/i.test(`${v} ${says}`) ? by('regulator', { IN: /^(VI|IN|VIN)$/i, GND: /^(GND)$/i, OUT: /^(VO|OUT|VOUT)$/i }, { value: volts }) : null; }
  if (group.startsWith('Amplifier') && pins.every((p) => p.unit <= 1)) return by('opamp', { '+': /^\+$/, '-': /^-$/, 'V+': /^(V\+|VCC|VDD)$/, 'V-': /^(V-|VEE|VSS|GND)$/, OUT: /^(~|OUT|)$/ });
  // Last, by what it is called on the sheet: R7 with a value and two legs is a resistor in anyone's library.
  if (/^D\d/.test(ref) && pins.length === 2 && pins.some((p) => /^A$/i.test(p.name)) && pins.some((p) => /^[KC]$/i.test(p.name)) && !/TVS|ZENER/.test(s)) return two('diode');
  const called = pins.length === 2 && readValue(value) !== null ? { R: 'resistor', C: 'capacitor', L: 'inductor' }[/^([RCL])\d/.exec(ref)?.[1] ?? ''] : undefined;
  if (called) return two(called);
  return null;
}

/** The part turned and mirrored so that its pins lie nearest where the symbol's were; a chip only mirrored, to stay upright. */
function standing(p: Part, want: ReadonlyMap<string, Vec2>, plainChip: boolean): Part {
  const pins = pinsOf(p).filter((x) => want.has(x.id)), snap = (v: number) => Math.round(v);
  let best = p, least = Infinity;
  for (const flip of [false, true]) for (const turn of (plainChip ? [0] : [0, 90, 180, 270]) as Turn[]) {
    const at0: Part = { ...p, at: [0, 0], turn, ...(flip ? { flip } : {}) }, own = pins.map((x) => pinAt(at0, x));
    if (!pins.length) return p;
    const at: Vec2 = [0, 1].map((k) => snap(own.reduce((s, o, i) => s + want.get(pins[i]!.id)![k]! - o[k]!, 0) / own.length)) as Vec2;
    const far = own.reduce((s, o, i) => { const w = want.get(pins[i]!.id)!; return s + (o[0] + at[0] - w[0]) ** 2 + (o[1] + at[1] - w[1]) ** 2; }, 0);
    if (far < least - 0.01) { least = far; best = { ...at0, at }; }
  }
  return best;
}

export interface Brought { text: string; /** What to tell the person. */ notes: string[]; /** Which of the circuit's pins each of KiCad's became, by its part and number there. */ pins: Map<string, string> }
export function fromKicad(text: string): Brought | { problem: string } {
  if (/^EESchema Schematic File/.test(text)) return { problem: 'This schematic is from KiCad 5 or older. Open it in a newer KiCad, save it, and bring that file in.' };
  const root = readBrackets(text);
  if (root?.[0] === 'kicad_pcb') return { problem: 'This is a board. Bring in its schematic, the file that ends in .kicad_sch.' };
  if (root?.[0] !== 'kicad_sch') return { problem: 'This is not a KiCad schematic.' };
  const libs = libraries(root), notes: string[] = [];
  const own = all(root, 'symbol'), scale = own.some((s) => word(one(s, 'lib_id')).startsWith('Mobius:')) ? SQUARE : 1.27;
  const key = ([x, y]: Vec2) => `${Math.round(x * 100)},${Math.round(y * 100)}`;

  // ---- The parts ----
  interface Leg { end: string; at: Vec2 }
  const legs: Leg[] = [], parts: Part[] = [], chips: string[] = [], odd: string[] = [];
  const taken = () => parts.map((p) => p.id);
  const quiet = (kind: 'ground' | 'label', at: Vec2, net = '') => { const p: Part = { id: freshId(taken(), kind === 'ground' ? 'GND' : 'N'), kind, at: [Math.round(at[0] / scale), Math.round(at[1] / scale)], turn: 0, ...(net ? { net } : {}) }; parts.push(p); legs.push({ end: `${p.id}.1`, at }); return p; };
  const isGround = (s: string) => /^(GND\w*|VSS|0|Earth\w*)$/i.test(s);
  /** GNDA and GND are two nets: only the first is the ground here. */
  let ground: string | null = null;
  const power = (name: string, at: Vec2) => { if (isGround(name) && (ground === null || ground === name)) { ground = name; quiet('ground', at); } else quiet('label', at, name); };
  // The gates of one chip are symbols of their own with one name.
  const groups = new Map<string, Node[]>();
  own.forEach((s, i) => {
    const lib = libs.get(word(one(s, 'lib_name'))) ?? libs.get(word(one(s, 'lib_id'))), ref = property(s, 'Reference');
    if (lib?.power || ref.startsWith('#')) {
      const pin = lib?.pins[0], name = plain(property(s, 'Value'));
      if (pin && !/PWR_FLAG/.test(name) && !ref.startsWith('#FLG')) power(name, onSheet(pin.at, one(s, 'at'), word(one(s, 'mirror'))));
      return;
    }
    const id = /\?$|^$/.test(ref) ? `${ref}${i}` : ref;
    groups.set(id, [...(groups.get(id) ?? []), s]);
  });
  let through = 0;
  /** Holes, marks and logos: parts there only for the board. */
  const bare = new Set<string>();
  const became = new Map<string, string>();
  const hiddenPower: { end: string; name: string; at: Vec2 }[] = [];
  for (const [ref, list] of groups) {
    const s = list[0]!, libId = word(one(s, 'lib_id')), lib = libs.get(word(one(s, 'lib_name'))) ?? libs.get(libId);
    if (!lib || !lib.pins.length) continue;
    const value = plain(property(s, 'Value')), feet = property(s, 'Footprint');
    if (/_THT|:DIP|TO-92|TO-220|Axial|Radial/i.test(feet)) through += 1; else if (feet) through -= 1;
    const spots = list.flatMap((u) => { const unit = Math.round(num(one(u, 'unit'), 1)) || 1; return lib.pins.filter((p) => p.unit === 0 || p.unit === unit).map((p) => ({ ...p, at: onSheet(p.at, one(u, 'at'), word(one(u, 'mirror'))) })); });
    // A pin of every unit is one pin.
    const pins = spots.filter((p, i) => spots.findIndex((x) => x.number === p.number) === i);
    const wanted = ref.replace(/\?\d*$/, '').replace(/[.\s]/g, '_') || 'U', id = /\?/.test(ref) || taken().includes(wanted) ? freshId(taken(), wanted) : wanted;
    const got = matchOf(libId, value, ref, lib.words, pins);
    let part: Part, names: Record<string, string>;
    if (/mounting.?hole|fiducial|logo/i.test(`${libId} ${value}`)) bare.add(id);
    if (got) {
      const k = kindOf(got.kind)!;
      part = { id, kind: got.kind, at: [0, 0], turn: 0, ...got.more };
      names = got.pins;
      const setting = k.settings.find((x) => x.key === 'value');
      const kept: Part = { ...part, ...keptOf(got.kind, property(s, SETTINGS)) };
      // One of ours, and its value not changed in KiCad since: just as it was.
      if (libId.startsWith('Mobius:') && (GATE.has(got.kind) || value === valueWords(kept) || value === k.name)) part = kept;
      else if (setting && part.value === undefined) {
        const v = readValue((['zener', 'supply', 'lamp', 'buzzer'].includes(got.kind) ? value.replace(/(\d)V(\d)/i, '$1.$2') : value).split(/[/,;]|\s(?=\d)/)[0]!);
        if (v !== null && v >= (setting.min ?? -Infinity) && v <= (setting.max ?? Infinity)) part.value = v; else if (!GATE.has(got.kind)) odd.push(`${id} (${value || 'nothing'}, so ${inWords(Number(setting.default), setting.unit)})`);
      }
    } else {
      const connector = /^Conn|^Connector/i.test(libId) || /^(J|P|CN|X)\d/.test(ref);
      // Down the left side and up the right, as the real one has them.
      const sorted = [...pins].filter((p) => p.type !== 'no_connect').sort((a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }));
      const called = (p: LibPin) => (/^(~|)$/.test(p.name) ? p.number : p.name.replace(/^Pin_(\w+)$/, '$1'));
      names = {};
      const seen = new Map<string, number>();
      for (const p of sorted) seen.set(called(p), (seen.get(called(p)) ?? 0) + 1);
      for (const p of sorted) names[p.number] = seen.get(called(p))! > 1 ? `${called(p)}_${p.number}` : called(p);
      part = { id, kind: connector ? 'connector' : 'chip', at: [0, 0], turn: 0, pins: sorted.map((p) => names[p.number]!), label: value || libId.split(':').pop()! };
      if (!connector) chips.push(id);
    }
    const want = new Map(pins.flatMap((p) => (names[p.number] ? [[names[p.number]!, [p.at[0] / scale, p.at[1] / scale] as Vec2] as const] : [])));
    part = standing(part, want, !got);
    parts.push(part);
    for (const p of pins) {
      const name = names[p.number];
      if (!name) continue;
      legs.push({ end: `${id}.${name}`, at: p.at });
      became.set(`${ref}.${p.number}`, `${id}.${name}`);
      if (p.hidden && p.type === 'power_in') hiddenPower.push({ end: `${id}.${name}`, name: p.name, at: p.at });
    }
  }
  if (!parts.some((p) => !kindOf(p.kind)?.quiet)) return { problem: all(root, 'sheet').length ? 'This sheet holds only other sheets. Bring in the file of one of those.' : 'There are no parts in this schematic.' };
  for (const kind of ['label', 'global_label', 'hierarchical_label']) for (const l of all(root, kind)) { const at: Vec2 = [num(one(l, 'at'), 1), num(one(l, 'at'), 2)], name = plain(word(l)); if (name === ground) quiet('ground', at); else quiet('label', at, name); }

  // ---- What is joined: each place where something ends, and the wires between them ----
  const lines = all(root, 'wire').map((w) => all(one(w, 'pts'), 'xy').map((p) => [num(p, 1), num(p, 2)] as Vec2)).flatMap((p) => p.slice(1).map((b, i) => [p[i]!, b] as const));
  const dots = all(root, 'junction').map((j) => [num(one(j, 'at'), 1), num(one(j, 'at'), 2)] as Vec2);
  const stops = new Map<string, Vec2>();
  for (const p of [...legs.map((l) => l.at), ...dots, ...lines.flat()]) stops.set(key(p), p);
  // An end that only lies on another wire is joined to it by a dot; a pin or a name by being there.
  const joins = new Set([...legs.map((l) => l.at), ...dots].map(key));
  const near = new Map<string, Set<string>>();
  const link = (a: string, b: string) => { if (a === b) return; for (const [x, y] of [[a, b], [b, a]] as const) near.set(x, (near.get(x) ?? new Set()).add(y)); };
  for (const [a, b] of lines) {
    const on = [...stops].filter(([k, p]) => (joins.has(k) || k === key(a) || k === key(b)) && fromLine(p, a, b).d < 0.005).sort(([, p], [, r]) => Math.hypot(p[0] - a[0], p[1] - a[1]) - Math.hypot(r[0] - a[0], r[1] - a[1]));
    on.slice(1).forEach(([k], i) => link(on[i]![0], k));
  }
  const at = new Map<string, string[]>();
  for (const l of legs) at.set(key(l.at), [...(at.get(key(l.at)) ?? []), l.end]);
  // Ends in the open go, and corners become one wire.
  const cut = (k: string) => { for (const o of near.get(k) ?? []) near.get(o)?.delete(k); near.delete(k); };
  for (let again = true; again;) {
    again = false;
    for (const [k, to] of [...near]) {
      if (at.has(k) || !near.has(k) || to.size > 2) continue;
      const [a, b] = [...to];
      cut(k);
      if (a && b) link(a, b);
      again = true;
    }
  }
  const joints: Circuit['joints'] = [], wires: Circuit['wires'] = [], nameAt = new Map<string, string>();
  const wire = (from: string, to: string) => wires.push({ id: `w${wires.length + 1}`, from, to });
  for (const [k, ends] of at) { nameAt.set(k, ends[0]!); for (const e of new Set(ends.slice(1))) if (e !== ends[0]) wire(ends[0]!, e); }
  for (const k of near.keys()) if (!nameAt.has(k)) { const id = freshId(joints.map((j) => j.id), 'j'), p = stops.get(k)!; joints.push({ id, at: [Math.round(p[0] / scale), Math.round(p[1] / scale)] }); nameAt.set(k, id); }
  for (const [k, to] of near) for (const o of to) if (k < o) wire(nameAt.get(k)!, nameAt.get(o)!);
  // A hidden supply pin with nothing on it is on the net it is named after.
  const wired = new Set(wires.flatMap((w) => [w.from, w.to]));
  for (const h of hiddenPower) if (!wired.has(h.end)) { const n = parts.length; power(h.name, h.at); wire(h.end, `${parts[n]!.id}.1`); }

  // ---- Side by side, and round nothing ----
  const names = new Set(wires.flatMap((w) => [w.from, w.to].map((e) => e.split('.')[0]!)));
  // A ground stands where it was put, wired yet or not; a name on nothing is one that was on a bus.
  const circuit: Circuit = { parts: parts.filter((p) => names.has(p.id) || !(p.kind === 'label' || bare.has(p.id))), joints, wires, rest: through > 0 ? { board: { by_hand: true } } : {} };
  apart(circuit);
  for (const [k, end] of became) if (bare.has(end.split('.')[0]!) && !names.has(end.split('.')[0]!)) became.delete(k);
  if (chips.length) notes.push(`${listed(chips)} came in as ${chips.length === 1 ? 'a plain chip' : 'plain chips'}: drawn, but not worked out in Try it.`);
  if (odd.length) notes.push(`Not every value could be read: ${listed(odd)}.`);
  if (all(root, 'sheet').length) notes.push('Only this sheet came in, not the sheets inside it.');
  if (all(root, 'bus').length) notes.push('Buses are left out: check what was on them.');
  return { text: writeCircuit(circuit), notes, pins: became };
}
/** The settings a part of ours took along to KiCad. */
function keptOf(kind: string, text: string): Partial<Part> {
  try {
    const got = JSON.parse(text || '{}') as Record<string, unknown>;
    return Object.fromEntries((kindOf(kind)?.settings ?? []).filter((x) => typeof got[x.key] === typeof x.default).map((x) => [x.key, got[x.key]]));
  } catch { return {}; }
}
const GATE = new Set(['not', 'and', 'or', 'nand', 'nor', 'xor']);
const listed = (l: readonly string[]) => (l.length > 6 ? `${l.slice(0, 5).join(', ')} and ${l.length - 5} more` : l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)!}` : l[0] ?? '');

/** Chips here are wider than most of KiCad's: what stands on one is moved out to the side it is nearest, all that is beyond with it. */
function apart(c: Circuit): void {
  const roomy = c.parts.filter((p) => kindOf(p.kind)?.named || kindOf(p.kind)?.box);
  for (const p of roomy) {
    const [bx, by] = kindOf(p.kind)?.named ? [chipBox(p).box[0] + 2, chipBox(p).box[1]] : [6, 8];
    for (const side of [-1, 1]) {
      // How far the nearest part on this side reaches into it.
      const beside = c.parts.filter((o) => o !== p && !kindOf(o.kind)?.quiet && Math.abs(o.at[1] - p.at[1]) < by + 2 && Math.sign(o.at[0] - p.at[0] || 1) === side);
      const into = Math.max(0, ...beside.map((o) => { const wide = kindOf(o.kind)?.named ? chipBox(o).box[0] + 2 : o.turn % 180 ? 2 : 3; return bx + wide - Math.abs(o.at[0] - p.at[0]); }));
      if (!into) continue;
      const by1 = Math.ceil(into) * side, edge = p.at[0];
      for (const x of [...c.parts.filter((o) => o !== p), ...c.joints]) if (Math.sign(x.at[0] - edge) === side) x.at = [x.at[0] + by1, x.at[1]];
    }
  }
}
