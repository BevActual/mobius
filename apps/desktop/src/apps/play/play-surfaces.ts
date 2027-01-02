/** What a part can be made of: the photographed surfaces that come with Play, a game's own, and pictures it has. */
import list from '../../../../../crates/mobius-play/surfaces/surfaces.json' with { type: 'json' };

export interface Surface { id: string; name: string; group: string; /** How many meters one picture covers. */ across: number; /** What it is from far off. */ colour: string }
export const SURFACES: readonly Surface[] = list;
export const surfaceOf = (id: string | null | undefined): Surface | undefined => SURFACES.find((s) => s.id === id);

/** A file's or a surface's own name as words: `my-tiles` is "My tiles". */
export const asWords = (id: string): string => { const words = id.replace(/[-_]+/g, ' ').trim(); return words.charAt(0).toUpperCase() + words.slice(1); };
export const surfaceName = (id: string): string => surfaceOf(id)?.name ?? asWords(id);

/** The surfaces a game has itself, with the picture each is known by. */
export const ownSurfaces = (files: readonly string[]): { id: string; file: string }[] => files.flatMap((file) => { const id = /^surfaces\/([^/]+)\/colour\.(png|jpg)$/.exec(file)?.[1]; return id ? [{ id, file }] : []; });

export const bumpWords = (v: number): string => (v < 0.05 ? 'None' : v < 0.95 ? 'Flatter' : v <= 1.05 ? 'As it is' : 'Deeper');
export const shineWords = (v: number): string => (v < 0.45 ? 'Dull' : v < 0.95 ? 'Duller' : v <= 1.05 ? 'As it is' : v < 1.6 ? 'A little wet' : 'Polished');
