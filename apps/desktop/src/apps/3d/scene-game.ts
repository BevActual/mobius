/**
 * A scene for a game (Play, or any engine that reads glTF): each move a character has is an animation by its name that
 * can be played round and round, done on the spot so that the game moves the character, and each shape can bring a
 * lighter copy for far away (scene-lighter.ts). scene-gltf.ts writes them.
 */
import { bodyOf, clipLong, clipPose, doing, goes, infoOf, mixPose, MOVES, paceFor, type Character, type MoveName, type Pose } from './scene-character';
import type { Vec3 } from './scene-format';
import { moveLibrary } from './scene-moves';

export interface ForGame {
  /** Which moves its people bring: standing, walking, running and jumping with what they do in the scene when missing. */
  moves?: 'all' | readonly MoveName[];
  /** Walks and runs take the character along, for an engine that reads the way from the file. Left out, the game does that. */
  travel?: boolean;
  /** How much of each shape's triangles a lighter copy keeps, such as 0.1. No copies when missing. */
  lighter?: number;
}
/** One move by itself: when it is looked at, and how the character is then. */
export interface GameMove {
  name: string;
  /** Its end is its beginning again. */
  loop: boolean;
  /** How fast a game should move it so that its feet don't slide, in metres a second. */
  pace?: number;
  seconds: number[];
  at: (t: number) => { pose: Pose; at: Vec3 };
}

const ALWAYS: readonly MoveName[] = ['stand', 'walk', 'run', 'jump'];
const FPS = 30;
/** Moves in parts, as a game plays them: it decides how long someone is in the air, or sits. */
const PARTS: Partial<Record<MoveName, readonly { name: string; clip: string }[]>> = {
  jump: [{ name: 'jump', clip: 'Jump_Start' }, { name: 'air', clip: 'Jump_Loop' }, { name: 'land', clip: 'Jump_Land' }],
  sit: [{ name: 'sit down', clip: 'Sitting_Enter' }, { name: 'sit', clip: 'Sitting_Idle_Loop' }],
};
/** What other apps call it, where that isn't our name for it. */
const nameOf = (move: MoveName) => (move === 'stand' ? 'idle' : move);
/** Once round for the moves worked out here. */
const ROUND: Partial<Record<MoveName, number>> = { stand: 3.6, walk: 1.05, run: 0.66, wave: 2, point: 2, look: 3, dance: 4 };
/** How long before its end a move that doesn't come round by itself goes over into its beginning. */
const OVER = 0.3;

export function gameMoves(c: Character, game: ForGame): GameMove[] {
  const b = bodyOf(c.joints), lib = moveLibrary(), wanted = game.moves === 'all' ? MOVES : game.moves ?? MOVES.filter((m) => ALWAYS.includes(m) || c.moves.some((has) => has.move === m));
  return wanted.flatMap((move): GameMove[] => {
    const info = infoOf(move), pace = goes(move) ? paceFor(move) * b.leg : 0;
    const made = (name: string, long: number, loop: boolean, poseAt: (t: number) => Pose): GameMove => {
      const n = Math.max(1, Math.round(long * FPS));
      return {
        name, loop, ...(pace ? { pace: Math.round(pace * 1000) / 1000 } : {}), seconds: Array.from({ length: n + 1 }, (_, i) => (i / n) * long),
        at: (t) => ({ pose: poseAt(t), at: pace && game.travel ? b.forward.map((v) => v * pace * t) as Vec3 : [0, 0, 0] }),
      };
    };
    const parts = lib ? PARTS[move] : undefined;
    if (lib && parts) return parts.map((p) => made(p.name, clipLong(lib, p.clip), p.clip.endsWith('_Loop'), (t) => clipPose(b, lib, p.clip, t)));
    const clips = lib ? info.clip : undefined, loops = clips ? !!info.round : !!ROUND[move], does = (t: number) => doing(b, move, t);
    if (lib && clips) return [made(nameOf(move), clips.reduce((n, k) => n + clipLong(lib, k), 0), loops, does)];
    const long = ROUND[move] ?? info.long;
    return [made(nameOf(move), long, loops, loops ? (t) => mixPose(does(t), does(t - long), (t - long) / OVER + 1, b) : does)];
  });
}
