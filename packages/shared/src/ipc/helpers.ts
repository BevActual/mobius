/** The small helpers that run on this computer: email sorted as it arrives, and finding by meaning (docs/design/small-helpers.md). */
import type { MailGroup } from './mail';

/** A small model a helper needs: whether it is here, its size and how much has come, in bytes, and why the last try ended. */
export interface HelperModel { state: 'missing' | 'getting' | 'ready'; size: number; done?: number; message?: string }
/** One kind of finding: whether it is on ('' before the person was asked), how many are read so far, and why reading stopped. */
export interface Finding { on: '' | 'on' | 'off'; done: number; of: number; problem: string | null }
/** What is close in meaning: documents with the line that fits best, and photos, each by its path in the workspace. */
export interface CloseInMeaning { documents: { path: string; title: string; line: number; text: string }[]; photos: { path: string; title: string }[] }
export interface HelpersState {
  /** The model that reads what words mean, for sorting email and finding documents. */
  words: HelperModel;
  /** The model that reads what is in a photo. */
  photos: HelperModel;
  find: { documents: Finding; photos: Finding };
  mail: { /** '' before the person was asked. */ on: '' | 'on' | 'off'; /** Whether it learns from what the person moves. */ learns: '' | 'on' | 'off'; /** How many moves it has learned from. */ learned: number; /** Why the emails it is unsure of are not being read. */ problem: string | null };
}
type Done = { ok: boolean; message?: string };

export interface HelpersBridge {
  helpers?: {
    state(): Promise<HelpersState | null>;
    /** Turns one on or off. Turned on, what it needs is fetched first. */
    turn(which: 'mail' | 'learn' | 'documents' | 'photos', on: boolean): Promise<Done>;
    find(asked: string): Promise<CloseInMeaning | { ok: false; message: string }>;
    /** The person puts an email somewhere else. */
    place(id: string, group: MailGroup): Promise<Done>;
    /** Forgets all that was learned. */
    forget(): Promise<Done>;
    onChange(listener: () => void): () => void;
  };
}
