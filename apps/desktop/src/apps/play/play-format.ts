/**
 * A game's files as the Play app reads and changes them (docs/agent/play.md says what each holds; the engine's own
 * reading is crates/mobius-play/world/src/files.rs, which has the last word on whether a game is right). A change is
 * the few files it touches, so what else is in them stays as it was written, and undo puts just those back.
 */
import { withSteps } from '@mobius/shared';
export type Texts = Readonly<Record<string, string>>;
/** Files changed: their new text, or null for one taken away. */
export type Patch = Record<string, string | null>;
export type V3 = [number, number, number];

export interface Thing { id: string; kind: string; at: V3; turn?: V3; size?: number; travels?: { by: V3; seconds: number } }
export interface Kind { name: string; look?: { objects?: { material?: { colour?: string } }[]; light?: unknown }; body?: { as?: 'stays' | 'falls' | 'nothing'; near?: number } }
export type When = { touches: { what: string; first_time?: boolean } } | { counted: { what: string; reaches: number } } | { all_lit: string } | { falls_below: number };
export type Do = 'go_back' | 'win' | { light: string } | { dark: string } | { vanish: string } | { play: string } | { count: string } | { say: string };
export interface Rule { when: When; do: Do[] }
export interface Sky { top?: string; middle?: string; horizon?: string; below?: string; strength?: number; clear?: number; sun?: { from?: number; height?: number; colour?: string; strength?: number } }
export interface GameFile { name: string; play: string; start: V3; facing?: number; moves?: { speed?: number; jump?: number }; camera?: { back?: number; down?: number; wide?: number }; sky?: Sky; square?: number; music?: string }
export interface Game { file: GameFile; kinds: ReadonlyMap<string, Kind>; /** Each with the file it is in. */ things: readonly (Thing & { in: string })[]; rules: readonly Rule[]; sounds: readonly string[] }

const read = <T,>(texts: Texts, path: string): T => { try { return JSON.parse(texts[path] ?? '') as T; } catch { throw new Error(`${path === 'game.json' ? 'This game' : path} could not be read.`); } };
const inside = (paths: readonly string[], folder: string) => paths.filter((p) => p.startsWith(`${folder}/`) && p.endsWith('.json')).sort();

/** The game its files say, or why they cannot be read. `sounds` are the names of the sounds beside it. */
export function readGame(texts: Texts, data: readonly string[] = []): Game | { problem: string } {
  try {
    const paths = Object.keys(texts), file = read<GameFile>(texts, 'game.json');
    if (typeof file?.play !== 'string' || !Array.isArray(file.start)) return { problem: 'This is not a game.' };
    return {
      file,
      kinds: new Map(inside(paths, 'kinds').map((p) => [p.slice('kinds/'.length, -'.json'.length), read<Kind>(texts, p)])),
      things: inside(paths, 'squares').flatMap((p) => (read<{ things?: Thing[] }>(texts, p).things ?? []).map((t) => ({ ...t, in: p }))),
      rules: texts['rules.json'] === undefined ? [] : read<{ rules?: Rule[] }>(texts, 'rules.json').rules ?? [],
      sounds: data.filter((p) => p.startsWith('sounds/')).map((p) => p.slice('sounds/'.length).replace(/\.[^.]+$/, '')).sort(),
    };
  } catch (e) { return { problem: (e as Error).message }; }
}

/** As these files are written: a line a member, and lists of plain values on one line. */
export function written(value: unknown, deep = 0): string {
  const pad = ' '.repeat(deep + 1), end = `\n${' '.repeat(deep)}`;
  if (Array.isArray(value)) return value.every((v) => typeof v !== 'object' || v === null) ? JSON.stringify(value) : `[\n${value.map((v) => pad + written(v, deep + 1)).join(',\n')}${end}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const members = Object.entries(value).filter(([, v]) => v !== undefined);
  return members.length ? `{\n${members.map(([k, v]) => `${pad}${JSON.stringify(k)}: ${written(v, deep + 1)}`).join(',\n')}${end}}` : '{}';
}
/** A list of things or rules: a line each, so two people's changes to different ones stand side by side. */
const lines = (name: string, all: readonly unknown[]) => `{"version":1,"${name}":[${all.length ? `\n ${all.map((x) => JSON.stringify(x)).join(',\n ')}\n` : ''}]}\n`;
const bare = ({ in: _, ...t }: Thing & { in?: string }): Thing => t;

const SQUARE = 64;
/** The file a thing is in: that of the square it stands in. */
export const squareOf = (g: Game, at: V3): string => { const wide = g.file.square ?? SQUARE; return `squares/${Math.floor(at[0] / wide)}_${Math.floor(at[1] / wide)}.json`; };
const near = (n: number) => Math.round(n * 1000) / 1000 + 0;
export const tidy = (at: readonly number[]): V3 => [near(at[0] ?? 0), near(at[1] ?? 0), near(at[2] ?? 0)];

/** Every thing's place in the files after `all` is what there is: only the squares that differ. */
function squares(g: Game, all: readonly Thing[], keep: ReadonlyMap<string, string>): Patch {
  const now = new Map<string, Thing[]>();
  // A thing that did not move stays in the file it is in, even one written in another square's.
  for (const t of all) { const to = keep.get(t.id) ?? squareOf(g, t.at); now.set(to, [...(now.get(to) ?? []), t]); }
  const was = new Map<string, Thing[]>();
  for (const t of g.things) was.set(t.in, [...(was.get(t.in) ?? []), bare(t)]);
  const patch: Patch = {};
  for (const path of new Set([...was.keys(), ...now.keys()])) {
    const next = lines('things', now.get(path) ?? []);
    if (next !== lines('things', was.get(path) ?? [])) patch[path] = now.has(path) ? next : null;
  }
  return patch;
}
export function changeThing(g: Game, id: string, to: Partial<Omit<Thing, 'id' | 'kind'>>): Patch {
  const keep = new Map(g.things.filter((t) => t.id !== id || !to.at).map((t) => [t.id, t.in]));
  return squares(g, g.things.map((t) => { if (t.id !== id) return bare(t); const next = { ...bare(t), ...to }; for (const k of ['turn', 'size', 'travels'] as const) if (next[k] === undefined) delete next[k]; return next; }), keep);
}
const inPlace = (g: Game) => new Map(g.things.map((t) => [t.id, t.in]));
export const removeThing = (g: Game, id: string): Patch => squares(g, g.things.filter((t) => t.id !== id).map(bare), inPlace(g));
/** One more of a kind; answers the file change and the name it was given. */
export function addThing(g: Game, thing: Omit<Thing, 'id'>): { id: string; patch: Patch } {
  const taken = new Set(g.things.map((t) => t.id));
  let n = g.things.filter((t) => t.kind === thing.kind).length + 1;
  while (taken.has(`${thing.kind}-${n}`)) n++;
  const id = `${thing.kind}-${n}`;
  return { id, patch: squares(g, [...g.things.map(bare), { id, ...thing, at: tidy(thing.at) }], inPlace(g)) };
}
export const changeRules = (rules: readonly Rule[]): Patch => ({ 'rules.json': lines('rules', rules) });
export function changeFile(texts: Texts, change: (file: GameFile) => void): Patch {
  const file = JSON.parse(texts['game.json']!) as GameFile;
  change(file);
  return { 'game.json': `${written(file)}\n` };
}
export function apply(texts: Texts, patch: Patch): Texts {
  const next: Record<string, string> = { ...texts };
  for (const [path, text] of Object.entries(patch)) if (text === null) delete next[path]; else next[path] = text;
  return next;
}
/** What takes `patch` back again. */
export const undoing = (texts: Texts, patch: Patch): Patch => Object.fromEntries(Object.keys(patch).map((path) => [path, texts[path] ?? null]));
/** What makes `was` into `now`. */
export const between = (was: Texts, now: Texts): Patch => Object.fromEntries([...new Set([...Object.keys(was), ...Object.keys(now)])].filter((p) => was[p] !== now[p]).map((p) => [p, now[p] ?? null]));

// ---- In words --------------------------------------------------------------------------------------------------------

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const nameOf = (g: Game, kind: string): string => g.kinds.get(kind)?.name ?? cap(kind.replace(/-/g, ' '));
/** "Lanterns", "Bushes", "Berries". */
export const several = (name: string): string => (/(s|x|z|ch|sh)$/i.test(name) ? `${name}es` : /[^aeiou]y$/i.test(name) ? `${name.slice(0, -1)}ies` : `${name}s`);
const a = (name: string) => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${lower(name)}`;
/** All of one kind, in the order of their numbers. */
export const ofKind = (g: Game, kind: string) => g.things.filter((t) => t.kind === kind).sort((x, y) => x.id.localeCompare(y.id, 'en', { numeric: true }));
export const howMany = (g: Game, kind: string): number => g.things.filter((t) => t.kind === kind).length;
/** A kind as one thing of the game or all of them: "the lighthouse", "all lanterns". */
const those = (g: Game, kind: string) => (howMany(g, kind) === 1 ? `the ${lower(nameOf(g, kind))}` : `all ${lower(several(nameOf(g, kind)))}`);

export function whenWords(g: Game, when: When): string {
  const you = `the ${lower(nameOf(g, g.file.play))}`;
  if ('touches' in when) return `When ${you} ${when.touches.first_time ? 'first ' : ''}touches ${howMany(g, when.touches.what) === 1 ? `the ${lower(nameOf(g, when.touches.what))}` : a(nameOf(g, when.touches.what))}`;
  if ('counted' in when) return `When ${when.counted.what} gets to ${when.counted.reaches}`;
  if ('all_lit' in when) { const n = howMany(g, when.all_lit); return n === 1 ? `When the ${lower(nameOf(g, when.all_lit))} is lit` : `When all ${n} ${lower(several(nameOf(g, when.all_lit)))} are lit`; }
  return `When ${you} falls off`;
}
export function doWords(g: Game, does: Do): string {
  if (does === 'win') return 'You win';
  if (does === 'go_back') return 'Back to the last firm ground';
  const [what, of] = Object.entries(does)[0] as [string, string];
  const one = of === 'it' || howMany(g, of) === 1, it = cap(of === 'it' ? 'it' : those(g, of));
  switch (what) {
    case 'light': return `${it} ${one ? 'lights' : 'light'} up`;
    case 'dark': return `${it} ${one ? 'goes' : 'go'} dark`;
    case 'vanish': return `${it} ${one ? 'disappears' : 'disappear'}`;
    case 'play': return `${cap(of)} plays`;
    case 'count': return `Adds one to ${of}`;
    default: return `Says “${of}”`;
  }
}
/** Whether a rule has to do with a kind of thing. */
export const ruleIsAbout = (rule: Rule, kind: string): boolean => ('touches' in rule.when && rule.when.touches.what === kind) || ('all_lit' in rule.when && rule.when.all_lit === kind) || rule.do.some((d) => typeof d === 'object' && !('play' in d) && !('say' in d) && !('count' in d) && Object.values(d)[0] === kind);

/** What there is in a game, as its list has it: who you play, what the rules are about, and the rest of the world. */
export function listed(g: Game): { you: string; find: string[]; world: string[] } {
  const there = [...new Set(g.things.map((t) => t.kind))].filter((k) => k !== g.file.play);
  const find = there.filter((k) => g.rules.some((r) => ruleIsAbout(r, k)));
  return { you: g.file.play, find, world: there.filter((k) => !find.includes(k)).sort((x, y) => nameOf(g, x).localeCompare(nameOf(g, y))) };
}

/** How a game differs from what it was, in a few sentences, the most telling first. */
export function differences(was: Game, now: Game): string[] {
  const out: string[] = [];
  const meters = (n: number) => `${near(n)} m`;
  const number = (what: string, x: number | undefined, y: number | undefined, unit: (n: number) => string) => { if (x !== undefined && y !== undefined && x !== y) out.push(`${what} is now ${unit(y)}, was ${unit(x)}`); };
  number('Jump', was.file.moves?.jump, now.file.moves?.jump, meters);
  number('Speed', was.file.moves?.speed, now.file.moves?.speed, (n) => `${meters(n)} a second`);
  if (JSON.stringify(was.file.sky) !== JSON.stringify(now.file.sky)) out.push('The light is different');
  if (JSON.stringify(was.file.camera) !== JSON.stringify(now.file.camera)) out.push('It is seen from another place');
  if (was.file.music !== now.file.music) out.push(now.file.music ? `The music is ${lower(cap(now.file.music))}` : 'The music is gone');
  const kinds = new Set([...was.things, ...now.things].map((t) => t.kind));
  const counted = (n: number, kind: string, g: Game) => `${n} ${lower(n === 1 ? nameOf(g, kind) : several(nameOf(g, kind)))}`;
  for (const kind of kinds) { const by = howMany(now, kind) - howMany(was, kind); if (by) out.push(by > 0 ? `${counted(by, kind, now)} added` : `${counted(-by, kind, was)} taken away`); }
  const before = new Map(was.things.map((t) => [t.id, JSON.stringify(bare(t))]));
  const moved = now.things.filter((t) => before.has(t.id) && before.get(t.id) !== JSON.stringify(bare(t))).length;
  if (moved) out.push(moved === 1 ? 'One thing moved' : `${moved} things moved`);
  for (const [id, kind] of now.kinds) { const old = was.kinds.get(id); if (old && JSON.stringify(old) !== JSON.stringify(kind)) out.push(`${kind.name} is different`); }
  const rules = (g: Game) => new Set(g.rules.map((r) => JSON.stringify(r)));
  const [had, has] = [rules(was), rules(now)], other = Math.max([...has].filter((r) => !had.has(r)).length, [...had].filter((r) => !has.has(r)).length);
  if (other) out.push(other === 1 ? 'One rule is different' : `${other} rules are different`);
  if (was.file.play !== now.file.play) out.push(`You play the ${lower(nameOf(now, now.file.play))}`);
  return out;
}

// ---- Light -----------------------------------------------------------------------------------------------------------

/** The light of a time of day. The evening is Lantern Island's own. */
export const LIGHTS: readonly { id: string; name: string; sky: Sky }[] = [
  { id: 'morning', name: 'Morning', sky: { top: '#7fa8dc', middle: '#c9d6e6', horizon: '#ffe3c4', below: '#b9c2cf', strength: 0.9, clear: 260, sun: { from: 60, height: 22, colour: '#ffe2bd', strength: 0.95 } } },
  { id: 'day', name: 'Day', sky: { top: '#4f8fd6', middle: '#9cc5ec', horizon: '#e4eff6', below: '#c3d2dc', strength: 1, clear: 400, sun: { from: 220, height: 50, colour: '#fff3e0', strength: 1 } } },
  { id: 'evening', name: 'Evening', sky: { top: '#3d5cae', middle: '#a98fd0', horizon: '#ffc08e', below: '#5f58a6', strength: 0.8, clear: 210, sun: { from: 215, height: 19, colour: '#ffc58f', strength: 1 } } },
  { id: 'night', name: 'Night', sky: { top: '#0b1230', middle: '#1c2850', horizon: '#3a4a78', below: '#151b36', strength: 0.7, clear: 180, sun: { from: 140, height: 40, colour: '#a9bdf0', strength: 0.4 } } },
];
export const lightOf = (sky: Sky | undefined): string | null => LIGHTS.find((l) => l.sky.top === sky?.top && l.sky.horizon === sky?.horizon)?.id ?? null;

// ---- What Mobius is asked --------------------------------------------------------------------------------------------

/** The person's own words, which are what the chat shows, and only what the guide (docs/agent/play.md) cannot know after them. */
export const makePrompt = (words: string): string => withSteps(`Make a game: ${words.trim()}`, 'The game is for Play. Read skills.read app:play first and work in its order. Put it in play/Games/ under a short name of its own.');
export function changePrompt(words: string, path: string, g: Game, chosen: string | null): string {
  const winnable = g.rules.some((r) => r.do.includes('win'));
  return withSteps(words.trim(), `In the game play/${path}${chosen ? `, about ${chosen}` : ''}. Read skills.read app:play first, change only what was asked, and use play.check at the end${winnable ? ', and play.try if what has to be reached is different' : ''}.`);
}
