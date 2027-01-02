/**
 * A game's files as the Play app reads and changes them (docs/agent/play.md says what each holds; the engine's own
 * reading is crates/mobius-play/world/src/files.rs, which has the last word on whether a game is right). A change is
 * the few files it touches, so what else is in them stays as it was written, and undo puts just those back.
 */
import { withSteps } from '@mobius/shared';
import { materialsOf, partsIn, type Recipe } from './play-makers';
import { surfaceOf } from './play-surfaces';
import type { Drive, Race } from './play-drive';
import type { Can, Feel, Health, Moment, Piece } from './play-fight';
import type { Drawing, Tiles } from './play-flat';
import { settle, type Held } from './play-hold';
import type { Voice } from './play-voices';
export type Texts = Readonly<Record<string, string>>;
/** Files changed: their new text, or null for one taken away. */
export type Patch = Record<string, string | null>;
export type V3 = [number, number, number];

/** One stroke of a brush on the ground (the engine's `Stroke`, ground.rs), in the metres of the thing it is on. */
export interface Stroke { do: 'raise' | 'lower' | 'smooth' | 'path' | 'grass' | 'water' | 'road'; along: [number, number][]; wide?: number; by?: number; /** Of a road: whether it ends where it begins, what it is made of, and the race along it. */ round?: boolean; of?: 'asphalt' | 'dirt' | 'gravel'; race?: Race }
/** What the brush did: the stroke, and where what rests on that ground and the start of the level are now. */
export interface Shaped { id: string; stroke: Stroke; moved: { id: string; at: V3 }[]; start: V3 | null }
export interface Thing { id: string; kind: string; at: V3; turn?: V3; size?: number; travels?: { by: V3; seconds: number }; /** The places it walks to in turn, from its own. */ round?: V3[]; /** What was shaped of its ground, stroke by stroke. */ ground?: Stroke[]; /** What holds it: a hinge, a rope, or something it is fixed to. */ held?: Held }
/** What one that moves by itself does (the engine's `Mind`, files.rs). */
export interface Mind { alone?: 'round' | 'stands' | 'wanders'; sees?: number; then?: 'chases' | 'flees' | 'follows' | 'talks' | 'throws' | 'calls' | 'nothing'; after?: 'goes_home' | 'stays_there'; speed?: number; says?: string[]; throws?: string }
export interface Kind { name: string; mind?: Mind; /** What they sound like when they say something (play-voices.ts). */ voice?: Voice; look?: { /** Someone made in the person maker (play-people.ts): their model is made from this. */ person?: unknown; objects?: { name?: string; kind?: string; at?: V3; turn?: V3; scale?: V3; smooth?: boolean; modifiers?: unknown[]; material?: { colour?: string; rough?: number; metal?: number; emit?: number; picture?: string; across?: number; /** A surface it is made of (play-surfaces.ts), how it lies, and a color over it. */ made_of?: string; bumps?: number; shine?: number; tint?: string }; lit?: { colour?: string; emit?: number } }[]; /** Made by rule, in place of objects (play-makers.ts). */ made?: Recipe; model?: string; moves?: Record<string, number>; /** Which of its moves is for what, where their names do not say; and whether only they move it. */ does?: Record<string, string>; stiff?: boolean; /** How loose their long hair and skirt are, 0 to 1; not said is half. */ sways?: number; /** How they feel from the start (play-moods.ts). */ mood?: string; /** How someone with bones moves (play-ways.ts), in place of their model's own moves for it. */ way?: string; light?: unknown; /** In a flat game: what is drawn of it, or what it is painted with as ground. */ drawn?: Drawing; ground?: Tiles }; body?: { as?: 'stays' | 'falls' | 'nothing'; near?: number; solid?: unknown[]; kg?: number; /** What it sounds like underfoot. */ ground?: string; from_below?: boolean; climb?: boolean }; /** It goes on wheels. */ drive?: Drive; /** How often it can be hurt; what it can do by a key, when it is who you play; and what one sees and hears of it. */ hearts?: Health; can?: Can[]; feels?: Partial<Record<Moment, Feel>> }
export type When = { touches: { what: string; first_time?: boolean } } | { counted: { what: string; reaches: number } } | { all_lit: string } | { falls_below: number } | { lands_on: string } | { sees: string } | { every: number } | { hits: string } | { runs_out: string } | { pressed: string } | { finishes: number } | { lit: string } | { hearts_left: number } | { chance: number };
export type Do = 'go_back' | 'back_to_start' | 'keep' | 'lose_heart' | 'gain_heart' | 'win' | { go_to: string } | { light: string } | { dark: string } | { vanish: string } | { play: string } | { count: string } | { say: string } | 'shake' | { take: { what: string; how_many: number } } | { runs_away: string } | { make: { what: string; at?: string; most?: number } } | { hurt: string } | { feels: { who: string; mood: string } } | { speaks: { who: string; words: string } } | { wait: number } | { run: string } | { choose: { if: When; yes?: Do[]; no?: Do[] } };
export interface Rule { /** The level it is for; without one, all of them. */ in?: string; when: When; /** Only while this is so as well. */ if?: When; do: Do[] }
/** A sky made by rule: its time of day in hours, its clouds (how much they cover, how tall and how low they are in km), thin ones high up, haze and wind, each 0 to 1, and a number that makes them others. */
export interface MadeSky { time?: number; clouds?: number; tall?: number; low?: number; thin?: number; haze?: number; wind?: number; seed?: number }
export interface Sky { /** Made by rule; what is not said is as usual. */ made?: MadeSky; /** A photographed sky, by its name; what is not said is as in its picture. */ real?: string; top?: string; middle?: string; horizon?: string; below?: string; strength?: number; clear?: number; /** What is lit lights what is round it, unless this says no. */ bounces?: boolean; sun?: { from?: number; height?: number; colour?: string; strength?: number } }
/** Where a game is seen from, with how far off that usually is, and how near and far it can be set. */
export type View = 'behind' | 'above' | 'side' | 'eyes';
export const VIEWS: readonly { id: View; name: string; back: number; from: number; to: number; words: string }[] = [
  { id: 'behind', name: 'From behind', back: 7.5, from: 2, to: 25, words: 'back' },
  { id: 'above', name: 'From above', back: 15, from: 5, to: 50, words: 'up' },
  { id: 'side', name: 'From the side', back: 13, from: 4, to: 40, words: 'away' },
  { id: 'eyes', name: 'Through their eyes', back: 0, from: 0, to: 0, words: '' },
];
export const viewOf = (f: GameFile) => VIEWS.find((v) => v.id === f.camera?.view) ?? VIEWS[0]!;
/** How wide one sees through somebody's eyes when the game does not say, from top to bottom in degrees. */
export const EYES_WIDE = 65;
/** How a game is photographed: what it does not say is as usual (play-lens.ts). */
export interface Lens { look?: string; much?: number; /** `you`, a thing's id, or so many metres off; without it everything is. */ focus?: string | number; blur?: number; /** In stops. */ bright?: number; adapts?: boolean; glow?: number; corners?: number; grain?: number; smear?: number }
export interface GameFile { name: string; play: string; start: V3; facing?: number; moves?: { speed?: number; /** How quickly they get to it (play-ways.ts). */ quick?: number; jump?: number; jumps?: number }; /** It is a flat game: one sheet seen from the side, with squares so wide. */ flat?: { square?: number; dots?: boolean }; camera?: { /** Where it is seen from; without it, from behind. */ view?: View; back?: number; down?: number; wide?: number }; lens?: Lens; sky?: Sky; square?: number; music?: string; hearts?: number; /** What is on the screen while one plays; without it, hearts and what is to be lit. */ screen?: Piece[]; /** What the place it starts in is called, when there are more. */ level?: string }
/** A place of the game: the one it starts in is the game's own, the others have a folder in `levels/`. */
export interface Level { id: string; name: string; start: V3; facing?: number; sky?: Sky; music?: string }
export const FIRST = 'first';
export interface Game { /** The game's file, with the start, sky and music of the level it is read at. */ file: GameFile; level: string; levels: readonly Level[]; kinds: ReadonlyMap<string, Kind>; /** Each with the file it is in. */ things: readonly (Thing & { in: string })[]; /** Those of every level, by its name. */ all: ReadonlyMap<string, readonly Thing[]>; rules: readonly Rule[]; sounds: readonly string[]; /** The painted ground and the layers of each level of a flat game, as their files have them. */ sheets: Texts }

const read = <T,>(texts: Texts, path: string): T => { try { return JSON.parse(texts[path] ?? '') as T; } catch { throw new Error(`${path === 'game.json' ? 'This game' : path} could not be read.`); } };
const inside = (paths: readonly string[], folder: string) => paths.filter((p) => p.startsWith(`${folder}/`) && p.endsWith('.json')).sort();

const SHEET = /^(levels\/[^/]+\/)?flat\.json$/;
const LEVEL = /^levels\/([^/]+)\/level\.json$/;
/** Where a level's own files are. */
const folderOf = (level: string) => (level === FIRST ? '' : `levels/${level}/`);

/** What every game can play without bringing it (crates/mobius-play/world/src/sounds.rs), besides the sounds of steps. */
export const SOUNDS: readonly string[] = ['break', 'button', 'checkpoint', 'coin', 'door-close', 'door-open', 'explosion', 'gem', 'hit', 'hurt', 'jump', 'land', 'locked', 'lose', 'pick-up', 'power-up', 'splash', 'swing', 'win'];
/** A sound by the name of its file, as words. */
export const soundName = (sound: string): string => cap(sound.replace(/[-_]/g, ' '));
/** The game its files say, or why they cannot be read. `sounds` are the names of the sounds beside it. */
export function readGame(texts: Texts, data: readonly string[] = [], at: string = FIRST): Game | { problem: string } {
  try {
    const paths = Object.keys(texts), file = read<GameFile>(texts, 'game.json');
    if (typeof file?.play !== 'string' || !Array.isArray(file.start)) return { problem: 'This is not a game.' };
    const levels: Level[] = [{ id: FIRST, name: file.level ?? file.name, start: file.start, ...(file.facing !== undefined && { facing: file.facing }), ...(file.sky && { sky: file.sky }), ...(file.music && { music: file.music }) },
      ...paths.filter((p) => LEVEL.test(p)).sort().map((p) => ({ id: LEVEL.exec(p)![1]!, ...read<Omit<Level, 'id'>>(texts, p) }))];
    const level = levels.find((l) => l.id === at) ?? levels[0]!;
    const standing = (id: string) => inside(paths, `${folderOf(id)}squares`).flatMap((p) => (read<{ things?: Thing[] }>(texts, p).things ?? []).map((t) => ({ ...t, in: p })));
    const all = new Map(levels.map((l) => [l.id, standing(l.id)]));
    return {
      file: { ...file, start: level.start, facing: level.facing ?? 0, ...(level.sky && { sky: level.sky }), ...(level.music && { music: level.music }) },
      level: level.id, levels, all,
      kinds: new Map(inside(paths, 'kinds').map((p) => [p.slice('kinds/'.length, -'.json'.length), read<Kind>(texts, p)])),
      things: all.get(level.id)!,
      rules: texts['rules.json'] === undefined ? [] : read<{ rules?: Rule[] }>(texts, 'rules.json').rules ?? [],
      sounds: data.filter((p) => p.startsWith('sounds/')).map((p) => p.slice('sounds/'.length).replace(/\.[^.]+$/, '')).sort(),
      sheets: Object.fromEntries(paths.filter((p) => SHEET.test(p)).sort().map((p) => { read(texts, p); return [p, texts[p]!]; })),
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
export const bare = ({ in: _, ...t }: Thing & { in?: string }): Thing => t;

const SQUARE = 64;
/** The file a thing is in: that of the square it stands in. */
export const squareOf = (g: Game, at: V3): string => { const wide = g.file.square ?? SQUARE; return `${folderOf(g.level)}squares/${Math.floor(at[0] / wide)}_${Math.floor(at[1] / wide)}.json`; };
const near = (n: number) => Math.round(n * 1000) / 1000 + 0;
export const tidy = (at: readonly number[]): V3 => [near(at[0] ?? 0), near(at[1] ?? 0), near(at[2] ?? 0)];

/** Every thing's place in the files after `all` is what there is: only the squares that differ. */
export function squares(g: Game, next: readonly Thing[], keep: ReadonlyMap<string, string>): Patch {
  // What hangs on something else goes along with it.
  const now = new Map<string, Thing[]>(), { things: all, moved } = settle(g.things.map(bare), next);
  // A thing that did not move stays in the file it is in, even one written in another square's.
  for (const t of all) { const to = (moved.has(t.id) ? undefined : keep.get(t.id)) ?? squareOf(g, t.at); now.set(to, [...(now.get(to) ?? []), t]); }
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
  return squares(g, g.things.map((t) => { if (t.id !== id) return bare(t); const next = { ...bare(t), ...to }; for (const k of ['turn', 'size', 'travels', 'round', 'held'] as const) if (next[k] === undefined) delete next[k]; return next; }), keep);
}
export const inPlace = (g: Game) => new Map(g.things.map((t) => [t.id, t.in]));
export const removeThing = (g: Game, id: string): Patch => squares(g, g.things.filter((t) => t.id !== id).map(bare), inPlace(g));
/** One more of a kind; answers the file change and the name it was given. */
export function addThing(g: Game, thing: Omit<Thing, 'id'>): { id: string; patch: Patch } {
  const taken = new Set(g.things.map((t) => t.id));
  let n = g.things.filter((t) => t.kind === thing.kind).length + 1;
  while (taken.has(`${thing.kind}-${n}`)) n++;
  const id = `${thing.kind}-${n}`;
  return { id, patch: squares(g, [...g.things.map(bare), { id, ...thing, at: tidy(thing.at) }], inPlace(g)) };
}
/** Ground shaped by one more stroke, with everything on it where it is now. */
export function shapeGround(g: Game, texts: Texts, { id, stroke, moved, start }: Shaped): Patch {
  const to = new Map(moved.map((m) => [m.id, tidy(m.at)]));
  const all = g.things.map((t) => { const b = bare(t), at = to.get(t.id); return { ...b, ...(at && { at }), ...(t.id === id && { ground: [...(t.ground ?? []), stroke] }) }; });
  return { ...squares(g, all, inPlace(g)), ...(start && changeFile(texts, (f) => { f.start = tidy(start); }, g.level)) };
}
/** What can be scattered over the ground: the trees, or the rocks, that the game has. */
export const scattered = (g: Game, what: 'trees' | 'rocks'): string[] => [...g.kinds].filter(([id, k]) => k.body?.as === 'stays' && !k.mind && (what === 'trees' ? /(^|-)(tree|pine|fir|oak|palm|birch)s?(-|$)/ : /(^|-)(rock|boulder)s?(-|$)/).test(id)).map(([id]) => id);
/** One of those kinds at each place, no two turned or sized alike. */
export function scatter(g: Game, kinds: readonly string[], spots: readonly V3[], chance: () => number = Math.random): Patch {
  const taken = new Set(g.things.map((t) => t.id)), more: Thing[] = [];
  for (const at of kinds.length ? spots : []) {
    const kind = kinds[Math.floor(chance() * kinds.length)]!;
    let n = 1;
    while (taken.has(`${kind}-${n}`)) n++;
    taken.add(`${kind}-${n}`);
    more.push({ id: `${kind}-${n}`, kind, at: tidy(at), turn: [0, 0, Math.round(chance() * 360)], size: Math.round((0.75 + chance() * 0.6) * 100) / 100 });
  }
  return squares(g, [...g.things.map(bare), ...more], inPlace(g));
}
export const changeRules = (rules: readonly Rule[]): Patch => ({ 'rules.json': lines('rules', rules) });
/** A change to how the game is played and lit: what a level has of its own is changed in that level. */
export function changeFile(texts: Texts, change: (file: GameFile) => void, level: string = FIRST): Patch {
  const file = JSON.parse(texts['game.json']!) as GameFile;
  if (level === FIRST) { change(file); return { 'game.json': `${written(file)}\n` }; }
  const path = `${folderOf(level)}level.json`, own = JSON.parse(texts[path]!) as GameFile, now = { ...structuredClone(file), ...structuredClone(own) };
  change(now);
  const patch: Patch = {};
  for (const k of ['start', 'facing', 'sky', 'music'] as const) if (JSON.stringify(now[k]) !== JSON.stringify(own[k] ?? file[k])) { if (now[k] === undefined) delete own[k]; else Object.assign(own, { [k]: now[k] }); patch[path] = `${written(own)}\n`; }
  const { name: _n, start: _s, facing: _f, sky: _k, music: _m, ...rest } = now, next = { ...file, ...rest };
  // What was taken away is not there any more; a level's own things are not the game's.
  for (const k of Object.keys(file) as (keyof GameFile)[]) if (!(k in now)) delete next[k];
  if (JSON.stringify(next) !== JSON.stringify(file)) patch['game.json'] = `${written(next)}\n`;
  return patch;
}
/** A kind's file with something in it changed. */
export function changeKind(texts: Texts, kind: string, change: (kind: Kind) => void): Patch {
  const path = `kinds/${kind}.json`, now = JSON.parse(texts[path]!) as Kind;
  change(now);
  return { [path]: `${written(now)}\n` };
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
export const several = (name: string): string => (/(s|x|z|ch|sh)$/i.test(name) ? `${name}es` : /[^aeiou]y$/i.test(name) ? `${name.slice(0, -1)}ies` : /man$/.test(name) ? `${name.slice(0, -2)}en` : `${name}s`);
const a = (name: string) => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${lower(name)}`;
/** All of one kind, in the order of their numbers. */
export const ofKind = (g: Game, kind: string) => g.things.filter((t) => t.kind === kind).sort((x, y) => x.id.localeCompare(y.id, 'en', { numeric: true }));
export const howMany = (g: Game, kind: string): number => g.things.filter((t) => t.kind === kind).length;
/** A kind as one thing of the game or all of them: "the lighthouse", "all lanterns". */
const those = (g: Game, kind: string) => (howMany(g, kind) === 1 ? `the ${lower(nameOf(g, kind))}` : `all ${lower(several(nameOf(g, kind)))}`);

/** A key as it is written on a keyboard. */
export const keyName = (key: string): string => cap(key);
/** Whether one of this kind comes after you once it sees you. */
export const comesAfter = (g: Game, kind: string): boolean => ['chases', 'calls'].includes(g.kinds.get(kind)?.mind ? g.kinds.get(kind)!.mind!.then ?? 'chases' : '');
const ORDER: Readonly<Record<number, string>> = { 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', 6: 'sixth' };
/** A rule's first words: when, and what must be so as well. */
export const ruleWords = (g: Game, r: Rule): string => `${whenWords(g, r.when)}${r.if ? `, once ${ifWords(g, r.if)}` : ''}`;
export function whenWords(g: Game, when: When): string {
  const you = `the ${lower(nameOf(g, g.file.play))}`;
  const one = (kind: string) => (howMany(g, kind) === 1 ? `the ${lower(nameOf(g, kind))}` : a(nameOf(g, kind)));
  // One that comes after you is not touched: it catches you.
  if ('touches' in when && comesAfter(g, when.touches.what)) return `When ${one(when.touches.what)} catches ${you}`;
  if ('lands_on' in when) return `When ${you} jumps on ${one(when.lands_on)}`;
  if ('sees' in when) return `When ${one(when.sees)} sees ${you}`;
  if ('touches' in when) return `When ${you} ${when.touches.first_time ? 'first ' : ''}touches ${howMany(g, when.touches.what) === 1 ? `the ${lower(nameOf(g, when.touches.what))}` : a(nameOf(g, when.touches.what))}`;
  if ('counted' in when) return `When you have ${when.counted.reaches} ${when.counted.what}`;
  if ('all_lit' in when) { const n = howMany(g, when.all_lit); return n === 1 ? `When the ${lower(nameOf(g, when.all_lit))} is lit` : `When all ${n} ${lower(several(nameOf(g, when.all_lit)))} are lit`; }
  if ('every' in when) return when.every === 1 ? 'Every second' : `Every ${when.every} seconds`;
  if ('finishes' in when) return `When you come ${when.finishes === 1 ? 'first' : `${ORDER[when.finishes] ?? `${when.finishes}th`} or better`} in the race`;
  if ('hits' in when) return `When you hit ${one(when.hits)}`;
  if ('runs_out' in when) return `When ${one(when.runs_out)} has no hearts left`;
  if ('pressed' in when) return `When you press ${keyName(when.pressed)}`;
  if ('falls_below' in when) return `When ${you} falls off`;
  return `When ${ifWords(g, when)}`;
}
/** What is asked, as it stands after "if". */
export function ifWords(g: Game, when: When): string {
  if ('counted' in when) return when.counted.reaches === 1 ? `you have any ${when.counted.what}` : `you have ${when.counted.reaches} ${when.counted.what} or more`;
  if ('lit' in when) return `${when.lit === 'it' ? 'it' : those(g, when.lit)} ${when.lit === 'it' || howMany(g, when.lit) === 1 ? 'is' : 'are'} lit`;
  if ('hearts_left' in when) return `you have ${when.hearts_left} ${when.hearts_left === 1 ? 'heart' : 'hearts'} left${when.hearts_left > 1 ? ' or fewer' : ''}`;
  if ('chance' in when) return `a ${Math.round(when.chance * 100)}% chance comes up`;
  if ('finishes' in when) return `you came ${when.finishes === 1 ? 'first' : `${ORDER[when.finishes] ?? `${when.finishes}th`} or better`}`;
  return whenWords(g, when).replace(/^When /, '');
}
export function doWords(g: Game, does: Do): string {
  if (does === 'win') return 'You win';
  if (does === 'go_back') return 'Back to the last firm ground';
  if (does === 'back_to_start') return 'Back to the start';
  if (does === 'keep') return 'Going back starts from here';
  if (does === 'lose_heart') return 'You lose a heart';
  if (does === 'gain_heart') return 'You get a heart back';
  if (does === 'shake') return 'The screen shakes';
  if ('choose' in does) return `It depends on whether ${ifWords(g, does.choose.if)}`;
  if ('take' in does) return `Takes ${does.take.how_many} from ${does.take.what}`;
  if ('run' in does) return 'Runs its code';
  if ('make' in does) { const { what, at = 'it', most } = does.make; return `${cap(a(nameOf(g, what)))} comes ${at === 'you' ? 'beside you' : at === 'it' ? 'where it was' : `from ${howMany(g, at) === 1 ? `the ${lower(nameOf(g, at))}` : `any ${lower(nameOf(g, at))}`}`}${most ? `, at most ${most} at once` : ''}`; }
  if ('hurt' in does) return `${cap(does.hurt === 'it' ? 'it' : those(g, does.hurt))} ${does.hurt === 'it' || howMany(g, does.hurt) === 1 ? 'loses' : 'lose'} a heart`;
  if ('speaks' in does) return `${does.speaks.who === 'you' ? 'You say' : `${cap(does.speaks.who === 'it' ? 'it' : nameOf(g, does.speaks.who))} says`}: “${does.speaks.words}”`;
  if ('feels' in does) { const { who, mood } = does.feels, one = who === 'it' || howMany(g, who) === 1; return `${who === 'you' ? 'You look' : `${cap(who === 'it' ? 'it' : those(g, who))} ${one ? 'looks' : 'look'}`} ${mood === 'laughing' ? 'amused' : mood}`; }
  if ('wait' in does) return `Waits ${does.wait === 1 ? 'a second' : `${does.wait} seconds`}`;
  if ('go_to' in does) return `On to ${g.levels.find((l) => l.id === does.go_to)?.name ?? does.go_to}`;
  const [what, of] = Object.entries(does)[0] as [string, string];
  const one = of === 'it' || howMany(g, of) === 1, it = cap(of === 'it' ? 'it' : those(g, of));
  switch (what) {
    case 'light': return `${it} ${one ? 'lights' : 'light'} up`;
    case 'dark': return `${it} ${one ? 'goes' : 'go'} dark`;
    case 'vanish': return `${it} ${one ? 'disappears' : 'disappear'}`;
    case 'runs_away': return `${it} ${one ? 'runs' : 'run'} away`;
    case 'play': return `${soundName(of)} plays`;
    case 'count': return `Adds one to ${of}`;
    default: return `Says “${of}”`;
  }
}
/** Every step of a list, those inside choices too. */
export const everyDo = (list: readonly Do[]): Do[] => list.flatMap((d) => (typeof d === 'object' && 'choose' in d ? [d, ...everyDo(d.choose.yes ?? []), ...everyDo(d.choose.no ?? [])] : [d]));
/** A list with each step that is not a choice put through `to`. */
export const mapDo = (list: readonly Do[], to: (d: Do) => Do): Do[] => list.map((d) => (typeof d === 'object' && 'choose' in d ? { choose: { ...d.choose, ...(d.choose.yes && { yes: mapDo(d.choose.yes, to) }), ...(d.choose.no && { no: mapDo(d.choose.no, to) }) } } : to(d)));
export const wins = (r: Rule): boolean => everyDo(r.do).includes('win');
/** Whether a rule has to do with a kind of thing. */
export const ruleIsAbout = (rule: Rule, kind: string): boolean => ('touches' in rule.when && rule.when.touches.what === kind) || ('lands_on' in rule.when && rule.when.lands_on === kind) || ('sees' in rule.when && rule.when.sees === kind) || ('all_lit' in rule.when && rule.when.all_lit === kind) || ('hits' in rule.when && rule.when.hits === kind) || ('runs_out' in rule.when && rule.when.runs_out === kind) || everyDo(rule.do).some((d) => typeof d === 'object' && (('make' in d && (d.make.what === kind || d.make.at === kind)) || ('hurt' in d && d.hurt === kind) || ('feels' in d && d.feels.who === kind) || ('speaks' in d && d.speaks.who === kind))) || everyDo(rule.do).some((d) => typeof d === 'object' && ('light' in d || 'dark' in d || 'vanish' in d || 'runs_away' in d) && Object.values(d)[0] === kind);

/** What there is in a game, as its list has it: who you play, what the rules are about, and the rest of the world. */
export function listed(g: Game): { you: string; who: string[]; find: string[]; world: string[] } {
  const there = [...new Set(g.things.map((t) => t.kind))].filter((k) => k !== g.file.play);
  const who = there.filter((k) => g.kinds.get(k)?.mind);
  const find = there.filter((k) => !who.includes(k) && g.rules.some((r) => ruleIsAbout(r, k)));
  return { you: g.file.play, who, find, world: there.filter((k) => !find.includes(k) && !who.includes(k)).sort((x, y) => nameOf(g, x).localeCompare(nameOf(g, y))) };
}

/** How a game differs from what it was, in a few sentences, the most telling first. */
export function differences(was: Game, now: Game): string[] {
  const out: string[] = [];
  const meters = (n: number) => `${near(n)} m`;
  const number = (what: string, x: number | undefined, y: number | undefined, unit: (n: number) => string) => { if (x !== undefined && y !== undefined && x !== y) out.push(`${what} is now ${unit(y)}, was ${unit(x)}`); };
  number('Jump', was.file.moves?.jump, now.file.moves?.jump, meters);
  number('Speed', was.file.moves?.speed, now.file.moves?.speed, (n) => `${meters(n)} a second`);
  if (JSON.stringify(was.file.sky) !== JSON.stringify(now.file.sky)) out.push('The light is different');
  if (JSON.stringify(was.file.camera) !== JSON.stringify(now.file.camera)) out.push(viewOf(was.file).id === viewOf(now.file).id ? 'It is seen from another place' : `It is seen ${viewOf(now.file).name.toLowerCase()}`);
  if (was.file.music !== now.file.music) out.push(now.file.music ? `The music is ${lower(cap(now.file.music))}` : 'The music is gone');
  const everything = (g: Game) => [...g.all].flatMap(([level, things]) => things.map((t) => ({ kind: t.kind, id: `${level} ${t.id}`, is: JSON.stringify(bare(t as Thing & { in?: string })) })));
  const [had, has] = [everything(was), everything(now)], many = (all: typeof had, kind: string) => all.filter((t) => t.kind === kind).length;
  const levels = (g: Game, not: Game) => g.levels.filter((l) => !not.levels.some((x) => x.id === l.id));
  for (const l of levels(now, was)) out.push(`A new level, ${l.name}`);
  for (const l of levels(was, now)) out.push(`${l.name} is taken away`);
  const kinds = new Set([...had, ...has].map((t) => t.kind));
  const counted = (n: number, kind: string, g: Game) => `${n} ${lower(n === 1 ? nameOf(g, kind) : several(nameOf(g, kind)))}`;
  for (const kind of kinds) { const by = many(has, kind) - many(had, kind); if (by) out.push(by > 0 ? `${counted(by, kind, now)} added` : `${counted(-by, kind, was)} taken away`); }
  const before = new Map(had.map((t) => [t.id, t.is]));
  const grounds = (g: Game) => new Map([...g.all].flatMap(([level, things]) => things.filter((t) => t.ground).map((t) => [`${level} ${t.id}`, { kind: t.kind, is: JSON.stringify(t.ground) }])));
  const [lay, lies] = [grounds(was), grounds(now)];
  for (const kind of new Set([...lies, ...lay].filter(([id]) => before.has(id) && lay.get(id)?.is !== lies.get(id)?.is).map(([, l]) => l.kind))) out.push(`The ground of the ${lower(nameOf(now, kind))} is shaped`);
  const sheet = (g: Game, of: (s: { layers?: unknown }) => unknown) => JSON.stringify(Object.entries(g.sheets).map(([p, text]) => [p, of(JSON.parse(text) as { layers?: unknown })]));
  const painted = (g: Game) => sheet(g, ({ layers: _, ...ground }) => ground), layers = (g: Game) => sheet(g, (s) => s.layers ?? []);
  if (painted(was) !== painted(now)) out.push('The ground is painted another way');
  if (layers(was) !== layers(now)) out.push('What lies near and far is different');
  const at = (is: string) => JSON.stringify({ ...(JSON.parse(is) as Thing), ground: undefined });
  const moved = has.filter((t) => before.has(t.id) && at(before.get(t.id)!) !== at(t.is)).length;
  if (moved) out.push(moved === 1 ? 'One thing moved' : `${moved} things moved`);
  for (const [id, kind] of now.kinds) { const old = was.kinds.get(id); if (old && JSON.stringify(old) !== JSON.stringify(kind)) out.push(`${kind.name} is different`); }
  const rules = (g: Game) => new Set(g.rules.map((r) => JSON.stringify(r)));
  const [old, next] = [rules(was), rules(now)], other = Math.max([...next].filter((r) => !old.has(r)).length, [...old].filter((r) => !next.has(r)).length);
  if (other) out.push(other === 1 ? 'One rule is different' : `${other} rules are different`);
  if (was.file.play !== now.file.play) out.push(`You play the ${lower(nameOf(now, now.file.play))}`);
  return out;
}

// ---- Levels ----------------------------------------------------------------------------------------------------------

/** A way from one level to another: the rule it is, by its number, and how one gets there in a few words. */
export interface Way { from: string; to: string; rule: number; words: string }
const goesTo = (r: Rule): string | null => { const d = everyDo(r.do).find((x) => typeof x === 'object' && 'go_to' in x); return d && typeof d === 'object' && 'go_to' in d ? d.go_to : null; };
/** In the words of a sign on the way: "All lanterns lit", "Through the gate". */
function wayWords(g: Game, r: Rule): string {
  const w = r.when;
  if ('all_lit' in w) return `All ${lower(several(nameOf(g, w.all_lit)))} lit`;
  if ('touches' in w) return `${g.kinds.get(w.touches.what)?.mind ? 'Meeting' : /gate|door|portal|arch/i.test(w.touches.what) ? 'Through' : 'At'} the ${lower(nameOf(g, w.touches.what))}`;
  if ('counted' in w) return `${w.counted.reaches} ${w.counted.what}`;
  return whenWords(g, w).replace(/^When /, '').replace(/^./, (c) => c.toUpperCase());
}
export function ways(g: Game): Way[] {
  return g.rules.flatMap((r, rule) => {
    const to = goesTo(r);
    if (!to) return [];
    const w = r.when, kind = 'touches' in w ? w.touches.what : 'all_lit' in w ? w.all_lit : null;
    // One for every level starts where what it waits for is.
    const from = r.in ? [r.in] : g.levels.map((l) => l.id).filter((id) => id !== to && (!kind || g.all.get(id)?.some((t) => t.kind === kind)));
    return from.map((f) => ({ from: f, to, rule, words: wayWords(g, r) }));
  });
}
/** Where each level stands on the map: how many ways it is from the first, and its place among those. Those no way leads to come last. */
export function mapOf(g: Game): Map<string, { across: number; down: number }> {
  const all = ways(g), at = new Map<string, number>([[FIRST, 0]]), line = [FIRST];
  for (let id = line.shift(); id !== undefined; id = line.shift()) for (const w of all) if (w.from === id && !at.has(w.to)) { at.set(w.to, at.get(id)! + 1); line.push(w.to); }
  for (const l of g.levels) if (!at.has(l.id)) at.set(l.id, Math.max(...at.values()) + 1);
  const count = new Map<number, number>();
  return new Map(g.levels.map((l) => { const across = at.get(l.id)!, down = count.get(across) ?? 0; count.set(across, down + 1); return [l.id, { across, down }]; }));
}
/** What ends a level as it is: the rule that wins or goes on from it. */
const ending = (g: Game, level: string): number => g.rules.findIndex((r) => (!r.in || r.in === level) && (wins(r) || goesTo(r) !== null));
const slug = (name: string, taken: readonly string[]) => { const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'level'; let s = base, n = 2; while (taken.includes(s)) s = `${base}-${n++}`; return s; };
/**
 * One more level after the last one of the map. It is a copy of `like`, or only the ground one starts on there. What
 * won the game where it ended now leads on to it, and it wins the same way.
 */
export function addLevel(texts: Texts, g: Game, name: string, like: string, empty: boolean): { id: string; patch: Patch } {
  const id = slug(name, g.levels.map((l) => l.id)), from = g.levels.find((l) => l.id === like) ?? g.levels[0]!;
  const ground = [...(g.all.get(from.id) ?? [])].filter((t) => g.kinds.get(t.kind)?.body?.as === 'stays' && t.at[2] <= from.start[2] + 0.1).sort((x, y) => Math.hypot(x.at[0] - from.start[0], x.at[1] - from.start[1]) - Math.hypot(y.at[0] - from.start[0], y.at[1] - from.start[1]))[0];
  const patch: Patch = { [`levels/${id}/level.json`]: `${written({ version: 1, name, start: from.start, facing: from.facing ?? 0, ...(from.sky && { sky: from.sky }), ...(from.music && { music: from.music }) })}\n` };
  const was = `${folderOf(from.id)}squares/`;
  if (!empty) { for (const [p, text] of Object.entries(texts)) if (p.startsWith(was)) patch[`levels/${id}/squares/${p.slice(was.length)}`] = text; }
  else if (ground && !g.file.flat) patch[squareOf({ ...g, level: id }, ground.at)] = lines('things', [bare(ground as Thing & { in?: string })]);
  const rules = structuredClone(g.rules) as Rule[], n = rules.findIndex((r) => wins(r));
  if (n >= 0) {
    const win = rules[n]!, last = win.in ?? [...mapOf(g)].sort((x, y) => x[1].across - y[1].across).map(([l]) => l).at(-1)!;
    rules[n] = { ...win, in: last, do: mapDo(win.do, (d): Do => (d === 'win' ? { go_to: id } : d)) };
    rules.splice(n + 1, 0, { ...structuredClone(win), in: id });
    Object.assign(patch, changeRules(rules));
  }
  return { id, patch };
}
export function renameLevel(texts: Texts, level: string, name: string): Patch {
  const path = level === FIRST ? 'game.json' : `${folderOf(level)}level.json`, now = JSON.parse(texts[path]!) as GameFile;
  if (level === FIRST) now.level = name; else now.name = name;
  return { [path]: `${written(now)}\n` };
}
/** Takes a level away, and the rules that are only for it. What led to it leads to where it led, or wins. */
export function removeLevel(texts: Texts, g: Game, level: string): Patch {
  const patch: Patch = Object.fromEntries(Object.keys(texts).filter((p) => level !== FIRST && p.startsWith(folderOf(level))).map((p) => [p, null]));
  const on = ways(g).find((w) => w.from === level && w.to !== level)?.to;
  const rules = g.rules.filter((r) => r.in !== level).map((r) => (goesTo(r) === level ? { ...r, do: mapDo(r.do, (d): Do => (typeof d === 'object' && 'go_to' in d ? (on ? { go_to: on } : 'win') : d)) } : r));
  return { ...patch, ...changeRules(rules) };
}
/** The ways one could get from a level to the next: what is lit in it, and what stands in it once. */
export function waysOn(g: Game, level: string): { words: string; when: When }[] {
  const there = g.all.get(level) ?? [], kinds = [...new Set(there.map((t) => t.kind))], lit = kinds.filter((k) => g.kinds.get(k)?.look?.light && g.rules.some((r) => r.do.some((d) => typeof d === 'object' && 'light' in d) && 'touches' in r.when && r.when.touches.what === k));
  const whens: When[] = [...lit.map((k): When => ({ all_lit: k })), ...kinds.filter((k) => there.filter((t) => t.kind === k).length === 1 && g.kinds.get(k)?.body?.as !== undefined && !GROUND.test(k)).map((k): When => ({ touches: { what: k } }))];
  return whens.map((when) => ({ when, words: wayWords(g, { when, do: [] }) }));
}
/** From one level on to another, in place of what won there; with no `when` that way is taken out. */
export function connect(g: Game, from: string, to: string, when: When | null): Patch {
  const rules = structuredClone(g.rules) as Rule[], n = ending(g, from), same = rules.findIndex((r) => (!r.in || r.in === from) && goesTo(r) === to);
  // Where nothing leads on any more, the game is won.
  if (!when) { if (same >= 0) rules[same]!.do = mapDo(rules[same]!.do, (d): Do => (typeof d === 'object' && 'go_to' in d ? 'win' : d)); }
  else if (same >= 0) { const { if: _, ...r } = rules[same]!; rules[same] = { ...r, when }; }
  else if (n >= 0 && wins(rules[n]!) && JSON.stringify(rules[n]!.when) === JSON.stringify(when) && rules[n]!.in === from) rules[n] = { ...rules[n]!, do: mapDo(rules[n]!.do, (d): Do => (d === 'win' ? { go_to: to } : d)) };
  else rules.push({ in: from, when, do: [{ go_to: to }] });
  return changeRules(rules);
}

/** How a level went when Mobius played it. */
export interface Went { won: boolean; seconds: number; falls: number; caught: number; stuck: string | null; near: string | null }
/** How hard it is, from 0 to 1: mostly what went wrong, and a little how long it took. Over three quarters is too hard. */
export const hardness = (w: Went): number => (w.won ? Math.min(1, 0.12 + Math.min(w.seconds, 240) / 480 + w.falls * 0.14 + w.caught * 0.05) : 1);
/** In one short line: what went wrong, and where. */
export function wentWords(g: Game, w: Went): string {
  if (!w.won) return `Mobius could not finish it: ${w.stuck ?? 'it took too long'}`;
  const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
  const said = [w.falls ? `Fell ${times(w.falls)}` : '', w.caught ? `${w.falls ? 'caught' : 'Caught'} ${times(w.caught)}` : ''].filter(Boolean).join(', ');
  const kind = w.near?.replace(/-\d+$/, '');
  return said ? `${said}${kind && g.kinds.has(kind) ? `, near the ${lower(nameOf(g, kind))}` : ''}` : 'Never fell';
}
export const timeWords = (s: number): string => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);

// ---- Going back in time -----------------------------------------------------------------------------------------------

/** What happened at a moment that is remembered, as the engine says it (crates/mobius-play/src/back.rs). */
export interface Mark { at: number; level: string; how: 'counted' | 'lit' | 'took' | 'caught' | 'came' | 'won' | 'fell'; what?: string; to?: number; id?: string; /** Where one jumped off, where one went under, and the ground one did not reach. */ from?: V3; fell?: V3; toward?: string | null }
/** The times there are to go back to, in seconds, and for each ground one did not reach what stands on it. */
export interface Past { from: number; now: number; marks: readonly Mark[]; on: Readonly<Record<string, readonly string[]>> }
export const agoWords = (s: number): string => (s < 0.5 ? 'Now' : s < 60 ? `${Math.round(s)} ${Math.round(s) === 1 ? 'second' : 'seconds'} ago` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s ago`);
/** What comes soon after a moment, in a few words: "Just before the first lantern". */
export function nextWords(g: Game, past: Past, at: number): string {
  const m = past.marks.find((x) => x.at >= at);
  if (!m || m.at - at > 6) return '';
  const kind = (id: string | undefined) => [...g.all.values()].flat().find((t) => t.id === id)?.kind, the = (id: string | undefined) => { const k = kind(id); return k ? lower(nameOf(g, k)) : null; };
  switch (m.how) {
    case 'fell': return 'Just before you fell';
    case 'caught': { const who = the(m.id); return who ? `Just before the ${who} caught you` : 'Just before you were caught'; }
    case 'counted': { const one = [...g.kinds.keys()].map((k) => lower(nameOf(g, k))).find((n) => several(n) === lower(m.what ?? '')) ?? lower(m.what ?? '').replace(/s$/, ''); return m.to === 1 ? `Just before the first ${one}` : `Just before ${one} ${m.to}`; }
    case 'came': return `Just before ${g.levels.find((l) => l.id === m.what)?.name ?? 'the next level'}`;
    case 'won': return 'Just before you won';
    default: { const what = the(m.id); return what ? `Just before the ${what}` : ''; }
  }
}
/** Falls by the same gap, or catches at about the same place, with where on the screen each is. */
export interface Falls { how: 'fell' | 'caught'; marks: number[]; at: [number, number][]; last: number; toward: string | null; from: V3 | null }
const NEAR_ON_SCREEN = 90;
export function fallsIn(past: Past, spots: readonly (readonly [number, number, number])[]): Falls[] {
  const all: Falls[] = [];
  for (const [n, x, y] of spots) {
    const m = past.marks[n];
    if (!m || (m.how !== 'fell' && m.how !== 'caught')) continue;
    const toward = m.toward ?? null, same = all.find((f) => f.how === m.how && f.toward === toward && (toward !== null || f.at.some(([a, b]) => Math.hypot(a - x, b - y) < NEAR_ON_SCREEN)));
    if (same) { same.marks.push(n); same.at.push([x, y]); same.last = m.at; } else all.push({ how: m.how, marks: [n], at: [[x, y]], last: m.at, toward, from: m.from ?? null });
  }
  return all;
}
const CLOSER = 0.5;
/** What was not reached comes half a meter nearer to where one jumped from, with all that stands on it, and lower when it was high. */
export function moveCloser(g: Game, f: Falls, on: readonly string[]): Patch {
  const to = g.things.find((t) => t.id === f.toward);
  if (!to || !f.from) return {};
  const [x, y] = [f.from[0] - to.at[0], f.from[1] - to.at[1]], far = Math.hypot(x, y) || 1, down = to.at[2] - f.from[2] > 0.6 ? 0.25 : 0;
  const moves = new Set([to.id, ...on]), keep = new Map(g.things.filter((t) => !moves.has(t.id)).map((t) => [t.id, t.in]));
  return squares(g, g.things.map((t) => (moves.has(t.id) ? { ...bare(t), at: tidy([t.at[0] + (x / far) * CLOSER, t.at[1] + (y / far) * CLOSER, t.at[2] - down]) } : bare(t))), keep);
}

// ---- One that moves by itself ------------------------------------------------------------------------------------------

export const ALONE: Record<NonNullable<Mind['alone']>, string> = { round: 'walks its round', stands: 'stands where it is', wanders: 'wanders about' };
export const THEN: Record<NonNullable<Mind['then']>, string> = { chases: 'chases you', flees: 'runs away', follows: 'follows you', talks: 'talks to you', throws: 'throws something', calls: 'calls the others', nothing: 'does nothing' };
export const AFTER: Record<NonNullable<Mind['after']>, string> = { goes_home: 'goes home', stays_there: 'stays there' };
export const MIND = { alone: 'round', sees: 6, then: 'chases', after: 'goes_home', speed: 3.4 } as const;
/** What happens when it and you meet, as the card has it: the rule that waits for that. */
export const MEETS: { id: string; words: string; does: Do[] }[] = [
  { id: 'heart', words: 'you lose a heart', does: ['lose_heart'] }, { id: 'back', words: 'you go back', does: ['back_to_start'] },
  { id: 'gone', words: 'it is gone', does: [{ vanish: 'it' }] }, { id: 'nothing', words: 'nothing happens', does: [] },
];
const meetRule = (g: Game, kind: string) => g.rules.findIndex((r) => 'touches' in r.when && r.when.touches.what === kind && (!r.in || r.in === g.level));
export function meets(g: Game, kind: string): string {
  const r = g.rules[meetRule(g, kind)];
  if (!r || !r.do.length) return 'nothing';
  return r.do.includes('lose_heart') ? 'heart' : r.do.includes('back_to_start') || r.do.includes('go_back') ? 'back' : r.do.some((d) => typeof d === 'object' && 'vanish' in d && d.vanish === 'it') ? 'gone' : 'other';
}
/** What happens then is another: only that part of the rule changes, and a sound it has stays. */
export function setMeets(texts: Texts, g: Game, kind: string, id: string): Patch {
  const rules = structuredClone(g.rules) as Rule[], n = meetRule(g, kind), does = MEETS.find((m) => m.id === id)!.does;
  const kept = n >= 0 ? rules[n]!.do.filter((d) => typeof d === 'object' && !('vanish' in d)) : [];
  if (n >= 0) { if (does.length || kept.length) rules[n] = { ...rules[n]!, do: [...does, ...kept] }; else rules.splice(n, 1); }
  else if (does.length) rules.push({ when: { touches: { what: kind } }, do: does });
  // Hearts to lose, when there are none yet.
  return { ...changeRules(rules), ...(id === 'heart' && !g.file.hearts ? changeFile(texts, (f) => { f.hearts = 3; }) : {}) };
}
/** What it does by itself is another. One that is to walk a round and has none gets a small one. */
export function setMind(texts: Texts, g: Game, kind: string, to: Partial<Mind> | null): Patch {
  const now = { ...MIND, ...g.kinds.get(kind)?.mind, ...to } as Mind;
  if (now.then === 'throws' && !now.throws) { const what = throwable(g, kind)[0]; if (what) now.throws = what; }
  if (now.then !== 'throws') delete now.throws;
  if (now.then === 'talks' && !now.says?.length) now.says = ['Hello'];
  if (now.then !== 'talks') delete now.says;
  const patch = changeKind(texts, kind, (k) => { if (to) k.mind = now; else delete k.mind; });
  if (!to || now.alone !== 'round') return patch;
  for (const [level, things] of g.all) {
    const at = { ...g, level, things: things as Game['things'] };
    if (things.some((t) => t.kind === kind && !t.round)) Object.assign(patch, squares(at, at.things.map((t) => ({ ...bare(t), ...(t.kind === kind && !t.round && { round: [[2, 1.5, 0], [2, -1.5, 0]] as V3[] }) })), inPlace(at)));
  }
  return patch;
}
/** What it could throw: what is thrown already first, then what falls, then the other things that only stand there. */
export const throwable = (g: Game, by: string): string[] => {
  const thrown = new Set([...g.kinds.values()].map((k) => k.mind?.throws)), rank = (k: string) => (thrown.has(k) ? 0 : g.kinds.get(k)?.body?.as === 'falls' ? 1 : 2);
  return [...g.kinds.keys()].filter((k) => k !== by && k !== g.file.play && !g.kinds.get(k)?.mind && !GROUND.test(k)).sort((a, b) => rank(a) - rank(b));
};
/** Kinds one walks on, as their files are named. */
export const GROUND = /island|ground|floor|plank|step|bridge|cloud/i;
/** Its speed beside yours, which is what matters about it. */
export function speedWords(g: Game, speed: number): string {
  const part = speed / (g.file.moves?.speed ?? 4.2);
  return part > 1.25 ? 'Much faster than you' : part > 1.03 ? 'Faster than you' : part > 0.97 ? 'As fast as you' : part > 0.72 ? 'A little slower than you' : part > 0.45 ? 'Slower than you' : 'Much slower than you';
}

// ---- Light -----------------------------------------------------------------------------------------------------------

/** The light of a time of day. The evening is Lantern Island's own. */
export const LIGHTS: readonly { id: string; name: string; sky: Sky }[] = [
  { id: 'morning', name: 'Morning', sky: { top: '#7fa8dc', middle: '#c9d6e6', horizon: '#ffe3c4', below: '#b9c2cf', strength: 0.9, clear: 260, sun: { from: 60, height: 22, colour: '#ffe2bd', strength: 0.95 } } },
  { id: 'day', name: 'Day', sky: { top: '#4f8fd6', middle: '#9cc5ec', horizon: '#e4eff6', below: '#c3d2dc', strength: 1, clear: 400, sun: { from: 220, height: 50, colour: '#fff3e0', strength: 1 } } },
  { id: 'evening', name: 'Evening', sky: { top: '#3d5cae', middle: '#a98fd0', horizon: '#ffc08e', below: '#5f58a6', strength: 0.8, clear: 210, sun: { from: 215, height: 19, colour: '#ffc58f', strength: 1 } } },
  { id: 'night', name: 'Night', sky: { top: '#0b1230', middle: '#1c2850', horizon: '#3a4a78', below: '#151b36', strength: 0.7, clear: 180, sun: { from: 140, height: 40, colour: '#a9bdf0', strength: 0.4 } } },
];
export const lightOf = (sky: Sky | undefined): string | null => sky?.made ? null : sky?.real ?? LIGHTS.find((l) => l.sky.top === sky?.top && l.sky.horizon === sky?.horizon)?.id ?? null;

// ---- What Mobius is asked --------------------------------------------------------------------------------------------

/** The person's own words, which are what the chat shows, and only what the guide (docs/agent/play.md) cannot know after them. */
export const makePrompt = (words: string): string => withSteps(`Make a game: ${words.trim()}`, 'The game is for Play. Read skills.read app:play first and work in its order. Put it in play/Games/ under a short name of its own.');
export function changePrompt(words: string, path: string, g: Game, chosen: string | null): string {
  const winnable = g.rules.some((r) => wins(r));
  return withSteps(words.trim(), `In the game play/${path}${g.levels.length > 1 ? `, in the level ${g.levels.find((l) => l.id === g.level)!.name} (${g.level})` : ''}${chosen ? `, about ${chosen}` : ''}. Read skills.read app:play first, change only what was asked, and use play.check at the end${winnable ? ', and play.try if what has to be reached is different' : ''}.`);
}

/** Whether a kind can be the one you play: it is a model that can stand and go. */
export const canBePlayed = (game: Game, kind: string): boolean => kind === game.file.play || Object.keys({ ...game.kinds.get(kind)?.look?.moves, ...game.kinds.get(kind)?.look?.drawn?.moves }).some((m) => /(^|[^a-z])(walk|run|jog)/i.test(m));

/** A named part of how a kind looks, such as an island's grass, and what lies over it: a surface or a picture. */
export interface Part { /** Its color, where nothing is over it. */ colour: string; name: string; madeOf: string | null; picture: string | null; across: number; bumps?: number; shine?: number; tint?: string }
/** What a part is made of from now on, and how that lies on it. No picture is its own color again. */
export interface Paper { madeOf?: string; picture?: string | null; across?: number; bumps?: number; shine?: number; /** White is none. */ tint?: string }
/** The parts a kind is made of, by their names; those without one are the kind itself. */
export function partsOf(g: Game, kind: string): Part[] {
  const found = new Map<string, Part>();
  for (const { name, is: m } of partsIn(g.kinds.get(kind))) {
    if (!found.has(name)) found.set(name, { name, madeOf: m.made_of ?? null, picture: m.picture ?? null, across: m.across ?? surfaceOf(m.made_of)?.across ?? 1, colour: /^#[0-9a-f]{6}$/i.test(m.colour ?? '') ? m.colour! : '#c8c8cc', ...(m.bumps !== undefined && { bumps: m.bumps }), ...(m.shine !== undefined && { shine: m.shine }), ...(m.tint && { tint: m.tint }) });
  }
  return [...found.values()];
}
export function paper(texts: Texts, kind: string, part: string, to: Paper): Patch {
  return changeKind(texts, kind, (k) => {
    for (const m of materialsOf(k, part)) {
      // Another lies on it as it comes, not as the one before was set.
      if (to.madeOf || to.picture !== undefined) for (const key of ['made_of', 'picture', 'across', 'bumps', 'shine', 'tint'] as const) delete m[key];
      if (to.madeOf) m.made_of = to.madeOf; else if (to.picture) m.picture = to.picture;
      if (to.across !== undefined) m.across = to.across;
      for (const key of ['bumps', 'shine'] as const) if (to[key] === 1) delete m[key]; else if (to[key] !== undefined) m[key] = to[key];
      if (to.tint?.toLowerCase() === '#ffffff') delete m.tint; else if (to.tint) m.tint = to.tint;
    }
  });
}

/** A name for a file that no other in the game has: "Old Tower" is `old-tower`, then `old-tower-2`. */
export function freeName(title: string, taken: (name: string) => boolean): string {
  const plain = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '') || 'model';
  for (let n = 1; ; n++) { const name = n === 1 ? plain : `${plain}-${n}`; if (!taken(name)) return name; }
}
