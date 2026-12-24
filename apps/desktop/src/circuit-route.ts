/**
 * Where wires run, and changing what they join (docs/design/circuits.md). A wire is only its two ends; its corners are
 * worked out here each time, square and clear of parts, unless the person put corners in it.
 */
import { bodyOf, endAt, freshId, kindOf, pinAt, pinsOf, placed, same, type Circuit, type EndPlace, type Part, type Vec2, type Wire } from './circuit-format';

type Box = { min: Vec2; max: Vec2 };
const boxOf = (p: Part): Box => { const [x, y] = bodyOf(p), a = placed(p, [-x, -y]), b = placed(p, [x, y]); return { min: [Math.min(a[0], b[0]), Math.min(a[1], b[1])], max: [Math.max(a[0], b[0]), Math.max(a[1], b[1])] }; };
const clean = (path: Vec2[]): Vec2[] => {
  const out: Vec2[] = [];
  for (const p of path) {
    if (out.length && same(out.at(-1)!, p)) continue;
    const [a, b] = [out.at(-2), out.at(-1)];
    if (a && b && ((a[0] === b[0] && b[0] === p[0] && (b[1] - a[1]) * (p[1] - b[1]) > 0) || (a[1] === b[1] && b[1] === p[1] && (b[0] - a[0]) * (p[0] - b[0]) > 0))) out.pop();
    out.push(p);
  }
  return out;
};
/** How far `p` is from the piece of line a to b. */
export function fromLine(p: Vec2, a: Vec2, b: Vec2): { d: number; at: Vec2 } {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  const at: Vec2 = [a[0] + dx * t, a[1] + dy * t];
  return { d: Math.hypot(p[0] - at[0], p[1] - at[1]), at };
}
const crosses = (a: Vec2, b: Vec2, box: Box): boolean => Math.max(a[0], b[0]) > box.min[0] + 0.01 && Math.min(a[0], b[0]) < box.max[0] - 0.01 && Math.max(a[1], b[1]) > box.min[1] + 0.01 && Math.min(a[1], b[1]) < box.max[1] - 0.01;
/** How much of two square pieces of line lies on one another. */
const over = (a: Vec2, b: Vec2, c: Vec2, d: Vec2): number => {
  const shared = (k: 0 | 1) => Math.max(0, Math.min(Math.max(a[k], b[k]), Math.max(c[k], d[k])) - Math.max(Math.min(a[k], b[k]), Math.min(c[k], d[k])));
  if (a[0] === b[0] && c[0] === d[0] && a[0] === c[0]) return shared(1);
  return a[1] === b[1] && c[1] === d[1] && a[1] === c[1] ? shared(0) : 0;
};

interface Around { bodies: Box[]; pins: Vec2[]; lines: (readonly [Vec2, Vec2])[] }
/** What a way for a wire costs: its length and corners, and much more where it runs through a part, over a pin that is not its own, along another wire, or the wrong way out of a pin. */
function cost(path: readonly Vec2[], a: EndPlace, b: EndPlace, around: Around): number {
  let c = 0;
  for (let i = 1; i < path.length; i++) {
    const p = path[i - 1]!, q = path[i]!;
    c += Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + 1.5;
    for (const box of around.bodies) if (crosses(p, q, box)) c += 60;
    for (const pin of around.pins) if (!same(pin, a.at) && !same(pin, b.at) && fromLine(pin, p, q).d < 0.1) c += 40;
    for (const [m, n] of around.lines) { const o = over(p, q, m, n); if (o > 0) c += 15 + 3 * o; }
  }
  const way = (p: Vec2, q: Vec2): Vec2 => [Math.sign(q[0] - p[0]), Math.sign(q[1] - p[1])];
  const leaves = (end: EndPlace, w: Vec2) => (end.out[0] === 0 && end.out[1] === 0 ? 0 : w[0] === end.out[0] && w[1] === end.out[1] ? 0 : w[0] === -end.out[0] && w[1] === -end.out[1] ? 50 : 4);
  if (path.length > 1) c += leaves(a, way(path[0]!, path[1]!)) + leaves(b, way(path.at(-1)!, path.at(-2)!));
  return c;
}
export function routeBetween(a: EndPlace, b: EndPlace, around: Around): Vec2[] {
  const [p, q] = [a.at, b.at];
  let best: Vec2[] = [p, q], least = Infinity;
  const attempt = (path: Vec2[]) => { const w = clean(path); const c = cost(w, a, b, around); if (c < least - 1e-9) { best = w; least = c; } };
  if (p[0] === q[0] || p[1] === q[1]) attempt([p, q]);
  attempt([p, [q[0], p[1]], q]);
  attempt([p, [p[0], q[1]], q]);
  // Round by a line across, wherever there is room: between the two and a little outside.
  if (least > Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + 4) {
    const range = (k: 0 | 1) => { const [lo, hi] = [Math.floor(Math.min(p[k], q[k])) - 6, Math.ceil(Math.max(p[k], q[k])) + 6]; const step = Math.max(1, Math.round((hi - lo) / 60)); return Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => lo + i * step); };
    const xs = range(0), ys = range(1);
    for (const x of xs) attempt([p, [x, p[1]], [x, q[1]], q]);
    for (const y of ys) attempt([p, [p[0], y], [q[0], y], q]);
    if (least > 40) {
      const stub = (e: EndPlace): Vec2 => [e.at[0] + e.out[0], e.at[1] + e.out[1]];
      const [s, t] = [stub(a), stub(b)];
      for (const x of xs) for (const y of [Math.min(p[1], q[1]) - 5, Math.min(p[1], q[1]) - 3, Math.max(p[1], q[1]) + 3, Math.max(p[1], q[1]) + 5]) attempt([p, s, [x, s[1]], [x, y], [t[0], y], t, q]);
      for (const y of ys) attempt([p, s, [s[0], y], [t[0], y], t, q]);
      for (const x of xs) attempt([p, s, [x, s[1]], [x, t[1]], t, q]);
    }
  }
  return best;
}
/** Through the corners the person put in it, made square where two of them are not in line. */
function through(a: EndPlace, via: readonly Vec2[], b: EndPlace): Vec2[] {
  const stops = [a.at, ...via, b.at];
  const path: Vec2[] = [stops[0]!];
  for (let i = 1; i < stops.length; i++) {
    const p = path.at(-1)!, q = stops[i]!;
    if (p[0] !== q[0] && p[1] !== q[1]) {
      const out = i === 1 ? a.out : [0, 0], last = path.at(-2);
      // On along the way it was going, then across.
      const flat = out[0] !== 0 ? true : out[1] !== 0 ? false : last ? last[1] === p[1] : i === stops.length - 1 ? b.out[0] === 0 : true;
      path.push(flat ? [q[0], p[1]] : [p[0], q[1]]);
    }
    path.push(q);
  }
  return clean(path);
}

/** What the wires must keep clear of. */
const aroundOf = (c: Circuit): Around => ({ bodies: c.parts.filter((p) => !kindOf(p.kind)?.quiet).map(boxOf), pins: c.parts.flatMap((p) => pinsOf(p).map((q) => pinAt(p, q))).concat(c.joints.map((j) => j.at)), lines: [] });
const segments = (path: readonly Vec2[]) => path.slice(1).map((q, i) => [path[i]!, q] as const);
/** The way of every wire, by its id: the short ones first, each later one keeping off those before. */
export function routes(c: Circuit): Map<string, Vec2[]> {
  const around = aroundOf(c);
  const out = new Map<string, Vec2[]>();
  const todo: { w: Wire; a: EndPlace; b: EndPlace; l: number }[] = [];
  for (const w of c.wires) {
    const a = endAt(c, w.from), b = endAt(c, w.to);
    if (!a || !b) continue;
    if (w.via) { const path = through(a, w.via, b); out.set(w.id, path); around.lines.push(...segments(path)); } else todo.push({ w, a, b, l: Math.abs(a.at[0] - b.at[0]) + Math.abs(a.at[1] - b.at[1]) });
  }
  for (const { w, a, b } of todo.sort((m, n) => m.l - n.l)) { const path = routeBetween(a, b, around); out.set(w.id, path); around.lines.push(...segments(path)); }
  return out;
}
/** Where a dot goes: three or more ends meeting at a joint, or two wires on one pin. */
export function dots(c: Circuit): { at: Vec2; end: string }[] {
  const n = new Map<string, number>();
  for (const w of c.wires) for (const e of [w.from, w.to]) n.set(e, (n.get(e) ?? 0) + 1);
  return [...n].filter(([e, k]) => k >= (c.joints.some((j) => j.id === e) ? 3 : 2)).flatMap(([end]) => { const at = endAt(c, end)?.at; return at ? [{ at, end }] : []; });
}

// ---- Changing it. Each takes a copy that may be changed. ----
export const partIds = (c: Circuit) => c.parts.map((p) => p.id);
export function addWire(c: Circuit, from: string, to: string, via?: readonly Vec2[]): Wire | null {
  if (from === to || c.wires.some((w) => (w.from === from && w.to === to) || (w.from === to && w.to === from))) return null;
  const w: Wire = { id: freshId(c.wires.map((x) => x.id), 'w'), from, to, ...(via?.length ? { via: via.map((v) => [...v] as Vec2) } : {}) };
  c.wires.push(w);
  return w;
}
/** Cut a wire at `at` and put a joint there; answers the joint. Its corners stay on the side they were. */
export function joinOnto(c: Circuit, wireId: string, at: Vec2, path: readonly Vec2[]): string {
  const i = c.wires.findIndex((w) => w.id === wireId);
  const w = c.wires[i]!;
  for (const end of [w.from, w.to]) if (same(endAt(c, end)!.at, at)) return end;
  const id = freshId(c.joints.map((j) => j.id), 'j');
  c.joints.push({ id, at: [...at] });
  let cut = 0, near = Infinity;
  segments(path).forEach(([a, b], k) => { const { d } = fromLine(at, a, b); if (d < near - 1e-9) { near = d; cut = k; } });
  const corners = w.via ? path.slice(1, -1) : [];
  const before = corners.slice(0, cut), after = corners.slice(cut).filter((v) => !same(v, at));
  const half = (from: string, to: string, via: readonly Vec2[], wire: string): Wire => ({ id: wire, from, to, ...(via.length ? { via: via.map((v) => [...v] as Vec2) } : {}) });
  c.wires.splice(i, 1, half(w.from, id, before.filter((v) => !same(v, at)), w.id));
  c.wires.push(half(id, w.to, after, freshId(c.wires.map((x) => x.id).concat(w.id), 'w')));
  return id;
}
/** Joints that join nothing any more go: one in the middle of a wire makes it one wire again, one with nothing on it is taken away. Loose ends stay. */
export function tidy(c: Circuit): void {
  for (let more = true; more;) {
    more = false;
    c.wires = c.wires.filter((w) => w.from !== w.to);
    for (const j of c.joints) {
      const on = c.wires.filter((w) => w.from === j.id || w.to === j.id);
      if (on.length === 0) { c.joints = c.joints.filter((x) => x !== j); more = true; break; }
      if (on.length !== 2) continue;
      const [a, b] = on as [Wire, Wire];
      const far = (w: Wire) => (w.from === j.id ? w.to : w.from);
      const [from, to] = [far(a), far(b)];
      const way = (w: Wire, out: boolean) => { const v = w.via ?? []; return (w.to === j.id) === out ? v : [...v].reverse(); };
      const pa = endAt(c, from)?.at, pb = endAt(c, to)?.at;
      // Kept where it was a corner the person drew; a straight run needs none.
      const via = a.via || b.via ? [...way(a, true), j.at, ...way(b, false)] : [];
      c.wires = c.wires.filter((w) => w !== b && w !== a);
      c.joints = c.joints.filter((x) => x !== j);
      if (from !== to && pa && pb) addWire(c, from, to, via);
      more = true;
      break;
    }
  }
}
export function remove(c: Circuit, ids: ReadonlySet<string>): void {
  c.parts = c.parts.filter((p) => !ids.has(p.id));
  c.wires = c.wires.filter((w) => !ids.has(w.id) && endAt(c, w.from) && endAt(c, w.to));
  tidy(c);
}
/** Another name for a part: its wires go with it. False when the name cannot be had. */
export function rename(c: Circuit, was: string, now: string): boolean {
  if (!/^[^\s.]{1,12}$/.test(now) || c.parts.some((p) => p.id === now) || c.joints.some((j) => j.id === now)) return false;
  c.parts.find((p) => p.id === was)!.id = now;
  for (const w of c.wires) for (const k of ['from', 'to'] as const) if (w[k].startsWith(`${was}.`)) w[k] = `${now}${w[k].slice(was.length)}`;
  // Its place on the board goes by its name too, and so does copper that is known by one of its pins.
  const board = c.rest.board as { parts?: { id?: string }[]; tracks?: { net?: string }[]; vias?: { net?: string }[] } | undefined;
  for (const p of board?.parts ?? []) if (p.id === was) p.id = now;
  for (const x of [...(board?.tracks ?? []), ...(board?.vias ?? [])]) if (x.net?.startsWith(`${was}.`)) x.net = `${now}${x.net.slice(was.length)}`;
  return true;
}
/** Move parts by whole squares. Corners go along where both ends do; else the wire finds its way afresh. */
export function moveParts(c: Circuit, ids: ReadonlySet<string>, [dx, dy]: Vec2): void {
  if (!dx && !dy) return;
  const goes = (end: string) => ids.has(end.slice(0, Math.max(0, end.indexOf('.'))));
  // A joint goes along when everything on it does.
  const joints = new Set<string>();
  for (let more = true; more;) {
    more = false;
    for (const j of c.joints) {
      if (joints.has(j.id)) continue;
      const on = c.wires.filter((w) => w.from === j.id || w.to === j.id).map((w) => (w.from === j.id ? w.to : w.from));
      if (on.length && on.every((e) => goes(e) || joints.has(e))) { joints.add(j.id); more = true; }
    }
  }
  for (const p of c.parts) if (ids.has(p.id)) p.at = [p.at[0] + dx, p.at[1] + dy];
  for (const j of c.joints) if (joints.has(j.id)) j.at = [j.at[0] + dx, j.at[1] + dy];
  for (const w of c.wires) {
    if (!w.via) continue;
    const [a, b] = [w.from, w.to].map((e) => goes(e) || joints.has(e));
    if (a && b) w.via = w.via.map(([x, y]) => [x + dx, y + dy]); else if (a || b) delete w.via;
  }
}
/**
 * What a part joins where it is put down: a pin on another's pin or on a wire is joined to it, and a part laid along a
 * wire goes into it, in line.
 */
export function touch(c: Circuit, ids: ReadonlySet<string>): void {
  for (const id of ids) {
    const p = c.parts.find((x) => x.id === id);
    if (!p) continue;
    const pins = pinsOf(p).map((q) => ({ end: `${p.id}.${q.id}`, at: pinAt(p, q) }));
    const free = () => pins.every(({ end }) => !c.wires.some((w) => w.from === end || w.to === end));
    if (pins.length === 2 && free()) {
      const way = routes({ ...c, parts: c.parts.filter((x) => x !== p) });
      const w = c.wires.find((x) => segments(way.get(x.id) ?? []).some(([a, b]) => pins.every((q) => fromLine(q.at, a, b).d < 0.01)));
      if (w) {
        const from = endAt(c, w.from)!.at, path = way.get(w.id)!;
        const along = (at: Vec2) => { let l = 0; for (const [a, b] of segments(path)) { const f = fromLine(at, a, b); if (f.d < 0.01) return l + Math.hypot(f.at[0] - a[0], f.at[1] - a[1]); l += Math.hypot(b[0] - a[0], b[1] - a[1]); } return l; };
        const [first, last] = along(pins[0]!.at) <= along(pins[1]!.at) ? [pins[0]!, pins[1]!] : [pins[1]!, pins[0]!];
        c.wires = c.wires.filter((x) => x !== w);
        if (!same(from, first.at) || w.from !== first.end) addWire(c, w.from, first.end);
        addWire(c, last.end, w.to);
        continue;
      }
    }
    for (const { end, at } of pins) {
      const other = c.parts.flatMap((o) => (o === p ? [] : pinsOf(o).filter((q) => same(pinAt(o, q), at)).map((q) => `${o.id}.${q.id}`)))[0] ?? c.joints.find((j) => same(j.at, at))?.id;
      if (other) { if (!joined(c, end, other)) addWire(c, end, other); continue; }
      // The wires as they ran before it was there: they would step round it now.
      const way = routes({ ...c, parts: c.parts.filter((x) => x !== p) });
      const w = c.wires.find((x) => x.from !== end && x.to !== end && segments(way.get(x.id) ?? []).some(([a, b]) => fromLine(at, a, b).d < 0.01));
      if (w && !joined(c, end, w.from)) addWire(c, end, joinOnto(c, w.id, at, way.get(w.id)!));
    }
  }
}
/** Whether two ends are on one net by the wires alone. */
export function joined(c: Circuit, a: string, b: string): boolean {
  const seen = new Set([a]), todo = [a];
  while (todo.length) { const e = todo.pop()!; if (e === b) return true; for (const w of c.wires) { const o = w.from === e ? w.to : w.to === e ? w.from : null; if (o && !seen.has(o)) { seen.add(o); todo.push(o); } } }
  return false;
}
