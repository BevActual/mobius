import { useState, type ReactNode } from 'react';
import { KIND_NAMES, type SceneDoc, type SceneObject } from './scene-format';
import { GROWN, type Grown } from './scene-places';
import { Menu, SidebarSearch, type MenuEntry } from '../../ui';

/** What is in the scene, at the left: its objects, lights and cameras by name, with a search once it is there. */
const PLACES: readonly { title: string; has: (o: SceneObject) => boolean }[] = [
  { title: 'Objects', has: (o) => o.kind !== 'light' && o.kind !== 'camera' }, { title: 'Lights', has: (o) => o.kind === 'light' }, { title: 'Cameras', has: (o) => o.kind === 'camera' },
];

/** The rows with each group's name before its things, and its things together. */
function withHeads(rows: readonly SceneObject[]): (string | SceneObject)[] {
  const out: (string | SceneObject)[] = [], seen = new Set<string>();
  for (const o of rows) {
    if (!o.group) out.push(o);
    else if (!seen.has(o.group)) { seen.add(o.group); out.push(o.group, ...rows.filter((x) => x.group === o.group)); }
  }
  return out;
}

export function SceneObjects({ doc, chosen, active, search, icon, onChoose, onGroup, onFrame, onHide, add, card = false }: {
  /** In the small card: no headings, and a search only once there is much to find. */ card?: boolean;
  doc: SceneDoc; chosen: readonly string[]; active: string | null; search: boolean; icon: (o: SceneObject) => ReactNode;
  onChoose: (id: string, more: boolean) => void; /** Everything in a group. */ onGroup: (name: string, more: boolean) => void; onFrame: (id: string) => void; onHide: (id: string) => void; /** What can be added, from the end of the list. */ add?: readonly MenuEntry[];
}) {
  const [query, setQuery] = useState('');
  /** Groups put away: their things are not listed. */
  const [turned, setTurned] = useState<readonly string[]>([]);
  // A character is one thing until it is opened: its many parts are listed only then.
  const shut = (name: string) => turned.includes(name) !== !!(doc.characters?.some((c) => c.name === name) || doc.worlds?.some((w) => w.name === name));
  const asked = query.trim().toLowerCase();
  // Of a place made by rule one row for each rule: what its trees are drawn from is not shown apart.
  const first = new Set<string>(), parts = doc.objects.filter((o) => { if (!o.place) return true; const k = `${o.place.of} ${o.place.part}`; return o.place.part !== 'side' && !first.has(k) && !!first.add(k); }).map((o) => (o.place ? { ...o, name: o.place.part === 'houses' ? 'Village' : GROWN[o.place.part as Grown]?.label ?? o.name, hidden: false } : o));
  const found = parts.filter((o) => !asked || o.name.toLowerCase().includes(asked) || KIND_NAMES[o.kind].toLowerCase().includes(asked));
  const line = (o: SceneObject, count: number) => (
    <li key={o.id} className="scene-row" data-grouped={!!o.group || undefined} data-chosen={chosen.includes(o.id) || undefined} data-active={o.id === active || undefined} data-hidden={o.hidden || undefined}>
      <button type="button" className="scene-row-name" aria-pressed={chosen.includes(o.id)} aria-label={`${o.name}, ${KIND_NAMES[o.kind].toLowerCase()}`}
        onClick={(e) => onChoose(o.id, e.shiftKey || e.ctrlKey || e.metaKey)} onDoubleClick={() => onFrame(o.id)}>
        {icon(o)}<span>{o.name}</span>{doc.camera === o.id && count > 1 && <span className="scene-badge muted" title="Pictures are taken through this camera">in use</span>}
      </button>
      {!o.place && <button type="button" className="scene-eye" aria-label={`${o.hidden ? 'Show' : 'Hide'} ${o.name}`} aria-pressed={!!o.hidden} title={o.hidden ? 'Show it' : 'Hide it (H)'} onClick={() => onHide(o.id)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 10s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5z" />{o.hidden ? <path d="M4 4l12 12" /> : <circle cx="10" cy="10" r="2" />}</svg>
      </button>}
    </li>
  );
  return (
    <nav className="scene-objects" data-card={card || undefined} aria-label="In this scene">
      {search && (!card || doc.objects.length > 12) && <SidebarSearch label="Find an object" placeholder="Find an object" value={query} onChange={setQuery} />}
      {PLACES.map(({ title, has }) => {
        const rows = found.filter(has);
        return rows.length > 0 && (
          <section key={title}>
            <h3 className="scene-objects-head">{title}</h3>
            <ul aria-label={title}>{withHeads(rows).map((r) => (typeof r === 'string' ? (
              <li key={`group ${r}`} className="scene-row scene-group-row" data-chosen={rows.every((o) => o.group !== r || chosen.includes(o.id)) || undefined}>
                <button type="button" className="scene-eye" aria-label={`${shut(r) ? 'Show' : 'Put away'} what is in ${r}`} aria-expanded={!shut(r)} onClick={() => setTurned((l) => (l.includes(r) ? l.filter((x) => x !== r) : [...l, r]))}>
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d={shut(r) ? 'M8 5.500l4.500 4.500L8 14.500' : 'M5.500 8l4.500 4.500L14.500 8'} /></svg>
                </button>
                <button type="button" className="scene-row-name" aria-label={`${r}, ${doc.characters?.some((c) => c.name === r) ? 'character' : doc.worlds?.some((w) => w.name === r) ? 'place' : 'group'}`} aria-pressed={rows.every((o) => o.group !== r || chosen.includes(o.id))} onClick={(e) => onGroup(r, e.shiftKey || e.ctrlKey || e.metaKey)}><span>{r}</span></button>
              </li>
            ) : (!r.group || asked || !shut(r.group)) && line(r, rows.length)))}</ul>
          </section>
        );
      })}
      {!found.length && <p className="scene-empty muted">{asked ? 'Nothing here has that name.' : 'Nothing here yet. Add a shape, a light and a camera (Shift+A).'}</p>}
      {add && !card && <Menu label="Add something" entries={add} trigger={<button type="button" className="scene-row-name scene-add"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.500v11M4.500 10h11" /></svg><span>Add something</span></button>} />}
    </nav>
  );
}
