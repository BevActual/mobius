import { useState, type FormEvent } from 'react';
import type { ProjectInfo, ProjectStatus } from '@mobius/shared';
import type { ProjectsState } from './Projects';
import { milestoneLine, PROJECT_STATUSES, targetLine } from './projects-view';

/**
 * A space's goal at the head of its Tasks list (docs/design/spaces.md): where it stands, the day it is due, how much
 * of the list is done, and its milestones. A project's tracking lives with its tasks; the Projects app's page says
 * the same things until it is retired.
 */
export function TasksGoal({ project, projects, done, total, now = new Date() }: { project: ProjectInfo; projects: Pick<ProjectsState, 'setDetails' | 'addMilestone' | 'editMilestone'>; /** Tasks done, and all tasks, in the list. */ done: number; total: number; now?: Date }) {
  const due = targetLine(project.target, project.status, now);
  const milestones = project.milestones ?? [];
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [day, setDay] = useState('');
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    void projects.addMilestone(project.id, name, day || undefined).then((ok) => { if (ok) { setName(''); setDay(''); setAdding(false); } });
  };
  return (
    <section className="tasks-goal" aria-label={`Goal of ${project.name}`}>
      <div className="tasks-goal-line">
        <span className="tasks-goal-space">{project.name}</span>
        <select className="popup tasks-goal-status" aria-label="Status" value={project.status ?? ''} onChange={(e) => void projects.setDetails(project.id, { status: e.target.value as ProjectStatus | '' })}>
          <option value="">No status</option>
          {PROJECT_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <label className="tasks-goal-due" data-late={due?.late || undefined}>
          <span>{due?.late ? 'Was due' : 'Due'}</span>
          <input type="date" aria-label={`Target day${due ? `, ${due.text}` : ''}${due?.late ? ', late' : ''}`} value={project.target ?? ''} onChange={(e) => void projects.setDetails(project.id, { target: e.target.value })} />
        </label>
        {total > 0 && <span className="tasks-goal-progress" role="meter" aria-label="Tasks done" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={`${done} of ${total} done`}>{done} of {total} done</span>}
        <button type="button" className="link-btn tasks-goal-add" aria-expanded={adding} onClick={() => setAdding((on) => !on)}>Add milestone</button>
      </div>
      {milestones.length > 0 && (
        <ul className="tasks-goal-milestones" aria-label="Milestones">
          {milestones.map((m) => {
            const when = milestoneLine(m, now);
            return (
              <li key={m.id} data-done={m.done || undefined}>
                <label>
                  <input type="checkbox" aria-label={`${m.name} reached`} checked={m.done} onChange={(e) => void projects.editMilestone(project.id, m.id, { done: e.target.checked })} />
                  <span className="tasks-goal-milestone">{m.name}</span>
                </label>
                {when && <span className="tasks-goal-when" data-late={when.late || undefined}>{when.text}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {adding && (
        <form className="tasks-goal-new" onSubmit={add}>
          <input autoFocus aria-label="Milestone name" placeholder="Milestone name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setAdding(false); }} />
          <input type="date" aria-label="Milestone day" value={day} onChange={(e) => setDay(e.target.value)} />
          <button type="submit" className="btn">Add</button>
        </form>
      )}
    </section>
  );
}
