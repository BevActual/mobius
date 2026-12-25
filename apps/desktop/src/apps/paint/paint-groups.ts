/**
 * Layer groups in Paint: a group is a run of layers next to each other in the stack that share one `group` (kept in
 * the file as an OpenRaster nested stack). A group can be hidden, made see-through and folded away in the list. Moving
 * a layer up or down past a group's edge takes it in or out of the group, one step at a time, as in Krita; a group
 * moves as one, past a whole layer or group.
 *
 * Also the reference layer: one layer whose lines the paint bucket and magic wand read while filling another.
 */

/** A group of layers: shared by every layer in it. */
export interface PaintGroup { id: string; name: string; visible: boolean; opacity: number; /** Folded away in the layer list. */ closed?: boolean }

interface Grouped { id: string; group?: PaintGroup; visible: boolean; opacity: number; reference?: boolean }

let made = 0;
/** A new group's id, not used in `layers`. */
export function freshGroupId(layers: readonly Grouped[]): string {
  const taken = new Set(layers.map((l) => l.group?.id));
  let id = '';
  do id = `group${(made += 1)}`; while (taken.has(id));
  return id;
}

/** The groups in the stack, top first, each once. */
export function groupsOf(layers: readonly Grouped[]): PaintGroup[] {
  const seen = new Map<string, PaintGroup>();
  for (const l of layers) if (l.group && !seen.has(l.group.id)) seen.set(l.group.id, l.group);
  return [...seen.values()];
}

/** Whether the layer shows, and how strongly, its group's taken in. */
export function shownAs<T extends Grouped>(l: T): T {
  return l.group ? { ...l, visible: l.visible && l.group.visible, opacity: l.opacity * l.group.opacity } : l;
}

/** The first and last places of group `id` in the stack, or null. */
export function groupSpan(layers: readonly Grouped[], id: string): [number, number] | null {
  const first = layers.findIndex((l) => l.group?.id === id);
  if (first < 0) return null;
  let last = first;
  while (last + 1 < layers.length && layers[last + 1]!.group?.id === id) last += 1;
  return [first, last];
}

/** Layer `id` in a new group of its own, named `name`. */
export function putInNewGroup<T extends Grouped>(layers: readonly T[], id: string, name: string): T[] {
  const group: PaintGroup = { id: freshGroupId(layers), name, visible: true, opacity: 1 };
  return layers.map((l) => (l.id === id ? { ...l, group } : l));
}

/** Group `id` changed by `change` in every layer of it. */
export function changeGroup<T extends Grouped>(layers: readonly T[], id: string, change: Partial<Omit<PaintGroup, 'id'>>): T[] {
  const old = layers.find((l) => l.group?.id === id)?.group;
  if (!old) return [...layers];
  const group = { ...old, ...change };
  return layers.map((l) => (l.group?.id === id ? { ...l, group } : l));
}

/** The layers of group `id` let out of it, where they are. */
export function ungroup<T extends Grouped>(layers: readonly T[], id: string): T[] {
  return layers.map((l) => {
    if (l.group?.id !== id) return l;
    const { group: _, ...rest } = l;
    return rest as T;
  });
}

/**
 * Layer `id` moved a step up (−1, toward the top) or down (1). At its group's edge it leaves the group, staying where
 * it is; next to a group it joins it; otherwise it trades places with its neighbour.
 */
export function moveInStack<T extends Grouped>(layers: readonly T[], id: string, by: -1 | 1): T[] {
  const at = layers.findIndex((l) => l.id === id);
  if (at < 0) return [...layers];
  const l = layers[at]!;
  const next = layers[at + by];
  if (l.group && next?.group?.id !== l.group.id) {
    const { group: _, ...rest } = l;
    return layers.map((x, i) => (i === at ? rest as T : x));
  }
  if (!next) return [...layers];
  if (!l.group && next.group) return layers.map((x, i) => (i === at ? { ...x, group: next.group } : x));
  const out = [...layers];
  out[at] = next; out[at + by] = l;
  return out;
}

/** Group `id` moved as one a step up (−1) or down (1): past the next layer, or past the whole next group. */
export function moveGroup<T extends Grouped>(layers: readonly T[], id: string, by: -1 | 1): T[] {
  const span = groupSpan(layers, id);
  if (!span) return [...layers];
  const [first, last] = span;
  const edge = by < 0 ? first - 1 : last + 1;
  const near = layers[edge];
  if (!near) return [...layers];
  const nearSpan: [number, number] = near.group ? groupSpan(layers, near.group.id)! : [edge, edge];
  const block = layers.slice(first, last + 1);
  const rest = [...layers.slice(0, first), ...layers.slice(last + 1)];
  // Where the block goes in what is left: before the neighbour (up) or after it (down).
  const to = by < 0 ? nearSpan[0] : nearSpan[1] - block.length + 1;
  return [...rest.slice(0, to), ...block, ...rest.slice(to)];
}

/**
 * Layer `id` dragged to just above or below layer `target`, or into group `target` (at its top). It takes on the group
 * of the layer it lands beside; dropped above a group's own row it stands outside it.
 */
export function placeLayer<T extends Grouped>(layers: readonly T[], id: string, target: { layer: string } | { group: string }, place: 'above' | 'below'): T[] {
  const moved = layers.find((l) => l.id === id);
  if (!moved || ('layer' in target && target.layer === id)) return [...layers];
  const rest = layers.filter((l) => l.id !== id);
  const { group: _, ...bare } = moved;
  if ('layer' in target) {
    const at = rest.findIndex((l) => l.id === target.layer);
    if (at < 0) return [...layers];
    const group = rest[at]!.group, to = place === 'above' ? at : at + 1;
    return [...rest.slice(0, to), (group ? { ...bare, group } : bare) as T, ...rest.slice(to)];
  }
  // Its only layer: the group is the row itself, so there is nowhere to go inside it.
  const span = groupSpan(rest, target.group);
  if (!span) return place === 'above' && moved.group?.id === target.group ? layers.map((l) => (l.id === id ? bare as T : l)) : [...layers];
  const group = rest[span[0]]!.group;
  return [...rest.slice(0, span[0]), (place === 'below' ? { ...bare, group } : bare) as T, ...rest.slice(span[0])];
}

/** Group `id` dragged whole to above or below layer `target`, or group `target`: a group never goes inside another. */
export function placeGroup<T extends Grouped>(layers: readonly T[], id: string, target: { layer: string } | { group: string }, place: 'above' | 'below'): T[] {
  const block = layers.filter((l) => l.group?.id === id), rest = layers.filter((l) => l.group?.id !== id);
  const at = rest.findIndex((l) => ('layer' in target ? l.id === target.layer : l.group?.id === target.group));
  if (!block.length || at < 0) return [...layers];
  const near = rest[at]!.group, span = near ? groupSpan(rest, near.id)! : [at, at];
  const to = place === 'above' ? span[0]! : span[1]! + 1;
  return [...rest.slice(0, to), ...block, ...rest.slice(to)];
}

/** `id` made the reference layer (the only one), or none when it already was. */
export function toggleReference<T extends Grouped>(layers: readonly T[], id: string): T[] {
  const on = !layers.find((l) => l.id === id)?.reference;
  return layers.map((l) => {
    if (l.id === id && on) return { ...l, reference: true };
    if (!l.reference) return l;
    const { reference: _, ...rest } = l;
    return rest as T;
  });
}
