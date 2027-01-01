import { eased, isAnimated, toFrame, valueAt, type Key, type Layer, type NumProp, type PropName, type Prop, type Stage } from './motion-format';

/**
 * Motion's moves in plain words: how a layer comes in, what it does while it is there, and how it goes out. A move is
 * nothing but keys in the file, so one is read back from the keys (`moveOf`) however they were made: by a picture in
 * the panel, by hand under All settings, by Mobius or by a Lottie file. Keys that make no move we know are left alone.
 */

export type Phase = 'in' | 'mid' | 'out';
export type Going = 'up' | 'down' | 'left' | 'right';
export type MoveKind = 'none' | 'fade' | 'slide' | 'pop' | 'spin' | 'grow' | 'drift' | 'beat' | 'sway' | 'turn';
export interface Move { kind: MoveKind; going?: Going; start: number; len: number; props: NumProp[] }

export const PHASES: readonly { id: Phase; name: string }[] = [{ id: 'in', name: 'Comes in' }, { id: 'mid', name: 'Moves' }, { id: 'out', name: 'Goes out' }];
export const MOVES: Record<Phase, readonly { kind: MoveKind; name: string }[]> = {
  in: [{ kind: 'none', name: 'No move' }, { kind: 'fade', name: 'Fade' }, { kind: 'slide', name: 'Slide' }, { kind: 'pop', name: 'Pop' }, { kind: 'spin', name: 'Spin' }, { kind: 'grow', name: 'Grow' }],
  mid: [{ kind: 'none', name: 'No move' }, { kind: 'drift', name: 'Drift' }, { kind: 'grow', name: 'Grow' }, { kind: 'beat', name: 'Beat' }, { kind: 'sway', name: 'Sway' }, { kind: 'turn', name: 'Turn' }],
  out: [{ kind: 'none', name: 'No move' }, { kind: 'fade', name: 'Fade' }, { kind: 'slide', name: 'Slide' }, { kind: 'pop', name: 'Pop' }, { kind: 'spin', name: 'Spin' }, { kind: 'grow', name: 'Shrink' }],
};
const GOING: readonly Going[] = ['up', 'down', 'left', 'right'];
export const GOINGS = GOING;
/** How long a new move takes, in seconds. */
const LONG: Record<Phase, number> = { in: 0.7, mid: 2, out: 0.5 };
const TINY = 0.05;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-4;
const keysOf = (l: Layer, p: NumProp): Key<number>[] => { const v = l.props[p]; return isAnimated(v) ? v : []; };

/** The keys that bring a property in: from its first to where it settles (a pop goes past, then comes back). */
function first(l: Layer, p: NumProp): Key<number>[] {
  const k = keysOf(l, p);
  if (k.length < 2 || near(k[0]!.v, k[1]!.v)) return [];
  // Past where it settles and back again, soon after, is one move.
  if (p === 'scale' && k[2] && k[0]!.v < TINY && k[1]!.v > k[2].v && k[2].v > TINY && k[2].t - k[1]!.t <= k[1]!.t - k[0]!.t) return k.slice(0, 3);
  return k.slice(0, 2);
}
function last(l: Layer, p: NumProp): Key<number>[] {
  const k = keysOf(l, p), n = k.length;
  if (n < 2 || near(k[n - 1]!.v, k[n - 2]!.v)) return [];
  if (p === 'scale' && n > 2 && k[n - 1]!.v < TINY && k[n - 2]!.v > k[n - 3]!.v && k[n - 3]!.v > TINY && k[n - 2]!.t - k[n - 3]!.t <= k[n - 1]!.t - k[n - 2]!.t) return k.slice(n - 3);
  return k.slice(n - 2);
}

const goingOf = (dx: number, dy: number): Going => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');

/** How a layer comes in, or goes out, as its keys say. */
function edge(l: Layer, phase: 'in' | 'out'): Move | null {
  const run = (p: NumProp) => (phase === 'in' ? first(l, p) : last(l, p));
  /** The far end of a run: where it is not there yet, or any more. */
  const away = (k: Key<number>[]) => k[phase === 'in' ? 0 : k.length - 1]!;
  const home = (k: Key<number>[]) => k[phase === 'in' ? k.length - 1 : 0]!;
  const gone = (p: NumProp) => { const k = run(p); return k.length > 0 && away(k).v < TINY && home(k).v > TINY; };
  const lead = (['opacity', 'scale'] as const).filter(gone);
  const span = (kind: MoveKind, props: NumProp[], going?: Going): Move => {
    const at = props.flatMap(run).map((k) => k.t), start = Math.min(...at);
    return { kind, start, len: r3(Math.max(...at) - start), props, ...(going && { going }) };
  };
  /** A property that goes at the same time as the lead one. */
  const along = (p: NumProp, to: NumProp) => { const a = run(p), b = run(to); return a.length > 0 && b.length > 0 && a[0]!.t < b[b.length - 1]!.t && a[a.length - 1]!.t > b[0]!.t; };
  if (lead.includes('scale')) {
    const more = lead.includes('opacity') && along('opacity', 'scale') ? ['opacity' as const] : [];
    if (along('rotation', 'scale')) return span('spin', ['scale', 'rotation', ...more]);
    return span(run('scale').length > 2 ? 'pop' : 'grow', ['scale', ...more]);
  }
  if (lead.includes('opacity')) {
    const places = (['x', 'y'] as const).filter((p) => along(p, 'opacity'));
    if (!places.length) return span('fade', ['opacity']);
    const d = (p: 'x' | 'y') => { const k = places.includes(p) ? run(p) : []; return k.length ? k[k.length - 1]!.v - k[0]!.v : 0; };
    return span('slide', [...places, 'opacity'], goingOf(d('x'), d('y')));
  }
  const sides = (['w', 'h'] as const).filter((p) => { const k = run(p); return k.length > 0 && away(k).v <= Math.max(1, home(k).v * TINY); });
  return sides.length ? span('grow', [...sides]) : null;
}

/** The keys left between coming in and going out. */
function between(l: Layer, p: NumProp, from: Move | null, to: Move | null): Key<number>[] {
  const k = keysOf(l, p);
  return k.filter((x) => (!from?.props.includes(p) || x.t >= from.start + from.len - 1e-6) && (!to?.props.includes(p) || x.t <= to.start + 1e-6));
}
function middle(l: Layer): Move | null {
  const from = edge(l, 'in'), to = edge(l, 'out');
  const run = (p: NumProp) => { const k = between(l, p, from, to); return k.some((x) => !near(x.v, k[0]!.v)) ? k : []; };
  const span = (kind: MoveKind, props: NumProp[], going?: Going): Move => { const at = props.flatMap(run).map((k) => k.t), start = Math.min(...at); return { kind, start, len: r3(Math.max(...at) - start), props, ...(going && { going }) }; };
  const back = (k: Key<number>[]) => near(k[0]!.v, k[k.length - 1]!.v);
  const x = run('x'), y = run('y'), scale = run('scale'), turn = run('rotation');
  if (x.length || y.length) return span('drift', [...(x.length ? ['x' as const] : []), ...(y.length ? ['y' as const] : [])], goingOf(x.length ? x[x.length - 1]!.v - x[0]!.v : 0, y.length ? y[y.length - 1]!.v - y[0]!.v : 0));
  if (turn.length) return span(back(turn) ? 'sway' : 'turn', ['rotation']);
  if (scale.length) return span(back(scale) ? 'beat' : 'grow', ['scale']);
  const sides = (['w', 'h'] as const).filter((p) => run(p).length);
  return sides.length ? span('grow', [...sides]) : null;
}

export const moveOf = (l: Layer, phase: Phase): Move | null => (phase === 'mid' ? middle(l) : edge(l, phase));

/** "Slides up", as the timeline says it. */
export function moveWords(phase: Phase, m: Move): string {
  if (phase === 'mid') return { drift: `Drifts ${m.going ?? ''}`.trim(), grow: 'Changes size', beat: 'Beats', sway: 'Sways', turn: 'Turns' }[m.kind as 'drift'] ?? 'Moves';
  const words = { fade: 'Fades', slide: 'Slides', pop: 'Pops', spin: 'Spins', grow: phase === 'in' ? 'Grows' : 'Shrinks' }[m.kind as 'fade'] ?? 'Moves';
  if (m.kind === 'grow') return words;
  return m.kind === 'slide' && phase === 'in' ? `Slides ${m.going}` : `${words} ${phase}`;
}

const put = (l: Layer, p: NumProp, keys: Key<number>[], still: number) => {
  l.props[p] = keys.length ? keys.sort((a, b) => a.t - b.t) : still;
};

/** Takes a move away: the layer is where the move left it (or began), and keys that are not the move's stay. */
export function clearMove(layer: Layer, phase: Phase): void {
  const m = moveOf(layer, phase);
  if (!m) return;
  const from = m.start, to = m.start + m.len;
  for (const p of m.props) {
    const k = keysOf(layer, p);
    // Where it rests: after coming in, before going out, and before a move while it is there.
    const rest = valueAt(layer.props[p], phase === 'in' ? to : from);
    const within = (x: Key<number>) => x.t >= from - 1e-6 && x.t <= to + 1e-6;
    const kept = k.filter((x) => !within(x));
    // A move after this one goes on from where this one left it; the ends it shares with another are kept.
    const before = kept.filter((x) => x.t < from), after = kept.filter((x) => x.t > to);
    const hold: Key<number>[] = [];
    const shift = phase === 'mid' ? rest - valueAt(layer.props[p], to) : 0;
    const later = after.map((x) => ({ ...x, v: shift && x.v > TINY ? r3(x.v + shift) : x.v }));
    if (before.length && !near(before[before.length - 1]!.v, rest)) { const e = k.find((x) => near(x.t, from)); if (e) { const c = { ...e }; delete c.ease; hold.push(c); } }
    if (later.length && !near(later[0]!.v, rest)) { const e = k.find((x) => near(x.t, to)); if (e) hold.push({ ...e, v: rest }); }
    put(layer, p, [...before, ...hold, ...later], rest);
  }
  if (phase === 'in' && m.kind === 'grow' && m.props.includes('w') && near(layer.in, m.start)) layer.in = 0;
}

/** Where a new move of this phase starts and how long it takes: in the room the others leave it. */
export function roomFor(stage: Stage, layer: Layer, phase: Phase): { start: number; len: number } {
  const mIn = edge(layer, 'in'), mOut = edge(layer, 'out');
  const a = mIn ? mIn.start + mIn.len : layer.in, b = mOut ? mOut.start : layer.out;
  const frame = 1 / stage.fps;
  if (phase === 'in') { const len = toFrame(stage, Math.max(frame, Math.min(LONG.in, b - layer.in))); return { start: toFrame(stage, layer.in), len }; }
  if (phase === 'out') { const len = toFrame(stage, Math.max(frame, Math.min(LONG.out, layer.out - a))); return { start: r3(Math.max(0, toFrame(stage, layer.out) - len)), len }; }
  return { start: toFrame(stage, a), len: toFrame(stage, Math.max(frame, b > a ? b - a : LONG.mid)) };
}

/** Gives a layer a move in this phase in place of the one it has, at the same time as that one. */
export function setMove(stage: Stage, layer: Layer, phase: Phase, kind: MoveKind, going: Going = 'up'): void {
  const was = moveOf(layer, phase);
  clearMove(layer, phase);
  if (kind === 'none') return;
  const { start, len } = was && was.len > 0 ? was : roomFor(stage, layer, phase);
  const end = r3(Math.min(stage.duration, start + len));
  const at = (u: number) => toFrame(stage, start + (end - start) * u);
  const rest = (p: NumProp) => valueAt(layer.props[p], phase === 'out' ? start : end);
  /** Keys at fractions of the move, in place of any in its time. */
  const key = (p: NumProp, list: [u: number, v: number, ease?: Key<number>['ease']][]) => {
    const kept = keysOf(layer, p).filter((k) => k.t < start - 1e-6 || k.t > end + 1e-6);
    put(layer, p, [...kept, ...list.map(([u, v, ease]): Key<number> => ({ t: at(u), v: r3(v), ...(ease && { ease }) }))], rest(p));
  };
  const far = Math.round(Math.min(stage.w, stage.h) * (phase === 'mid' ? 0.12 : 0.25));
  const d: [number, number] = { up: [0, -far], down: [0, far], left: [-far, 0], right: [far, 0] }[going] as [number, number];
  const comes = phase === 'in';
  /** A property from (or to) `away`, resting where it is. */
  const one = (p: NumProp, away: number) => { const r = rest(p); key(p, comes ? [[0, away, 'out'], [1, r]] : [[0, r, 'in'], [1, away]]); };
  const seen = () => one('opacity', 0);
  switch (kind) {
    case 'fade': seen(); break;
    case 'slide': { const p = d[0] ? 'x' : 'y', by = d[0] || d[1]; one(p, rest(p) + (comes ? -by : by)); seen(); break; }
    case 'pop': { const s = rest('scale') || 1; key('scale', comes ? [[0, 0, 'out'], [0.7, s * 1.12, 'inout'], [1, s]] : [[0, s, 'inout'], [0.3, s * 1.12, 'in'], [1, 0]]); break; }
    case 'spin': one('rotation', rest('rotation') + (comes ? -180 : 180)); one('scale', 0); break;
    case 'grow':
      if (phase === 'mid') { const s = rest('scale') || 1; key('scale', [[0, s, 'inout'], [1, s * 1.15]]); } else if (layer.kind === 'rect') { one('w', 1); if (comes) layer.in = Math.min(start, layer.out); } else one('scale', 0);
      break;
    case 'drift': { const p = d[0] ? 'x' : 'y', r = rest(p); key(p, [[0, r, 'inout'], [1, r + (d[0] || d[1])]]); break; }
    case 'beat': { const s = rest('scale') || 1, n = Math.max(1, Math.round(len)); key('scale', Array.from({ length: n * 2 + 1 }, (_, i): [number, number, 'inout'] => [i / (n * 2), i % 2 ? s * 1.08 : s, 'inout'])); break; }
    case 'sway': { const r = rest('rotation'), n = Math.max(1, Math.round(len / 2)); key('rotation', [[0, r, 'inout'], ...Array.from({ length: n * 2 }, (_, i): [number, number, 'inout'] => [(i + 0.5) / (n * 2), r + (i % 2 ? 4 : -4), 'inout']), [1, r]]); break; }
    case 'turn': { const r = rest('rotation'); key('rotation', [[0, r, 'inout'], [1, r + 360]]); break; }
  }
}

/** How far a pop goes past its size before it settles, as a share of it; null for a move that does not bounce. */
export function bounceOf(layer: Layer, phase: Phase): number | null {
  if (phase === 'mid' || edge(layer, phase)?.kind !== 'pop') return null;
  const k = phase === 'in' ? first(layer, 'scale') : last(layer, 'scale');
  return r3(k[1]!.v / (phase === 'in' ? k[2]!.v : k[0]!.v) - 1);
}
/** The least a pop goes past its size: with none it would be a Grow. */
export const LEAST_BOUNCE = 0.02;
export function setBounce(layer: Layer, phase: Phase, share: number): void {
  if (bounceOf(layer, phase) === null) return;
  const k = phase === 'in' ? first(layer, 'scale') : last(layer, 'scale'), rest = phase === 'in' ? k[2]!.v : k[0]!.v;
  put(layer, 'scale', keysOf(layer, 'scale').map((x) => (x === k[1] ? { ...x, v: r3(rest * (1 + Math.max(LEAST_BOUNCE, share))) } : x)), rest);
}

/** How far along a move is over its own time (0 to 1 of it): from 0 to 1 when it comes or goes on, past 1 where it bounces, and back down as it goes out. */
export function curveOf(layer: Layer, phase: Phase): ((u: number) => number) | null {
  const m = moveOf(layer, phase);
  if (!m || !m.props.length) return null;
  const p = m.props.find((x) => x !== 'opacity') ?? m.props[0]!, at = (u: number) => valueAt(layer.props[p], m.start + u * m.len), from = at(0), to = at(1);
  if (near(from, to)) { const line = lineOf(layer.props[p], p); return (u) => line(m.start + u * m.len); }
  return (u) => { const v = (at(u) - from) / (to - from); return phase === 'out' ? 1 - v : v; };
}

/** Moves a move in time: its keys spread over the new time as they were over the old. */
export function retime(stage: Stage, layer: Layer, phase: Phase, start: number, len: number): void {
  const m = moveOf(layer, phase);
  if (!m) return;
  const frame = 1 / stage.fps;
  const s = toFrame(stage, Math.max(0, Math.min(stage.duration - frame, start)));
  const n = Math.max(frame, Math.min(stage.duration - s, len));
  for (const p of m.props) {
    const mine = keysOf(layer, p).filter((k) => k.t >= m.start - 1e-6 && k.t <= m.start + m.len + 1e-6);
    // Other keys it would run over give way.
    const kept = keysOf(layer, p).filter((k) => !mine.includes(k) && (k.t < Math.min(s, m.start) - 1e-6 || k.t > Math.max(s + n, m.start + m.len) + 1e-6));
    put(layer, p, [...kept, ...mine.map((k) => ({ ...k, t: toFrame(stage, s + (m.len ? (k.t - m.start) / m.len : 0) * n) }))], 0);
  }
  if (phase === 'in' && m.props.includes('w') && near(layer.in, m.start)) layer.in = Math.min(s, layer.out);
}

/** How far a move may go in time without running over the others: [the earliest it starts, the latest it ends]. */
export function limitsOf(stage: Stage, layer: Layer, phase: Phase): [number, number] {
  const others = (['in', 'mid', 'out'] as const).filter((p) => p !== phase).map((p) => ({ p, m: moveOf(layer, p) }));
  const order = { in: 0, mid: 1, out: 2 };
  const before = others.filter((o) => o.m && order[o.p] < order[phase]).map((o) => o.m!.start + o.m!.len);
  const after = others.filter((o) => o.m && order[o.p] > order[phase]).map((o) => o.m!.start);
  return [Math.max(0, ...before), Math.min(stage.duration, ...after)];
}

/** What a property goes between, for its line: the least and most its keys hold, and which way is up. */
export function lineOf(p: Prop<number | string>, name: PropName): (t: number) => number {
  if (!isAnimated(p) || typeof p[0]?.v !== 'number') return () => 0.5;
  const all = (p as Key<number>[]).map((k) => k.v), lo = Math.min(...all), hi = Math.max(...all);
  if (near(lo, hi)) return () => 0.5;
  // Higher on the stage is higher on the line.
  return (t) => { const u = ((valueAt(p, t) as number) - lo) / (hi - lo); return name === 'y' ? 1 - u : u; };
}

/** How much of a layer is there at `t`, 0 to a little over 1: the one line its row shows. */
export function presence(l: Layer): (t: number) => number {
  const falls = (['opacity', 'scale', 'w', 'h'] as const).filter((p) => { const k = keysOf(l, p); const top = Math.max(...k.map((x) => x.v)); return k.some((x) => x.v <= Math.max(top * TINY, p === 'w' || p === 'h' ? 1 : 0)) && top > 0; });
  if (falls.length) {
    const rest = falls.map((p) => { const m = edge(l, 'in'), k = keysOf(l, p); return m?.props.includes(p) ? valueAt(l.props[p], m.start + m.len) : k.find((x) => x.v > TINY)?.v ?? 1; });
    return (t) => falls.reduce((v, p, i) => v * (valueAt(l.props[p], t) / (rest[i] || 1)), 1);
  }
  const moving = (Object.keys(l.props) as PropName[]).find((p) => isAnimated(l.props[p] as Prop<number | string>) && p !== 'fill');
  return moving ? lineOf(l.props[moving] as Prop<number | string>, moving) : () => 1;
}

/** An ease drawn from (0, 1) to (1, 0), as SVG path data `size` across. */
export function easePath(ease: Key<number>['ease'], size: number): string {
  if (ease === 'hold') return `M0 ${size}H${size * 0.55}V0H${size}`;
  return Array.from({ length: 17 }, (_, i) => `${i ? 'L' : 'M'}${r3((i / 16) * size)} ${r3(size - eased(ease, i / 16) * size)}`).join('');
}
