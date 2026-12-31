import { useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import type { MenuEntry } from '../../ui';
import type { Guest } from '../../common/people/guest-pages';
import type { NotesState } from '../../common/library/useNotes';
import { NotesSidebar, type SidebarWords } from '../../common/library/NotesSidebar';
import { DRAFTS, PAGE_KINDS } from './knowledge/knowledge-page';
import { PAGE_TEMPLATES, templateText, wikiFolders } from './knowledge/knowledge-view';
import { wantedPages } from './knowledge/wiki-links';
import { MobiusMark } from '../../common/basics/MobiusMark';
import { randomPick, type WikiIncoming, type WikiPlace } from './knowledge/Wiki';
import './knowledge/knowledge.css';

export const WIKI_WORDS: SidebarWords = { app: 'Knowledge', group: 'section', groups: 'Sections', item: 'page', items: 'pages', about: 'Pages are kept as Markdown files in your workspace.', defaultGroup: 'Pages' };

/** Naming a new Knowledge page: its title, and what it starts with, blank or laid out for a person, a meeting or a decision. */
function NewWikiPage({ wiki, folder, onMade, onClose }: { wiki: NotesState; folder: string; onMade: () => void; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [template, setTemplate] = useState('blank');
  const create = async () => {
    const name = title.trim() || 'New page';
    onMade();
    if (!wiki.notebooks.some((n) => n.name === folder)) await wiki.createNotebook(folder);
    await wiki.createPage(folder, name, templateText(template, name, new Date()) || undefined);
  };
  return (
    <form className="notes-name" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      <input autoFocus aria-label="Page title" placeholder="Page title" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} />
      <div className="kn-templates" role="radiogroup" aria-label="Start from">
        {PAGE_TEMPLATES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={template === t.id} className="kn-template" onClick={() => setTemplate(t.id)}>{t.name}</button>
        ))}
      </div>
    </form>
  );
}

type SidebarProps = ComponentProps<typeof NotesSidebar>;

/**
 * Notes' list with Knowledge in it: the pages in their sections among the notebooks, a project's page in the notebook
 * named like the project, and what waits from Mobius below. What looks across every page (Recent changes, the graph,
 * the pages by kind) is in a section's menu.
 */
export function NotesList({ wiki, showing, place, onPlace, onEnter, incoming, pageIcon, changedPages, guests = [], ...list }: SidebarProps & {
  wiki: NotesState;
  /** Knowledge is the app on screen. */
  showing: boolean;
  place: WikiPlace;
  /** Goes to a place of Knowledge, bringing it on screen. */
  onPlace: (place: WikiPlace) => void;
  /** Knowledge comes on screen, at a page. */
  onEnter: () => void;
  incoming: WikiIncoming;
  pageIcon: ReactNode;
  changedPages?: ReadonlySet<string>;
}) {
  const [making, setMaking] = useState<string | null>(null);
  const folders = useMemo(() => wikiFolders(wiki.notebooks, list.notes.notebooks.map((nb) => nb.name), memoryMark), [wiki.notebooks, list.notes.notebooks]);
  const across = (): MenuEntry[] => {
    const wanted = wantedPages(wiki.notebooks).length;
    const kinds = PAGE_KINDS.filter((k) => folders.some((f) => f.pages.some((pg) => pg.kind === k.id)));
    return [
      { label: 'Recent changes', run: () => onPlace({ kind: 'recent' }) },
      { label: 'Graph of the pages', run: () => onPlace({ kind: 'graph' }) },
      { label: 'Open a page at random', run: () => { const pg = randomPick(wiki.notebooks, wiki.page?.path ?? null); if (pg) { onEnter(); void wiki.open(pg.path, pg.title); } } },
      ...(wanted > 0 ? [{ label: `Wanted pages (${wanted})`, run: () => onPlace({ kind: 'wanted' }) }] : []),
      ...kinds.map((k, i): MenuEntry => ({ label: k.plural, separated: i === 0, run: () => onPlace({ kind: 'of', of: k.id }) })),
    ];
  };
  const pages: Guest = {
    app: 'wiki', state: wiki, words: WIKI_WORDS, icon: pageIcon, showing, enter: onEnter,
    current: place.kind === 'page' ? wiki.page?.path ?? null : null,
    folder: 'wiki', folders, apart: true,
    fixed: (path) => path.startsWith('Projects/') || path.startsWith(`${DRAFTS}/`),
    folderMenu: across,
    newItem: (folder) => setMaking(!folder || folder === 'Projects' ? 'Pages' : folder),
    ...(changedPages ? { changed: changedPages } : {}),
    ...(making !== null ? { making: <NewWikiPage wiki={wiki} folder={making} onClose={() => setMaking(null)} onMade={() => { setMaking(null); onEnter(); }} /> } : {}),
  };
  const drafts = wiki.notebooks.find((nb) => nb.name === DRAFTS)?.pages.length ?? 0;
  const at = (kind: WikiPlace['kind']) => showing && place.kind === kind;
  return (
    <NotesSidebar {...list} guests={[...guests, pages]} waiting={[
      ...(incoming.waiting.length > 0 || at('shared') ? [{ label: 'Suggested changes', count: incoming.waiting.length, current: at('shared'), run: () => onPlace({ kind: 'shared' }) }] : []),
      ...(drafts > 0 || showing || folders.length > 0 ? [{ label: 'New pages', count: drafts, current: at('drafts'), run: () => onPlace({ kind: 'drafts' }) }] : []),
    ]} />
  );
}

/** The mark on a project's page kept for it by Mobius ("Memory"), in place of the page's own icon. */
export const memoryMark = <span className="side-kind side-kind-mobius"><MobiusMark size={16} /></span>;
