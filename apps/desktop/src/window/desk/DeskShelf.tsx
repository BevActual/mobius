import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { PagePreview, SheetPreview } from '../../common/library/StartChoices';
import { DECK_STARTS, DOC_STARTS, SHEET_STARTS } from '../../common/library/starts';
import { isTemplate } from '../../common/pages/docs-view';
import { DeckStart } from '../../apps/slides/Slides';
import { targetOfRef } from '../../common/work/search-hub';
import { appName } from '../../apps';
import { byUse, readUsed, thingOf, type DeskThing } from './desk-view';
import type { ShelfApp } from './desk-shelf';
import { DeskIcon, DeskLook, thingName } from './DeskParts';
import type { DeskWindow } from './DeskLayer';

/** What one is called, and the most of them a shelf shows before a name is typed. */
export const SHELF_WORDS: Record<ShelfApp, { one: string; many: string }> = { docs: { one: 'document', many: 'documents' }, sheets: { one: 'workbook', many: 'workbooks' }, slides: { one: 'deck', many: 'decks' } };
const MOST = 5;

interface Kept extends DeskThing { modified: number; /** One of the person's own templates: something to start from. */ template?: string }
/** Everything the app keeps, read from its own list, so a shelf is right without the app having been opened. */
async function everything(app: ShelfApp): Promise<Kept[]> {
  if (app === 'sheets') {
    const books = await window.mobius.sheets?.list();
    return Array.isArray(books) ? books.filter((b) => b.sheets[0]).map((b) => ({ ...thingOf({ app, ref: JSON.stringify({ app, workbook: b.name, sheet: b.sheets[0] }), label: b.name }), modified: 0 })) : [];
  }
  const folders = await window.mobius[app]?.list();
  return !folders || isNotesFailure(folders) ? [] : folders.flatMap((n) => n.pages)
    .map((p) => ({ ...thingOf({ app, ref: JSON.stringify({ app, path: p.path, title: p.title }), label: p.title }), modified: p.modified, ...(isTemplate(p.path) ? { template: p.path } : {}) }));
}

const startsOf = (app: ShelfApp): { id: string; name: string; face: ReactNode }[] =>
  app === 'docs' ? DOC_STARTS.map((s) => ({ id: s.id, name: s.name, face: <PagePreview markdown={s.content} /> }))
    : app === 'sheets' ? SHEET_STARTS.map((s) => ({ id: s.id, name: s.name, face: <SheetPreview cells={s.cells} /> }))
      : DECK_STARTS.map((s) => ({ id: s.id, name: s.name, face: <DeckStart content={s.content} /> }));

/** An app's shelf on the Desk: a new one, empty or from a start, then what there is, the last used first. */
export function DeskShelf({ app, w, query, open, start }: { app: ShelfApp; w: DeskWindow; query: string; open: (t: DeskThing) => void; /** Makes a new one: empty, from the start with this id, or from the template at this path. */ start: (from?: string) => void }) {
  const { spaceInfo } = w;
  const words = SHELF_WORDS[app];
  const [kept, setKept] = useState<readonly Kept[] | null>(null);
  useEffect(() => { let live = true; void everything(app).catch(() => []).then((all) => { if (live) setKept(all); }); return () => { live = false; }; }, [app]);
  const starts = useMemo(() => startsOf(app), [app]);
  const q = query.trim().toLowerCase();
  const own = useMemo(() => new Set((spaceInfo?.items ?? []).filter((i) => i.app === app).map((i) => thingOf(i).key)), [spaceInfo, app]);
  // In a space its own; a name typed is looked for among all of them, the space's first.
  const there = useMemo(() => {
    const all = byUse((kept ?? []).filter((t) => !t.template).sort((a, b) => b.modified - a.modified), readUsed());
    if (!q) return all.filter((t) => !spaceInfo || own.has(t.key)).slice(0, MOST);
    const found = all.filter((t) => t.label.toLowerCase().includes(q));
    return [...found.filter((t) => own.has(t.key)), ...found.filter((t) => !own.has(t.key))].slice(0, MOST * 2);
  }, [kept, q, own, spaceInfo]);
  // The person's own templates before the ones that come with the app.
  const mine = (kept ?? []).flatMap((t) => (t.template ? [{ id: t.template, name: t.label, face: <DeskLook thing={t} /> }] : []));
  const shown = [...mine, ...starts].filter((s) => !q || s.name.toLowerCase().includes(q));
  return (
    <div className="dk-shelf">
      <h2><DeskIcon app={app} size={24} />{appName(app)}</h2>
      <div className="dk-shelf-row" role="group" aria-label={`New ${words.one}`}>
        <button type="button" className="dk-start" data-new onClick={() => start()}><span className="dk-start-face"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg></span><b>New {words.one}</b></button>
        {shown.map((s) => <button key={s.id} type="button" className="dk-start" onClick={() => start(s.id)}><span className="dk-start-face starts-item-face" aria-hidden="true">{s.face}</span><b>{s.name}</b></button>)}
      </div>
      {there.length > 0 && <h3>{q ? 'Found' : 'Carry on'}</h3>}
      {there.length > 0 && (
        <div className="dk-shelf-row" role="group" aria-label={q ? 'Found' : 'Carry on'}>
          {there.map((t) => <button key={t.key} type="button" className="dk-start" data-found data-thing={t.key} aria-label={thingName(t)} disabled={!targetOfRef(t.ref)} onClick={() => open(t)}><span className="dk-start-face"><DeskLook thing={t} /></span><b title={t.label}>{t.label}</b></button>)}
        </div>
      )}
      {kept && q && there.length === 0 && <p className="dk-none">No {words.one} is called “{query.trim()}”.</p>}
      {kept && !q && there.length === 0 && spaceInfo && <p className="dk-none">No {words.many} in {spaceInfo.name} yet.</p>}
    </div>
  );
}
