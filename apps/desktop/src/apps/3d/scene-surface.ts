/**
 * What a material is like close by: wood with its rings, brick with its joints, woven cloth, worn metal. Each is worked
 * out from where a point lies in the object itself, in metres, so it needs no picture, runs through a shape as wood runs
 * through a carving, and stays as sharp however near the eye comes. The Lit look and the Rendered one use the same words
 * (`surfaceGlsl`, which both of WebGL's shader languages read).
 */
import { matrixOf, type Material, type SceneObject, type Vec3 } from './scene-format';

export const SURFACES = ['wood', 'planks', 'marble', 'stone', 'concrete', 'brick', 'tiles', 'cloth', 'leather', 'brushed', 'worn', 'ripples', 'checks'] as const;
export type SurfaceKind = (typeof SURFACES)[number];
export interface Surface {
  kind: SurfaceKind;
  /** The other color: the joints, the dark of the grain, the veins, the rust. The material's own color is the first. */
  colour: string;
  /** How large one of it is, in metres: a brick's length, a board's width, a thread. */
  size: number;
  /** How deep it is felt, 0 (only its colors) to 1. */
  depth: number;
  /** The way its grain runs, in the object. */
  along?: 'x' | 'y' | 'z';
}
/** Each as it is picked: its name, its first color and finish, and how it starts. */
export const SURFACE: Record<SurfaceKind, { name: string; material: Pick<Material, 'colour' | 'metal' | 'rough'> & Partial<Material>; colour: string; size: number; depth: number; /** It has a way it runs. */ grain?: true }> = {
  wood: { name: 'Wood', material: { colour: '#b98350', metal: 0, rough: 0.45 }, colour: '#70431f', size: 0.05, depth: 0.25, grain: true },
  planks: { name: 'Boards', material: { colour: '#a87647', metal: 0, rough: 0.4 }, colour: '#5d381b', size: 0.14, depth: 0.4, grain: true },
  marble: { name: 'Marble', material: { colour: '#efece6', metal: 0, rough: 0.12, soft: 0.3 }, colour: '#6d727b', size: 0.4, depth: 0 },
  stone: { name: 'Rock', material: { colour: '#8d867b', metal: 0, rough: 0.9 }, colour: '#4d4842', size: 0.35, depth: 0.8 },
  concrete: { name: 'Concrete', material: { colour: '#a9a7a2', metal: 0, rough: 0.85 }, colour: '#85827c', size: 0.5, depth: 0.35 },
  brick: { name: 'Brick', material: { colour: '#9c4a34', metal: 0, rough: 0.85 }, colour: '#b9b0a3', size: 0.22, depth: 0.7 },
  tiles: { name: 'Tiles', material: { colour: '#e8ebe9', metal: 0, rough: 0.12 }, colour: '#9aa09f', size: 0.15, depth: 0.6 },
  cloth: { name: 'Cloth', material: { colour: '#4d6a8a', metal: 0, rough: 0.95 }, colour: '#34495f', size: 0.004, depth: 0.6 },
  leather: { name: 'Leather', material: { colour: '#7a4527', metal: 0, rough: 0.5 }, colour: '#4a2613', size: 0.008, depth: 0.6 },
  brushed: { name: 'Brushed steel', material: { colour: '#c9ccd1', metal: 1, rough: 0.32 }, colour: '#a5a9b0', size: 0.02, depth: 0.25, grain: true },
  worn: { name: 'Rust', material: { colour: '#7d868c', metal: 1, rough: 0.4 }, colour: '#6e3a1c', size: 0.3, depth: 0.6 },
  ripples: { name: 'Ripples', material: { colour: '#dfeef2', metal: 0, rough: 0.03, glass: 0.9 }, colour: '#dfeef2', size: 0.5, depth: 0.4 },
  checks: { name: 'Checks', material: { colour: '#f2efe8', metal: 0, rough: 0.35 }, colour: '#2a2d33', size: 0.25, depth: 0 },
};

/** Its number in the shaders; 0 is a plain material. */
export const surfaceNumber = (m: Pick<Material, 'surface'>): number => (m.surface ? SURFACES.indexOf(m.surface.kind) + 1 : 0);
/** Its size and depth, then three rows that take a point of the world to a place in the object, its grain along x. */
export function surfacePlace(o: Pick<SceneObject, 'kind' | 'at' | 'turn' | 'scale' | 'material'>): number[] {
  const s = o.material!.surface!, m = matrixOf({ at: [0, 0, 0], turn: o.turn, scale: [1, 1, 1] }), first = { x: 0, y: 1, z: 2 }[s.along ?? 'x'];
  const rows = [0, 1, 2].map((k) => { const c = ((k + first) % 3) * 4, r = [m[c]!, m[c + 1]!, m[c + 2]!]; return [...r, -(r[0]! * o.at[0] + r[1]! * o.at[1] + r[2]! * o.at[2])]; });
  // Round a cylinder or a ball go a whole number of bricks (and an even one, for checks).
  const wide = o.kind === 'cylinder' || o.kind === 'cone' || o.kind === 'sphere' ? (Math.abs(o.scale[0]) + Math.abs(o.scale[1])) / 2 : 0;
  return [s.size, s.depth, wide ? Math.max(1, Math.round((Math.PI * wide) / s.size)) / Math.PI : 0, 0, ...rows.flat()];
}

/** A material with this surface, as it is picked: with the color and finish it is known by, its grain along the longest side. */
export function withSurface(m: Material, kind: SurfaceKind | null, size: Vec3 = [1, 1, 1]): Material {
  if (!kind) { const { surface: _had, soft: _soft, ...rest } = m; return rest; }
  const s = SURFACE[kind], long = size.indexOf(Math.max(...size));
  return { ...s.material, ...(m.emit ? { emit: m.emit } : {}), surface: { kind, colour: s.colour, size: s.size, depth: s.depth, ...(s.grain ? { along: (['x', 'y', 'z'] as const)[long]! } : {}) } };
}

/** Read from a file: only what is known, within its bounds. */
export function readSurface(v: unknown): Surface | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>, kind = SURFACES.find((k) => k === r.kind);
  if (!kind) return null;
  const s = SURFACE[kind], num = (x: unknown, d: number, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
  return {
    kind, colour: typeof r.colour === 'string' && /^#[0-9a-f]{6}$/i.test(r.colour) ? r.colour.toLowerCase() : s.colour,
    size: num(r.size, s.size, 0.0005, 100), depth: num(r.depth, s.depth, 0, 1), ...(s.grain ? { along: r.along === 'y' || r.along === 'z' ? r.along : 'x' } : {}),
  };
}

/**
 * `surface` takes a point in the object (metres over the surface's size), the way the shape faces there, both colors and
 * the material's finish, and gives the color, the finish and how high the surface stands (in the same measure).
 */
const SURFACE_GLSL = `
float s_one(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 s_three(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float s_noise(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(mix(s_one(i), s_one(i + vec3(1, 0, 0)), f.x), mix(s_one(i + vec3(0, 1, 0)), s_one(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(s_one(i + vec3(0, 0, 1)), s_one(i + vec3(1, 0, 1)), f.x), mix(s_one(i + vec3(0, 1, 1)), s_one(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float s_cloud(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * s_noise(p); p = p * 2.03 + vec3(17.1, 5.3, 9.7); a *= 0.5; } return s / 0.96875; }
/** The nearest two of points strewn one to a cell, and the nearest one's own number. */
vec3 s_cells(vec3 p) {
  vec3 i = floor(p), f = p - i; float a = 9.0, b = 9.0, id = 0.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 c = vec3(float(x), float(y), float(z)), d = c + s_three(i + c) - f; float l = dot(d, d);
    if (l < a) { b = a; a = l; id = s_one(i + c + 7.0); } else if (l < b) b = l;
  }
  return vec3(sqrt(a), sqrt(b), id);
}
/** How far round a round shape's wall is, over a whole turn's 2 pi; 0 for one with flat sides. */
float s_round = 0.0;
/** Where on a flat side a point is, by the side the shape faces there; round a wall, how far round it and how high. */
vec2 s_flat(vec3 q, vec3 g) { vec3 a = abs(g); if (s_round > 0.0 && a.z < 0.8) return vec2(atan(q.y, q.x) * s_round, q.z); return a.z >= a.x && a.z >= a.y ? q.xy : a.x >= a.y ? q.yz : q.xz; }
vec3 s_wood(vec3 q, vec3 light, vec3 dark, out float h) {
  // Rings round a heart that wanders, drawn out along the grain; fine pores over them.
  vec3 w = vec3(q.x * 0.06, q.yz); float bend = s_cloud(w * 0.35) * 2.6 + s_noise(w * vec3(0.5, 0.12, 0.12)) * 4.0;
  float r = length(q.yz * vec2(1.0, 0.72) + vec2(3.1, 1.7)) + bend, ring = fract(r), late = smoothstep(0.25, 0.92, ring) * (1.0 - smoothstep(0.94, 1.0, ring));
  float pore = smoothstep(0.62, 0.86, s_noise(vec3(q.x * 0.7, q.yz * 16.0))), fibre = s_noise(vec3(q.x * 0.35, q.yz * 7.0));
  h = -0.03 * pore - 0.02 * late;
  return mix(light, dark, clamp(late * 0.62 + pore * 0.3 + (fibre - 0.5) * 0.3 + (s_noise(w * 0.15) - 0.5) * 0.3, 0.0, 1.0));
}
void surface(int kind, vec3 q, vec3 g, vec3 other, inout vec3 base, inout float rough, inout float metal, out float h) {
  h = 0.0;
#ifdef S_1
  if (kind == 1) { base = s_wood(q, base, other, h); rough = clamp(rough - h * 3.0, 0.0, 1.0); }
#endif
#ifdef S_2
  if (kind == 2) {
    // Boards side by side, each cut from a tree of its own, seven widths long and butted unevenly.
    vec3 a = abs(g); float side = a.z >= a.y ? q.y : q.z; float row = floor(side), v = side - row, lie = q.x / 7.0 + s_one(vec3(row, 3.0, 1.0)), one = floor(lie), u = (lie - one) * 7.0;
    vec3 who = s_three(vec3(row, one, 5.0)); float gap = min(min(v, 1.0 - v), min(u, 7.0 - u)), joint = smoothstep(0.006, 0.028, gap);
    float up; vec3 c = s_wood(vec3(q.x * 2.6, (q.yz - vec2(row, 0.0)) * 2.6) + who * 40.0, base, other, up);
    base = c * (0.78 + 0.4 * who.x) * mix(0.25, 1.0, joint); h = up * 0.35 + 0.03 * joint; rough = clamp(rough + (1.0 - joint) * 0.4, 0.0, 1.0);
  }
#endif
#ifdef S_3
  if (kind == 3) {
    vec3 w = q + 1.3 * vec3(s_cloud(q * 1.7), s_cloud(q * 1.7 + 11.0), s_cloud(q * 1.7 + 23.0));
    float a = abs(s_cloud(w * 1.1) - 0.5), b = abs(s_cloud(w * 2.9 + 5.0) - 0.5), fade = smoothstep(0.3, 0.55, s_cloud(q * 0.9 + 3.0));
    base = mix(base, other, clamp((1.0 - smoothstep(0.0, 0.06, a)) * 0.95 * fade + (1.0 - smoothstep(0.0, 0.035, b)) * 0.35 * fade + (s_cloud(w * 0.8) - 0.42) * 0.5, 0.0, 1.0));
  }
#endif
#ifdef S_4
  if (kind == 4) {
    float big = s_cloud(q * 1.4), mid = s_cloud(q * 5.0), fine = s_cloud(q * 22.0); vec3 c = s_cells(q * 1.7 + big * 1.5); float crack = 1.0 - smoothstep(0.0, 0.09, c.y - c.x);
    h = big * 0.3 + mid * 0.09 + fine * 0.022 - crack * 0.06; base = mix(base, other, clamp((0.55 - mid) * 1.3 + crack * 0.5 + (fine - 0.5) * 0.7, 0.0, 1.0)) * (0.85 + 0.3 * c.z);
  }
#endif
#ifdef S_5
  if (kind == 5) {
    float big = s_cloud(q * 2.0), fine = s_noise(q * 90.0); vec3 c = s_cells(q * 14.0); float hole = (1.0 - smoothstep(0.08, 0.2, c.x)) * step(0.72, c.z);
    h = big * 0.012 + fine * 0.0016 - hole * 0.012; base = mix(base, other, clamp((big - 0.35) * 1.3 + (fine - 0.5) * 0.25 + hole * 0.6, 0.0, 1.0));
  }
#endif
#ifdef S_6
  if (kind == 6) {
    // Bricks 215 by 65 mm with 10 mm of mortar, half a brick on in every other row.
    vec2 p = s_flat(q, g) + (vec2(s_noise(q * 9.0), s_noise(q * 9.0 + 4.0)) - 0.5) * 0.018; float row = floor(p.y / 0.3333), x = p.x + 0.5 * mod(row, 2.0), col = floor(x); vec2 at = vec2(x - col, p.y / 0.3333 - row);
    vec2 e = min(at, 1.0 - at) * vec2(1.0, 0.3333); float in_ = smoothstep(0.018, 0.042, min(e.x, e.y)), id = s_one(vec3(col, row, 2.0)), grit = s_cloud(q * 26.0);
    vec3 b = base * (0.68 + 0.6 * id) * (0.75 + 0.5 * grit); base = mix(other * (0.75 + 0.4 * grit), mix(b, b * vec3(0.55, 0.5, 0.55), step(0.86, id) * 0.8), in_);
    h = in_ * (0.03 + 0.012 * id) + grit * 0.014;
  }
#endif
#ifdef S_7
  if (kind == 7) {
    vec2 p = s_flat(q, g), c = floor(p), at = p - c, e = min(at, 1.0 - at); float in_ = smoothstep(0.012, 0.03, min(e.x, e.y)), id = s_one(vec3(c, 4.0));
    base = mix(other, base * (0.93 + 0.1 * id), in_); rough = mix(0.85, rough, in_); vec2 lean = (vec2(id, s_one(vec3(c, 9.0))) - 0.5) * 0.012;
    h = in_ * 0.012 * smoothstep(0.0, 0.08, min(e.x, e.y)) + dot(at - 0.5, lean) * in_;
  }
#endif
#ifdef S_8
  if (kind == 8) {
    // Threads over and under each other, each a little its own.
    vec2 p = s_flat(q, g), c = floor(p), at = p - c - 0.5; float over = mod(c.x + c.y, 2.0), a = over > 0.5 ? at.x : at.y, b = over > 0.5 ? at.y : at.x;
    float round_ = sqrt(max(0.0, 1.0 - 4.0 * a * a)), arch = cos(b * 3.14159), fuzz = s_noise(vec3(p * 7.0, 1.0)), own = s_one(vec3(over > 0.5 ? c.x : c.y, over, 6.0));
    h = 0.36 * round_ * (0.45 + 0.55 * arch) + fuzz * 0.05; base = mix(other, base, clamp((over > 0.5 ? 0.62 : 0.88) + (own - 0.5) * 0.35, 0.0, 1.0)) * (0.45 + 0.6 * round_ * (0.5 + 0.5 * arch)) * (0.85 + 0.3 * fuzz);
  }
#endif
#ifdef S_9
  if (kind == 9) {
    vec3 c = s_cells(q + (s_noise(q * 0.6) - 0.5) * 1.4); float edge = smoothstep(0.02, 0.34, c.y - c.x), wear = s_cloud(q * 0.09);
    h = edge * 0.2 * (0.7 + 0.5 * c.z) + s_noise(q * 5.0) * 0.02; base = mix(other, base, clamp(edge * 0.75 + 0.1 + (wear - 0.4) * 0.8, 0.0, 1.0)); rough = clamp(rough + (1.0 - edge) * 0.25 + (0.5 - wear) * 0.35, 0.0, 1.0);
  }
#endif
#ifdef S_10
  if (kind == 10) {
    float line = s_noise(vec3(q.x * 0.25, q.yz * 42.0)), fine = s_noise(vec3(q.x * 0.6, q.yz * 130.0)); h = (line + fine * 0.6) * 0.004;
    base = mix(other, base, 0.45 + 0.55 * line); rough = clamp(rough * (0.75 + 0.5 * fine), 0.0, 1.0);
  }
#endif
#ifdef S_11
  if (kind == 11) {
    float a = s_cloud(q * 3.0 + s_cloud(q * 1.1) * 1.6), fine = s_cloud(q * 30.0), rust = smoothstep(0.47, 0.58, a + (fine - 0.5) * 0.22), scar = smoothstep(0.7, 0.85, s_noise(vec3(q.x * 3.0, q.y * 60.0, q.z * 60.0)));
    vec3 r = mix(other * 0.45, mix(other, vec3(0.72, 0.31, 0.08), 0.35), fine); base = mix(base * (0.85 + 0.2 * scar), r, rust); metal *= 1.0 - rust; rough = mix(rough + 0.12 * scar, 0.92, rust); h = rust * (0.012 + fine * 0.02);
  }
#endif
#ifdef S_12
  if (kind == 12) { vec3 w = q + 0.35 * vec3(s_noise(q * 1.3), s_noise(q * 1.3 + 8.0), 0.0); h = 0.05 * sin(w.x * 7.0 + 2.0 * s_noise(w * 1.6)) + 0.09 * s_noise(w * 3.0) + 0.03 * s_noise(w * 8.0); }
#endif
#ifdef S_13
  if (kind == 13) { vec2 c = floor(s_flat(q, g) + 0.0005); if (mod(c.x + c.y, 2.0) > 0.5) base = other; }
#endif
}
/** The way the surface faces once its ups and downs are counted in. \`g\` is the way the shape itself faces, all in the object. */
vec3 s_felt(int kind, vec3 q, vec3 g, vec3 n, float depth, float reach) {
  if (depth <= 0.0) return n;
  float e = max(0.004, reach), h, r, m; vec3 c, up = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 at = i == 0 ? vec3(1, -1, -1) : i == 1 ? vec3(-1, -1, 1) : i == 2 ? vec3(-1, 1, -1) : vec3(1, 1, 1);
    c = vec3(0.5); r = 0.5; m = 0.0; surface(kind, q + e * at, g, c, c, r, m, h); up += at * h;
  }
  up /= 4.0 * e;
  return normalize(n - depth * 1.6 * (up - dot(up, n) * n));
}
`;
/** The shader's part for these surfaces alone (their numbers): all of them at once take a graphics driver many seconds to prepare. */
export const surfaceGlsl = (kinds: Iterable<number>): string => `${[...kinds].filter((k) => k > 0).map((k) => `#define SURFACED\n#define S_${k}\n`).join('')}${SURFACE_GLSL}`;
