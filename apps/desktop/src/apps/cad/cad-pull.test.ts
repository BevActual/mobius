import { describe, expect, it } from 'vitest';
import { boxCorners, type Part, type Shape, type Vec3 } from './cad-format';
import { alongLine, drawPulls, keepThrough, levelsFor, pulledTo, pullsOf, pullTo, type PullId } from './cad-pull';
import { eyeOf, framing, VIEWS } from './cad-view';

const box = (more: Partial<Shape> = {}) => ({ id: 's1', name: 'Plate', kind: 'box', op: 'add', at: [0, 0, 0], size: [60, 40, 20], ...more }) as Shape;
const part = (...shapes: Shape[]): Part => ({ version: 1, shapes }) as Part;
const from = (view: keyof typeof VIEWS) => framing([-30, -20, 0], [30, 20, 20], VIEWS[view], 1.5);
const eye = eyeOf(from('3d'));
const pull = (s: Shape, id: PullId) => pullsOf(s, eye).find((p) => p.id === id)!;
/** The shape once a face of it is pulled to a size. */
const pulled = (s: Shape, id: PullId, v: number) => { const p = part(structuredClone(s)); pullTo(p, s.id, pull(s, id), v); return p.shapes[0]!; };
const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 4));

describe('pulling a face', () => {
  it('has a handle on each face turned to the person, and none on one that points straight at them', () => {
    expect(drawPulls(box(), from('3d'), 900, 600).map((p) => p.id)).toEqual(['right', 'front', 'top']);
    expect(drawPulls(box(), from('front'), 900, 600).map((p) => p.id)).not.toContain('front');
    expect(drawPulls(box(), from('front'), 900, 600).map((p) => p.id)).toEqual(expect.arrayContaining(['left', 'right', 'top']));
    // One being held stays, whatever way it faces.
    expect(drawPulls(box(), from('3d'), 900, 600, 'left').map((p) => p.id)).toContain('left');
  });
  it('holds what cuts by the walls it leaves', () => {
    const ids = drawPulls(box({ op: 'cut' }), from('3d'), 900, 600).map((p) => p.id);
    expect(ids).toEqual(['left', 'back', 'bottom']);
  });
  it('keeps the face across from it where it is, on a turned shape too', () => {
    for (const turn of [undefined, [20, 35, 50] as Vec3]) for (const [id, still] of [['right', 0], ['left', 1], ['back', 0], ['front', 2], ['top', 0], ['bottom', 4]] as const) {
      const s = box({ at: [5, 6, 7], ...(turn ? { turn } : {}) });
      near(boxCorners(pulled(s, id, 33))[still]!, boxCorners(s)[still]!);
    }
    near(pulled(box(), 'left', 80).at, [-10, 0, 0]);
    expect(pulled(box(), 'left', 80).size).toEqual([80, 40, 20]);
    near(pulled(box(), 'bottom', 25).at, [0, 0, -5]);
  });
  it('makes a round shape wider all round, and keeps a cone’s point', () => {
    const rod = { id: 's1', name: 'Rod', kind: 'cylinder', op: 'add', r: 10, h: 20, at: [0, 0, 0] } as Shape;
    expect(pulled(rod, 'side', 26)).toMatchObject({ r: 13, at: [0, 0, 0] });
    expect(pulled({ ...rod, r2: 4 }, 'side', 26)).toMatchObject({ r: 13, r2: 7 });
    expect(pulled({ ...rod, r2: 0 }, 'side', 26)).toMatchObject({ r: 13, r2: 0 });
    expect(pulled({ id: 's1', name: 'Ball', kind: 'sphere', op: 'add', r: 10, at: [0, 0, 0] } as Shape, 'bottom', 30)).toMatchObject({ r: 15, at: [0, 0, -10] });
  });
  it('a shape drawn on a face stays on it: only its far end moves', () => {
    const cut = { id: 's1', name: 'Sketch', kind: 'prism', op: 'cut', down: true, h: 5, at: [0, 0, 20], points: [[-5, -5], [5, -5], [5, 5], [-5, 5]] } as Shape;
    expect(pullsOf(cut, eye).map((p) => p.id)).toEqual(['bottom']);
    expect(pulled(cut, 'bottom', 12)).toMatchObject({ h: 12, at: [0, 0, 20] });
  });
  it('follows the pointer along the way out of the face', () => {
    expect(alongLine([0, 0, 20], [0, 0, 1], [50, 0, 32], [-1, 0, 0])).toBeCloseTo(12, 6);
    expect(alongLine([0, 0, 20], [0, 0, 1], [0, 0, 90], [0, 0, -1])).toBeNull();
  });
  it('comes to whole millimeters, or tenths, and never to nothing', () => {
    const top = pull(box({ size: [60, 40, 20.4] }), 'top');
    expect(pulledTo(top, 3.3, 1, [], 0).value).toBe(24);
    expect(pulledTo(top, 3.33, 0.1, [], 0).value).toBe(23.7);
    expect(pulledTo(top, -90, 1, [], 0).value).toBe(0.1);
  });
  it('comes level with another shape when it is near', () => {
    const post = { id: 's2', name: 'Post', kind: 'cylinder', op: 'add', r: 5, h: 27.5, at: [50, 0, 0] } as Shape;
    const p = part(box(), post);
    const top = pull(box(), 'top');
    expect(pulledTo(top, 7.1, 1, levelsFor(p, 's1', top.out), 1)).toEqual({ value: 27.5, level: 'Post' });
    expect(pulledTo(top, 4.1, 1, levelsFor(p, 's1', top.out), 1)).toEqual({ value: 24, level: null });
    // Measured from its own bottom, wherever that is.
    const right = pull(box({ at: [10, 0, 0] }), 'right');
    expect(pulledTo(right, 4.9, 1, levelsFor(p, 's1', right.out), 0.5)).toEqual({ value: 65, level: 'Post' });
    expect(levelsFor(p, 's1', [0.6, 0.8, 0])).toEqual([]);
  });
  it('changes the named size a face is made of, and what else is made from it', () => {
    const s = box({ exprs: { 'size.2': 'wall' }, size: [60, 40, 5] });
    const other = box({ id: 's2', size: [10, 10, 10], exprs: { 'size.0': 'wall * 2' } });
    const p = { ...part(s, other), params: [{ name: 'wall', expr: '5' }] } as Part;
    expect(pullTo(p, 's1', pull(s, 'top'), 8)).toBe('wall');
    expect(p.params![0]!.expr).toBe('8');
    expect(p.shapes.map((x) => x.size)).toEqual([[60, 40, 8], [16, 10, 10]]);
    // A sum of more than one name has no single size to change: the face alone does.
    const sum = part(box({ exprs: { 'size.2': 'wall * 4' } }));
    sum.params = [{ name: 'wall', expr: '5' }];
    expect(pullTo(sum, 's1', pull(box(), 'top'), 30)).toBeNull();
    expect(sum.params[0]!.expr).toBe('5');
    expect(sum.shapes[0]!.size![2]).toBe(30);
  });
  it('keeps a hole that went right through going right through, and leaves a pocket as deep as it was', () => {
    const hole = (more: Partial<Shape>) => ({ id: 'h', name: 'Hole', kind: 'cylinder', op: 'cut', r: 3, h: 20, at: [0, 0, 0], ...more }) as Shape;
    const after = (cut: Shape, id: PullId, v: number) => {
      const before = part(box(), cut), next = structuredClone(before);
      pullTo(next, 's1', pull(box(), id), v);
      keepThrough(before, next);
      return next.shapes[1]!;
    };
    expect(after(hole({}), 'top', 30)).toMatchObject({ h: 30, at: [0, 0, 0] });
    expect(after(hole({}), 'bottom', 30)).toMatchObject({ h: 30, at: [0, 0, -10] });
    // One already long enough, a pocket, one beside it, and one made from a named size stay as they are.
    for (const same of [hole({ h: 50, at: [0, 0, -5] }), hole({ h: 5, at: [0, 0, 15] }), hole({ at: [90, 0, 0] }), hole({ exprs: { h: 'deep' } })]) expect(after(same, 'top', 30)).toEqual(same);
    expect(after(hole({}), 'top', 12)).toMatchObject({ h: 20 });
    expect(after(hole({}), 'right', 90)).toMatchObject({ h: 20 });
    // Moving the shape up is not making it taller.
    const before = part(box(), hole({})), moved = structuredClone(before);
    moved.shapes[0]!.at = [0, 0, 9];
    keepThrough(before, moved);
    expect(moved.shapes[1]!.h).toBe(20);
  });
});
