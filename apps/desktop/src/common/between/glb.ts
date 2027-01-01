/** One shape of a .glb file: corners and normals as the file has them (metres, y up), and what it is made of. */
export interface GlbMesh { name: string; positions: Float32Array; normals: Float32Array; indices: Uint32Array; /** `#rrggbb` as it is seen. */ colour: string; metal: number; rough: number }

const linear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** Shapes as one binary glTF file, for an app that has only triangles (3D writes its scenes itself, scene-gltf.ts). */
export function glbOf(meshes: readonly GlbMesh[]): Uint8Array<ArrayBuffer> {
  const bin: Uint8Array[] = [], views: unknown[] = [], accessors: unknown[] = [];
  let at = 0;
  const add = (data: Float32Array | Uint32Array, type: 'VEC3' | 'SCALAR', more: object = {}): number => {
    views.push({ buffer: 0, byteOffset: at, byteLength: data.byteLength, target: type === 'VEC3' ? 34962 : 34963 });
    bin.push(new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength));
    at += data.byteLength;
    return accessors.push({ bufferView: views.length - 1, componentType: data instanceof Float32Array ? 5126 : 5125, count: data.length / (type === 'VEC3' ? 3 : 1), type, ...more }) - 1;
  };
  const made = meshes.map((m, i) => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    m.positions.forEach((v, k) => { min[k % 3] = Math.min(min[k % 3]!, v); max[k % 3] = Math.max(max[k % 3]!, v); });
    return { name: m.name, primitives: [{ attributes: { POSITION: add(m.positions, 'VEC3', { min, max }), NORMAL: add(m.normals, 'VEC3') }, indices: add(m.indices, 'SCALAR'), material: i }] };
  });
  const text = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0', generator: 'Mobius' }, scene: 0, scenes: [{ nodes: meshes.map((_, i) => i) }], nodes: meshes.map((m, i) => ({ name: m.name, mesh: i })), meshes: made,
    materials: meshes.map((m) => ({ name: `${m.name} material`, pbrMetallicRoughness: { baseColorFactor: [...[1, 3, 5].map((k) => linear(parseInt(m.colour.slice(k, k + 2), 16) / 255)), 1], metallicFactor: m.metal, roughnessFactor: m.rough } })),
    buffers: [{ byteLength: at }], bufferViews: views, accessors,
  }));
  const long = Math.ceil(text.length / 4) * 4, out = new Uint8Array(28 + long + at), head = new DataView(out.buffer);
  [0x46546c67, 2, out.length, long, 0x4e4f534a].forEach((v, i) => head.setUint32(i * 4, v, true));
  out.fill(0x20, 20, 20 + long);
  out.set(text, 20);
  head.setUint32(20 + long, at, true);
  head.setUint32(24 + long, 0x004e4942, true);
  let to = 28 + long;
  for (const b of bin) { out.set(b, to); to += b.length; }
  return out;
}
