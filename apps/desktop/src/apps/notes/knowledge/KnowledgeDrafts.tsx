import { withSteps } from '@mobius/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ScheduleInfo } from '@mobius/shared';
import type { NotesState } from '../../../common/library/useNotes';
import { DRAFTS, draftPrompt, isoDay, kindInfo, wikipediaPrompt } from './knowledge-page';
import { EmptyState } from '../../../common/basics/EmptyState';
import { TextField } from '../../../ui';

const MORNING = 'Draft Knowledge pages';

/** Every page title in the wiki, drafts included, for Mobius to leave alone. */
export const pageTitles = (wiki: NotesState) => wiki.notebooks.flatMap((nb) => nb.pages.map((pg) => pg.title));

/** Keep a drafted page (it moves to Pages, its links following) or discard it (to the Trash, with its Undo). */
export function useDraftActions(wiki: NotesState) {
  const keep = useCallback(async (path: string) => {
    if (!wiki.notebooks.some((nb) => nb.name === 'Pages')) await wiki.createNotebook('Pages');
    await wiki.move?.(path, 'Pages');
  }, [wiki]);
  const discard = useCallback(async (path: string) => { await wiki.trash?.(path); }, [wiki]);
  return { keep, discard };
}

/**
 * From Mobius: the pages Mobius drafted, dashed until kept, as Wikipedia's drafts waiting for review. Suggest pages
 * asks for new ones now; Each morning has Mobius look once a day, as a schedule the person can see and stop.
 */
export function FromMobius({ wiki, busy, onAsk, onOpen }: { wiki: NotesState; busy: boolean; onAsk?: (prompt: string) => void; onOpen: (path: string, title: string) => void }) {
  const drafts = useMemo(() => wiki.notebooks.find((nb) => nb.name === DRAFTS)?.pages ?? [], [wiki.notebooks]);
  const { keep, discard } = useDraftActions(wiki);
  const api = window.mobius.schedules;
  const [morning, setMorning] = useState<ScheduleInfo | null>(null);
  const readMorning = useCallback(() => void api?.list().then((all) => setMorning(all.find((x) => x.title === MORNING) ?? null)), [api]);
  useEffect(() => { readMorning(); return api?.onChange(readMorning); }, [api, readMorning]);
  const toggleMorning = async () => {
    if (!api) return;
    if (morning) { await api.remove(morning.id); setMorning(null); return; }
    // A schedule's prompt is fixed, so it names no pages: Mobius looks at which exist when it runs.
    const made = await api.add({ title: MORNING, prompt: draftPrompt(null, null), time: '08:00', days: [0, 1, 2, 3, 4, 5, 6], enabled: true });
    if ('ok' in made && made.ok) setMorning(made.schedule);
  };
  const [lookUp, setLookUp] = useState('');
  const fromWikipedia = () => { const t = lookUp.trim(); if (!t || !onAsk) return; onAsk(withSteps(`Write a page about ${t} from Wikipedia`, wikipediaPrompt(t, isoDay(new Date())))); setLookUp(''); };
  return (
    <section className="skills-page wiki-page kn-drafts" aria-label="New pages">
      <header className="kn-head"><h1>New pages</h1></header>
      <p className="kn-lede">Pages Mobius drafted from your mail, calendar, notes and docs, about the people, organizations and projects that keep coming up, or from Wikipedia when you ask. Each waits here until you keep it.</p>
      <div className="kn-drafts-acts">
        {onAsk && <button type="button" className="btn primary" disabled={busy} onClick={() => onAsk(withSteps('Suggest pages for my Knowledge', draftPrompt(isoDay(new Date()), pageTitles(wiki))))}>Suggest pages</button>}
        {api && (
          <label className="kn-drafts-morning">
            <input type="checkbox" checked={morning !== null} onChange={() => void toggleMorning()} />
            <span>Look each morning</span>
          </label>
        )}
      </div>
      {onAsk && (
        <form className="kn-wikipedia" aria-label="From Wikipedia" onSubmit={(e) => { e.preventDefault(); fromWikipedia(); }}>
          <TextField className="kn-wikipedia-input" label="Look up on Wikipedia" hideLabel placeholder="A topic, place or person from general knowledge" value={lookUp} maxLength={200} onChange={setLookUp} />
          <button type="submit" className="btn" disabled={busy || !lookUp.trim()}>Draft from Wikipedia</button>
        </form>
      )}
      {onAsk && <p className="kn-note">A page from Wikipedia is read when you ask, cites the article on every fact and credits it (CC BY-SA). Nothing is downloaded ahead.</p>}
      {wiki.loaded && drafts.length === 0 && <EmptyState app="wiki" title="No drafts waiting" line="Choose Suggest pages, or let Mobius look each morning." label="No drafts waiting" />}
      {drafts.length > 0 && (
        <ul className="wiki-lines" role="list" aria-label="Drafts">
          {drafts.map((pg) => (
            <li key={pg.path} className="wiki-line kn-draft" data-proposed aria-label={pg.title}>
              <button type="button" className="wiki-line-body" onClick={() => onOpen(pg.path, pg.title)}>
                <span className="wiki-line-text">{pg.title}</span>
                <span className="wiki-from-line">{[kindInfo(pg.kind)?.name, pg.preview].filter(Boolean).join(' · ')}</span>
              </button>
              <span className="wiki-line-actions" data-always>
                <button type="button" className="btn" onClick={() => onOpen(pg.path, pg.title)}>Edit</button>
                <button type="button" className="btn" onClick={() => void discard(pg.path)}>Discard</button>
                <button type="button" className="btn primary" onClick={() => void keep(pg.path)}>Keep</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Over a drafted page: who wrote it, and Keep or Discard, as every change of Mobius's is offered. */
export function DraftBar({ wiki, path }: { wiki: NotesState; path: string }) {
  const { keep, discard } = useDraftActions(wiki);
  return (
    <div className="note-review kn-draft-bar" role="status">
      <span className="review-dot" aria-hidden="true" />
      <span className="note-review-text">Mobius drafted this page. Change what you like, then keep it to move it into Pages.</span>
      <button type="button" className="btn" onClick={() => void discard(path)}>Discard</button>
      <button type="button" className="btn primary" onClick={() => void keep(path)}>Keep</button>
    </div>
  );
}
