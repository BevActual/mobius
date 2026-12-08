import { describe, expect, it } from 'vitest';
import { boxCorners, hitShape, newShape, parsePart, pickShape, turnPoint, writePart, type Part } from './cad-format';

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
