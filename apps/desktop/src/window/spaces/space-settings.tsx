import { useEffect, useState, type FormEvent } from 'react';
import type { ProjectInfo } from '@mobius/shared';
import { ProjectAbout, ProjectLinks, ProjectRules, useTaskLists, type ProjectsState } from '../../common/work/Projects';
import { Button, Confirm, Dialog } from '../../ui';

/**
 * A space made and kept from the switcher at the head of the list of open work (docs/design/spaces.md), so that a
 * space needs no app of its own: New space asks for a name; Space settings holds the name, what the space is for,
 * how much Mobius may do in each app there, its links, the Tasks list that holds its work, and Delete. Deleting a space deletes nothing it holds.
 */
export function NewSpace({ open, onClose, onCreate }: { open: boolean; onClose: () => void; /** True when the space was made. */ onCreate: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setName(''); }, [open]);
  const make = (e?: FormEvent) => {
    e?.preventDefault();
    const to = name.trim();
    if (!to || busy) return;
    setBusy(true);
    void onCreate(to).then((ok) => { setBusy(false); if (ok) onClose(); });
  };
  return (
    <Dialog open={open} onOpenChange={(on) => { if (!on) onClose(); }} title="New space" description="A space keeps the tabs, documents and threads of one piece of work together."
      actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!name.trim() || busy} onClick={() => make()}>Create</Button></>}>
      <form onSubmit={make}>
        <input className="space-name-field" autoFocus aria-label="Space name" placeholder="Space name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </form>
    </Dialog>
  );
}

export function SpaceSettings({ space, projects, onClose, onOpenLink }: { space: ProjectInfo | null; projects: ProjectsState; onClose: () => void; onOpenLink?: (url: string) => void }) {
  const [name, setName] = useState(space?.name ?? '');
  const [deleting, setDeleting] = useState(false);
  const lists = useTaskLists();
  useEffect(() => { setName(space?.name ?? ''); setDeleting(false); }, [space?.id, space?.name]);
  if (!space) return null;
  const rename = () => { const to = name.trim(); if (to && to !== space.name) void projects.rename(space.id, to); else setName(space.name); };
  return (
    <>
      <Dialog open={!deleting} onOpenChange={(on) => { if (!on) onClose(); }} title="Space settings" wide className="space-settings"
        actions={<><Button danger onClick={() => setDeleting(true)}>Delete space…</Button><Button kind="primary" onClick={onClose}>Close</Button></>}>
        <form onSubmit={(e) => { e.preventDefault(); rename(); }}>
          <input className="space-name-field" aria-label="Space name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} onBlur={rename} />
        </form>
        <label className="space-list">
          <span>Tasks list</span>
          {/* The list whose head carries the space's goal, target day, milestones and updates. */}
          <select className="popup" aria-label="Tasks list" value={space.list ?? ''} onChange={(e) => void projects.setDetails(space.id, { list: e.target.value })}>
            <option value="">None</option>
            {space.list && !(lists ?? []).some((l) => l.name === space.list) && <option value={space.list}>{space.list}</option>}
            {(lists ?? []).map((l) => <option key={l.name} value={l.name}>{l.name}</option>)}
          </select>
        </label>
        <ProjectAbout projects={projects} project={space} noun="space" />
        <ProjectRules projects={projects} project={space} noun="space" />
        <ProjectLinks projects={projects} project={space} {...(onOpenLink ? { onOpen: onOpenLink } : {})} />
      </Dialog>
      <Confirm open={deleting} title={`Delete ${space.name}?`} description="The space goes, with its goal, rules and links. Its documents, tasks and threads stay where they are." action="Delete space" permanent
        onConfirm={() => { void projects.remove(space.id).then(() => onClose()); }} onCancel={() => setDeleting(false)} />
    </>
  );
}
