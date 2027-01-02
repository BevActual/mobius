/** Makes a material's pictures from its recipe on the graphics card (scene-make-gl.ts), one at a time, and keeps the last ones. */
import { BLUR, FINISH, FORM, LAID, RELIEF } from './scene-make-gl';
import { isNotesFailure } from '@mobius/shared';
import { MADE, madeName, madePictures, type Recipe } from './scene-made';

export interface Made { colour: OffscreenCanvas; bumps: OffscreenCanvas; shine: OffscreenCanvas }
export type MadeKind = keyof Made;
/** How many dots across its pictures are: in the scene, and in a file for another app. */
export const ACROSS = 1024, FINE_ACROSS = 2048;
/** While it is being changed on a slow computer. */
const QUICK = 256;

const rgb = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
const CORNERS = '#version 300 es\nout vec2 uv; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0, 1); }';
interface Target { f: WebGLFramebuffer; t: WebGLTexture[] }
type At = (name: string) => WebGLUniformLocation | null;

class Maker {
  private gl: WebGL2RenderingContext;
  private built = new Map<string, WebGLProgram>();
  constructor() {
    const gl = new OffscreenCanvas(4, 4).getContext('webgl2', { antialias: false, alpha: false });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('This computer’s graphics cannot make materials.');
    this.gl = gl;
    gl.getExtension('KHR_parallel_shader_compile');
  }
  get lost() { return this.gl.isContextLost(); }
  /** What draws one step; preparing it the first time takes a graphics driver a while, which the window does not wait for. */
  private async program(key: string, source: () => string): Promise<WebGLProgram> {
    const gl = this.gl, had = this.built.get(key); if (had) return had;
    const p = gl.createProgram()!, parts = [[gl.VERTEX_SHADER, CORNERS], [gl.FRAGMENT_SHADER, source()]].map(([kind, text]) => { const s = gl.createShader(kind as number)!; gl.shaderSource(s, text as string); gl.compileShader(s); gl.attachShader(p, s); return s; });
    gl.linkProgram(p);
    const ext = gl.getExtension('KHR_parallel_shader_compile');
    while (ext && !gl.isContextLost() && !gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 8));
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${key}: ${parts.map((s) => gl.getShaderInfoLog(s)).join(' ') || gl.getProgramInfoLog(p) || 'the graphics card stopped'}`);
    for (const s of parts) gl.deleteShader(s);
    this.built.set(key, p); return p;
  }
  async make(r: Recipe, n: number): Promise<Made> {
    const gl = this.gl, mine: (() => void)[] = [];
    const target = (formats: number[]): Target => {
      const f = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f); mine.push(() => gl.deleteFramebuffer(f));
      const t = formats.map((format, i) => { const x = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, format, n, n); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0); mine.push(() => gl.deleteTexture(x)); return x; });
      gl.drawBuffers(formats.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); return { f, t };
    };
    const draw = async (key: string, source: () => string, to: Target, pictures: Record<string, WebGLTexture>, set: (at: At) => void) => {
      const p = await this.program(key, source), at: At = (name) => gl.getUniformLocation(p, name);
      gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, n, n);
      Object.entries(pictures).forEach(([name, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(at(name), i); });
      gl.uniform1f(at('T'), r.metres); gl.uniform2f(at('res'), n, n); gl.uniform1f(at('seed'), r.seed); set(at); gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const rule = (at: At) => { gl.uniform1fv(at('v'), [...r.values, ...Array<number>(12).fill(0)].slice(0, 12)); gl.uniform3fv(at('c'), r.colours.flatMap(rgb)); };
    try {
      const form = target([gl.RGBA32F]), across = target([gl.RGBA32F]), soft = target([gl.RGBA32F]), out = target([gl.RGBA8, gl.RGBA8, gl.RGBA8]);
      let now = target([gl.RGBA8, gl.RGBA32F]), next = r.over.length ? target([gl.RGBA8, gl.RGBA32F]) : now;
      await draw(`form ${r.rule}`, () => FORM(r.rule), form, {}, rule);
      const by = [Math.min(0.02, Math.max(4 / n, 0.006 / r.metres)), 0.06];
      await draw('blur', () => BLUR, across, { A: form.t[0]! }, (at) => { gl.uniform2f(at('way'), 1, 0); gl.uniform2fv(at('by'), by); gl.uniform1i(at('first'), 1); });
      await draw('blur', () => BLUR, soft, { A: across.t[0]! }, (at) => { gl.uniform2f(at('way'), 0, 1); gl.uniform2fv(at('by'), by); gl.uniform1i(at('first'), 0); });
      await draw(`finish ${r.rule}`, () => FINISH(r.rule), now, { A: form.t[0]!, B: soft.t[0]! }, rule);
      for (const [i, o] of r.over.entries()) {
        await draw(`laid ${o.kind}`, () => LAID(o.kind), next, { B: soft.t[0]!, C: now.t[0]!, D: now.t[1]! }, (at) => { gl.uniform4f(at('a'), o.much, o.size, o.deep, 0); gl.uniform3fv(at('tint'), rgb(o.colour)); gl.uniform1f(at('salt'), 700 + i * 100); });
        [now, next] = [next, now];
      }
      await draw('relief', () => RELIEF, out, { A: now.t[1]!, C: now.t[0]! }, (at) => gl.uniform1f(at('felt'), r.felt));
      const read = (i: number) => {
        const p = new Uint8ClampedArray(n * n * 4), up = new Uint8ClampedArray(n * n * 4), row = n * 4, c = new OffscreenCanvas(n, n);
        gl.bindFramebuffer(gl.FRAMEBUFFER, out.f); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, p);
        for (let y = 0; y < n; y++) up.set(p.subarray(y * row, (y + 1) * row), (n - 1 - y) * row);
        c.getContext('2d')!.putImageData(new ImageData(up, n, n), 0, 0); return c;
      };
      const made = { colour: read(0), bumps: read(1), shine: read(2) };
      if (gl.isContextLost()) throw new Error('The graphics card stopped.');
      return made;
    } finally { for (const gone of mine) gone(); }
  }
}

let maker: Maker | null = null;
/** One is made after another: they share what draws them. */
let line: Promise<unknown> = Promise.resolve();
const now = <T,>(job: () => Promise<T>): Promise<T> => { const mine = line.then(job); line = mine.catch(() => undefined); return mine; };
const kept = new Map<string, Promise<Made>>();
const MOST = 24;
/** The pictures of a recipe; `json` is the recipe as its address has it. */
export function madeOf(json: string, n = ACROSS, wanted: () => boolean = () => true): Promise<Made> {
  const key = `${n} ${json}`, had = kept.get(key);
  if (had) { kept.delete(key); kept.set(key, had); return had; }
  const it = now(async () => {
    if (!wanted()) throw new Error('No longer wanted');
    if (!maker || maker.lost) maker = new Maker();
    return maker.make(JSON.parse(json) as Recipe, n);
  });
  kept.set(key, it); it.catch(() => kept.delete(key));
  while (kept.size > MOST) kept.delete(kept.keys().next().value!);
  return it;
}
export const split = (ref: string): [MadeKind, string] | null => { const m = MADE.exec(ref); return m && [m[1] as MadeKind, ref.slice(m[0].length)]; };
/** One of its pictures as an address, for what reads files. */
export async function madePicture(ref: string, n = ACROSS): Promise<string> {
  const [kind, json] = split(ref)!, blob = await (await madeOf(json, n))[kind].convertToBlob(kind === 'colour' ? { type: 'image/jpeg', quality: 0.93 } : { type: 'image/jpeg', quality: 0.95 });
  return new Promise((done, fail) => { const f = new FileReader(); f.onload = () => done(f.result as string); f.onerror = () => fail(new Error('The picture could not be read.')); f.readAsDataURL(blob); });
}

/**
 * Made pictures for a view that is drawn again and again while a recipe is being changed: what is there is given at once
 * (until then the last ones of the same stuff), small first where the computer is slow, and `again` is called as better come.
 */
export class MadeForView {
  private there = new Map<string, { made: Made; n: number }>();
  private last = new Map<string, Made>();
  private asked = new Set<string>();
  private wanted = new Set<string>();
  private slow = 0;
  constructor(private again: () => void, private n = ACROSS) {}
  /** The recipes the scene has now; what is asked for others is given up. */
  only(refs: Iterable<string>) { this.wanted = new Set([...refs].flatMap((r) => split(r)?.[1] ?? [])); for (const k of this.there.keys()) if (!this.wanted.has(k)) this.there.delete(k); }
  /** Whether all that is wanted is there, as fine as it gets. */
  get done() { return [...this.wanted].every((j) => this.there.get(j)?.n === this.n); }
  get(ref: string): OffscreenCanvas | null {
    const [kind, json] = split(ref)!, got = this.there.get(json), stuff = json.slice(0, json.indexOf(','));
    if (got?.n !== this.n && !this.asked.has(json)) void this.make(json, stuff);
    return (got?.made ?? this.last.get(stuff))?.[kind] ?? null;
  }
  private async make(json: string, stuff: string) {
    this.asked.add(json);
    const wanted = () => this.wanted.has(json);
    try {
      for (const n of this.slow > 250 ? [QUICK, this.n] : [this.n]) {
        const at = performance.now(), made = await madeOf(json, n, wanted);
        if (n === this.n) this.slow = performance.now() - at;
        if (!wanted()) return;
        this.there.set(json, { made, n }); this.last.set(stuff, made); this.again();
        // A moment for the next change, before the slow one.
        if (n !== this.n) await new Promise((r) => setTimeout(r, 200));
      }
    } catch { /* drawn in its plain color */ } finally { this.asked.delete(json); }
  }
}

/**
 * A made material as a folder of files, as games take one: its three pictures, how many metres they cover, and the
 * recipe they came from, which opens it in the maker again.
 */
export async function madeFiles(r: Recipe): Promise<{ name: string; bytes: Uint8Array<ArrayBuffer> }[]> {
  const of = madePictures(r), read = async (name: string, ref: string) => { const url = await madePicture(ref, FINE_ACROSS); return { name, bytes: Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0)) }; };
  return [await read('colour.jpg', of.texture), await read('bumps.jpg', of.bumps), await read('shine.jpg', of.shine), { name: 'recipe.json', bytes: new TextEncoder().encode(`${JSON.stringify({ name: madeName(r), metres: r.metres, made: r }, null, 1)}\n`) }];
}

/** Its three pictures kept with the scene's files, for other apps: the words to say. */
export async function keepMade(path: string, r: Recipe): Promise<string> {
  const name = madeName(r), of = madePictures(r);
  for (const [says, ref] of [['color', of.texture], ['bumps', of.bumps], ['shine', of.shine]] as const) {
    const url = await madePicture(ref, FINE_ACROSS), kept = await window.mobius.scene?.keep?.(path, `${name} ${says}.jpg`, url.slice(url.indexOf(',') + 1));
    if (!kept || isNotesFailure(kept)) throw new Error(kept?.message ?? 'They could not be saved here.');
  }
  return `Saved ${name} color, bumps and shine with this scene’s files.`;
}
