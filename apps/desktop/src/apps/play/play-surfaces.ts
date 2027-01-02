/** What a part can be made of: the photographed surfaces that come with Play, a game's own, and pictures it has. */
import list from '../../../../../crates/mobius-play/surfaces/surfaces.json' with { type: 'json' };

export interface Surface { id: string; name: string; group: string; /** How many meters one picture covers. */ across: number; /** What it is from far off. */ colour: string }
export const SURFACES: readonly Surface[] = list;
export const surfaceOf = (id: string | null | undefined): Surface | undefined => SURFACES.find((s) => s.id === id);

/** A file's or a surface's own name as words: `my-tiles` is "My tiles". */
export const asWords = (id: string): string => { const words = id.replace(/[-_]+/g, ' ').trim(); return words.charAt(0).toUpperCase() + words.slice(1); };
export const surfaceName = (id: string): string => surfaceOf(id)?.name ?? asWords(id);

/** One made in the material maker: what its `recipe.json` says. `was` is the one it was made out of, which it took the place of. */
export interface MadeSurface { name: string; metres: number; made: unknown; was?: string }
export function madeSurface(texts: Readonly<Record<string, string>>, id: string): MadeSurface | null {
  try {
    const r = JSON.parse(texts[`surfaces/${id}/recipe.json`] ?? 'null') as Partial<MadeSurface> | null;
    return r?.made && typeof r.name === 'string' && typeof r.metres === 'number' && r.metres > 0 ? { name: r.name, metres: r.metres, made: r.made, ...(typeof r.was === 'string' && { was: r.was }) } : null;
  } catch { return null; }
}
/** Recipes whose pictures are not there yet: Mobius writes a recipe, and its pictures are made here. */
export const undrawn = (files: readonly string[], texts: Readonly<Record<string, string>>): string[] => Object.keys(texts).flatMap((f) => { const id = /^surfaces\/([^/]+)\/recipe\.json$/.exec(f)?.[1]; return id && !files.some((x) => x.startsWith(`surfaces/${id}/colour.`)) && madeSurface(texts, id) ? [id] : []; });
/** The surfaces a game has itself, with the picture each is known by. One that was changed since is left out: it lies there only to be gone back to. */
export function ownSurfaces(files: readonly string[], texts: Readonly<Record<string, string>> = {}): { id: string; file: string; name: string; metres?: number }[] {
  const all = files.flatMap((file) => { const id = /^surfaces\/([^/]+)\/colour\.(png|jpg)$/.exec(file)?.[1]; return id ? [{ id, file, made: madeSurface(texts, id) }] : []; });
  const past = new Set(all.flatMap((s) => s.made?.was ?? []));
  return all.filter((s) => !past.has(s.id)).map(({ id, file, made }) => ({ id, file, name: made?.name ?? asWords(id), ...(made && { metres: made.metres }) }));
}

export const bumpWords = (v: number): string => (v < 0.05 ? 'None' : v < 0.95 ? 'Flatter' : v <= 1.05 ? 'As it is' : 'Deeper');
export const shineWords = (v: number): string => (v < 0.45 ? 'Dull' : v < 0.95 ? 'Duller' : v <= 1.05 ? 'As it is' : v < 1.6 ? 'A little wet' : 'Polished');
