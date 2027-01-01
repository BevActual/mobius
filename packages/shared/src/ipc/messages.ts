/** Messages and calls. */
import type { NotesFailure } from './notes';

/** An email address or a phone number, with its kind (`work`, `home`, `cell`) when the card gives one. */
/** Messages (Apps lead; accounts by the Builder): chat on Slack, Discord and Telegram through their official APIs. */
export type ChatService = 'slack' | 'matrix' | 'teams' | 'telegram' | 'discord' | 'phone';
export interface ChatAccount { id: string; service: ChatService; name: string; status: 'ready' | 'signed-out' | 'error'; message?: string }
/**
 * Where an emoji verification with another of the person's Matrix devices is. `waiting`: for the other device to
 * accept. `compare`: both show `emoji`. `confirmed`: this side said they match. `finishing`: the person's secrets are on
 * their way. `done`: `verified`, with `keys` restored from the backup. `cancelled`: with `reason`.
 */
export interface MatrixVerification {
  state: 'idle' | 'waiting' | 'starting' | 'compare' | 'confirmed' | 'finishing' | 'done' | 'cancelled';
  emoji?: { symbol: string; name: string }[];
  verified?: boolean;
  keys?: number;
  reason?: string;
}

export interface ChatChannel { id: string; account: string; name: string; kind: 'channel' | 'direct' | 'group'; unread: number; mentions: number; /** When the last message came, in ms. */ last?: number; /** Its newest words on one line and who wrote them, when the service sends them with its list. */ said?: { by?: string; me?: boolean; text: string }; /** Matrix: end-to-end encrypted, so it can't be read until this device is verified. */ encrypted?: boolean; /** Matrix: the network a bridge carries it from, such as WhatsApp. */ bridge?: string; /** A phone line: who is called from there (`number` as people write it), or, when `quiet`, calls nobody has to look at. */ phone?: { number: string; quiet: boolean } }
/** A picture, video, sound or file in a message (Matrix): `url` an `mxc://` address, `enc` its key in an encrypted room. */
export interface ChatFile { name: string; kind: 'picture' | 'file' | 'video' | 'audio'; url: string; mime?: string; size?: number; enc?: Record<string, unknown> }
/** Someone in the team with a chat account (team chat): their team account, Matrix id and name. */
export interface MessagesTeamPerson { account: string; user: string; name: string }
/** A pass to join a team call on the team's LiveKit server: its address, a token good for ten minutes, and the call's name there. */
/** One person's end-to-end key for a team call: their LiveKit identity, Matrix id, the key (base64) and when it was sent (ms). */
export interface MessagesCallKey { identity: string; user: string; key: string; at: number }
export interface MessagesCallPass { url: string; token: string; call: string }
export interface ChatMessage { /** What it carries, when it is a picture or file. */ file?: ChatFile; id: string; channel: string; author: { id: string; name: string; me?: boolean }; text: string; /** When it was sent, in ms. */ at: number; /** The message this one answers, in a thread. */ thread?: string; replies?: number; /** Who has replied in its thread, when the service says. */ repliers?: { id?: string; name: string }[]; /** When its thread was last replied to, in ms. */ lastReply?: number; reactions?: { emoji: string; count: number; mine?: boolean }[]; edited?: boolean; /** Mobius's answer to someone's "@Mobius" (drawn with Mobius's dashed edge): its turn on the asker's computer, and how many changed files wait for them to keep or discard. */ mobius?: { conversation: string; changed: number }; /** A call Mobius answered for the person: what it was about, and what was said. */ call?: ChatCall }
/** `spam` was ended by Mobius, and in `silent` nobody spoke. `said` starts with Mobius's greeting. */
export interface ChatCall { seconds: number; kind: 'message' | 'spam' | 'silent'; title: string; line?: string; said: { text: string; mobius?: boolean }[] }
/** A call with a message in it that the person hasn't seen, for Needs you. */
export interface CallWaiting { account: string; channel: string; id: string; name: string; title: string; line: string; at: number }
export interface ChatChanged { account: string; channel?: string | null }
export type ChatSignIn = { ok: true; account: { id: string; service: ChatService; name: string } } | { ok: false; message: string };

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface MessagesBridge {
  /** The Messages app. Only the person sends: Mobius drafts, and never calls `send`. Only the Tauri shell has it. */
  messages?: {
    accounts(): Promise<ChatAccount[] | NotesFailure>;
    channels(account: string): Promise<ChatChannel[] | NotesFailure>;
    /** Newest last; `before` pages back, `thread` reads one thread's replies. */
    history(account: string, channel: string, options?: { before?: string; thread?: string; limit?: number }): Promise<ChatMessage[] | NotesFailure>;
    send(account: string, channel: string, text: string, thread?: string): Promise<ChatMessage | NotesFailure>;
    /** Sends a file the person chose (`data` base64; Matrix rooms only for now). Only from the person's own Send. */
    sendFile?(account: string, channel: string, file: { name: string; mime: string; data: string; thread?: string }): Promise<ChatMessage | NotesFailure>;
    /** An attachment's bytes (base64), decrypted when it came from an encrypted room. */
    file?(account: string, file: ChatFile): Promise<{ data: string } | NotesFailure>;
    /** Saves an attachment where the Browser's downloads go. `id` opens it or shows it in its folder (`downloads`); a
     * `risky` one, a program, is only ever shown. */
    saveFile?(account: string, file: ChatFile): Promise<{ ok: true; id: string; name: string; folder: string; risky: boolean } | NotesFailure>;
    markRead(account: string, channel: string, upTo: string): Promise<void>;
    /** Slack: unread from this message on. */
    markUnread?(account: string, channel: string, message: string): Promise<{ ok: true } | NotesFailure>;
    /** "@Mobius" in a Matrix conversation, from the person's own Send after their message went (`about` = that message's
     * id; `thread` when asked in a thread). Mobius reads that conversation as this person can, answers in its thread when
     * the turn ends, and its changes wait for this person in Mobius. Answers the turn's conversation. */
    askMobius?(account: string, channel: string, ask: { ask: string; about?: string; thread?: string }): Promise<{ conversation: string } | NotesFailure>;
    /** Team chat: everyone in the team with a chat account, by name (only for the team's own chat account). */
    teamPeople?(account: string): Promise<{ people: MessagesTeamPerson[]; /** This person's own Matrix id. */ me?: string } | NotesFailure>;
    /** Team chat: a new channel in the team's space, encrypted and open to anyone in the team. */
    makeChannel?(account: string, name: string, topic: string): Promise<{ room: string } | NotesFailure>;
    /** Team chat: a direct conversation with someone in the team (`user` from teamPeople), or the one there is. */
    startDirect?(account: string, user: string): Promise<{ room: string } | NotesFailure>;
    /** Team calls: a LiveKit pass for the call in a room (`url`, `token`), and the room told this computer is in it. */
    callJoin?(account: string, room: string): Promise<MessagesCallPass | NotesFailure>;
    /** Team calls: tells the room this computer left its call. */
    callLeave?(account: string, room: string): Promise<{ ok: true } | NotesFailure>;
    /** Team calls: who is in a room's call now (Matrix ids). */
    callPeople?(account: string, room: string): Promise<{ people: string[] } | NotesFailure>;
    /** Team calls: sends this computer's end-to-end key for a call (base64) into the room's encrypted chat. */
    callKey?(account: string, room: string, call: string, key: string): Promise<{ ok: true } | NotesFailure>;
    /** Team calls: everyone's newest key for a call, by their call identity (team account). */
    callKeys?(account: string, room: string, call: string): Promise<{ keys: MessagesCallKey[] } | NotesFailure>;
    /** A link to one message (Slack, Matrix). */
    permalink?(account: string, channel: string, message: string): Promise<{ url: string } | NotesFailure>;
    /** Changes the words of one of the person's own messages (Slack, Matrix). */
    edit?(account: string, channel: string, message: string, text: string): Promise<{ ok: true } | NotesFailure>;
    /** Deletes one of the person's own messages for everyone (Slack, Matrix). */
    deleteMessage?(account: string, channel: string, message: string): Promise<{ ok: true } | NotesFailure>;
    /** The person's own reaction, added (`on`) or taken back. Slack only, once its app asks for reactions:write. */
    react?(account: string, channel: string, message: string, emoji: string, on: boolean): Promise<{ ok: true } | NotesFailure>;
    onChanged(listener: (change: ChatChanged) => void): () => void;
    /** Forgets the account and its sign-in; its messages stay on the service. */
    removeAccount?(id: string): Promise<{ ok: true } | NotesFailure>;
    /** Slack: whether this build can sign in, and a sign-in page still open. */
    slackStatus?(): Promise<{ setUp: boolean; pending: string | null; hint: string | null } | NotesFailure>;
    /** Starts signing in to Slack (again, for a workspace already here) and answers the page to open; how it ends comes to `onSignIn`. */
    slackSignIn?(): Promise<{ url: string } | NotesFailure>;
    slackCancel?(): Promise<{ ok: true } | NotesFailure>;
    /** Microsoft Teams chats: whether this build can sign in, and a sign-in page still open. */
    teamsStatus?(): Promise<{ setUp: boolean; pending: string | null; hint: string | null } | NotesFailure>;
    /** Starts the Microsoft sign-in for Teams chats and answers the page to open; how it ends comes to `onSignIn`. */
    teamsSignIn?(): Promise<{ url: string } | NotesFailure>;
    teamsCancel?(): Promise<{ ok: true } | NotesFailure>;
    /** Telegram: whether this build can sign in, and whether a sign-in is waiting for its code or password. */
    telegramStatus?(): Promise<{ setUp: boolean; pending: boolean; hint: string | null } | NotesFailure>;
    /** One step of signing in to Telegram: the phone number, then the code, then the two-step password if asked. */
    telegramSignIn?(step: 'phone' | 'code' | 'password', value: string): Promise<{ next: 'code' } | { next: 'password'; hint: string | null } | { id: string; service: 'telegram'; name: string } | NotesFailure>;
    telegramCancel?(): Promise<{ ok: true } | NotesFailure>;
    /** A phone line, signed in to with what the phone service gave the person. `name` is what Mobius calls them on the phone. The password is kept in this computer's secret store and never sent: the service gets proof of it. */
    phoneConnect?(line: { server: string; user: string; password: string; name: string }): Promise<{ id: string; service: ChatService; name: string } | NotesFailure>;
    callsWaiting?(): Promise<CallWaiting[] | NotesFailure>;
    onSignIn?(listener: (done: ChatSignIn) => void): () => void;
    /** Matrix: how the server for a Matrix ID or server name lets the person sign in. */
    matrixMethods?(server: string): Promise<{ homeserver: string; password: boolean; browser: boolean } | NotesFailure>;
    /** Matrix: sign in with a username and password, which go only to the server and are not kept. */
    matrixSignIn?(server: string, user: string, password: string): Promise<{ id: string; service: ChatService; name: string } | NotesFailure>;
    /** Matrix: start signing in on the server's own page and answer the page to open; how it ends comes to `onSignIn`. */
    matrixBrowserSignIn?(server: string): Promise<{ url: string } | NotesFailure>;
    matrixCancel?(): Promise<{ ok: true } | NotesFailure>;
    /** Matrix: whether this device can read the account's encrypted rooms (it is verified). */
    matrixDevice?(account: string): Promise<{ verified: boolean } | NotesFailure>;
    /** Matrix: verify this device with the account's recovery key (or passphrase) and restore its key backup. */
    matrixRecover?(account: string, recoveryKey: string): Promise<{ verified: boolean; keys: number } | NotesFailure>;
    /** Emoji verification with another of the person's devices: start it, check on it, say whether the emoji match, or cancel. */
    matrixVerify?(account: string, step: 'start' | 'check' | 'match' | 'differ' | 'cancel'): Promise<MatrixVerification | NotesFailure>;
  };
}
