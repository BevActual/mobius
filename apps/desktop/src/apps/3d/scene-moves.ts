/**
 * Moves an animator made, for characters (scene-character.ts): Quaternius' Universal Animation Library, CC0, as
 * scripts/people/moves.py keeps it. Each of the figure's bones is a turn from how it stands at rest, its arms straight
 * out, so a body of any build takes them. They are read once, the first time a scene has a character; until then the
 * plain moves worked out in scene-character.ts stand in.
 */
import type { Vec3 } from './scene-format';
import { fromRust } from './scene-solids';

const url = new URL('../../assets/people/moves.bin', import.meta.url).href;

export interface Clip { name: string; at: number; frames: number; /** How far the ground goes by in a second, in leg lengths. */ pace?: number }
export interface MoveLibrary { fps: number; bones: string[]; /** Where each bone starts at rest, facing -y. */ rest: Record<string, Vec3>; clips: Map<string, Clip>; rows: Int16Array; wide: number }
/** How the figure is at a moment: four numbers a bone (x y z w), where its hips are and how high its lowest foot, in leg lengths. */
export interface Still { turns: Float32Array; hips: Vec3; low: number }

export function readMoves(file: ArrayBuffer): MoveLibrary {
  const size = new DataView(file).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, size))) as { fps: number; bones: string[]; rest: Record<string, Vec3>; moves: Clip[] };
  return { fps: head.fps, bones: head.bones, rest: head.rest, clips: new Map(head.moves.map((m) => [m.name, m])), rows: new Int16Array(file, 4 + size), wide: 4 + head.bones.length * 4 };
}

let library: MoveLibrary | null = null;
let coming: Promise<void> | null = null;
/** For tests: the library as read from its file, or none. */
export function setMoves(to: MoveLibrary | null) { library = to; }
export function movesReady(): Promise<void> {
  return library ? Promise.resolve() : (coming ??= fetch(url).then(async (r) => { if (!r.ok) throw new Error('The moves could not be read.'); library = readMoves(await r.arrayBuffer()); }).finally(() => { coming = null; }));
}
/** The library, or null while it is read: whoever draws shapes is told when it is there (`onSolids`). */
export function moveLibrary(): MoveLibrary | null {
  if (!library && typeof window !== 'undefined') fromRust('people:moves', async () => { await movesReady(); return { positions: [], indices: [] }; });
  return library;
}

/** Between two turns, by the shorter way round. */
export function mixTurns(a: Float32Array, b: Float32Array, t: number): Float32Array {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i += 4) {
    let d = 0;
    for (let k = 0; k < 4; k++) d += a[i + k]! * b[i + k]!;
    const s = d < 0 ? -1 : 1, angle = Math.acos(Math.min(1, Math.abs(d))), n = Math.sin(angle), u = n < 1e-4 ? 1 - t : Math.sin((1 - t) * angle) / n, v = (n < 1e-4 ? t : Math.sin(t * angle) / n) * s;
    let l = 0;
    for (let k = 0; k < 4; k++) { const q = a[i + k]! * u + b[i + k]! * v; out[i + k] = q; l += q * q; }
    l = Math.sqrt(l) || 1;
    for (let k = 0; k < 4; k++) out[i + k]! /= l;
  }
  return out;
}

/** A clip `t` seconds in: round and round, or held at its end. */
export function clipAt(lib: MoveLibrary, clip: Clip, t: number, round: boolean): Still {
  const last = clip.frames - 1, f = t * lib.fps, at = round ? ((f % last) + last) % last : Math.min(last, Math.max(0, f)), i = Math.min(last, Math.floor(at)), u = at - i;
  const row = (n: number) => { const from = (clip.at + n) * lib.wide, r = lib.rows; return { head: [0, 1, 2, 3].map((k) => r[from + k]! / 8192), turns: Float32Array.from(r.subarray(from + 4, from + lib.wide), (v) => v / 32767) }; };
  const a = row(i), b = u ? row(i + 1) : a, h = a.head.map((v, k) => v + (b.head[k]! - v) * u);
  return { turns: mixTurns(a.turns, b.turns, u), hips: [h[0]!, h[1]!, h[2]!], low: h[3]! };
}
