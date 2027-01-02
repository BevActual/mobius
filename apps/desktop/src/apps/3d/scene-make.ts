/** Makes a material's pictures from its recipe on the graphics card (scene-make-gl.ts), one at a time, and keeps the last ones. */
import { BLUR, FINISH, FORM, LAID, RELIEF } from './scene-make-gl';
import { isNotesFailure } from '@mobius/shared';
import { BLEND, EVEN, JOIN, NODE, SEEN } from './scene-nodes-gl';
import { LAST, NODES, bypassed, inOrder, insOf, isOver, isRule, nodesOf } from './scene-nodes';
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
  /** Its three pictures; or, when `seen` is given, how each of its nodes looks by itself, one after another. */
  async make(r: Recipe, n: number, seen?: (id: string, picture: ImageData) => void): Promise<Made | null> {
    const gl = this.gl, mine = new Set<Target>(), nodes = inOrder(bypassed(nodesOf(r)), !!seen), kinds = gl.RGBA32F;
    const drop = (t: Target) => { if (!mine.delete(t)) return; gl.deleteFramebuffer(t.f); t.t.forEach((x) => gl.deleteTexture(x)); };
    const target = (...formats: number[]): Target => {
      const f = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      const t = formats.map((format, i) => { const x = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, x); gl.texStorage2D(gl.TEXTURE_2D, 1, format, n, n); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, x, 0); return x; });
      gl.drawBuffers(formats.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); const made = { f, t }; mine.add(made); return made;
    };
    const draw = async (key: string, source: () => string, to: Target, pictures: Record<string, WebGLTexture>, set: (at: At) => void) => {
      const p = await this.program(key, source), at: At = (name) => gl.getUniformLocation(p, name);
      gl.useProgram(p); gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, n, n);
      // An input with nothing in it must not point at the picture being drawn.
      for (let i = 0; i < 12; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
      Object.entries(pictures).forEach(([name, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(at(name), i); });
      gl.uniform1f(at('T'), r.metres); gl.uniform2f(at('res'), n, n); gl.uniform1f(at('seed'), r.seed); set(at); gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const pixels = (to: Target, i = 0) => { const p = new Uint8ClampedArray(n * n * 4), up = new Uint8ClampedArray(n * n * 4), row = n * 4; gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.readBuffer(gl.COLOR_ATTACHMENT0 + i); gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, p); for (let y = 0; y < n; y++) up.set(p.subarray(y * row, (y + 1) * row), (n - 1 - y) * row); return new ImageData(up, n, n); };
    /** What a node came to: one picture of numbers or a color, or a material's two (colors; height, roughness, metal), its height blurred, and its height evened out. */
    interface Come { at: Target; whole: boolean; soft?: Target; even?: Target }
    const come = new Map<string, Come>(), uses = new Map<string, number>();
    for (const x of nodes) for (const [of] of Object.values(x.wires)) uses.set(of, (uses.get(of) ?? 0) + 1);
    const over = (x: Come) => { drop(x.at); if (x.even) drop(x.even); if (x.soft && ![...come.values()].some((y) => y !== x && y.soft === x.soft)) drop(x.soft); };
    const blurred = async (A: WebGLTexture) => {
      const across = target(kinds), soft = target(kinds), by = [Math.min(0.02, Math.max(4 / n, 0.006 / r.metres)), 0.06];
      await draw('blur', () => BLUR, across, { A }, (at) => { gl.uniform2f(at('way'), 1, 0); gl.uniform2fv(at('by'), by); gl.uniform1i(at('first'), 1); });
      await draw('blur', () => BLUR, soft, { A: across.t[0]! }, (at) => { gl.uniform2f(at('way'), 0, 1); gl.uniform2fv(at('by'), by); gl.uniform1i(at('first'), 0); });
      drop(across); return soft;
    };
    const level = async (x: Come) => {
      if (x.even) return x.even;
      // How low and how high it goes, from a fraction of its dots.
      const p = new Float32Array(n * 4); let lo = Infinity, hi = -Infinity; gl.bindFramebuffer(gl.FRAMEBUFFER, x.at.f); gl.readBuffer(gl.COLOR_ATTACHMENT1);
      for (let y = 0; y < n; y += n / 32) { gl.readPixels(0, y, n, 1, gl.RGBA, gl.FLOAT, p); for (let i = 0; i < p.length; i += 4) { lo = Math.min(lo, p[i]!); hi = Math.max(hi, p[i]!); } }
      x.even = target(kinds); await draw('even', () => EVEN, x.even, { A: x.at.t[1]! }, (at) => gl.uniform2f(at('between'), lo, hi)); return x.even;
    };
    try {
      for (const x of nodes) {
        const s = NODES[x.kind]!, pictures: Record<string, WebGLTexture> = {}, channel = new Map<string, number>(), wired = (id: string) => (x.wires[id] ? come.get(x.wires[id]![0]) : undefined);
        for (const p of insOf(s)) {
          const from = wired(p.id); channel.set(p.id, -2); if (!from || p.carries === 'material') continue;
          const out = x.wires[p.id]![1], of = NODES[nodes.find((y) => y.id === x.wires[p.id]![0])!.kind]!;
          if (!from.whole) { pictures[`t_${p.id}`] = from.at.t[0]!; channel.set(p.id, of.outs[0]!.carries === 'colour' ? -1 : of.outs.findIndex((o) => o.id === out)); }
          else if (out === 'colour') { pictures[`t_${p.id}`] = from.at.t[0]!; channel.set(p.id, -1); }
          else { pictures[`t_${p.id}`] = (await level(from)).t[0]!; channel.set(p.id, ['height', 'rough', 'metal'].indexOf(out)); }
        }
        const set = (at: At) => {
          gl.uniform1fv(at('v'), [...x.values, ...Array<number>(12).fill(0)].slice(0, 12)); gl.uniform3fv(at('c'), [...x.colours, '#000000', '#000000', '#000000', '#000000'].slice(0, 4).flatMap(rgb)); gl.uniform1f(at('own'), x.own + 10);
          for (const p of insOf(s)) { const i = s.settings.findIndex((t) => t.id === p.id), d = s.colours.findIndex((t) => t.id === p.id); gl.uniform1i(at(`ch_${p.id}`), channel.get(p.id)!); gl.uniform4fv(at(`k_${p.id}`), d >= 0 ? [...rgb(x.colours[d]!), 1] : i >= 0 ? [x.values[i]!, 0, 0, 0] : p.id === 'a' && x.kind !== 'math' ? [0.5, 0.5, 0.5, 1] : [0, 0, 0, 1]); }
        };
        let is: Come;
        if (isRule(x.kind)) {
          const rule = x.kind, form = target(kinds), at = target(gl.RGBA8, kinds), seeds = (u: At) => { set(u); if (x.own) gl.uniform1f(u('seed'), r.seed + x.own * 101); };
          await draw(`form ${rule}`, () => FORM(rule), form, {}, seeds);
          const soft = await blurred(form.t[0]!);
          await draw(`finish ${rule}`, () => FINISH(rule), at, { A: form.t[0]!, B: soft.t[0]! }, seeds); drop(form); is = { at, whole: true, soft };
        } else if (isOver(x.kind)) {
          const kind = x.kind, on = wired('a'), at = target(gl.RGBA8, kinds), under = on?.at ?? target(gl.RGBA8, kinds);
          if (!on) { gl.bindFramebuffer(gl.FRAMEBUFFER, under.f); gl.clearBufferfv(gl.COLOR, 0, [0.42, 0.4, 0.38, 1]); gl.clearBufferfv(gl.COLOR, 1, [0, 0.8, 0, 1]); }
          const soft = on ? (on.soft ??= await blurred(on.at.t[1]!)) : await blurred(under.t[1]!);
          await draw(`laid ${kind}`, () => LAID(kind), at, { ...pictures, B: soft.t[0]!, C: under.t[0]!, D: under.t[1]! }, (u) => { set(u); gl.uniform4f(u('a'), x.values[0]!, x.values[1]!, x.values[2]!, 0); gl.uniform3fv(u('tint'), rgb(x.colours[0]!)); gl.uniform1f(u('salt'), x.own); });
          if (!on) drop(under); is = { at, whole: true, soft };
        } else if (x.kind === 'blend') {
          const a = wired('a') ?? wired('b'), b = wired('b') ?? a, at = target(gl.RGBA8, kinds);
          if (a && b) await draw('blend', () => BLEND(s), at, { ...pictures, A: a.at.t[0]!, B: a.at.t[1]!, C: b.at.t[0]!, D: b.at.t[1]! }, set); else { gl.clearBufferfv(gl.COLOR, 0, [0.42, 0.4, 0.38, 1]); gl.clearBufferfv(gl.COLOR, 1, [0, 0.8, 0, 1]); }
          is = { at, whole: true };
        } else if (x.kind === 'join' || x.kind === LAST) {
          const last = x.kind === LAST, all = last ? wired('all') : undefined, at = target(gl.RGBA8, kinds);
          await draw(x.kind, () => JOIN(s, last), at, { ...pictures, ...(all ? { C: all.at.t[0]!, D: all.at.t[1]! } : {}) }, (u) => { set(u); gl.uniform1i(u('whole'), all ? 1 : 0); }); is = { at, whole: true };
        } else { const at = target(kinds); await draw(`node ${x.kind}`, () => NODE(x.kind, s), at, pictures, set); is = { at, whole: false }; }
        come.set(x.id, is);
        if (seen) { const to = target(gl.RGBA8); await draw('seen', () => SEEN, to, { A: is.at.t[0]!, ...(is.whole ? { D: is.at.t[1]! } : {}) }, (u) => gl.uniform1i(u('as'), is.whole ? 2 : s.outs[0]?.carries === 'colour' ? 1 : 0)); seen(x.id, pixels(to)); drop(to); }
        // What nothing more is made from is let go at once: each is 16 MB.
        for (const [of] of Object.values(x.wires)) { const left = uses.get(of)! - 1; uses.set(of, left); const gone = come.get(of); if (!left && gone) { over(gone); come.delete(of); } }
      }
      if (seen) return null;
      const end = come.get(nodes[nodes.length - 1]!.id)!, out = target(gl.RGBA8, gl.RGBA8, gl.RGBA8);
      await draw('relief', () => RELIEF, out, { A: end.at.t[1]!, C: end.at.t[0]! }, (at) => gl.uniform1f(at('felt'), r.felt));
      const read = (i: number) => { const c = new OffscreenCanvas(n, n); c.getContext('2d')!.putImageData(pixels(out, i), 0, 0); return c; };
      const made = { colour: read(0), bumps: read(1), shine: read(2) };
      if (gl.isContextLost()) throw new Error('The graphics card stopped.');
      return made;
    } finally { for (const t of [...mine]) drop(t); }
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
    return (await maker.make(JSON.parse(json) as Recipe, n))!;
  });
  kept.set(key, it); it.catch(() => kept.delete(key));
  while (kept.size > MOST) kept.delete(kept.keys().next().value!);
  return it;
}
/** How each of its nodes looks by itself, `n` dots across; given one by one as they come. */
export const seenOf = (r: Recipe, n: number, seen: (id: string, picture: ImageData) => void, wanted: () => boolean = () => true) => now(async () => { if (!wanted()) return; if (!maker || maker.lost) maker = new Maker(); await maker.make(r, n, seen); });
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
export async function madeFiles(r: Recipe, dots = FINE_ACROSS): Promise<{ name: string; bytes: Uint8Array<ArrayBuffer> }[]> {
  const of = madePictures(r), read = async (name: string, ref: string) => { const url = await madePicture(ref, dots); return { name, bytes: Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0)) }; };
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
