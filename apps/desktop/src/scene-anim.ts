/**
 * 3D's animation, as Blender's keyframes: an object's place, turn and scale kept at chosen frames (`keys`), and
 * worked out in between. Between two keys the move eases in and out (Blender's Bezier with auto-clamped handles:
 * smooth through the keys, never overshooting one), or goes straight when the first of the two says `ease: "linear"`.
 * The scene's `animation` says how many frames a second and which frames it runs from and to.
 */
import { posedCharacters, type Pose as BodyPose } from './scene-character';
import type { SceneDoc, SceneObject, Vec3 } from './scene-format';

export interface Key { frame: number; at: Vec3; turn: Vec3; scale: Vec3; ease?: 'linear' }
export interface Animation { fps: number; start: number; end: number }
export interface Pose { at: Vec3; turn: Vec3; scale: Vec3 }

export const DEFAULT_ANIMATION: Animation = { fps: 24, start: 1, end: 120 };
export const FPS_CHOICES = [24, 25, 30, 60] as const;
export const MAX_FRAME = 100_000;
export const MAX_KEYS = 1000;

const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const vec = (v: unknown, d: Vec3): Vec3 => (Array.isArray(v) && v.length === 3 ? [num(v[0], d[0], -1e6, 1e6), num(v[1], d[1], -1e6, 1e6), num(v[2], d[2], -1e6, 1e6)] : [...d]);

/** The scene's frames as the file has them, with Blender's start (24 a second, frames 1 to 120) for what is missing. */
export function readAnimation(v: unknown): Animation | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  const fps = Math.round(num(r.fps, 24, 1, 120));
  const start = Math.round(num(r.start, 1, 0, MAX_FRAME));
  const end = Math.round(num(r.end, Math.max(start, 120), start, MAX_FRAME));
  return { fps, start, end };
}

/** An object's keys as the file has them: whole frames, in order, one per frame, the last written winning. */
export function readKeys(v: unknown, o: Pick<SceneObject, 'at' | 'turn' | 'scale'>): Key[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const byFrame = new Map<number, Key>();
  for (const k of v.slice(0, MAX_KEYS)) {
    if (!k || typeof k !== 'object') continue;
    const r = k as Record<string, unknown>;
    if (typeof r.frame !== 'number' || !Number.isFinite(r.frame)) continue;
    const frame = Math.round(num(r.frame, 1, -MAX_FRAME, MAX_FRAME));
    byFrame.set(frame, { frame, at: vec(r.at, o.at), turn: vec(r.turn, o.turn), scale: vec(r.scale, o.scale), ...(r.ease === 'linear' ? { ease: 'linear' as const } : {}) });
  }
  const keys = [...byFrame.values()].sort((a, b) => a.frame - b.frame);
  return keys.length ? keys : undefined;
}

const channels = (k: Pose): number[] => [...k.at, ...k.turn, ...k.scale];
const fromChannels = (c: number[]): Pose => ({ at: [c[0]!, c[1]!, c[2]!], turn: [c[3]!, c[4]!, c[5]!], scale: [c[6]!, c[7]!, c[8]!] });

/** How steep each number runs through key `i`: flat at the ends and where it turns back, else Catmull-Rom's slope. */
function slope(keys: readonly Key[], values: readonly number[][], i: number, c: number): number {
  if (i <= 0 || i >= keys.length - 1) return 0;
  const a = values[i - 1]![c]!, b = values[i]![c]!, n = values[i + 1]![c]!;
  if ((b - a) * (n - b) <= 0) return 0;
  return (n - a) / (keys[i + 1]!.frame - keys[i - 1]!.frame);
}

/** Place, turn and scale at `frame` (any number, between frames too). */
export function poseAt(keys: readonly Key[], frame: number): Pose {
  const first = keys[0]!, last = keys[keys.length - 1]!;
  if (frame <= first.frame) return fromChannels(channels(first));
  if (frame >= last.frame) return fromChannels(channels(last));
  let i = 0;
  while (keys[i + 1]!.frame <= frame) i++;
  const k0 = keys[i]!, k1 = keys[i + 1]!;
  const h = k1.frame - k0.frame, t = (frame - k0.frame) / h;
  const values = keys.map(channels);
  const v0 = values[i]!, v1 = values[i + 1]!;
  if (k0.ease === 'linear') return fromChannels(v0.map((a, c) => a + (v1[c]! - a) * t));
  const t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  return fromChannels(v0.map((a, c) => h00 * a + h10 * h * slope(keys, values, i, c) + h01 * v1[c]! + h11 * h * slope(keys, values, i + 1, c)));
}

/** The object where it is at `frame`: its keys worked out, or as it is when it has none. */
export function posed<T extends SceneObject>(o: T, frame: number): T {
  if (!o.keys?.length) return o;
  const p = poseAt(o.keys, frame);
  return { ...o, at: p.at, turn: p.turn, scale: p.scale };
}

/**
 * Every object where it is at `frame`, and every character as it holds itself there. `built` leaves the characters
 * standing as they were made (while their shapes are changed); `held` shows one in a pose being tried.
 */
export function posedScene(doc: SceneDoc, frame: number, built = false, held: { name: string; pose: BodyPose } | null = null): SceneDoc {
  // A character's things go with its bones, not by keys of their own.
  const bones = new Set((doc.characters ?? []).map((c) => c.name)), alone = (o: SceneObject) => !(o.group && bones.has(o.group));
  const keyed = doc.objects.some((o) => o.keys?.length && alone(o)) ? { ...doc, objects: doc.objects.map((o) => (alone(o) ? posed(o, frame) : o)) } : doc;
  return built || !bones.size ? keyed : posedCharacters(keyed, frame, doc.animation ?? DEFAULT_ANIMATION, held);
}

/** The keys with one at `frame` holding `pose` (replacing one there, keeping its ease). */
export function setKey(keys: readonly Key[], frame: number, pose: Pose): Key[] {
  const f = Math.round(frame);
  const had = keys.find((k) => k.frame === f);
  const key: Key = { frame: f, at: [...pose.at], turn: [...pose.turn], scale: [...pose.scale], ...(had?.ease ? { ease: had.ease } : {}) };
  return [...keys.filter((k) => k.frame !== f), key].sort((a, b) => a.frame - b.frame);
}

const same = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-9);
/** Whether the object has been moved, turned or scaled away from `pose`. */
export function movedFrom(o: Pose, pose: Pose): boolean {
  return !same(o.at, pose.at) || !same(o.turn, pose.turn) || !same(o.scale, pose.scale);
}

/** The next key after `frame` (or before it, going back) among these objects' keys, or null. */
export function nextKey(objects: readonly SceneObject[], frame: number, back = false): number | null {
  let best: number | null = null;
  for (const o of objects) for (const k of o.keys ?? []) {
    if (back ? k.frame < frame && (best === null || k.frame > best) : k.frame > frame && (best === null || k.frame < best)) best = k.frame;
  }
  return best;
}

/** The frames that have keys among these objects, each once, in order. */
export function keyFrames(objects: readonly SceneObject[]): number[] {
  return [...new Set(objects.flatMap((o) => (o.keys ?? []).map((k) => k.frame)))].sort((a, b) => a - b);
}

/** The frame after `frame` when playing: one on, back to the start after the end. */
export function playOn(anim: Animation, frame: number, frames = 1): number {
  const span = anim.end - anim.start + 1;
  const next = frame + frames;
  if (next > anim.end || next < anim.start) return anim.start + ((((next - anim.start) % span) + span) % span);
  return next;
}
