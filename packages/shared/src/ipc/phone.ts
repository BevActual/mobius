/** Mobius on a phone (docs/design/phone.md): the phones connected, and what one asks the window. */

export interface PhoneDevice { id: string; name: string; /** When it was connected, in ms. */ added: number }
/** What a new phone scans: this computer's public key, the relay it is reached through, and a word that works once. */
export interface PhoneInvite { computer: string; relay: string; code: string; minutes: number }
export interface PhoneFailure { ok: false; message: string }

/** A thing on the phone's first screen. `ready:` keys are Foresight's; `chat:` keys are conversations waiting on an answer. */
export interface PhoneItem { key: string; app: string; title: string; text: string }
/** A conversation, as a phone shows it. */
export interface PhoneChat {
  conversation: string;
  title: string;
  state: 'working' | 'needs_you' | 'done' | 'failed';
  messages: { from: 'you' | 'mobius'; text: string }[];
  /** What it wants to do, in words, with what it would write or run, and anything the person should know first. */
  approval?: { requestId: number; words: string; detail: string; notes: string[] };
  question?: { callId: string; text: string; choices: string[] };
}
/** Something Foresight has ready, opened. `sends`: it can be sent from the phone. */
export interface PhoneReady { key: string; app: string; title: string; why: string; to: string; subject: string; body: string; from: string; says: string; sends: boolean }

/**
 * All a phone may ask. `once` is the phone's own word for this one ask: asked again with the same word (its answer was
 * lost on the way), it is answered again and not done twice.
 */
export type PhoneAsk =
  | { kind: 'waiting' }
  | { kind: 'open'; key: string }
  | { kind: 'chat'; conversation: string }
  /** Answered by the host: whether this phone is told when something waits, and the key its page needs to ask for an address. */
  | { kind: 'notify'; endpoint?: string | null }
  | { kind: 'ask'; once: string; text: string; conversation?: string }
  | { kind: 'capture'; once: string; what: 'photo' | 'voice'; mime: string; at: number }
  | { kind: 'do'; once: string; act: 'keep' | 'send' | 'discard'; key: string; body?: string }
  | { kind: 'do'; once: string; act: 'allow' | 'deny'; conversation: string; requestId: number }
  | { kind: 'do'; once: string; act: 'answer'; conversation: string; callId: string; text: string }
  | { kind: 'do'; once: string; act: 'note'; text: string };

export interface PhoneAsked { id: number; phone: string; ask: unknown }
export type PhoneAnswered = { ok: unknown } | { error: string };

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface PhoneBridge {
  /** Only the Tauri shell has it. */
  phone?: {
    phones(): Promise<PhoneDevice[] | PhoneFailure>;
    /** A code for one new phone. Opens the link, which reaches the relay. */
    invite(): Promise<PhoneInvite | PhoneFailure>;
    cancelInvite(): Promise<{ ok: true }>;
    remove(id: string): Promise<{ ok: boolean } | PhoneFailure>;
    /** The photo or recording that came with a question, as base64. */
    body(id: number): Promise<string | null>;
    answer(id: number, answer: PhoneAnswered): Promise<{ ok: boolean }>;
    /** Something new waits: tells the phones that asked, without saying what. */
    tell(): Promise<{ ok: true }>;
    onAsked(listener: (asked: PhoneAsked) => void): () => void;
  };
}
