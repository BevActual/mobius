import type { Geometry, Letters } from './scene-format';

/** Where the shape of words comes from. It is on its own so that reading a scene needs nothing of how letters are made (scene-letters.ts puts it in). */
export const letterShapes: { of: (l: Letters) => Geometry | null } = { of: () => null };
