/**
 * Flat games: one upright sheet seen from the side, painted square by square (`flat.json`, which the engine reads in
 * crates/mobius-play/world/src/flat.rs), with what is drawn standing on it and layers near and far. Everything else about
 * such a game is as in any other, so what is here is only what those files say and the changes made to them.
 */
import { FIRST, changeFile, changeKind, freeName, tidy, type Game, type Kind, type Patch, type Texts, type Thing } from './play-format';

/** Drawings of one size side by side in one picture, from the left. `paint` is what it is called in Paint, where it is drawn. */
export interface Strip { picture: string; drawings?: number; a_second?: number; paint?: string }
/** What one looks like that is drawn: how large it is in metres, and the drawings of each thing it does. */
export interface Drawing { wide: number; high: number; moves: Record<string, Strip> }
/** A picture of a patch of ground with its edges, so many squares along and down. */
export interface Tiles { picture: string; squares?: [number, number]; paint?: string }
/** What lies behind the game, or before it. */
export interface Layer { name: string; picture: string; away: number; high: number; low?: number; along?: number; once?: boolean; paint?: string }
export interface Sheet { version: number; letters: Record<string, string>; left?: number; low?: number; rows: string[]; layers?: Layer[] }
/** What was painted or taken away in one go: squares along and up. */
export interface Painted { kind: string | null; squares: [number, number][] }

const EMPTY: Sheet = { version: 1, letters: {}, rows: [] };
const fileOf = (level: string) => `${level === FIRST ? '' : `levels/${level}/`}flat.json`;
const sheetOf = (texts: Texts, level: string): Sheet => { const t = texts[fileOf(level)]; return t === undefined ? EMPTY : { ...EMPTY, ...JSON.parse(t) as Partial<Sheet> }; };
/** The level whose layers are seen in this one: its own, or those of the first. */
const layersIn = (texts: Texts, level: string): string => (level !== FIRST && sheetOf(texts, level).layers?.length ? level : FIRST);
export const layersOf = (texts: Texts, level: string): readonly Layer[] => { try { return sheetOf(texts, layersIn(texts, level)).layers ?? []; } catch { return []; } };
export const isFlat = (g: Game): boolean => g.file.flat !== undefined;

/** As such a file is read best: the rows under each other, so that the level is seen in them. */
function written(s: Sheet): string {
  const some = (all: readonly unknown[]) => (all.length ? `[\n  ${all.map((x) => JSON.stringify(x)).join(',\n  ')}\n ]` : '[]');
  return `{\n ${[`"version": ${s.version}`, `"letters": ${JSON.stringify(s.letters)}`, `"left": ${s.left ?? 0}`, `"low": ${s.low ?? 0}`, `"rows": ${some(s.rows)}`, ...(s.layers?.length ? [`"layers": ${some(s.layers)}`] : [])].join(',\n ')}\n}\n`;
}

// ---- The ground --------------------------------------------------------------------------------------------------------

/** The kinds of ground there are to paint with: what one stands on first, then ledges, then what is climbed. */
export const grounds = (g: Game): string[] => {
  const rank = (k: Kind) => (k.body?.climb ? 2 : k.body?.from_below ? 1 : 0);
  return [...g.kinds].filter(([, k]) => k.look?.ground).sort(([, a], [, b]) => rank(a) - rank(b)).map(([id]) => id);
};
/** Ground one stands on that is solid all through, rather than a ledge or a ladder. */
export const isSolid = (g: Game, kind: string): boolean => { const b = g.kinds.get(kind)?.body; return !b?.climb && !b?.from_below; };

const EASY = '#%@&$*+~=|^oxABCDEFGHIJKLMNPQRSTUVWXYZabcdefghijklmnpqrstuvwyz';
const isNothing = (c: string | undefined) => c === undefined || c === '.' || c === ' ';
/** The level with what was painted in it. Its map grows as far as it has to, and is no larger than what is there. */
export function paintSquares(texts: Texts, level: string, { kind, squares }: Painted): Patch {
  const s = sheetOf(texts, level), letters = { ...s.letters };
  let letter = Object.entries(letters).find(([, k]) => k === kind)?.[0];
  if (kind !== null && letter === undefined) { letter = [...EASY].find((c) => !(c in letters)); if (!letter) return {}; letters[letter] = kind; }
  const at = new Map<number, Map<number, string>>();
  const row = (z: number) => { const had = at.get(z); if (had) return had; const made = new Map<number, string>(); at.set(z, made); return made; };
  s.rows.forEach((text, n) => [...text].forEach((c, i) => { if (!isNothing(c)) row((s.low ?? 0) + s.rows.length - 1 - n).set((s.left ?? 0) + i, c); }));
  for (const [x, z] of squares) if (kind === null) at.get(z)?.delete(x); else row(z).set(x, letter!);
  const full = [...at].filter(([, r]) => r.size), all = full.flatMap(([, r]) => [...r.keys()]);
  if (!full.length) return { [fileOf(level)]: written({ ...s, letters, left: 0, low: 0, rows: [] }) };
  const many = (of: readonly number[], from: (a: number, b: number) => number) => of.reduce((a, b) => from(a, b)), zs = full.map(([z]) => z);
  // It begins where it began as long as it can, so that a change is seen as the small thing it is.
  const [left, right, low, high] = [Math.min(s.left ?? 0, many(all, Math.min)), many(all, Math.max), many(zs, Math.min), many(zs, Math.max)];
  const rows = Array.from({ length: high - low + 1 }, (_, n) => { const r = at.get(high - n); return Array.from({ length: right - left + 1 }, (_x, i) => r?.get(left + i) ?? '.').join(''); });
  return { [fileOf(level)]: written({ ...s, letters, left, low, rows }) };
}
/** The map of a new level: that of another, or only the ground one starts on. */
export function levelSheet(texts: Texts, g: Game, from: string, to: string, empty: boolean): Patch {
  if (!isFlat(g)) return {};
  const s = sheetOf(texts, from), bare = { ...s, layers: from === FIRST ? [] : s.layers ?? [] };
  if (!empty) return { [fileOf(to)]: written(bare) };
  const start = g.levels.find((l) => l.id === from)?.start ?? g.file.start, wide = g.file.flat?.square ?? 1, [x, z] = [Math.floor(start[0] / wide), Math.round(start[2] / wide) - 1];
  const kind = grounds(g).find((k) => isSolid(g, k));
  if (!kind) return {};
  const squares = Array.from({ length: 20 * 4 }, (_, i): [number, number] => [x - 4 + (i % 20), z - Math.floor(i / 20)]);
  return { [fileOf(to)]: paintSquares({ [fileOf(to)]: written({ ...bare, rows: [] }) }, to, { kind, squares })[fileOf(to)]! };
}

// ---- Near and far ------------------------------------------------------------------------------------------------------

/** The layers as they lie, furthest first, each with its number in the file, which is how the engine calls it. */
export const farToNear = (all: readonly Layer[]): { n: number; layer: Layer }[] => all.map((layer, n) => ({ n, layer })).sort((a, b) => b.layer.away - a.layer.away || a.n - b.n);
export function changeLayers(texts: Texts, level: string, change: (all: Layer[]) => void): Patch {
  const at = layersIn(texts, level), s = structuredClone(sheetOf(texts, at)), all = s.layers ?? [];
  change(all);
  return { [fileOf(at)]: written({ ...s, layers: all }) };
}
export const AWAY: readonly { id: string; words: string; shown: string; away: number }[] = [
  { id: 'before', words: 'before the game', shown: 'before the game', away: -5 }, { id: 'near', words: 'close behind the game', shown: 'close behind the game', away: 8 },
  { id: 'behind', words: 'behind the game', shown: 'behind the game', away: 40 }, { id: 'far', words: 'far away', shown: 'far away', away: 250 }, { id: 'sky', words: 'as far as the sky', shown: 'as far as the sky', away: 900 },
];
export const awayOf = (away: number) => AWAY.find((a) => a.id === (away < 0 ? 'before' : away < 20 ? 'near' : away < 120 ? 'behind' : away < 600 ? 'far' : 'sky'))!;
/** How far off the one who looks is from the game. */
export const eyeOf = (g: Game): number => g.file.camera?.back ?? 17;
/** How fast it goes by, beside the game itself. */
export function passes(g: Game, away: number): string {
  const by = eyeOf(g) / Math.max(1, eyeOf(g) + away);
  if (by > 1.05) return by < 1.7 ? 'a little faster than it' : 'much faster than it';
  const near: [number, string][] = [[0.8, 'almost as fast as it'], [0.58, 'two thirds as fast'], [0.42, 'half as fast'], [0.29, 'a third as fast'], [0.17, 'a quarter as fast'], [0.06, 'slowly']];
  return near.find(([least]) => by >= least)?.[1] ?? 'hardly at all';
}

// ---- What is drawn -----------------------------------------------------------------------------------------------------

/** What one can be seen doing, in the order of its card. */
const DOES: readonly (readonly [RegExp, string])[] = [[/^(stand|idle)$/, 'Stands'], [/^walk$/, 'Walks'], [/^run$/, 'Runs'], [/^(jump|rise)$/, 'Jumps'], [/^(fall|drop)$/, 'Falls'], [/^climb$/, 'Climbs'], [/^cheer$/, 'Cheers'], [/^lit$/, 'Once it is lit']];
const rankOf = (move: string) => { const i = DOES.findIndex(([is]) => is.test(move)); return i < 0 ? DOES.length : i; };
export const moveName = (move: string): string => DOES[rankOf(move)]?.[1] ?? move.charAt(0).toUpperCase() + move.slice(1).replace(/[-_]/g, ' ');
export const movesOf = (k: Kind | undefined): [string, Strip][] => Object.entries(k?.look?.drawn?.moves ?? {}).sort(([a], [b]) => rankOf(a) - rankOf(b));
/** What it does that has no drawings of its own yet: only what one that goes about can do. */
export const movesLeft = (g: Game, kind: string): string[] => {
  const k = g.kinds.get(kind), has = new Set(Object.keys(k?.look?.drawn?.moves ?? {}).map(rankOf)), you = kind === g.file.play;
  return (you ? ['stand', 'run', 'jump', 'fall', 'climb', 'cheer'] : k?.mind ? ['stand', 'walk'] : []).filter((m) => !has.has(rankOf(m)));
};
/** "6 drawings, 12 a second". */
export const stripWords = (s: Strip): string => { const n = s.drawings ?? 1; return n === 1 ? '1 drawing' : `${n} drawings, ${Math.round((s.a_second ?? 8) * 10) / 10} a second`; };
export const setStrip = (texts: Texts, kind: string, move: string, to: Partial<Strip>): Patch => changeKind(texts, kind, (k) => {
  const all = k.look?.drawn?.moves;
  if (!all) return;
  const now = { ...all[move], ...to } as Strip;
  if ((now.drawings ?? 1) === 1) { delete now.drawings; delete now.a_second; }
  all[move] = now;
});
export const JUMPS: Readonly<Record<string, string>> = { 1: 'jumps once', 2: 'jumps twice', 3: 'jumps three times' };
export const PACE: readonly { id: string; words: string; speed: number }[] = [{ id: 'walks', words: 'walks', speed: 3 }, { id: 'runs', words: 'runs', speed: 6 }, { id: 'races', words: 'races', speed: 9.5 }];
export const paceOf = (speed: number) => PACE.reduce((a, b) => (Math.abs(b.speed - speed) < Math.abs(a.speed - speed) ? b : a));
export const setMoves = (texts: Texts, to: NonNullable<Game['file']['moves']>): Patch => changeFile(texts, (f) => { f.moves = { ...f.moves, ...to }; });

/** A picture becomes a thing of its own that stands in the game, so high. */
export function drawnKind(g: Game, name: string, picture: string, ratio: number): { kind: string; patch: Patch } {
  const kind = freeName(name, (n) => g.kinds.has(n)), high = 1.5, near = (n: number) => Math.round(n * 100) / 100;
  return { kind, patch: { [`kinds/${kind}.json`]: `${JSON.stringify({ version: 1, name, look: { drawn: { wide: near(high * ratio), high, moves: { stand: { picture } } } } }, null, 1)}\n` } };
}
/** Where a new one stands: a little further on, on the sheet. */
export const beside = (from: Thing['at'], by: number): Thing['at'] => tidy([from[0] + by, 0, from[2]]);
/** What is painted in Paint for this game: each picture by the name it has there. */
export function painted(g: Game, texts: Texts): { name: string; picture: string; to: (patch: Partial<Strip>) => (texts: Texts) => Patch }[] {
  const kinds = [...g.kinds].flatMap(([id, k]) => [
    ...movesOf(k).filter(([, s]) => s.paint).map(([move, s]) => ({ name: s.paint!, picture: s.picture, to: (p: Partial<Strip>) => (t: Texts) => setStrip(t, id, move, p) })),
    ...(k.look?.ground?.paint ? [{ name: k.look.ground.paint, picture: k.look.ground.picture, to: (p: Partial<Strip>) => (t: Texts) => changeKind(t, id, (n) => { if (p.picture) n.look!.ground!.picture = p.picture; }) }] : []),
  ]);
  const layers = layersOf(texts, g.level).flatMap((l, n) => (l.paint ? [{ name: l.paint, picture: l.picture, to: (p: Partial<Strip>) => (t: Texts) => changeLayers(t, g.level, (all) => { if (p.picture && all[n]) all[n].picture = p.picture; }) }] : []));
  return [...kinds, ...layers];
}
