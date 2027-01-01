import type { Geometry, Letters, Line } from './scene-format';

/** Where the shape of words comes from. It is on its own so that reading a scene needs nothing of how letters are made (scene-letters.ts puts it in). */
export const letterShapes: { of: (l: Letters) => Geometry | null } = { of: () => null };
/** And the shape of a line (scene-line.ts puts it in). `round` is how many flat pieces go round it. */
export const lineShapes: { of: (l: Line, round: number) => Geometry | null } = { of: () => null };
