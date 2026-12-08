import { describe, expect, it } from 'vitest';
import { faceAt, frameOf, hitTriangle, sketchOn, turnOfFrame } from './cad-face';
import { turnPoint, type PartMesh, type Vec3 } from './cad-format';

/** A box w × d × h standing on the floor, centred on x and y, as CAD builds one: 8 shared corners, 12 triangles out. */
function box(w: number, d: number, h: number): PartMesh {
  const c = (i: number): Vec3 => [i & 1 ? w / 2 : -w / 2, i & 2 ? d / 2 : -d / 2, i & 4 ? h : 0];
  const tris = [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]];
  return { positions: new Float32Array([0, 1, 2, 3, 4, 5, 6, 7].flatMap(c)), triangles: new Uint32Array(tris.flat()), volume: w * d * h, min: [-w / 2, -d / 2, 0], max: [w / 2, d / 2, h], problems: [], pieces: 1, overhang: 0, base: w * d };
}

const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 4));

describe('sketching on a face', () => {
  it('turns a shape so its own x, y and z become the frame’s', () => {
    for (const n of [[0, 0, 1], [0, 0, -1], [0, -1, 0], [1, 0, 0], [0.6, 0, 0.8], [-0.48, 0.6, 0.64]] as Vec3[]) {
      const { x, y } = frameOf(n);
      const turn = turnOfFrame(x, y, n);
      close(turnPoint([1, 0, 0], turn), x);
      close(turnPoint([0, 1, 0], turn), y);
      close(turnPoint([0, 0, 1], turn), n);
    }
  });

  it('finds the whole flat face under the pointer and lays a frame on it', () => {
    const m = box(60, 40, 10);
    // From above, onto the top.
    const top = hitTriangle(m, [5, 5, 50], [0, 0, -1])!;
    const face = faceAt(m, top);
    close(face.normal, [0, 0, 1]);
    close(face.origin, [0, 0, 10]);
    close(face.size, [60, 40]);
    expect(face.loops).toHaveLength(1);
    expect(face.loops[0]).toHaveLength(4);
    // From the front (−y), onto the front face: x runs right, y up.
    const front = faceAt(m, hitTriangle(m, [0, -100, 5], [0, 1, 0])!);
    close(front.normal, [0, -1, 0]);
    close(front.x, [1, 0, 0]);
    close(front.y, [0, 0, 1]);
    close(front.origin, [0, -20, 5]);
    close(front.size, [60, 10]);
  });

  it('starts a drawn shape on the face, a quarter of its size out from its middle', () => {
    const m = box(60, 40, 10);
    const s = sketchOn(faceAt(m, hitTriangle(m, [0, -100, 5], [0, 1, 0])!));
    expect(s.at).toEqual([0, -20, 5]);
    expect(s.points).toEqual([[-15, -2.5], [15, -2.5], [15, 2.5], [-15, 2.5]]);
    close(turnPoint([0, 0, 1], s.turn), [0, -1, 0]);
  });
});
