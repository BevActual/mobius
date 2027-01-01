import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { BAR_ICONS as I, OneBarTools, PointMenu, ToolbarUndoFrom, type MenuEntry } from '../../ui';
import { sendCommand } from '../../common/basics/commands';
import { fileAddress, fileMarkdown, readFile } from '../../common/library/note-files';
import { isLockedNote } from '../../common/library/note-lock';
import { noteSort } from '../../common/library/note-sort';
import { newItemIn } from '../../common/library/NotesSidebar';
import { ownFolder } from '../../common/library/own-folder';
import { useOwnWork } from '../../common/library/own-work';
import { Starts, type Start } from '../../common/library/StartChoices';
import type { NotesState } from '../../common/library/useNotes';
import { isTemplate } from '../../common/pages/docs-view';
import type { HubTarget } from '../../common/work/search-hub';
import { useDictation } from '../../composer/useDictation';
import { parseDeck, readReviews, itemsOf, today } from './cards/cards-format';
import { NOTE_TICKED_EVENT, withBoxAt, type NoteTicked } from './note-ticks';
import { cardWhen, faceOf, heldInPlace, writtenNote, type CardFace, type CardLine, type WallThing } from './wall-card';
import { wallWay } from './wall-back';
import { NOTE_DRAG, placeName, shownIn, usePlaced } from './NotesPlaces';
import { bookOf } from './notes-places';
import { arrived, leaving } from '../../common/library/wall-motion';
import './notes-wall.css';

/** Cards drawn at first, and with each step towards the foot. */
const STEP = 48;
const MIC = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.500" y="3" width="5" height="9" rx="2.500" /><path d="M5 9.500a5 5 0 0 0 10 0M10 14.500V17" /></svg>;
const LOCK = <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="9" width="10" height="7.500" rx="2" /><path d="M7 9V7a3 3 0 0 1 6 0v2" /></svg>;

/** How the wall was left: where it was scrolled to, how much of it was drawn, and the order it stood in. */
const kept = { top: 0, at: null as number | null, shown: STEP, order: [] as string[], by: '' };

/** What each file held when it was last read, by its path and time. */
const texts = new Map<string, { modified: number; text: string; reviews: string }>();
async function readThing(t: Pick<WallThing, 'kind' | 'path' | 'key' | 'modified'>): Promise<{ text: string; reviews: string } | null> {
  const got = await window.mobius[t.kind]?.read(t.path).catch(() => null);
  if (!got || isNotesFailure(got)) return null;
  const log = t.kind === 'cards' ? await window.mobius.cards?.reviews(t.path).catch(() => null) : null;
  const read = { modified: t.modified, text: got.content, reviews: log && 'text' in log ? log.text : '' };
  texts.set(t.key, read);
  if (texts.size > 600) texts.delete(texts.keys().next().value!);
  return read;
}

/** Each card takes as many of the wall's small rows as it is tall, so the next one stands close under it. */
function useTall() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const fit = () => { el.style.gridRowEnd = `span ${Math.ceil(el.offsetHeight) + 18}`; };
    fit();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const sizes = new ResizeObserver(fit);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, []);
  return ref;
}

/** The person's draft of what they write on the wall, so leaving in the middle of it loses nothing. */
const DRAFT = 'mobius.notes.writing';
interface Draft { text: string; list: boolean }
const NO_DRAFT: Draft = { text: '', list: false };
function draftKept(): Draft { try { const d = JSON.parse(window.localStorage.getItem(DRAFT) ?? 'null') as Partial<Draft> | null; return d && typeof d.text === 'string' ? { text: d.text, list: d.list === true } : NO_DRAFT; } catch { return NO_DRAFT; } }
const keepDraft = (d: Draft) => { try { if (d.text) window.localStorage.setItem(DRAFT, JSON.stringify(d)); else window.localStorage.removeItem(DRAFT); } catch { /* kept while it shows */ } };

/** The first card: a note is written here, and is one on the wall when the person goes on to something else. */
function WriteCard({ notes, space, book }: { notes: NotesState; space: string | null; /** The notebook showing, which what is written goes in. */ book: string | null }) {
  const [draft, setDraftNow] = useState(draftKept);
  const [problem, setProblem] = useState<string | null>(null);
  const now = useRef(draft);
  const setDraft = (d: Draft) => { now.current = d; setDraftNow(d); keepDraft(d); };
  const card = useTall(), field = useRef<HTMLTextAreaElement>(null), picker = useRef<HTMLInputElement>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const notesNow = useRef(notes);
  notesNow.current = notes;
  const save = (files: readonly File[] = []): Promise<void> => {
    const { text, list } = now.current;
    const words = list ? text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => `- [ ] ${l}`).join('\n') : text;
    const made = writtenNote(words) ?? (files.length ? { title: files[0]!.name.replace(/\.[^.]+$/, '') || 'Untitled', content: '' } : null);
    if (!made) return saving.current;
    setDraft(NO_DRAFT);
    setProblem(null);
    saving.current = saving.current.then(async () => {
      const api = window.mobius.notes, n = notesNow.current;
      const failed = (why: string) => { setDraft({ text: now.current.text ? `${text}\n${now.current.text}` : text, list }); setProblem(why); };
      const into = book ?? (await ownFolder(n)) ?? n.notebooks.find((b) => !isTemplate(`${b.name}/`))?.name ?? (await n.createNotebook('Notes'));
      const page = into ? await api?.createPage(into, made.title) : null;
      if (!api || !page || isNotesFailure(page)) { failed(page && isNotesFailure(page) ? `That could not be kept: ${page.message}` : 'That could not be kept.'); return; }
      let content = made.content, wrong = '';
      for (const file of files) {
        if (file.size > 20 * 1024 * 1024) { wrong = `${file.name} is too big to add (20 MB at most).`; continue; }
        const got = await readFile(file).then((data) => api.attach?.(page.path, file.name || 'Pasted', data)).catch(() => null);
        if (got && 'ref' in got) content += `${content ? '\n' : ''}${fileMarkdown(got.ref, got.name, got.image)}\n`;
        else wrong = `${file.name} could not be added.`;
      }
      const written = await api.save(page.path, content, page.modified).then((r) => (isNotesFailure(r) && r.conflict ? api.save(page.path, content, null) : r));
      if (isNotesFailure(written)) { failed(`That could not be kept: ${written.message}`); return; }
      if (wrong) setProblem(wrong);
      // Written in a space, it is the space's.
      if (space) {
        const home = (await window.mobius.projects?.list())?.find((p) => p.name === space);
        if (home) await window.mobius.projects?.addItem?.(home.id, 'notes', JSON.stringify({ app: 'notes', path: page.path, title: made.title }), made.title);
      }
      await n.refresh();
    }).catch(() => { setDraft({ text, list }); setProblem('That could not be kept.'); });
    return saving.current;
  };
  const hearing = useDictation((said) => { const d = now.current; setDraft({ ...d, text: `${d.text}${d.text && !/\s$/.test(d.text) ? (d.list ? '\n' : ' ') : ''}${said.trim()}` }); field.current?.focus(); });
  const listening = hearing.state !== 'idle';
  const rows = Math.max(draft.list ? 1 : 2, draft.text.split('\n').length);
  return (
    <article ref={card} className="nwall-card nwall-write" aria-label="Write a note" data-list={draft.list || undefined}
      onClick={(e) => { if (!(e.target as Element).closest('button')) field.current?.focus(); }}
      onBlur={(e) => { if (!listening && document.hasFocus() && !e.currentTarget.contains(e.relatedTarget as Node | null)) void save(); }}>
      <textarea ref={field} data-bare aria-label="Write something" placeholder={draft.list ? 'What to tick off' : 'Write something'} rows={rows} value={draft.text}
        onChange={(e) => setDraft({ ...now.current, text: e.target.value })}
        onPaste={(e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); void save(files); } }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.currentTarget.blur(); }
        }} />
      <div className="nwall-write-tools">
        {(problem ?? hearing.problem) && <span className="nwall-problem" role="alert">{problem ?? hearing.problem}</span>}
        <button type="button" aria-label={hearing.state === 'recording' ? 'Stop and write it down' : 'Dictate'} title={hearing.state === 'recording' ? 'Stop and write it down' : 'Say it; Mobius writes it down here'} aria-pressed={listening} disabled={hearing.state === 'transcribing'} onClick={() => hearing.toggle()}>{MIC}</button>
        {window.mobius.notes?.attach && <button type="button" aria-label="Picture or file" title="A note with a picture or a file" onClick={() => picker.current?.click()}>{I.attach}</button>}
        <button type="button" aria-label="Checklist" title="A list to tick" aria-pressed={draft.list} onClick={() => { setDraft({ ...now.current, list: !now.current.list }); field.current?.focus(); }}>{I.tick}</button>
        <input ref={picker} type="file" multiple hidden aria-label="Choose files for a new note" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) void save(files); }} />
      </div>
    </article>
  );
}

function Lines({ lines, onTick }: { lines: readonly CardLine[]; onTick?: ((line: CardLine) => void) | undefined }) {
  return <>{lines.map((l, i) => {
    const deep = l.in ? { style: { marginInlineStart: `${l.in * 18}px` } } : {};
    if (l.kind === 'tick') return <button key={i} type="button" role="checkbox" aria-checked={l.done === true} className="nwall-tick" {...deep} disabled={!onTick} onClick={() => onTick?.(l)}><i aria-hidden="true" /><span>{l.text}</span></button>;
    return <p key={i} data-kind={l.kind} {...(l.mark ? { 'data-mark': l.mark } : {})} {...deep}>{l.text}</p>;
  })}</>;
}

function Picture({ kind, path, src }: { kind: 'notes' | 'wiki'; path: string; src: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let live = true; if (kind === 'notes') void fileAddress(path, src).then((u) => { if (live) setUrl(u); }); return () => { live = false; }; }, [kind, path, src]);
  return url ? <div className="nwall-picture"><img src={url} alt="" draggable={false} /></div> : null;
}

const openWords = (title: string, rest: string) => [title, rest].filter(Boolean).join(', ');

/** One note, page of Knowledge or deck. Read from its file when it comes near. */
const Card = memo(function Card({ thing, now, onOpen, onMenu, onTick }: {
  thing: WallThing; now: number;
  onOpen: (thing: WallThing, card: HTMLElement | null) => void;
  onMenu: (thing: WallThing, at: { x: number; y: number }) => void;
  /** `show` draws the card again: at once, and when the file has it. */
  onTick: (thing: WallThing, line: CardLine, show: () => void) => void;
}) {
  const card = useTall();
  const { key, kind, path, modified } = thing;
  const had = texts.get(key);
  const [read, setRead] = useState(had);
  useEffect(() => {
    if (texts.get(key)?.modified === modified && kind !== 'cards') { setRead(texts.get(key)); return undefined; }
    const el = card.current;
    let live = true;
    const go = () => void readThing({ key, kind, path, modified }).then((got) => { if (live && got) setRead(texts.get(key)); });
    if (!el || typeof IntersectionObserver === 'undefined') { go(); return () => { live = false; }; }
    const near = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) { near.disconnect(); go(); } }, { rootMargin: '600px' });
    near.observe(el);
    return () => { live = false; near.disconnect(); };
  }, [key, kind, path, modified]); // eslint-disable-line react-hooks/exhaustive-deps
  const text = read?.text;
  const locked = kind === 'notes' && text !== undefined && isLockedNote(text);
  const face = useMemo((): CardFace | null => (kind === 'cards' || text === undefined || locked ? null : faceOf(text, thing.title)), [kind, text, locked, thing.title]);
  const deck = useMemo(() => {
    if (kind !== 'cards' || text === undefined) return null;
    const parsed = parseDeck(text);
    if (!('deck' in parsed)) return null;
    const t = today(parsed.deck, readReviews(read?.reviews ?? ''), now);
    return { cards: parsed.deck.cards.length, all: itemsOf(parsed.deck).length, left: t.due + t.learning + t.fresh };
  }, [kind, text, read?.reviews, now]);
  const title = face ? face.title : thing.title;
  const when = cardWhen(modified, now);
  const place = face?.recorded ? 'from a recording' : thing.linked ? (thing.linked === 1 ? '1 page links here' : `${thing.linked} pages link here`) : thing.place;
  const foot = kind === 'cards' ? 'Cards' : [when, place].filter(Boolean).join(', ');
  // What a card is, by its color: a list to tick, a recording, cards to go over, a page of Knowledge. Plain words are plain.
  const tint = kind === 'cards' ? 'cards' : kind === 'wiki' || thing.linked ? 'wiki' : face?.recorded ? 'recording' : face?.lines.some((l) => l.kind === 'tick') ? 'list' : undefined;
  const tick = kind === 'notes' ? (line: CardLine) => onTick(thing, line, () => setRead(texts.get(key))) : undefined;
  let body: ReactNode = null;
  if (locked) body = <p className="nwall-locked">{LOCK}Locked</p>;
  else if (deck) body = <>
    <p>{deck.cards === 1 ? '1 card' : `${deck.cards} cards`}{deck.cards === 0 ? '' : deck.left === 0 ? ', none to go over today' : `, ${deck.left} to go over today`}</p>
    {deck.all > 0 && <span className="nwall-far" role="img" aria-label={`${deck.all - deck.left} of ${deck.all} need nothing today`}><i style={{ width: `${((deck.all - deck.left) / deck.all) * 100}%` }} /></span>}
  </>;
  else if (face) body = <><Lines lines={face.lines} onTick={tick} />{face.more > 0 && <p className="nwall-more">{face.more} more</p>}</>;
  // Not read yet: its first words as the list has them, so it does not jump much.
  else if (thing.preview) body = <p>{thing.preview}</p>;
  return (
    <article ref={card} className="nwall-card" data-kind={kind} data-tint={tint} data-key={key} onContextMenu={(e) => { e.preventDefault(); onMenu(thing, { x: e.clientX, y: e.clientY }); }}>
      {face?.picture && kind !== 'cards' && <Picture kind={kind as 'notes' | 'wiki'} path={path} src={face.picture} />}
      <button type="button" className="nwall-open" draggable={kind === 'notes'} onDragStart={(e) => { e.dataTransfer.setData(NOTE_DRAG, path); e.dataTransfer.effectAllowed = 'move'; if (card.current) e.dataTransfer.setDragImage(card.current, 20, 20); }} aria-label={openWords(title || face?.lines[0]?.text.slice(0, 80) || thing.title, foot)} onClick={() => onOpen(thing, card.current)} />
      <div className="nwall-words">
        {title && <h3>{title}</h3>}
        {body}
        <p className="nwall-foot">{foot}</p>
      </div>
    </article>
  );
});

/**
 * Notes with no note open, while the Desk is on (docs/apps/write-and-plan.md): every note as a card with its own words,
 * its list to tick or its picture, decks and pages of Knowledge among them, and first of all one to write in. A space
 * shows its own.
 */
export function NotesWall({ notes, starts, onOpen, onWiki }: {
  notes: NotesState;
  /** What a first note can start from. */
  starts: readonly Start[];
  /** Opens a deck in Cards. */
  onOpen?: ((target: HubTarget) => void) | undefined;
  /** Opens a page of Knowledge. */
  onWiki?: ((path: string, title: string) => void) | undefined;
}) {
  const own = useOwnWork();
  const placed = usePlaced(), { place } = placed;
  const all = useMemo(() => shownIn(placed), [placed]);
  // A notebook of Notes' own takes what is written while it shows.
  const book = notes.notebooks.some((b) => b.name === bookOf(place)) ? bookOf(place) : null;
  const sort = noteSort();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(t); }, []);
  const by = `${sort} ${own?.name ?? ''} ${place}`;
  // All of them together, so none comes in late and pushes the others along.
  const ready = all !== null;
  const things = useMemo(() => {
    if (!all) return [];
    // Read again in full once each time the wall is come to; while it shows, nothing on it changes places.
    return kept.by === by ? heldInPlace(all, kept.order) : all;
  }, [all, by]);
  const [shown, setShown] = useState(() => (kept.by === by ? kept.shown : STEP));
  const wall = useRef<HTMLDivElement>(null), foot = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!ready) return; kept.by = by; kept.order = things.map((t) => t.key); kept.shown = shown; }, [ready, things, by, shown]);
  // Left for anything but one of its cards, it is in Notes' own order again the next time.
  const into = useRef(false);
  useEffect(() => () => { if (!into.current) { kept.by = ''; kept.order = []; kept.top = 0; kept.at = null; kept.shown = STEP; } }, []);
  useEffect(() => {
    if (!foot.current || shown >= things.length || typeof IntersectionObserver === 'undefined') return undefined;
    const near = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) setShown((n) => n + STEP); }, { root: wall.current, rootMargin: '900px' });
    near.observe(foot.current);
    return () => near.disconnect();
  }, [shown, things.length]);
  // Back from a note: the wall stands as it was left, and the note goes into its card, which has the keys.
  const back = useRef(wallWay.back);
  useLayoutEffect(() => {
    const box = wall.current, key = back.current;
    if (!box || !kept.top && !key) return;
    box.scrollTop = kept.top;
    if (!key) return;
    const card = box.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
    if (!card) return;
    // Where the card stood in the window, not how far the wall was scrolled: cards above it may have grown since.
    if (kept.at !== null) box.scrollTop += card.getBoundingClientRect().top - box.getBoundingClientRect().top - kept.at;
    back.current = null;
    wallWay.back = null;
    arrived(key, card, false);
    card.querySelector<HTMLElement>('.nwall-open')?.focus({ preventScroll: true });
  }, [things.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = useRef({ notes, onOpen, onWiki });
  act.current = { notes, onOpen, onWiki };
  const open = useCallback((t: WallThing, card: HTMLElement | null) => {
    into.current = true;
    wallWay.out = t.key;
    kept.top = wall.current?.scrollTop ?? 0;
    kept.at = card && wall.current ? card.getBoundingClientRect().top - wall.current.getBoundingClientRect().top : null;
    if (t.kind === 'notes') { leaving(t.key, card); void act.current.notes.open(t.path, t.title); } else if (t.kind === 'cards') act.current.onOpen?.({ app: 'cards', path: t.path, title: t.title }); else act.current.onWiki?.(t.path, t.title);
  }, []);
  // One tick after another: two quick ones in a note are two changes of the same file.
  const ticking = useRef<Promise<void>>(Promise.resolve());
  const [problem, setProblem] = useState<string | null>(null);
  const [last, setLast] = useState<{ thing: WallThing; line: CardLine; show: () => void } | null>(null);
  const tick = useCallback((t: WallThing, line: CardLine, show: () => void) => {
    setLast({ thing: t, line: { ...line, done: !line.done }, show });
    const done = !line.done, had = texts.get(t.key);
    // Seen at once; the file follows.
    const seen = had && withBoxAt(had.text, line.at ?? -1, line.text, done);
    if (had && seen) { texts.set(t.key, { ...had, text: seen }); show(); }
    const write = async () => {
      const api = window.mobius.notes;
      for (let tries = 0; api && tries < 3; tries++) {
        const got = await api.read(t.path);
        if (isNotesFailure(got) || isLockedNote(got.content)) break;
        const next = withBoxAt(got.content, line.at ?? -1, line.text, done);
        if (next === null) { texts.set(t.key, { modified: got.modified, text: got.content, reviews: '' }); return; }
        const saved = await api.save(t.path, next, got.modified);
        if (!isNotesFailure(saved)) {
          texts.set(t.key, { modified: saved.modified, text: next, reviews: '' });
          setProblem(null);
          window.dispatchEvent(new CustomEvent<NoteTicked>(NOTE_TICKED_EVENT, { detail: { note: t.path, before: got.content, after: next } }));
          return;
        }
        if (!saved.conflict) break;
      }
      if (had) texts.set(t.key, had);
      setProblem(`“${line.text}” could not be ticked.`);
    };
    // One that could not be kept shows as it was again.
    ticking.current = ticking.current.then(write).catch(() => undefined).then(show);
  }, []);
  const [menu, setMenu] = useState<{ thing: WallThing; x: number; y: number } | null>(null);
  const askMenu = useCallback((thing: WallThing, at: { x: number; y: number }) => setMenu({ thing, ...at }), []);
  const entries = (t: WallThing): MenuEntry[] => [
    { label: 'Open', run: () => open(t, wall.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(t.key)}"]`) ?? null) },
    ...(t.kind === 'notes' ? [
      ...(notes.move ? notes.notebooks.filter((b) => b.name !== t.book && !isTemplate(`${b.name}/`)).map((b, i) => ({ label: `Move to ${b.name}`, separated: i === 0, run: () => placed.moveTo(t.path, t.title, b.name) })) : []),
      { label: 'Duplicate', separated: true, run: () => void notes.duplicate(t.path) },
      ...(notes.trash ? [{ label: 'Move to Trash', separated: true, danger: true, run: () => void notes.trash!(t.path) }] : []),
    ] : []),
  ];
  const none = ready && things.length === 0;
  return (
    <div ref={wall} className="nwall">
      <OneBarTools app="notes" first={{ label: 'New note', title: `New note (${window.mobius.platform === 'darwin' ? '⌘' : 'Ctrl+'}N)`, icon: I.write, run: () => newItemIn(notes, book, 'Notes') }}
        fixed={[{ label: 'Search', name: 'Search notes', title: `Search notes (${window.mobius.platform === 'darwin' ? '⌘' : 'Ctrl+'}O)`, icon: I.find, run: () => sendCommand('open-note') }]} />
      {/* Undo here takes back the last tick; what is typed has the field's own. */}
      <ToolbarUndoFrom undo={() => { if (last) { tick(last.thing, last.line, last.show); setLast(null); } }} canUndo={last !== null} canRedo={false} />
      {!placed.beside && placeName(placed) !== null && (
        <div className="nwall-place"><h2>{placeName(placed)}</h2><button type="button" onClick={() => placed.setPlace('all')}>Show all notes</button></div>
      )}
      <div className="nwall-grid" role="group" aria-label={own ? `Notes in ${own.name}` : 'Notes'}>
        <WriteCard notes={notes} space={own?.name ?? null} book={book} />
        {things.slice(0, shown).map((t) => <Card key={t.key} thing={t} now={now} onOpen={open} onMenu={askMenu} onTick={tick} />)}
      </div>
      <div ref={foot} />
      {problem && <p className="nwall-problem" role="alert">{problem}</p>}
      {none && <div className="nwall-none"><p>{book ? `Nothing in ${book} yet. What you write here goes in it.` : own ? `No notes in ${own.name} yet. What you write here stays in it.` : 'No notes yet.'}</p>{!book && <Starts starts={starts} label="Or start from" />}</div>}
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.thing.title} entries={entries(menu.thing)} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** From an open note back to the wall: the note goes to its card. */
export async function toWall(notes: NotesState, page: HTMLElement | null): Promise<void> {
  const path = notes.page?.path;
  if (path) { wallWay.back = `notes/${path}`; leaving(wallWay.back, page); }
  if (await notes.clear()) wallWay.back = null;
}
