/**
 * Cards (docs/design/new-apps.md): flashcards that come back when you are about to forget them. A deck is
 * `cards/<folder>/<deck>.json` (cards-format.ts); every review is a row of `<deck> files/reviews.csv`, and when a card
 * comes back is worked out from those by FSRS (fsrs.ts). Study shows today's cards, Cards edits them (plain cards,
 * cloze blanks, pictures), Progress shows what is coming. Mobius makes cards from a page in Notes, Docs or Knowledge.
 */
import { withSteps } from '@mobius/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { NotesSidebar, newItemIn, startPage } from '../../../common/library/NotesSidebar';
import { CARDS_WORDS } from '../../../common/people/guest-words';
import { EmptyState } from '../../../common/basics/EmptyState';
import { CardPreview } from '../../../common/library/StartChoices';
import { CARD_STARTS } from '../../../common/library/starts';
import { pickFile } from '../../../common/library/note-files';
import type { NotesState } from '../../../common/library/useNotes';
import { useUndo } from '../../../common/basics/useUndo';
import { useUndoKeys } from '../../../common/basics/undo-keys';
import { useBackToWall } from '../wall-back';
import { AppMenu, BAR_ICONS, Button, Dialog, NumberField, OneBarTools, OverViews, Segmented, Select, ToolbarControls, useOneBar, ToolbarUndoFrom, type MenuEntry } from '../../../ui';
import {
  NEW_PER_DAY, RETENTIONS, clozeNumbers, clozeParts, forecast, hardest, itemsOf, reviewsPerDay, streak, memories, newCardId, parseDeck, plainFront, rate, readReviews, retentionOf, startedDeck, today, writeDeck, writeReviews,
  type Card, type Deck, type Item, type Review,
} from './cards-format';
import { RATING_WORDS, RETENTION, preview, waitWords, type Rating } from './fsrs';
import './cards-app.css';

export function CardsSidebar(props: { decks: NotesState; pin: ReactNode; changed?: ReadonlySet<string>; starts?: readonly import('../../../common/library/SideNew').Start[]; onStart?: (prompt: string) => void }) {
  const { decks, ...rest } = props;
  return <NotesSidebar notes={decks} words={CARDS_WORDS} {...rest} />;
}

type View = 'study' | 'cards' | 'progress';
const DAY = 86_400_000;

/** What Mobius is asked when the person says what cards they want, with what it needs to start. */
export function cardsPrompt(words: string, path: string, deck: Deck): string {
  return [
    `Help with this flashcard deck: "${words.trim()}".`,
    `Read skills.read app:cards for the format. The deck is cards/${path}, with ${deck.cards.length} card${deck.cards.length === 1 ? '' : 's'}. Never change "${path.replace(/\.json$/, '')} files/reviews.csv".`,
    'When asked to make cards from a page, read that page (Notes, Docs or Knowledge) and add short cards that each ask one thing: a question with its answer, or a sentence with {{c1::a blank}}. Keep the ids of cards you leave alone; new cards get new ids.',
  ].join('\n');
}
export const CARDS_IDEAS = [
  'Make cards from my latest note',
  'Make cloze cards from a Knowledge page',
  'Split the long cards into shorter ones',
  'Add the 50 most common Spanish verbs',
];

export function CardsView({ decks: notes, onAsk }: { decks: NotesState; onAsk?: (prompt: string) => void }) {
  const path = notes.page?.path ?? null;
  const parsed = useMemo(() => parseDeck(notes.text), [notes.text]);
  const deck = 'deck' in parsed ? parsed.deck : null;
  const [view, setView] = useState<View>('study');
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [options, setOptions] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const rated = useRef<Review[][]>([]);
  const lastEdit = useRef<string | null>(null);

  const load = useCallback(async (p: string) => {
    const r = await window.mobius.cards?.reviews(p);
    setReviews(r && 'text' in r ? readReviews(r.text) : []);
  }, []);
  /** A note that goes with the deck about to open (what was brought in), shown once it has. */
  const carried = useRef<string | null>(null);
  useEffect(() => { setReviews(null); setChosen(null); setNote(carried.current); carried.current = null; rated.current = []; lastEdit.current = null; if (path) void load(path); }, [path, load]);
  useEffect(() => {
    if (!path) return undefined;
    const stem = path.replace(/\.json$/, '');
    return window.mobius.cards?.onChanged((c) => {
      if (c.by === 'person' || !c.path) return;
      if (c.path.startsWith(`${stem} files/`)) void load(path);
    });
  }, [path, load]);
  // Cards forgotten come back in minutes: look again each half minute.
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  useEffect(() => { if (!note) return undefined; const t = setTimeout(() => setNote(null), 4000); return () => clearTimeout(t); }, [note]);

  const history = useUndo('cards', path, notes.text, notes.edit);
  const change = useCallback((next: Deck, typing?: string) => {
    const text = writeDeck(next);
    if (text === notes.text) return;
    history.record(notes.text, text, !!typing && typing === lastEdit.current);
    lastEdit.current = typing ?? null;
    notes.edit(text);
  }, [notes, history]);

  const saveReviews = useCallback(async (next: Review[]) => {
    if (!path) return;
    setReviews(next);
    const r = await window.mobius.cards?.setReviews(path, writeReviews(next));
    if (r && 'ok' in r && r.ok === false) setNote(`Could not save the review: ${'message' in r ? r.message : ''}`);
  }, [path]);
  const rateNow = useCallback((key: string, g: Rating) => {
    if (!reviews) return;
    rated.current.push(reviews);
    const t = Date.now();
    setNow(t);
    void saveReviews(rate(reviews, key, g, t, deck ? retentionOf(deck) : undefined));
  }, [reviews, saveReviews, deck]);
  const undoRating = useCallback(() => { const prev = rated.current.pop(); if (!prev) return false; void saveReviews(prev); setNow(Date.now()); return true; }, [saveReviews]);

  // Undo takes back the last rating while studying, and the last change to the cards otherwise.
  const undo = useCallback(() => { lastEdit.current = null; if (view === 'study' && undoRating()) return; history.undo(); }, [view, undoRating, history]);
  const redo = useCallback(() => { lastEdit.current = null; history.redo(); }, [history]);
  useUndoKeys('.cards-view', undo, redo);
  const one = useOneBar();
  useBackToWall('cards', notes.page?.path);

  /** Anki packages brought in: each deck a deck of Cards in the Anki folder, the first one opened. */
  const bringAnki = () => pickFile('.apkg,.colpkg', (file) => {
    void (async () => {
      const api = window.mobius.cards;
      if (!api?.bringAnki) return;
      if (file.size > 300 * 1024 * 1024) { setNote('That package is too big (300 MB at most).'); return; }
      setNote(`Reading ${file.name}…`);
      const got = await api.bringAnki(await base64(file), 'Anki');
      if (!('decks' in got) || !got.ok) { setNote('message' in got ? got.message : 'That package could not be brought in.'); return; }
      const cards = got.decks.reduce((n, d) => n + d.cards, 0);
      const pictures = got.decks.reduce((n, d) => n + d.pictures, 0);
      const said = `Brought in ${got.decks.length} ${got.decks.length === 1 ? 'deck' : 'decks'}, ${cards} ${cards === 1 ? 'card' : 'cards'}${pictures ? ` and ${pictures} ${pictures === 1 ? 'picture' : 'pictures'}` : ''}, into the Anki folder. Their Anki schedules start fresh here.`;
      setNote(said);
      const first = got.decks[0];
      if (first && first.path !== path) carried.current = said;
      if (first) void notes.open(first.path, first.path.split('/').pop()!.replace(/\.json$/, ''));
    })();
  });

  if (!notes.page || !path) {
    return (
      <section className="cards-view cards-empty-view" aria-label="Cards">
        <EmptyState waiting={!notes.arrived} app="cards" label="No deck open" title={notes.notebooks.some((n) => n.pages.length) ? 'No deck open' : 'No decks yet'} line="Make flashcards, or have Mobius make them from your notes. Each one comes back just before you would forget it." action={{ label: 'New deck', run: () => newItemIn(notes, null, CARDS_WORDS.defaultGroup), keys: 'Ctrl+N' }}
          also={window.mobius.cards?.bringAnki ? { label: 'Bring in Anki decks…', run: bringAnki } : undefined}
          starts={CARD_STARTS.map((s) => ({ id: s.id, name: s.name, preview: <CardPreview front={s.cards[0]![0]} back={s.cards[0]![1]} />, run: () => void startPage(notes, { id: s.id, name: s.name, title: s.name, content: writeDeck(startedDeck(s.cards)) }, CARDS_WORDS.defaultGroup ?? 'Cards') }))} />
        {note && <p className="cards-note" role="status">{note}</p>}
      </section>
    );
  }
  if (!deck) return <section className="cards-view" aria-label="Cards"><p className="cards-problem" role="alert">{'problem' in parsed ? parsed.problem : 'This deck could not be read.'}</p></section>;
  const title = notes.page.title;
  const log = reviews ?? [];

  const addCard = () => {
    const card: Card = { id: newCardId(deck), front: '' };
    change({ ...deck, cards: [...deck.cards, card] });
    setChosen(card.id);
    setView('cards');
  };
  const menu: MenuEntry[] = [
    ...(onAsk ? [{ label: 'Cards with Mobius…', run: () => setAsking(true) }] : []),
    { label: 'Add a card', run: addCard, separated: !!onAsk },
    { label: 'Deck options…', run: () => setOptions(true) },
    ...(window.mobius.cards?.bringAnki ? [{ label: 'Bring in Anki decks (.apkg)…', run: bringAnki, separated: true }] : []),
    { label: 'Start this deck over', separated: true, run: () => { if (log.length) { rated.current.push(log); void saveReviews([]); setNote('Every card is new again. Undo brings the history back.'); setView('study'); } } },
  ];

  const views = <Segmented<View> label="Show" value={view} onChange={setView} choices={[{ value: 'study', label: 'Study' }, { value: 'cards', label: `Cards ${deck.cards.length}` }, { value: 'progress', label: 'Progress' }]} />;
  return (
    <section className="cards-view" aria-label={`Cards: ${title}`}>
      <ToolbarUndoFrom undo={undo} redo={redo} canUndo={history.canUndo || (view === 'study' && rated.current.length > 0)} canRedo={history.canRedo} />
      {one && <OneBarTools app="cards" first={{ label: 'Add a card', icon: BAR_ICONS.add, run: addCard }} name={menu.filter((m) => m.label !== 'Add a card')} />}
      {!one && <>
      <ToolbarControls label="Add">
        <button type="button" className="strip-btn bar-tool-btn" title="Add a card to this deck" onClick={addCard}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg><span>Card</span>
        </button>
      </ToolbarControls>
      <ToolbarControls label="Deck">
        <button type="button" className="strip-btn bar-text-btn" aria-label="Deck options" title="New cards a day and desired retention" onClick={() => setOptions(true)}>Options…</button>
      </ToolbarControls>
      <ToolbarControls label="Show" place="view">
        {views}
      </ToolbarControls>
      {onAsk && <ToolbarControls label="Mobius">
        <button type="button" className="strip-btn bar-text-btn" title="Mobius makes cards from your notes, documents or Knowledge pages" onClick={() => setAsking(true)}>With Mobius…</button>
      </ToolbarControls>}
      <AppMenu label="Cards" entries={menu} />
      </>}

      <div className="cards-main">
        {one && <OverViews>{views}</OverViews>}
        {reviews === null ? null
          : view === 'study' ? <Study deck={deck} path={path} reviews={log} now={now} onRate={rateNow} onAdd={addCard} onAsk={onAsk ? () => setAsking(true) : undefined} />
          : view === 'cards' ? <CardList deck={deck} path={path} reviews={log} now={now} chosen={chosen} onChoose={setChosen} onChange={change} onAdd={addCard} onNote={setNote} />
          : <Progress deck={deck} reviews={log} now={now} />}
      </div>
      {note && <p className="cards-note" role="status">{note}</p>}
      <DeckOptions open={options} onOpenChange={setOptions} deck={deck} onSave={(newPerDay, retention) => {
        setOptions(false);
        change({ ...deck, newPerDay: newPerDay === (deck.newPerDay ?? NEW_PER_DAY) ? deck.newPerDay : newPerDay, retention: retention === RETENTION ? undefined : retention });
      }} />
      <AskDialog open={asking} onOpenChange={setAsking} onAsk={(words) => { setAsking(false); onAsk?.(withSteps(words, cardsPrompt(words, path, deck))); }} />
    </section>
  );
}

/** A deck's picture, read from its files folder. */
function Picture({ path, name }: { path: string; name: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const stem = path.split('/').pop()!.replace(/\.json$/, '');
    void window.mobius.cards?.asset?.(path, `${stem} files/${name}`.replace(/ /g, '%20')).then((r) => { if (live && r && 'dataUrl' in r) setSrc(r.dataUrl); });
    return () => { live = false; };
  }, [path, name]);
  return src ? <img className="cards-picture" src={src} alt="" /> : null;
}

function Face({ item, path, shown }: { item: Item; path: string; shown: boolean }) {
  const { card } = item;
  return (
    <div className="cards-face">
      {card.picture && <Picture path={path} name={card.picture} />}
      <p className="cards-front">
        {item.cloze ? clozeParts(card.front, item.cloze, shown).map((p, i) => (p.blank ? <mark key={i} className="cards-blank" data-shown={shown || undefined}>{p.text}</mark> : <span key={i}>{p.text}</span>)) : card.front}
      </p>
      {shown && (item.cloze ? card.back : true) && (
        <>
          <hr className="cards-rule" />
          {card.back ? <p className="cards-back">{card.back}</p> : <p className="cards-back cards-faint">No answer written.</p>}
        </>
      )}
    </div>
  );
}

function Study({ deck, path, reviews, now, onRate, onAdd, onAsk }: { deck: Deck; path: string; reviews: Review[]; now: number; onRate: (key: string, g: Rating) => void; onAdd: () => void; onAsk?: () => void }) {
  const t = today(deck, reviews, now);
  const item = t.queue[0];
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(false), [item?.key, reviews.length]);
  const mem = item ? memories(reviews).get(item.key) ?? null : null;
  const waits = item ? preview(mem, Date.now(), retentionOf(deck)) : null;
  const keys = useRef({ item, shown, onRate });
  keys.current = { item, shown, onRate };
  // Space or Enter shows the answer; 1 to 4 rate it.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const k = keys.current;
      if (!k.item || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (!el?.closest('.cards-study')) return;
      if (!k.shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); setShown(true); return; }
      if (k.shown && /^[1-4]$/.test(e.key)) { e.preventDefault(); k.onRate(k.item.key, Number(e.key) as Rating); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  const study = useRef<HTMLDivElement>(null);
  useEffect(() => { study.current?.focus({ preventScroll: true }); }, [item?.key]);

  if (!itemsOf(deck).length) {
    return (
      <div className="cards-page cards-welcome">
        <h2>No cards yet</h2>
        <p>Write a question and its answer, or a sentence with a blank. Or let Mobius make them from a note, a document or a Knowledge page.</p>
        <div className="cards-welcome-actions"><Button kind="primary" onClick={onAdd}>Add a card</Button>{onAsk && <Button onClick={onAsk}>Make cards with Mobius…</Button>}</div>
      </div>
    );
  }
  return (
    <div className="cards-page cards-study" ref={study} tabIndex={-1} role="region" aria-label="Study">
      <div className="cards-counts" role="group" aria-label="To study now">
        <span data-kind="new"><strong>{t.fresh}</strong> new</span>
        <span data-kind="learning"><strong>{t.learning}</strong> learning</span>
        <span data-kind="due"><strong>{t.due}</strong> to review</span>
      </div>
      {item ? (
        <>
          <article className="cards-card" aria-label="Card" aria-live="polite"><Face item={item} path={path} shown={shown} /></article>
          {!shown ? (
            <div className="cards-actions"><Button kind="primary" keys="Space" onClick={() => setShown(true)}>Show answer</Button></div>
          ) : (
            <div className="cards-actions cards-rates" role="group" aria-label="How well did you know it?">
              {([1, 2, 3, 4] as Rating[]).map((g) => (
                <button key={g} type="button" className="cards-rate" data-rating={g} title={`${RATING_WORDS[g]} (${g})`} onClick={() => onRate(item.key, g)}>
                  <span className="cards-rate-name">{RATING_WORDS[g]}</span><span className="cards-rate-wait">{waits![g]}</span>
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="cards-done" role="status">
          <h2>All done for now</h2>
          <p>{t.next ? `The next card comes back in ${waitWords(t.next - now)}.` : 'Every card here is learned.'}</p>
        </div>
      )}
    </div>
  );
}

function stateOf(key: string, mem: Map<string, import('./fsrs').Memory>, now: number): string {
  const m = mem.get(key);
  if (!m) return 'New';
  if (m.due <= now) return 'Due now';
  return `In ${waitWords(m.due - now)}`;
}

function CardList({ deck, path, reviews, now, chosen, onChoose, onChange, onAdd, onNote }: { deck: Deck; path: string; reviews: Review[]; now: number; chosen: string | null; onChoose: (id: string | null) => void; onChange: (d: Deck, typing?: string) => void; onAdd: () => void; onNote: (n: string) => void }) {
  const [find, setFind] = useState('');
  const mem = memories(reviews);
  const words = find.trim().toLowerCase();
  const list = deck.cards.filter((c) => !words || `${plainFront(c.front)} ${c.back ?? ''} ${(c.tags ?? []).join(' ')}`.toLowerCase().includes(words));
  const card = deck.cards.find((c) => c.id === chosen) ?? null;
  const set = (c: Card, typing?: string) => onChange({ ...deck, cards: deck.cards.map((x) => (x.id === c.id ? c : x)) }, typing ? `${c.id}:${typing}` : undefined);
  const remove = (c: Card) => { onChange({ ...deck, cards: deck.cards.filter((x) => x.id !== c.id) }); onChoose(null); };
  const states = (c: Card) => { const ns = clozeNumbers(c.front); return ns.length ? ns.map((n) => stateOf(`${c.id}.c${n}`, mem, now)) : [stateOf(c.id, mem, now)]; };
  return (
    <div className="cards-list-page">
      <div className="cards-list">
        <div className="cards-list-head">
          <input className="cards-find" type="search" aria-label="Find cards" placeholder="Find cards" value={find} onChange={(e) => setFind(e.target.value)} />
          <Button kind="quiet" onClick={onAdd}>+ Card</Button>
        </div>
        <ul className="cards-rows" aria-label="Cards in this deck">
          {list.map((c) => (
            <li key={c.id}>
              <button type="button" className="cards-row" aria-pressed={c.id === chosen} onClick={() => onChoose(c.id)}>
                <span className="cards-row-front">{plainFront(c.front) || <em className="cards-faint">Empty card</em>}</span>
                <span className="cards-row-back">{clozeNumbers(c.front).length ? `${clozeNumbers(c.front).length} blank${clozeNumbers(c.front).length === 1 ? '' : 's'}` : c.back ?? ''}</span>
                <span className="cards-row-state">{[...new Set(states(c))].join(' · ')}</span>
              </button>
            </li>
          ))}
          {!list.length && <li className="cards-faint cards-none">{words ? 'No card matches.' : 'No cards yet.'}</li>}
        </ul>
      </div>
      {card ? <CardEdit key={card.id} card={card} path={path} onSet={set} onRemove={() => remove(card)} onNote={onNote} /> : <div className="cards-edit cards-edit-none"><p className="cards-faint">Choose a card to change it.</p></div>}
    </div>
  );
}

async function base64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function CardEdit({ card, path, onSet, onRemove, onNote }: { card: Card; path: string; onSet: (c: Card, typing?: string) => void; onRemove: () => void; onNote: (n: string) => void }) {
  const front = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!card.front) front.current?.focus(); }, [card.front]);
  const blanks = clozeNumbers(card.front);
  /** Wraps the chosen words of the front in the next blank: {{c2::words}}. */
  const makeBlank = () => {
    const el = front.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b, value } = el;
    if (a === b) { onNote('Choose the words to hide first.'); return; }
    const n = (blanks[blanks.length - 1] ?? 0) + 1;
    const next = `${value.slice(0, a)}{{c${n}::${value.slice(a, b)}}}${value.slice(b)}`;
    onSet({ ...card, front: next });
    requestAnimationFrame(() => { el.focus(); const end = b + `{{c${n}::}}`.length; el.setSelectionRange(end, end); });
  };
  const addPicture = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) { onNote('That is not a picture.'); return; }
    if (f.size > 10 * 1024 * 1024) { onNote('Pictures can be 10 MB at most.'); return; }
    const r = await window.mobius.cards?.attach?.(path, f.name, await base64(f));
    if (!r || !('name' in r)) { onNote(`Could not add the picture${r && 'message' in r ? `: ${r.message}` : '.'}`); return; }
    onSet({ ...card, picture: r.name });
  };
  return (
    <div className="cards-edit" role="group" aria-label="Card">
      <label className="cards-field">
        <span>Front {blanks.length > 0 && <small>· a cloze with {blanks.length} blank{blanks.length === 1 ? '' : 's'}</small>}</span>
        <textarea ref={front} rows={4} aria-label="Front" placeholder="A question, or a sentence to hide words in" value={card.front} onChange={(e) => onSet({ ...card, front: e.target.value }, 'front')} />
      </label>
      <div className="cards-edit-tools">
        <Button kind="quiet" onClick={makeBlank} title="Hide the chosen words: each blank is its own card">Make a blank</Button>
        <Button kind="quiet" onClick={() => picker.current?.click()}>{card.picture ? 'Change picture…' : 'Add picture…'}</Button>
        {card.picture && <Button kind="quiet" onClick={() => { const { picture: _p, ...rest } = card; onSet(rest); }}>Remove picture</Button>}
        <input ref={picker} type="file" hidden accept="image/*" aria-label="Picture for the card" onChange={(e) => { void addPicture(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      {card.picture && <Picture path={path} name={card.picture} />}
      <label className="cards-field">
        <span>{blanks.length ? 'Extra (shown with the answer)' : 'Back'}</span>
        <textarea rows={4} aria-label="Back" placeholder={blanks.length ? 'Anything to show once the blank is filled in' : 'The answer'} value={card.back ?? ''}
          onChange={(e) => { const { back: _b, ...rest } = card; onSet(e.target.value ? { ...rest, back: e.target.value } : rest, 'back'); }} />
      </label>
      <label className="cards-field">
        <span>Tags</span>
        <input aria-label="Tags" placeholder="Words to find it by, separated by commas" value={(card.tags ?? []).join(', ')}
          onChange={(e) => { const tags = e.target.value.split(',').map((t) => t.trim()).filter(Boolean); const { tags: _t, ...rest } = card; onSet(tags.length ? { ...rest, tags } : rest, 'tags'); }} />
      </label>
      <div className="cards-edit-foot"><Button kind="quiet" onClick={onRemove}>Delete card</Button></div>
    </div>
  );
}

function Progress({ deck, reviews, now }: { deck: Deck; reviews: Review[]; now: number }) {
  const items = itemsOf(deck);
  const mem = memories(reviews);
  const seen = items.filter((i) => mem.has(i.key));
  const learned = seen.filter((i) => mem.get(i.key)!.stability >= 21).length;
  const days = forecast(deck, reviews, now, 7);
  const top = Math.max(1, ...days);
  const month = reviews.filter((r) => r.at >= now - 30 * DAY);
  // Recall: of the reviews of cards already learned once (not the first sight), how many were remembered.
  const firstAt = new Map<string, number>();
  for (const r of reviews) if (!firstAt.has(r.key)) firstAt.set(r.key, r.at);
  const later = month.filter((r) => firstAt.get(r.key) !== r.at);
  const kept = later.filter((r) => r.rating > 1).length;
  const dayName = (n: number) => (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : new Date(now + n * DAY).toLocaleDateString(undefined, { weekday: 'short' }));
  const inRow = streak(reviews, now);
  const perDay = reviewsPerDay(reviews, now, 30);
  const busiest = Math.max(1, ...perDay);
  const worst = hardest(deck, reviews, 5);
  return (
    <div className="cards-page cards-progress">
      <div className="cards-stats" role="group" aria-label="This deck">
        <Stat label="Cards" value={String(items.length)} />
        <Stat label="Not seen yet" value={String(items.length - seen.length)} />
        <Stat label="Well learned" value={String(learned)} hint="Remembered for three weeks or more" />
        <Stat label="Recall, 30 days" value={later.length ? `${Math.round((kept / later.length) * 100)}%` : '—'} />
        <Stat label="Days in a row" value={String(inRow)} hint="Days running with at least one review, up to today" />
      </div>
      <section className="cards-activity" aria-label="Reviews a day">
        <h3>Reviews, last 30 days</h3>
        <div className="cards-activity-bars">
          {perDay.map((n, i) => {
            const day = new Date(now - (29 - i) * DAY).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
            return <span key={i} className="cards-activity-bar" title={`${day}: ${n} review${n === 1 ? '' : 's'}`} data-none={n === 0 || undefined} style={{ height: `${Math.max(n ? 8 : 3, (n / busiest) * 100)}%` }} />;
          })}
        </div>
      </section>
      <section className="cards-forecast" aria-label="Coming back">
        <h3>Coming back</h3>
        <ul>
          {days.map((n, i) => (
            <li key={i}><span className="cards-day">{dayName(i)}</span><span className="cards-bar" role="meter" aria-label={dayName(i)} aria-valuemin={0} aria-valuemax={top} aria-valuenow={n}><span style={{ width: `${(n / top) * 100}%` }} /></span><span className="cards-day-n">{n}</span></li>
          ))}
        </ul>
      </section>
      {worst.length > 0 && (
        <section className="cards-hardest" aria-label="Forgotten most">
          <h3>Forgotten most</h3>
          <ol>{worst.map((w) => <li key={w.item.key}><span>{w.item.cloze ? `${plainFront(w.item.card.front)} (blank ${w.item.cloze})` : plainFront(w.item.card.front)}</span><span className="cards-faint">{w.lapses}×</span></li>)}</ol>
        </section>
      )}
      <p className="cards-faint">{month.length} review{month.length === 1 ? '' : 's'} in the last 30 days. New cards a day: {deck.newPerDay ?? NEW_PER_DAY}.</p>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return <div className="cards-stat" title={hint}><span>{label}</span><strong>{value}</strong></div>;
}

function AskDialog({ open, onOpenChange, onAsk }: { open: boolean; onOpenChange: (o: boolean) => void; onAsk: (words: string) => void }) {
  const [words, setWords] = useState('');
  useEffect(() => { if (open) setWords(''); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Cards with Mobius" description="Say what to learn, or which note, document or Knowledge page to make cards from. The cards Mobius adds wait for you to keep."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" disabled={!words.trim()} onClick={() => onAsk(words)}>Ask Mobius</Button></>}>
      <label className="cards-words">
        <span>What would you like?</span>
        <textarea rows={3} value={words} maxLength={1000} placeholder="Make cards from my notes on the French Revolution" onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && words.trim()) { e.preventDefault(); onAsk(words); } }} />
      </label>
      <div className="cards-ideas" role="group" aria-label="Ideas">
        {CARDS_IDEAS.map((idea) => <Button key={idea} kind="quiet" onClick={() => setWords(idea)}>{idea}</Button>)}
      </div>
    </Dialog>
  );
}

/** How many new cards a day, and how sure of a card to be when it comes back. */
function DeckOptions({ open, onOpenChange, deck, onSave }: { open: boolean; onOpenChange: (o: boolean) => void; deck: Deck; onSave: (newPerDay: number, retention: number) => void }) {
  const [perDay, setPerDay] = useState(deck.newPerDay ?? NEW_PER_DAY);
  const [keep, setKeep] = useState(String(retentionOf(deck)));
  useEffect(() => { if (open) { setPerDay(deck.newPerDay ?? NEW_PER_DAY); setKeep(String(retentionOf(deck))); } }, [open, deck]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Deck options" description="These go with this deck. Undo takes a change back."
      actions={<><Button onClick={() => onOpenChange(false)}>Cancel</Button><Button kind="primary" onClick={() => onSave(perDay, Number(keep))}>Save</Button></>}>
      <div className="cards-options">
        <NumberField label="New cards a day" value={perDay} onChange={setPerDay} min={0} max={500} step={1} bigStep={10} reset={NEW_PER_DAY} />
        <Select label="Desired retention" value={keep} onChange={setKeep}
          choices={RETENTIONS.map((r) => ({ value: String(r), label: `${Math.round(r * 100)}%${r === RETENTION ? ' (usual)' : r >= 0.95 ? ' (many more reviews)' : r <= 0.85 ? ' (fewer reviews)' : ''}` }))} />
        <p className="cards-faint">How likely you are to still know a card when it comes back. Higher brings cards back sooner, so there are more reviews each day.</p>
      </div>
    </Dialog>
  );
}
