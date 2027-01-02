/**
 * What one can do by keys of a game's own, hearts for anyone, more that come while one plays, what is on the screen, and how
 * it feels (crates/mobius-play/world/src: files.rs, feats.rs). Everything here that changes a game answers with a patch.
 */
import { GROUND, apply, changeFile, changeKind, changeRules, everyDo, mapDo, nameOf, type Do, type Game, type Kind, type Patch, type Rule, type Texts } from './play-format';
import { makePiece } from './play-pieces';

export type Feat = { throw: { what: string; speed?: number; at?: 'point' | 'ahead'; drops?: boolean } } | { swing: { reach?: number; takes?: number } } | { dash: { far?: number } } | 'block' | 'carry' | { make: { what: string } };
/** Something one does by pressing a key, and how many seconds it rests. */
export interface Can { key: string; to: Feat; rest?: number }
export interface Health { has: number; /** How many each kind takes that hits it; none named, one each. */ takes?: Record<string, number>; then?: 'bursts' | 'vanishes' | 'goes_limp' | 'stays'; leaves?: string; /** How long one who went limp lies there, in seconds. */ lies?: number }
export type Moment = 'hits' | 'hurt' | 'ends' | 'comes' | 'always' | 'throws' | 'swings' | 'dashes' | 'lands';
export type Effect = 'nothing' | 'sparks' | 'burst' | 'smoke' | 'dust' | 'splash' | 'fire';
export interface Feel { show?: Effect; colour?: string; much?: number; shakes?: number; stops?: number; play?: string }
export type BarOf = { hearts: string } | { rest: string } | { count: { what: string; full: number } };
export type Shows = 'hearts' | 'map' | { bar: BarOf } | { number: string } | { words: string } | { button: { key: string } };
export type Corner = 'top left' | 'top' | 'top right' | 'left' | 'right' | 'bottom left' | 'bottom' | 'bottom right';
export interface Piece { show: Shows; at?: Corner; colour?: string; name?: string; always?: boolean }

/** The keys that can be chosen: those that run, jump and begin again are taken. */
export const KEYS: readonly string[] = ['left click', 'right click', 'shift', 'tab', 'enter', ...'bcefghijklmnopqtuvxyz', ...'123456789'];

// ---- What you can do -------------------------------------------------------------------------------------------------

export type FeatName = 'throw' | 'swing' | 'dash' | 'block' | 'carry' | 'make';
export const FEATS: readonly { id: FeatName; name: string; about: string; key: string; rest: number }[] = [
  { id: 'throw', name: 'Throw', about: 'A spark, a snowball, an arrow', key: 'left click', rest: 0.25 },
  { id: 'swing', name: 'Swing', about: 'Hits who is near', key: 'left click', rest: 0.4 },
  { id: 'dash', name: 'Dash', about: 'Quickly out of the way', key: 'shift', rest: 1 },
  { id: 'block', name: 'Block', about: 'As long as it is held', key: 'right click', rest: 0 },
  { id: 'carry', name: 'Pick up and carry', about: 'What can be pushed, put down or thrown', key: 'e', rest: 0.25 },
  { id: 'make', name: 'Make something appear', about: 'A wall, a bridge, a friend', key: 'q', rest: 1 },
];
export const featName = (f: Feat): FeatName => (typeof f === 'string' ? f : (Object.keys(f)[0] as FeatName));
export const canOf = (g: Game): readonly Can[] => g.kinds.get(g.file.play)?.can ?? [];
/** A key nothing is done by yet: this one, if it is free. */
export const freeKey = (g: Game, like: string): string => { const taken = new Set([...canOf(g).map((c) => c.key), ...g.rules.flatMap((r) => ('pressed' in r.when ? [r.when.pressed] : []))]); return taken.has(like) ? KEYS.find((k) => !taken.has(k)) ?? like : like; };
/** What can be thrown, or made to appear: what is thrown already first. */
export function throwables(g: Game): string[] {
  const now = new Set([...canOf(g).flatMap((c) => (typeof c.to === 'object' && 'throw' in c.to ? [c.to.throw.what] : [])), ...[...g.kinds.values()].map((k) => k.mind?.throws)]);
  const small = (k: string) => (now.has(k) ? 0 : /spark|ball|arrow|stone|fire|bolt|star|knife/i.test(k) ? 1 : g.kinds.get(k)?.body?.as === 'falls' ? 2 : 3);
  return [...g.kinds.keys()].filter((k) => k !== g.file.play && !g.kinds.get(k)?.mind && !GROUND.test(k)).sort((a, b) => small(a) - small(b));
}
const setCan = (texts: Texts, g: Game, can: (was: Can[]) => Can[]): Patch => changeKind(texts, g.file.play, (k) => { const next = can([...(k.can ?? [])]); if (next.length) k.can = next; else delete k.can; });
/** One more thing one can do. To throw something, a game that has nothing to throw gets a spark. */
export function addCan(texts: Texts, g: Game, id: FeatName): Patch {
  const f = FEATS.find((x) => x.id === id)!, key = freeKey(g, f.key);
  let patch: Patch = {}, what = throwables(g).find((k) => id !== 'throw' || (/spark|ball|arrow|fire|bolt|star|knife/i.test(k) && g.kinds.get(k)?.body?.as !== 'stays'));
  if ((id === 'throw' || id === 'make') && !what) { const made = makePiece(texts, g, id === 'throw' ? 'spark' : 'block', null); patch = made.patch; what = made.kind; }
  const to: Feat = id === 'throw' ? { throw: { what: what! } } : id === 'make' ? { make: { what: what! } } : id === 'swing' ? { swing: {} } : id === 'dash' ? { dash: {} } : id;
  return { ...patch, ...setCan(apply(texts, patch), g, (all) => [...all, { key, to, ...(f.rest && { rest: f.rest }) }]) };
}
export const changeCan = (texts: Texts, g: Game, n: number, to: Partial<Can> | null): Patch => setCan(texts, g, (all) => all.flatMap((c, i) => (i !== n ? [c] : to ? [{ ...c, ...to }] : [])));
/** How often in words: "as often as you like", "4 a second", "1 second". */
export const RESTS: readonly { id: string; often: string; rest: number }[] = [
  { id: 'fast', often: '8 a second', rest: 0.125 }, { id: 'quick', often: '4 a second', rest: 0.25 }, { id: 'two', often: '2 a second', rest: 0.5 }, { id: 'one', often: '1 a second', rest: 1 }, { id: 'slow', often: 'once in 2 seconds', rest: 2 }, { id: 'rare', often: 'once in 5 seconds', rest: 5 }, { id: 'ten', often: 'once in 10 seconds', rest: 10 },
];
export const restOf = (rest: number | undefined) => RESTS.reduce((a, b) => (Math.abs(b.rest - (rest ?? 0.25)) < Math.abs(a.rest - (rest ?? 0.25)) ? b : a));
export const setHearts = (texts: Texts, n: number): Patch => changeFile(texts, (f) => { if (n) f.hearts = n; else delete f.hearts; });

// ---- Hearts for anyone, and more of them ------------------------------------------------------------------------------

/** What takes hearts: what you throw, what you can swing. */
export const hitters = (g: Game): string[] => [...new Set(canOf(g).flatMap((c) => (typeof c.to === 'object' && 'throw' in c.to ? [c.to.throw.what] : [])))];
/** Whether hearts could count for a kind: it moves by itself, or it stands there to be broken. */
export const canBeHurt = (g: Game, kind: string): boolean => kind !== g.file.play && !GROUND.test(kind) && !g.kinds.get(kind)?.drive;
export const changeHealth = (texts: Texts, kind: string, to: Partial<Health> | null): Patch => changeKind(texts, kind, (k) => {
  if (!to) { delete k.hearts; return; }
  const next: Health = { ...(k.hearts ?? { has: 2, then: 'bursts' }), ...to };
  if (!next.leaves) delete next.leaves;
  if (next.takes && !Object.keys(next.takes).length) delete next.takes;
  k.hearts = next;
});
/** What one could leave behind: what is found, before the rest. */
export const leavable = (g: Game): string[] => [...g.kinds].filter(([id, k]) => id !== g.file.play && !k.mind && !GROUND.test(id)).sort(([, a], [, b]) => Number(b.body?.near !== undefined) - Number(a.body?.near !== undefined)).map(([id]) => id);

/** The rule by which more of a kind come, and its number. */
export function wavesOf(g: Game, kind: string): { n: number; every: number; at: string; most: number | undefined } | null {
  for (const [n, r] of g.rules.entries()) {
    const d = r.do[0];
    if ('every' in r.when && r.do.length === 1 && typeof d === 'object' && 'make' in d && d.make.what === kind && (!r.in || r.in === g.level)) return { n, every: r.when.every, at: d.make.at ?? 'it', most: d.make.most };
  }
  return null;
}
/** Where more of them could come from: gates and doors first, then what stands there. */
export const sources = (g: Game, kind: string): string[] => [...new Set(g.things.map((t) => t.kind))].filter((k) => k !== kind && !g.kinds.get(k)?.mind && g.kinds.get(k)?.body?.as !== 'nothing' && !/cloud/i.test(k)).sort((a, b) => Number(/gate|door|portal|cave|nest|hole/i.test(b)) - Number(/gate|door|portal|cave|nest|hole/i.test(a)) || Number(GROUND.test(a)) - Number(GROUND.test(b)));
export function setWaves(g: Game, kind: string, to: { every?: number; at?: string; most?: number } | null): Patch {
  const now = wavesOf(g, kind), rules = structuredClone(g.rules) as Rule[];
  if (!to) { if (now) rules.splice(now.n, 1); return changeRules(rules); }
  const next = { every: now?.every ?? 4, at: now?.at ?? sources(g, kind)[0] ?? 'you', most: now?.most ?? 8, ...to };
  const rule: Rule = { ...(now ? rules[now.n]!.in && { in: rules[now.n]!.in } : g.levels.length > 1 && { in: g.level }), when: { every: next.every }, do: [{ make: { what: kind, at: next.at, most: next.most } }] };
  if (now) rules[now.n] = rule; else rules.push(rule);
  return changeRules(rules);
}

// ---- What is on the screen --------------------------------------------------------------------------------------------

export const CORNERS: readonly { id: Corner; words: string }[] = [
  { id: 'top left', words: 'The top left corner' }, { id: 'top', words: 'The top, in the middle' }, { id: 'top right', words: 'The top right corner' }, { id: 'left', words: 'The left side' }, { id: 'right', words: 'The right side' },
  { id: 'bottom left', words: 'The bottom left corner' }, { id: 'bottom', words: 'The bottom, in the middle' }, { id: 'bottom right', words: 'The bottom right corner' },
];
export const PIECE_COLOURS = [{ id: '#e8638f', name: 'Pink' }, { id: '#f2a33a', name: 'Orange' }, { id: '#f4c350', name: 'Yellow' }, { id: '#57b374', name: 'Green' }, { id: '#7fb2ff', name: 'Blue' }].map((c) => ({ ...c, fill: c.id }));
export type PieceName = 'hearts' | 'bar' | 'number' | 'words' | 'button' | 'map';
export const pieceName = (p: Piece): PieceName => (typeof p.show === 'string' ? p.show : (Object.keys(p.show)[0] as PieceName));
/** What is counted in the game's rules. */
export const countsIn = (g: Game): string[] => [...new Set(g.rules.flatMap((r) => [...('counted' in r.when ? [r.when.counted.what] : []), ...everyDo(r.do).flatMap((d) => (typeof d === 'object' && 'count' in d ? [d.count] : []))]))];
/** What is shown while a game says nothing of its screen. */
export const usualScreen = (g: Game): Piece[] => (g.file.hearts ? [{ show: 'hearts', at: 'top left' }] : []);
export const screenOf = (g: Game): readonly Piece[] => g.file.screen ?? usualScreen(g);
export const setScreen = (texts: Texts, pieces: readonly Piece[]): Patch => changeFile(texts, (f) => { f.screen = [...pieces]; });
/** What a bar could show in this game. */
export function barsFor(g: Game): { id: string; words: string; of: BarOf }[] {
  return [
    ...[...g.kinds].filter(([, k]) => k.hearts).map(([id]) => ({ id: `h ${id}`, words: `the hearts of the ${nameOf(g, id).toLowerCase()}`, of: { hearts: id } as BarOf })),
    ...canOf(g).filter((c) => (c.rest ?? 0) >= 0.5).map((c) => ({ id: `r ${c.key}`, words: `when you can ${featWord(c.to)} again`, of: { rest: c.key } as BarOf })),
    ...countsIn(g).map((what) => ({ id: `c ${what}`, words: `how many ${what} you have`, of: { count: { what, full: 10 } } as BarOf })),
  ];
}
export const barId = (of: BarOf): string => ('hearts' in of ? `h ${of.hearts}` : 'rest' in of ? `r ${of.rest}` : `c ${of.count.what}`);
/** "throw", "dash", "pick up": as it stands after "you can". */
export const featWord = (f: Feat): string => ({ throw: 'throw', swing: 'swing', dash: 'dash', block: 'block', carry: 'pick up', make: 'make' })[featName(f)];
/** One more on the screen, as it is most likely wanted; or why there can't be one yet. */
export function newPiece(g: Game, id: PieceName): Piece | string {
  const free = (like: Corner[]): Corner => like.find((c) => !screenOf(g).some((p) => (p.at ?? 'top left') === c)) ?? like[0]!;
  switch (id) {
    case 'hearts': return g.file.hearts ? { show: 'hearts', at: free(['top left', 'top right']) } : 'Nobody has hearts in this game yet. Give them to the one you play first.';
    case 'bar': { const shown = screenOf(g).flatMap((p) => (typeof p.show === 'object' && 'bar' in p.show ? [barId(p.show.bar)] : [])), all = barsFor(g), b = all.find((x) => !shown.includes(x.id)) ?? all[0]; return b ? { show: { bar: b.of }, at: 'hearts' in b.of ? 'top' : 'top left', name: 'hearts' in b.of ? nameOf(g, b.of.hearts) : 'rest' in b.of ? featTitle(g, b.of.rest) : title(b.of.count.what) } : 'There is nothing to show in a bar yet: no hearts but yours, nothing that rests, nothing counted.'; }
    case 'number': { const what = countsIn(g)[0]; return what ? { show: { number: what }, at: free(['top right', 'bottom left']) } : 'Nothing is counted in this game yet. A rule can count: add “Adds one to…” in Rules.'; }
    case 'words': return { show: { words: countsIn(g)[0] ? `${title(countsIn(g)[0]!)}: {${countsIn(g)[0]}}` : 'Find the way out' }, at: free(['bottom', 'top', 'top right']) };
    case 'button': { const c = canOf(g)[0]; return c ? { show: { button: { key: c.key } }, at: free(['bottom right', 'right']), name: featTitle(g, c.key) } : 'There is nothing to press yet. Say what the one you play can do first.'; }
    case 'map': return { show: 'map', at: free(['bottom right', 'top right']) };
  }
}
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const featTitle = (g: Game, key: string): string => { const c = canOf(g).find((x) => x.key === key); return c ? title(featWord(c.to)) : title(key); };

// ---- How it feels ------------------------------------------------------------------------------------------------------

export const EFFECTS: readonly { id: Effect; name: string }[] = [{ id: 'sparks', name: 'Sparks' }, { id: 'burst', name: 'Burst' }, { id: 'smoke', name: 'Smoke' }, { id: 'dust', name: 'Dust' }, { id: 'splash', name: 'Splash' }, { id: 'fire', name: 'Fire' }, { id: 'nothing', name: 'Nothing' }];
export const SHAKES = [{ id: 'not', words: 'stays still', is: 0 }, { id: 'little', words: 'shakes a little', is: 0.2 }, { id: 'lot', words: 'shakes a lot', is: 0.6 }] as const;
export const STOPS = [{ id: 'not', words: 'time goes on', is: 0 }, { id: 'blink', words: 'time stops for a blink', is: 0.04 }, { id: 'moment', words: 'time stops for a moment', is: 0.12 }] as const;
export const nearestOf = <T extends { is: number }>(all: readonly T[], n: number): T => all.reduce((a, b) => (Math.abs(b.is - n) < Math.abs(a.is - n) ? b : a));
/** The moments of a kind that can be seen and heard, in words, with how each is when nothing is said (feel.rs). */
export function momentsOf(g: Game, kind: string): { id: Moment; words: string; usual: Required<Pick<Feel, 'show' | 'much' | 'shakes' | 'stops'>> & { play: string | null } }[] {
  const k = g.kinds.get(kind), you = kind === g.file.play, thrown = hitters(g).includes(kind) || [...g.kinds.values()].some((x) => x.mind?.throws === kind), does = new Set(canOf(g).map((c) => featName(c.to)));
  const u = (show: Effect, much: number, shakes: number, stops: number, play: string | null) => ({ show, much, shakes, stops, play });
  return [
    ...(thrown ? [{ id: 'hits' as const, words: 'When it hits', usual: u('sparks', 0.4, 0.12, 0.03, 'hit') }] : []),
    ...(you && does.has('swing') ? [{ id: 'hits' as const, words: 'When you hit somebody', usual: u('sparks', 0.35, 0.16, 0.05, 'hit') }] : []),
    ...(you && does.has('throw') ? [{ id: 'throws' as const, words: 'When you throw', usual: u('nothing', 0.5, 0, 0, 'swing') }] : []),
    ...(you && does.has('swing') ? [{ id: 'swings' as const, words: 'When you swing', usual: u('nothing', 0.5, 0, 0, 'swing') }] : []),
    ...(you && does.has('dash') ? [{ id: 'dashes' as const, words: 'When you dash', usual: u('dust', 0.6, 0, 0, 'swing') }] : []),
    ...(you ? [{ id: 'lands' as const, words: 'When you land', usual: u('dust', 0.3, 0, 0, null) }] : []),
    ...(k?.hearts ? [{ id: 'hurt' as const, words: 'When it is hurt', usual: u('nothing', 0.5, 0, 0, null) }, { id: 'ends' as const, words: k.hearts.then === 'vanishes' ? 'When it vanishes' : 'When it bursts', usual: k.hearts.then === 'vanishes' ? u('smoke', 0.3, 0, 0, null) : u('burst', 0.6, 0.22, 0.045, 'break') }] : []),
    ...(g.rules.some((r) => everyDo(r.do).some((d) => typeof d === 'object' && 'make' in d && d.make.what === kind)) || [...g.kinds.values()].some((x) => x.hearts?.leaves === kind) ? [{ id: 'comes' as const, words: 'When one comes', usual: u('smoke', 0.15, 0, 0, null) }] : []),
    ...(!you && !GROUND.test(kind) ? [{ id: 'always' as const, words: 'All the time', usual: u('nothing', 0.5, 0, 0, null) }] : []),
  ];
}
export const feelOf = (g: Game, kind: string, m: Moment): Feel => { const usual = momentsOf(g, kind).find((x) => x.id === m)?.usual; return g.kinds.get(kind)?.feels?.[m] ?? (usual ? { ...usual, play: usual.play ?? undefined } as Feel : {}); };
export const setFeel = (texts: Texts, g: Game, kind: string, m: Moment, to: Partial<Feel> | null): Patch => changeKind(texts, kind, (k) => {
  const all = { ...k.feels };
  if (!to) delete all[m];
  else { const next: Feel = { ...feelOf(g, kind, m), ...to }; for (const key of ['play', 'colour'] as const) if (!next[key]) delete next[key]; all[m] = next; }
  if (Object.keys(all).length) k.feels = all; else delete k.feels;
});

// ---- A kind of one's own ----------------------------------------------------------------------------------------------

/** Takes a kind out of the game, with all that stands of it and what is said about it. */
export function removeKind(texts: Texts, g: Game, kind: string): Patch {
  if (kind === g.file.play) return {};
  const patch: Patch = { [`kinds/${kind}.json`]: null };
  for (const [path, text] of Object.entries(texts)) {
    if (!/(^|\/)squares\/[^/]+\.json$/.test(path) || !text.includes(JSON.stringify(kind))) continue;
    const file = JSON.parse(text) as { things?: { kind: string }[] }, left = (file.things ?? []).filter((t) => t.kind !== kind);
    if (left.length !== file.things?.length) patch[path] = left.length ? `{"version":1,"things":[\n ${left.map((t) => JSON.stringify(t)).join(',\n ')}\n]}\n` : null;
  }
  const of = (d: Do): boolean => typeof d === 'object' && (Object.values(d)[0] === kind && !('play' in d || 'say' in d || 'count' in d || 'run' in d) || ('feels' in d && d.feels.who === kind) || ('speaks' in d && d.speaks.who === kind) || ('make' in d && (d.make.what === kind || d.make.at === kind)));
  const gone = (w: Rule['when']): boolean => Object.values(w)[0] === kind || ('touches' in w && w.touches.what === kind);
  const cut = (list: readonly Do[]): Do[] => mapDo(list, (d) => (of(d) ? 'shake' : d)).filter((d, i) => !(d === 'shake' && typeof list[i] === 'object' && of(list[i]!)));
  const rules = g.rules.filter((r) => !gone(r.when) && !(r.if && gone(r.if))).map((r) => ({ ...r, do: cut(r.do) })).filter((r, _i) => r.do.length > 0);
  if (JSON.stringify(rules) !== JSON.stringify(g.rules)) Object.assign(patch, changeRules(rules));
  for (const [id, k] of g.kinds) {
    if (id === kind) continue;
    const uses = (c: Can) => typeof c.to === 'object' && (('throw' in c.to && c.to.throw.what === kind) || ('make' in c.to && c.to.make.what === kind));
    if (k.mind?.throws !== kind && k.hearts?.leaves !== kind && !k.hearts?.takes?.[kind] && !k.can?.some(uses)) continue;
    Object.assign(patch, changeKind(texts, id, (n: Kind) => {
      if (n.mind?.throws === kind) { delete n.mind.throws; n.mind.then = 'nothing'; }
      if (n.hearts?.leaves === kind) delete n.hearts.leaves;
      if (n.hearts?.takes) { delete n.hearts.takes[kind]; if (!Object.keys(n.hearts.takes).length) delete n.hearts.takes; }
      if (n.can) { n.can = n.can.filter((c) => !uses(c)); if (!n.can.length) delete n.can; }
    }));
  }
  const lost = new Set((g.kinds.get(g.file.play)?.can ?? []).filter((c) => typeof c.to === 'object' && (('throw' in c.to && c.to.throw.what === kind) || ('make' in c.to && c.to.make.what === kind))).map((c) => c.key));
  const left = g.file.screen?.filter((p) => { const s = p.show; return !(typeof s === 'object' && (('bar' in s && (('hearts' in s.bar && s.bar.hearts === kind) || ('rest' in s.bar && lost.has(s.bar.rest)))) || ('button' in s && lost.has(s.button.key)))); });
  if (left && left.length !== g.file.screen!.length) Object.assign(patch, setScreen(texts, left));
  return patch;
}
/** What one does by a key goes, and what is on the screen for it. */
export function removeCan(texts: Texts, g: Game, n: number): Patch {
  const key = canOf(g)[n]?.key, patch = changeCan(texts, g, n, null);
  const left = g.file.screen?.filter((p) => { const s = p.show; return !(typeof s === 'object' && (('bar' in s && 'rest' in s.bar && s.bar.rest === key) || ('button' in s && s.button.key === key))); });
  return left && left.length !== g.file.screen!.length ? { ...patch, ...setScreen(texts, left) } : patch;
}
/** Another key does it, and what is on the screen for it says so. */
export function moveKey(texts: Texts, g: Game, n: number, key: string): Patch {
  const was = canOf(g)[n]!.key, patch = changeCan(texts, g, n, { key });
  const next = g.file.screen?.map((p) => { const s = p.show; return typeof s !== 'object' ? p : 'bar' in s && 'rest' in s.bar && s.bar.rest === was ? { ...p, show: { bar: { rest: key } } } : 'button' in s && s.button.key === was ? { ...p, show: { button: { key } } } : p; });
  return next && JSON.stringify(next) !== JSON.stringify(g.file.screen) ? { ...patch, ...setScreen(texts, next) } : patch;
}
