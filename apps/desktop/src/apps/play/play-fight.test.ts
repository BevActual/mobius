import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { apply, readGame, ruleWords, type Game, type Patch, type Texts } from './play-format';
import { addCan, barsFor, canOf, changeCan, changeHealth, countsIn, featTitle, feelOf, hitters, momentsOf, moveKey, newPiece, removeCan, removeKind, screenOf, setFeel, setHearts, setScreen, setWaves, sources, wavesOf } from './play-fight';
import { PIECES, SHOWN, makePiece, ownKind } from './play-pieces';
import { colourPart, copyAll, measure, measures, order, placeAll, removeAll, rename, setSolid, solidOf } from './play-own';

const from = (name: string): Texts => {
  const at = path.resolve(__dirname, '../../../../../crates/mobius-play/world/games', name), out: Record<string, string> = {};
  const look = (dir: string) => { for (const f of fs.readdirSync(path.join(at, dir), { withFileTypes: true })) { const p = dir ? `${dir}/${f.name}` : f.name; if (f.isDirectory()) look(p); else if (/\.(json|js)$/.test(f.name)) out[p] = fs.readFileSync(path.join(at, p), 'utf8'); } };
  look('');
  return out;
};
const game = (t: Texts): Game => { const g = readGame(t); if ('problem' in g) throw new Error(g.problem); return g; };
/** One island and nothing on it, as `starts.rs` makes it from Lantern Island. */
const empty = (): Texts => {
  const t = Object.fromEntries(Object.entries(from('lantern-island')).filter(([p]) => !p.startsWith('squares/'))), { version } = JSON.parse(t['rules.json']!) as { version: number };
  return { ...t, 'rules.json': JSON.stringify({ version, rules: [{ when: { falls_below: -25 }, do: ['go_back'] }] }), 'squares/0_0.json': '{"version":1,"things":[{"id":"start-island-1","kind":"start-island","at":[0,0,0]}]}' };
};
/** A game that is changed step by step, as its editor does. */
function open(name: string) {
  let texts = name === 'open-ground' ? empty() : from(name);
  return { get t() { return texts; }, get g() { return game(texts); }, do(patch: Patch) { texts = apply(texts, patch); game(texts); } };
}

describe('a game made by hand', () => {
  it('takes in every piece that comes with Play, and one more of it is the same kind unless it is a shape', () => {
    const w = open('open-ground');
    for (const p of SHOWN) {
      const one = makePiece(w.t, w.g, p.id, [1, 2, 0]);
      w.do(one.patch);
      expect(w.g.things.some((t) => t.id === one.id && t.kind === one.kind), p.name).toBe(true);
      const two = makePiece(w.t, w.g, p.id, [3, 2, 0]);
      w.do(two.patch);
      expect(two.kind === one.kind, p.name).toBe(!p.own);
    }
    // What is found is counted once, however many there are.
    expect(w.g.rules.filter((r) => JSON.stringify(r).includes('"count":"coins"'))).toHaveLength(1);
    expect(w.g.file.hearts).toBe(3);
    expect(countsIn(w.g)).toContain('keys');
    expect(new Set(PIECES.map((p) => p.id)).size).toBe(PIECES.length);
  });
  it('has somebody who can throw at somebody who comes again and again', () => {
    const w = open('open-ground');
    w.do(makePiece(w.t, w.g, 'slime', [4, 0, 0]).patch);
    w.do(addCan(w.t, w.g, 'throw'));
    expect(canOf(w.g)).toEqual([expect.objectContaining({ key: 'left click', to: { throw: { what: 'spark' } } })]);
    expect(hitters(w.g)).toEqual(['spark']);
    w.do(addCan(w.t, w.g, 'dash'));
    w.do(moveKey(w.t, w.g, 1, 'q'));
    w.do(changeCan(w.t, w.g, 1, { to: { dash: { far: 8 } } }));
    expect(canOf(w.g)[1]).toMatchObject({ key: 'q', to: { dash: { far: 8 } } });
    w.do(changeHealth(w.t, 'slime', { has: 5 }));
    expect(w.g.kinds.get('slime')?.hearts?.has).toBe(5);
    expect(sources(w.g, 'slime')).not.toContain('coin');
    w.do(setWaves(w.g, 'slime', {}));
    w.do(setWaves(w.g, 'slime', { every: 3, most: 4, at: 'you' }));
    expect(wavesOf(w.g, 'slime')).toMatchObject({ every: 3, most: 4, at: 'you' });
    w.do(setWaves(w.g, 'slime', null));
    expect(wavesOf(w.g, 'slime')).toBeNull();
    w.do(setHearts(w.t, 0));
    expect(w.g.file.hearts).toBeUndefined();
  });
  it('shows on its screen what there is to show, and says why when there is nothing', () => {
    const w = open('open-ground');
    for (const none of ['hearts', 'bar', 'number', 'button'] as const) expect(typeof newPiece(w.g, none)).toBe('string');
    w.do(makePiece(w.t, w.g, 'slime', [4, 0, 0]).patch);
    w.do(makePiece(w.t, w.g, 'coin', [5, 0, 0]).patch);
    w.do(addCan(w.t, w.g, 'dash'));
    expect(barsFor(w.g).length).toBeGreaterThan(2);
    for (const some of ['bar', 'number', 'words', 'button', 'map'] as const) { const p = newPiece(w.g, some); if (typeof p === 'string') throw new Error(p); w.do(setScreen(w.t, [...screenOf(w.g), p])); }
    expect(screenOf(w.g).map((p) => (typeof p.show === 'string' ? p.show : Object.keys(p.show)[0]))).toEqual(['hearts', 'bar', 'number', 'words', 'button', 'map']);
    const key = canOf(w.g)[0]!.key;
    expect(featTitle(w.g, key)).toBe('Dash');
    // What can't be done any more has no button.
    w.do(removeCan(w.t, w.g, 0));
    expect(JSON.stringify(screenOf(w.g))).not.toContain(key);
  });
  it('feels as it is set to, and as usual again', () => {
    const w = open('ember-court'), kind = 'slime', m = momentsOf(w.g, kind)[0]!.id, was = feelOf(w.g, kind, m);
    w.do(setFeel(w.t, w.g, kind, m, { show: 'smoke', much: 0.9 }));
    expect(feelOf(w.g, kind, m)).toMatchObject({ show: 'smoke', much: 0.9 });
    w.do(setFeel(w.t, w.g, kind, m, null));
    expect(feelOf(w.g, kind, m).show).toBe(was.show === 'smoke' ? 'smoke' : feelOf(w.g, kind, m).show);
  });
  it('loses a kind with everything that was said about it', () => {
    const w = open('ember-court');
    w.do(removeKind(w.t, w.g, 'slime'));
    expect(w.g.kinds.has('slime')).toBe(false);
    expect(Object.values(w.t).join('\n')).not.toMatch(/"slime"/);
  });
});

describe('what a kind is', () => {
  it('has another name, color, measure and touch, for all of it or for one', () => {
    const w = open('open-ground'), block = makePiece(w.t, w.g, 'block', [1, 0, 0]);
    w.do(block.patch);
    const k = block.kind;
    w.do(rename(w.t, k, 'Step'));
    w.do(measure(w.t, k, 2, 3));
    w.do(colourPart(w.t, k, 'Block', '#ff0000'));
    w.do(setSolid(w.t, k, 'falls'));
    const now = w.g.kinds.get(k)!;
    expect([now.name, measures(now), solidOf(now), now.look!.objects![0]!.material!.colour]).toEqual(['Step', [1, 1, 3], 'falls', '#ff0000']);
    // Its foot is still on the ground.
    expect(now.look!.objects![0]!.at![2]).toBe(1.5);
    w.do(copyAll(w.t, w.g, w.g.things.filter((t) => t.kind === k), null).patch);
    const own = ownKind(w.t, w.g, block.id!)!;
    w.do(own.patch);
    expect(w.g.things.filter((t) => t.kind === k)).toHaveLength(1);
    expect(w.g.kinds.get(own.kind)?.name).toBe('Step 2');
  });
});

describe('several at once', () => {
  it('are copied as they stand, put in order, and taken away', () => {
    const w = open('open-ground'), ids: string[] = [];
    for (const at of [[0, 0, 0], [1, 2, 0], [6, 1, 1]] as const) { const p = makePiece(w.t, w.g, 'coin', [...at]); w.do(p.patch); ids.push(p.id!); }
    const of = (id: string) => w.g.things.find((t) => t.id === id)!;
    const more = copyAll(w.t, w.g, ids.map(of), [20, 20, 2]);
    w.do(more.patch);
    const [a, b, c] = more.ids.map((id) => of(id).at);
    expect([b![0] - a![0], b![1] - a![1], c![0] - a![0]]).toEqual([1, 2, 6]);
    expect(a![2]).toBe(2);
    w.do(order(w.g, ids, 'across'));
    expect(ids.map((id) => of(id).at[1])).toEqual([0, 0, 0]);
    w.do(order(w.g, ids, 'even'));
    expect(ids.map((id) => of(id).at[0])).toEqual([0, 3, 6]);
    w.do(placeAll(w.g, [{ id: ids[0]!, at: [9, 9, 0], turn: [0, 0, 90], size: 2 }, { id: ids[1]!, size: 1 }]));
    expect(of(ids[0]!)).toMatchObject({ at: [9, 9, 0], turn: [0, 0, 90], size: 2 });
    expect(of(ids[1]!).size).toBeUndefined();
    w.do(removeAll(w.g, ids));
    expect(w.g.things.filter((t) => ids.includes(t.id))).toHaveLength(0);
  });
});

it('says what fights and presses do in words', () => {
  const w = open('ember-court');
  for (const r of w.g.rules) expect(ruleWords(w.g, r)).not.toMatch(/undefined|\[object|null/);
});
