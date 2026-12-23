import { useState, type ReactNode } from 'react';
import { KIND_NAMES, type SceneDoc, type SceneObject } from './scene-format';
import { SidebarSearch } from './ui';

/** What is in the scene, at the left: its objects, lights and cameras by name, with a search once it is there. */
const PLACES: readonly { title: string; has: (o: SceneObject) => boolean }[] = [
  { title: 'Objects', has: (o) => o.kind !== 'light' && o.kind !== 'camera' }, { title: 'Lights', has: (o) => o.kind === 'light' }, { title: 'Cameras', has: (o) => o.kind === 'camera' },
];

export function SceneObjects({ doc, chosen, active, search, icon, onChoose, onFrame, onHide }: {
  doc: SceneDoc; chosen: readonly string[]; active: string | null; search: boolean; icon: (o: SceneObject) => ReactNode;
  onChoose: (id: string, more: boolean) => void; onFrame: (id: string) => void; onHide: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const asked = query.trim().toLowerCase();
  const found = doc.objects.filter((o) => !asked || o.name.toLowerCase().includes(asked) || KIND_NAMES[o.kind].toLowerCase().includes(asked));
  return (
    <nav className="scene-objects" aria-label="In this scene">
      {search && <SidebarSearch label="Find an object" placeholder="Find an object" value={query} onChange={setQuery} />}
      {PLACES.map(({ title, has }) => {
        const rows = found.filter(has);
        return rows.length > 0 && (
          <section key={title}>
            <h3 className="scene-objects-head">{title}</h3>
            <ul aria-label={title}>{rows.map((o) => (
              <li key={o.id} className="scene-row" data-chosen={chosen.includes(o.id) || undefined} data-active={o.id === active || undefined} data-hidden={o.hidden || undefined}>
                <button type="button" className="scene-row-name" aria-pressed={chosen.includes(o.id)} aria-label={`${o.name}, ${KIND_NAMES[o.kind].toLowerCase()}`}
                  onClick={(e) => onChoose(o.id, e.shiftKey || e.ctrlKey || e.metaKey)} onDoubleClick={() => onFrame(o.id)}>
                  {icon(o)}<span>{o.name}</span>{doc.camera === o.id && rows.length > 1 && <span className="scene-badge muted" title="Pictures are taken through this camera">in use</span>}
                </button>
                <button type="button" className="scene-eye" aria-label={`${o.hidden ? 'Show' : 'Hide'} ${o.name}`} aria-pressed={!!o.hidden} title={o.hidden ? 'Show it' : 'Hide it (H)'} onClick={() => onHide(o.id)}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" />{o.hidden ? <path d="M4 4l12 12" /> : <circle cx="10" cy="10" r="2" />}</svg>
                </button>
              </li>
            ))}</ul>
          </section>
        );
      })}
      {!found.length && <p className="scene-empty muted">{asked ? 'Nothing here has that name.' : 'Nothing here yet. Add a shape, a light and a camera (Shift+A).'}</p>}
    </nav>
  );
}
