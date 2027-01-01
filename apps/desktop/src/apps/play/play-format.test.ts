import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { addThing, apply, between, changeFile, changeRules, changeThing, differences, doWords, listed, readGame, removeThing, several, undoing, whenWords, written, type Game, type Texts } from './play-format';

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
    expect(['Bush', 'Berry', 'Key', 'Lantern'].map(several)).toEqual(['Bushes', 'Berries', 'Keys', 'Lanterns']);
  });
  it('a change is said', () => {
    const higher = game(apply(TEXTS, changeFile(TEXTS, (f) => { f.moves = { ...f.moves, jump: 1.8 }; })));
    expect(differences(island, higher)).toEqual(['Jump is now 1.8 m, was 1.2 m']);
    const more = game(apply(TEXTS, { ...addThing(island, { kind: 'tree', at: [0, 1, 0] }).patch, ...changeRules(island.rules.slice(0, 2)) }));
    expect(differences(island, more)).toEqual(['1 tree added', 'One rule is different']);
    expect(differences(island, island)).toEqual([]);
  });
});
