/** Mail. */
import type { NotesFailure } from './notes';

/** Someone in an email's From, To or Cc. */
export interface MailPerson { name: string; email: string }
/** A message in the Mail app's list. `box` is inbox or sent; `category` is sorted on this computer. */
export interface MailMessage { /** Not kept on this computer: found on its server (`older`), read from there, and only read. */ older?: true; id: string; account: string; box: 'inbox' | 'sent'; uid: number; from: MailPerson; to: MailPerson[]; cc: MailPerson[]; subject: string; dateMs: number; seen: boolean; flagged: boolean; preview: string; category: MailCategory; attachments: string[]; /** It needs a reply: a kept Get to zero plan said so, or it was sorted so. */ needsReply?: boolean; /** Where it stands, with email sorted as it arrives. */ sorted?: MailPlace; /** A model is reading it now, to say where it belongs. */ reading?: true; laterMs?: number | null; archived?: boolean; /** Deleted: in Trash. */ trashed?: boolean; /** Its Message-ID and the ones it replies to (References, In-Reply-To), for its conversation. */ messageId?: string; references?: string[] }
/** Where a sorted email stands: `reply` needs an answer, `later` is good to know, `archive` holds nothing to do. */
export type MailGroup = 'reply' | 'later' | 'archive';
export interface MailPlace { group: MailGroup; /** Who put it there: the small sorter on this computer, the model that sorts mail, or the person. */ by: 'here' | 'model' | 'you'; /** What the model said has to be done. */ why?: string }
export type MailCategory = 'primary' | 'transactions' | 'updates';
/** A Mail rule: when new mail matches every part of `when` given (case does not matter), `then` is done to it. Rules file and mark mail; they never send or delete for good. */
/** An away reply, kept and sent by the account's own mail server (ManageSieve): Mobius sends nothing. Days are YYYY-MM-DD. */
export interface MailAway { on: boolean; subject: string; body: string; start: string | null; end: string | null; /** Each sender is answered at most once in this many days. */ days: number }
/** What an account's server can do about an away reply: `why` says why not, or where to set it instead. */
export interface MailAwayState { available: boolean; why: string | null; /** First and last days can be set. */ dates: boolean; away: MailAway }
export interface MailRule { id: string; name: string; on: boolean; when: { from?: string; to?: string; subject?: string; words?: string; /** Only mail from a mailing list. */ list?: boolean }; then: { category?: MailCategory; read?: boolean; flag?: boolean; archive?: boolean; /** To Trash. */ trash?: boolean } }
/** A whole message: its text, and its HTML (shown sandboxed, without loading anything from the web). */
export interface MailContent { /** As on `MailMessage`. */ older?: true; id: string; from: MailPerson; to: MailPerson[]; cc: MailPerson[]; subject: string; dateMs: number; text: string; html: string | null; attachments: string[]; category?: MailCategory; /** Each attachment's name and size in bytes, in order: `saveAttachment` takes its place here. */ files?: { name: string; size: number; /** An invitation's calendar part, shown as the invitation. */ calendar?: boolean }[]; /** How the list it came from says to leave it (List-Unsubscribe). */ unsubscribe?: { web: string | null; mail: string | null; oneClick: boolean } | null; /** The calendar invitation it carries. */ invite?: MailInvite }
export type MailInviteAnswer = 'accepted' | 'tentative' | 'declined';
/** A calendar invitation in an email: `request` asks; `cancel` says it was called off. Times are `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, local. */
export interface MailInvite { method: 'request' | 'cancel'; uid: string; title: string; start: string; end: string; location: string; organizer: { name: string; email: string } | null; others: number; answer: MailInviteAnswer | null }
/** A draft: the person's, or one Mobius suggested (`by` mobius), which waits as a suggestion until opened. */
export interface MailDraft {
  /** Send later: when it goes, as you scheduled it. */
  sendAtMs?: number | null;
  /** Remind if no reply: once sent, when to remind you unless someone it went to has answered (null: no reminder). */
  remindMs?: number | null; id: string; account: string; to: string; /** What the first person it goes to calls themselves, when Mail knows. */ toName?: string; cc: string; subject: string; body: string; replyTo: string | null; /** Begun with Reply all (false: with Reply). Left out by what does not say. */ replyAll?: boolean; by: 'you' | 'mobius'; why: string; updatedMs: number; /** Files attached, sent with it. */ files?: { name: string; size: number }[]; /** On the first save only: the message forwarded, whose files the draft takes. */ forwardOf?: string }
/** A sent message waiting on an answer (Remind if no reply). `due`: its time came with no answer. */
export interface MailFollowUp { messageId: string; /** Its copy in Sent here, once Sent has it. */ sentId: string | null; account: string; to: string[]; subject: string; sentMs: number; remindMs: number; replyId: string | null; repliedMs: number | null; status: 'waiting' | 'due' | 'replied' }
export interface MailAccount { id: string; name: string; email: string; lastSyncMs: number; problem: string | null; /** Kept only on this computer: it has no server. */ local?: boolean }
export interface MailCounts { primary: number; transactions: number; updates: number; all: number; drafts: number; suggested: number }

/** One message in a Get to zero plan. To-dos also say what goes into Tasks. */
export interface MailPlanRow { id: string; from: string; subject: string; text?: string }
/** Get to zero: what Mobius proposes for everything in the inbox. */
export interface MailPlan { archive: MailPlanRow[]; reply: MailPlanRow[]; todos: MailPlanRow[]; later: MailPlanRow[] }

/** What the bridge does for this area (a part of `MobiusBridge`). */
export interface MailBridge {
  /** The Mail app. Only the person sends: `send` is for the Send button, and the agent has no way to send. */
  mail?: {
    accounts(): Promise<MailAccount[] | NotesFailure>;
    /** The people you write to (To and Cc of Sent), most written to first, without your own addresses. */
    correspondents?(): Promise<{ email: string; name: string; count: number; lastMs: number }[] | NotesFailure>;
    /** `preset` is icloud, fastmail, gmail, yahoo or other (then the servers are given). */
    connect(account: { preset: string; email: string; password: string; imapHost?: string; imapPort?: number; smtpHost?: string; smtpPort?: number }): Promise<{ id: string; email: string } | NotesFailure>;
    removeAccount(id: string): Promise<{ ok: true } | NotesFailure>;
    sync(id: string | null): Promise<MailAccount[] | NotesFailure>;
    /** `trash` lists what was deleted; nothing else does. The query takes from:, to:, subject:, has:attachment, is:unread, is:flagged, before: and after:. */
    list(box: 'inbox' | 'sent' | 'all' | 'trash', category: MailCategory | 'all', query: string): Promise<MailMessage[] | NotesFailure>;
    /**
     * Mail that is not kept on this computer (Mobius keeps the newest), asked for from its server: a page, newest first,
     * of what the list of `box` and `query` does not have already. Words are looked for in the whole email there. `from`
     * is the `more` of the page before. Nothing on the server changes, and nothing is written to disk.
     */
    older?(ask: { box: 'inbox' | 'sent' | 'archive' | 'flagged' | 'all'; query: string; account: string | null; from: string | null }): Promise<{ messages: MailMessage[]; more: string | null; problems: { account: string; message: string }[] } | NotesFailure>;
    counts(): Promise<MailCounts | NotesFailure>;
    read(id: string): Promise<MailContent | NotesFailure>;
    /** Saves an attachment (its place in `files`) where the Browser saves, as one of its downloads: `id` opens it or
     *  shows it in its folder (`downloads`). Programs are refused. */
    saveAttachment?(id: string, index: number): Promise<{ ok: true; id: string; name: string; folder: string; risky: boolean } | NotesFailure>;
    /** An attachment's bytes, to look at or to open in its app; nothing is saved. Programs are refused. */
    attachment?(id: string, index: number): Promise<{ ok: true; name: string; base64: string } | NotesFailure>;
    flag(id: string, which: 'seen' | 'flagged', on: boolean): Promise<{ ok: true } | NotesFailure>;
    sort(id: string, category: MailCategory): Promise<{ ok: true } | NotesFailure>;
    drafts(): Promise<MailDraft[] | NotesFailure>;
    /** `typing`: saved while the person goes on writing, so Mail is not said to have changed (`onChanged`). */
    saveDraft(draft: Partial<MailDraft>, typing?: boolean): Promise<MailDraft | NotesFailure>;
    deleteDraft(id: string): Promise<{ ok: true } | NotesFailure>;
    /** Attaches a file (as base64) to a kept draft; answers the draft. At most 25 MB in all. */
    attach?(id: string, name: string, base64: string): Promise<MailDraft | NotesFailure>;
    /** Moves a file Mobius just made to send (in the workspace's Exports, or the PDF app's Saved) onto a draft, named `title`. */
    attachMade?(id: string, file: string, title: string): Promise<MailDraft | NotesFailure>;
    detach?(id: string, name: string): Promise<MailDraft | NotesFailure>;
    /** Leaves the list a message came from: done here with a one-click address, else where to go (a page, or a message to send). */
    unsubscribe?(id: string): Promise<{ done: true } | { web: string } | { mail: string; subject: string } | NotesFailure>;
    /** The person's own answer to an invitation: tells the organizer and puts it in (or takes it out of) their calendar. */
    answerInvite?(id: string, answer: MailInviteAnswer): Promise<{ ok: true; answer: MailInviteAnswer } | NotesFailure>;
    /** A one-line summary of a conversation of three or more messages (ids oldest first, the open one last), by the quick model; kept once made. null when there is none (short thread, no model). Read-only. */
    summary?(ids: string[]): Promise<{ summary: string | null } | NotesFailure>;
    send(id: string): Promise<{ ok: true } | NotesFailure>;
    /** Get to zero: what Mobius proposes for everything in the inbox. */
    plan?(): Promise<MailPlan | NotesFailure>;
    /** Keep the plan: archive, mark for reply, put off until tomorrow 8:00, and add the to-dos to Tasks. */
    keepPlan?(plan: MailPlan): Promise<{ ok: true; todos: string[]; list: string } | NotesFailure>;
    /** Undo all: put back everything the last kept plan did. */
    undoPlan?(): Promise<{ ok: true } | NotesFailure>;
    archive?(id: string, on: boolean): Promise<{ ok: true } | NotesFailure>;
    /** The person's rules, in the order they run on new mail. */
    rules?(): Promise<MailRule[] | NotesFailure>;
    /** Adds a rule (no id) or changes one; answers it as kept (a name is made when none was given). */
    saveRule?(rule: Partial<MailRule>): Promise<MailRule | NotesFailure>;
    deleteRule?(id: string): Promise<{ ok: true } | NotesFailure>;
    /** Runs a rule now on the mail already in the inbox; answers how many messages it changed. */
    applyRule?(id: string): Promise<{ ok: true; count: number } | NotesFailure>;
    /** The account's away reply as its mail server keeps it, or why it can't be set from here. */
    away?(account: string): Promise<MailAwayState | NotesFailure>;
    /** Sets the away reply on the account's mail server, which sends it; answers it as kept (tidied). */
    setAway?(account: string, away: MailAway): Promise<MailAwayState | NotesFailure>;
    /** Delete to Trash (the server's too), or put back in the inbox. */
    trash?(id: string, on: boolean): Promise<{ ok: true } | NotesFailure>;
    /** Out of the inbox until then (null: back now). */
    remind?(id: string, atMs: number | null): Promise<{ ok: true } | NotesFailure>;
    /** Send later: when a kept draft of yours goes (null: unschedule). */
    schedule?(id: string, atMs: number | null): Promise<MailDraft | NotesFailure>;
    /** When the person a draft is to is usually on mail, as Mobius's suggestion for Send later. */
    suggestSend?(id: string): Promise<{ atMs: number; why: string } | null>;
    /** Remind if no reply on a message already sent, by its id here or its Message-ID (null: stop waiting on it). */
    followUp?(id: string, remindMs: number | null): Promise<MailFollowUp | { ok: true } | NotesFailure>;
    /** Sent messages waiting on an answer, and those answered: soonest reminder first, answered last. */
    followUps?(): Promise<MailFollowUp[] | NotesFailure>;
    /** Raised once for each follow-up whose time came with no answer. */
    onNoReply?(listener: (event: { due: MailFollowUp[] }) => void): () => void;
    /** Whether the page a Browser tab shows asks for a sign-in code, and the one its own site has just emailed. While it asks, the mail is read again sooner. */
    codeFor?(tab: string): Promise<{ asks: boolean; code?: { id: string; code: string; from: string } }>;
    /** Puts the code from that message into the tab's page. Does not submit. */
    fillCode?(tab: string, id: string): Promise<{ ok: true } | NotesFailure>;
    onChanged(listener: (change: { by: string }) => void): () => void;
    /** A message whose Send later time came: sent, or still a draft because of `problem`. */
    onGone?(listener: (gone: { id: string; subject: string; problem?: string }) => void): () => void;
  };
}
