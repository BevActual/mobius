/**
 * CAD's 3D view: a small WebGL renderer of its own (no three.js), for one part. It draws the built part shaded with
 * its sharp edges, a floor grid in millimetres with the x and y axes, and lines round the chosen shape. The camera
 * orbits a target with z up; the window asks it for the ray under the pointer to pick and move shapes.
 */
import type { PartMesh, Vec3 } from './cad-format';

export interface Camera { yaw: number; pitch: number; dist: number; target: Vec3 }
export type ViewName = '3d' | 'front' | 'top' | 'right';

export const FOV = (35 * Math.PI) / 180;
const deg = (d: number) => (d * Math.PI) / 180;
export const VIEWS: Record<ViewName, { yaw: number; pitch: number }> = {
  '3d': { yaw: deg(-58), pitch: deg(35) },
  front: { yaw: deg(-90), pitch: 0 },
  top: { yaw: deg(-90), pitch: deg(89.9) },
  right: { yaw: 0, pitch: 0 },
};

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export function eyeOf(c: Camera): Vec3 {
  const cp = Math.cos(c.pitch);
  return [c.target[0] + c.dist * cp * Math.cos(c.yaw), c.target[1] + c.dist * cp * Math.sin(c.yaw), c.target[2] + c.dist * Math.sin(c.pitch)];
}
function basis(c: Camera): { eye: Vec3; f: Vec3; s: Vec3; u: Vec3 } {
  const eye = eyeOf(c);
  const f = norm(sub(c.target, eye));
  const s = norm(cross(f, [0, 0, 1]));
  return { eye, f, s, u: cross(s, f) };
}
/** The camera's view and projection in one matrix; `fov` is the height of the view, in radians. */
export function viewProj(c: Camera, aspect: number, fov = FOV): Float32Array {
  const { eye, f, s, u } = basis(c);
  const near = Math.max(0.01, c.dist * 0.01), far = c.dist * 100 + 2000;
  const t = 1 / Math.tan(fov / 2);
  const p = [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
  const v = [s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, -dot(s, eye), -dot(u, eye), dot(f, eye), 1];
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) for (let row = 0; row < 4; row++) {
    let x = 0;
    for (let k = 0; k < 4; k++) x += p[k * 4 + row]! * v[col * 4 + k]!;
    out[col * 4 + row] = x;
  }
  return out;
}
/** The ray under a point of the view, `x` and `y` from -1 to 1 (y up). */
export function rayAt(c: Camera, aspect: number, x: number, y: number, fov = FOV): { o: Vec3; d: Vec3 } {
  const { eye, f, s, u } = basis(c);
  const t = Math.tan(fov / 2);
  return { o: eye, d: norm([0, 1, 2].map((i) => f[i]! + s[i]! * x * t * aspect + u[i]! * y * t) as Vec3) };
}
/** A camera that shows a box from the given direction, with some room round it. */
export function framing(min: Vec3, max: Vec3, view: { yaw: number; pitch: number }, aspect = 1.5, least = 5): Camera {
  const target: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const r = Math.max(least, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
  const half = Math.min(FOV / 2, Math.atan(Math.tan(FOV / 2) * aspect));
  return { ...view, target, dist: (r / Math.sin(half)) * 1.08 };
}

/** As `framing`, but close round the box as it is seen from there, with room left above and below for what floats over the view. */
export function snug(min: Vec3, max: Vec3, view: { yaw: number; pitch: number }, aspect = 1.5, room = { wide: 0.8, high: 0.76 }): Camera {
  let cam = framing(min, max, view, aspect);
  const { yaw, pitch } = view, t = Math.tan(FOV / 2);
  const side: Vec3 = [-Math.sin(yaw), Math.cos(yaw), 0], up: Vec3 = [-Math.sin(pitch) * Math.cos(yaw), -Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch)];
  for (let turn = 0; turn < 5; turn++) {
    const eye = eyeOf(cam), look = sub(cam.target, eye).map((v) => v / cam.dist) as Vec3;
    let [l, r, b, a] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < 8; i++) {
      const p = sub([i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]], eye);
      const deep = Math.max(cam.dist * 0.05, p[0] * look[0] + p[1] * look[1] + p[2] * look[2]);
      const x = (p[0] * side[0] + p[1] * side[1] + p[2] * side[2]) / (deep * t * aspect), y = (p[0] * up[0] + p[1] * up[1] + p[2] * up[2]) / (deep * t);
      l = Math.min(l, x); r = Math.max(r, x); b = Math.min(b, y); a = Math.max(a, y);
    }
    const mx = ((l + r) / 2) * cam.dist * t * aspect, my = ((b + a) / 2) * cam.dist * t;
    cam = { ...cam, target: cam.target.map((v, i) => v + side[i]! * mx + up[i]! * my) as Vec3, dist: Math.max(6, cam.dist * Math.max((r - l) / 2 / room.wide, (a - b) / 2 / room.high)) };
  }
  return cam;
}

/** Two matrices one after the other (`b` first), column by column. */
export function times(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r]! * b[c * 4]! + a[4 + r]! * b[c * 4 + 1]! + a[8 + r]! * b[c * 4 + 2]! + a[12 + r]! * b[c * 4 + 3]!;
  return out;
}

const LIT_VS = `attribute vec3 p; attribute vec3 n; attribute float heat; uniform mat4 m; uniform mat4 pose; varying float hot; varying vec3 vn; varying vec3 vp; varying vec3 own; varying vec3 on;
void main() { hot = heat; own = p; on = n; vn = mat3(pose[0].xyz, pose[1].xyz, pose[2].xyz) * n; vec4 w = pose * vec4(p, 1.0); vp = w.xyz; gl_Position = m * w; }`;
/**
 * A part under a photographer's lights: a big soft box above, a tall one at each side, and a pale room. They turn with
 * the view, so a shape shows its best from everywhere. What is cut open by a section is drawn matte in its own color.
 */
const LIT_FS = `precision highp float; varying float hot; varying vec3 vn; varying vec3 vp; varying vec3 own; varying vec3 on;
uniform vec3 c; uniform vec3 eye; uniform vec3 toward; uniform float metal; uniform float rough;
uniform vec3 cut; uniform vec3 cuts; uniform vec3 cutc; uniform sampler2D ao; uniform vec2 size; uniform float shade;
float box(vec3 d, vec3 at, vec2 half_, float edge) {
  float z = dot(d, at);
  vec3 side = normalize(abs(at.z) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(-at.y, at.x, 0.0)), up = cross(at, side);
  vec2 q = abs(vec2(dot(d, side), dot(d, up)) / max(z, 0.001)) - half_;
  return z > 0.0 ? (1.0 - smoothstep(-edge, edge, q.x)) * (1.0 - smoothstep(-edge, edge, q.y)) : 0.0;
}
vec3 room(vec3 d, float r) {
  float e = 0.06 + r * 1.1;
  float hold = 1.0 / (1.0 + r * 1.6);
  float top = 2.1 * box(d, normalize(vec3(0.18, 0.12, 1.0)), vec2(0.72, 0.5), e);
  float left = 2.1 * box(d, normalize(vec3(0.35, 1.0, 0.32)), vec2(0.26, 0.95), e);
  float right = 1.25 * box(d, normalize(vec3(0.3, -1.0, 0.22)), vec2(0.2, 0.95), e);
  float back = 0.9 * box(d, normalize(vec3(-1.0, 0.25, 0.5)), vec2(0.8, 0.22), e);
  float air = mix(0.26, 0.7, smoothstep(-0.7, 0.8, d.z));
  return vec3(air) + (top * vec3(1.0, 0.99, 0.97) + left * vec3(1.0, 0.97, 0.93) + right * vec3(0.9, 0.95, 1.05) + back) * hold;
}
vec3 heats(float t) {
  vec3 a = vec3(0.13, 0.22, 0.62), b = vec3(0.08, 0.60, 0.72), d = vec3(0.45, 0.80, 0.36), e = vec3(0.98, 0.80, 0.15), f = vec3(0.84, 0.12, 0.10);
  return t < 0.25 ? mix(a, b, t * 4.0) : t < 0.5 ? mix(b, d, t * 4.0 - 1.0) : t < 0.75 ? mix(d, e, t * 4.0 - 2.0) : mix(e, f, t * 4.0 - 3.0);
}
void main() {
  vec3 n = normalize(vn), v = normalize(eye - vp);
  if (dot(n, v) < 0.0) n = normalize(n - v * dot(n, v) * 1.02);
  vec3 base = pow(c, vec3(2.2)); float me = metal, ro = rough;
  // The faces a section leaves, painted as a cutaway engine's are.
  vec3 there = cuts * step(abs(own - cut), vec3(0.002)) * step(vec3(0.999), abs(on));
  if (there.x + there.y + there.z > 0.5) { base = pow(cutc, vec3(2.2)); me = 0.0; ro = 0.6; }
  if (hot > -0.5) { base = pow(heats(clamp(hot, 0.0, 1.0)), vec3(2.2)); me = 0.0; ro = 0.8; }
  // The lights stand round the view: its way is +x here.
  vec3 fwd = normalize(vec3(toward.xy, 0.0001)), aside = vec3(-fwd.y, fwd.x, 0.0);
  vec3 ln = vec3(dot(n, fwd), dot(n, aside), n.z), r = reflect(-v, n), lr = vec3(dot(r, fwd), dot(r, aside), r.z);
  float nv = max(dot(n, v), 0.001);
  float seen = shade > 0.5 ? texture2D(ao, gl_FragCoord.xy / size).r : 1.0;
  float key = max(dot(ln, normalize(vec3(0.35, 0.75, 0.95))), 0.0), fill = max(dot(ln, normalize(vec3(0.6, -0.9, 0.3))), 0.0);
  vec3 light = vec3(0.30 + 0.24 * (ln.z * 0.5 + 0.5)) * seen + vec3(1.0, 0.98, 0.95) * key * 0.72 * mix(1.0, seen, 0.45) + vec3(0.9, 0.95, 1.05) * fill * 0.24 * mix(1.0, seen, 0.6);
  vec3 f0 = mix(vec3(0.04), base, me);
  vec3 f = f0 + (max(vec3(1.0 - ro), f0) - f0) * pow(1.0 - nv, 5.0);
  float block = clamp(pow(nv + seen, exp2(-16.0 * ro - 1.0)) - 1.0 + seen, 0.0, 1.0);
  vec3 col = base * (1.0 - me) * light * 1.12 + room(lr, ro) * f * mix(1.0, 0.78, ro) * block;
  // Bright places keep their shape: what is over 0.6 is eased towards white.
  col = mix(col * 0.92, 0.6 + 0.4 * (1.0 - exp((0.6 - col) / 0.9)), step(0.6, col));
  gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
}`;
/** How much of the room each place sees, from the depths alone: corners, gaps and the insides of things go darker. */
const DEEP_FS = `#version 300 es
void main() {}`;
const DEEP_VS = `#version 300 es
in vec3 p; uniform mat4 m; uniform mat4 pose; void main() { gl_Position = m * (pose * vec4(p, 1.0)); }`;
const FULL_VS = `#version 300 es
void main() { vec2 q = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0); }`;
const AO_FS = `#version 300 es
precision highp float; uniform sampler2D depth; uniform vec2 size; uniform vec2 lens; uniform vec2 range; uniform float reach; out vec4 o;
float far(float d) { float z = d * 2.0 - 1.0; return 2.0 * range.x * range.y / (range.y + range.x - z * (range.y - range.x)); }
vec3 at(vec2 uv) { float z = far(textureLod(depth, uv, 0.0).r); return vec3((uv * 2.0 - 1.0) * lens * z, -z); }
void main() {
  vec2 uv = gl_FragCoord.xy / size; float d = textureLod(depth, uv, 0.0).r;
  if (d >= 1.0) { o = vec4(1.0); return; }
  vec3 p = at(uv); vec2 px = 1.0 / vec2(textureSize(depth, 0));
  vec3 a = at(uv + vec2(px.x, 0.0)) - p, b = p - at(uv - vec2(px.x, 0.0)), c = at(uv + vec2(0.0, px.y)) - p, e = p - at(uv - vec2(0.0, px.y));
  vec3 n = normalize(cross(abs(a.z) < abs(b.z) ? a : b, abs(c.z) < abs(e.z) ? c : e));
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853, hid = 0.0;
  const int N = 22;
  for (int i = 0; i < N; i++) {
    float t = (float(i) + 0.5) / float(N), an = turn + float(i) * 2.3999632;
    float wide = i % 2 == 0 ? reach : reach * 0.3;
    vec2 off = vec2(cos(an), sin(an)) * sqrt(t) * wide / (-p.z * lens) * 0.5;
    vec3 v = at(uv + off) - p; float l = length(v);
    hid += max(0.0, dot(n, v) / (l + 1e-5) - 0.06) * (1.0 - smoothstep(wide * 0.6, wide * 1.7, l));
  }
  o = vec4(vec3(pow(clamp(1.0 - hid / float(N) * 2.3, 0.0, 1.0), 1.25)), 1.0);
}`;
const SOFT_FS = `#version 300 es
precision highp float; uniform sampler2D from; uniform sampler2D depth; uniform vec2 size; uniform vec2 range; out vec4 o;
float far(float d) { float z = d * 2.0 - 1.0; return 2.0 * range.x * range.y / (range.y + range.x - z * (range.y - range.x)); }
void main() {
  vec2 uv = gl_FragCoord.xy / size; float z = far(textureLod(depth, uv, 0.0).r), sum = 0.0, w = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 q = uv + vec2(x, y) / size; float k = max(0.0, 1.0 - abs(far(textureLod(depth, q, 0.0).r) - z) / (z * 0.012)) + 1e-4; sum += textureLod(from, q, 0.0).r * k; w += k; }
  o = vec4(vec3(sum / w), 1.0);
}`;
const LINE_VS = `attribute vec3 p; uniform mat4 m; uniform float size; varying vec2 on; void main() { on = p.xy; gl_Position = m * vec4(p, 1.0); gl_PointSize = size; }`;
/** Lines; the floor's fade out by `fade` from the middle, so it has no edge. */
const LINE_FS = `precision highp float; uniform vec4 c; uniform float fade; varying vec2 on; void main() { gl_FragColor = vec4(c.rgb, c.a * (fade > 0.0 ? 1.0 - smoothstep(fade * 0.35, fade, length(on)) : 1.0)); }`;
/** What stands on the floor, seen from under it, near things white; then spread over the floor as a soft shadow. */
const UNDER_FS = `#version 300 es
precision highp float; in float high; out vec4 o; void main() { o = vec4(vec3(clamp(1.0 - high, 0.0, 1.0)), 1.0); }`;
const UNDER_VS = `#version 300 es
in vec3 p; uniform mat4 pose; uniform vec3 mid; uniform float reach; uniform float tall; out float high;
void main() { vec4 w = pose * vec4(p, 1.0); high = (w.z - mid.z) / tall; gl_Position = vec4((w.xy - mid.xy) / reach, clamp(high, 0.0, 1.0) * 1.9 - 0.95, 1.0); }`;
const GROUND_VS = `#version 300 es
uniform mat4 m; uniform vec3 mid; uniform float reach; out vec2 uv;
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0; uv = q * 0.5 + 0.5; gl_Position = m * vec4(mid.xy + q * reach, mid.z, 1.0); }`;
const GROUND_FS = `#version 300 es
precision highp float; uniform sampler2D under; uniform float dark; in vec2 uv; out vec4 o;
void main() {
  float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853, near = 0.0, wide = 0.0;
  for (int i = 0; i < 40; i++) { float a = turn + float(i) * 2.3999632; vec2 d = vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 40.0); near += textureLod(under, uv + d * 0.025, 2.0).r; wide += textureLod(under, uv + d * 0.12, 4.0).r; }
  o = vec4(0.0, 0.0, 0.0, dark * (near * 0.45 + wide * 0.55) / 40.0);
}`;

export function program(gl: WebGLRenderingContext, vs: string, fs: string): WebGLProgram {
  const prog = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    gl.attachShader(prog, sh);
  }
  // Corners first: a graphics card is slow where the first of its lists stands still.
  gl.bindAttribLocation(prog, 0, 'p');
  gl.linkProgram(prog);
  return prog;
}
/** A color's light, from how it is written (sRGB). */
export const linear = (c: Vec3): Vec3 => c.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)) as Vec3;
export const hex = (c: string): Vec3 => [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255];

/** Corners in the same place made one: each corner's number among the places (the exact kernel gives each face its own). */
function weld(P: Float32Array): Uint32Array {
  const n = P.length / 3, size = 2 ** Math.ceil(Math.log2(n * 2 + 2)), slots = new Int32Array(size).fill(-1), out = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const x = Math.round(P[i * 3]! * 2000), y = Math.round(P[i * 3 + 1]! * 2000), z = Math.round(P[i * 3 + 2]! * 2000);
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1);
    for (; ; h = (h + 1) & (size - 1)) {
      const j = slots[h]!;
      if (j < 0) { slots[h] = i; out[i] = i; break; }
      if (Math.round(P[j * 3]! * 2000) === x && Math.round(P[j * 3 + 1]! * 2000) === y && Math.round(P[j * 3 + 2]! * 2000) === z) { out[i] = j; break; }
    }
  }
  return out;
}

/** The part's triangles one by one, round sides with round normals, and its sharp edges (where faces meet at more than 35°). */
export function meshBuffers(mesh: Pick<PartMesh, 'positions' | 'triangles'>): { tris: Float32Array; edges: Float32Array } {
  const P = mesh.positions, T = mesh.triangles, n = T.length / 3, at = weld(P);
  const tris = new Float32Array(n * 18), normals = new Float32Array(n * 3), wide = new Float32Array(n);
  for (let t = 0; t < n; t++) {
    const a = T[t * 3]! * 3, b = T[t * 3 + 1]! * 3, c = T[t * 3 + 2]! * 3;
    const ux = P[b]! - P[a]!, uy = P[b + 1]! - P[a + 1]!, uz = P[b + 2]! - P[a + 2]!, vx = P[c]! - P[a]!, vy = P[c + 1]! - P[a + 1]!, vz = P[c + 2]! - P[a + 2]!;
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    normals[t * 3] = x / l; normals[t * 3 + 1] = y / l; normals[t * 3 + 2] = z / l; wide[t] = l;
  }
  // The triangles round each corner, one after another in a list.
  const first = new Uint32Array(P.length / 3 + 1);
  for (let i = 0; i < T.length; i++) first[at[T[i]!]! + 1]!++;
  for (let i = 1; i < first.length; i++) first[i]! += first[i - 1]!;
  const fill = first.slice(), round = new Uint32Array(T.length);
  for (let i = 0; i < T.length; i++) round[fill[at[T[i]!]!]!++] = Math.floor(i / 3);
  const smooth = Math.cos(deg(35));
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const i = T[t * 3 + k]!, w = at[i]!, nx = normals[t * 3]!, ny = normals[t * 3 + 1]!, nz = normals[t * 3 + 2]!;
    let x = 0, y = 0, z = 0;
    for (let q = first[w]!; q < first[w + 1]!; q++) {
      const o = round[q]!, a = normals[o * 3]!, b = normals[o * 3 + 1]!, c = normals[o * 3 + 2]!;
      if (a * nx + b * ny + c * nz > smooth) { const s = wide[o]!; x += a * s; y += b * s; z += c * s; }
    }
    const l = Math.hypot(x, y, z) || 1, to = t * 18 + k * 6;
    tris[to] = P[i * 3]!; tris[to + 1] = P[i * 3 + 1]!; tris[to + 2] = P[i * 3 + 2]!; tris[to + 3] = x / l; tris[to + 4] = y / l; tris[to + 5] = z / l;
  }
  const seen = new Map<number, number>(), many = P.length / 3, sharp = Math.cos(deg(35)), edges: number[] = [];
  const line = (x: number, y: number) => edges.push(P[x * 3]!, P[x * 3 + 1]!, P[x * 3 + 2]!, P[y * 3]!, P[y * 3 + 1]!, P[y * 3 + 2]!);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) {
    const x = at[T[t * 3 + k]!]!, y = at[T[t * 3 + ((k + 1) % 3)]!]!, key = Math.min(x, y) * many + Math.max(x, y), o = seen.get(key);
    if (o === undefined) { seen.set(key, t); continue; }
    seen.delete(key);
    if (normals[o * 3]! * normals[t * 3]! + normals[o * 3 + 1]! * normals[t * 3 + 1]! + normals[o * 3 + 2]! * normals[t * 3 + 2]! <= sharp) line(x, y);
  }
  for (const key of seen.keys()) line(Math.floor(key / many), key % many);
  return { tris, edges: new Float32Array(edges) };
}

/** A number that changes when any of the triangles' corners do. */
function sumOf(mesh: Pick<PartMesh, 'positions' | 'triangles'>): number {
  const P = mesh.positions, bits = new Int32Array(P.buffer, P.byteOffset, P.length);
  let h = 0x811c9dc5;
  for (const i of mesh.triangles) for (let k = 0; k < 3; k++) h = Math.imul(h ^ bits[i * 3 + k]!, 0x01000193);
  return h;
}

/** Floor lines every 10 mm out to `reach`, heavier every 50; and the two axes. */
function gridLines(reach: number): { minor: Float32Array; major: Float32Array; x: Float32Array; y: Float32Array } {
  const minor: number[] = [], major: number[] = [];
  for (let v = -reach; v <= reach; v += 10) {
    if (v === 0) continue;
    const to = v % 50 === 0 ? major : minor;
    to.push(v, -reach, 0, v, reach, 0, -reach, v, 0, reach, v, 0);
  }
  return { minor: new Float32Array(minor), major: new Float32Array(major), x: new Float32Array([-reach, 0, 0, reach, 0, 0]), y: new Float32Array([0, -reach, 0, 0, reach, 0]) };
}

const BOX_EDGES = [0, 1, 1, 3, 3, 2, 2, 0, 4, 5, 5, 7, 7, 6, 6, 4, 0, 4, 1, 5, 2, 6, 3, 7];

/** What a component looks like: its color, and how it takes the light. */
export interface PartLook { colour: Vec3; metal: number; rough: number }
const PLAIN: PartLook = { colour: hex('#8a94ff'), metal: 0, rough: 0.45 };
const STILL = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
/** The id the tool's own look is asked for by, while a block is cut. */
export const TOOL = '\u0000tool';
/** One component's triangles and edges in the buffers. */
interface Range { id: string; first: number; count: number; edge: number; edges: number }

/** A picture drawn off the screen, for the shading. */
interface Layer { fb: WebGLFramebuffer; tex: WebGLTexture }

export class PartView {
  private gl: WebGLRenderingContext;
  /** WebGL 2, where there is one: it can read depths back, for the shading in corners. */
  private gl2: WebGL2RenderingContext | null;
  private lit: WebGLProgram;
  private line: WebGLProgram;
  private shading: { deep: WebGLProgram; ao: WebGLProgram; soft: WebGLProgram; under: WebGLProgram; ground: WebGLProgram; none: WebGLVertexArrayObject } | null = null;
  private layers: { w: number; h: number; deep: Layer; ao: Layer; soft: Layer } | null = null;
  private buf = new Map<string, { b: WebGLBuffer; n: number }>();
  private where = new Map<string, WebGLUniformLocation | null>();
  private reach = 0;
  private ranges: Range[] = [];
  private made = new Map<string, { tris: Float32Array; edges: Float32Array; sum: number; count: number }>();
  private size = 1;
  private under: { fb: WebGLFramebuffer; tex: WebGLTexture; deep: WebGLRenderbuffer } | null = null;
  /** What is shown, as it is held, for the shadow on the floor; none draws none. */
  box: { min: Vec3; max: Vec3 } | null = null;
  colour: Vec3 = PLAIN.colour;
  /** How each component looks and where it is held; a part of one piece is the component with no name. */
  looks: (id: string) => PartLook = () => ({ ...PLAIN, colour: this.colour });
  pose: (id: string) => Float32Array = () => STILL;
  /** The planes a section cut along, and the color of what it cut through. */
  section: { x?: number; y?: number; z?: number } | null = null;
  cutColour: Vec3 = hex('#d9512c');
  /** The chosen component: its edges are drawn in the accent. */
  picked: string | null = null;
  /** The chosen shape's boxes, one a copy. */
  chosen: Vec3[][] | null = null;
  ink: [number, number, number] = [0.5, 0.5, 0.55];
  accent: Vec3 = hex('#5b6cff');

  constructor(readonly canvas: HTMLCanvasElement) {
    const how = { antialias: true, alpha: true, preserveDrawingBuffer: true };
    this.gl2 = canvas.getContext('webgl2', how) as WebGL2RenderingContext | null;
    const gl = this.gl2 ?? (canvas.getContext('webgl', how) as WebGLRenderingContext | null);
    if (!gl) throw new Error('WebGL is not available');
    this.gl = gl as WebGLRenderingContext;
    gl.getExtension('OES_element_index_uint');
    this.lit = program(this.gl, LIT_VS, LIT_FS);
    this.line = program(this.gl, LINE_VS, LINE_FS);
    if (this.gl2) this.shading = { deep: program(this.gl, DEEP_VS, DEEP_FS), ao: program(this.gl, FULL_VS, AO_FS), soft: program(this.gl, FULL_VS, SOFT_FS), under: program(this.gl, UNDER_VS, UNDER_FS), ground: program(this.gl, GROUND_VS, GROUND_FS), none: this.gl2.createVertexArray()! };
  }

  private u(prog: WebGLProgram, tag: string, name: string): WebGLUniformLocation | null {
    const key = `${tag}.${name}`;
    if (!this.where.has(key)) this.where.set(key, this.gl.getUniformLocation(prog, name));
    return this.where.get(key)!;
  }
  private put(name: string, data: Float32Array, stride: number) {
    const gl = this.gl;
    const had = this.buf.get(name);
    const b = had?.b ?? gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    this.buf.set(name, { b, n: data.length / stride });
  }

  private tris: Float32Array = new Float32Array();
  private facesIn = '';
  /** The triangles drawn in the accent: the chosen shape's, all in one component. */
  setFaces(faces: ReadonlySet<number>) {
    const own = new Float32Array(faces.size * 18);
    let i = 0, one = -1;
    for (const t of faces) { own.set(this.tris.subarray(t * 18, t * 18 + 18), 18 * i++); one = t; }
    this.facesIn = this.ranges.find((r) => one >= r.first && one < r.first + r.count)?.id ?? '';
    this.put('picked', own, 6);
  }

  private hot = false;
  /** The mesh shown; `heat` colors each of its corners from 0 to 1, for a stress check. */
  setMesh(mesh: PartMesh | null, heat: Float32Array | null = null) {
    const parts = mesh?.components ?? (mesh ? [{ id: '', first: 0, count: mesh.triangles.length / 3 }] : []);
    // Only the components that changed are worked out again: a machine has many, and a change is to one.
    const made = parts.map((c) => {
      const own = { positions: mesh!.positions, triangles: mesh!.triangles.subarray(c.first * 3, (c.first + c.count) * 3) }, sum = sumOf(own), was = this.made.get(c.id);
      return was && was.sum === sum && was.count === c.count ? was : { ...meshBuffers(own), sum, count: c.count };
    });
    this.made = new Map(made.map((m, i) => [parts[i]!.id, m]));
    this.tris = new Float32Array(made.reduce((n, m) => n + m.tris.length, 0));
    const edges = new Float32Array(made.reduce((n, m) => n + m.edges.length, 0));
    let t = 0, e = 0;
    this.ranges = made.map((m, i) => {
      const r = { id: parts[i]!.id, first: t / 18, count: m.tris.length / 18, edge: e / 3, edges: m.edges.length / 3 };
      this.tris.set(m.tris, t); edges.set(m.edges, e);
      t += m.tris.length; e += m.edges.length;
      return r;
    });
    this.put('tris', this.tris, 6);
    this.hot = !!heat && !!mesh;
    if (heat && mesh) this.put('heat', Float32Array.from(mesh.triangles, (i) => heat[i]!), 1);
    this.setFaces(new Set());
    this.put('edges', edges, 3);
    const span = mesh ? Math.max(...mesh.min.map(Math.abs), ...mesh.max.map(Math.abs)) : 0;
    this.size = mesh ? Math.max(1, ...mesh.max.map((v, i) => v - mesh.min[i]!)) : 1;
    const reach = Math.max(100, Math.ceil((span * 1.6) / 50) * 50);
    if (reach !== this.reach) {
      this.reach = reach;
      const g = gridLines(reach);
      this.put('minor', g.minor, 3);
      this.put('major', g.major, 3);
      this.put('ax', g.x, 3);
      this.put('ay', g.y, 3);
    }
  }
  /** A block being cut, with the tool in it, in place of the mesh: triangles ready to draw, corner and normal. */
  setCutting(block: Float32Array, tool: Float32Array) {
    this.made = new Map();
    this.tris = new Float32Array(block.length + tool.length);
    this.tris.set(block);
    this.tris.set(tool, block.length);
    this.ranges = [{ id: '', first: 0, count: block.length / 18, edge: 0, edges: 0 }, { id: TOOL, first: block.length / 18, count: tool.length / 18, edge: 0, edges: 0 }];
    this.put('tris', this.tris, 6);
    this.hot = false;
    this.setFaces(new Set());
  }
  /** The lines a tool follows: cutting, and through the air. */
  setPaths(p: { cut: Float32Array; air: Float32Array } | null) { this.put('cut', p?.cut ?? new Float32Array(), 3); this.put('air', p?.air ?? new Float32Array(), 3); }
  /** How many of those lines are drawn; none when they are not shown. */
  gone: { cut: number; air: number } | null = null;
  setColour(c: string) { this.colour = hex(c); }

  private fade = 0;
  /** Points measured between, on the part's surface. */
  marks: Vec3[] = [];

  private lines(name: string, m: Float32Array, rgba: [number, number, number, number], mode: 'lines' | 'points' = 'lines', part?: { from: number; count: number }) {
    const gl = this.gl;
    const got = this.buf.get(name);
    if (!got || !got.n || part?.count === 0) return;
    gl.useProgram(this.line);
    gl.uniformMatrix4fv(this.u(this.line, 'line', 'm'), false, m);
    gl.uniform4fv(this.u(this.line, 'line', 'c'), rgba);
    gl.uniform1f(this.u(this.line, 'line', 'fade'), this.fade);
    gl.uniform1f(this.u(this.line, 'line', 'size'), 9 * (window.devicePixelRatio || 1));
    gl.bindBuffer(gl.ARRAY_BUFFER, got.b);
    const p = gl.getAttribLocation(this.line, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 12, 0);
    gl.drawArrays(mode === 'points' ? gl.POINTS : gl.LINES, part?.from ?? 0, part?.count ?? got.n);
    gl.disableVertexAttribArray(p);
  }

  /** The pictures the shading is worked out in, as large as the view (half as large where it is very large). */
  private layersFor(w: number, h: number) {
    const gl = this.gl2!;
    if (this.layers?.w === w && this.layers.h === h) return this.layers;
    this.dropLayers();
    const layer = (deep: boolean): Layer => {
      const tex = gl.createTexture()!, fb = gl.createFramebuffer()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, deep ? gl.NEAREST : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, deep ? gl.NEAREST : gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, deep ? gl.DEPTH_ATTACHMENT : gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (deep) { gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE); }
      return { fb, tex };
    };
    this.layers = { w, h, deep: layer(true), ao: layer(false), soft: layer(false) };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return this.layers;
  }
  private dropLayers() {
    if (this.layers) for (const l of [this.layers.deep, this.layers.ao, this.layers.soft]) { this.gl.deleteFramebuffer(l.fb); this.gl.deleteTexture(l.tex); }
    this.layers = null;
  }

  /** The components' triangles, each where it is held, with whatever program is in use. */
  private solids(prog: WebGLProgram, tag: string, each?: (r: Range) => void) {
    const gl = this.gl, tris = this.buf.get('tris');
    if (!tris?.n) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, tris.b);
    const p = gl.getAttribLocation(prog, 'p'), n = gl.getAttribLocation(prog, 'n');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 24, 0);
    if (n >= 0) { gl.enableVertexAttribArray(n); gl.vertexAttribPointer(n, 3, gl.FLOAT, false, 24, 12); }
    const heat = gl.getAttribLocation(prog, 'heat'), hot = this.hot && heat >= 0;
    if (hot) { gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.get('heat')!.b); gl.enableVertexAttribArray(heat); gl.vertexAttribPointer(heat, 1, gl.FLOAT, false, 4, 0); }
    else if (heat >= 0) gl.vertexAttrib1f(heat, -1);
    for (const r of this.ranges) {
      if (!r.count) continue;
      gl.uniformMatrix4fv(this.u(prog, tag, 'pose'), false, this.pose(r.id));
      each?.(r);
      gl.drawArrays(gl.TRIANGLES, r.first * 3, r.count * 3);
    }
    gl.disableVertexAttribArray(p);
    if (n >= 0) gl.disableVertexAttribArray(n);
    if (hot) { gl.disableVertexAttribArray(heat); gl.vertexAttrib1f(heat, -1); }
  }

  /** Works out how much of the room each place sees; false where this window cannot. */
  private shadeCorners(m: Float32Array, cam: Camera, aspect: number, w: number, h: number): boolean {
    const gl = this.gl2, s = this.shading;
    if (!gl || !s || !this.ranges.length) return false;
    const l = this.layersFor(w, h), t = Math.tan(FOV / 2), range: [number, number] = [Math.max(0.01, cam.dist * 0.01), cam.dist * 100 + 2000];
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, l.deep.fb);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(s.deep);
    gl.uniformMatrix4fv(this.u(s.deep, 'deep', 'm'), false, m);
    this.solids(s.deep, 'deep');
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(s.none);
    const pass = (prog: WebGLProgram, tag: string, to: Layer, from: WebGLTexture | null) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.useProgram(prog);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, l.deep.tex);
      gl.uniform1i(this.u(prog, tag, 'depth'), 0);
      if (from) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, from); gl.uniform1i(this.u(prog, tag, 'from'), 1); }
      gl.uniform2f(this.u(prog, tag, 'size'), w, h);
      gl.uniform2f(this.u(prog, tag, 'range'), ...range);
      gl.uniform2f(this.u(prog, tag, 'lens'), t * aspect, t);
      gl.uniform1f(this.u(prog, tag, 'reach'), this.size * 0.13);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    pass(s.ao, 'ao', l.ao, null);
    pass(s.soft, 'soft', l.soft, l.ao.tex);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, l.soft.tex);
    return true;
  }

  /** The soft shadow of what stands on the floor. */
  private ground(m: Float32Array, w: number, h: number) {
    const gl = this.gl2, s = this.shading;
    if (!gl || !s || !this.box) return;
    const N = 512, { min, max } = this.box;
    if (!this.under) {
      const tex = gl.createTexture()!, fb = gl.createFramebuffer()!, deep = gl.createRenderbuffer()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindRenderbuffer(gl.RENDERBUFFER, deep);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, N, N);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, deep);
      this.under = { fb, tex, deep };
    }
    const mid: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, 0], reach = Math.max(max[0] - min[0], max[1] - min[1], 1) * 0.85;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.under.fb);
    gl.viewport(0, 0, N, N);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(s.under);
    gl.uniform3fv(this.u(s.under, 'under', 'mid'), mid);
    gl.uniform1f(this.u(s.under, 'under', 'reach'), reach);
    gl.uniform1f(this.u(s.under, 'under', 'tall'), reach * 0.7);
    this.solids(s.under, 'under');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.useProgram(s.ground);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.under.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.uniform1i(this.u(s.ground, 'ground', 'under'), 0);
    gl.uniform1f(this.u(s.ground, 'ground', 'dark'), 0.5);
    gl.uniform3fv(this.u(s.ground, 'ground', 'mid'), mid);
    gl.uniform1f(this.u(s.ground, 'ground', 'reach'), reach);
    gl.uniformMatrix4fv(this.u(s.ground, 'ground', 'm'), false, m);
    gl.bindVertexArray(s.none);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
  }

  /** `size` draws at that many pixels instead of the canvas's own, for a picture: the part alone, without its floor. */
  draw(cam: Camera, size?: [number, number]) {
    const gl = this.gl;
    const dpr = window.devicePixelRatio || 1;
    const w = size ? size[0] : Math.max(1, Math.round(this.canvas.clientWidth * dpr)), h = size ? size[1] : Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.viewport(0, 0, w, h);
    const m = viewProj(cam, w / h);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    const shaded = this.shadeCorners(m, cam, w / h, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // The part, pushed back a little so its edges draw on top.
    const eye = eyeOf(cam);
    const u = (n: string) => this.u(this.lit, 'lit', n);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    gl.useProgram(this.lit);
    gl.uniformMatrix4fv(u('m'), false, m);
    gl.uniform3fv(u('eye'), eye);
    gl.uniform3fv(u('toward'), sub(eye, cam.target));
    const cut = this.section ?? {};
    gl.uniform3f(u('cut'), cut.x ?? 0, cut.y ?? 0, cut.z ?? 0);
    gl.uniform3f(u('cuts'), cut.x === undefined ? 0 : 1, cut.y === undefined ? 0 : 1, cut.z === undefined ? 0 : 1);
    gl.uniform1i(u('ao'), 0);
    gl.uniform2f(u('size'), w, h);
    gl.uniform1f(u('shade'), shaded ? 1 : 0);
    const look = (l: PartLook, tint = 0) => { gl.uniform3fv(u('c'), l.colour.map((x, i) => this.accent[i]! * tint + x * (1 - tint))); gl.uniform3fv(u('cutc'), l.colour.map((x, i) => this.cutColour[i]! * 0.8 + x * 0.2)); gl.uniform1f(u('metal'), l.metal * (1 - tint)); gl.uniform1f(u('rough'), l.rough); };
    this.solids(this.lit, 'lit', (r) => look(this.looks(r.id)));
    const picked = this.buf.get('picked');
    if (picked?.n) {
      look(this.looks(this.facesIn), 0.72);
      gl.uniformMatrix4fv(u('pose'), false, this.pose(this.facesIn));
      gl.bindBuffer(gl.ARRAY_BUFFER, picked.b);
      const p = gl.getAttribLocation(this.lit, 'p'), n = gl.getAttribLocation(this.lit, 'n');
      gl.enableVertexAttribArray(p); gl.enableVertexAttribArray(n);
      gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(n, 3, gl.FLOAT, false, 24, 12);
      gl.drawArrays(gl.TRIANGLES, 0, picked.n);
      gl.disableVertexAttribArray(p); gl.disableVertexAttribArray(n);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    // Edges a shade darker than what they are on; fainter in an assembly, whose small parts would be all lines.
    const faint = this.ranges.length > 1 ? 0.42 : 0.62;
    for (const r of this.ranges) {
      const mine = r.id === this.picked && this.ranges.length > 1;
      const c = mine ? this.accent : (this.looks(r.id).colour.map((x) => x * 0.3) as Vec3);
      this.lines('edges', times(m, this.pose(r.id)), [...c, mine ? 1 : faint], 'lines', { from: r.edge, count: r.edges });
    }
    if (this.gone) {
      this.lines('cut', m, [...this.accent, 0.6], 'lines', { from: 0, count: this.gone.cut * 2 });
      this.lines('air', m, [1, 0.55, 0.1, 0.45], 'lines', { from: 0, count: this.gone.air * 2 });
    }
    if (size) return;
    // The floor: seen through from below, never hiding the part.
    gl.depthMask(false);
    const [r, g, b] = this.ink;
    this.ground(m, w, h);
    this.fade = this.reach;
    this.lines('minor', m, [r, g, b, 0.16]);
    this.lines('major', m, [r, g, b, 0.32]);
    this.lines('ax', m, [0.9, 0.3, 0.3, 0.8]);
    this.lines('ay', m, [0.3, 0.75, 0.4, 0.8]);
    this.fade = 0;
    gl.depthMask(true);
    // The chosen shape: its box, always in front.
    if (this.chosen) {
      const pts = new Float32Array(this.chosen.flatMap((box) => BOX_EDGES.flatMap((i) => box[i]!)));
      this.put('chosen', pts, 3);
      gl.disable(gl.DEPTH_TEST);
      this.lines('chosen', m, [...this.accent, 1]);
      gl.enable(gl.DEPTH_TEST);
    }
    if (this.marks.length) {
      this.put('marks', new Float32Array(this.marks.flat()), 3);
      gl.disable(gl.DEPTH_TEST);
      if (this.marks.length === 2) this.lines('marks', m, [1, 0.55, 0.1, 1]);
      this.lines('marks', m, [1, 0.55, 0.1, 1], 'points');
      gl.enable(gl.DEPTH_TEST);
    }
  }

  dispose() {
    this.dropLayers();
    if (this.under) { this.gl.deleteFramebuffer(this.under.fb); this.gl.deleteTexture(this.under.tex); this.gl.deleteRenderbuffer(this.under.deep); }
    for (const { b } of this.buf.values()) this.gl.deleteBuffer(b);
    this.buf.clear();
    this.where.clear();
    this.gl.deleteProgram(this.lit);
    this.gl.deleteProgram(this.line);
    if (this.shading) { for (const p of [this.shading.deep, this.shading.under, this.shading.ground]) this.gl.deleteProgram(p); this.gl.deleteProgram(this.shading.ao); this.gl.deleteProgram(this.shading.soft); this.gl2!.deleteVertexArray(this.shading.none); }
  }
}
