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

/** The apps a phone has pages for. */
export type PhoneApp = 'mail' | 'calendar' | 'tasks' | 'notes';
/** What a phone looks at: a page of one of the apps, or the Desk (of a space, by its id). Looking changes nothing, so the
 *  phone keeps what it last saw of each and shows that while the computer is off. */
export type PhoneLook =
  | { at: 'desk'; space?: string }
  | { at: 'mail'; label?: 'transactions' | 'updates' }
  | { at: 'email'; id: string }
  | { at: 'people'; query: string }
  /** Seven days from `from` (YYYY-MM-DD). */
  | { at: 'calendar'; from: string }
  /** `today`, `scheduled`, `all`, or `list:` and a list's name. */
  | { at: 'tasks'; view: string }
  | { at: 'notes' }
  | { at: 'note'; path: string }
  /** A small copy of a note's picture. */
  | { at: 'picture'; path: string; ref: string }
  /** In every app here, or in one of them. */
  | { at: 'find'; query: string; app?: PhoneApp };

/** Something on the Desk to go on with, or found. */
export interface PhoneThing { app: string; /** A thread, an email's id, a note's path, a list's name. */ id: string; title: string; text: string; at?: number }
export interface PhoneDesk {
  /** What needs the person. `mail:` keys are emails that need an answer. */
  items: PhoneItem[];
  today: { app: 'calendar' | 'tasks'; title: string; /** `YYYY-MM-DDTHH:MM`; null for all day, or a task with no time. */ start: string | null; end?: string; late?: boolean }[];
  carry: PhoneThing[];
  chats: { conversation: string; title: string; at: number }[];
  spaces: { id: string; name: string }[];
}
export interface PhoneMailRow { id: string; from: string; email: string; subject: string; preview: string; at: number; unread: boolean; count: number; /** A reply is written and not sent. */ ready?: 'you' | 'mobius' }
export interface PhoneMail { accounts: number; asks: PhoneMailRow[]; other: PhoneMailRow[]; rest: { label: 'transactions' | 'updates'; count: number }[] }
export interface PhoneEmail {
  id: string; from: string; email: string; to: string; subject: string; at: number; text: string; archived: boolean;
  files: { name: string; size: number }[];
  earlier: { id: string; from: string; at: number; preview: string }[];
  /** The reply written and not sent: `body` without the signature and what it quotes, which stay with it. */
  reply?: { draft: string; by: 'you' | 'mobius'; to: string; body: string; files: string[] };
}
export interface PhoneEvent { id: string; calendar: string; title: string; place: string; start: string; end: string; color: string; /** Minutes from midnight, and its column where some overlap. */ top: number; height: number; column: number; columns: number }
export interface PhoneCalendar { days: { day: string; allDay: { title: string; color: string }[]; events: PhoneEvent[] }[]; calendars: number }
export interface PhoneTask { list: string; line: number; text: string; note: string; late: boolean; done: boolean; color: string }
export type PhoneTaskRow = { task: PhoneTask } | { event: { title: string; start: string } };
export interface PhoneTasks { name: string; left: number; groups: { title: string; rows: PhoneTaskRow[] }[]; lists: string[] }
export interface PhoneNoteLine { kind: 'text' | 'head' | 'bullet' | 'number' | 'tick' | 'quote' | 'code'; text: string; mark?: string; in?: number; done?: boolean; at?: number }
export interface PhoneNoteCard { path: string; title: string; lines: PhoneNoteLine[]; more: number; picture: string | null; /** Words Mobius heard are in it. */ recorded?: boolean; locked: boolean; at: number }
export interface PhoneNote { path: string; title: string; content: string; modified: number; locked: boolean }

/** What a phone does in the apps. Each says which thing it is about in words too, so one changed since is left alone. */
export type PhoneAct =
  /** Send a reply: Mobius's or the person's own begun one (`draft`), or a new one. */
  | { act: 'reply'; id: string; body: string; draft?: string }
  | { act: 'write'; to: string; subject: string; body: string }
  | { act: 'drop'; draft: string }
  | { act: 'archive'; id: string; on: boolean }
  | { act: 'seen'; id: string }
  | { act: 'event'; text: string; day: string }
  | { act: 'unevent'; calendar: string; id: string }
  | { act: 'task'; text: string; view: string }
  | { act: 'tick'; list: string; line: number; text: string; done: boolean }
  | { act: 'notetick'; path: string; at: number; text: string; done: boolean }
  /** `base`: when the note had been changed as the phone read it. */
  | { act: 'notesave'; path: string; content: string; base: number };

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
  /** `about`: what the phone had open, for Mobius to read when the words are about it. */
  | { kind: 'ask'; once: string; text: string; conversation?: string; about?: { app: PhoneApp; id?: string } }
  | { kind: 'capture'; once: string; what: 'photo' | 'voice'; mime: string; at: number; /** A photo that makes a note, in place of one in Files Mobius is asked about. */ into?: 'notes' }
  | { kind: 'do'; once: string; act: 'keep' | 'send' | 'discard'; key: string; body?: string }
  | { kind: 'do'; once: string; act: 'allow' | 'deny'; conversation: string; requestId: number }
  | { kind: 'do'; once: string; act: 'answer'; conversation: string; callId: string; text: string }
  | { kind: 'do'; once: string; act: 'note'; text: string }
  | ({ kind: 'look' } & PhoneLook)
  | ({ kind: 'do'; once: string } & PhoneAct);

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
