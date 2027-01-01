/**
 * How likely chance alone is to give a result, for What stands out (sheets-standout.ts): the usual curves, and counting
 * by shuffling where there are too few rows for a curve to be right. No dependence on anything else.
 */

function logGamma(x: number): number {
  const c = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const y = x - 1, t = y + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (y + 0.5) * Math.log(t) - t + Math.log(c.reduce((a, k, i) => a + k / (y + i + 1), 0.99999999999980993));
}

/** The chance that a chi-square with `df` degrees of freedom is at least x. */
export function chiSquareTail(x: number, df: number): number {
  if (!(x > 0)) return 1;
  const a = df / 2, z = x / 2, front = Math.exp(-z + a * Math.log(z) - logGamma(a));
  if (z < a + 1) {
    let term = 1 / a, sum = term;
    for (let n = 1; n < 1000 && term > sum * 1e-15; n++) sum += term *= z / (a + n);
    return Math.max(0, 1 - sum * front);
  }
  let b = z + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 1000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = 1 / (an * d + b || 1e-300);
    c = b + an / c || 1e-300;
    h *= d * c;
    if (Math.abs(d * c - 1) < 1e-15) break;
  }
  return front * h;
}

/** The chance that a t with `df` degrees of freedom is at least this far from 0, either way. */
export function tTails(t: number, df: number): number {
  if (!Number.isFinite(t)) return 0;
  const x = df / (df + t * t), a = df / 2, b = 0.5;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  const part = (p: number, q: number, v: number) => {
    let c = 1, d = 1 / (1 - ((p + q) * v) / (p + 1) || 1e-300), h = d;
    for (let m = 1; m < 1000; m++) {
      const step = (k: number) => { d = 1 / (1 + k * d || 1e-300); c = 1 + k / c || 1e-300; h *= d * c; return d * c; };
      step((m * (q - m) * v) / ((p + 2 * m - 1) * (p + 2 * m)));
      if (Math.abs(step((-(p + m) * (p + q + m) * v) / ((p + 2 * m) * (p + 2 * m + 1))) - 1) < 1e-15) break;
    }
    return h / p;
  };
  return x < (a + 1) / (a + b + 2) ? front * part(a, b, x) : 1 - front * part(b, a, 1 - x);
}

/** Places from the smallest, 1 up; equal numbers share the place in their middle. */
export function ranks(numbers: readonly number[]): number[] {
  const order = numbers.map((_, i) => i).sort((a, b) => numbers[a]! - numbers[b]!);
  const out = new Array<number>(numbers.length);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j + 1 < order.length && numbers[order[j + 1]!] === numbers[order[i]!]) j++;
    for (let k = i; k <= j; k++) out[order[k]!] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

/** How closely two lists go along with each other in a straight line, -1 to 1; null when one never changes. */
export function together(x: readonly number[], y: readonly number[]): number | null {
  const n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let xx = 0, yy = 0, xy = 0;
  for (let i = 0; i < n; i++) { const a = x[i]! - mx, b = y[i]! - my; xx += a * a; yy += b * b; xy += a * b; }
  return xx > 0 && yy > 0 ? Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy))) : null;
}

/** The chance of two lists going along this closely (`r`, over n rows) when they have nothing to do with each other. */
export const togetherChance = (r: number, n: number, taken = 0) => (Math.abs(r) >= 1 ? 0 : tTails(r * Math.sqrt((n - 2 - taken) / (1 - r * r)), n - 2 - taken));

/** The chance of groups whose numbers lie this far apart (Kruskal and Wallis's test, on places), when all are alike. */
export function apartChance(numbers: readonly number[], group: readonly number[], groups: number): number {
  const n = numbers.length, place = ranks(numbers), sum = new Array<number>(groups).fill(0), many = new Array<number>(groups).fill(0);
  place.forEach((p, i) => { sum[group[i]!]! += p; many[group[i]!]!++; });
  const mean = (n + 1) / 2, spread = place.reduce((a, p) => a + (p - mean) ** 2, 0);
  if (!(spread > 0)) return 1;
  return chiSquareTail(((n - 1) * sum.reduce((a, s, i) => a + (many[i] ? many[i]! * (s / many[i]! - mean) ** 2 : 0), 0)) / spread, groups - 1);
}

/** Random numbers that come out the same each time, so that looking again can't change an answer. */
export function steady(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out;
}

const SHUFFLES = 4999;
/** Over this many rows the curve is as good as counting, and far quicker. */
const COUNTED = 600;
/**
 * The chance that x and y go along at least this closely, the same way, when they have nothing to do with each other:
 * counted, by shuffling one of them. Give places (`ranks`) for x and y, or 0 and 1 for two groups.
 */
export function sameWayChance(x: readonly number[], y: readonly number[], way: 1 | -1): number {
  const r = together(x, y);
  if (r === null) return 1;
  if (x.length > COUNTED) { const both = togetherChance(r, x.length); return r * way > 0 ? both / 2 : 1 - both / 2; }
  const sum = (b: readonly number[]) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i]! * b[i]!; return s * way; };
  const random = steady(x.length * 7919), seen = sum(y) - 1e-9, pool = [...y];
  let hits = 0;
  for (let k = 0; k < SHUFFLES; k++) {
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)), t = pool[i]!; pool[i] = pool[j]!; pool[j] = t; }
    if (sum(pool) >= seen) hits++;
  }
  return (hits + 1) / (SHUFFLES + 1);
}

/** The chance of `both` or more rows that are in A and in B, of n rows with `a` in A and `b` in B (Fisher's exact test). */
export function overlapChance(both: number, a: number, b: number, n: number): number {
  const choose = (p: number, q: number) => logGamma(p + 1) - logGamma(q + 1) - logGamma(p - q + 1);
  let sum = 0;
  for (let k = Math.max(both, a + b - n, 0); k <= Math.min(a, b); k++) sum += Math.exp(choose(a, k) + choose(n - a, b - k) - choose(n, b));
  return Math.min(1, sum);
}
