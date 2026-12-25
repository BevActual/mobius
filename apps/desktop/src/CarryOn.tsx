import { useEffect, useMemo, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { agoLabel } from './apps/home/desk-view';
import { isTemplate } from './apps/docs/docs-view';
import { isLockedNote } from './apps/notes/note-lock';
import { Starts, PagePreview, type Start } from './StartChoices';
import type { NotesState } from './apps/notes/useNotes';

const MOST = 6;

/**
 * Docs or Notes with nothing open: the pages last worked on as small pictures, so the next one is a click away and
 * known by its look, then what a new one can start from.
 */
export function CarryOn({ notes, label, action, starts }: { notes: NotesState; /** The region's name: "No note open". */ label: string; action: { label: string; run: () => void }; starts: readonly Start[] }) {
  const { kind, notebooks } = notes;
  const latest = useMemo(() => notebooks.flatMap((n) => n.pages).filter((p) => !isTemplate(p.path)).sort((a, b) => b.modified - a.modified).slice(0, MOST), [notebooks]);
  const [words, setWords] = useState<ReadonlyMap<string, string>>(new Map());
  const key = latest.map((p) => `${p.path}:${p.modified}`).join('\n');
  useEffect(() => {
    const api = window.mobius[kind];
    if (!api || !key) return;
    let gone = false;
    const paths = key.split('\n').map((k) => k.slice(0, k.lastIndexOf(':')));
    void Promise.all(paths.map((path) => api.read(path).then((got) => [path, isNotesFailure(got) ? '' : got.content] as const, () => [path, ''] as const)))
      .then((read) => { if (!gone) setWords(new Map(read)); });
    return () => { gone = true; };
  }, [key, kind]);
  const now = new Date();
  return (
    <section className="carry-on" aria-label={label}>
      <div className="starts" role="group" aria-label="Carry on">
        <div className="carry-on-head">
          <h2 className="carry-on-title">Carry on</h2>
          <button type="button" className="btn primary" onClick={action.run}>{action.label}</button>
        </div>
        <div className="starts-row">
          {latest.map((p) => {
            const content = words.get(p.path) ?? '';
            // A locked note keeps its words to itself here too.
            const face = isLockedNote(content) ? 'Locked' : content;
            return (
              <button key={p.path} type="button" className="starts-item" aria-label={`${p.title}, ${agoLabel(p.modified, now)}`} onClick={() => void notes.open(p.path, p.title)}>
                <span className="starts-item-face" aria-hidden="true"><PagePreview markdown={face} /></span>
                <span className="starts-item-name">{p.title}</span>
                <span className="carry-on-when">{agoLabel(p.modified, now)}</span>
              </button>
            );
          })}
        </div>
      </div>
      <Starts starts={starts} label="Or start from" />
    </section>
  );
}
