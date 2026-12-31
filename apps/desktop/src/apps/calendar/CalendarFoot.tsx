import { useCallback, useEffect, useRef, useState } from 'react';
import type { CalendarEvent } from '@mobius/shared';
import { useDictation } from '../../composer/useDictation';
import { FootField } from '../../ui';
import { readEvent } from '../../common/time/said-event';
import { draftOf, SaidEvent } from './QuickEvent';
import type { CalendarState } from './useCalendar';

const MIC = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.5" y="3" width="5" height="9" rx="2.5" /><path d="M4.500 9.500a5.500 5.500 0 0 0 11 0M10 15v2.500" /></svg>;

/**
 * The one field at the foot of Calendar (docs/design/apps-and-the-desk.md, The parts): an event said in a sentence. Over
 * it stands what was understood, and the hours it would take are drawn on the day, before Enter adds it.
 */
export function CalendarFoot({ calendar, into: first, choices, focus, onSaid, onAdded, onTakeBack, onDetails }: {
  calendar: CalendarState;
  /** The calendar it goes in unless another is chosen. */
  into: string;
  choices: readonly string[];
  /** Counts up each time the field is asked for (Q). */
  focus: number;
  /** What is said so far, or null: drawn on the grid. */
  onSaid: (at: { start: string; end: string; title: string } | null) => void;
  onAdded: (event: CalendarEvent) => void;
  /** Ctrl+Z in the empty field, which has the keyboard after an event is added: the event is taken back. */
  onTakeBack: () => void;
  /** The whole form instead, with what was said. */
  onDetails: (said: { title: string; into: string }) => void;
}) {
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const into = chosen !== null && choices.includes(chosen) ? chosen : first;
  const said = readEvent(text);
  useEffect(() => { if (focus) field.current?.focus(); }, [focus]);
  const at = said && !said.allDay ? `${said.start}|${said.end}|${said.title}` : '';
  useEffect(() => { onSaid(at ? { start: said!.start, end: said!.end, title: said!.title } : null); }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onSaid(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  const back = useRef(onTakeBack);
  back.current = onTakeBack;
  useEffect(() => {
    const el = field.current;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z' || el?.value) return;
      e.preventDefault();
      back.current();
    };
    el?.addEventListener('keydown', onKey);
    return () => el?.removeEventListener('keydown', onKey);
  }, []);
  const add = async () => {
    if (!said || busy) return;
    setBusy(true);
    const made = await calendar.add(into, draftOf(said));
    setBusy(false);
    if (!made) return;
    setText('');
    setChosen(null);
    onAdded(made);
  };
  const heard = useCallback((words: string) => { setText((was) => (was.trim() ? `${was.trim()} ${words.trim()}` : words.trim())); field.current?.focus(); }, []);
  const { state, toggle, problem, clearProblem } = useDictation(heard);
  const listening = state === 'recording';
  const above = text.trim()
    ? (
      <div className="cal-foot-said">
        <p id="cal-foot-hint" role="status" data-ok={said ? true : undefined}>
          {said ? <SaidEvent said={said} into={into} choices={choices} onInto={(c) => { setChosen(c); field.current?.focus(); }} /> : 'Add a day or a time, such as “tomorrow 9am” or “fri 2-3pm”.'}
        </p>
        <button type="button" className="btn" onClick={() => { const title = text.trim(); setText(''); onDetails({ title, into }); }}>Details…</button>
        <button type="submit" className="btn primary" disabled={!said || busy}>Add</button>
      </div>
    )
    : problem ? <p className="cal-foot-problem" role="alert">{problem}</p> : null;
  return (
    <FootField label="Add an event" example={listening ? 'Listening…' : state === 'transcribing' ? 'Writing down what you said…' : 'Lunch with Sam on Thursday at 1'} inputRef={field}
      value={text} onChange={(v) => { clearProblem(); setText(v); }} onEnter={() => void add()} onEscape={() => field.current?.blur()} above={above}
      end={<button type="button" className="cal-foot-mic" aria-pressed={listening} aria-label={listening ? 'Stop listening' : 'Say it'} title={listening ? 'Stop listening' : 'Say it instead of typing'} disabled={state === 'transcribing'} onClick={toggle}>{MIC}</button>} />
  );
}
