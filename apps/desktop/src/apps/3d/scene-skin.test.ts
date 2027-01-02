import { describe, expect, it } from 'vitest';
import { findAt, placeOn, readMakeup, readMarks, rolledOut, type Surface } from './scene-skin';

/** An arm: a tube standing up, its picture cut open at the back. */
function tube(r: number, tall: number): Surface {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [], round: number[] = [], A = 24, H = 20;
  for (let h = 0; h <= H; h++) for (let a = 0; a <= A; a++) { const t = (a / A) * Math.PI * 2 + Math.PI / 2; positions.push(Math.cos(t) * r, Math.sin(t) * r, (h / H) * tall); uvs.push(a / A, 1 - h / H); round.push(h * (A + 1) + (a % A)); }
  for (let h = 0; h < H; h++) for (let a = 0; a < A; a++) { const i = h * (A + 1) + a; indices.push(i, i + 1, i + A + 2, i, i + A + 2, i + A + 1); }
  return { positions, uvs, indices, round };
}

describe('what is on the skin', () => {
  it('is read with its place by name or by point, and left out when it is nothing', () => {
    expect(readMarks([{ kind: 'tattoo', at: 'left forearm', what: 'rose' }, { kind: 'scar', on: 'face', at: [0.6, 0.47], size: 9, what: 'stitched' }, { kind: 'mole', at: 'the moon' }, { kind: 'wings', at: 'chest' }, { kind: 'tattoo', at: 'chest', what: 'no such', words: ' Mum ' }])).toEqual([
      { kind: 'tattoo', on: 'body', at: [0.6951, 0.1562], size: 0.09, what: 'rose' }, { kind: 'scar', on: 'face', at: [0.6, 0.47], size: 0.3, what: 'stitched' }, { kind: 'tattoo', on: 'body', at: [0.3805, 0.2238], size: 0.09, words: 'Mum' }]);
    expect(readMarks([])).toBeUndefined();
    expect(readMakeup({ lips: { colour: '#aa2030' }, lids: { colour: 'red' }, line: { colour: '#000000', much: 0 } })).toEqual({ lips: { colour: '#aa2030', much: 0.7 } });
  });

  it('goes round an arm as if the skin were rolled out flat, and over the edge of its picture', () => {
    const s = tube(0.05, 0.3), front = findAt(s, [0.5, 0.5])!, flat = rolledOut(s, front, 0.12);
    const at = (u: number, v: number) => { const f = findAt(s, [u, v])!; return placeOn(s, flat, f.tri, f.part)!; }, long = 2 * Math.PI * 0.05;
    expect(at(0.5, 0.5).every((v) => Math.abs(v) < 1e-6)).toBe(true);
    // A quarter of the way round, and a step up: as far as it is along the skin, and up is up.
    expect(Math.abs(at(0.75, 0.5)[0])).toBeCloseTo(long / 4, 2);
    expect(at(0.5, 0.3)[1]).toBeCloseTo(-0.06, 3);
    // From beside the cut, what lies over it is as near as the skin is.
    const back = rolledOut(s, findAt(s, [0.02, 0.5])!, 0.05), over = findAt(s, [0.96, 0.5])!, far = placeOn(s, back, over.tri, over.part)!;
    expect(Math.hypot(...far)).toBeCloseTo(long * 0.06, 2);
  });
});
