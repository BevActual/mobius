import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { awayOf, changeLayers, drawnKind, farToNear, grounds, isSolid, layersOf, levelSheet, movesLeft, movesOf, paintSquares, painted, passes, setStrip, stripWords, type Sheet } from './play-flat';
import { addLevel, apply, canBePlayed, differences, FIRST, listed, readGame, undoing, type Game, type Texts } from './play-format';
import { drawingsIn, framesOf, speedOf } from './play-paint';

const WOOD = fileURLToPath(new URL('../../../../../crates/mobius-play/world/games/acorn-wood', import.meta.url));
const TEXTS: Texts = Object.fromEntries((readdirSync(WOOD, { recursive: true }) as string[]).map((p) => p.replaceAll('\\', '/')).filter((p) => p.endsWith('.json')).map((p) => [p, readFileSync(`${WOOD}/${p}`, 'utf8')]));
const game = (texts: Texts, at: string = FIRST): Game => { const g = readGame(texts, [], at); if ('problem' in g) throw new Error(g.problem); return g; };
const wood = game(TEXTS), sheet = (t: Texts, p = 'flat.json') => JSON.parse(t[p]!) as Sheet;

describe('the ground of a flat game', () => {
  it('has its solid kinds first, and none of them is a thing that stands there', () => {
    expect(grounds(wood)).toEqual(['meadow', 'snow', 'stone', 'ledge', 'ladder']);
    expect(grounds(wood).filter((k) => isSolid(wood, k))).toEqual(['meadow', 'snow', 'stone']);
    expect(Object.values(listed(wood)).flat()).not.toContain('meadow');
  });
  it('is painted square by square, and the map grows as far as it has to', () => {
    const was = sheet(TEXTS), one = apply(TEXTS, paintSquares(TEXTS, FIRST, { kind: 'snow', squares: [[9, 0], [-2, -5]] })), now = sheet(one);
    expect([now.left, now.low, now.rows.length, now.letters['@']]).toEqual([-2, -5, 15 - was.rows.findIndex((r) => /[^.]/.test(r)), 'snow']);
    // Up from the lowest row, and along from the first square.
    expect([now.rows.at(-1)![0], now.rows.at(-6)![11], now.rows.at(-6)!.slice(2, 13)]).toEqual(['@', '@', '#########@.']);
    expect(differences(wood, game(one))).toEqual(['The ground is painted another way']);
    // And taken away again, there is no more of it than before, and what it was is what undo gives back.
    const back = sheet(apply(one, paintSquares(one, FIRST, { kind: null, squares: [[9, 0], [-2, -5]] })));
    expect(back.rows.map((r) => r.replace(/\.+$/, '').slice(2)).filter(Boolean)).toEqual(was.rows.map((r) => r.replace(/\.+$/, '')).filter(Boolean));
    expect(apply(one, undoing(TEXTS, paintSquares(TEXTS, FIRST, { kind: 'snow', squares: [[9, 0]] })))).toEqual(TEXTS);
  });
  it('can be all taken away, and begun anew', () => {
    const all = sheet(TEXTS).rows.flatMap((r, n, { length }) => [...r].map((_, i): [number, number] => [i, -4 + length - 1 - n])), none = apply(TEXTS, paintSquares(TEXTS, FIRST, { kind: null, squares: all }));
    expect(sheet(none).rows).toEqual([]);
    expect(sheet(apply(none, paintSquares(none, FIRST, { kind: 'meadow', squares: [[5, 7], [6, 7]] })))).toMatchObject({ left: 0, low: 7, rows: ['.....##'] });
  });
  it('comes along to a new level, or only where one starts', () => {
    const add = (empty: boolean) => { const { id, patch } = addLevel(TEXTS, wood, 'Two', FIRST, empty); return apply(TEXTS, { ...patch, ...levelSheet(TEXTS, wood, FIRST, id, empty) }); };
    const [like, bare] = [add(false), add(true)];
    expect(sheet(like, 'levels/two/flat.json').rows).toEqual(sheet(TEXTS).rows);
    // What lies near and far is that of the first, until the level has its own.
    expect([sheet(like, 'levels/two/flat.json').layers, layersOf(like, 'two').length]).toEqual([undefined, 5]);
    expect([sheet(bare, 'levels/two/flat.json').rows, sheet(bare, 'levels/two/flat.json').low]).toEqual([Array.from({ length: 4 }, () => '#'.repeat(20)), -3]);
    expect(game(bare, 'two').things).toEqual([]);
  });
});

describe('near and far', () => {
  it('is from far to near, and each goes by as fast as it is far off', () => {
    const all = layersOf(TEXTS, FIRST);
    expect(farToNear(all).map((l) => l.layer.name)).toEqual(['Sky', 'Sun', 'Mountains', 'Hills', 'Leaves']);
    expect([-5, 0, 17, 40, 900].map((a) => [awayOf(a).id, passes(wood, a)])).toEqual([['before', 'a little faster than it'], ['near', 'almost as fast as it'], ['near', 'half as fast'], ['behind', 'a third as fast'], ['sky', 'hardly at all']]);
  });
  it('is changed in the level whose layers they are', () => {
    const next = apply(TEXTS, changeLayers(TEXTS, FIRST, (l) => { l[3]!.away = 12; }));
    expect([layersOf(next, FIRST)[3]!.away, sheet(next).rows]).toEqual([12, sheet(TEXTS).rows]);
    expect(differences(wood, game(next))).toEqual(['What lies near and far is different']);
  });
});

describe('what is drawn', () => {
  it('has a strip for each thing one does, in the order of its card', () => {
    expect(movesOf(wood.kinds.get('fox')).map(([m, s]) => [m, stripWords(s)])).toEqual([['stand', '2 drawings, 1.6 a second'], ['run', '8 drawings, 14 a second'], ['jump', '1 drawing'], ['fall', '1 drawing']]);
    expect([movesLeft(wood, 'fox'), movesLeft(wood, 'hedgehog'), movesLeft(wood, 'acorn')]).toEqual([['climb', 'cheer'], [], []]);
    expect(canBePlayed(wood, 'hedgehog')).toBe(true);
  });
  it('is known by its name in Paint, and what was painted there goes where it is used', () => {
    const next = apply(TEXTS, setStrip(TEXTS, 'fox', 'run', { paint: 'Acorn Wood, Fox run' })), g = game(next), all = painted(g, next);
    expect(all.map((p) => [p.name, p.picture])).toEqual([['Acorn Wood, Fox run', 'pictures/fox-run.png']]);
    const back = game(apply(next, all[0]!.to({ picture: 'pictures/fox-run.png', drawings: 6, a_second: 12 })(next)));
    expect(back.kinds.get('fox')!.look!.drawn!.moves['run']).toEqual({ picture: 'pictures/fox-run.png', drawings: 6, a_second: 12, paint: 'Acorn Wood, Fox run' });
  });
  it('can come from any picture', () => {
    const { kind, patch } = drawnKind(wood, 'Old Owl', 'pictures/old-owl.png', 0.5);
    expect([kind, game(apply(TEXTS, patch)).kinds.get(kind)!.look!.drawn]).toEqual(['old-owl', { wide: 0.75, high: 1.5, moves: { stand: { picture: 'pictures/old-owl.png' } } }]);
    // As many drawings as it seems to have: squares in a row, or as wide as the others of the same thing.
    expect([drawingsIn(64, 64, null), drawingsIn(256, 64, null), drawingsIn(128, 64, null), drawingsIn(300, 64, null), drawingsIn(300, 100, 1.5), drawingsIn(150, 100, 1.5)]).toEqual([1, 4, 1, 1, 2, 1]);
  });
  it('keeps its speed in Paint and back', () => {
    expect([14, 1.6, 3, 90].map(framesOf)).toEqual([{ fps: 14, hold: 1 }, { fps: 12, hold: 8 }, { fps: 12, hold: 4 }, { fps: 60, hold: 1 }]);
    expect([speedOf([1, 1, 1], 14), speedOf([8, 8], 12), speedOf([2, 4, 2], 12)]).toEqual([{ step: 1, aSecond: 14 }, { step: 8, aSecond: 1.5 }, { step: 2, aSecond: 6 }]);
  });
});
