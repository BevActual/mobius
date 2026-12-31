/**
 * Practice bets (`bets` in the book): pretend money on a question's answer at the odds of the moment, with the person's own
 * guess beside them; how they came out; and what those guesses were worth, held against those of the people betting.
 */
import type { MoneyChance } from '@mobius/shared';

export type BetSide = 'yes' | 'no';
export interface Bet {
  id: string; /** The day it was placed. */ on: string; slug: string; event: string; name: string;
  side: BetSide; /** Cents of pretend money. */ amount: number; /** What a dollar's worth of this side cost, 0 to 1. */ price: number;
  /** How likely the person thought their side was, 0 to 1. */
  guess: number;
  /** What yes came to once settled: 1, 0, or a part when the market gives money back; and the day it was seen. */
  paid?: number; settled?: string;
}
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const between = (v: unknown, low: number, high: number): v is number => typeof v === 'number' && v >= low && v <= high;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function readBets(raw: unknown): Bet[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): Bet[] => {
    const o = obj(x), id = str(o.id), on = str(o.on), slug = str(o.slug), event = str(o.event);
    if (!id || !DAY.test(on) || !slug || !event || (o.side !== 'yes' && o.side !== 'no') || !between(o.amount, 1, 1e12) || !between(o.price, 0.0001, 0.9999) || !between(o.guess, 0, 1)) return [];
    return [{ id, on, slug, event, name: str(o.name) || slug, side: o.side, amount: Math.round(o.amount), price: o.price, guess: o.guess, ...(between(o.paid, 0, 1) ? { paid: o.paid, settled: DAY.test(str(o.settled)) ? str(o.settled) : on } : {}) }];
  });
}
/** What the bet brings if its side comes true, in cents, the stake included. */
export const brings = (amount: number, price: number): number => Math.round(amount / price);
/** What its side came to, 0 to 1; null while it is open. */
const came = (b: Bet) => (b.paid === undefined ? null : b.side === 'yes' ? b.paid : 1 - b.paid);
/** Cents made or lost; null while it is open. */
export const madeOf = (b: Bet): number | null => { const c = came(b); return c === null ? null : Math.round((b.amount / b.price) * c) - b.amount; };

/** Bets with what became of them; the same list when nothing did. */
export function settle(bets: readonly Bet[], chances: Record<string, MoneyChance> | null, today: string): readonly Bet[] {
  let some = false;
  const out = bets.map((b) => {
    const c = b.paid === undefined ? chances?.[b.slug] : undefined, paid = c?.result ? (c.result === 'yes' ? 1 : 0) : c?.settled;
    if (paid === undefined) return b;
    some = true;
    return { ...b, paid, settled: today };
  });
  return some ? out : bets;
}

/** Settled bets before the guesses say anything. */
export const ENOUGH = 10;
const STEPS = [0.3, 0.5, 0.7, 1.01];
export interface Guesses {
  settled: number; open: number; /** Cents. */ made: number;
  /** By how sure the person was: what they said on average, and how often it came true. */
  steps: { said: number; came: number; of: number }[];
  /** What the guesses were like, once there are enough of them. */
  words: string | null;
}
export function guesses(bets: readonly Bet[]): Guesses {
  const made = bets.reduce((n, b) => n + (madeOf(b) ?? 0), 0), settled = bets.filter((b) => b.paid !== undefined);
  // Money given back says nothing about a guess.
  const told = settled.flatMap((b) => { const c = came(b)!; return c === 0 || c === 1 ? [{ guess: b.guess, price: b.price, came: c }] : []; });
  const mean = (l: readonly number[]) => l.reduce((n, x) => n + x, 0) / l.length;
  const steps = STEPS.flatMap((top, i) => { const l = told.filter((t) => t.guess < top && t.guess >= (STEPS[i - 1] ?? 0)); return l.length ? [{ said: mean(l.map((t) => t.guess)), came: mean(l.map((t) => t.came)), of: l.length }] : []; });
  let words: string | null = null;
  if (told.length >= ENOUGH) {
    const sure = told.filter((t) => t.guess >= 0.5), off = sure.length >= ENOUGH / 2 ? mean(sure.map((t) => t.guess - t.came)) : 0;
    const wrong = (of: 'guess' | 'price') => mean(told.map((t) => (t[of] - t.came) ** 2)), more = wrong('guess') - wrong('price');
    const how = off > 0.08 ? 'You are too sure when you feel sure.' : off < -0.08 ? 'You are right more often than you say.' : 'What you say comes true about as often as you say it.';
    words = `${how} ${more > 0.005 ? 'The people betting guessed better than you.' : more < -0.005 ? 'You guessed better than the people betting, so far.' : 'You and the people betting guessed about as well.'}`;
  }
  return { settled: settled.length, open: bets.length - settled.length, made, steps, words };
}
