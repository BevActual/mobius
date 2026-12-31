import { useState, type ReactNode } from 'react';
import type { WorkTab, WorkTabsSpec } from './AppFrame';
import { PointMenu, type MenuEntry } from './Menu';
import { ProfileButton } from './ProfileButton';
import { Segmented } from './Segmented';

/** What open work offers, the same wherever it is listed: as names (AppFrame's WorkTabs) or as app icons (WorkTiles). */

/** The space the open work is listed for, or null for Everything. */
export const spaceOf = (work: WorkTabsSpec) => work.groups?.find((g) => g.id === work.space) ?? null;

/** A tab's own menu. `order` is where the tab may be moved to; left out where the order is not the person's to set. */
export function tabEntries(work: WorkTabsSpec, t: WorkTab, side: boolean, order?: { at: number; first: number; last: number; count: number; move: (to: number) => void; right: boolean }): MenuEntry[] {
  return [
    { label: 'Close', run: () => work.close(t.id), ...(work.closeKeys ? { keys: work.closeKeys } : {}) },
    t.pinned ? { label: 'Unpin', run: () => work.pin(t.id, false) } : { label: 'Pin', run: () => work.pin(t.id, true) },
    ...(work.openInWindow && !t.away && !t.stays ? [{ label: 'Open in new window', run: () => work.openInWindow!(t.id) }] : []),
    ...(work.toMain ? [{ label: 'Move to main window', run: () => work.toMain!(t.id) }] : []),
    ...(work.openElsewhere && work.elsewhere?.(t.id) ? [{ label: 'Open in your usual browser', run: () => work.openElsewhere!(t.id) }] : []),
    { label: 'Close other tabs', run: () => work.closeBut(t.id, false), disabled: work.tabs.length < 2, separated: true },
    ...(order ? [
      // Listed by project, "to the right" and the ends are within the tab's own group, which the row does not have.
      ...(order.right ? [{ label: 'Close tabs to the right', run: () => work.closeBut(t.id, true), disabled: order.at === order.count - 1 }] : []),
      { label: 'Move to the start', run: () => order.move(order.first), disabled: order.at === order.first, separated: true },
      { label: 'Move to the end', run: () => order.move(order.last), disabled: order.at === order.last },
    ] : []),
    ...(side && work.setGroup ? (work.groups ?? []).slice(0, 8).map((g, n): MenuEntry => ({ label: `In ${g.name}`, checked: t.group === g.id, run: () => work.setGroup!(t.id, t.group === g.id ? '' : g.id), ...(n === 0 ? { separated: true } : {}) })) : []),
    // With no space yet there is no switcher to make the first one from.
    ...(side && work.newSpace && !work.groups?.length ? [{ label: 'New space…', separated: true, run: work.newSpace } satisfies MenuEntry] : []),
    { label: 'Reopen closed tab', run: () => work.reopen?.(), disabled: !work.reopen, keys: 'Ctrl+Shift+T', separated: true },
  ];
}

/** The head of the open work at the left: the space it lists, and the profile when there is more than one. */
export function WorkHead({ work, quiet = false, children }: { work: WorkTabsSpec; /** Buttons at the row's end. */ children?: ReactNode; /** No space switcher until there is a space to switch to. */ quiet?: boolean }) {
  const [spaces, setSpaces] = useState<{ x: number; y: number } | null>(null);
  const space = spaceOf(work);
  const switcher = work.setSpace && !(quiet && !work.groups?.length);
  if (!switcher && !work.manageProfiles && !children) return null;
  return <>
    <div className="work-head">
      {switcher && (
        <button type="button" className="work-space" aria-haspopup="menu" aria-expanded={spaces !== null} aria-label={`Space: ${space?.name ?? 'Everything'}`} title="The space this list shows. Everything lists every tab, by space."
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setSpaces({ x: r.left, y: r.bottom + 2 }); }}>
          <span className="work-space-name">{space?.name ?? 'Everything'}</span><svg className="work-space-open" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      )}
      {!switcher && children && <span className="work-head-name">Open</span>}
      {work.manageProfiles && <ProfileButton onManage={work.manageProfiles} />}
      {children}
      {spaces && work.setSpace && (
        <PointMenu x={spaces.x} y={spaces.y} label="Spaces" onClose={() => setSpaces(null)} entries={[
          { label: 'Everything', checked: !space, run: () => work.setSpace!('') },
          ...(work.groups ?? []).map((g, n): MenuEntry => ({ label: g.name, checked: space?.id === g.id, run: () => work.setSpace!(g.id), ...(n === 0 ? { separated: true } : {}) })),
          ...(work.newSpace ? [{ label: 'New space…', separated: true, run: work.newSpace } satisfies MenuEntry] : []),
          ...(space && work.spaceSettings ? [{ label: 'Space settings…', run: work.spaceSettings } satisfies MenuEntry] : []),
        ]} />
      )}
    </div>
    {work.ways && <div className="work-ways"><Segmented wide label="Which way every app shows" choices={work.ways.choices} value={work.ways.value} onChange={work.ways.choose} /></div>}
  </>;
}

/** What the space showing holds that is not open, and an offer to add what is on screen when it is not the space's. */
export function WorkSpaceRest({ work }: { work: WorkTabsSpec }) {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const space = spaceOf(work);
  if (!space) return null;
  const kept = work.kept ?? [];
  const at = menu ? kept.find((k) => k.id === menu.id) ?? null : null;
  const outside = work.tabs.find((t) => !t.apart && t.id === work.active && t.group !== space.id && !(t.pinned && !t.group)) ?? null;
  return <>
    {outside && work.setGroup && <button type="button" className="work-space-add" title={`List ${outside.label} in ${space.name}`} onClick={() => work.setGroup!(outside.id, space.id)}>Add to {space.name}</button>}
    {kept.length > 0 && (
      <ul className="work-kept" aria-label={`Also in ${space.name}`}>
        {kept.map((k) => (
          <li key={k.id}>
            <button type="button" className="work-kept-row" title={[k.label, k.app && k.app !== k.label ? k.app : '', `In ${space.name}, not open`].filter(Boolean).join(' · ')} onClick={() => work.openKept?.(k.id)}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ id: k.id, x: e.clientX, y: e.clientY }); }}>
              {k.icon}<span className="work-tab-label">{k.label}</span>
            </button>
          </li>
        ))}
      </ul>
    )}
    {at && menu && (
      <PointMenu x={menu.x} y={menu.y} label={`${at.label} in ${space.name}`} onClose={() => setMenu(null)} entries={[
        { label: 'Open', run: () => work.openKept?.(at.id) },
        { label: `Remove from ${space.name}`, run: () => work.removeKept?.(at.id), separated: true },
      ]} />
    )}
  </>;
}
