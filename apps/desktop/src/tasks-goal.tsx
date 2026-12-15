import { useState, type FormEvent } from 'react';
import type { ProjectHealth, ProjectInfo, ProjectPriority, ProjectStatus } from '@mobius/shared';
import { ContextMenu } from './ContextMenu';
import type { ProjectsState } from './Projects';
import { healthName, latestUpdate, milestoneLine, PROJECT_HEALTHS, PROJECT_PRIORITIES, PROJECT_STATUSES, targetLine } from './projects-view';

/**
 * A space's goal at the head of its Tasks list (docs/design/spaces.md): where it stands, the day it is due, how much
 * of the list is done, and its milestones. A project's tracking lives with its tasks; the Projects app's page says
 * the same things until it is retired. The head stays one line: priority, the start day and the latest update (how it
 * is going, in a sentence) open under "Details", and a milestone is renamed or deleted from its own menu.
 */
export function TasksGoal({ project, projects, done, total, now = new Date() }: { project: ProjectInfo; projects: Pick<ProjectsState, 'setDetails' | 'addMilestone' | 'editMilestone' | 'removeMilestone' | 'postUpdate'>; /** Tasks done, and all tasks, in the list. */ done: number; total: number; now?: Date }) {
  const due = targetLine(project.target, project.status, now);
  const milestones = project.milestones ?? [];
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [day, setDay] = useState('');
  const [details, setDetails] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string; name: string } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const latest = latestUpdate(project);
  const [posting, setPosting] = useState(false);
  const [health, setHealth] = useState<ProjectHealth>(latest?.health ?? 'on_track');
  const [words, setWords] = useState('');
  const post = (e: FormEvent) => {
    e.preventDefault();
    if (!words.trim()) return;
    void projects.postUpdate(project.id, { health, text: words.trim(), done, total }).then((ok) => { if (ok) { setWords(''); setPosting(false); } });
  };
  const rename = (e: FormEvent) => {
    e.preventDefault();
    if (!renaming) return;
    const to = renaming.name.trim();
    if (to) void projects.editMilestone(project.id, renaming.id, { name: to });
    setRenaming(null);
  };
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
        <span className="tasks-goal-ends">
          {latest && !details && <span className="tasks-goal-health" data-health={latest.health} title={latest.text}>{healthName(latest.health)}</span>}
          <button type="button" className="link-btn tasks-goal-add" aria-expanded={details} onClick={() => setDetails((on) => !on)}>Details</button>
          <button type="button" className="link-btn tasks-goal-add" aria-expanded={adding} onClick={() => setAdding((on) => !on)}>Add milestone</button>
        </span>
      </div>
      {details && (
        <div className="tasks-goal-more">
          <div className="tasks-goal-line">
            <select className="popup" aria-label="Priority" value={project.priority ?? ''} onChange={(e) => void projects.setDetails(project.id, { priority: e.target.value as ProjectPriority | '' })}>
              <option value="">No priority</option>
              {PROJECT_PRIORITIES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <label className="tasks-goal-due">
              <span>Starts</span>
              <input type="date" aria-label="Start day" value={project.start ?? ''} onChange={(e) => void projects.setDetails(project.id, { start: e.target.value })} />
            </label>
            {!posting && <button type="button" className="link-btn tasks-goal-add" onClick={() => setPosting(true)}>Post update</button>}
          </div>
          {latest && <p className="tasks-goal-update"><span className="tasks-goal-health" data-health={latest.health}>{healthName(latest.health)}</span> {latest.text}</p>}
          {posting && (
            <form className="tasks-goal-new" onSubmit={post}>
              <select className="popup" aria-label="How it is going" value={health} onChange={(e) => setHealth(e.target.value as ProjectHealth)}>
                {PROJECT_HEALTHS.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
              <input autoFocus aria-label="Update" placeholder="How it is going, in a sentence" value={words} maxLength={2000} onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setPosting(false); }} />
              <button type="submit" className="btn">Post</button>
            </form>
          )}
        </div>
      )}
      {milestones.length > 0 && (
        <ul className="tasks-goal-milestones" aria-label="Milestones">
          {milestones.map((m) => {
            const when = milestoneLine(m, now);
            return (
              <li key={m.id} data-done={m.done || undefined} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, id: m.id, name: m.name }); }}>
                {renaming?.id === m.id ? (
                  <form className="tasks-goal-rename" onSubmit={rename}>
                    <input autoFocus onFocus={(e) => e.currentTarget.select()} aria-label="Milestone name" value={renaming.name} maxLength={80} onChange={(e) => setRenaming({ id: m.id, name: e.target.value })} onBlur={() => setRenaming(null)} onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} />
                  </form>
                ) : (
                  <label>
                    <input type="checkbox" aria-label={`${m.name} reached`} checked={m.done} onChange={(e) => void projects.editMilestone(project.id, m.id, { done: e.target.checked })} />
                    <span className="tasks-goal-milestone">{m.name}</span>
                  </label>
                )}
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
      {menu && (
        <ContextMenu x={menu.x} y={menu.y} label={menu.name} onClose={() => setMenu(null)} items={[
          { action: 'rename', label: 'Rename', run: () => setRenaming({ id: menu.id, name: menu.name }) },
          { action: 'delete', label: 'Delete milestone', danger: true, separated: true, run: () => void projects.removeMilestone(project.id, menu.id) },
        ]} />
      )}
    </section>
  );
}

/** In a space that has no Tasks list yet, the list on screen can become the one that holds its work. */
export function TasksGoalOffer({ space, onUse }: { space: string; onUse: () => void }) {
  return <button type="button" className="side-space tasks-goal-offer" title={`Keep ${space}'s goal, target day and milestones at the head of this list`} onClick={onUse}>Use this list for {space}</button>;
}
