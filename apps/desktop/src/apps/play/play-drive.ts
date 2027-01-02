/**
 * Cars and roads in a game's files: what one on wheels is set to, as words, and the roads that lie on the ground with the
 * race along them (crates/mobius-play/world/src: drive.rs, road.rs, race.rs). Everything here answers with a patch.
 */
import { GROUND, addThing, apply, bare, changeFile, changeKind, inPlace, nameOf, readGame, removeThing, squares, tidy, written, type Game, type Kind, type Patch, type Stroke, type Texts, type V3 } from './play-format';

/** How something on wheels goes (the engine's `Drive`, files.rs). */
export interface Drive { /** The fastest it goes, in metres a second. */ speed?: number; quick?: number; grip?: number; slides?: number; itself?: boolean; enter?: boolean }
export const DRIVE = { speed: 25, quick: 7, grip: 1, slides: 0.3, itself: false, enter: false } as const;
/** What a car weighs that does not say, in kilograms. */
export const KG = 850;

// ---- One on wheels ---------------------------------------------------------------------------------------------------

interface Object_ { kind?: string; at?: V3; turn?: V3; scale?: V3 }
/** How many wheels are seen on a kind: what is round, stands upright along its way, and is down at the ground. */
export function wheelsOf(k: Kind | undefined): number {
  const round = ((k?.look?.objects ?? []) as Object_[]).filter((o) => (o.kind === 'cylinder' || o.kind === 'torus') && Math.abs(Math.sin(((o.turn?.[0] ?? 0) * Math.PI) / 180)) > 0.94)
    .map((o) => ({ at: o.at ?? [0, 0, 0], r: Math.max(Math.abs(o.scale?.[0] ?? 1), Math.abs(o.scale?.[1] ?? 1)) * (o.kind === 'torus' ? 1.4 : 1) })).filter((w) => w.r > 0.06).sort((a, b) => b.r - a.r);
  const found: typeof round = [];
  for (const w of round) if (!found.some((f) => Math.hypot(f.at[0] - w.at[0], f.at[2] - w.at[2]) < f.r * 0.6 && Math.abs(f.at[1] - w.at[1]) < f.r * 1.2)) found.push(w);
  const low = Math.min(...found.map((w) => w.at[2] - w.r));
  const down = found.filter((w) => w.at[2] - w.r < low + w.r * 0.4).length;
  return down > 1 ? down : 0;
}
const CAR_NAME = /(^|[-_ ])(car|van|bus|truck|lorry|jeep|taxi|buggy|kart|tractor|racer|scooter|motorbike|motorcycle|bike)s?([-_ ]|$)/i;
/** Whether a kind is one to drive, or could be. */
export const canDrive = (g: Game, kind: string): boolean => { const k = g.kinds.get(kind); return !!k && !k.mind && !GROUND.test(kind) && (!!k.drive || wheelsOf(k) > 0 || CAR_NAME.test(kind) || CAR_NAME.test(k.name)); };

/** Who is at the wheel. */
export type Who = 'you' | 'enter' | 'itself' | 'stands';
export const WHO: Record<Who, string> = { you: 'You drive it', enter: 'You can get in and out', itself: 'It drives by itself', stands: 'It only stands there' };
export const whoOf = (g: Game, kind: string): Who => { const d = g.kinds.get(kind)?.drive; return !d ? 'stands' : g.file.play === kind ? 'you' : d.itself ? 'itself' : d.enter ? 'enter' : 'stands'; };

/** The one on foot there is to play, when one gets out of the car: nothing of it stands in the game. */
export function onFoot(g: Game): string | null {
  const used = new Set([...g.all.values()].flatMap((all) => all.map((t) => t.kind)));
  const free = [...g.kinds].filter(([id, k]) => !used.has(id) && !k.drive && !k.mind && !canDrive(g, id) && (k.look?.model || Object.keys(k.look?.moves ?? {}).length > 0));
  return free.sort(([, a], [, b]) => Object.keys(b.look?.moves ?? {}).length - Object.keys(a.look?.moves ?? {}).length)[0]?.[0] ?? null;
}
const turned = (degrees: number): [number, number] => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
/**
 * Somebody else is at the wheel. The one you drive is the one you play: it is taken from where it stands, and the level
 * starts there; given up, it stands beside the start, and you are on foot again.
 */
export function setWho(texts: Texts, g: Game, kind: string, who: Who, thing?: string): Patch {
  const now = whoOf(g, kind);
  const drive = changeKind(texts, kind, (k) => {
    if (who === 'stands') { delete k.drive; return; }
    const { itself: _i, enter: _e, ...rest } = k.drive ?? {};
    k.drive = { ...rest, ...(who === 'itself' && { itself: true }), ...(who === 'enter' && { enter: true }) };
  });
  const after = { ...texts, ...drive } as Texts;
  if (who === 'you' && now !== 'you') {
    const t = g.things.find((x) => x.id === thing) ?? g.things.find((x) => x.kind === kind), had = g.kinds.get(g.file.play)?.drive && g.file.play !== kind ? g.file.play : null;
    const start = t ? changeFile(after, (f) => { f.play = kind; f.start = tidy([t.at[0], t.at[1], t.at[2] + 0.1]); f.facing = Math.round(t.turn?.[2] ?? 0); }, g.level) : changeFile(after, (f) => { f.play = kind; });
    // The car one had until now stands where this one was not.
    const left = had && !g.things.some((x) => x.kind === had) ? addThing(t ? { ...g, things: g.things.filter((x) => x.id !== t.id) } : g, { kind: had, at: g.file.start, turn: [0, 0, g.file.facing ?? 0] }).patch : null;
    return { ...drive, ...start, ...(t && removeThing(g, t.id)), ...left };
  }
  if (now === 'you' && who !== 'you') {
    const foot = onFoot(g);
    if (!foot) return {};
    const [c, s] = turned(g.file.facing ?? 0), at: V3 = [g.file.start[0] + s * 2.2, g.file.start[1] - c * 2.2, g.file.start[2]];
    return { ...drive, ...changeFile(after, (f) => { f.play = foot; }), ...addThing(g, { kind, at, turn: [0, 0, g.file.facing ?? 0] }).patch };
  }
  return drive;
}
/** Another is who one plays, from a list: one on wheels goes from now on, and a car nobody sits in any more stands beside the start. */
export function playAs(texts: Texts, g: Game, kind: string): Patch {
  if (canDrive(g, kind)) return setWho(texts, g, kind, 'you');
  const was = g.file.play, patch = changeFile(texts, (f) => { f.play = kind; });
  if (!g.kinds.get(was)?.drive || g.things.some((t) => t.kind === was)) return patch;
  const gets = setWho(texts, { ...g, file: { ...g.file, play: kind } }, was, 'enter'), [c, s] = turned(g.file.facing ?? 0);
  return { ...patch, ...gets, ...addThing(g, { kind: was, at: [g.file.start[0] + s * 2.2, g.file.start[1] - c * 2.2, g.file.start[2]], turn: [0, 0, g.file.facing ?? 0] }).patch };
}
export const setDrive = (texts: Texts, kind: string, to: Partial<Drive>): Patch => changeKind(texts, kind, (k) => { k.drive = { ...k.drive, ...to }; });
export const setWeight = (texts: Texts, kind: string, kg: number): Patch => changeKind(texts, kind, (k) => { k.body = { ...k.body, kg }; });

/** Words for how it goes, each with the number it is. */
export interface Word { id: string; words: string; is: number }
export const QUICK: readonly Word[] = [{ id: 'slow', words: 'slow to start', is: 3 }, { id: 'quick', words: 'quick', is: 7 }, { id: 'very', words: 'very quick', is: 11 }];
export const GRIPS: readonly Word[] = [{ id: 'badly', words: 'badly', is: 0.7 }, { id: 'well', words: 'well', is: 1 }, { id: 'very', words: 'very well', is: 1.35 }];
export const SLIDES: readonly Word[] = [{ id: 'never', words: 'stays on its line', is: 0 }, { id: 'little', words: 'slides a little', is: 0.3 }, { id: 'lot', words: 'slides a lot', is: 0.8 }];
/** The word nearest to a number. */
export const wordOf = (all: readonly Word[], n: number): Word => all.reduce((a, b) => (Math.abs(b.is - n) < Math.abs(a.is - n) ? b : a));
export const gripWords = (grip: number): string => (grip < 0.45 ? 'Ice' : grip < 0.65 ? 'Snow' : grip < 0.85 ? 'Wet road' : grip < 1.2 ? 'Dry road' : 'Racing tires');
const NUMBERS = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
export const wheelWords = (n: number): string => (n ? `${NUMBERS[n] ?? n}, found by themselves` : 'None to be seen');

/** A car for a game that has none, and where it goes: the one you play from now on. */
export function readyCar(texts: Texts, g: Game): Patch {
  let id = 'car';
  for (let n = 2; g.kinds.has(id); n++) id = `car-${n}`;
  const patch: Patch = { [`kinds/${id}.json`]: `${written(CAR)}\n` }, next = readGame(apply(texts, patch), [], g.level);
  return 'problem' in next ? {} : { ...patch, ...setWho(apply(texts, patch), next, id, 'you') };
}
const red = { colour: '#e4572e', rough: 0.35, metal: 0 }, cream = { colour: '#f6efe2', rough: 0.5, metal: 0 };
const block = (name: string, at: V3, scale: V3, material: object, round: number) => ({ name, kind: 'cube', at, scale, material, modifiers: [{ type: 'bevel', width: round, segments: 3 }], smooth: true });
const CAR = {
  version: 1, name: 'Car', drive: { speed: 25 },
  look: { objects: [
    block('Body', [0, 0, 0.55], [1.72, 0.72, 0.22], red, 0.16), block('Nose', [1.02, 0, 0.72], [0.62, 0.6, 0.12], red, 0.1), block('Back', [-1.2, 0, 0.74], [0.46, 0.62, 0.14], red, 0.1),
    block('Glass', [-0.12, 0, 0.98], [0.78, 0.57, 0.26], { colour: '#2b3a4a', rough: 0.12, metal: 0 }, 0.2), block('Roof', [-0.18, 0, 1.24], [0.6, 0.52, 0.06], cream, 0.055),
    ...[1, -1].map((x) => block('Bumper', [1.72 * x, 0, 0.42], [0.07, 0.66, 0.08], { colour: '#d9d9de', rough: 0.25, metal: 0.8 }, 0.05)),
    ...[1, -1].map((y) => ({ name: 'Lamp', kind: 'sphere', at: [1.64, 0.44 * y, 0.68], scale: [0.07, 0.12, 0.12], smooth: true, material: { colour: '#fff3cf', rough: 0.3, metal: 0, emit: 2 } })),
    ...[1, -1].map((y) => ({ name: 'Tail lamp', kind: 'sphere', at: [-1.66, 0.46 * y, 0.7], scale: [0.05, 0.13, 0.07], smooth: true, material: { colour: '#c81f16', rough: 0.3, metal: 0, emit: 0.25 } })),
    ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].flatMap(([x, y]) => [
      block('Arch', [1.08 * x!, 0.68 * y!, 0.58], [0.46, 0.16, 0.16], red, 0.13),
      { name: 'Tire', kind: 'cylinder', at: [1.08 * x!, 0.74 * y!, 0.34], turn: [90, 0, 0], scale: [0.34, 0.34, 0.13], smooth: true, material: { colour: '#232326', rough: 0.9, metal: 0 } },
      { name: 'Hub', kind: 'cylinder', at: [1.08 * x!, 0.76 * y!, 0.34], turn: [90, 0, 0], scale: [0.19, 0.19, 0.125], smooth: true, material: cream },
      block('Spoke', [1.08 * x!, 0.8 * y!, 0.34], [0.17, 0.09, 0.035], { colour: '#26262b', rough: 0.5, metal: 0 }, 0.01),
    ]),
  ] },
};

// ---- Roads -----------------------------------------------------------------------------------------------------------

/** A road by the thing it lies on, and its number among what was done to that one's ground. */
export interface RoadAt { id: string; n: number }
/** What the brush for roads did: a new one, or one that is otherwise now; where what rests on the ground is, and what stood in its way. */
export interface Paved { id: string; n: number | null; stroke: Stroke; moved: { id: string; at: V3 }[]; start: V3 | null; cleared: string[] }
export interface Race { laps?: number; flags?: number; others?: string[] }
export const RACE = { laps: 3, flags: 4 } as const;
export const SURFACES: readonly { id: NonNullable<Stroke['of']>; name: string }[] = [{ id: 'asphalt', name: 'Asphalt' }, { id: 'dirt', name: 'Dirt' }, { id: 'gravel', name: 'Gravel' }];

export const roadOf = (g: Game, at: RoadAt | null): Stroke | null => { const s = at && g.things.find((t) => t.id === at.id)?.ground?.[at.n]; return s && s.do === 'road' ? s : null; };
const withGround = (g: Game, id: string, ground: (was: Stroke[]) => Stroke[]): Patch => squares(g, g.things.map((t) => { if (t.id !== id) return bare(t); const next = ground([...(t.ground ?? [])]), b = bare(t); if (next.length) b.ground = next; else delete b.ground; return b; }), inPlace(g));
export function paveRoad(g: Game, texts: Texts, { id, n, stroke, moved, start, cleared }: Paved): Patch {
  const to = new Map(moved.map((m) => [m.id, tidy(m.at)])), gone = new Set(cleared);
  const all = g.things.filter((t) => !gone.has(t.id)).map((t) => {
    const b = bare(t), at = to.get(t.id), ground = [...(t.ground ?? [])];
    if (t.id === id) { if (n === null) ground.push(stroke); else ground[n] = stroke; }
    return { ...b, ...(at && { at }), ...(t.id === id && { ground }) };
  });
  return { ...squares(g, all, inPlace(g)), ...(start && changeFile(texts, (f) => { f.start = tidy(start); }, g.level)) };
}
export const changeRoad = (g: Game, at: RoadAt, change: (road: Stroke) => void): Patch => withGround(g, at.id, (all) => all.map((s, n) => { if (n !== at.n) return s; const next = structuredClone(s); change(next); return next; }));
export const removeRoad = (g: Game, at: RoadAt): Patch => withGround(g, at.id, (all) => all.filter((_, n) => n !== at.n));
/** Those one can race against: the other cars first, and the one you drive when there are none. */
export function racers(g: Game, many: number): string[] {
  const cars = [...g.kinds.keys()].filter((k) => canDrive(g, k) && g.kinds.get(k)?.drive), others = cars.filter((k) => k !== g.file.play), from = others.length ? others : cars;
  return from.length ? Array.from({ length: many }, (_, i) => from[i % from.length]!) : [];
}
export const laneWords = (wide: number): string => (wide < 4.5 ? 'one car' : wide < 9.5 ? 'two cars' : wide < 13 ? 'three cars' : 'four cars');
/** What is said of a race: who one races against, by name when it is one. */
export const againstWords = (g: Game, others: readonly string[]): string => (others.length === 0 ? 'nobody' : others.length === 1 ? nameOf(g, others[0]!) : `${others.length} others`);
