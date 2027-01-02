import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readGame, type Game } from './play-format';
import { DOES, doingsOf, moveFor, movesOf, setMove, setStiff } from './play-moves';

const kind = (look: object, more: object = {}) => JSON.stringify({ version: 1, name: 'Ada', look: { model: 'models/ada.glb', ...look }, ...more });
const texts = (ada: string) => ({ 'game.json': JSON.stringify({ version: 1, name: 'G', play: 'ada', start: [0, 0, 0] }), 'rules.json': '{"version":1,"rules":[]}', 'kinds/ada.json': ada });
const game = (t: Record<string, string>) => readGame(t) as Game;
const MOVES = { idle: 0, walk: 1.1, run: 6.1, jump: 0, air: 0, sword: 0, punch: 0, 'Stroll_A': 1 };

describe('which move is for what', () => {
  it('knows the same words as the engine, in the same order', () => {
    const engine = readFileSync(new URL('../../../../../crates/mobius-play/src/model.rs', import.meta.url), 'utf8'), from = engine.indexOf('pub const DOES'), list = engine.slice(engine.indexOf('= [', from), engine.indexOf('];', from));
    expect([...list.matchAll(/\("(\w+)", &\[([^\]]+)\]\)/g)].map((m) => [m[1], [...m[2]!.matchAll(/"(\w+)"/g)].map((w) => w[1])])).toEqual(DOES.map(([d, words]) => [d, [...words]]));
  });
  it('goes by the names, unless one says otherwise, and keeps only what the names do not say', () => {
    const t = texts(kind({ moves: MOVES })), g = game(t), names = Object.keys(MOVES), k = g.kinds.get('ada');
    expect(['stand', 'walk', 'run', 'jump', 'fall', 'throw', 'swing', 'hurt'].map((d) => moveFor(k, names, d as 'stand'))).toEqual(['idle', 'walk', 'run', 'jump', 'air', 'punch', 'sword', null]);
    const other = setMove(t, g, 'ada', names, 'walk', 'Stroll_A'), then = { ...t, ...other } as Record<string, string>;
    expect(JSON.parse(then['kinds/ada.json']!).look.does).toEqual({ walk: 'Stroll_A' });
    const back = JSON.parse(setMove(then, game(then), 'ada', names, 'walk', 'walk')['kinds/ada.json']!);
    expect(back.look.does).toBeUndefined();
    expect(JSON.parse(setMove(t, g, 'ada', names, 'swing', null)['kinds/ada.json']!).look.does).toEqual({ swing: '' });
    expect(JSON.parse(setStiff(t, 'ada', true)['kinds/ada.json']!).look.stiff).toBe(true);
  });
  it('says what someone does in this game, and reads the moves of a model that lists none', () => {
    const g = game(texts(kind({ moves: MOVES }, { can: [{ key: 'e', to: { swing: {} } }] })));
    expect(doingsOf(g, 'ada')).toEqual(['stand', 'walk', 'run', 'jump', 'fall', 'swing', 'hurt', 'cheer']);
    const model = readFileSync(new URL('../../../../../crates/mobius-play/world/games/lantern-island/models/explorer.glb', import.meta.url)).toString('base64');
    expect(Object.keys(movesOf(game(texts(kind({}))).kinds.get('ada'), { 'models/ada.glb': model }))).toEqual(['stand', 'run', 'rise', 'drop', 'cheer']);
  });
});
