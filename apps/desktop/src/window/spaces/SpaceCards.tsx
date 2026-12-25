import { useState } from 'react';
import type { ConversationInfo, ProjectInfo } from '@mobius/shared';
import { changeTarget } from '../../common/work/actions';
import { appName, type AppId } from '../../apps';
import { Look } from '../../common/library/FilesRecent';
import { madeTitle, useMade } from '../../common/work/Projects';
import { pathOfRef } from '../../common/work/projects-view';
import { APP_ICONS } from '../../common/basics/Rail';

/** Shown before the rest wait behind "Show all": one row in a wide window, two in a small one. */
const FIRST = 4;

interface Card { key: string; app: AppId; name: string; path: string | null; open: () => void }

/**
 * Carry on, on a space's front page (docs/design/spaces.md): what the person put in the space, then what Mobius made in
 * its threads, each as a card that shows what is inside. A thing that is both is shown once.
 */
export function SpaceCards({ project, conversations, onOpenThing, onOpenMade }: { project: ProjectInfo; conversations: readonly ConversationInfo[]; onOpenThing: (id: string) => void; onOpenMade: (path: string) => void }) {
  const made = useMade(project, conversations);
  const [all, setAll] = useState(false);
  const held: Card[] = (project.items ?? []).map((i) => ({ key: i.id, app: i.app as AppId, name: i.label, path: pathOfRef(i.ref), open: () => onOpenThing(i.id) }));
  const paths = new Set(held.map((c) => c.path));
  // Its Tasks list is at the top of the page already.
  const list = project.list ? `tasks/${project.list}.md` : null;
  const cards = [...held, ...(made ?? []).filter((m) => m.path !== list && !paths.has(m.path) && changeTarget(m.path)).map((m): Card => ({ key: m.path, app: m.app, name: madeTitle(m.path), path: m.path, open: () => onOpenMade(m.path) }))];
  if (cards.length === 0) {
    return made === null || project.threads.length > 0 ? null : <p className="desk-sub desk-space-empty">Nothing is in this space yet. Open something, then choose “Add to {project.name}” under the tabs at the left.</p>;
  }
  return (
    <section className="space-cards" aria-label="Carry on">
      <h3 className="desk-head">Carry on
        {cards.length > FIRST && <button type="button" className="link-btn space-all" aria-expanded={all} onClick={() => setAll((a) => !a)}>{all ? 'Show fewer' : `Show all ${cards.length}`}</button>}
      </h3>
      <div className="files-recent">
        {(all ? cards : cards.slice(0, FIRST)).map((c) => (
          <button key={c.key} type="button" className="files-recent-card" data-app={c.app} aria-label={`${c.name}, ${appName(c.app)}`} onClick={c.open}>
            {c.path ? <Look path={c.path} /> : <span className="files-recent-look" aria-hidden="true"><svg viewBox="0 0 20 20" className="files-icon">{APP_ICONS[c.app]}</svg></span>}
            <span className="files-recent-name">{c.name}</span>
            <span className="files-recent-about">{appName(c.app)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
