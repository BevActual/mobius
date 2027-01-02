/**
 * A person shaped by pulling at it: which of its sliders bring the spot that is held to where the hand is. Each slider
 * moves every spot its own way; the ones taken are those that do it with the least change to the rest of the person, so
 * the tip of a nose moves the nose, and the side of a hip the hips.
 */
export type Three = readonly [number, number, number];
/** What one slider does where the person is held: how far its most, and its least, moves the spot, in metres, and how much of the person goes with it. */
export interface Pull { key: string; on: 'build' | 'face' | 'express'; plus: Three; minus: Three | null; whole: number }

const dot = (a: Three, b: Three) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Solves the three equations `m` x = `b` (m symmetric, never flat). */
function three(m: number[][], b: Three): Three {
  const a = m.map((r, i) => [...r, b[i]!]);
  for (let i = 0; i < 3; i++) { let p = i; for (let j = i + 1; j < 3; j++) if (Math.abs(a[j]![i]!) > Math.abs(a[p]![i]!)) p = j; [a[i], a[p]] = [a[p]!, a[i]!]; for (let j = 0; j < 3; j++) if (j !== i) { const k = a[j]![i]! / (a[i]![i]! || 1e-12); for (let c = i; c < 4; c++) a[j]![c]! -= k * a[i]![c]!; } }
  return [0, 1, 2].map((i) => a[i]![3]! / (a[i]![i]! || 1e-12)) as unknown as Three;
}
/** The sliders after the spot has been pulled `by` metres, from where they were (`was`). A slider at its end goes no further, and the others take over what they can. */
export function pulled(pulls: readonly Pull[], was: Readonly<Record<string, number>>, by: Three): Record<string, number> {
  const x = pulls.map((p) => was[p.key] ?? 0), start = [...x], of = (p: Pull, v: number): Three => { const d = v >= 0 ? p.plus : p.minus ?? [0, 0, 0]; return [d[0] * Math.abs(v), d[1] * Math.abs(v), d[2] * Math.abs(v)]; };
  for (let round = 0; round < 8; round++) {
    const left = [...by] as [number, number, number];
    pulls.forEach((p, i) => { const a = of(p, x[i]!), b = of(p, start[i]!); for (let k = 0; k < 3; k++) left[k]! -= a[k]! - b[k]!; });
    if (Math.hypot(...left) < 1e-5) break;
    // Which way each can still go, and what a step of it does there.
    const ways = pulls.map((p, i): Three | null => {
      const up = p.plus, down = p.minus && ([-p.minus[0], -p.minus[1], -p.minus[2]] as const), v = x[i]!, d = v > 1e-6 ? up : v < -1e-6 ? down : dot(up, left) > 0 ? up : down && dot(down, left) < 0 ? down : null;
      if (!d) return null;
      return (dot(d, left) > 0 ? v >= 1 : v <= (p.minus ? -1 : 0)) ? null : d;
    });
    const m = [[1e-9, 0, 0], [0, 1e-9, 0], [0, 0, 1e-9]];
    ways.forEach((d, i) => { if (d) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) m[a]![b]! += (d[a]! * d[b]!) / pulls[i]!.whole; });
    // Where nothing goes a certain way, it is not forced to.
    const firm = (m[0]![0]! + m[1]![1]! + m[2]![2]!) * 0.06; for (let k = 0; k < 3; k++) m[k]![k]! += firm;
    const want = three(m, left);
    ways.forEach((d, i) => { if (!d) return; const before = x[i]!, step = dot(d, want) / pulls[i]!.whole; let v = Math.min(1, Math.max(pulls[i]!.minus ? -1 : 0, before + step)); if (before * v < 0) v = 0; x[i] = v; });
  }
  return Object.fromEntries(pulls.map((p, i) => [p.key, Math.abs(x[i]!) < 0.004 ? 0 : Math.round(x[i]! * 1000) / 1000]));
}
