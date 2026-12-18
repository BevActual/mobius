/**
 * Spaced repetition by FSRS-5, the Free Spaced Repetition Scheduler (open-spaced-repetition; the scheduler Anki now
 * uses). This is Mobius's own code, written from the published formulas, with the published default weights. A card's
 * memory is two numbers: stability S (days until recall falls to 90%) and difficulty D (1 easy to 10 hard).
 *
 *   recall after t days:   R(t, S) = (1 + F·t/S)^C,  C = −0.5, F = 19/81   (so R(S, S) = 0.9)
 *   interval for recall r: I(r, S) = S/F · (r^(1/C) − 1)
 *   first review:          S₀(G) = w[G−1],  D₀(G) = w4 − e^(w5·(G−1)) + 1
 *   difficulty after G:    D′ = D + (−w6·(G−3))·(10−D)/9, then pulled back toward D₀(4) by w7
 *   remembered (G ≥ 2):    S′ = S·(e^w8 · (11−D) · S^−w9 · (e^(w10·(1−R)) − 1) · hard/easy factor + 1)
 *   forgotten (G = 1):     S′ = min(S, w11 · D^−w12 · ((S+1)^w13 − 1) · e^(w14·(1−R)))
 *   same day (t < 1 day):  S′ = S · e^(w17·(G − 3 + w18))
 */
export type Rating = 1 | 2 | 3 | 4;
export const RATING_WORDS: Record<Rating, string> = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' };

/** FSRS-5's default weights. */
export const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621] as const;
const DECAY = -0.5;
const FACTOR = 19 / 81;
const DAY = 86_400_000;
/** How sure a card should still be when it comes back. */
export const RETENTION = 0.9;
/** A card forgotten comes back this soon, the same session. */
export const AGAIN_MINUTES = 10;
/** The longest a card waits, in days. */
export const MAX_DAYS = 36_500;

export interface Memory { stability: number; difficulty: number; /** When it was last reviewed (ms). */ last: number; /** When it is due next (ms). */ due: number; reps: number; lapses: number }

const clampD = (d: number) => Math.min(10, Math.max(1, d));
export const recall = (days: number, stability: number): number => Math.pow(1 + (FACTOR * Math.max(0, days)) / stability, DECAY);
export const intervalDays = (stability: number, r = RETENTION): number => Math.min(MAX_DAYS, Math.max(1, Math.round((stability / FACTOR) * (Math.pow(r, 1 / DECAY) - 1))));
const initD = (g: Rating) => clampD(W[4] - Math.exp(W[5] * (g - 1)) + 1);

function nextD(d: number, g: Rating): number {
  const moved = d + (-W[6] * (g - 3)) * (10 - d) / 9;
  return clampD(W[7] * initD(4) + (1 - W[7]) * moved);
}
function remembered(s: number, d: number, r: number, g: Rating): number {
  const hard = g === 2 ? W[15] : 1;
  const easy = g === 4 ? W[16] : 1;
  return s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy + 1);
}
function forgotten(s: number, d: number, r: number): number {
  return Math.min(s, W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
}

/** A card's memory after a review at `now` (ms): a new card when `m` is null; due again when recall falls to `retention`. */
export function review(m: Memory | null, g: Rating, now: number, retention: number = RETENTION): Memory {
  let stability: number; let difficulty: number;
  if (!m) {
    stability = W[g - 1]!;
    difficulty = initD(g);
  } else {
    const days = (now - m.last) / DAY;
    difficulty = nextD(m.difficulty, g);
    if (days < 1) stability = m.stability * Math.exp(W[17] * (g - 3 + W[18]));
    else {
      const r = recall(days, m.stability);
      stability = g === 1 ? forgotten(m.stability, m.difficulty, r) : remembered(m.stability, m.difficulty, r, g);
    }
  }
  stability = Math.max(0.01, stability);
  const due = g === 1 ? now + AGAIN_MINUTES * 60_000 : now + intervalDays(stability, retention) * DAY;
  return { stability, difficulty, last: now, due, reps: (m?.reps ?? 0) + 1, lapses: (m?.lapses ?? 0) + (g === 1 && m ? 1 : 0) };
}

/** When each rating would bring the card back, for the buttons: "10 min", "1 day", "3 days", "2 mo". */
export function preview(m: Memory | null, now: number, retention: number = RETENTION): Record<Rating, string> {
  const out = {} as Record<Rating, string>;
  for (const g of [1, 2, 3, 4] as Rating[]) out[g] = waitWords(review(m, g, now, retention).due - now);
  return out;
}
export function waitWords(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${Math.max(1, min)} min`;
  const days = Math.round(ms / DAY);
  if (days < 1) return `${Math.round(ms / 3_600_000)} h`;
  if (days < 31) return `${days} day${days === 1 ? '' : 's'}`;
  if (days < 365) return `${Math.round(days / 30.4)} mo`;
  return `${Math.round((days / 365) * 10) / 10} yr`;
}
