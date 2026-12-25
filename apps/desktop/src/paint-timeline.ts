/**
 * Paint's timeline (docs/design/paint.md, "Animation"): drawings placed on frames and held there. A row is a layer
 * group whose layers are its drawings, one after another; each drawing keeps its place as `cel`, its first frame
 * (counted from 1) and how many frames it is held for. A layer with no `cel` is still: it shows on every frame.
 *
 * Everything here is pure: a list of layers (top first, as Paint keeps them) in, a new list out, with only the layers
 * that changed made anew.
 */
import { freshGroupId, type PaintGroup } from './paint-groups';

/** When a drawing shows: its first frame, from 1, and how many frames it is held for. */
export interface Cel { at: number; hold: number }
/** What the timeline needs to know of a layer. */
export interface CelLayer { id: string; name: string; visible: boolean; opacity: number; group?: PaintGroup; cel?: Cel; clip?: boolean; /** Which mouth it is (paint-mouths.ts). */ pose?: string }

/** The furthest frame a drawing can be at, and the longest it can be held (paint.rs has the same). */
export const MAX_FRAMES = 9999;
const within = (n: number) => Math.min(MAX_FRAMES, Math.max(1, Math.round(n)));

/** The frame after a drawing's last. */
export const endOf = (c: Cel) => c.at + c.hold;
export const covers = (c: Cel | undefined, frame: number) => !!c && frame >= c.at && frame < endOf(c);
/** The row a drawing is in: its group, or itself when it has none. */
export const rowOf = (l: CelLayer) => l.group?.id ?? l.id;

/** The drawings of row `row`, in the order they play. */
export const drawingsOf = <L extends CelLayer>(layers: readonly L[], row: string): (L & { cel: Cel })[] =>
  layers.filter((l): l is L & { cel: Cel } => !!l.cel && rowOf(l) === row).sort((a, b) => a.cel.at - b.cel.at);

/** The drawing of row `row` that shows at `frame`, if there is one. */
export const drawingAt = <L extends CelLayer>(layers: readonly L[], row: string, frame: number): (L & { cel: Cel }) | null =>
  drawingsOf(layers, row).find((l) => covers(l.cel, frame)) ?? null;

/** A mouth as it was drawn, which shows on no frame itself: the ones on frames are the same drawing. */
export const isMaster = (l: CelLayer) => !!l.pose && !l.cel;

export type TimelineRow<L extends CelLayer> = { id: string; name: string; visible: boolean; group: PaintGroup | null } & (
  | { kind: 'drawings'; drawings: (L & { cel: Cel })[] }
  | { kind: 'still'; layers: L[] });

/** The timeline's rows, top first: each run of drawings, and each still layer or group of them. */
export function rowsOf<L extends CelLayer>(layers: readonly L[]): TimelineRow<L>[] {
  const rows: TimelineRow<L>[] = [];
  const done = new Set<string>();
  for (const l of layers) {
    const id = rowOf(l);
    if (done.has(id)) continue;
    done.add(id);
    const group = l.group ?? null;
    const about = { id, name: group?.name ?? l.name, visible: group ? group.visible : l.visible, group };
    const drawings = drawingsOf(layers, id);
    rows.push(drawings.length || isMaster(l) ? { ...about, kind: 'drawings', drawings } : { ...about, kind: 'still', layers: group ? layers.filter((x) => x.group?.id === id) : [l] });
  }
  return rows;
}

/** The last frame any drawing shows on (0 with none). */
export const lastFrame = (layers: readonly CelLayer[]) => layers.reduce((n, l) => (l.cel ? Math.max(n, endOf(l.cel) - 1) : n), 0);
/** How many frames the animation has: as long as it was set to be, or as its drawings need. */
export const lengthOf = (layers: readonly CelLayer[], set?: number) => Math.max(1, set ?? 0, lastFrame(layers));

/**
 * The layers that make up `frame`: the still ones and the drawings showing then. The drawings of other frames are
 * taken out rather than hidden, so a layer clipped to the one below is clipped to the drawing showing. A row with
 * nothing on this frame keeps one drawing, hidden, for what is clipped to it to stay hidden with. A mouth being drawn
 * (`posing`) shows in place of its row's own.
 */
export function layersAt<L extends CelLayer>(layers: readonly L[], frame: number, posing?: string): L[] {
  const master = posing ? layers.find((l) => l.id === posing && isMaster(l)) : undefined;
  const shows = new Set<string>();
  for (const l of layers) if (covers(l.cel, frame)) shows.add(rowOf(l));
  const kept = new Set<string>();
  return layers.flatMap((l) => {
    if (isMaster(l)) return l === master ? [l] : [];
    if (master && l.cel && rowOf(l) === rowOf(master)) return [];
    if (!l.cel || covers(l.cel, frame)) return [l];
    const row = rowOf(l);
    if (shows.has(row) || kept.has(row)) return [];
    kept.add(row);
    return [{ ...l, visible: false }];
  });
}

/** The animation as runs of frames that look the same: the first frame of each, and how many there are. */
export function runsOf(layers: readonly CelLayer[], length: number): Cel[] {
  const cuts = new Set([1]);
  for (const l of layers) if (l.cel) for (const f of [l.cel.at, endOf(l.cel)]) if (f <= length) cuts.add(f);
  const starts = [...cuts].sort((a, b) => a - b);
  return starts.map((at, i) => ({ at, hold: (starts[i + 1] ?? length + 1) - at }));
}

/** The drawings either side of `frame` in row `row`, nearest first: `before` and `after` of them. */
export function onionOf<L extends CelLayer>(layers: readonly L[], row: string, frame: number, before: number, after: number): { layer: L; side: -1 | 1; away: number }[] {
  const all = drawingsOf(layers, row);
  const earlier = all.filter((l) => endOf(l.cel) <= frame).reverse().slice(0, before);
  const later = all.filter((l) => l.cel.at > frame).slice(0, after);
  return [...earlier.map((layer, i) => ({ layer: layer as L, side: -1 as const, away: i + 1 })), ...later.map((layer, i) => ({ layer: layer as L, side: 1 as const, away: i + 1 }))];
}

/** `layers` with the places in `cels` put in; a layer whose place holds stays the same object. */
function withCels<L extends CelLayer>(layers: readonly L[], cels: ReadonlyMap<string, Cel>): L[] {
  return layers.map((l) => {
    const c = cels.get(l.id);
    return !c || (l.cel && l.cel.at === c.at && l.cel.hold === c.hold) ? l : { ...l, cel: c };
  });
}

/** Drawings in the order they are to play, each pushed later only as far as the one before it needs. */
function pushed(order: readonly { id: string; cel: Cel }[]): Map<string, Cel> {
  const out = new Map<string, Cel>();
  let next = 1;
  for (const { id, cel } of order) {
    const at = within(Math.max(cel.at, next));
    out.set(id, { at, hold: cel.hold });
    next = at + cel.hold;
  }
  return out;
}

/**
 * Where a new drawing goes in row `row` with the playhead at `frame`: there when the frame is empty, else straight
 * after the drawing showing. It is held for `hold` frames, or for the room there is before the next drawing; with no
 * room at all the later ones move along. Gives its place and the layers as they then are.
 */
export function roomFor<L extends CelLayer>(layers: readonly L[], row: string, frame: number, hold: number): { cel: Cel; layers: L[] } {
  const all = drawingsOf(layers, row);
  const on = all.find((l) => covers(l.cel, frame));
  const at = within(on ? endOf(on.cel) : frame);
  const next = all.find((l) => l.cel.at >= at && l !== on);
  const room = next ? next.cel.at - at : Infinity;
  const cel = { at, hold: within(room > 0 ? Math.min(hold, room) : hold) };
  if (room > 0) return { cel, layers: [...layers] };
  const i = all.indexOf(next!);
  return { cel, layers: withCels(layers, pushed([...all.slice(0, i), { id: '', cel }, ...all.slice(i)])) };
}

/** Drawing `id` held for `hold` frames. Held longer, it pushes along the drawings it reaches; shorter, it leaves a gap. */
export function setHold<L extends CelLayer>(layers: readonly L[], id: string, hold: number): L[] {
  const l = layers.find((x) => x.id === id);
  if (!l?.cel) return [...layers];
  return withCels(layers, pushed(drawingsOf(layers, rowOf(l)).map((d) => (d.id === id ? { id, cel: { at: d.cel.at, hold: within(hold) } } : d))));
}

/**
 * Drawing `id` moved to start at `at`. On another drawing's first half it goes in before that one, on its second half
 * after it, and what follows moves along as far as it must.
 */
export function moveDrawing<L extends CelLayer>(layers: readonly L[], id: string, at: number): L[] {
  const l = layers.find((x) => x.id === id);
  if (!l?.cel) return [...layers];
  const rest = drawingsOf(layers, rowOf(l)).filter((d) => d.id !== id);
  let to = within(at);
  const on = rest.find((d) => covers(d.cel, to));
  if (on) to = to - on.cel.at < on.cel.hold / 2 ? on.cel.at : endOf(on.cel);
  const i = rest.findIndex((d) => d.cel.at >= to);
  const cut = i < 0 ? rest.length : i;
  return withCels(layers, pushed([...rest.slice(0, cut), { id, cel: { at: to, hold: l.cel.hold } }, ...rest.slice(cut)]));
}

/** Every drawing of row `row` held for `hold` frames, one straight after another from where the first is. */
export function evenHolds<L extends CelLayer>(layers: readonly L[], row: string, hold: number): L[] {
  const all = drawingsOf(layers, row);
  const first = all[0]?.cel.at ?? 1;
  return withCels(layers, new Map(all.map((l, i) => [l.id, { at: within(first + i * hold), hold: within(hold) }])));
}

/** A name for a new row that no group has yet: Drawings, Drawings 2, and on. */
export function freshRowName(layers: readonly CelLayer[], base = 'Drawings'): string {
  const taken = new Set(layers.map((l) => l.group?.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}
/** A new row's group, folded in the Layers panel: its drawings are seen in the timeline. */
export const newRow = (layers: readonly CelLayer[], name = freshRowName(layers)): PaintGroup => ({ id: freshGroupId(layers), name, visible: true, opacity: 1, closed: true });

/** Still layer `id` made a drawing at `cel`, in a row of its own just above the group it was in. */
export function animateLayer<L extends CelLayer>(layers: readonly L[], id: string, cel: Cel): L[] {
  const l = layers.find((x) => x.id === id);
  if (!l || l.cel) return [...layers];
  const made = { ...l, cel, group: newRow(layers, freshRowName(layers, l.name)) };
  if (!l.group) return layers.map((x) => (x === l ? made : x));
  const first = layers.findIndex((x) => x.group?.id === l.group!.id);
  return [...layers.slice(0, first), made, ...layers.slice(first).filter((x) => x !== l)];
}

/** Drawing `id` made a still layer, showing on every frame, just above the row it was in. */
export function stillLayer<L extends CelLayer>(layers: readonly L[], id: string): L[] {
  const l = layers.find((x) => x.id === id);
  if (!l?.cel) return [...layers];
  const { cel: _cel, group: _group, pose: _pose, ...still } = l;
  const first = layers.findIndex((x) => rowOf(x) === rowOf(l));
  const above = layers.slice(0, first), rest = layers.slice(first).filter((x) => x.id !== id);
  return [...above, still as L, ...rest];
}

/**
 * A flipbook from before the timeline (each layer a frame, bottom first, over a background when it has one) as a row of
 * drawings held for a frame each. Hidden layers were left out of it and stay hidden, still layers; so does the background.
 */
export function fromFlipbook<L extends CelLayer>(layers: readonly L[], background: boolean): L[] {
  const under = background && layers.length > 1 ? layers[layers.length - 1]! : null;
  const frames = layers.filter((l) => l !== under && l.visible && l.group?.visible !== false);
  if (frames.length === 0) return [...layers];
  const group = newRow(layers);
  const made = frames.map((l, i) => ({ ...l, opacity: l.opacity * (l.group?.opacity ?? 1), group, cel: { at: frames.length - i, hold: 1 } }));
  // A group is a run of layers next to each other, so what was hidden between the frames goes above them.
  const last = layers.indexOf(frames[frames.length - 1]!);
  const others = (part: readonly L[]) => part.filter((l) => !frames.includes(l));
  return [...others(layers.slice(0, last)), ...made, ...others(layers.slice(last))];
}
