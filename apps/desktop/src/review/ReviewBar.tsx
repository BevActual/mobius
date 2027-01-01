import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Message } from '@mobius/shared';
import { plainAnswer } from '../mobius/AskHere';
import { linkedFrom } from '../mobius/conversation';
import { MobiusMark } from '../common/basics/MobiusMark';
import { noteDiscard } from './review-learn';

/**
 * Asking Mobius for another go at what was just discarded. The app provides it while a conversation can take a new
 * message; without it, Try another is not offered.
 */
export const TryAnotherContext = createContext<(() => void) | null>(null);

/** What Mobius is told when its change is discarded with Try another: a different take, not the same one made longer. */
export const TRY_ANOTHER_ASK = 'I discarded that change. Try another way: a clearly different approach from the one I discarded, not a reworded or longer version of it, and in fewer words than it had. Say nothing about its length or size.';

/**
 * What was asked in the turn that changed `file` (or the last turn), for a Why. Null while it is read, when the turn
 * had no words, or when the turns cannot be read.
 */
export function useTurnAsk(conversation: string | null | undefined, file?: string): string | null {
  const [ask, setAsk] = useState<string | null>(null);
  useEffect(() => {
    setAsk(null);
    if (!conversation) return undefined;
    let live = true;
    void window.mobius.changes?.turns?.(conversation).then((r) => { if (live) setAsk(r.ok ? ((file && r.turns.find((t) => t.files?.includes(file))) || r.turns[0])?.ask?.trim() || null : null); }).catch(() => undefined);
    return () => { live = false; };
  }, [conversation, file]);
  return ask;
}

/** What Mobius said at the end of the last turn of a conversation, in plain words on one line; null when it said nothing. */
export function useTurnSaid(conversation: string | null | undefined): string | null {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    setSaid(null);
    if (!conversation) return undefined;
    let live = true;
    void window.mobius.agent.history(conversation).then((h) => { if (live) setSaid(lastSaid(h)); }).catch(() => undefined);
    return () => { live = false; };
  }, [conversation]);
  return said;
}

/** The words Mobius ended its last turn with: nothing it said before a step, which was about what it was going to do. */
export function lastSaid(history: readonly Message[]): string | null {
  const last = history.at(-1);
  return last?.role === 'assistant' && last.tool_calls.length === 0 ? plainAnswer(last.text).replace(/\s+/g, ' ') || null : null;
}

const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

/** Why a change is there: what was asked, and what Mobius said about it when it was done. Each cut to one line. */
export const whyLine = (ask: string, said?: string | null) => `You asked “${cut(ask, 140)}”${said ? `. Mobius: “${cut(said, 200)}”` : ''}`;

/**
 * "Why this": what was asked in the turn that made a proposal, so the change can be judged against it. Nothing is shown
 * when the turn had no words (a schedule, say) or the turns cannot be read.
 */
export function WhyThis({ conversation, file }: { conversation: string; /** Music (marked): the file under review, to quote the turn that changed it. */ file?: string }) {
  const ask = useTurnAsk(conversation, file);
  const [from, setFrom] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void window.mobius.agent.history(conversation).then((h) => { if (live) setFrom(linkedFrom(h)); }).catch(() => undefined);
    return () => { live = false; };
  }, [conversation]);
  return (
    <>
      {ask && <span className="review-why" title={ask}>Why this: you asked “{ask.length > 90 ? `${ask.slice(0, 89)}…` : ask}”</span>}
      {from.length > 0 && <span className="review-why review-linked">Linked from {from.join(' · ')}</span>}
    </>
  );
}

/**
 * Mobius's turn is still running in the conversation whose changes an app shows. Its changes are marked as they land,
 * and Keep and Discard wait for the turn's end, so a change still being made is never kept or put back halfway.
 */
export const TurnRunningContext = createContext(false);

/** What the review buttons say while they wait for the turn to end. */
export const WAITS_FOR_TURN = 'Mobius is still working: Keep and Discard are ready when it finishes';

interface Props {
  /** Opens what Mobius made in place, with the cursor in it, to change before keeping it. Left out where the change is
   *  already in the page or the sheet: there it is typed over. */
  onEdit?: (() => void) | undefined;
  onKeep: () => unknown;
  /** Puts the change back. May resolve with a reason it could not, which stops Try another. */
  onDiscard: () => unknown;
  keepTitle?: string;
  discardTitle?: string;
  /** Names that say what the buttons act on, for a bar that sits among others (a list of conversations). */
  keepLabel?: string;
  discardLabel?: string;
  /** The buttons' words, when they act on more than one app's changes ("Keep all"). */
  keepText?: string;
  discardText?: string;
}

/**
 * The one review bar's answers, the same in every app and in the order Docs' change blocks use: Edit (where what was
 * made is shown rather than open to typing), Discard, Try another
 * (discard, then ask Mobius to do it differently) and Keep. Keep is the filled one, at the end.
 */
export function ReviewActions({ onEdit, onKeep, onDiscard, keepTitle, discardTitle, keepLabel, discardLabel, keepText = 'Keep', discardText = 'Discard', only }: Props & { /** Just Keep, or just Try another and Discard (a compact row keeps those inside Review). */ only?: 'keep' | 'others' }) {
  const tryAnother = useContext(TryAnotherContext);
  const running = useContext(TurnRunningContext);
  const [pending, setBusy] = useState(false);
  const busy = pending || running;
  const again = async () => {
    setBusy(true);
    try {
      const problem = await onDiscard();
      if (typeof problem === 'string' && problem) return;
      tryAnother?.();
    } finally {
      setBusy(false);
    }
  };
  // A plain Discard may ask why, so Mobius learns (review-learn.ts); Try another asks for a new take instead.
  const discard = async () => {
    const problem = await onDiscard();
    if (!(typeof problem === 'string' && problem)) noteDiscard();
  };
  return (
    <>
      {only !== 'keep' && onEdit && <button type="button" className="review-btn" data-kind="edit" disabled={busy} title={running ? WAITS_FOR_TURN : 'Change it before you keep it'} onClick={onEdit}>Edit</button>}
      {only !== 'keep' && <button type="button" className="review-btn" disabled={busy} title={running ? WAITS_FOR_TURN : discardTitle} aria-label={discardLabel} onClick={() => void discard()}>{discardText}</button>}
      {only !== 'keep' && tryAnother && <button type="button" className="review-btn" data-kind="again" disabled={busy} title={running ? WAITS_FOR_TURN : 'Put it back and ask Mobius to do it another way'} onClick={() => void again()}>Try another</button>}
      {only !== 'others' && <button type="button" className="review-btn" data-kind="keep" disabled={busy} title={running ? WAITS_FOR_TURN : keepTitle} aria-label={keepLabel} onClick={() => void onKeep()}>{keepText}</button>}
    </>
  );
}

/**
 * The line under a change block, for pages drawn in React (Tasks): who changed it, then Discard, Try another and Keep.
 * The editor's pages draw the same line themselves (change-blocks.ts).
 *
 * `floating` is the panel look's change bar (docs/design/guide.md): one rounded bar on its own surface, centred
 * under the change, with the Mobius mark, who, an optional Why (it opens the ask under the bar), then the answers.
 * Use it wherever a change sits in place (a Mail draft, Music's clips, a dashed event); it never wraps its buttons.
 */
// Music (marked): `who` may carry a Why this link after the words.
export function ChangeBar({ who, problem, floating, why, ...actions }: Props & {
  who: ReactNode;
  problem?: string | null;
  floating?: boolean;
  /** What was asked, shown under the bar from the Why button (a `WhyThis`, or plain words). Floating bars only. */
  why?: ReactNode;
}) {
  const [showWhy, setShowWhy] = useState(false);
  if (!floating) {
    return (
      <div className="doc-change-bar" role="group" aria-label="A change Mobius made">
        <span>{who}</span>
        <ReviewActions {...actions} />
        {problem && <span className="review-problem" role="alert">{problem}</span>}
      </div>
    );
  }
  return (
    <div className="change-float">
      <div className="change-float-bar" role="group" aria-label="A change Mobius made">
        <span className="change-float-who"><MobiusMark size={14} />{who}</span>
        {why && <button type="button" className="review-btn" aria-expanded={showWhy} onClick={() => setShowWhy((v) => !v)}>Why</button>}
        <ReviewActions {...actions} />
      </div>
      {why && showWhy && <p className="change-float-why">{why}</p>}
      {problem && <p className="review-problem" role="alert">{problem}</p>}
    </div>
  );
}
