import { useEffect, useState, type ReactNode } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { Button, Dialog } from '../../ui';
import './video-dialog.css';

/** Pick a Video project for a recorded film to go to the end of (Motion's and 3D's Send to Video). */
export function VideoDialog({ open, onOpenChange, seconds, onSend, what = 'animation', description, action, children }: { open: boolean; onOpenChange: (o: boolean) => void; seconds: number; onSend: (project: string) => void; what?: string; /** In place of what recording a film says. */ description?: string; action?: string; /** Choices above the projects. */ children?: ReactNode }) {
  const [projects, setProjects] = useState<string[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    setChosen(null);
    void window.mobius.video?.projects().then((got) => {
      if (!live) return;
      const names = isNotesFailure(got) ? [] : got.map((p) => p.name);
      setProjects(names);
      if (names.length === 1) setChosen(names[0]!);
    }).catch(() => setProjects([]));
    return () => { live = false; };
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Send to Video" description={description ?? `The ${what} is recorded as a film (it takes ${Math.ceil(seconds)} seconds, as long as it plays) and added to the end of the project's cut, to move where you like.`}
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!chosen} onClick={() => { if (chosen) onSend(chosen); }}>{action ?? 'Record and add'}</Button></>}>
      {children}
      <div className="mo-list mo-list-short" role="listbox" aria-label="Video projects">
        {projects === null && <p className="muted">Reading your Video projects…</p>}
        {projects !== null && !projects.length && <p className="muted">No Video projects yet. Make one in Video first.</p>}
        {(projects ?? []).map((name) => (
          <div key={name} role="option" tabIndex={0} aria-selected={name === chosen} className="mo-option" onClick={() => setChosen(name)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setChosen(name); } }}>
            <span>{name}</span>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
