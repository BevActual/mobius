import { describe, expect, it } from 'vitest';
import { apply, changeThing, readGame, removeThing, type Game, type Patch, type Texts, type Thing } from './play-format';
import { drag, edgeOf, edges, holdBy, holders, least, motionOf, setHeld, setMotion, setWay, type Box } from './play-hold';
import { copyAll, withHolder } from './play-own';
import { PIECES, SHOWN, makePiece } from './play-pieces';

const BARE: Texts = { 'game.json': '{"version":1,"name":"Test","play":"me","start":[0,0,0]}', 'rules.json': '{"version":1,"rules":[]}', 'kinds/me.json': '{"version":1,"name":"Me"}', 'kinds/beam.json': '{"version":1,"name":"Beam","body":{"as":"stays"}}', 'kinds/ball.json': '{"version":1,"name":"Ball","body":{"as":"stays"}}', 'squares/0_0.json': '{"version":1,"things":[{"id":"beam-1","kind":"beam","at":[10,10,5]},{"id":"ball-1","kind":"ball","at":[10,10,1]}]}' };
function work(texts: Texts = BARE) {
  const w = { t: texts, get g(): Game { const g = readGame(w.t); if ('problem' in g) throw new Error(g.problem); return g; }, do: (p: Patch) => { w.t = apply(w.t, p); }, of: (id: string): Thing => w.g.things.find((t) => t.id === id)! };
  return w;
}
const BOX: Box = { id: 'ball-1', low: [-0.05, -0.5, 0], high: [0.05, 0.5, 2] };

describe('what holds a thing', () => {
  it('a door turns at its edge, and its card says and changes how', () => {
    const w = work();
    w.do(holdBy(w.g, w.of('ball-1'), 'hinge', BOX));
    expect(w.of('ball-1').held).toEqual({ by: 'hinge', at: [0, 0.5, 1], opens: [-90, 90], shuts: true });
    expect([edgeOf(w.of('ball-1').held!, BOX), edges(BOX, 'door').map((e) => e.id)]).toEqual(['left', ['middle', 'left', 'right']]);
    w.do(setMotion(w.g, w.of('ball-1'), 'spins'));
    expect([motionOf(w.of('ball-1').held!), w.of('ball-1').held!.shuts]).toEqual(['spins', undefined]);
    w.do(setWay(w.g, w.of('ball-1'), 'wheel', BOX));
    expect([w.of('ball-1').held!.axis, edgeOf(w.of('ball-1').held!, BOX), edges(BOX, 'wheel').map((e) => e.id)]).toEqual([[1, 0, 0], 'middle', ['middle', 'left', 'right', 'top', 'bottom']]);
    w.do(holdBy(w.g, w.of('ball-1'), 'nothing', BOX));
    expect(w.of('ball-1')).toEqual({ id: 'ball-1', kind: 'ball', at: [10, 10, 1], in: 'squares/0_0.json' });
  });
  it('a ball is hung from what its rope is dragged to, and goes along with it', () => {
    const w = work();
    w.do(holdBy(w.g, w.of('ball-1'), 'rope', { ...BOX, low: [-0.5, -0.5, 0], high: [0.5, 0.5, 1] }));
    expect(w.of('ball-1').held).toEqual({ by: 'rope', at: [0, 0, 1], from: [0, 0, 4] });
    w.do(drag(w.g, { id: 'ball-1', from: [0, 1, 4], to: 'beam-1' }));
    expect(w.of('ball-1').held).toMatchObject({ to: 'beam-1', from: [0, 1, 4] });
    expect(least(w.of('ball-1'), w.of('ball-1').held!)).toBeCloseTo(Math.hypot(1, 3));
    // Into another square, where its file is another one.
    w.do(changeThing(w.g, 'beam-1', { at: [70, 10, 6] }));
    expect(w.of('ball-1')).toMatchObject({ at: [70, 10, 2], in: 'squares/1_0.json', held: { from: [0, 1, 4] } });
    // Moved by itself, it still hangs from where it did.
    w.do(changeThing(w.g, 'ball-1', { at: [71, 10, 2] }));
    expect(w.of('ball-1').held!.from).toEqual([-1, 1, 4]);
    w.do(removeThing(w.g, 'beam-1'));
    expect(w.of('ball-1').held).toEqual({ by: 'rope', at: [0, 0, 1], from: [-1, 1, 4] });
  });
  it('a copy of both hangs on its own, and nothing holds what holds it', () => {
    const w = work();
    w.do(holdBy(w.g, w.of('ball-1'), 'fixed', BOX));
    expect(w.of('ball-1').held).toEqual({ by: 'fixed', to: 'beam-1' });
    expect(holders(w.g, w.of('beam-1'))).toEqual([]);
    const { ids, patch } = copyAll(w.t, w.g, [w.of('ball-1'), w.of('beam-1')], null);
    w.do(patch);
    expect(ids).toEqual(['beam-2', 'ball-2']);
    expect(w.of('ball-2').held).toEqual({ by: 'fixed', to: 'beam-2' });
    w.do(removeThing(w.g, 'beam-1'));
    expect(w.of('ball-1').held).toBeUndefined();
    w.do(setHeld(w.g, 'ball-1', { by: 'rope' }));
    expect(w.of('ball-1').held).toBeUndefined();
  });
  it('one more of a door is one more of its frame, but not of what holds others or of the ground', () => {
    const w = work();
    w.do(makePiece(w.t, w.g, 'swing-door', [20, 20, 0]).patch);
    const door = w.g.things.find((t) => t.kind === 'swing-door')!, frame = w.of(door.held!.to!), all = withHolder(w.g, door);
    expect(all.map((t) => t.id)).toEqual([door.id, frame.id]);
    const { own, patch } = copyAll(w.t, w.g, all, [40, 20, 0]);
    w.do(patch);
    expect(w.of(own.get(door.id)!).held!.to).toBe(own.get(frame.id));
    expect(withHolder(w.g, frame)).toEqual([frame]);
    w.do(setHeld(w.g, own.get(door.id)!, { to: frame.id }));
    expect(withHolder(w.g, w.of(door.id)).length).toBe(1);
  });
  it('each ready piece that is held comes with what holds it', () => {
    for (const p of PIECES.filter((x) => x.on)) {
      const w = work(), made = makePiece(w.t, w.g, p.id, [20, 20, 0], Math.PI / 2);
      w.do(made.patch);
      const it = w.of(made.id!), on = w.of(it.held!.to!);
      expect([on.kind, it.kind, it.turn]).toEqual([p.on!.piece, p.id, on.turn]);
      // One more brings no second kind of either.
      const kinds = w.g.kinds.size;
      w.do(makePiece(w.t, w.g, p.id, [30, 20, 0]).patch);
      expect([w.g.kinds.size, w.g.things.filter((t) => t.kind === p.id).length, new Set(w.g.things.flatMap((t) => t.held?.to ?? [])).size]).toEqual([kinds, 2, 2]);
    }
    expect(SHOWN.some((p) => p.part)).toBe(false);
  });
});
