/** Lab: what the window asks of a small model on this computer (crates/mobius-lab). Layers, heads, rows and columns count from 1. */
import type { MobiusBridge } from '../ipc';

export interface LabModel { name: string; /** In bytes. */ size: number; state: 'missing' | 'getting' | 'ready'; done?: number; /** Why it did not come. */ message?: string }

export type LabChange =
  /** What a layer holds for a word (counted from 0), moved toward what it holds for another: 0 not at all, 1 all the way. */
  | { kind: 'nudge'; layer: number; word: number; toward: string; by: number }
  | { kind: 'headOff'; layer: number; head: number }
  | { kind: 'number'; layer: number; head: number; row: number; column: number; to: number };

export type LabQuestion =
  | { ask: 'about' }
  /** What it would say next after each layer: at the last piece of the sentence, or at every one (`whole`). */
  | { ask: 'see'; text: string; changes: LabChange[]; whole?: boolean }
  /** How likely its answer is without each layer. */
  | { ask: 'matter'; text: string; changes: LabChange[] }
  | { ask: 'heads'; text: string; changes: LabChange[]; layer: number }
  | { ask: 'numbers'; layer: number; head: number; row: number; rows: number; column: number; columns: number };

/** A word and how likely it is, 0 to 1. */
export type LabWord = [word: string, chance: number];
interface LabAnswers {
  about: { layers: number; heads: number; words: number; numbers: number; rows: number; columns: number };
  see: { pieces: { text: string; word: number }[]; next: LabWord[]; /** Without the changes. */ before: LabWord[]; layers: LabWord[][] };
  matter: { word: string; chance: number; without: number[] };
  /** For each head, for each piece, how much it looks at each piece. */
  heads: { heads: number[][][] };
  numbers: { values: number[][] };
}
export type LabAnswer<K extends LabQuestion['ask']> = { ok: true } & LabAnswers[K];

export interface LabBridge {
  /** The Lab app: pages kept like notes, as JSON in `lab/<folder>/<page>.json` (a sentence and what is changed in the model), and the engine that reads a small model on this computer. Only the desktop shell has it. */
  lab?: NonNullable<MobiusBridge['notes']> & {
    model(): Promise<LabModel>;
    /** Fetches the model from Hugging Face. How far it is comes with `model()`, which `onModel` says to ask again. */
    getModel(): Promise<{ ok: true } | { ok: false; message: string }>;
    stopGetting(): Promise<{ ok: true } | { ok: false; message: string }>;
    removeModel(): Promise<{ ok: true } | { ok: false; message: string }>;
    onModel(listener: () => void): () => void;
    ask<Q extends LabQuestion>(question: Q): Promise<LabAnswer<Q['ask']> | { ok: false; message: string }>;
  };
}
