import { useRef, useState, type FormEvent } from 'react';
import type { ProjectHealth, ProjectInfo, ProjectPriority, ProjectStatus } from '@mobius/shared';
import { ContextMenu } from '../../common/basics/ContextMenu';
import type { ProjectsState } from '../../common/work/Projects';
import { healthName, latestUpdate, milestoneLine, PROJECT_HEALTHS, PROJECT_PRIORITIES, PROJECT_STATUSES, targetLine } from '../../common/work/projects-view';

/**
 * A space's goal at the head of its Tasks list (docs/design/spaces.md): where it stands, the day it is due, how much
 * of the list is done, and its milestones. A space's tracking lives with its tasks (the Projects app is retired). The
 * head stays one line, with only what the space uses: a status, a day and milestones not set yet, priority, the start day and the updates (how it is going, in a sentence, latest first) open
 * under "Details", and a milestone or an earlier update is renamed or deleted from its own menu.
 */
export function TasksGoal({ project, projects, done, total, now = new Date() }: { project: ProjectInfo; projects: Pick<ProjectsState, 'setDetails' | 'addMilestone' | 'editMilestone' | 'removeMilestone' | 'postUpdate' | 'removeUpdate'>; /** Tasks done, and all tasks, in the list. */ done: number; total: number; now?: Date }) {
  const due = targetLine(project.target, project.status, now);
  const milestones = project.milestones ?? [];
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [day, setDay] = useState('');
  const [details, setDetails] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string; name: string } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const latest = latestUpdate(project);
  // The updates before the latest, newest first: the history the Projects page kept.
  const earlier = (project.updates ?? []).slice(0, -1).reverse();
  const [updateMenu, setUpdateMenu] = useState<{ x: number; y: number; id: string } | null>(null);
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
  // A space with no plan yet has its name and count here, and the rest waits under Details: four quick tasks need no more.
  const planned = !!(project.status || project.target || latest || milestones.length > 0);
  // A day stays while it is typed over: a half-typed date is no date for a moment.
  const dayOf = useRef('');
  if (project.target) dayOf.current = project.id;
  return (
    <section className="tasks-goal" aria-label={`Goal of ${project.name}`}>
      <div className="tasks-goal-line">
        <span className="tasks-goal-space">{project.name}</span>
        {(details || project.status) && <select className="popup tasks-goal-status" aria-label="Status" value={project.status ?? ''} onChange={(e) => void projects.setDetails(project.id, { status: e.target.value as ProjectStatus | '' })}>
          <option value="">No status</option>
          {PROJECT_STATUSES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>}
        {(details || project.target || dayOf.current === project.id) && <label className="tasks-goal-due tasks-goal-target" data-late={due?.late || undefined}>
          <span>{due?.late ? 'Was due' : 'Due'}</span>
          {/* The day in words, with the date field lying over it: a click opens its calendar, typing changes it. */}
          <b aria-hidden="true">{due ? due.text : 'Add a day'}</b>
          <input type="date" aria-label={`Target day${due ? `, ${due.text}` : ''}${due?.late ? ', late' : ''}`} value={project.target ?? ''} onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* Typed instead. */ } }} onChange={(e) => void projects.setDetails(project.id, { target: e.target.value })} />
        </label>}
        {total > 0 && <span className="tasks-goal-progress" role="meter" aria-label="Tasks done" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={`${done} of ${total} done`}>{done} of {total} done</span>}
        <span className="tasks-goal-ends">
          {latest && !details && <span className="tasks-goal-health" data-health={latest.health} title={latest.text}>{healthName(latest.health)}</span>}
          <button type="button" className="link-btn tasks-goal-add" aria-expanded={details} onClick={() => setDetails((on) => !on)}>Details</button>
          {(details || adding || milestones.length > 0) && <button type="button" className="link-btn tasks-goal-add" aria-expanded={adding} onClick={() => setAdding((on) => !on)}>Add milestone</button>}
        </span>
      </div>
      {/* The words above say the same, so the bar is only for the eye. */}
      {total > 0 && (planned || done > 0) && <span className="tasks-goal-bar" aria-hidden="true"><i style={{ width: `${(done / total) * 100}%` }} /></span>}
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
            <button type="button" className="link-btn tasks-goal-add" title={`The list stays in Tasks. ${project.name} keeps its goal, and can use another list`} onClick={() => void projects.setDetails(project.id, { list: '' })}>Take this list out of {project.name}</button>
          </div>
          {latest && <p className="tasks-goal-update"><span className="tasks-goal-health" data-health={latest.health}>{healthName(latest.health)}</span> {latest.text}</p>}
          {earlier.length > 0 && (
            <ul className="tasks-goal-earlier" aria-label="Earlier updates">
              {earlier.map((u) => (
                <li key={u.id} onContextMenu={(e) => { e.preventDefault(); setUpdateMenu({ x: e.clientX, y: e.clientY, id: u.id }); }}>
                  <span className="tasks-goal-when">{new Date(u.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
                  <span className="tasks-goal-health" data-health={u.health}>{healthName(u.health)}</span> {u.text}
                </li>
              ))}
            </ul>
          )}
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
      {updateMenu && (
        <ContextMenu x={updateMenu.x} y={updateMenu.y} label="Update" onClose={() => setUpdateMenu(null)} items={[
          { action: 'delete', label: 'Delete update', danger: true, run: () => void projects.removeUpdate(project.id, updateMenu.id) },
        ]} />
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

/** The space a list can become the list of: one with none yet, or whose list was deleted. */
export const spaceForList = (space: ProjectInfo | null, tasks: { loaded: boolean; lists: readonly { name: string }[] }): ProjectInfo | null =>
  space && (!space.list || (tasks.loaded && !tasks.lists.some((l) => l.name === space.list))) ? space : null;

/** In a space that has no Tasks list yet, the list on screen can become the one that holds its work. */
export function TasksGoalOffer({ space, onUse }: { space: string; onUse: () => void }) {
  return <button type="button" className="side-space tasks-goal-offer" title={`Keep ${space}'s goal, target day and milestones at the head of this list`} onClick={onUse}>Use this list for {space}</button>;
}
