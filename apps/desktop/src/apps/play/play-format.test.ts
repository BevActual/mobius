import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { addLevel, addThing, agoWords, apply, between, changeFile, changeKind, changeRules, changeThing, connect, differences, doWords, fallsIn, FIRST, hardness, listed, mapOf, meets, moveCloser, nextWords, paper, partsOf, soundName, SOUNDS, readGame, removeLevel, removeThing, renameLevel, ruleWords, setMeets, setMind, scatter, scattered, shapeGround, several, speedWords, undoing, ways, waysOn, wentWords, whenWords, written, type Game, type Past, type Texts, type V3 } from './play-format';

const FOLDER = fileURLToPath(new URL('../../../../../crates/mobius-play/world/games/lantern-island/', import.meta.url));
const files = (folder: string) => readdirSync(FOLDER + folder).map((f) => `${folder}/${f}`);
const TEXTS: Texts = Object.fromEntries(['game.json', 'rules.json', ...files('kinds'), ...files('squares')].map((p) => [p, readFileSync(FOLDER + p, 'utf8')]));
const game = (texts: Texts): Game => { const g = readGame(texts, files('sounds')); if ('problem' in g) throw new Error(g.problem); return g; };
const island = game(TEXTS);

describe('a game’s files', () => {
  it('are read, and say what is wrong with them', () => {
    expect(island.file.name).toBe('Lantern Island');
    expect(island.things.filter((t) => t.kind === 'lantern')).toHaveLength(8);
    expect(island.sounds).toContain('chime');
    expect(readGame({ ...TEXTS, 'kinds/lantern.json': '{' })).toEqual({ problem: 'kinds/lantern.json could not be read.' });
    expect(readGame({ 'game.json': '{}' })).toHaveProperty('problem');
  });
  it('keep each stroke on the ground it was made on, with what stands there', () => {
    const lantern = island.things.find((t) => t.id === 'lantern-1')!, on = island.things.find((t) => t.id === 'start-island-1')!;
    const stroke = { do: 'raise' as const, along: [[1.7, 1.75] as [number, number]], wide: 3, by: 0.8 };
    const once = apply(TEXTS, shapeGround(island, TEXTS, { id: on.id, stroke, moved: [{ id: lantern.id, at: [1.7, 1.75, 0.8] }], start: [-0.6, -0.6, 0.1] }));
    const now = game(once), twice = shapeGround(now, once, { id: on.id, stroke: { ...stroke, do: 'path' }, moved: [], start: null });
    expect(now.things.find((t) => t.id === on.id)!.ground).toEqual([stroke]);
    expect(now.things.find((t) => t.id === lantern.id)!.at).toEqual([1.7, 1.75, 0.8]);
    expect(now.file.start).toEqual([-0.6, -0.6, 0.1]);
    expect(Object.keys(twice)).toEqual([on.in]);
    expect(game(apply(once, twice)).things.find((t) => t.id === on.id)!.ground!.map((s) => s.do)).toEqual(['raise', 'path']);
    expect(differences(island, now)).toEqual(['The ground of the first island is shaped', 'One thing moved']);
    expect(apply(once, undoing(TEXTS, shapeGround(island, TEXTS, { id: on.id, stroke, moved: [], start: [0, 0, 1] })))['game.json']).toBe(TEXTS['game.json']);
  });
  it('scatter the game’s own trees and rocks, each with a name of its own', () => {
    expect(scattered(island, 'trees')).toEqual(['tree']);
    expect(scattered(island, 'rocks')).toEqual(['rock']);
    const now = game(apply(TEXTS, scatter(island, ['tree'], [[1, 1, 0], [70, 1, 0]], () => 0.5))), more = now.things.filter((t) => !island.things.some((x) => x.id === t.id));
    expect(more.map((t) => [t.kind, t.turn, t.size])).toEqual([['tree', [0, 0, 180], 1.05], ['tree', [0, 0, 180], 1.05]]);
    expect(new Set(now.things.map((t) => t.id)).size).toBe(now.things.length);
    expect(more.map((t) => t.in)).toEqual(['squares/0_0.json', 'squares/1_0.json']);
  });
  it('offer the sounds every game has', () => {
    const made = readdirSync(fileURLToPath(new URL('../../../../../crates/mobius-audio/game-sounds/', import.meta.url))).filter((f) => f.endsWith('.ogg')).map((f) => f.slice(0, -4));
    expect(SOUNDS).toEqual(made.filter((s) => !s.startsWith('step')).sort());
    expect(soundName('pick-up')).toBe('Pick up');
  });
  it('change only where the change is, and go back again', () => {
    const lantern = island.things.find((t) => t.kind === 'lantern')!;
    const patch = changeThing(island, lantern.id, { size: 2 });
    expect(Object.keys(patch)).toEqual([lantern.in]);
    const next = apply(TEXTS, patch);
    expect(game(next).things.find((t) => t.id === lantern.id)!.size).toBe(2);
    expect(apply(next, undoing(TEXTS, patch))).toEqual(TEXTS);
    expect(between(next, TEXTS)).toEqual(undoing(TEXTS, patch));
  });
  it('move a thing to the square it is carried into', () => {
    const next = game(apply(TEXTS, changeThing(island, 'plank-1', { at: [70, -3, 0] })));
    expect(next.things.find((t) => t.id === 'plank-1')).toMatchObject({ in: 'squares/1_-1.json', at: [70, -3, 0], turn: [0, 0, 23] });
    expect(next.things).toHaveLength(island.things.length);
  });
  it('take a new thing under a name of its own, and lose one', () => {
    const { id, patch } = addThing(island, { kind: 'plank', at: [1.23456, 2, 0] });
    expect(island.things.some((t) => t.id === id)).toBe(false);
    const next = game(apply(TEXTS, patch));
    expect(next.things.find((t) => t.id === id)!.at).toEqual([1.235, 2, 0]);
    expect(game(apply(TEXTS, removeThing(island, 'plank-1'))).things).toHaveLength(island.things.length - 1);
  });
  it('are written as they were', () => {
    expect(`${written(JSON.parse(TEXTS['game.json']!))}\n`).toBe(TEXTS['game.json']);
  });
});

describe('in words', () => {
  it('rules are sentences', () => {
    expect(island.rules.map((r) => whenWords(island, r.when))).toEqual(['When the explorer first touches a lantern', 'When all 8 lanterns are lit', 'When the explorer falls off']);
    expect(island.rules[0]!.do.map((d) => doWords(island, d))).toEqual(['It lights up', 'Chime plays', 'Adds one to lanterns']);
    expect(island.rules[1]!.do.map((d) => doWords(island, d))).toEqual(['The lighthouse lights up', 'Shine plays', 'Says “The lighthouse shines”', 'You win']);
  });
  it('the list has what the rules are about first', () => {
    expect(listed(island)).toMatchObject({ you: 'explorer', find: ['lighthouse', 'lantern'].sort((a, b) => island.things.findIndex((t) => t.kind === a) - island.things.findIndex((t) => t.kind === b)) });
    expect(['Bush', 'Berry', 'Key', 'Lantern', 'Snowman'].map(several)).toEqual(['Bushes', 'Berries', 'Keys', 'Lanterns', 'Snowmen']);
  });
  it('a change is said', () => {
    const higher = game(apply(TEXTS, changeFile(TEXTS, (f) => { f.moves = { ...f.moves, jump: 1.8 }; })));
    expect(differences(island, higher)).toEqual(['Jump is now 1.8 m, was 1.2 m']);
    const more = game(apply(TEXTS, { ...addThing(island, { kind: 'tree', at: [0, 1, 0] }).patch, ...changeRules(island.rules.slice(0, 2)) }));
    expect(differences(island, more)).toEqual(['1 tree added', 'One rule is different']);
    expect(differences(island, island)).toEqual([]);
  });
});

/** Lantern Trail is laid over Lantern Island's kinds (crates/mobius-play/world/src/starts.rs). */
const OVER = FOLDER.replace('lantern-island', 'lantern-trail');
const walk = (at: string): string[] => readdirSync(OVER + at, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(`${at}${f.name}/`) : [`${at}${f.name}`]));
const TRAIL: Texts = { ...Object.fromEntries(Object.entries(TEXTS).filter(([p]) => p.startsWith('kinds/'))), ...Object.fromEntries(walk('').filter((p) => p.endsWith('.json')).map((p) => [p, readFileSync(OVER + p, 'utf8')])) };
const trailAt = (texts: Texts, level = FIRST): Game => { const g = readGame(texts, files('sounds'), level); if ('problem' in g) throw new Error(g.problem); return g; };
const trail = trailAt(TRAIL);

describe('levels', () => {
  it('are read, each with its own things and light', () => {
    expect(trail.levels.map((l) => l.name)).toEqual(['First Light', 'Night Watch', 'Snow Harbor']);
    const snow = trailAt(TRAIL, 'snow-harbor');
    expect(snow.things.every((t) => t.in.startsWith('levels/snow-harbor/squares/'))).toBe(true);
    expect(snow.file.sky).not.toEqual(trail.file.sky);
    expect(Object.keys(addThing(snow, { kind: 'lantern', at: [1, 1, 0] }).patch)).toEqual(['levels/snow-harbor/squares/0_0.json']);
  });
  it('are joined by the rules that lead on', () => {
    expect(ways(trail).map(({ from, to, words }) => [from, to, words])).toEqual([['first', 'snow-harbor', 'All lanterns lit'], ['snow-harbor', 'night-watch', 'Through the gate']]);
    expect([...mapOf(trail)].sort((a, b) => a[1].across - b[1].across).map(([id]) => id)).toEqual(['first', 'snow-harbor', 'night-watch']);
    expect(waysOn(trail, 'snow-harbor').map((w) => w.words)).toContain('Through the gate');
  });
  it('a new one comes after the last, which then leads on to it', () => {
    const { id, patch } = addLevel(TRAIL, trail, 'Deep Cave', 'night-watch', false), next = trailAt(apply(TRAIL, patch), id);
    expect(id).toBe('deep-cave');
    expect(next.things).toHaveLength(trail.all.get('night-watch')!.length);
    expect(ways(next).at(-1)).toMatchObject({ from: 'night-watch', to: 'deep-cave' });
    expect(next.rules.filter((r) => r.do.includes('win')).map((r) => r.in)).toEqual(['deep-cave']);
    expect(differences(trail, trailAt(apply(TRAIL, patch)))[0]).toBe('A new level, Deep Cave');
    const bare = addLevel(TRAIL, trail, 'Deep Cave', FIRST, true), only = trailAt(apply(TRAIL, bare.patch), bare.id);
    expect(only.things).toHaveLength(1);
    expect(Object.keys(bare.patch).filter((p) => p.includes('squares'))).toHaveLength(1);
  });
  it('a game of one place gets a second', () => {
    const { id, patch } = addLevel(TEXTS, island, 'Night', FIRST, false), next = game(apply(TEXTS, patch));
    expect(ways(next)).toMatchObject([{ from: FIRST, to: id }]);
    expect(next.rules.filter((r) => r.do.includes('win'))).toHaveLength(1);
  });
  it('one taken out is passed by', () => {
    const next = trailAt(apply(TRAIL, removeLevel(TRAIL, trail, 'snow-harbor')));
    expect(next.levels.map((l) => l.id)).toEqual(['first', 'night-watch']);
    expect(ways(next)).toMatchObject([{ from: 'first', to: 'night-watch' }]);
  });
  it('a way is changed, and taken out', () => {
    const gate = waysOn(trail, 'snow-harbor').find((w) => w.words === 'All lanterns lit')!;
    const next = trailAt(apply(TRAIL, connect(trail, 'snow-harbor', 'night-watch', gate.when)));
    expect(ways(next)[1]!.words).toBe('All lanterns lit');
    expect(ways(trailAt(apply(TRAIL, connect(trail, 'snow-harbor', 'night-watch', null))))).toHaveLength(1);
  });
  it('is renamed and lit in its own file', () => {
    expect(Object.keys(renameLevel(TRAIL, 'night-watch', 'Dark'))).toEqual(['levels/night-watch/level.json']);
    expect(trailAt(apply(TRAIL, renameLevel(TRAIL, FIRST, 'Dawn'))).levels[0]!.name).toBe('Dawn');
    const lit = changeFile(TRAIL, (f) => { f.sky = { ...f.sky, clear: 50 }; f.moves = { ...f.moves, jump: 2 }; }, 'night-watch');
    expect(Object.keys(lit).sort()).toEqual(['game.json', 'levels/night-watch/level.json']);
    expect(trailAt(apply(TRAIL, lit)).file).toMatchObject({ sky: trail.file.sky!, moves: { jump: 2 } });
  });
  it('says how it went', () => {
    const went = { won: true, seconds: 20, falls: 1, caught: 2, stuck: null, near: 'shade-2' };
    expect(wentWords(trail, went)).toBe('Fell once, caught twice, near the shade');
    expect(wentWords(trail, { ...went, falls: 0, caught: 0 })).toBe('Never fell');
    expect(hardness({ ...went, falls: 6 })).toBeGreaterThan(0.75);
    expect(hardness({ ...went, falls: 0, caught: 0 })).toBeLessThan(0.3);
  });
});

describe('one that moves by itself', () => {
  it('is somebody, and does what its card says', () => {
    expect(listed(trail).who.sort()).toEqual(['keeper', 'shade']);
    expect(meets(trail, 'shade')).toBe('heart');
    const back = trailAt(apply(TRAIL, setMeets(TRAIL, trail, 'shade', 'back')));
    expect(meets(back, 'shade')).toBe('back');
    // Its sound stays, and nothing else is changed.
    expect(back.rules.find((r) => 'touches' in r.when && r.when.touches.what === 'shade')!.do).toEqual(['back_to_start', { play: 'back' }]);
    expect(ruleWords(trail, trail.rules.find((r) => 'touches' in r.when && r.when.touches.what === 'shade')!)).toBe('When a shade catches the explorer');
  });
  it('has what it needs for what it is to do', () => {
    const at = (to: Parameters<typeof setMind>[3], kind = 'shade') => trailAt(apply(TRAIL, setMind(TRAIL, trail, kind, to)));
    expect(at({ then: 'throws' }).kinds.get('shade')!.mind).toMatchObject({ then: 'throws', throws: 'snowball' });
    expect(at({ then: 'talks' }).kinds.get('shade')!.mind!.says).toEqual(['Hello']);
    const rounds = at({ alone: 'round' }, 'keeper');
    expect(rounds.things.find((t) => t.kind === 'keeper')!.round).toHaveLength(2);
    expect(at(null).kinds.get('shade')!.mind).toBeUndefined();
    expect(speedWords(trail, 3.4)).toBe('A little slower than you');
  });
  it('a rock that comes alive, and hearts for a game that has none', () => {
    const alive = game(apply(TEXTS, setMind(TEXTS, island, 'rock', {})));
    expect(alive.kinds.get('rock')!.mind).toMatchObject({ then: 'chases' });
    const hurt = game(apply(TEXTS, setMeets(TEXTS, alive, 'rock', 'heart')));
    expect(hurt.file.hearts).toBe(3);
    expect(Object.keys(changeKind(TEXTS, 'rock', (k) => { k.name = 'Stone'; }))).toEqual(['kinds/rock.json']);
  });
});

describe('going back', () => {
  const at = trail.things.filter((t) => /start|middle|small/.test(t.kind))[1]!, on = trail.things.filter((t) => t.id !== at.id).slice(0, 2);
  const fell = (when: number, more: object = {}) => ({ at: when, level: FIRST, how: 'fell' as const, from: [at.at[0] - 4, at.at[1], at.at[2]] as V3, fell: [0, 0, 0] as V3, toward: at.id, ...more });
  const past: Past = { from: 0, now: 40, on: { [at.id]: on.map((t) => t.id) }, marks: [fell(5), fell(9), { at: 12, level: FIRST, how: 'counted', what: 'lanterns', to: 1 }, { at: 20, level: FIRST, how: 'caught', id: 'shade-1' }, { at: 30, level: FIRST, how: 'came', what: 'snow-harbor' }] };
  it('says what comes soon after a moment', () => {
    expect([3, 11, 19, 28, 35].map((t) => nextWords(trail, past, t))).toEqual(['Just before you fell', 'Just before the first lantern', 'Just before the shade caught you', 'Just before Snow Harbor', '']);
    expect([0.2, 1, 12, 75].map(agoWords)).toEqual(['Now', '1 second ago', '12 seconds ago', '1 min 15 s ago']);
  });
  it('puts falls by the same gap together, and brings the ground nearer with what stands on it', () => {
    const falls = fallsIn(past, [[0, 100, 100], [1, 300, 120], [3, 120, 110]]);
    expect(falls.map((f) => [f.how, f.marks])).toEqual([['fell', [0, 1]], ['caught', [3]]]);
    const next = trailAt(apply(TRAIL, moveCloser(trail, falls[0]!, past.on[at.id]!)));
    for (const t of [at, ...on]) expect(next.things.find((x) => x.id === t.id)!.at[0]).toBeCloseTo(t.at[0] - 0.5, 3);
    expect(next.things).toHaveLength(trail.things.length);
    expect(moveCloser(trail, falls[1]!, [])).toEqual({});
  });

  it('puts a picture over one part of a kind, and the color it had comes back', () => {
    const was = TEXTS, g = island, kind = [...g.kinds.keys()].find((k) => partsOf(g, k).length > 1)!, [one, other] = partsOf(g, kind);
    const with_ = apply(was, paper(was, kind, one!.name, { picture: 'pictures/sand.png', across: 2 }));
    expect(partsOf(game(with_), kind).slice(0, 2)).toEqual([{ name: one!.name, madeOf: null, picture: 'pictures/sand.png', across: 2, colour: one!.colour }, other]);
    expect(apply(with_, paper(with_, kind, one!.name, { picture: null }))[`kinds/${kind}.json`]).toBe(apply(was, paper(was, kind, one!.name, {}))[`kinds/${kind}.json`]);
  });

  it('makes one part of a surface, set as it lies, and a picture after it starts afresh', () => {
    const was = TEXTS, kind = [...island.kinds.keys()].find((k) => partsOf(island, k).length > 1)!, one = partsOf(island, kind)[0]!;
    const brick = apply(was, paper(was, kind, one.name, { madeOf: 'old-brick' }));
    expect(partsOf(game(brick), kind)[0]).toEqual({ ...one, madeOf: 'old-brick', across: 3.2 });
    const set = apply(brick, paper(brick, kind, one.name, { bumps: 1.5, shine: 1, tint: '#FFeedd', across: 2 }));
    expect(partsOf(game(set), kind)[0]).toEqual({ ...one, madeOf: 'old-brick', across: 2, bumps: 1.5, tint: '#FFeedd' });
    const sand = apply(set, paper(set, kind, one.name, { picture: 'pictures/sand.png' }));
    expect(partsOf(game(sand), kind)[0]).toEqual({ ...one, picture: 'pictures/sand.png' });
    expect(apply(set, paper(set, kind, one.name, { picture: null }))[`kinds/${kind}.json`]).toBe(apply(was, paper(was, kind, one.name, {}))[`kinds/${kind}.json`]);
  });
});
