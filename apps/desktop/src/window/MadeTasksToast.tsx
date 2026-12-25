import { useEffect, useState } from 'react';
import { TASKS_MADE, type MadeTasks } from '../common/time/make-tasks';
import { UndoToast } from '../ui';

const SHOWN_MS = 8000;

/** The one line for tasks made from any app (make-tasks.ts `offerUndo`), with Undo for all of them. `onOpen` shows their list; left out in Tasks. */
export function MadeTasksToast({ onOpen }: { onOpen?: (list: string) => void }) {
  const [made, setMade] = useState<MadeTasks | null>(null);
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    const show = (e: Event) => { setProblem(false); setMade((e as CustomEvent<MadeTasks>).detail); };
    window.addEventListener(TASKS_MADE, show);
    return () => window.removeEventListener(TASKS_MADE, show);
  }, []);
  useEffect(() => {
    if (!made) return undefined;
    const t = window.setTimeout(() => setMade(null), SHOWN_MS);
    return () => window.clearTimeout(t);
  }, [made, problem]);
  if (!made) return null;
  const undo = async () => { if (await made.undo()) setMade(null); else setProblem(true); };
  return <UndoToast text={problem ? 'Not every task could be taken out. Look in Tasks.' : made.words} {...(made.added.length && !problem ? { onUndo: () => void undo(), ...(onOpen ? { onOpen: () => { setMade(null); onOpen(made.list); } } : {}) } : {})} onDismiss={() => setMade(null)} />;
}
