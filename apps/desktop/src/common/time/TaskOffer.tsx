import { useEffect, useRef, useState } from 'react';
import type { TaskFrom } from '@mobius/shared';
import { isoDay, localDate } from './calendar-view';
import { dueWords, makeTasks, type MadeTasks } from './make-tasks';
import { DEFAULT_LIST_NAME } from './tasks-view';
import type { HubTarget } from '../work/search-hub';
import { AnchoredPopover, Button, DateField } from '../../ui';
import './task-offer.css';

/** A task offered from words in another app, at the place they stand: its name and deadline to change, then Add. */
export function TaskOffer({ words, due = null, from, where, onClose, onShow }: { words: string; due?: string | null; from: TaskFrom; where: () => DOMRect; onClose: () => void; /** Show in Tasks. */ onShow?: ((target: HubTarget) => void) | undefined }) {
  const [name, setName] = useState(words);
  const [day, setDay] = useState(due);
  const [made, setMade] = useState<MadeTasks | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const text = name.replace(/\s+/g, ' ').trim();
  const add = async () => {
    if (busy || !text) return;
    setBusy(true);
    setProblem(null);
    const got = await makeTasks([{ text, due: day }], { from });
    if (!live.current) return;
    setBusy(false);
    if (got.problem) setProblem(got.problem); else setMade(got);
  };
  const undo = async () => {
    if (busy || !made) return;
    setBusy(true);
    const done = await made.undo();
    if (!live.current) return;
    setBusy(false);
    if (done) setMade(null); else setProblem('The task could not be taken out.');
  };
  return (
    <AnchoredPopover label="Make a task" where={where} onClose={onClose} className="task-offer">
      <div className="task-offer-head"><b>{made ? text : 'Make a task'}</b><span role="status">{made ? [made.list === DEFAULT_LIST_NAME ? 'Added' : `Added to ${made.list}`, dueWords({ due: day })].filter(Boolean).join(', ') : ''}</span></div>
      {!made && <>
        <input className="task-offer-name" aria-label="Task" value={name} maxLength={500} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void add(); } }} />
        <DateField label="Deadline" placeholder="None" value={day ? localDate(day) : null} onChange={(d) => setDay(d ? isoDay(d) : null)} />
      </>}
      {problem && <p className="task-offer-problem" role="alert">{problem}</p>}
      <div className="task-offer-acts">
        {made
          ? <>{onShow && <Button kind="primary" onClick={() => { onClose(); onShow({ app: 'tasks', list: made.list, task: text }); }}>Show in Tasks</Button>}<Button disabled={busy} onClick={() => void undo()}>Undo</Button></>
          : <Button kind="primary" disabled={busy || !text} onClick={() => void add()}>Add to Tasks</Button>}
      </div>
    </AnchoredPopover>
  );
}
