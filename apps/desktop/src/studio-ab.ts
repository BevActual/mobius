import { EFFECT_CURVES, EFFECT_FLAGS, EFFECT_PARAMS, EFFECT_WORDS, newEffect, type Effect, type EffectKind, type EffectValue } from './song-format';

/**
 * Device A/B comparison (Live 12 manual, 23.2.2): each built-in effect has two states, A and B. The one shown is the
 * effect's own settings; the other waits in `other`, and starts as the effect's defaults (as Live's B keeps the loaded
 * values). Switching swaps them; Copy puts the shown state into the other.
 */

type Builtin = Exclude<Effect, { kind: 'device' } | { kind: 'stack' } | { kind: 'plugin' }>;

export const hasAb = (e: Effect): e is Builtin => e.kind !== 'device' && e.kind !== 'stack' && e.kind !== 'plugin';

/** The settings A/B swaps: an effect's numbers, words, switches and curves (not its id, on/off or sidechain). */
const keysOf = (kind: EffectKind) => [...Object.keys(EFFECT_PARAMS[kind]), ...Object.keys(EFFECT_WORDS[kind] ?? {}), ...Object.keys(EFFECT_FLAGS[kind] ?? {}), ...(EFFECT_CURVES[kind] ? ['curves'] : [])];

export function settingsOf(e: Builtin): Record<string, EffectValue> {
  const at = e as unknown as Record<string, EffectValue>;
  return Object.fromEntries(keysOf(e.kind).map((k) => [k, at[k]!]));
}

/** Shows the other state: what was shown waits in its place. */
export function switchAb(e: Effect): void {
  if (!hasAb(e)) return;
  const shown = settingsOf(e);
  const next = e.other ?? settingsOf(newEffect(e.kind, e.id) as Builtin);
  Object.assign(e, next);
  e.other = shown;
  if (e.b) delete e.b;
  else e.b = true;
}

/** Copies the state shown into the other (Copy A to B, or B to A). */
export function copyAb(e: Effect): void {
  if (hasAb(e)) e.other = settingsOf(e);
}
