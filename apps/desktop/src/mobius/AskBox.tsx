import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { Activity } from './activity';
import { chosenRange, markChosen } from '../common/pages/chosen-words';
import { askTurn } from './ask-steps';
import { useDictation } from '../composer/useDictation';
import type { Item } from './conversation';
import { withoutToolTags } from '../common/pages/markdown';
import { MobiusAnswerReview } from '../apps/messages/messages-mobius';
import { MobiusMark } from '../common/basics/MobiusMark';
import { RichText } from './RichText';
import { Popover, useMenuCounted } from '../ui';

/** Opens Ask about the words chosen now (the page's own bar beside them). */
export const ASK_HERE = 'mobius:ask-here';

export interface AskOffer { label: string; run: (words: string | null) => void }

const MIC = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.5" y="3" width="5" height="8.5" rx="2.5" /><path d="M4.8 9.5a5.2 5.2 0 0 0 10.4 0M10 14.7V17" /></svg>;
const TICK = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4.5 10.5 3.5 3.5 7.5-8" /></svg>;
const CROSS = <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.5 5.5 9 9M14.5 5.5l-9 9" /></svg>;

/**
 * Ask, in the one-row bar (docs/design/guide.md, Asking Mobius): a small box under its button for one thing at a time.
 * Say what to change; its button says Working while Mobius does it, with the steps in the box, then what it said; the
 * change itself shows in the work, to keep or discard. A follow-up is typed right under the answer. The side panel is for longer talks, and while it
 * is open the button only closes it.
 */
export function AskBox({ name, chat, items, busy, activity, offers, onAsk, onStop, onResume, panelOpen, onPanel, ready, without = false, setUp }: {
  /** What is open, for the box's own words. */
  name: string;
  /** The conversation `items` are from. */
  chat: string;
  items: readonly Item[];
  busy: boolean;
  activity: Activity | null;
  /** What Mobius can do here, for the words chosen or for the whole document. */
  offers: (words: string | null) => readonly AskOffer[];
  onAsk: (question: string, words: string | null) => void;
  onStop: () => void;
  /** Lets Mobius carry on after the person's typing paused it. Resolves with what went wrong, or null. */
  onResume?: () => Promise<string | null>;
  panelOpen: boolean;
  onPanel: (open: boolean) => void;
  /** Mobius can be asked now; otherwise `setUp` says what is missing. */
  ready: boolean;
  /** No AI is chosen yet: the box says so in place of a field that would take no typing. */
  without?: boolean;
  setUp: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  // What is shown is the turn asked from here, in which conversation. It stays when the box is closed and opened again,
  // so what Mobius said is still there, until the person asks something else or about other words, or goes to another chat.
  const [askedIn, setAskedIn] = useState<string | null>(null);
  const asked = askedIn === chat;
  // Asked in the first moment after opening, it can go to the chat just started in place of the one shown here: the box
  // follows it there, or it would forget the answer.
  const going = useRef(false);
  useEffect(() => { if (busy && going.current) { going.current = false; setAskedIn(chat); } }, [busy, chat]);
  // What Mobius changed waits for Keep or Discard, in the box: "Keep talking" beside Keep would be misread.
  const [waiting, setWaiting] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const takeKeys = useCallback((el: HTMLElement | null) => el?.focus(), []);
  const dictation = useDictation((said) => { setQuestion((q) => (q && !/\s$/.test(q) ? `${q} ${said}` : q + said)); field.current?.focus(); });
  const turn = asked || busy ? askTurn(items, busy) : null;
  useEffect(() => { if (panelOpen) setOpen(false); }, [panelOpen]);
  // Mobius needs an answer or a permission: the panel has the buttons for that.
  // The chosen words stay marked in the page while the box is about them.
  const chosen = useRef<Range | null>(null);
  const about = open && !turn && words !== null;
  useEffect(() => { if (!about) return undefined; markChosen(chosen.current); return () => markChosen(null); }, [about]);
  // A web page is drawn by the system over the window, so it steps aside for this box as it does for a menu.
  useMenuCounted(open);
  const needsYou = !!activity?.needsYou;
  // The person typed where Mobius was working, so it waits: the button says so, and the box lets it carry on.
  const paused = busy && !needsYou ? activity?.paused : undefined;
  const [resumeProblem, setResumeProblem] = useState<string | null>(null);
  const resume = () => { setResumeProblem(null); void onResume?.().then(setResumeProblem); };
  // The pressed button goes away as the turn moves on (Resume, then Stop, which a short turn ends at once). The keyboard
  // stays in the box, on the button now in its place, rather than on nothing; closing then gives it back to Ask.
  const foot = useRef<HTMLDivElement>(null);
  const resting = !!paused;
  useLayoutEffect(() => { if (open && document.activeElement === document.body) (field.current ?? foot.current?.querySelector('button'))?.focus(); }, [open, busy, resting, needsYou]);

  // Read as the press starts, before it takes the keyboard from the page.
  const look = () => { chosen.current = chosenRange(); setWords((chosen.current && document.getSelection()?.toString().trim()) || null); };
  // Words chosen now are what the next question is about, not the last answer.
  const fresh = () => { if (!busy && chosen.current) setAskedIn(null); };
  const here = useRef<() => void>(() => undefined);
  here.current = () => { look(); if (panelOpen) { onPanel(true); return; } fresh(); setOpen(true); };
  useEffect(() => { const on = () => here.current(); window.addEventListener(ASK_HERE, on); return () => window.removeEventListener(ASK_HERE, on); }, []);
  const start = (run: () => void) => { dictation.clearProblem(); setAskedIn(chat); setQuestion(''); going.current = true; run(); };
  const send = (e: FormEvent) => { e.preventDefault(); const q = question.trim(); if (q && !busy && ready) start(() => onAsk(q, words)); };
  const label = panelOpen && !busy ? 'Close' : needsYou ? activity?.word ?? 'Needs you' : paused ? 'Paused' : busy ? activity?.word ?? 'Working' : 'Ask';
  const doing = paused ? `Paused${paused.step > 0 ? ` at step ${paused.of ? `${Math.min(paused.step, paused.of)} of ${paused.of}` : paused.step}` : ''}` : activity?.label ?? 'Working';
  const button = (
    <button type="button" className="one-tool one-ask" data-mobius-face data-working={busy || undefined} data-needs-you={needsYou || undefined} aria-pressed={panelOpen || undefined}
      aria-label={panelOpen ? (needsYou ? 'Needs you. Close Mobius' : busy ? `${paused ? 'Paused' : 'Working'}. Close Mobius` : 'Close Mobius') : busy ? `Mobius: ${doing}` : 'Ask Mobius'} title={panelOpen ? 'Close the side panel' : 'Ask Mobius to change something, or ask a question'}
      onPointerDown={look} onKeyDown={look}>
      <MobiusMark size={20} turning={busy && !paused} />{(needsYou || busy) && <span className="one-ask-word" aria-hidden="true">{label}</span>}
    </button>
  );
  const ask = (
    <>
      <form className="ask-box-field" onSubmit={send} data-listening={dictation.state === 'recording' || undefined}>
        <input ref={field} autoFocus={!turn} type="text" aria-label="Ask Mobius" value={question} onChange={(e) => setQuestion(e.target.value)} disabled={!ready}
          placeholder={dictation.state === 'recording' ? 'Listening…' : dictation.state === 'transcribing' ? 'Writing down what you said…' : turn ? 'Ask a follow-up' : 'Ask or say what to change'} />
        {question.trim()
          ? <button type="submit" className="ask-box-go" aria-label="Ask" title="Ask (Enter)"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9" /></svg></button>
          : <button type="button" className="ask-box-mic" aria-pressed={dictation.state === 'recording'} aria-label={dictation.state === 'recording' ? 'Stop listening' : 'Say it'} title={dictation.state === 'recording' ? 'Stop listening' : 'Say it instead of typing'} disabled={!ready || dictation.state === 'transcribing'} onClick={dictation.toggle}>{MIC}</button>}
      </form>
      {dictation.problem && <p className="ask-box-note" role="alert">{dictation.problem}</p>}
    </>
  );
  return (
    <Popover label="Ask Mobius" className="ask-box" align="end" trigger={button} open={open}
      onOpenChange={(next) => {
        if (next && panelOpen) { onPanel(false); return; }
        if (next) fresh();
        if (!next) dictation.cancel();
        setOpen(next);
      }}>
      {turn ? (
        <div className="ask-box-turn">
          <p className="ask-box-asked">{turn.asked}</p>
          {(turn.steps.length > 0 || busy) && (
            <ul className="ask-box-steps" aria-label="What Mobius is doing">
              {turn.steps.map((s) => <li key={s.id} data-state={busy || s.state !== 'now' ? s.state : 'done'}><span aria-hidden="true">{s.state === 'done' ? TICK : s.state === 'failed' ? CROSS : s.state === 'now' ? <MobiusMark size={16} turning={busy && !paused} /> : <i />}</span>{s.text}</li>)}
              {busy && !turn.steps.some((s) => s.state === 'now') && !(activity?.label === 'Writing' && turn.answer) && <li data-state="now"><span aria-hidden="true"><MobiusMark size={16} turning={!paused} /></span>{paused ? doing : activity?.label ?? 'Thinking'}</li>}
            </ul>
          )}
          {turn.answer && !(busy && turn.steps.length > 0) && <div className="ask-box-answer" role="status" aria-busy={busy}><RichText text={withoutToolTags(turn.answer)} /></div>}
          {resumeProblem && <p className="review-problem" role="alert">{resumeProblem}</p>}
          {turn.problem && <p className="review-problem" role="alert">{turn.problem}</p>}
          {/* The box can lie over the change's own Keep and Discard, so it has them too, for all this turn changed. */}
          {!busy && !turn.problem && <MobiusAnswerReview conversation={chat} onDone={() => setOpen(false)} onWaiting={setWaiting} />}
          {!busy && ask}
          <div ref={foot} className="ask-box-foot">
            {needsYou ? <button type="button" className="one-pill" data-main onClick={() => onPanel(true)}>See what it needs</button>
              : busy ? <>{paused && onResume && <button type="button" className="one-pill" data-main onClick={resume}>Resume</button>}<button type="button" className="one-pill" onClick={onStop}>Stop</button><span>{paused ? 'Waiting while you type' : 'You can keep writing'}</span></>
              : <><button type="button" className="one-pill" onClick={() => { setAskedIn(null); window.setTimeout(() => field.current?.focus(), 0); }}>Ask something else</button><button type="button" className="one-pill" onClick={() => onPanel(true)}>{waiting ? 'Open the thread' : 'Keep talking'}</button></>}
          </div>
        </div>
      ) : without ? (
        // The words take the focus, not the button under them: a space typed as if to ask presses nothing. The choice
        // is made in the side panel, beside the work.
        <>
          <div className="ask-box-without" tabIndex={-1} ref={takeKeys}>{setUp}</div>
          <div className="ask-box-foot"><button type="button" className="one-pill" data-main onClick={() => onPanel(true)}>Choose an AI</button></div>
        </>
      ) : (
        <>
          {ask}
          {!ready ? <div className="ask-box-note">{setUp}</div> : (
            <div className="ask-box-offers" role="group" aria-label={words ? 'With the words you selected' : `With ${name}`}>
              <h3>{words ? 'With the words you selected' : `With ${name}`}</h3>
              {offers(words).map((o) => <button key={o.label} type="button" onClick={() => start(() => o.run(words))}>{o.label}</button>)}
            </div>
          )}
          <button type="button" className="ask-box-panel" onClick={() => onPanel(true)}>Open the side panel</button>
        </>
      )}
    </Popover>
  );
}
