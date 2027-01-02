/** Materials made by rule, by hand: what can be made, a recipe for each, and the making itself. See `scene-make-gl`. */
import { BLUR, FINISH, FORM, RELIEF } from './scene-make-gl';

export interface Over { kind: 'dirt' | 'moss' | 'wet' | 'edges' | 'snow' | 'leaves'; much: number; size: number; deep: number; colour: string }
export interface Recipe { rule: string; seed: number; metres: number; felt: number; colours: string[]; values: number[]; over: Over[] }
export const OVERS = ['dirt', 'moss', 'wet', 'edges', 'snow', 'leaves'] as const;
export interface Made { size: number; /** RGBA rows from the top. */ colour: Uint8ClampedArray; bumps: Uint8ClampedArray; shine: Uint8ClampedArray }

const rgb = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
export function maker(canvas: HTMLCanvasElement | OffscreenCanvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false }) as WebGL2RenderingContext | null;
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) return null;
  gl.getExtension('OES_texture_float_linear');
  const built = new Map<string, WebGLProgram>();
  const program = (key: string, source: () => string) => {
    let p = built.get(key); if (p) return p;
    p = gl.createProgram()!;
    for (const [kind, text] of [[gl.VERTEX_SHADER, '#version 300 es\nout vec2 uv; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0, 1); }'], [gl.FRAGMENT_SHADER, source()]] as const) {
      const s = gl.createShader(kind)!; gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${key}: ${gl.getShaderInfoLog(s)}`);
    }
    gl.linkProgram(p); built.set(key, p); return p;
  };
  const made: (WebGLTexture | WebGLFramebuffer)[] = [];
  const target = (n: number, formats: number[]) => {
    const f = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    const t = formats.map((format, i) => { const x = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, format, n, n); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0); made.push(x); return x; });
    gl.drawBuffers(formats.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); made.push(f); return { f, t };
  };
  return (r: Recipe, n: number): Made => {
    const draw = (p: WebGLProgram, to: { f: WebGLFramebuffer }, pictures: Record<string, WebGLTexture>, set: (at: (name: string) => WebGLUniformLocation | null) => void) => {
      gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, n, n); const at = (name: string) => gl.getUniformLocation(p, name);
      Object.entries(pictures).forEach(([name, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(at(name), i); });
      gl.uniform1f(at('T'), r.metres); gl.uniform2f(at('res'), n, n); set(at); gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const rule = (at: (name: string) => WebGLUniformLocation | null) => { gl.uniform1f(at('seed'), r.seed); gl.uniform1fv(at('v'), [...r.values, ...Array(12).fill(0)].slice(0, 12)); gl.uniform3fv(at('c'), r.colours.flatMap(rgb)); };
    const a = target(n, [gl.RGBA32F]), b1 = target(n, [gl.RGBA32F]), b2 = target(n, [gl.RGBA32F]), f = target(n, [gl.RGBA8, gl.RGBA32F]), out = target(n, [gl.RGBA8, gl.RGBA8, gl.RGBA8]);
    draw(program(`form ${r.rule}`, () => FORM(r.rule)), a, {}, rule);
    const near = Math.max(4 / n, 0.006 / r.metres), by = [Math.min(0.02, near), 0.06];
    draw(program('blur', () => BLUR), b1, { A: a.t[0]! }, (at) => { gl.uniform2f(at('way'), 1, 0); gl.uniform2fv(at('by'), by); gl.uniform1i(at('first'), 1); });
    draw(program('blur', () => BLUR), b2, { A: b1.t[0]! }, (at) => { gl.uniform2f(at('way'), 0, 1); gl.uniform2fv(at('by'), by); gl.uniform1i(at('first'), 0); });
    draw(program(`finish ${r.rule}`, () => FINISH(r.rule)), f, { A: a.t[0]!, B: b2.t[0]! }, (at) => {
      rule(at); const o = [...r.over, ...Array<null>(6).fill(null)].slice(0, 6) as (Over | null)[];
      gl.uniform1iv(at('lk'), o.map((x) => (x ? OVERS.indexOf(x.kind) + 1 : 0))); gl.uniform4fv(at('la'), o.flatMap((x) => (x ? [x.much, x.size, x.deep, 0] : [0, 0, 0, 0]))); gl.uniform3fv(at('lc'), o.flatMap((x) => (x ? rgb(x.colour) : [0, 0, 0])));
    });
    draw(program('relief', () => RELIEF), out, { A: f.t[1]!, C: f.t[0]! }, (at) => gl.uniform1f(at('felt'), r.felt));
    const read = (i: number) => { const p = new Uint8ClampedArray(n * n * 4), up = new Uint8ClampedArray(n * n * 4); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, p); for (let y = 0; y < n; y++) up.set(p.subarray(y * n * 4, (y + 1) * n * 4), (n - 1 - y) * n * 4); return up; };
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.f); const all = { size: n, colour: read(0), bumps: read(1), shine: read(2) };
    for (const x of made.splice(0)) x instanceof WebGLTexture ? gl.deleteTexture(x) : gl.deleteFramebuffer(x);
    return all;
  };
}
