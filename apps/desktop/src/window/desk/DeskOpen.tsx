import { givesOf, useIn } from '../../common/between/handing';
import { workParcel } from './work-parcel';
import { useState } from 'react';
import { appName } from '../../apps';
import { relativeTime } from '../../common/time/relative-time';
import { Menu, PointMenu, type MenuEntry } from '../../ui';
import { ThingCard, ThingRow } from './DeskOverview';
import { Dots, thingName } from './DeskParts';
import { countsOf, type DeskThing } from './desk-view';
import type { DeskWindow } from './DeskLayer';

/** Most things one count's list names; finding (the field) reaches the rest. */
const LISTED = 15;

/** Open: what is open in the space as cards or, for many, as lines; pinned first, then one line for the rest of what it holds. */
export function DeskOpen({ w, space, name, things, also, open, rows }: { rows: boolean; w: DeskWindow; space: string; name: string; things: readonly DeskThing[]; also: readonly DeskThing[]; open: (t: DeskThing) => void }) {
  const { workProjects, setWorkGroup, closeWork, conversation, workMarks } = w;
  const [menu, setMenu] = useState<{ x: number; y: number; thing: DeskThing } | null>(null);
  /** A thread is the space's own, not only its tab: the space's rules count in it, and what it holds is read there. */
  const put = (t: DeskThing, into: string) => {
    setWorkGroup(t.tab!, into);
    if (t.conversation) void (into ? w.projects.addThread(into, t.conversation) : w.projects.removeThread(space, t.conversation));
  };
  const entries = (t: DeskThing): MenuEntry[] => t.tab === undefined ? [] : [
    { label: t.pinned ? 'Unpin' : 'Pin first', run: () => w.pinWork(t.tab!, !t.pinned) },
    ...workProjects.filter((p) => p.id !== space).map((p, i) => ({ label: `Put in ${p.name}`, separated: i === 0, run: () => put(t, p.id) })),
    ...(space ? [{ label: `Take out of ${name}`, run: () => put(t, '') }] : []),
    ...(t.path && givesOf(t.path).length ? [{ label: 'Use in…', separated: true, run: () => useIn([workParcel(t.path!, t.label || undefined)]) }] : []),
    { label: 'Close', separated: true, run: () => closeWork(t.tab!) },
  ];
  const markOf = (t: DeskThing) => (t.tab === undefined ? undefined : workMarks.get(t.tab));
  const needsYou = (t: DeskThing) => (t.conversation ? (conversation.list.find((c) => c.id === t.conversation)?.waiting ?? 0) > 0 : markOf(t)?.mark === 'waiting' && markOf(t)!.own);
  /** Mobius was in its app since it was last looked at, and nothing there waits for an answer: only said when this is the one it can be. */
  const changed = (t: DeskThing) => { const m = markOf(t); return !t.conversation && m?.mark === 'waiting' && !m.own && things.filter((o) => o.app === t.app).length === 1; };
  /** Threads can begin with the same words: when each was last used tells them apart. */
  const when = (t: DeskThing) => { const c = t.conversation ? conversation.list.find((l) => l.id === t.conversation) : undefined; return c ? { detail: relativeTime(c.updated_ms, Date.now()) } : {}; };
  const counts = countsOf(also);
  const Thing = rows ? ThingRow : ThingCard;
  return (
    <>
      {things.length > 0 ? (
        <ul className={rows ? 'dk-lines' : 'dk-grid'} aria-label={`Open in ${name}`}>
          {things.map((t) => (
            <li key={t.key} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, thing: t }); }}
              onKeyDown={(e) => { if (e.key === 'Delete' && t.tab && !t.pinned) { e.preventDefault(); closeWork(t.tab); } }}>
              <Thing thing={t} w={w} open={() => open(t)} mark={needsYou(t) ? <span className="dk-waits">Needs you</span> : changed(t) ? <span className="dk-changed">Changed</span> : undefined}>
                <Menu label={`More for ${thingName(t)}`} align="end" entries={entries(t)} trigger={<button type="button" className="dk-dots" aria-label={`More for ${thingName(t)}`}><Dots /></button>} />
              </Thing>
            </li>
          ))}
        </ul>
      ) : <p className="dk-nothing" data-fades>Nothing is open {space ? `in ${name}` : 'on the Desk'}. Open an app below, or find something.</p>}
      {counts.length > 0 && (
        <p className="dk-also" data-fades>
          <span>Also {space ? `in ${name}` : 'on the Desk'}</span>
          {counts.map((c) => <Menu key={c.app} label={c.words} side="top" entries={c.things.slice(0, LISTED).map((t) => ({ label: t.label || appName(t.app), ...when(t), run: () => open(t) }))} trigger={<button type="button" className="dk-quiet">{c.words}</button>} />)}
        </p>
      )}
      {menu && <PointMenu x={menu.x} y={menu.y} label={`More for ${thingName(menu.thing)}`} entries={entries(menu.thing)} onClose={() => setMenu(null)} />}
    </>
  );
}
