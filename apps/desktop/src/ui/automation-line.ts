// An automation line as numbers: its value along the beats, a stretch of it changed, ready shapes, drawing and fewer
// points (Ableton Live 12 manual, 25.5 "Editing Envelopes"). No drawing here: AutomationLane shows it, Music records
// into it, and the engine bends a segment the same way (mobius-audio, song.rs `bend`).

/** A point of a line. `curve` (-1 to 1) bends the segment after it: toward 1 it moves early, toward -1 late. */
export interface LinePoint { beat: number; value: number; curve?: number }

const EPS = 1e-6;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const roundBeat = (b: number) => Math.round(b * 1e4) / 1e4;

/** How far along a segment bent by `curve` its value is, `t` (0 to 1) of the way. */
export function bend(t: number, curve = 0): number {
  const c = clamp(curve, -1, 1);
  const at = clamp(t, 0, 1);
  return Math.abs(c) < 1e-9 ? at : at ** (4 ** -c);
}

const along = (a: LinePoint, b: LinePoint, beat: number) => (b.beat - a.beat < EPS ? b.value : a.value + bend((beat - a.beat) / (b.beat - a.beat), a.curve) * (b.value - a.value));

/** The line's value at a beat: flat before the first point and after the last, along each segment's bend between. */
export function lineAt(points: readonly LinePoint[], beat: number, empty = 0): number {
  if (!points.length) return empty;
  if (beat <= points[0]!.beat) return points[0]!.value;
  for (let i = 1; i < points.length; i++) if (beat <= points[i]!.beat) return along(points[i - 1]!, points[i]!, beat);
  return points[points.length - 1]!.value;
}

/** Its value just after a beat, where it jumps there (several points on one beat). */
function lineAfter(points: readonly LinePoint[], beat: number, empty: number): number {
  let last = -1;
  points.forEach((p, i) => { if (p.beat <= beat + EPS) last = i; });
  if (last >= 0 && Math.abs(points[last]!.beat - beat) <= EPS) return points[last]!.value;
  return lineAt(points, beat, empty);
}

/** The part of a bent segment between two of its beats, as points that follow it (a power curve cut in two isn't one). */
function piece(a: LinePoint, b: LinePoint, from: number, to: number): LinePoint[] {
  if (to - from < EPS) return [];
  if (!a.curve) return [{ beat: from, value: along(a, b, from) }, { beat: to, value: along(a, b, to) }];
  const n = 8;
  return simplify(Array.from({ length: n + 1 }, (_, i) => { const beat = roundBeat(from + ((to - from) * i) / n); return { beat, value: along(a, b, beat) }; }), 0.004 * Math.abs(b.value - a.value) || EPS);
}

/**
 * Puts `inner` in place of the line between two beats. The line outside them keeps its shape: it runs to where it was
 * at `from` and goes on from where it was at `to`, jumping on that beat if the new stretch starts or ends elsewhere.
 */
export function replaceStretch(points: readonly LinePoint[], from: number, to: number, inner: readonly LinePoint[], empty = 0): LinePoint[] {
  const out: LinePoint[] = [];
  const before = points.filter((p) => p.beat < from - EPS), after = points.filter((p) => p.beat > to + EPS);
  if (points.length) {
    const next = points[before.length];
    out.push(...before);
    const last = before[before.length - 1];
    if (last && next && next.beat - from > EPS) { out.pop(); out.push(...piece(last, next, last.beat, from)); } else out.push({ beat: from, value: lineAt(points, from, empty) });
  }
  out.push(...inner);
  if (points.length) {
    const first = after[0];
    const prev = points[points.length - after.length - 1];
    if (first && prev && to - prev.beat > EPS) { const rest = piece(prev, first, to, first.beat); rest.pop(); out.push(...rest, ...after); }
    else {
      const on = prev && Math.abs(prev.beat - to) <= EPS ? prev : null;
      out.push({ beat: to, value: lineAfter(points, to, empty), ...(on?.curve ? { curve: on.curve } : {}) }, ...after);
    }
  }
  return tidy(out);
}

/** Drops points that change nothing: a repeat of the one before it, the middle of three on one beat, or of three level. */
export function tidy(points: readonly LinePoint[]): LinePoint[] {
  const out: LinePoint[] = [];
  const same = (a: number, b: number) => Math.abs(a - b) < EPS;
  for (const p of points) {
    const q = { ...p, beat: roundBeat(p.beat) };
    const last = out[out.length - 1], one = out[out.length - 2];
    if (last && same(last.beat, q.beat) && same(last.value, q.value)) { out[out.length - 1] = q; continue; }
    if (last && one && ((same(one.beat, last.beat) && same(last.beat, q.beat)) || (same(one.value, last.value) && same(last.value, q.value)))) out.pop();
    out.push(q);
  }
  return out;
}

const CURVES = Array.from({ length: 19 }, (_, i) => Math.round((i - 9) * 10) / 100);

/**
 * The same line with fewer points (25.5.4 "Simplifying Envelopes"): never further than `within` from where it was, with
 * straight segments where they do and bent ones where one follows several points.
 */
export function simplify(points: readonly LinePoint[], within: number): LinePoint[] {
  if (points.length < 3) return points.map((p) => ({ ...p }));
  // A bent segment is followed along its way, not only at its ends.
  const all: LinePoint[] = [];
  points.forEach((p, i) => {
    all.push({ beat: p.beat, value: p.value });
    const next = points[i + 1];
    if (next && p.curve && next.beat - p.beat > EPS) for (let k = 1; k < 8; k++) { const beat = p.beat + ((next.beat - p.beat) * k) / 8; all.push({ beat, value: along(p, next, beat) }); }
  });
  const out: LinePoint[] = [];
  const fit = (i: number, j: number) => {
    const a = all[i]!, b = all[j]!;
    const off = (curve: number) => { let worst = 0, at = i; for (let k = i + 1; k < j; k++) { const d = Math.abs(along({ ...a, curve }, b, all[k]!.beat) - all[k]!.value); if (d > worst) { worst = d; at = k; } } return { worst, at }; };
    const straight = off(0);
    if (straight.worst <= within) { out.push({ ...a }); return; }
    if (b.beat - a.beat > EPS && Math.abs(b.value - a.value) > within) {
      let best = { worst: Infinity, curve: 0 };
      for (const curve of CURVES) { const { worst } = off(curve); if (worst < best.worst) best = { worst, curve }; }
      if (best.worst <= within) { out.push({ ...a, curve: best.curve }); return; }
    }
    fit(i, straight.at);
    fit(straight.at, j);
  };
  fit(0, all.length - 1);
  out.push({ ...all[all.length - 1]! });
  return tidy(out);
}

/** The ready shapes (25.5.5 "Inserting Automation Shapes"), values 0 to 1. The first ones join the line around them. */
export const LINE_SHAPES = ['rise', 'open', 'fall', 'out', 'swell', 'sine', 'triangle', 'saw', 'saw-down', 'square'] as const;
export type LineShape = (typeof LINE_SHAPES)[number];
export const LINE_SHAPE_NAMES: Record<LineShape, string> = { rise: 'Rise', open: 'Open up', fall: 'Fall', out: 'Drop out', swell: 'Swell', sine: 'Wobble', triangle: 'Triangle', saw: 'Climb', 'saw-down': 'Drop', square: 'On and off' };

/** A shape over a stretch, `rounds` times for the ones that go round. `before` is the line's value where it starts, `after` where it ends. */
export function shapePoints(shape: LineShape, from: number, to: number, before: number, after: number, rounds = 1): LinePoint[] {
  const P = (t: number, value: number, curve?: number): LinePoint => ({ beat: roundBeat(from + (to - from) * t), value, ...(curve ? { curve } : {}) });
  switch (shape) {
    case 'rise': return [P(0, before, -0.5), P(1, 1)];
    case 'open': return [P(0, before), P(1, 1)];
    case 'fall': return [P(0, before, -0.5), P(1, 0)];
    case 'out': return [P(0, before), P(0.5, before), P(0.5, 0), P(1, 0)];
    case 'swell': return [P(0, before, -0.4), P(0.5, 1, 0.4), P(1, after)];
    default: {
      const n = Math.max(1, Math.round(rounds));
      const out: LinePoint[] = [];
      for (let i = 0; i < n; i++) {
        const R = (t: number, value: number, curve?: number) => out.push(P((i + t) / n, value, curve));
        // Twelve straight steps a round follow a sine to within two hundredths; one bent segment a quarter doesn't.
        if (shape === 'sine') { for (let k = 0; k < 12; k++) R(k / 12, Math.round((0.5 + 0.5 * Math.sin((k / 6) * Math.PI)) * 1000) / 1000); if (i === n - 1) R(1, 0.5); }
        else if (shape === 'triangle') { R(0, 0); R(0.5, 1); if (i === n - 1) R(1, 0); }
        else if (shape === 'saw') { R(0, 0); R(1, 1); }
        else if (shape === 'saw-down') { R(0, 1); R(1, 0); }
        else { R(0, 1); R(0.5, 1); R(0.5, 0); R(1, 0); }
      }
      return out;
    }
  }
}

/** The line between two beats, counted from beat 0, to paste elsewhere (25.5.6). */
export function takeStretch(points: readonly LinePoint[], from: number, to: number, empty = 0): LinePoint[] {
  const out: LinePoint[] = [{ beat: from, value: lineAfter(points, from, empty) }];
  points.forEach((a, i) => {
    const b = points[i + 1];
    if (!b) return;
    const lo = Math.max(a.beat, from), hi = Math.min(b.beat, to);
    if (hi - lo > EPS) out.push(...(hi - lo > b.beat - a.beat - EPS ? [a, { beat: b.beat, value: b.value }] : piece(a, b, lo, hi)));
    else if (b.beat - a.beat < EPS && b.beat > from + EPS && b.beat <= to + EPS) out.push({ beat: b.beat, value: b.value });
  });
  out.push({ beat: to, value: lineAt(points, to, empty) });
  return tidy(tidy(out).map((p) => ({ ...p, beat: p.beat - from })));
}

/** Draws one step of the grid at a value (25.5.1 "Draw Mode"). */
export function drawStep(points: readonly LinePoint[], beat: number, grid: number, value: number, beats: number, empty = 0): LinePoint[] {
  const from = roundBeat(Math.floor(beat / grid + EPS) * grid), to = roundBeat(Math.min(beats, from + grid));
  if (to - from < EPS) return [...points];
  return replaceStretch(points, from, to, [{ beat: from, value }, { beat: to, value }], empty);
}
