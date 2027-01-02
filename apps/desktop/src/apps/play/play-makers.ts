/** What can be made by rule, and what there is to set of each: the engine's own list (crates/mobius-play/world/makers.json). */
import list from '../../../../../crates/mobius-play/world/makers.json' with { type: 'json' };
import type { Kind } from './play-format';

export type Material = NonNullable<NonNullable<NonNullable<Kind['look']>['objects']>[number]['material']>;
/** What a kind says of how it is made. */
export interface Recipe { what: string; another?: number; set?: Record<string, number>; of?: Record<string, Material> }
export interface MakerSet { id: string; name: string; from: number; to: number; is: number; unit?: string }
export interface Maker { id: string; name: string; group: string; /** What it weighs at its usual size. */ kg: number; as: string; high?: string; wide?: string; long?: string; parts: readonly { id: string; name: string; is: Material }[]; set: readonly MakerSet[] }
export const MAKERS: readonly Maker[] = list;
export const MAKER_GROUPS = [...new Set(MAKERS.map((m) => m.group))];
export const makerOf = (k: Kind | undefined): Maker | undefined => MAKERS.find((m) => m.id === k?.look?.made?.what);

/** What a kind's parts of this name are made of, to be changed. */
export function materialsOf(k: Kind, part: string): Material[] {
  const made = k.look?.made, p = makerOf(k)?.parts.find((x) => x.name === part);
  if (made && p) { made.of = { [p.id]: structuredClone(p.is), ...made.of }; return [made.of[p.id]!]; }
  return (k.look?.objects ?? []).filter((o) => (o.name ?? '') === part).map((o) => (o.material ??= {}));
}
/** All a kind is made of, each with the name of its part. */
export const partsIn = (k: Kind | undefined): { name: string; is: Material }[] => makerOf(k)?.parts.map((p) => ({ name: p.name, is: k?.look?.made?.of?.[p.id] ?? p.is })) ?? (k?.look?.objects ?? []).map((o) => ({ name: o.name ?? '', is: o.material ?? {} }));
