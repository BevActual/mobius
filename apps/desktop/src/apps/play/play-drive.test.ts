import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { apply, canBePlayed, differences, readGame, undoing, whenWords, ifWords, type Game, type Texts } from './play-format';
import { GRIPS, againstWords, canDrive, changeRoad, onFoot, paveRoad, playAs, racers, readyCar, removeRoad, roadOf, setDrive, setWho, wheelsOf, whoOf, wordOf } from './play-drive';

const GAMES = fileURLToPath(new URL('../../../../../crates/mobius-play/world/games/', import.meta.url));
const of = (name: string): Texts => Object.fromEntries(['game.json', 'rules.json', ...['kinds', 'squares'].flatMap((f) => (existsSync(`${GAMES}${name}/${f}`) ? readdirSync(`${GAMES}${name}/${f}`).map((x) => `${f}/${x}`) : []))].map((p) => [p, readFileSync(`${GAMES}${name}/${p}`, 'utf8')]));
const game = (texts: Texts): Game => { const g = readGame(texts); if ('problem' in g) throw new Error(g.problem); return g; };
const ISLAND = of('lantern-island'), island = game(ISLAND);
// As it is started: with the kinds of Lantern Island, which are not in its own folder.
const COAST: Texts = { ...Object.fromEntries(Object.entries(ISLAND).filter(([p]) => p.startsWith('kinds/'))), ...of('coast-road') }, coast = game(COAST);
const ROAD = { id: 'land-1', n: 0 };

describe('one on wheels', () => {
  it('is known by its wheels, or by its name', () => {
    expect(wheelsOf(coast.kinds.get('car-red'))).toBe(4);
    expect(['car-red', 'cone', 'house', 'land', 'lantern', 'explorer'].filter((k) => canDrive(coast, k))).toEqual(['car-red']);
    expect([...island.kinds.keys()].filter((k) => canDrive(island, k))).toEqual([]);
  });
  it('comes with Play, for a game that has none', () => {
    const next = apply(ISLAND, readyCar(ISLAND, island)), g = game(next);
    expect([g.file.play, whoOf(g, 'car'), wheelsOf(g.kinds.get('car')), g.file.start]).toEqual(['car', 'you', 4, island.file.start]);
    expect(onFoot(g)).toBe('explorer');
    // And one is on foot again, with the car beside where one starts.
    const back = game(apply(next, playAs(next, g, 'explorer')));
    expect([back.file.play, whoOf(back, 'car'), back.things.filter((t) => t.kind === 'car').length]).toEqual(['explorer', 'enter', 1]);
  });
  it('is the one you play once you drive it, from where it stood, and stands there again when you do not', () => {
    const out = apply(COAST, setWho(COAST, coast, 'car-red', 'enter')), on = game(out), car = on.things.find((t) => t.kind === 'car-red')!;
    expect([on.file.play, whoOf(on, 'car-red'), canBePlayed(on, 'explorer')]).toEqual(['explorer', 'enter', true]);
    expect(Math.hypot(car.at[0] - coast.file.start[0], car.at[1] - coast.file.start[1])).toBeCloseTo(2.2, 2);
    const again = game(apply(out, setWho(out, on, 'car-red', 'you', car.id)));
    expect([again.file.play, again.file.start.slice(0, 2), again.things.filter((t) => t.kind === 'car-red').length]).toEqual(['car-red', car.at.slice(0, 2), 0]);
    expect(again.kinds.get('car-red')!.drive).toEqual(coast.kinds.get('car-red')!.drive);
  });
  it('goes as its words say', () => {
    expect(wordOf(GRIPS, 0.95).words).toBe('well');
    expect(game(apply(COAST, setDrive(COAST, 'car-blue', { grip: 0.7 }))).kinds.get('car-blue')!.drive).toMatchObject({ grip: 0.7, slides: coast.kinds.get('car-blue')!.drive!.slides });
  });
});

describe('a road', () => {
  it('is changed, taken away and put back with what is beside it', () => {
    const road = roadOf(coast, ROAD)!;
    expect(road.race).toEqual({ laps: 3, flags: 4, others: ['car-blue', 'car-yellow'] });
    const dirt = changeRoad(coast, ROAD, (r) => { r.of = 'dirt'; }), next = apply(COAST, dirt);
    expect(Object.keys(dirt)).toHaveLength(1);
    expect(roadOf(game(next), ROAD)!.of).toBe('dirt');
    expect(apply(next, undoing(COAST, dirt))).toEqual(COAST);
    expect(roadOf(game(apply(COAST, removeRoad(coast, ROAD))), ROAD)).toBeNull();
    expect(roadOf(coast, { id: 'nobody', n: 0 })).toBeNull();
  });
  it('is drawn and bent as the brush says, and what stood in its way goes', () => {
    const stroke = { do: 'road' as const, along: [[0, 0], [30, 0]] as [number, number][], wide: 8 }, tree = coast.things.find((t) => t.kind !== 'land' && t.kind !== 'sea')!;
    const more = game(apply(COAST, paveRoad(coast, COAST, { id: 'land-1', n: null, stroke, moved: [], start: [0, 0, 1], cleared: [tree.id] })));
    expect(roadOf(more, { id: 'land-1', n: coast.things.find((t) => t.id === 'land-1')!.ground!.length })).toEqual(stroke);
    expect([more.things.some((t) => t.id === tree.id), more.file.start]).toEqual([false, [0, 0, 1]]);
    expect(roadOf(game(apply(COAST, paveRoad(coast, COAST, { id: 'land-1', n: 0, stroke, moved: [], start: null, cleared: [] }))), ROAD)).toEqual(stroke);
    expect(differences(coast, more)[0]).toContain('taken away');
  });
  it('has others to race against, and a rule for how one comes in', () => {
    expect(racers(coast, 3)).toEqual(['car-blue', 'car-yellow', 'car-blue']);
    expect([againstWords(coast, []), againstWords(coast, ['car-blue']), againstWords(coast, ['car-blue', 'car-yellow'])]).toEqual(['nobody', coast.kinds.get('car-blue')!.name, '2 others']);
    expect(whenWords(coast, { finishes: 1 })).toBe('When you come first in the race');
    expect(ifWords(coast, { finishes: 3 })).toBe('you came third or better');
  });
});
