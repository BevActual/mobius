import { describe, expect, it } from 'vitest';
import { newObject } from './scene-format';
import { extrude, topologyOf, toEditable, trianglesOfFaces, type MeshData } from './scene-edit';
import { bevel, bevelAt, sharpEdges, triangulateFace, withoutSlivers } from './scene-bevel';

const cube = () => toEditable(newObject([], 'cube'))!.mesh! as MeshData;
const at = (m: MeshData, i: number) => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!] as const;

/** Every edge used once each way round: a closed surface with no gaps or folds. */
function closed(m: MeshData) {
  const seen = new Map<string, number>();
  for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const key = `${m.indices[t + k]}>${m.indices[t + ((k + 1) % 3)]}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  return [...seen].every(([key, n]) => { const [a, b] = key.split('>'); return n === 1 && seen.get(`${b}>${a}`) === 1; });
}
function volume(m: MeshData) {
  let v = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [at(m, m.indices[t]!), at(m, m.indices[t + 1]!), at(m, m.indices[t + 2]!)];
    v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return v;
}
/** Every triangle facing outwards: none has zero size once the bevel has width. */
const noFlat = (m: MeshData) => {
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [at(m, m.indices[t]!), at(m, m.indices[t + 1]!), at(m, m.indices[t + 2]!)];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    if (Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!) < 1e-9) return false;
  }
  return true;
};
/** The cube's edges, as corner pairs, and its size. */
function cubeEdges(m: MeshData) { return topologyOf(m).edges; }

describe('Scene bevel', () => {
  it('cuts one edge of a cube off with a flat strip, sliding its ends along the edges beside it', () => {
    const m = cube();
    const size = volume(m) ** (1 / 3);
    const edge = cubeEdges(m)[0]!;
    const out = bevelAt(m, [edge], 0.1)!;
    expect(closed(out)).toBe(true);
    expect(noFlat(out)).toBe(true);
    expect(topologyOf(out).faceCorners.length).toBe(7);
    // A right-angled corner of 0.1 by 0.1 taken off along the edge.
    expect(volume(out)).toBeCloseTo(size ** 3 - (0.1 * 0.1 / 2) * size, 6);
  });

  it('rounds a whole box as a ball would: its corners too, with nothing sunk in or sticking out', () => {
    const m = cube(), size = volume(m) ** (1 / 3);
    for (const width of [0.1, 0.35, 0.45]) {
      const w = width * size, out = bevelAt(m, cubeEdges(m), w, 8)!, in_ = size - 2 * w;
      expect(closed(out)).toBe(true);
      expect(noFlat(out)).toBe(true);
      const exact = in_ ** 3 + 6 * in_ * in_ * w + 3 * Math.PI * w * w * in_ + (4 / 3) * Math.PI * w ** 3;
      // Eight flat faces across each edge take a little off the true round.
      expect(volume(out) / exact).toBeGreaterThan(0.985);
      expect(volume(out) / exact).toBeLessThan(1.0001);
      // Every corner lies as far from the smaller box inside as the edge is wide.
      for (let i = 0; i < out.positions.length / 3; i++) expect(Math.hypot(...at(out, i).map((v) => Math.max(0, Math.abs(v) - in_ / 2)))).toBeCloseTo(w, 5);
    }
  });

  it('rounds one edge with more segments, its ends staying flat with the faces they lie in', () => {
    const m = cube();
    const size = volume(m) ** (1 / 3);
    const out = bevelAt(m, [cubeEdges(m)[0]!], 0.2, 4)!;
    expect(closed(out)).toBe(true);
    // Four faces across the edge; the curved ends are part of the faces at its ends (so still 6 + 4).
    expect(topologyOf(out).faceCorners.length).toBe(10);
    const taken = volume(m) - volume(out);
    // A true quarter round ((1 - π/4) × 0.2² along the edge), and a little more where its four flat faces cut inside it.
    const quarter = (1 - Math.PI / 4) * 0.04 * size;
    expect(taken).toBeGreaterThan(quarter);
    expect(taken).toBeLessThan(quarter * 1.15);
  });

  it('bevels all twelve edges: a strip on each and a corner face at each of the eight corners', () => {
    const m = cube();
    const out = bevelAt(m, cubeEdges(m), 0.1)!;
    expect(closed(out)).toBe(true);
    expect(noFlat(out)).toBe(true);
    expect(topologyOf(out).faceCorners.length).toBe(6 + 12 + 8);
    expect(out.positions.length / 3).toBe(24);
    const round = bevelAt(m, cubeEdges(m), 0.1, 3)!;
    expect(closed(round)).toBe(true);
    expect(volume(round)).toBeGreaterThan(volume(out));
  });

  it('bevels two edges that meet at a corner, and three', () => {
    const m = cube();
    const edges = cubeEdges(m);
    const corner = edges[0]![0];
    const atCorner = edges.filter(([a, b]) => a === corner || b === corner);
    expect(atCorner.length).toBe(3);
    for (const n of [2, 3]) for (const seg of [1, 2, 5]) {
      const out = bevelAt(m, atCorner.slice(0, n), 0.15, seg)!;
      expect(closed(out), `${n} edges, ${seg} segments`).toBe(true);
      expect(noFlat(out), `${n} edges, ${seg} segments`).toBe(true);
    }
  });

  it('starts at no width, every new corner on an old one, and says how wide it can go', () => {
    const m = cube();
    const size = volume(m) ** (1 / 3);
    const b = bevel(m, cubeEdges(m), 2)!;
    expect(b.limit).toBeCloseTo(size / 2, 6);
    const old = new Set(Array.from({ length: m.positions.length / 3 }, (_, i) => at(m, i).join()));
    for (const c of b.corners) expect(old.has(at(b.mesh, c).join())).toBe(true);
    expect(b.made.length).toBeGreaterThan(0);
    // Wider than it can go is held under the limit, so nothing turns inside out.
    expect(volume(bevelAt(m, cubeEdges(m), 100)!)).toBeGreaterThan(0);
  });

  it('rounds the rims of a cylinder and every sharp edge of a cube pulled out on one side', () => {
    const can = toEditable(newObject([], 'cylinder'))!.mesh!;
    const rims = sharpEdges(can, 30);
    expect(rims.length).toBeGreaterThan(20);
    for (const seg of [1, 3]) {
      const out = bevelAt(can, rims, 0.05, seg)!;
      expect(closed(out)).toBe(true);
      expect(noFlat(out)).toBe(true);
      expect(volume(out)).toBeLessThan(volume(can));
    }
    // A cube with one face pulled out: the step has inside corners as well as outside ones.
    const o = toEditable(newObject([], 'cube'))!;
    const topo = topologyOf(o.mesh!);
    const top = extrude(o.mesh!, trianglesOfFaces(topo, [0]));
    const pulled = { ...top.mesh, positions: top.mesh.positions.map((v, i) => (top.moved.has(Math.floor(i / 3)) ? v + top.normal[i % 3]! * 0.5 : v)) };
    const out = bevelAt(pulled, sharpEdges(pulled, 30), 0.05, 2)!;
    expect(closed(out)).toBe(true);
    expect(noFlat(out)).toBe(true);
  });

  it('gives nothing for edges with no face on one side, or none at all', () => {
    const m = cube();
    expect(bevel(m, [])).toBeNull();
    expect(bevel(m, [[0, 0]])).toBeNull();
  });

  it('finds the sharp edges: all twelve of a cube, none across a flat face', () => {
    expect(sharpEdges(cube(), 30).length).toBe(12);
    const ball = toEditable(newObject([], 'sphere'))!.mesh!;
    expect(sharpEdges(ball, 30).length).toBe(0);
  });

  it('cuts an L-shaped face into triangles without going outside it', () => {
    const pts = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [1, 1, 0], [1, 2, 0], [0, 2, 0]];
    const tris = triangulateFace((i) => pts[i] as [number, number, number], [0, 1, 2, 3, 4, 5]);
    expect(tris.length).toBe(4);
    const area = tris.reduce((s, [a, b, c]) => {
      const [p, q, r] = [pts[a]!, pts[b]!, pts[c]!];
      return s + ((q[0]! - p[0]!) * (r[1]! - p[1]!) - (q[1]! - p[1]!) * (r[0]! - p[0]!)) / 2;
    }, 0);
    expect(area).toBeCloseTo(3, 9);
  });
});

describe('a bevel after a round cut', () => {
  // A block with a round bite out of its corner: the bite's first piece is 3 mm long.
  const outline: [number, number][] = [[0, 0], [1.4, 0], [1.4005, 0.003], [1.43, 0.15], [1.5, 0.3], [1.62, 0.43], [1.78, 0.5], [2, 0.52], [2, 2], [0, 2]];
  const n = outline.length, positions = [0, 1].flatMap((z) => outline.flatMap(([x, y]) => [x, y, z])), at = (i: number) => positions.slice(i * 3, i * 3 + 3) as [number, number, number];
  const cap = triangulateFace(at, outline.map((_, i) => i));
  const block = { positions, indices: [...cap.flatMap(([a, b, c]) => [a, c, b, a + n, b + n, c + n]), ...outline.flatMap((_, i) => { const j = (i + 1) % n; return [i, j, j + n, i, j + n, i + n]; })] };

  it('is as wide as asked, not as narrow as the thinnest piece the cut left', () => {
    expect(bevel(block, sharpEdges(block, 30))!.limit).toBeLessThan(0.004);
    const clean = withoutSlivers(block, 0.04, 30);
    expect(clean.positions.length / 3).toBe(2 * n - 2);
    expect(bevel(clean, sharpEdges(clean, 30))!.limit).toBeGreaterThan(0.04);
  });

  it('leaves a shape with no such piece as it is, and a round edge its points', () => {
    expect(withoutSlivers(block, 0.002, 30)).toBe(block);
    expect(withoutSlivers(block, 0.1, 30).positions.length / 3).toBe(2 * n - 2);
  });
});
