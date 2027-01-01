/**
 * A circuit's file (docs/agent/circuits.md): parts on a grid and the wires between their pins. The kinds of part there
 * are, with their pins and settings, come from the same table the solver reads (crates/mobius-circuit/parts.json).
 *
 * Places are in squares of the grid, x to the right and y down.
 */
import table from '../../../../../crates/mobius-circuit/parts.json';
import { apartId } from '../../common/basics/apart-id';

export type Vec2 = [number, number];
export type Turn = 0 | 90 | 180 | 270;
export interface PinSpec { id: string; at: Vec2; loose?: boolean }
export interface Setting { key: string; label: string; unit?: string; default: number | string | boolean; min?: number; max?: number; options?: string[]; /** Turned while it runs: a knob, a switch. */ live?: boolean; text?: boolean; /** Nothing means it is not known, and this stands in the empty field. */ none?: string }
export interface Kind { kind: string; name: string; letter: string; group: string; about: string; pins: PinSpec[]; settings: Setting[]; /** Its pins are the file's own. */ named?: boolean; /** Not one of the circuit's parts to buy: a ground, a name. */ quiet?: boolean; numbers?: number[]; box?: Vec2; value?: string }

export const KINDS: readonly Kind[] = (table.parts as unknown as Kind[]);
const BY_KIND = new Map(KINDS.map((k) => [k.kind, k]));
export const kindOf = (kind: string): Kind | undefined => BY_KIND.get(kind);
export const GROUPS: readonly string[] = [...new Set(KINDS.map((k) => k.group))];

export interface Part { id: string; kind: string; at: Vec2; turn: Turn; flip?: boolean; name?: string; /** A chip's or a connector's. */ pins?: string[]; [setting: string]: unknown }
export interface Joint { id: string; at: Vec2 }
/** Its ends are pins ("R1.2") or joints ("j1"); `via` are the corners the person put in it. */
export interface Wire { id: string; from: string; to: string; via?: Vec2[] }
export interface Circuit { parts: Part[]; joints: Joint[]; wires: Wire[]; /** What the file holds besides. */ rest: Record<string, unknown> }

export const EMPTY_CIRCUIT: Circuit = { parts: [], joints: [], wires: [], rest: {} };

const isPlace = (v: unknown): v is Vec2 => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
const turnOf = (v: unknown): Turn => (((Math.round(Number(v) / 90) * 90) % 360 + 360) % 360 || 0) as Turn;

/** Read the file. A part of an unknown kind or a wire without ends stays in the file, unseen, only while nothing is changed; the checks say so. */
export function parseCircuit(text: string): { circuit: Circuit } | { problem: string } {
  let file: Record<string, unknown>;
  try {
    const v: unknown = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return { problem: 'This is not a circuit.' };
    file = v as Record<string, unknown>;
  } catch { return { problem: 'This circuit’s file is not valid JSON, so it could not be read. Undo the last change to it, or ask Mobius to put it right.' }; }
  const list = (key: string) => (Array.isArray(file[key]) ? (file[key] as Record<string, unknown>[]).filter((x) => x && typeof x === 'object') : []);
  const seen = new Set<string>();
  let next = 0;
  const parts = list('parts').filter((p) => typeof p.id === 'string' && p.id !== '' && !seen.has(p.id) && !!seen.add(p.id) && typeof p.kind === 'string' && BY_KIND.has(p.kind)).map((p) => ({
    ...p, at: isPlace(p.at) ? [...p.at] : [(next % 6) * 8, Math.floor(next++ / 6) * 8], turn: turnOf(p.turn ?? 0),
    ...(kindOf(p.kind as string)!.named ? { pins: Array.isArray(p.pins) ? p.pins.filter((x): x is string => typeof x === 'string') : [] } : {}),
  }) as unknown as Part);
  const joints = list('joints').filter((j) => typeof j.id === 'string' && isPlace(j.at)).map((j) => ({ id: j.id as string, at: [...(j.at as Vec2)] as Vec2 }));
  const circuit: Circuit = { parts, joints, wires: [], rest: Object.fromEntries(Object.entries(file).filter(([k]) => !['version', 'parts', 'joints', 'wires'].includes(k))) };
  list('wires').forEach((w, i) => {
    if (typeof w.from !== 'string' || typeof w.to !== 'string' || !endAt(circuit, w.from) || !endAt(circuit, w.to)) return;
    circuit.wires.push({ id: typeof w.id === 'string' ? w.id : `#${i + 1}`, from: w.from, to: w.to, ...(Array.isArray(w.via) && w.via.length > 0 && w.via.every(isPlace) ? { via: w.via.map((v) => [...v] as Vec2) } : {}) });
  });
  return { circuit };
}

/** One part, joint or wire on a line each, so a change reads well in a comparison. */
export function writeCircuit(c: Circuit): string {
  const lines = (list: readonly unknown[]) => (list.length ? `[\n${list.map((x) => `    ${JSON.stringify(x)}`).join(',\n')}\n  ]` : '[]');
  const part = (p: Part) => { const { id, kind, at, turn, flip, ...rest } = p; return { id, kind, at, ...(turn ? { turn } : {}), ...(flip ? { flip } : {}), ...rest }; };
  // The board's parts and copper on a line each too.
  const inner = (v: unknown): string => (v && typeof v === 'object' && !Array.isArray(v) ? `{\n${Object.entries(v).map(([k, x]) => `    ${JSON.stringify(k)}: ${Array.isArray(x) && x.length && typeof x[0] === 'object' ? `[\n${x.map((y) => `      ${JSON.stringify(y)}`).join(',\n')}\n    ]` : JSON.stringify(x)}`).join(',\n')}\n  }` : JSON.stringify(v));
  const rest = Object.entries(c.rest).map(([k, v]) => `  ${JSON.stringify(k)}: ${k === 'board' ? inner(v) : JSON.stringify(v)},\n`).join('');
  return `{\n  "version": 1,\n${rest}  "parts": ${lines(c.parts.map(part))},\n  "joints": ${lines(c.joints)},\n  "wires": ${lines(c.wires)}\n}\n`;
}

// ---- Values as people write them ----
const PREFIX: readonly [number, string][] = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
/** 10000 Ω as "10 kΩ", 0.00001 F as "10 µF"; to three figures unless more are given. */
export function inWords(v: number, unit = '', figures = 3): string {
  if (!Number.isFinite(v)) return '';
  if (v === 0 || Math.abs(v) < 1e-13) return `0${unit ? ` ${unit}` : ''}`;
  if (unit === '°C' || unit === '') return `${Number(v.toPrecision(figures))}${unit ? ` ${unit}` : ''}`;
  const size = Math.abs(Number(v.toPrecision(figures)));
  // Farads are said in µF, nF and pF, never mF.
  const at = PREFIX.find(([k]) => size >= k * 0.999999 && !(unit === 'F' && k === 1e-3)) ?? PREFIX.at(-1)!;
  return `${Number((v / at[0]).toPrecision(figures))} ${at[1]}${unit}`;
}
/** "10k", "4k7", "4.7 uF", "2R2", "1meg" as a number, or null. `m` is milli and `M` mega, as the solver reads them. */
export function readValue(text: string): number | null {
  const s = text.replace(/\s+/g, '').replace(',', '.');
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+))(e[+-]?\d+)?(meg|[pnuµμmkKMGRr])?(\d*)/i.exec(s);
  if (!m) return null;
  const letter = m[3] ?? '';
  const by = /^meg$/i.test(letter) ? 1e6 : ({ p: 1e-12, n: 1e-9, u: 1e-6, U: 1e-6, µ: 1e-6, μ: 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9 } as Record<string, number>)[letter] ?? 1;
  const digits = m[4] && !m[1]!.includes('.') ? `${m[1]}.${m[4]}` : m[1]!;
  const v = Number(`${digits}${m[2] ?? ''}`) * by;
  // 0.1 + rounding: 4.7 × 1e-6 to the figures it was written with.
  return Number.isFinite(v) ? Number(v.toPrecision(12)) : null;
}
/** A setting of a part, or what it is without one. */
export function settingOf(p: Part, key: string): number | string | boolean {
  const s = kindOf(p.kind)?.settings.find((x) => x.key === key);
  const v = p[key];
  if (typeof s?.default === 'number') return typeof v === 'number' ? v : typeof v === 'string' ? readValue(v) ?? s.default : s.default;
  if (typeof s?.default === 'boolean') return typeof v === 'boolean' ? v : s.default;
  return typeof v === 'string' ? v : s?.default ?? '';
}
export const numberOf = (p: Part, key: string): number => Number(settingOf(p, key));
/** What is written under a part's name: its value, its color, what it is. */
export function valueWords(p: Part): string {
  const k = kindOf(p.kind)!;
  if (p.kind === 'led') { const c = String(settingOf(p, 'color')); return c[0]!.toUpperCase() + c.slice(1); }
  if (p.kind === 'signal') return `${inWords(numberOf(p, 'hz'), 'Hz')} ${settingOf(p, 'shape')}`;
  if (k.named || p.kind === 'label') return '';
  if (k.value) return k.value;
  const s = k.settings.find((x) => x.key === 'value' && x.label !== 'Logic voltage');
  return s ? inWords(numberOf(p, 'value'), s.unit) : '';
}

// ---- Where things are ----
/** A place on a part as it stands: mirrored left to right first, then turned clockwise. */
export function placed(p: Pick<Part, 'at' | 'turn' | 'flip'>, [x0, y]: Vec2): Vec2 {
  const x = p.flip ? -x0 : x0;
  const [a, b] = p.turn === 90 ? [-y, x] : p.turn === 180 ? [-x, -y] : p.turn === 270 ? [y, -x] : [x, y];
  // Never minus nothing.
  return [p.at[0] + a + 0, p.at[1] + b + 0];
}
/** A chip's pins: down the left side and up the right, as on the real thing; a connector's in one row. */
export function chipBox(p: Part): { pins: PinSpec[]; box: Vec2 } {
  const names = p.pins ?? [];
  const left = p.kind === 'connector' ? names.length : Math.ceil(names.length / 2);
  const long = Math.max(0, ...names.map((n) => n.length));
  const half = p.kind === 'connector' ? Math.max(1, Math.ceil(long * 0.28)) : Math.max(3, Math.ceil(long * 0.56 + 1));
  const right = names.length - left;
  const at = (i: number): Vec2 => (i < left ? [-half - 2, i * 2 - (left - 1)] : [half + 2, (right - 1 - (i - left)) * 2 - (left - 1)]);
  return { pins: names.map((id, i) => ({ id, at: at(i), loose: true })), box: [half, Math.max(1, left)] };
}
export const pinsOf = (p: Part): readonly PinSpec[] => (kindOf(p.kind)?.named ? chipBox(p).pins : kindOf(p.kind)?.pins ?? []);
export const pinAt = (p: Part, pin: PinSpec): Vec2 => placed(p, pin.at);
/** The body of a part, half its width and height before it is turned: what a wire should not run through. */
export function bodyOf(p: Part): Vec2 {
  const k = kindOf(p.kind)!;
  if (k.named) return chipBox(p).box;
  if (k.box) return k.box;
  if (k.quiet) return [0.4, 0.4];
  if (p.kind === 'supply' || p.kind === 'signal') return [1.4, 1.4];
  if (k.group === 'Logic' || p.kind === 'opamp') return [2, 2];
  return k.pins.length === 3 ? [1.3, 1.3] : [1.3, 0.7];
}
/** Which way a wire leaves a pin: out from the part's middle. */
export function outOf(p: Part, pin: PinSpec): Vec2 {
  const [x, y] = pin.at;
  if (kindOf(p.kind)?.quiet) return [0, 0];
  const [bx, by] = bodyOf(p);
  const out: Vec2 = Math.abs(x) > bx && !(Math.abs(y) > by && Math.abs(y) - by > Math.abs(x) - bx) ? [Math.sign(x), 0] : [0, Math.sign(y)];
  const [a, b] = placed({ at: [0, 0], turn: p.turn, flip: p.flip }, out);
  return [a, b];
}

export interface EndPlace { at: Vec2; out: Vec2; part?: Part; pin?: PinSpec }
/** Where a wire's end is, or null when there is no such pin or joint. */
export function endAt(c: Pick<Circuit, 'parts' | 'joints'>, end: string): EndPlace | null {
  const j = c.joints.find((x) => x.id === end);
  if (j) return { at: j.at, out: [0, 0] };
  const dot = end.indexOf('.');
  if (dot < 0) return null;
  const part = c.parts.find((p) => p.id === end.slice(0, dot));
  const pin = part && pinsOf(part).find((q) => q.id === end.slice(dot + 1));
  return part && pin ? { at: pinAt(part, pin), out: outOf(part, pin), part, pin } : null;
}
export const same = (a: Vec2, b: Vec2): boolean => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

export function freshId(taken: Iterable<string>, letter: string): string {
  return apartId(letter, 1, new Set(taken));
}
/** The box round everything, wires' corners too. */
export function boundsOf(c: Circuit, paths: ReadonlyMap<string, readonly Vec2[]> = new Map()): { min: Vec2; max: Vec2 } {
  const all: Vec2[] = [...c.joints.map((j) => j.at), ...[...paths.values()].flat()];
  for (const p of c.parts) {
    const [bx, by] = bodyOf(p);
    all.push(placed(p, [-bx, -by]), placed(p, [bx, by]), ...pinsOf(p).map((q) => pinAt(p, q)));
    // Room for what is written beside it.
    if (!kindOf(p.kind)?.quiet) all.push([p.at[0] + (p.turn % 180 ? 5 : 2), p.at[1] - (p.turn % 180 ? 0 : 2.5)]);
  }
  if (!all.length) return { min: [-10, -7], max: [10, 7] };
  return { min: [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1]))], max: [Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))] };
}
