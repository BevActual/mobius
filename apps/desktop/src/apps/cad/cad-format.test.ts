import { describe, expect, it } from 'vitest';
import { OUTLINES, boxCorners, copiesOf, crossesItself, hitShape, newShape, outlineArea, parsePart, pickShape, turnPoint, writePart, type Part } from './cad-format';

const read = (text: string): Part => {
  const got = parsePart(text);
  if (!('part' in got)) throw new Error(got.problem);
  return got.part;
};

describe('a part', () => {
  it('reads what the agent guide shows and writes it back the same', () => {
    const text = '{"version":1,"shapes":[{"id":"s1","name":"Plate","kind":"box","size":[60,40,5],"at":[0,0,0],"colour":"#7C8CFF"},{"id":"s2","name":"Hole","kind":"cylinder","r":3,"h":5,"at":[-22,-12,0],"op":"cut"}]}';
    const part = read(text);
    expect(part.shapes.map((s) => [s.kind, s.op])).toEqual([['box', 'add'], ['cylinder', 'cut']]);
    expect(part.shapes[0]!.colour).toBe('#7c8cff');
    expect(read(writePart(part))).toEqual(part);
    expect(writePart(part)).toContain('"op":"cut"');
    expect(writePart(part)).not.toContain('"op":"add"');
  });

  it('leaves out shapes it cannot make and keeps sizes in bounds', () => {
    const part = read('{"shapes":[{"kind":"blob"},{"kind":"sphere","r":-4,"at":[1,2,"x"]},{"kind":"box","size":[5000,1,1]}]}');
    expect(part.shapes).toHaveLength(2);
    expect(part.shapes[0]!.r).toBe(0.01);
    expect(part.shapes[0]!.at).toEqual([1, 2, 0]);
    expect(part.shapes[1]!.size![0]).toBe(1000);
    expect('problem' in parsePart('{nope')).toBe(true);
  });

  it('gives new shapes new ids and makes a cone a cylinder with no top', () => {
    const part = read('{"shapes":[{"id":"s1","kind":"box"}]}');
    const cone = newShape(part, 'cone');
    expect(cone).toMatchObject({ id: 's2', kind: 'cylinder', r2: 0 });
  });
});

describe('picking', () => {
  it('turns as Manifold does: x, then y, then z', () => {
    const p = turnPoint([1, 0, 0], [0, 0, 90]);
    expect(p[0]).toBeCloseTo(0);
    expect(p[1]).toBeCloseTo(1);
    const q = turnPoint([0, 0, 1], [90, 0, 0]);
    expect(q[1]).toBeCloseTo(-1);
  });

  it('finds the nearest shape along a ray, through its turned box', () => {
    const part = read('{"shapes":[{"id":"a","kind":"box","size":[10,10,10]},{"id":"b","kind":"box","size":[10,10,10],"at":[0,0,20]}]}');
    // Looking straight down from above: the top box first.
    expect(pickShape(part, [0, 0, 100], [0, 0, -1])).toBe('b');
    expect(pickShape(part, [50, 0, 100], [0, 0, -1])).toBeNull();
    const long = read('{"shapes":[{"id":"c","kind":"box","size":[40,4,4],"turn":[0,0,90]}]}').shapes[0]!;
    // Turned a quarter, it now runs along y.
    expect(hitShape(long, [0, 18, 100], [0, 0, -1])).not.toBeNull();
    expect(hitShape(long, [18, 0, 100], [0, 0, -1])).toBeNull();
    expect(boxCorners(long)).toHaveLength(8);
  });
});

describe('copies and outlines', () => {
  it('reads and writes rounding, rows, circles and mirrors', () => {
    const part = read('{"shapes":[{"id":"a","kind":"box","round":2,"repeat":{"count":3,"step":[5,0,0]},"around":{"count":1},"mirror":["y","z"]}]}');
    const s = part.shapes[0]!;
    expect(s).toMatchObject({ round: 2, repeat: { count: 3, step: [5, 0, 0] }, mirror: ['y'] });
    expect(s.around).toBeUndefined();
    expect(read(writePart(part))).toEqual(part);
  });

  it('reads and writes arcs in outlines, and sizes the shape round them', () => {
    const part = read('{"shapes":[{"id":"a","kind":"prism","points":[[0,0],[10,0],[10,10],[0,10]],"bulges":[0,1,"x"],"h":2},{"id":"b","kind":"prism","points":[[0,0],[10,0],[0,10]],"bulges":[0,0,0]}]}');
    expect(part.shapes[0]!.bulges).toEqual([0, 1, 0, 0]);
    expect(part.shapes[1]!.bulges).toBeUndefined();
    expect(read(writePart(part))).toEqual(part);
    // The half circle bows out to x 15.
    expect(boxCorners(part.shapes[0]!).some((c) => Math.abs(c[0] - 15) < 0.01)).toBe(true);
  });

  it('reads and writes finishes, which have no place of their own and are never picked', () => {
    const part = read('{"shapes":[{"id":"a","kind":"box","size":[40,30,20]},{"id":"h","kind":"shell","t":1.5,"open":"sideways"},{"id":"f","kind":"fillet","r":2,"edges":"upright","at":[5,5,5]},{"id":"c","kind":"chamfer","edges":"teapot"}]}');
    expect(part.shapes.map((s) => [s.kind, s.name, s.r ?? s.d ?? s.t, s.edges ?? s.open ?? null])).toEqual([['box', 'Box', undefined, null], ['shell', 'Hollow', 1.5, null], ['fillet', 'Round edges', 2, 'upright'], ['chamfer', 'Bevel edges', 1, null]]);
    const text = writePart(part);
    expect(text).toContain('{"id":"f","name":"Round edges","kind":"fillet","r":2,"edges":"upright"}');
    expect(read(text).shapes).toEqual(part.shapes.map((s) => ({ ...s, at: [0, 0, 0] })));
    expect(newShape(part, 'shell')).toMatchObject({ kind: 'shell', t: 2, name: 'Hollow' });
    expect(pickShape(part, [0, 0, 50], [0, 0, -1])).toBe('a');
  });

  it('picks a shape by any of its copies, as the host places them', () => {
    const part = read('{"shapes":[{"id":"bolt","kind":"cylinder","r":1,"h":2,"at":[10,0,0],"around":{"count":4,"angle":360}}]}');
    // A quarter turn round: the copy at (0, 10).
    expect(pickShape(part, [0, 10, 50], [0, 0, -1])).toBe('bolt');
    expect(pickShape(part, [7, 7, 50], [0, 0, -1])).toBeNull();
    const mirrored = read('{"shapes":[{"id":"m","kind":"box","size":[2,2,2],"at":[5,5,0],"mirror":["x"],"repeat":{"count":2,"step":[0,10,0]}}]}');
    expect(pickShape(mirrored, [-5, 15, 50], [0, 0, -1])).toBe('m');
    expect(copiesOf(mirrored.shapes[0]!)).toHaveLength(4);
  });

  it('knows an outline that crosses itself, and which way round it runs', () => {
    expect(crossesItself([[0, 0], [10, 0], [0, 10], [10, 10]])).toBe(true);
    expect(crossesItself(OUTLINES.prism[3]!.points)).toBe(false);
    expect(outlineArea([[0, 0], [10, 0], [0, 10]])).toBeGreaterThan(0);
    for (const o of [...OUTLINES.prism, ...OUTLINES.turned]) expect(crossesItself(o.points), o.name).toBe(false);
  });
});
