import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readGame, type Game } from './play-format';
import { CALM, MOODS, setMood } from './play-moods';
import { DOES, doingsOf, hangs, hasFace, moveFor, movesOf, setMove, setStiff, setSways } from './play-moves';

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
  it('knows who has hair or a skirt that hangs, and keeps how loose it is only when it is not as usual', () => {
    const model = (...parts: [string, number][]) => {
      const json = new TextEncoder().encode(JSON.stringify({ materials: parts.map(([name]) => ({ name })), accessors: parts.map(([, tall]) => ({ min: [0, 1, 0], max: [0, 1 + tall, 0] })), meshes: [{ primitives: parts.map((_, n) => ({ material: n, attributes: { POSITION: n } })) }] }));
      return Buffer.concat([Buffer.from('glTF'), Buffer.from(new Uint32Array([2, 20 + json.length, json.length, 0x4e4f534a]).buffer), json]).toString('base64');
    };
    const t = texts(kind({ moves: MOVES })), k = game(t).kinds.get('ada'), of = (...parts: [string, number][]) => hangs(k, { 'models/ada.glb': model(...parts) });
    expect(of(['Hair', 0.35], ['Long skirt material', 0.9])).toEqual({ hair: true, skirt: true });
    expect(of(['Hair', 0.2], ['Dress shoes, black material', 0.1])).toEqual({ hair: false, skirt: false });
    const loose = { ...t, ...setSways(t, 'ada', 0.8) } as Record<string, string>;
    expect(JSON.parse(loose['kinds/ada.json']!).look.sways).toBe(0.8);
    expect(JSON.parse(setSways(loose, 'ada', 0.5)['kinds/ada.json']!).look).not.toHaveProperty('sways');
  });
  it('keeps a mood only when it is not the usual one, and knows who has a face that moves', () => {
    const t = texts(kind({ moves: MOVES })), sad = { ...t, ...setMood(t, 'ada', 'sad') } as Record<string, string>;
    expect(JSON.parse(sad['kinds/ada.json']!).look.mood).toBe('sad');
    expect(JSON.parse(setMood(sad, 'ada', CALM)['kinds/ada.json']!).look).not.toHaveProperty('mood');
    expect(MOODS.map((m) => m.id)).toContain(CALM);
    const model = readFileSync(new URL('../../../../../crates/mobius-play/world/games/lantern-island/models/explorer.glb', import.meta.url)).toString('base64');
    expect(hasFace(game(t).kinds.get('ada'), { 'models/ada.glb': model })).toBe(false);
  });
  it('says what someone does in this game, and reads the moves of a model that lists none', () => {
    const g = game(texts(kind({ moves: MOVES }, { can: [{ key: 'e', to: { swing: {} } }] })));
    expect(doingsOf(g, 'ada')).toEqual(['stand', 'walk', 'run', 'jump', 'fall', 'swing', 'hurt', 'cheer']);
    const model = readFileSync(new URL('../../../../../crates/mobius-play/world/games/lantern-island/models/explorer.glb', import.meta.url)).toString('base64');
    expect(Object.keys(movesOf(game(texts(kind({}))).kinds.get('ada'), { 'models/ada.glb': model }))).toEqual(['stand', 'run', 'rise', 'drop', 'cheer']);
  });
});
