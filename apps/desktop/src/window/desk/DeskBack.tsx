import { useState, type ReactNode } from 'react';
import { appName } from '../../apps';
import { Menu, PointMenu, type MenuEntry } from '../../ui';
import { useStepBackOf } from '../../ui/bar-own';
import { waysChoice } from '../spaces/useWays';
import { DeskIcon } from './DeskParts';
import { needWords, openIn } from './desk-view';
import type { WithRequests } from '../useRequests';
import './desk.css';

/** What the page icon in an app lists first, before what is done to the page: the other things open in the space, the space itself, and finding any other. */
export function deskPlaces(w: WithRequests, keys?: string, findKeys?: string): MenuEntry[] {
  const { spaceInfo, work, workProjects, space, chooseWork, stepDesk, openLauncher, settingsOpen } = w;
  const others = openIn(work.tabs, workProjects, space).filter((t) => settingsOpen || t.tab !== work.active).slice(0, ALSO_OPEN);
  return [
    ...others.map((t, i): MenuEntry => ({ ...(i === 0 ? { heading: 'Also open' } : {}), label: `${t.label || appName(t.app)}${t.away ? ', in its own window' : ''}`, icon: <DeskIcon app={t.app} size={18} />, run: () => chooseWork(t.tab!) })),
    { label: spaceInfo ? `Go to ${spaceInfo.name}` : 'Go to the Desk', separated: true, run: stepDesk, ...(keys ? { keys } : {}) },
    { label: 'Find or open…', run: () => openLauncher(true), ...(findKeys ? { keys: findKeys } : {}) },
  ];
}
/** How many it names; the rest are on the Desk, a row below. */
const ALSO_OPEN = 5;

/**
 * At the top left of every app while the Desk is on: back to the space, by its name, and beside it an arrow that lists
 * what is open there, so going from one thing to another needs neither the keys nor the Desk between. While the space is
 * tried two ways, which of them the app shows is said here, and changed.
 */
export function DeskBack({ w, waiting, keys, findKeys, menu, page }: { w: WithRequests; /** In an app, the page icon and its menu: the button is then an arrow alone, and that menu has what is open. */ page?: ReactNode; /** How many things wait for the person. */ waiting: number; /** The keys that step back, and that find. */ keys?: string; findKeys?: string; /** What is for all of Mobius, on the right button. */ menu: readonly MenuEntry[] }) {
  const { spaceInfo, work, workProjects, space, chooseWork, stepDesk, openLauncher, settingsOpen, app } = w;
  const ways = waysChoice(w.ways);
  const own = useStepBackOf(settingsOpen ? 'settings' : app);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const name = spaceInfo?.name ?? 'Desk';
  const needs = needWords(waiting);
  const back = own ?? { label: name, run: stepDesk };
  const entries: MenuEntry[] = [
    ...(own ? [{ label: `Back to ${name}`, run: stepDesk, ...(keys ? { keys } : {}) }] : []),
    ...openIn(work.tabs, workProjects, space).map((t, i): MenuEntry => ({ ...(own && i === 0 ? { separated: true } : {}), label: `${t.label || appName(t.app)}${t.away ? ', in its own window' : ''}`, icon: <DeskIcon app={t.app} size={18} />, checked: !settingsOpen && t.tab === work.active, run: () => chooseWork(t.tab!) })),
    { label: 'Find or open…', separated: true, run: () => openLauncher(true), ...(findKeys ? { keys: findKeys } : {}) },
  ];
  return (<>
    <div className="dk-back" data-tauri-drag-region data-page={page ? '' : undefined} role="group" aria-label={name} onContextMenu={(e) => { e.preventDefault(); setAt({ x: e.clientX, y: e.clientY }); }}>
      <button type="button" className="dk-back-to" aria-label={`Back to ${back.label}${needs ? `. ${needs}` : ''}`} title={`Back to ${back.label}${keys && !own ? ` (${keys})` : ''}`} onClick={back.run}>
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M11 4 6 9l5 5" /></svg>{!page && <span>{back.label}</span>}{waiting > 0 && <i aria-hidden="true" />}
      </button>
      {page ?? <Menu label={`Open in ${name}`} entries={entries} trigger={<button type="button" className="dk-back-list" aria-label={`Open in ${name}`} title={`What is open ${space ? `in ${name}` : 'on the Desk'}`}><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 7.500 9 11.500l4-4" /></svg></button>} />}
      {at && <PointMenu x={at.x} y={at.y} label="Mobius" entries={menu} onClose={() => setAt(null)} />}
    </div>
    {ways && !settingsOpen && (
      <Menu label="Which way every app shows" entries={ways.choices.map((c) => ({ label: c.label, checked: c.value === ways.value, run: () => ways.choose(c.value) }))}
        trigger={<button type="button" className="dk-way" aria-label={`Every app shows “${ways.choices.find((c) => c.value === ways.value)!.label}”`} title="Which way every app shows"><span>{ways.choices.find((c) => c.value === ways.value)!.label}</span><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 7.500 9 11.500l4-4" /></svg></button>} />
    )}
  </>);
}
