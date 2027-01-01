import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import type { TaskAt } from '@mobius/shared';
import { makeTasks, offerUndo } from '../../common/time/make-tasks';
import { tasksSaid } from '../../common/time/said-tasks';
import { dueLabel, parseWhenAndTime, repeatName, timeWords, whenLabel } from '../../common/time/tasks-view';
import { SayField } from '../../composer/SayField';
import type { TasksState } from './useTasks';

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const saidWords = (said: { due: string; time?: string; repeat?: string }, now: Date) => [dueLabel(said.due, now).text, said.time ? timeWords(said.time, now) : '', said.repeat ? lowerFirst(repeatName(said.repeat)) : ''].filter(Boolean).join(', ');

interface NewTaskProps { tasks: TasksState; placeholder: string; target: string; defaultWhen: string | null; focusToken: number; heading?: TaskAt }

/** The add field: a date said at the end ("tomorrow", "by fri") becomes the deadline, shown as a chip to take back.
 *  `defaultWhen`: what a task typed here is planned for (today in Today, the day under a day in Upcoming, Someday). */
function useNewTask({ tasks, target, defaultWhen, focusToken, heading }: NewTaskProps) {
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  const [literal, setLiteral] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const typing = useRef(text);
  typing.current = text;
  useEffect(() => { if (focusToken) input.current?.focus(); }, [focusToken]);
  const now = new Date();
  const said = literal || due ? null : parseWhenAndTime(text, now);
  const submit = async () => {
    const words = (said ? said.text : text).trim();
    if (!words) return;
    const date = due || said?.due || null;
    // "Buy potatoes tomorrow" typed in Today is for tomorrow, not today; "Pay rent by Friday" is still for today.
    const elsewhere = !due && !!said && said.due !== defaultWhen && !/^(by|due)\b/i.test(said.phrase);
    // Cleared at once, so the next task can be typed while this one is written; put back only if it was refused and nothing new was typed.
    const typed = { text, due, literal };
    setText(''); setDue(''); setLiteral(false);
    input.current?.focus();
    const options = { ...(said?.time && date === said.due ? { time: said.time } : {}), ...(said?.repeat ? { repeat: said.repeat } : {}), ...(defaultWhen && !elsewhere ? { when: defaultWhen } : {}), ...(heading ? { heading } : {}) };
    const added = await tasks.add(target, words, date, Object.keys(options).length ? options : undefined);
    if (!added && typing.current === '') { setText(typed.text); setDue(typed.due); setLiteral(typed.literal); }
  };
  // Several lines pasted into the empty field are a task each, as in Things.
  const paste = (event: ClipboardEvent<HTMLElement>, field = event.currentTarget as HTMLInputElement) => {
    if (field.selectionStart !== 0 || field.selectionEnd !== field.value.length) return;
    const lines = tasksSaid(event.clipboardData.getData('text/plain'), new Date());
    if (lines.length < 2) return;
    event.preventDefault();
    const day = due || null;
    setText(''); setDue(''); setLiteral(false);
    void makeTasks(lines.map((t) => (t.due || !day ? t : { ...t, due: day })), { list: target, ...(defaultWhen ? { when: defaultWhen } : {}), ...(heading ? { heading } : {}) }).then(async (made) => { await tasks.refresh(); offerUndo({ ...made, undo: async () => { const ok = await made.undo(); await tasks.refresh(); return ok; } }); });
  };
  const type = (value: string) => { setText(value.slice(0, 500)); if (!value) setLiteral(false); };
  // Down from the field goes to the first task on the page.
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'ArrowDown' || e.target !== input.current) return;
    const first = e.currentTarget.closest('.tasks-page, .tasks-piece')?.querySelector<HTMLElement>('.task-line[tabindex]');
    if (first) { e.preventDefault(); first.focus(); }
  };
  const asWords = () => { setLiteral(true); input.current?.focus(); };
  return { text, type, due, setDue, said, now, input: input as RefObject<HTMLInputElement>, submit, paste, onKey, asWords };
}
type Typed = ReturnType<typeof useNewTask>;

/** The day the words were understood as, to take back. */
function SaidDay({ said, now, asWords }: Pick<Typed, 'said' | 'now' | 'asWords'>) {
  return said && (
    <button type="button" className="chip task-when" title={`“${said.phrase}” sets its deadline${said.repeat ? ' and how it repeats' : ''}.${said.odd ? ` ${said.odd}.` : ''} Click to keep it as words.`} aria-label={`Deadline ${saidWords(said, now)}. Keep “${said.phrase}” as words instead`} onClick={asWords}>
      <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3.5" y="4.5" width="13" height="12" rx="1.5" /><path d="M3.5 8h13" /></svg>
      {saidWords(said, now)}
      <span aria-hidden="true" className="chip-x">×</span>
    </button>
  );
}

/** At the top of a list. */
export function NewTask(props: NewTaskProps) {
  const { text, type, due, setDue, submit, paste, onKey, input, ...day } = useNewTask(props);
  return (
    <form className="task-new" data-typing={text !== '' || due !== '' || undefined} onSubmit={(e: FormEvent) => { e.preventDefault(); void submit(); }}>
      <svg className="task-plus" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M4.5 10h11" /></svg>
      <input ref={input} data-bare aria-label="New task" placeholder={props.placeholder} value={text} maxLength={500} onPaste={(e) => paste(e)} onChange={(e) => type(e.target.value)} onKeyDown={onKey} />
      <SaidDay {...day} />
      <input type="date" className="task-date" aria-label="Deadline for the new task" value={due} onChange={(e) => setDue(e.target.value)} />
    </form>
  );
}

/** With no side bar: the one field at the foot of the page. What the words were understood as, and where the task goes, stand over it while there are any. */
export function NewTaskFoot({ onEscape, ...props }: NewTaskProps & { /** Esc in the empty field. */ onEscape: () => void }) {
  const { text, type, due, setDue, submit, paste, onKey, input, ...day } = useNewTask(props);
  return (
    <div className="task-foot" onKeyDown={onKey} onPaste={(e) => { if (input.current && e.target === input.current) paste(e, input.current); }}>
      <SayField label="New task" example={props.placeholder} value={text} onChange={type} onEnter={() => void submit()} onEscape={() => { onEscape(); input.current?.blur(); }} inputRef={input}
        above={text ? (
          <div className="task-foot-said">
            <SaidDay {...day} />
            {!day.said && <input type="date" className="task-date" aria-label="Deadline for the new task" title="Deadline" value={due} onChange={(e) => setDue(e.target.value)} />}
            <span>In {props.target}{props.defaultWhen && !day.said ? `, for ${lowerFirst(whenLabel(props.defaultWhen, day.now))}` : ''}</span>
          </div>
        ) : undefined} />
    </div>
  );
}
