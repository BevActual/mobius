/** Mobius Foresight (docs/design/foresight.md): its questions to a model, with the limits held in the host. */
import type { MailContent } from './mail';
import type { NotesFailure } from './notes';

/** `look`: a small question about one thing (the looking model). `write`: getting one thing ready (the writing model). */
export interface ForesightAsk { step: 'look' | 'write'; system: string; items: { id: string; prompt: string }[]; /** The JSON schema every answer follows. */ schema: Record<string, unknown> }
/** Why nothing was asked: turned off, the month's dollars or the day's calls reached, or its model can't be reached. */
export type ForesightStopped = 'off' | 'month' | 'day' | 'model';
export type ForesightAnswers =
  | { ok: true; answers: { id: string; text?: string; error?: string }[] }
  | { ok: false; error: string; why?: ForesightStopped };
/** What its calls came to, in dollars, this month and today. `guessed`: some models' prices are not known, and are counted dear. */
export interface ForesightSpent { usd: number; todayUsd: number; guessed: boolean }

/** What a model costs in dollars for a million tokens in and out: 0 on this computer. A plan has no price of its own. */
export interface ForesightPrice { input: number; output: number }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface ForesightBridge {
  foresight?: {
    ask(request: ForesightAsk): Promise<ForesightAnswers>;
    spent(): Promise<ForesightSpent>;
    /** What each `gateway|model` costs; null when it is not known. */
    prices(models: string[]): Promise<Record<string, ForesightPrice | null>>;
    /** An email read without marking it read. */
    mail(id: string): Promise<MailContent | NotesFailure>;
  };
}
