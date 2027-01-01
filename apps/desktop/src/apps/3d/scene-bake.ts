/**
 * Surfaces (scene-surface.ts) are worked out as they are drawn, which no other app can do. When a scene goes out as
 * glTF they are painted into pictures once: the shape is laid out flat, side by side, and its color, its finish and its
 * ups and downs are drawn there, as Blender's Bake does.
 */
import type { Geometry, SceneDoc, SceneObject, Vec3 } from './scene-format';
import { surfaceGlsl, surfaceNumber, surfacePlace, type SurfaceKind } from './scene-surface';
import { hex, linear } from './scene-view';

export interface Baked { geometry: Geometry; /** JPEGs of its color, and of its roughness and metal as glTF packs them (green, blue); a PNG of its normals. */ colour: Uint8Array; finish: Uint8Array; normal: Uint8Array | null }

/** The widest a picture gets, and the texels one of a surface gets, if they fit: a brick shows more than a thread does. */
const WIDEST = 2048, FINE: Partial<Record<SurfaceKind, number>> = { wood: 32, planks: 72, cloth: 12, leather: 16, brushed: 24 };

/**
 * The shape laid out flat: neighbours that face the same way (of six) stay together, looked at straight on, and the
 * pieces stand in rows with a gap round each. Places are in texels of a square `size` wide.
 */
export function unfolded(g: Geometry, scale: Vec3, perMetre: number): { geometry: Geometry; size: number } {
  const P = g.positions, I = g.indices, n = Math.floor(I.length / 3), at = (i: number): Vec3 => [P[i * 3]! * scale[0], P[i * 3 + 1]! * scale[1], P[i * 3 + 2]! * scale[2]];
  const way = new Uint8Array(n), parent = Uint32Array.from({ length: n }, (_, i) => i);
  const root = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]!; } return i; };
  const keys = new Map<string, number>(), same = new Uint32Array(P.length / 3);
  for (let i = 0; i < same.length; i++) { const k = `${Math.round(P[i * 3]! * 1e4)},${Math.round(P[i * 3 + 1]! * 1e4)},${Math.round(P[i * 3 + 2]! * 1e4)}`; let v = keys.get(k); if (v === undefined) keys.set(k, (v = i)); same[i] = v; }
  const edges = new Map<string, number>();
  for (let t = 0; t < n; t++) {
    const [a, b, c] = [at(I[t * 3]!), at(I[t * 3 + 1]!), at(I[t * 3 + 2]!)], u = b.map((v, k) => v - a[k]!), v = c.map((x, k) => x - a[k]!);
    const N = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!], most = N.map(Math.abs), k = most.indexOf(Math.max(...most));
    way[t] = k * 2 + (N[k]! < 0 ? 1 : 0);
    for (let e = 0; e < 3; e++) {
      const x = same[I[t * 3 + e]!]!, y = same[I[t * 3 + ((e + 1) % 3)]!]!, key = `${Math.min(x, y)},${Math.max(x, y)},${way[t]}`, had = edges.get(key);
      if (had === undefined) edges.set(key, t); else parent[root(t)] = root(had);
    }
  }
  // Seen straight on: right and up on each of the six sides.
  const flat = (p: Vec3, w: number): [number, number] => { const k = w >> 1, s = w & 1 ? -1 : 1; return k === 0 ? [p[1] * s, p[2]] : k === 1 ? [-p[0] * s, p[2]] : [p[0] * s, p[1]]; };
  const pieces = new Map<number, { tris: number[]; lo: [number, number]; hi: [number, number]; x: number; y: number }>();
  for (let t = 0; t < n; t++) {
    const r = root(t);
    let c = pieces.get(r);
    if (!c) pieces.set(r, (c = { tris: [], lo: [Infinity, Infinity], hi: [-Infinity, -Infinity], x: 0, y: 0 }));
    c.tris.push(t);
    for (let e = 0; e < 3; e++) { const q = flat(at(I[t * 3 + e]!), way[t]!); for (const k of [0, 1] as const) { c.lo[k] = Math.min(c.lo[k], q[k]); c.hi[k] = Math.max(c.hi[k], q[k]); } }
  }
  const all = [...pieces.values()].sort((a, b) => b.hi[1] - b.lo[1] - (a.hi[1] - a.lo[1])), GAP = 4;
  const lay = (fine: number, wide: number): boolean => {
    let x = GAP, y = GAP, row = 0;
    for (const c of all) {
      const w = Math.ceil((c.hi[0] - c.lo[0]) * fine) + GAP * 2, h = Math.ceil((c.hi[1] - c.lo[1]) * fine) + GAP * 2;
      if (x + w > wide) { x = GAP; y += row; row = 0; }
      if (x + w > wide || y + h > wide) return false;
      c.x = x; c.y = y; x += w; row = Math.max(row, h);
    }
    return true;
  };
  let size = 256, fine = perMetre;
  while (!lay(fine, size)) { if (size < WIDEST) size *= 2; else fine *= 0.85; }
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const c of all) {
    const made = new Map<number, number>();
    for (const t of c.tris) for (let e = 0; e < 3; e++) {
      const i = I[t * 3 + e]!;
      let to = made.get(i);
      if (to === undefined) {
        const q = flat(at(i), way[t]!);
        made.set(i, (to = positions.length / 3));
        positions.push(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!); normals.push(g.normals[i * 3]!, g.normals[i * 3 + 1]!, g.normals[i * 3 + 2]!);
        uvs.push((c.x + GAP / 2 + (q[0] - c.lo[0]) * fine) / size, (c.y + GAP / 2 + (q[1] - c.lo[1]) * fine) / size);
      }
      indices.push(to);
    }
  }
  return { geometry: { positions: new Float32Array(positions), normals: new Float32Array(normals), uvs: new Float32Array(uvs), indices: new Uint32Array(indices) }, size };
}

const VS = `#version 300 es
in vec3 p; in vec3 n; in vec2 uv; uniform vec3 big; out vec3 wp; out vec3 wn;
void main() { wp = p * big; wn = n / big; gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0); }`;
const FS = (kinds: Iterable<number>) => `#version 300 es
precision highp float; precision highp int;
in vec3 wp; in vec3 wn; uniform int kind, what; uniform vec3 tint, other, sbig; uniform vec2 finish; uniform mat3 turned; out vec4 o;
${surfaceGlsl(kinds)}
void main() {
  vec3 q = turned * wp / sbig.x, n = normalize(turned * wn), g = normalize(turned * cross(dFdx(wp), dFdy(wp))), base = tint; float rough = finish.x, metal = finish.y, up;
  if (dot(g, n) < 0.0) g = -g;
  s_round = sbig.z;
  if (what == 2) {
    // As glTF has it: across the picture, up it (its rows go down), and out of the shape.
    vec3 f = s_felt(kind, q, g, n, sbig.y, length(fwidth(q)) * 0.4), t = turned * dFdx(wp); t = normalize(t - n * dot(n, t)); vec3 b = cross(n, t); if (dot(b, turned * dFdy(wp)) > 0.0) b = -b;
    o = vec4(vec3(dot(f, t), dot(f, b), dot(f, n)) * 0.5 + 0.5, 1.0); return;
  }
  surface(kind, q, g, other, base, rough, metal, up);
  o = what == 1 ? vec4(0.0, rough, metal, 1.0) : vec4(mix(base * 12.92, 1.055 * pow(max(base, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, base)), 1.0);
}`;

/** Each piece's edge is drawn on over the gap, so nothing of the gap shows where a picture is seen small. */
function grown(px: Uint8ClampedArray, size: number) {
  for (let round = 0; round < 4; round++) {
    const was = px.slice();
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      if (was[i + 3]) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const X = x + dx, Y = y + dy, j = (Y * size + X) * 4;
        if (X < 0 || Y < 0 || X >= size || Y >= size || !was[j + 3]) continue;
        px[i] = was[j]!; px[i + 1] = was[j + 1]!; px[i + 2] = was[j + 2]!; px[i + 3] = 255;
        break;
      }
    }
  }
  for (let i = 3; i < px.length; i += 4) px[i] = 255;
}

/** The pictures of every shown object with a surface, by its id. */
export async function bakeSurfaces(doc: SceneDoc, geometry: (o: SceneObject) => Geometry | null): Promise<Map<string, Baked>> {
  const out = new Map<string, Baked>(), objects = doc.objects.filter((o) => !o.hidden && o.material?.surface);
  if (!objects.length) return out;
  const canvas = document.createElement('canvas'), gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return out;
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS(new Set(objects.map((o) => surfaceNumber(o.material!))))]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`The surfaces could not be drawn: ${(gl.getProgramInfoLog(p) ?? '').slice(0, 300)}`);
  gl.useProgram(p);
  const u = (name: string) => gl.getUniformLocation(p, name), flat = document.createElement('canvas'), page = flat.getContext('2d')!;
  try {
    for (const o of objects) {
      const g = geometry(o), m = o.material!, s = m.surface!;
      if (!g?.indices.length) continue;
      const { geometry: laid, size } = unfolded(g, o.scale, (FINE[s.kind] ?? 96) / s.size);
      canvas.width = canvas.height = flat.width = flat.height = size;
      gl.viewport(0, 0, size, size);
      const held = ([['p', laid.positions, 3], ['n', laid.normals, 3], ['uv', laid.uvs!, 2]] as const).map(([name, data, n]) => { const b = gl.createBuffer(), i = gl.getAttribLocation(p, name); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); if (i >= 0) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0); } return b; });
      const ebo = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, laid.indices, gl.STATIC_DRAW);
      // In the object's own place: only its grain's way is turned.
      const place = surfacePlace({ ...o, at: [0, 0, 0], turn: [0, 0, 0] }), r = place.slice(4);
      gl.uniformMatrix3fv(u('turned'), false, [r[0]!, r[4]!, r[8]!, r[1]!, r[5]!, r[9]!, r[2]!, r[6]!, r[10]!]);
      gl.uniform3fv(u('big'), o.scale); gl.uniform3fv(u('sbig'), place.slice(0, 3)); gl.uniform1i(u('kind'), surfaceNumber(m));
      gl.uniform3fv(u('tint'), linear(hex(m.colour))); gl.uniform3fv(u('other'), linear(hex(s.colour))); gl.uniform2f(u('finish'), m.rough, m.metal);
      const take = async (what: number): Promise<Uint8Array> => {
        gl.uniform1i(u('what'), what); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawElements(gl.TRIANGLES, laid.indices.length, gl.UNSIGNED_INT, 0);
        const px = new Uint8Array(size * size * 4), image = page.createImageData(size, size);
        gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, px);
        // Read from its first row up, which is a glTF picture's top.
        image.data.set(px);
        grown(image.data, size);
        page.putImageData(image, 0, 0);
        const blob = await new Promise<Blob | null>((done) => flat.toBlob(done, what === 2 ? 'image/png' : 'image/jpeg', 0.92));
        if (!blob) throw new Error('The surfaces could not be saved.');
        return new Uint8Array(await blob.arrayBuffer());
      };
      out.set(o.id, { geometry: laid, colour: await take(0), finish: await take(1), normal: s.depth > 0 && s.kind !== 'marble' && s.kind !== 'checks' ? await take(2) : null });
      for (const b of [...held, ebo]) gl.deleteBuffer(b);
    }
  } finally { gl.getExtension('WEBGL_lose_context')?.loseContext(); }
  return out;
}
