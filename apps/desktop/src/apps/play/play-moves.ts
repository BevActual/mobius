/** What someone made in 3D does, and with which of the moves that came with them: by the names of those, or as one says. */
import { canOf, featName } from './play-fight';
import { changeKind, type Game, type Kind, type Patch, type Texts } from './play-format';

/** What a move can be for, and the names it may go by: the same as the engine's, in its order (crates/mobius-play/src/model.rs). */
export const DOES = [
  ['stand', ['stand', 'idle', 'breathe']], ['walk', ['walk', 'walking']], ['run', ['run', 'running', 'jog', 'sprint']], ['jump', ['rise', 'jump', 'jumping']],
  ['fall', ['drop', 'air', 'fall', 'falling']], ['climb', ['climb', 'climbing']], ['cheer', ['cheer', 'dance', 'wave', 'victory']], ['block', ['block', 'guard', 'shield']],
  ['throw', ['throw', 'cast', 'shoot', 'punch']], ['swing', ['swing', 'sword', 'attack', 'slash', 'punch', 'chop']], ['hurt', ['hurt', 'hit', 'damage', 'react']], ['dash', ['dash', 'roll', 'dodge']],
] as const;
export type Doing = (typeof DOES)[number][0];

const inName = (name: string, word: string) => name.toLowerCase().split(/[^\p{L}]+/u).includes(word);
/** The moves a model has, by name, each with how fast it takes one; those its file has, where the game does not list them. */
export function movesOf(k: Kind | undefined, data: Readonly<Record<string, string>>): Record<string, number> {
  const said = k?.look?.moves ?? {};
  return k?.look?.model ? { ...inFile(data[k.look.model]), ...said } : said;
}
/** Whether a model has the legs that a way of moving needs, under the names most tools give them. */
export const hasLegs = (k: Kind | undefined, data: Readonly<Record<string, string>>): boolean => !!k?.look?.model && walks.has(inFile(data[k.look.model]));
/** Whether someone has hair that hangs, or a skirt (sways.rs in the engine says the same). */
export const hangs = (k: Kind | undefined, data: Readonly<Record<string, string>>): { hair: boolean; skirt: boolean } => (k?.look?.model && hanging.get(inFile(data[k.look.model]))) || { hair: false, skirt: false };
/** Whether someone has a face that moves: shapes under the names most tools give them. */
export const hasFace = (k: Kind | undefined, data: Readonly<Record<string, string>>): boolean => !!k?.look?.model && faces.has(inFile(data[k.look.model]));
const hanging = new WeakMap<object, { hair: boolean; skirt: boolean }>(), walks = new WeakSet<object>(), faces = new WeakSet<object>(), read = new WeakMap<object, Record<string, number>>(), byText = new Map<string, object>();
function inFile(base64: string | undefined): Record<string, number> {
  if (!base64) return {};
  // A model is large, so it is known by its length and its end, and read once.
  const key = `${base64.length} ${base64.slice(-64)}`, had = byText.get(key);
  if (had) return read.get(had)!;
  let found: Record<string, number> = {};
  try {
    const head = Uint8Array.from(atob(base64.slice(0, 28)), (c) => c.charCodeAt(0)), long = new DataView(head.buffer).getUint32(12, true);
    const bytes = Uint8Array.from(atob(base64.slice(0, Math.ceil((20 + long) / 3) * 4)), (c) => c.charCodeAt(0));
    const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + long))) as { nodes?: { name?: string; mesh?: number }[]; materials?: { name?: string }[]; accessors?: { min?: number[]; max?: number[] }[]; meshes?: { extras?: { targetNames?: string[] }; primitives: { material?: number; attributes: { POSITION?: number } }[] }[]; animations?: { name?: string; extras?: { pace?: number } }[] };
    found = Object.fromEntries((json.animations ?? []).flatMap((a) => (a.name ? [[a.name, a.extras?.pace ?? 0]] : [])));
    if (json.nodes?.some((n) => /left.?up.?leg|thigh[._-]?l|l[._-]?thigh|left.?upper.?leg|left.?thigh/i.test(n.name ?? ''))) walks.add(found);
    if (json.meshes?.some((m) => m.extras?.targetNames?.some((n) => /mouth.?smile/i.test(n)))) faces.add(found);
    const parts = (json.meshes ?? []).flatMap((m) => m.primitives).map((p) => ({ name: (json.materials?.[p.material ?? -1]?.name ?? '').toLowerCase(), at: json.accessors?.[p.attributes.POSITION ?? -1] }));
    // What is on the head and comes more than about 24 cm down hangs free.
    hanging.set(found, { hair: parts.some((p) => p.name.includes('hair') && (p.at?.max?.[1] ?? 0) - (p.at?.min?.[1] ?? 0) > 0.24), skirt: parts.some((p) => /skirt|gown|robe|kilt|dress/.test(p.name) && !p.name.includes('shoe')) });
  } catch { /* Not a model that can be read here: the game says so itself. */ }
  const it = {};
  if (byText.size > 60) byText.clear();
  byText.set(key, it); read.set(it, found);
  return found;
}

/** The move it does something with: the one that was said, or the one whose name says so. Null when it has none. */
export function moveFor(k: Kind | undefined, names: readonly string[], what: Doing): string | null {
  const said = k?.look?.does?.[what];
  if (said !== undefined) return names.includes(said) ? said : null;
  const plainest = [...names].sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  for (const word of DOES.find(([d]) => d === what)![1]) { const found = plainest.find((n) => inName(n, word)); if (found) return found; }
  return null;
}
/** What someone of a kind does in this game, in the order one would say it. */
export function doingsOf(g: Game, kind: string): Doing[] {
  const you = kind === g.file.play, feats = you ? new Set(canOf(g).map((c) => featName(c.to))) : new Set<string>();
  if (!you && !g.kinds.get(kind)?.mind) return ['stand'];
  return ['stand', 'walk', 'run', ...(you ? ['jump', 'fall'] as const : []), ...(['throw', 'swing', 'dash', 'block'] as const).filter((f) => feats.has(f)), 'hurt', ...(you ? ['cheer'] as const : [])];
}
/** Does something with this move from here on; with null, with none. */
export const setMove = (texts: Texts, g: Game, kind: string, names: readonly string[], what: Doing, move: string | null): Patch => changeKind(texts, kind, (k) => {
  const look = { ...k.look }, does = { ...look.does };
  delete does[what];
  // What its names say already needs no word of its own.
  if (moveFor({ ...k, look: { ...look, does } }, names, what) !== move) does[what] = move ?? '';
  if (Object.keys(does).length) look.does = does; else delete look.does;
  k.look = look;
});
/** How fast a walk or a run takes them, so that their feet stay where they are put. */
export const setPace = (texts: Texts, kind: string, move: string, pace: number): Patch => changeKind(texts, kind, (k) => { k.look = { ...k.look, moves: { ...k.look?.moves, [move]: Math.round(pace * 100) / 100 } }; });
/** How loose their long hair and skirt are; half is as usual, and not kept. */
export const setSways = (texts: Texts, kind: string, much: number): Patch => changeKind(texts, kind, (k) => { k.look = { ...k.look }; if (Math.abs(much - 0.5) > 0.001) k.look.sways = Math.round(much * 100) / 100; else delete k.look.sways; });
export const setStiff = (texts: Texts, kind: string, stiff: boolean): Patch => changeKind(texts, kind, (k) => { k.look = { ...k.look }; if (stiff) k.look.stiff = true; else delete k.look.stiff; });
