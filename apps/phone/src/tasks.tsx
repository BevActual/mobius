/** Tasks on a phone: today between its events, a press that ticks, and a sentence that adds. */
import { useState } from 'react';
import type { PhoneTask, PhoneTasks } from '@mobius/shared';
import { Bar, Field, From, heldFor, Lead, local, Over, time, useHere, useSee } from './here';
import { Icon } from './icons';

const VIEWS = [['today', 'Today'], ['scheduled', 'Upcoming'], ['all', 'Anytime']] as const;

export function Tasks({ view: first = 'today' }: { view?: string | undefined }) {
  const { open, act, say, held } = useHere();
  const [view, setView] = useState(first), [choosing, setChoosing] = useState(false);
  const see = useSee<PhoneTasks>({ kind: 'look', at: 'tasks', view }), t = see.value;
  const adding = heldFor(held, (d) => d.act === 'task');
  /** Ticked here and not yet done on the computer. */
  const doneOf = (x: PhoneTask) => { const w = heldFor(held, (d) => d.act === 'tick' && d.list === x.list && d.text === x.text).at(-1); return w && w.doing.act === 'tick' ? w.doing.done : x.done; };
  const tick = async (x: PhoneTask) => {
    const done = !doneOf(x);
    if (t) see.set({ ...t, left: Math.max(0, t.left + (done ? -1 : 1)), groups: t.groups.map((g) => ({ ...g, rows: g.rows.map((r) => ('task' in r && r.task === x ? { task: { ...x, done } } : r)) })) });
    navigator.vibrate?.(8);
    await act({ act: 'tick', list: x.list, line: x.line, text: x.text, done }, 'tasks', x.text);
  };
  const add = async (text: string) => { const did = await act({ act: 'task', text, view }, 'tasks', text); if (did) say(did.said); };
  const name = t?.name ?? VIEWS.find(([v]) => v === view)?.[1] ?? view.replace(/^list:/, '');
  return (
    <main className="screen">
      <Bar name={name} onName={() => setChoosing(true)} action={{ icon: 'search', label: 'Find in Tasks', run: () => open({ at: 'find', app: 'tasks' }) }} about={{ app: 'tasks', ...(view.startsWith('list:') ? { id: view.slice(5) } : {}) }} />
      <div className="page grow">
        {t && <div className="big-name start"><h1>{name}</h1><span>{t.left > 0 ? `${t.left} left` : ''}</span></div>}
        <From see={see} />
        {adding.length > 0 && <ul>{adding.map((w) => <li key={w.id} className="task"><span className="ring" data-waits><Icon name="clock" size={15} /></span><span className="two"><b>{w.title}</b><span>{w.problem ?? 'Added when your computer is on'}</span></span></li>)}</ul>}
        {t?.groups.map((g, i) => <section key={`${g.title}${i}`} aria-label={g.title || name}>{g.title && <h2 className="small">{g.title}</h2>}<ul>{g.rows.map((r, j) => ('event' in r ? <li key={j} className="task-event"><time>{r.event.start.length > 10 ? time(local(r.event.start)).replace(/\s?[AP]M$/i, '') : 'All day'}</time><span>{r.event.title}</span></li>
          : <li key={`${r.task.list}${r.task.line}`} className="task" data-done={doneOf(r.task) || undefined}><button type="button" role="checkbox" aria-checked={doneOf(r.task)} aria-label={r.task.text} className="ring" data-color={r.task.late ? 'late' : r.task.color} onClick={() => void tick(r.task)}>{doneOf(r.task) && <Icon name="check" size={16} />}</button><span className="two"><b>{r.task.text}</b>{r.task.note && !doneOf(r.task) && <span data-late={r.task.late || undefined}>{r.task.note}</span>}</span></li>))}</ul></section>)}
        {t && t.groups.length === 0 && adding.length === 0 && <p className="none">{view === 'today' ? 'Nothing for today.' : 'Nothing here.'}</p>}
      </div>
      <div className="foot"><Field hint="Call the bank tomorrow at 9" lead={<Lead icon="plus" />} onText={(x) => void add(x)} onVoice={() => open({ at: 'voice', then: { act: 'task', view } })} /></div>
      {choosing && <Over label="Lists" className="between" onClose={() => setChoosing(false)}><ul>{VIEWS.map(([v, n]) => <li key={v}><button type="button" aria-current={v === view || undefined} onClick={() => { setView(v); setChoosing(false); }}><span className="two"><b>{n}</b></span></button></li>)}</ul>{(t?.lists.length ?? 0) > 0 && <><h2>Lists</h2><ul>{t!.lists.map((l) => <li key={l}><button type="button" aria-current={view === `list:${l}` || undefined} onClick={() => { setView(`list:${l}`); setChoosing(false); }}><span className="two"><b>{l}</b></span></button></li>)}</ul></>}</Over>}
    </main>
  );
}
