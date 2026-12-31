import { useState } from 'react';
import { appName } from '../../apps';
import { Menu, PointMenu, type MenuEntry } from '../../ui';
import { useStepBackOf } from '../../ui/bar-own';
import { DeskIcon } from './DeskParts';
import { needWords, openIn } from './desk-view';
import type { WithRequests } from '../useRequests';
import './desk.css';

/**
 * At the top left of every app while the Desk is on: back to the space, by its name, and beside it an arrow that lists
 * what is open there, so going from one thing to another needs neither the keys nor the Desk between.
 */
export function DeskBack({ w, waiting, keys, findKeys, menu }: { w: WithRequests; /** How many things wait for the person. */ waiting: number; /** The keys that step back, and that find. */ keys?: string; findKeys?: string; /** What is for all of Mobius, on the right button. */ menu: readonly MenuEntry[] }) {
  const { spaceInfo, work, workProjects, space, chooseWork, stepDesk, openLauncher, settingsOpen, app } = w;
  const own = useStepBackOf(settingsOpen ? 'settings' : app);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const name = spaceInfo?.name ?? 'Desk';
  const needs = needWords(waiting);
  const back = own ?? { label: name, run: stepDesk };
  const entries: MenuEntry[] = [
    ...(own ? [{ label: `Back to ${name}`, run: stepDesk, ...(keys ? { keys } : {}) }] : []),
    ...openIn(work.tabs, workProjects, space).map((t, i): MenuEntry => ({ ...(own && i === 0 ? { separated: true } : {}), label: t.label || appName(t.app), icon: <DeskIcon app={t.app} size={18} />, checked: !settingsOpen && t.tab === work.active, run: () => chooseWork(t.tab!) })),
    { label: 'Find or open…', separated: true, run: () => openLauncher(true), ...(findKeys ? { keys: findKeys } : {}) },
  ];
  return (
    <div className="dk-back" role="group" aria-label="The Desk" onContextMenu={(e) => { e.preventDefault(); setAt({ x: e.clientX, y: e.clientY }); }}>
      <button type="button" className="dk-back-to" aria-label={`Back to ${back.label}${needs ? `. ${needs}` : ''}`} title={`Back to ${back.label}${keys && !own ? ` (${keys})` : ''}`} onClick={back.run}>
        <svg viewBox="0 0 18 18" aria-hidden="true"><path d="M11 4 6 9l5 5" /></svg><span>{back.label}</span>{waiting > 0 && <i aria-hidden="true" />}
      </button>
      <Menu label={`Open in ${name}`} entries={entries} trigger={<button type="button" className="dk-back-list" aria-label={`Open in ${name}`} title={`What is open ${space ? `in ${name}` : 'on the Desk'}`}><svg viewBox="0 0 18 18" aria-hidden="true"><path d="M5 7.500 9 11.500l4-4" /></svg></button>} />
      {at && <PointMenu x={at.x} y={at.y} label="Mobius" entries={menu} onClose={() => setAt(null)} />}
    </div>
  );
}
