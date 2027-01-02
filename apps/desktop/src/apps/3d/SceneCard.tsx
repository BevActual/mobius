import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Menu, barIcon, useOneBarShell, type MenuEntry } from '../../ui';

/** What the cards over the view are made of: a row of icons to go between a thing's settings, and the card of what is in the scene. */
export interface CardTab { id: string; label: string; icon: ReactNode }

/** What a card shows now, as icons. Kept at the side, an object's settings stand under one another and this row is not drawn. */
export function CardTabs({ label, tabs, now, onTab, more }: { label: string; tabs: readonly CardTab[]; now: string; onTab: (id: string) => void; /** What is done to it, behind the last one. */ more?: readonly MenuEntry[] }) {
  const along = (e: KeyboardEvent<HTMLElement>, i: number) => {
    const by = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    const to = (i + by + tabs.length) % tabs.length;
    onTab(tabs[to]!.id);
    e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
  };
  const row = useRef<HTMLDivElement>(null);
  // Its name is the card's heading: the field to change it comes up only when it is asked for (three-d-app.css).
  const naming: MenuEntry = { label: 'Rename', run: () => requestAnimationFrame(() => { const field = row.current?.parentElement?.querySelector<HTMLInputElement>('.scene-title input'); field?.focus(); field?.select(); }) };
  return (
    <div ref={row} className="scene-card-tabs">
      <div role="radiogroup" aria-label={label}>
        {tabs.map((t, i) => <button key={t.id} type="button" role="radio" aria-checked={t.id === now} aria-label={t.label} title={t.label} tabIndex={t.id === now ? 0 : -1} onClick={() => onTab(t.id)} onKeyDown={(e) => along(e, i)}>{t.icon}</button>)}
      </div>
      {more && <Menu label="More" entries={[naming, ...more]} trigger={<button type="button" aria-label="More" title="More: name it, copy it, group it, take it away">{MORE}</button>} />}
    </div>
  );
}
const MORE = barIcon('', <><circle cx="5" cy="10" r=".8" /><circle cx="10" cy="10" r=".8" /><circle cx="15" cy="10" r=".8" /></>);

/** Where the list of what is in the scene is: a small card over the view, a column kept at its side, or put away. */
export type ObjectsAt = 'card' | 'side' | 'away';
const KEY = 'mobius.scene.objects', NARROW = 1000;
export function useObjectsAt(): [ObjectsAt, (at: ObjectsAt) => void] {
  const [at, setAt] = useState<ObjectsAt>(() => {
    let kept: string | null = null;
    try { kept = window.localStorage.getItem(KEY); } catch { /* Nothing kept. */ }
    return kept === 'side' ? 'side' : window.innerWidth < NARROW || kept === 'away' ? 'away' : 'card';
  });
  return [at, (next) => { setAt(next); try { window.localStorage.setItem(KEY, next); } catch { /* Not kept. */ } }];
}

/** The list as a card at the view's corner. The card of what is chosen ends above it. */
export function ObjectsCard({ children, add, more, onKeep }: { children: ReactNode; add: readonly MenuEntry[]; more: readonly MenuEntry[]; onKeep: () => void }) {
  const box = useRef<HTMLElement>(null), panels = useOneBarShell().panels;
  useEffect(() => {
    const el = box.current, app = el?.closest<HTMLElement>('.app'); if (!el || !app) return undefined;
    const tell = () => app.style.setProperty('--scene-objects-h', `${el.offsetHeight}px`), watch = new ResizeObserver(tell);
    watch.observe(el); tell();
    return () => { watch.disconnect(); app.style.removeProperty('--scene-objects-h'); };
  }, []);
  const entries: MenuEntry[] = [{ label: 'Every tool', detail: 'Build, look, animate and render, each by name', run: () => panels?.toggle('tools') }, ...more];
  return (
    <aside ref={box} className="scene-objects-card" aria-label="Objects">
      {children}
      <footer>
        <Menu label="Add something" entries={add} trigger={<button type="button" className="scene-card-add" aria-label="Add something">{barIcon('M10 4.500v11M4.500 10h11')}<span>Add</span></button>} />
        <Menu label="More" entries={entries} trigger={<button type="button" className="head-icon" aria-label="More" title="Every tool, and the light">{MORE}</button>} />
        <button type="button" className="head-icon" aria-label="Keep the objects at the side" title="Keep them at the side" onClick={onKeep}>{barIcon('M12 4.500v11', <rect x="3.500" y="4.500" width="13" height="11" rx="2" />)}</button>
      </footer>
    </aside>
  );
}
