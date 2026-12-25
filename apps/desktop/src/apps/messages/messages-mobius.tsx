/**
 * "@Mobius" in a Messages conversation (docs/design/own-chat-and-calls.md, step 2a). The person's own Send asks it,
 * after their message has gone; Mobius works on their computer and answers in the message's thread. Its answer is
 * drawn with Mobius's dashed edge, and the person who asked keeps or discards what it changed right there.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { TurnChanges } from '@mobius/shared';
import { ReviewActions, TryAnotherContext } from '../../review/ReviewBar';
import { KEPT_EVENT, appsOf, fileKept, keepTurn, keptTurns, reviewable, SUGGESTIONS_FILE, suggestedInTurn, turnId, discardTurn } from '../../review/ReviewStrip';
import { MobiusMark } from '../../common/basics/MobiusMark';

/**
 * Whether what the person wrote asks Mobius: it starts with "@Mobius" (any case), then a space, a comma, a colon or a
 * new line, and something is asked after it. The same rule as the host's (room_ask.rs `asks_mobius`).
 */
export function asksMobius(text: string): boolean {
  const t = text.trimStart();
  if (t.slice(0, 7).toLowerCase() !== '@mobius') return false;
  const rest = t.slice(7);
  if (rest !== '' && !/^[ ,:\n]/.test(rest)) return false;
  return rest.replace(/^[ ,:\n]+/, '').trim() !== '';
}

/** An "@Mobius" this person asked that has not been answered yet: where it was asked, and the thread the answer goes in. */
export interface Asked {
  account: string;
  channel: string;
  /** The person's message that asked. */
  about: string;
  /** The thread the answer is posted in: the one it was asked in, else the asking message's own. */
  answerIn: string;
  /** Mobius's conversation for it, once the host has started it. */
  conversation: string | null;
  /** When it was asked (ms). */
  at: number;
}

/** Whether this message is the answer to that ask: its conversation, or (before the host said which) any answer since. */
export const answers = (m: { mobius?: { conversation: string } | undefined; at: number }, a: Asked): boolean =>
  !!m.mobius && (a.conversation ? m.mobius.conversation === a.conversation : m.at >= a.at);

/** While Mobius works on an ask: one dashed line where its answer will be. */
export function MobiusWorking() {
  return (
    <div className="messages-mobius-working" role="status">
      <MobiusMark size={14} />
      <span>Mobius is working on it…</span>
    </div>
  );
}

const isChanges = (value: unknown): value is TurnChanges => typeof value === 'object' && value !== null && 'files' in value;

/**
 * Under Mobius's answer, for the person who asked (in Messages and in the Ask box): what its turn changed, waiting, with
 * Keep and Discard. The same
 * calls as the Mobius panel's strip (keepTurn, and what was there before put back), so keeping it in either place settles both.
 */
export function MobiusAnswerReview({ conversation, onDone, onWaiting }: { conversation: string; /** Told once it is kept or discarded. */ onDone?: (() => void) | undefined; /** Told whether anything waits for an answer. */ onWaiting?: ((waiting: boolean) => void) | undefined }) {
  const [turn, setTurn] = useState<string | null>(null);
  const [files, setFiles] = useState<string[] | null>(null);
  const [done, setDone] = useState<'kept' | 'discarded' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const reads = useRef(0);
  const load = useCallback(async () => {
    const n = ++reads.current;
    const got = await window.mobius.changes?.lastTurn(conversation).catch(() => null);
    if (n !== reads.current) return;
    const changes = isChanges(got) ? got : null;
    const id = turnId(conversation, changes?.checkpoint ?? null);
    setTurn(id);
    setFiles(changes && !(id && keptTurns().includes(id)) ? changes.files.filter((f) => reviewable(f) && !(id && fileKept(id, f))) : []);
  }, [conversation]);
  useEffect(() => { void load(); }, [load]);
  // Kept or discarded in the Mobius panel (or an app's own bar): this goes too.
  useEffect(() => {
    const kept = () => void load();
    window.addEventListener(KEPT_EVENT, kept);
    return () => window.removeEventListener(KEPT_EVENT, kept);
  }, [load]);
  const waiting = !done && !!files && files.length > 0;
  useEffect(() => { onWaiting?.(waiting); return () => onWaiting?.(false); }, [waiting, onWaiting]);
  if (done) return <p className="messages-mobius-review" role="status" data-done={done}>{done === 'kept' ? 'Kept.' : 'Put back as it was.'}</p>;
  if (!files || files.length === 0) return null;
  const apps = appsOf(files);
  const keep = async () => {
    // A suggested event is kept as Calendar's own Keep does it, before the turn is settled: added to the calendar.
    if (files.some((f) => f.replace(/\\/g, '/') === SUGGESTIONS_FILE)) await Promise.all((await suggestedInTurn(conversation)).map((x) => window.mobius.calendar?.accept(x.id).catch(() => undefined)));
    if (turn) keepTurn(turn, 'all');
    setDone('kept');
    onDone?.();
  };
  const discard = async (): Promise<string | null> => {
    setProblem(null);
    const result = await discardTurn(conversation, files);
    if (!result.ok) { setProblem(result.error); void load(); return result.error; }
    // Settled as a kept turn is, so it is not offered again here or in the Mobius panel.
    if (turn) keepTurn(turn, 'all');
    setDone('discarded');
    onDone?.();
    return null;
  };
  const words = files.length === 1 ? '1 change' : `${files.length} changes`;
  return (
    <div className="messages-mobius-review" role="group" aria-label="Mobius’s changes">
      <span className="messages-mobius-review-what" title={files.join('\n')}>{words} in {apps.join(', ')} · not kept yet</span>
      {/* No Try another here: it would ask the Mobius panel's own chat, not this conversation's. */}
      <TryAnotherContext.Provider value={null}>
      <ReviewActions {...(files.length > 1 ? { keepText: 'Keep all', discardText: 'Discard all' } : {})} onKeep={() => void keep()} onDiscard={discard} keepLabel={`Keep Mobius’s changes (${apps.join(', ')})`} discardLabel={`Discard Mobius’s changes (${apps.join(', ')})`} keepTitle="Keep what Mobius changed" discardTitle="Put everything Mobius changed for this back as it was" />
      </TryAnotherContext.Provider>
      {problem && <p className="review-problem" role="alert">{problem}</p>}
    </div>
  );
}
