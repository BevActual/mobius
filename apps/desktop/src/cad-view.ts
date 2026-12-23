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
  '3d': { yaw: deg(-58), pitch: deg(28) },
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

const LIT_VS = `attribute vec3 p; attribute vec3 n; uniform mat4 m; varying vec3 vn; void main() { vn = n; gl_Position = m * vec4(p, 1.0); }`;
const LIT_FS = `precision mediump float; varying vec3 vn; uniform vec3 c; uniform vec3 eye;
void main() {
  vec3 n = normalize(vn);
  float key = max(dot(n, normalize(vec3(0.45, -0.6, 0.75))), 0.0);
  float fill = max(dot(n, normalize(vec3(-0.6, 0.5, 0.25))), 0.0);
  float head = abs(dot(n, normalize(eye)));
  gl_FragColor = vec4(c * (0.32 + 0.48 * key + 0.16 * fill + 0.14 * head), 1.0);
}`;
const LINE_VS = `attribute vec3 p; uniform mat4 m; uniform float size; void main() { gl_Position = m * vec4(p, 1.0); gl_PointSize = size; }`;
const LINE_FS = `precision mediump float; uniform vec4 c; void main() { gl_FragColor = c; }`;

export function program(gl: WebGLRenderingContext, vs: string, fs: string): WebGLProgram {
  const prog = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    gl.attachShader(prog, sh);
  }
  gl.linkProgram(prog);
  return prog;
}
export const hex = (c: string): Vec3 => [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255];

/** The part's triangles one by one with flat normals, and its sharp edges (where faces meet at more than 25°). */
export function meshBuffers(mesh: PartMesh): { tris: Float32Array; edges: Float32Array } {
  const P = mesh.positions, T = mesh.triangles;
  const tris = new Float32Array((T.length / 3) * 18);
  const normals: Vec3[] = [];
  const edgeFaces = new Map<string, number[]>();
  for (let t = 0; t < T.length / 3; t++) {
    const ia = T[t * 3]!, ib = T[t * 3 + 1]!, ic = T[t * 3 + 2]!;
    const a: Vec3 = [P[ia * 3]!, P[ia * 3 + 1]!, P[ia * 3 + 2]!], b: Vec3 = [P[ib * 3]!, P[ib * 3 + 1]!, P[ib * 3 + 2]!], c: Vec3 = [P[ic * 3]!, P[ic * 3 + 1]!, P[ic * 3 + 2]!];
    const n = norm(cross(sub(b, a), sub(c, a)));
    normals.push(n);
    [a, b, c].forEach((v, k) => tris.set([...v, ...n], t * 18 + k * 6));
    for (const [x, y] of [[ia, ib], [ib, ic], [ic, ia]] as const) {
      const key = x < y ? `${x},${y}` : `${y},${x}`;
      const list = edgeFaces.get(key);
      if (list) list.push(t); else edgeFaces.set(key, [t]);
    }
  }
  const sharp = Math.cos(deg(25));
  const edges: number[] = [];
  for (const [key, faces] of edgeFaces) {
    if (faces.length === 2 && dot(normals[faces[0]!]!, normals[faces[1]!]!) > sharp) continue;
    const [x, y] = key.split(',').map(Number) as [number, number];
    edges.push(P[x * 3]!, P[x * 3 + 1]!, P[x * 3 + 2]!, P[y * 3]!, P[y * 3 + 1]!, P[y * 3 + 2]!);
  }
  return { tris, edges: new Float32Array(edges) };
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

export class PartView {
  private gl: WebGLRenderingContext;
  private lit: WebGLProgram;
  private line: WebGLProgram;
  private buf = new Map<string, { b: WebGLBuffer; n: number }>();
  private reach = 0;
  colour: Vec3 = hex('#8a94ff');
  /** The chosen shape's boxes, one a copy. */
  chosen: Vec3[][] | null = null;
  ink: [number, number, number] = [0.5, 0.5, 0.55];
  accent: Vec3 = hex('#5b6cff');

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL is not available');
    this.gl = gl;
    gl.getExtension('OES_element_index_uint');
    this.lit = program(gl, LIT_VS, LIT_FS);
    this.line = program(gl, LINE_VS, LINE_FS);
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
  /** The triangles drawn in the accent: the chosen shape's. */
  setFaces(faces: ReadonlySet<number>) {
    const count = this.tris.length / 18;
    const own = new Float32Array(faces.size * 18), rest = new Float32Array((count - faces.size) * 18);
    let i = 0, j = 0;
    for (let t = 0; t < count; t++) {
      const tri = this.tris.subarray(t * 18, t * 18 + 18);
      if (faces.has(t)) own.set(tri, 18 * i++); else rest.set(tri, 18 * j++);
    }
    this.put('tris', rest, 6);
    this.put('picked', own, 6);
  }

  setMesh(mesh: PartMesh | null) {
    const { tris, edges } = mesh ? meshBuffers(mesh) : { tris: new Float32Array(), edges: new Float32Array() };
    this.tris = tris;
    this.setFaces(new Set());
    this.put('edges', edges, 3);
    const span = mesh ? Math.max(...mesh.min.map(Math.abs), ...mesh.max.map(Math.abs)) : 0;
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
  setColour(c: string) { this.colour = hex(c); }

  /** Points measured between, on the part's surface. */
  marks: Vec3[] = [];

  private lines(name: string, m: Float32Array, rgba: [number, number, number, number], mode: 'lines' | 'points' = 'lines') {
    const gl = this.gl;
    const got = this.buf.get(name);
    if (!got || !got.n) return;
    gl.useProgram(this.line);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.line, 'm'), false, m);
    gl.uniform4fv(gl.getUniformLocation(this.line, 'c'), rgba);
    gl.uniform1f(gl.getUniformLocation(this.line, 'size'), 9 * (window.devicePixelRatio || 1));
    gl.bindBuffer(gl.ARRAY_BUFFER, got.b);
    const p = gl.getAttribLocation(this.line, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 12, 0);
    gl.drawArrays(mode === 'points' ? gl.POINTS : gl.LINES, 0, got.n);
    gl.disableVertexAttribArray(p);
  }

  /** `size` draws at that many pixels instead of the canvas's own, for a picture: the part alone, without its floor. */
  draw(cam: Camera, size?: [number, number]) {
    const gl = this.gl;
    const dpr = window.devicePixelRatio || 1;
    const w = size ? size[0] : Math.max(1, Math.round(this.canvas.clientWidth * dpr)), h = size ? size[1] : Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const m = viewProj(cam, w / h);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    // The part, pushed back a little so its edges draw on top.
    for (const [name, c] of [['tris', this.colour], ['picked', this.accent.map((x, i) => x * 0.72 + this.colour[i]! * 0.28)]] as const) {
      const tris = this.buf.get(name);
      if (!tris?.n) continue;
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 1);
      gl.useProgram(this.lit);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.lit, 'm'), false, m);
      gl.uniform3fv(gl.getUniformLocation(this.lit, 'c'), c);
      gl.uniform3fv(gl.getUniformLocation(this.lit, 'eye'), sub(eyeOf(cam), cam.target));
      gl.bindBuffer(gl.ARRAY_BUFFER, tris.b);
      const p = gl.getAttribLocation(this.lit, 'p'), n = gl.getAttribLocation(this.lit, 'n');
      gl.enableVertexAttribArray(p);
      gl.enableVertexAttribArray(n);
      gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 24, 0);
      gl.vertexAttribPointer(n, 3, gl.FLOAT, false, 24, 12);
      gl.drawArrays(gl.TRIANGLES, 0, tris.n);
      gl.disableVertexAttribArray(p);
      gl.disableVertexAttribArray(n);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    const dark: Vec3 = this.colour.map((x) => x * 0.35) as Vec3;
    this.lines('edges', m, [...dark, 0.9]);
    if (size) return;
    // The floor: seen through from below, never hiding the part.
    gl.depthMask(false);
    const [r, g, b] = this.ink;
    this.lines('minor', m, [r, g, b, 0.16]);
    this.lines('major', m, [r, g, b, 0.32]);
    this.lines('ax', m, [0.9, 0.3, 0.3, 0.8]);
    this.lines('ay', m, [0.3, 0.75, 0.4, 0.8]);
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
    for (const { b } of this.buf.values()) this.gl.deleteBuffer(b);
    this.buf.clear();
    this.gl.deleteProgram(this.lit);
    this.gl.deleteProgram(this.line);
  }
}
