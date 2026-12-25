import { describe, expect, it } from 'vitest';
import { unfolded } from './scene-bake';
import { DEFAULT_MATERIAL, geometryOf, starterScene, type ObjectKind, type SceneObject, type Vec3 } from './scene-format';
import { toGlb } from './scene-gltf';
import { withSurface } from './scene-surface';

const of = (kind: ObjectKind, scale: Vec3 = [1, 1, 1]): SceneObject => ({ id: kind, name: kind, kind, at: [0, 0, 0], turn: [0, 0, 0], scale });

describe('a shape laid out flat', () => {
  it('keeps every triangle, inside the picture, each at the size it is and none on another', () => {
    for (const [kind, scale] of [['cube', [2, 1, 0.3]], ['sphere', [1, 1, 1]], ['cylinder', [0.5, 0.5, 2]], ['torus', [1, 1, 1]]] as [ObjectKind, Vec3][]) {
      const g = geometryOf(of(kind, scale))!, { geometry: flat, size } = unfolded(g, scale, 40), I = flat.indices, U = flat.uvs!, P = flat.positions;
      expect(I.length, kind).toBe(g.indices.length);
      expect(Math.min(...U)).toBeGreaterThan(0);
      expect(Math.max(...U)).toBeLessThan(1);
      let seen = 0, real = 0;
      const used = new Uint8Array(size * size);
      let twice = 0;
      for (let t = 0; t < I.length; t += 3) {
        const [a, b, c] = [I[t]!, I[t + 1]!, I[t + 2]!], x = (i: number) => U[i * 2]! * size, y = (i: number) => U[i * 2 + 1]! * size;
        const area = ((x(b) - x(a)) * (y(c) - y(a)) - (x(c) - x(a)) * (y(b) - y(a))) / 2;
        seen += Math.abs(area) / 1600;
        const p = (i: number) => [0, 1, 2].map((k) => P[i * 3 + k]! * scale[k]!), u = p(b).map((v, k) => v - p(a)[k]!), v = p(c).map((w, k) => w - p(a)[k]!);
        real += Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2;
        // Every texel whose middle is well inside is its alone.
        for (let Y = Math.floor(Math.min(y(a), y(b), y(c))); Y < Math.max(y(a), y(b), y(c)); Y++) for (let X = Math.floor(Math.min(x(a), x(b), x(c))); X < Math.max(x(a), x(b), x(c)); X++) {
          const s = Math.sign(area), e = (i: number, j: number) => s * ((x(j) - x(i)) * (Y + 0.5 - y(i)) - (y(j) - y(i)) * (X + 0.5 - x(i)));
          if (e(a, b) > 0.01 && e(b, c) > 0.01 && e(c, a) > 0.01) { if (used[Y * size + X]) twice++; used[Y * size + X] = 1; }
        }
      }
      expect(twice, kind).toBe(0);
      expect(seen / real, kind).toBeGreaterThan(0.6);
      expect(seen / real, kind).toBeLessThan(1.02);
    }
  });
  it('goes into the file as pictures of color, finish and relief', () => {
    const doc = starterScene();
    doc.objects = [{ ...of('cube'), material: withSurface(DEFAULT_MATERIAL, 'brick') }];
    const g = unfolded(geometryOf(doc.objects[0]!)!, [1, 1, 1], 40).geometry, jpeg = new Uint8Array([0xff, 0xd8, 1, 2]), png = new Uint8Array([0x89, 0x50, 1, 2]);
    const file = toGlb(doc, undefined, 'x', undefined, new Map([['cube', { geometry: g, colour: jpeg, finish: jpeg, normal: png }]])), size = new DataView(file.buffer).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + size))) as { images: { mimeType: string }[]; materials: { normalTexture?: { index: number }; pbrMetallicRoughness: { baseColorTexture?: object; metallicRoughnessTexture?: object } }[]; meshes: { primitives: { attributes: object }[] }[] };
    expect(json.images.map((i) => i.mimeType).sort()).toEqual(['image/jpeg', 'image/jpeg', 'image/png']);
    expect(json.materials[0]!.normalTexture).toBeDefined();
    expect(json.materials[0]!.pbrMetallicRoughness).toMatchObject({ baseColorTexture: {}, metallicRoughnessTexture: {} });
    expect(json.meshes[0]!.primitives[0]!.attributes).toHaveProperty('TEXCOORD_0');
  });
});
