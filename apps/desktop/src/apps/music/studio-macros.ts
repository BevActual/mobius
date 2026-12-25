import { MAX_STACK, MAX_VARIATIONS, freshEffectId, type Effect, type StackEffect, type StackMacro } from './song-format';

/**
 * What a stack's macros can do beyond turning (Live 12 manual, 25.7 "Using the Macro Controls"): show more or fewer
 * of them, Rand (25.7.2), variations (25.7.3), and inverting a mapping's range (25.7.1). Kept apart from the screen so
 * each is one tested change to the song.
 */

const round = (v: number) => Math.round(v * 1000) / 1000;

/** How many macros show: `shown`, or all it has. */
export const shownMacros = (s: StackEffect): number => Math.max(1, Math.min(s.shown ?? s.macros.length, s.macros.length));

/** Shows `n` macros (1 to 16), adding macros at 0 when it has fewer. Hidden macros keep their maps and values. */
export function showMacros(s: StackEffect, n: number): void {
  const want = Math.round(Math.max(1, Math.min(MAX_STACK, n)));
  while (s.macros.length < want) s.macros.push({ value: 0, maps: [] });
  s.shown = want;
}

/** Whether Rand moves this macro: it is mapped, and not excluded. */
const randomizable = (m: StackMacro) => m.maps.length > 0 && !m.noRand;

/** Rand (25.7.2): every mapped macro not excluded goes to a value from `roll` (0 to 1). Returns how many moved. */
export function randomizeMacros(s: StackEffect, roll: () => number = Math.random): number {
  let moved = 0;
  for (const m of s.macros) {
    if (!randomizable(m)) continue;
    m.value = round(Math.max(0, Math.min(1, roll())));
    moved++;
  }
  return moved;
}

/** Whether Rand has anything to move. */
export const canRandomize = (s: StackEffect): boolean => s.macros.some(randomizable);

/** New (25.7.3): the macros as they are now, kept as "Variation N" after the others. Returns its place, or -1 when full. */
export function storeVariation(s: StackEffect): number {
  const list = s.variations ?? [];
  if (list.length >= MAX_VARIATIONS) return -1;
  let n = list.length + 1;
  while (list.some((v) => v.name === `Variation ${n}`)) n++;
  s.variations = [...list, { name: `Variation ${n}`, values: s.macros.map((m) => m.value) }];
  return s.variations.length - 1;
}

/** Launch (25.7.3): each macro not excluded from variations goes to the value the variation kept for it. */
export function launchVariation(s: StackEffect, i: number): void {
  const v = s.variations?.[i];
  if (!v) return;
  s.macros.forEach((m, k) => { const value = v.values[k]; if (value !== undefined && !m.noVary) m.value = value; });
}

/** Overwrite (25.7.3): the variation keeps the macros as they are now. */
export function overwriteVariation(s: StackEffect, i: number): void {
  const v = s.variations?.[i];
  if (v) v.values = s.macros.map((m) => m.value);
}

export function renameVariation(s: StackEffect, i: number, name: string): void {
  const v = s.variations?.[i];
  const clean = name.trim().slice(0, 40);
  if (v && clean) v.name = clean;
}

export function deleteVariation(s: StackEffect, i: number): void {
  if (!s.variations?.[i]) return;
  s.variations = s.variations.filter((_, k) => k !== i);
  if (!s.variations.length) delete s.variations;
}

/** A copy of variation `i`, right after it, named "<name> copy". */
export function duplicateVariation(s: StackEffect, i: number): void {
  const v = s.variations?.[i];
  if (!v || s.variations!.length >= MAX_VARIATIONS) return;
  s.variations!.splice(i + 1, 0, { name: `${v.name} copy`.slice(0, 40), values: [...v.values] });
}

/** Invert Range (25.7.1): a mapping's ends change places, so turning the macro up turns the setting down. */
export function invertMap(s: StackEffect, k: number, j: number): void {
  const m = s.macros[k]?.maps[j];
  if (m) [m.min, m.max] = [m.max, m.min];
}

/** A macro's name, set by Rename; an empty name goes back to "Macro N". */
export function renameMacro(s: StackEffect, k: number, name: string): void {
  const m = s.macros[k];
  if (!m) return;
  const clean = name.trim().slice(0, 40);
  if (clean && clean !== `Macro ${k + 1}`) m.name = clean; else delete m.name;
}

/**
 * Group (25.2 "Creating Racks"): the effect with id `id` in `fx` goes into a new stack in its place, as that stack's
 * one chain. A stack holds no stacks, so a stack is not grouped. Its automation and modulators still reach it by its own
 * id. Returns the new stack's id, or null.
 */
export function groupIntoStack(owner: { fx?: Effect[] }, id: string): string | null {
  const fx = owner.fx ?? [];
  const at = fx.findIndex((e) => e.id === id);
  const e = fx[at];
  if (!e || e.kind === 'stack') return null;
  const stackId = freshEffectId(owner);
  const stack: StackEffect = { id: stackId, kind: 'stack', on: true, chains: [{ fx: [e] }], macros: Array.from({ length: 8 }, () => ({ value: 0, maps: [] })) };
  owner.fx = [...fx.slice(0, at), stack, ...fx.slice(at + 1)];
  return stackId;
}

/**
 * Ungroup (25.2): a stack with one chain gives its effects back to the chain around it, in its place. Its macros go,
 * leaving each setting where the macros had put it. Returns whether it was ungrouped.
 */
export function ungroupStack(owner: { fx?: Effect[] }, id: string): boolean {
  const fx = owner.fx ?? [];
  const at = fx.findIndex((e) => e.id === id);
  const s = fx[at];
  if (!s || s.kind !== 'stack' || s.chains.length !== 1) return false;
  const inner = s.chains[0]!.fx.map((e) => structuredClone(e));
  // Each mapped setting stays where its macro had put it.
  for (const m of s.macros) {
    for (const map of m.maps) {
      const [, effectId, setting] = map.target.split(':');
      const e = inner.find((x) => x.id === effectId) as unknown as Record<string, unknown> | undefined;
      if (e && setting && typeof e[setting] === 'number') e[setting] = Math.round((map.min + m.value * (map.max - map.min)) * 1e4) / 1e4;
    }
  }
  owner.fx = [...fx.slice(0, at), ...inner, ...fx.slice(at + 1)];
  return true;
}
