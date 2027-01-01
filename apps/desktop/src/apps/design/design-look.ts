/**
 * A layer's look, apart from what it is and where: fills, border, corners, opacity and effects, and a text layer's type.
 * Copy properties takes it from one layer and Paste properties puts it on others (Figma's Ctrl+Alt+C / Ctrl+Alt+V);
 * Select matching layers picks the layers that look the same as the one picked.
 */
import type { DesignNode } from './design-format';

const SHAPE_KEYS = ['fill', 'fills', 'gradient', 'stroke', 'strokeWidth', 'radius', 'corners', 'opacity', 'shadow', 'shadows', 'blur', 'blend', 'backdrop'] as const;
const TEXT_KEYS = ['color', 'size', 'weight', 'font', 'lineHeight', 'letter', 'decoration', 'case', 'textStyle', 'align'] as const;
type LookKey = (typeof SHAPE_KEYS)[number] | (typeof TEXT_KEYS)[number];
export type Look = { text: boolean; values: Partial<Pick<DesignNode, LookKey>> };

const clone = <T,>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

/** What Copy properties keeps from a layer. */
export function lookOf(n: DesignNode): Look {
  const keys: readonly LookKey[] = n.type === 'text' ? [...SHAPE_KEYS, ...TEXT_KEYS] : SHAPE_KEYS;
  const values: Record<string, unknown> = {};
  for (const k of keys) values[k] = clone(n[k]);
  return { text: n.type === 'text', values: values as Look['values'] };
}

/**
 * Puts a copied look on a layer. A text layer's type goes only onto text, and corners only onto rectangles; a line
 * keeps its stroke (its only paint), so it takes the border colour and width but no fill. True when anything changed.
 */
export function pasteLook(n: DesignNode, look: Look): boolean {
  if (n.type === 'instance') return false;
  const before = JSON.stringify(n);
  const keys: LookKey[] = [...SHAPE_KEYS, ...(look.text && n.type === 'text' ? TEXT_KEYS : [])];
  for (const k of keys) {
    if (n.type === 'line' && !['stroke', 'strokeWidth', 'opacity', 'blend'].includes(k)) continue;
    if (k === 'corners' && n.type !== 'rect') continue;
    if (k === 'radius' && n.type !== 'rect' && n.type !== 'image') continue;
    if (n.type === 'line' && k === 'strokeWidth' && !look.values.strokeWidth) continue;
    const v = clone(look.values[k]);
    if (v === undefined) delete (n as unknown as Record<string, unknown>)[k];
    else (n as unknown as Record<string, unknown>)[k] = v;
  }
  return JSON.stringify(n) !== before;
}

/** The parts that make two layers "the same" for Select matching layers. */
function signature(n: DesignNode): string {
  const keys: readonly LookKey[] = n.type === 'text' ? ['color', 'size', 'weight', 'font', 'textStyle'] : ['fill', 'gradient', 'stroke', 'strokeWidth', 'radius', 'corners'];
  return JSON.stringify([n.type === 'instance' ? `instance:${n.of}` : n.type, n.shape ?? null, ...keys.map((k) => n[k] ?? null)]);
}

/** The ids of the shown, unlocked layers among `layers` that match `n` (it among them). */
export function matchingLayers(n: DesignNode, layers: readonly DesignNode[]): string[] {
  const sig = signature(n);
  return layers.filter((l) => l.id === n.id || (!l.hidden && !l.locked && signature(l) === sig)).map((l) => l.id);
}
