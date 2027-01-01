import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isNotesFailure, type FollowPlace, type FollowTarget } from '@mobius/shared';
import { changeOnce, editable, namesOf, noteTo, offerWords, said, slideWords, targetOfPlace, whereShown, type Offer } from '../common/work/change-once';
import { dayLabel, daysFrom, weekdayLabel } from '../common/time/dates';
import { boxesOf, findOnScreen, paint, wholeAt, type Found } from '../common/pages/on-screen';
import { MobiusMark } from '../common/basics/MobiusMark';
import { APP_ICONS } from '../common/basics/Rail';
import { showSlideWith } from '../apps/slides/slides-view';
import type { HubTarget } from '../common/work/search-hub';
import '../common/work/change-once.css';

/** Undecided, kept (with what puts it back), or discarded. */
type Fate = { kept: FollowTarget } | 'discarded' | undefined;
type Stage = { at: 'offer' } | { at: 'list' } | { at: 'place'; n: number } | { at: 'done' };

/** Where words stand: round all of them, and, in a field (which cannot be painted from outside), a box for each line. */
type Spot = { box: DOMRect; marks: DOMRect[] };
const sameBox = (a: DOMRect, b: DOMRect) => a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

/** Where the first of `words` that is on screen stands, kept up as the page scrolls or is drawn again; null while none is to be seen. */
function useOnScreen(words: readonly string[] | null, line: string, mark: string): Spot | null {
  const [spot, setSpot] = useState<Spot | null>(null);
  const key = words?.join('\n') ?? null;
  useEffect(() => {
    const wanted = key?.split('\n');
    if (!wanted) { setSpot(null); return undefined; }
    let seen: Element | null = null;
    // Looked for afresh each time: an app opens on one thing (a deck's first slide) and then draws another.
    const look = () => {
      const root = document.querySelector('main.stage');
      if (!root) return;
      let found: Found | null = null;
      for (const w of wanted) if ((found = findOnScreen(root, w, line))) break;
      paint(mark, found && 'range' in found ? found.range : null);
      // Brought into sight once, when it is first found.
      const el = found ? ('range' in found ? found.range.startContainer.parentElement : found.field) : null;
      if (el && el !== seen) { if (!seen?.isConnected) el.scrollIntoView({ block: 'nearest' }); seen = el; }
      const boxes = found ? boxesOf(found) : [];
      const frame = root.getBoundingClientRect();
      const left = Math.min(...boxes.map((b) => b.left)), top = Math.min(...boxes.map((b) => b.top));
      const box = new DOMRect(left, top, Math.max(...boxes.map((b) => b.right)) - left, Math.max(...boxes.map((b) => b.bottom)) - top);
      const next = boxes.length > 0 && box.top >= frame.top && box.bottom <= frame.bottom ? { box, marks: found && 'field' in found ? boxes : [] } : null;
      setSpot((was) => (was && next && sameBox(was.box, next.box) && was.marks.length === next.marks.length ? was : next));
    };
    look();
    const every = window.setInterval(look, 250);
    window.addEventListener('scroll', look, { capture: true, passive: true });
    window.addEventListener('resize', look);
    return () => { window.clearInterval(every); window.removeEventListener('scroll', look, true); window.removeEventListener('resize', look); paint(mark, null); };
  }, [key, line, mark]);
  return spot;
}

const Marks = ({ spot, kind }: { spot: Spot | null; kind: 'old' | 'new' }) => <>{spot?.marks.map((b, i) => <span key={i} className="once-mark" data-once data-kind={kind} aria-hidden="true" style={{ left: b.left, top: b.top, width: b.width, height: b.height }} />)}</>;
const Tile = ({ app }: { app: FollowPlace['app'] }) => <span className="hub-icon with-tile once-tile" data-app={app} aria-hidden="true"><svg viewBox="0 0 20 20">{APP_ICONS[app]}</svg></span>;
const Swap = ({ old, now }: { old: string; now: string }) => <span className="once-swap"><s><span className="sr-only">from </span>{said(old)}</s> <b><span className="sr-only">to </span>{said(now)}</b></span>;

/** Under the words, kept inside the page; the page's foot when the words are not on screen. */
function under(box: DOMRect | null, width: number): React.CSSProperties {
  const stage = document.querySelector('main.stage')?.getBoundingClientRect();
  if (!stage) return {};
  if (!box) return { left: Math.max(stage.left + 12, stage.left + (stage.width - width) / 2), bottom: window.innerHeight - stage.bottom + 24 };
  const left = Math.min(Math.max(stage.left + 12, box.left), stage.right - width - 12);
  return box.bottom + 56 < stage.bottom ? { left, top: box.bottom + 8 } : { left, top: box.top - 46 };
}

/**
 * Change it once: a date, a price or a name was changed on this page, and other places still have the old one. A quiet
 * line under it offers them; Show lists each; a row opens the place where it lives, with Edit, Discard and Keep under
 * the words. Nothing is written before Keep, Undo puts every kept one back, and a note to the people who were sent the
 * old one is left as a draft.
 */
export function ChangeOnce({ here, onOpen, onOpenDraft, onDraftChanged }: {
  /** The page on screen ("docs/Kestrel/Build brief.md"), or null. */
  here: string | null;
  onOpen: (target: HubTarget) => void;
  /** Shows a draft in Mail, as it is kept now. */
  onOpenDraft: (id: string) => Promise<void>;
  /** An open draft is put away before it is written, and shown again after, so what Mail holds is not the old one. */
  onDraftChanged: (id: string, write: () => Promise<void>) => Promise<void>;
}) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [stage, setStage] = useState<Stage>({ at: 'offer' });
  const [fates, setFates] = useState<Fate[]>([]);
  const [left, setLeft] = useState<FollowPlace[]>([]);
  const [told, setTold] = useState<'asking' | 'drafted' | 'no'>('asking');
  const [typing, setTyping] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const api = window.mobius.follow;
  const now = useRef(offer);
  now.current = offer;
  const stageNow = useRef(stage);
  stageNow.current = stage;

  useEffect(() => changeOnce.onOffer((next) => {
    // One being gone through is finished first.
    if (now.current && (stageNow.current.at === 'list' || stageNow.current.at === 'place')) return;
    setOffer(next); setStage({ at: 'offer' }); setFates([]); setLeft(next.change.left); setTold('asking'); setTyping(null); setProblem(null);
  }), []);

  const close = useCallback(() => setOffer(null), []);
  const places = offer?.change.places ?? [];
  const place = stage.at === 'place' ? places[stage.n] : undefined;
  const waiting = places.map((_, i) => i).filter((i) => fates[i] === undefined);
  const atPage = !!offer && here === offer.path;

  const find = place ? whereShown(place) : null;
  const spot = useOnScreen(offer && stage.at === 'offer' && atPage ? [offer.change.new] : null, offer?.change.new ?? '', 'mobius-once-new');
  const placeSpot = useOnScreen(find?.words ?? null, find?.line ?? '', 'mobius-once-old');

  // The bar is as wide as its words, so where it fits is measured once they are drawn.
  const [wide, setWide] = useState(560);
  useLayoutEffect(() => { if (bar.current) setWide(bar.current.offsetWidth); });

  const card = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  // The keyboard goes to what was opened, so Tab and Escape work from there. A place's bar takes it on Keep.
  useLayoutEffect(() => { if (stage.at === 'list' || stage.at === 'done') card.current?.focus({ preventScroll: true }); }, [stage.at]);
  const n = stage.at === 'place' ? stage.n : -1;
  useEffect(() => {
    if (n < 0) return undefined;
    // After the app has opened and taken the focus for its own page.
    const t = window.setTimeout(() => bar.current?.querySelector<HTMLElement>('[data-kind="keep"]')?.focus({ preventScroll: true }), 350);
    return () => window.clearTimeout(t);
  }, [n]);
  useEffect(() => { if (typing !== null) { field.current?.focus(); field.current?.select(); } }, [typing === null]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!offer || !api) return null;
  const { change } = offer;

  const show = (i: number) => {
    const p = places[i]!;
    setTyping(null); setProblem(null);
    setStage({ at: 'place', n: i });
    const target = targetOfPlace(p);
    const words = slideWords(p);
    if (words && p.target.in === 'page') showSlideWith(p.target.path, words);
    if (target) onOpen(target); else if (p.target.in === 'draft') void onOpenDraft(p.target.id);
  };
  const write = async (p: FollowPlace, words?: string): Promise<Fate> => {
    let fate: Fate;
    const go = async () => {
      const done = await api.keep(p.target, words !== undefined && words !== p.new ? { old: p.old, words } : undefined).catch(() => ({ ok: false as const, message: 'That could not be changed.' }));
      if (!done.ok) setProblem(`${p.title}: ${done.message}`); else fate = { kept: done.undo };
    };
    if (p.target.in === 'draft') await onDraftChanged(p.target.id, go); else await go();
    return fate;
  };
  /** After a decision: the next place still waiting, or what was done. */
  const next = (after: Fate[], from: number) => {
    setFates(after); setTyping(null);
    const i = [...places.keys()].map((k) => (from + 1 + k) % places.length).find((k) => after[k] === undefined);
    if (i !== undefined) show(i); else finish(after);
  };
  const finish = (after: Fate[]) => {
    changeOnce.settled(offer.path);
    if (after.some((f) => typeof f === 'object') || change.told.length > 0) setStage({ at: 'done' }); else close();
  };
  const decide = async (i: number, keep: boolean, words?: string) => {
    if (busy) return;
    setBusy(true);
    const fate = keep ? await write(places[i]!, words) : 'discarded' as const;
    setBusy(false);
    if (fate !== undefined) next(Object.assign([...places.map((_, k) => fates[k])], { [i]: fate }), i);
  };
  const all = async (keep: boolean) => {
    if (busy) return;
    setBusy(true); setProblem(null);
    const after: Fate[] = places.map((_, k) => fates[k]);
    // One after another: two places can be in one file.
    for (const i of waiting) after[i] = keep ? await write(places[i]!) : 'discarded';
    setBusy(false); setFates(after);
    if (after.every((f) => f !== undefined)) finish(after);
  };
  const undoAll = async () => {
    setBusy(true); setProblem(null);
    const after = [...fates];
    for (let i = after.length - 1; i >= 0; i--) {
      const fate = after[i];
      if (typeof fate !== 'object') continue;
      const p = places[i]!;
      const back = async () => { const done = await api.undo(fate.kept).catch(() => ({ ok: false as const, message: 'That could not be put back.' })); if (done.ok) after[i] = undefined; else setProblem(`${p.title}: ${done.message}`); };
      if (p.target.in === 'draft') await onDraftChanged(p.target.id, back); else await back();
    }
    setBusy(false); setFates(after);
    if (!after.some((f) => typeof f === 'object')) close();
  };
  const alsoThis = async (p: FollowPlace) => {
    setBusy(true); setProblem(null);
    const fate = await write(p);
    setBusy(false);
    if (typeof fate !== 'object') return;
    setOffer({ ...offer, change: { ...change, places: [...places, p] } });
    setFates([...places.map((_, k) => fates[k]), fate]);
    setLeft((l) => l.filter((x) => x !== p));
  };
  const letter = change.told[0];
  const draftNote = async () => {
    if (!letter) return;
    setBusy(true);
    const made = await api.note(noteTo(letter, change)).catch(() => null);
    setBusy(false);
    if (!made || isNotesFailure(made)) { setProblem(made ? made.message : 'The note could not be written.'); return; }
    setTold('drafted');
    await onOpenDraft(made.id);
  };
  const escape = (e: React.KeyboardEvent, then: () => void) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); then(); } };

  if (stage.at === 'offer') {
    // Only beside what was changed: with another page or app in front, or the words scrolled away, it waits.
    if (!atPage || !spot) return null;
    return (<>
      <Marks spot={spot} kind="new" />
      <div className="once-pill" data-once role="status" style={under(spot.box, 340)}>
        <MobiusMark size={15} /><span>{offerWords(change)}</span>
        <button type="button" className="review-btn" onClick={() => setStage({ at: 'list' })}>Show</button>
        <button type="button" className="ui-undo-x" aria-label="Dismiss" onClick={close}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg></button>
      </div>
    </>);
  }

  if (stage.at === 'place' && place) {
    const shownPage = offer.path.split('/').at(-1)!.replace(/\.md$/, '');
    return (<>
      <Marks spot={placeSpot} kind="old" />
      <div className="once-bar" data-once ref={bar} role="group" aria-label={`Change it here too: ${place.title}`} style={under(placeSpot?.box ?? null, wide)} onKeyDown={(e) => escape(e, () => { if (typing !== null) setTyping(null); else setStage({ at: 'list' }); })}>
        <div className="once-bar-row">
          <MobiusMark size={15} />
          {typing === null ? <Swap old={place.old} now={place.new} />
            : <input ref={field} className="once-field" aria-label="Your own words" value={typing} maxLength={200} onChange={(e) => setTyping(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void decide(stage.n, true, typing); } }} />}
          <span className="once-where">{stage.n + 1} of {places.length} · matches your {shownPage}</span>
          {editable(place) && typing === null && <button type="button" className="review-btn" disabled={busy} onClick={() => setTyping(place.new)}>Edit</button>}
          <button type="button" className="review-btn" disabled={busy} onClick={() => void decide(stage.n, false)}>Discard</button>
          <button type="button" className="review-btn" data-kind="keep" disabled={busy || typing?.trim() === ''} onClick={() => void decide(stage.n, true, typing ?? undefined)}>Keep</button>
        </div>
        {problem && <p className="review-problem" role="alert">{problem}</p>}
      </div>
    </>);
  }

  if (stage.at === 'list') {
    return (
      <div className="once-card" data-once ref={card} role="dialog" aria-label="Also change it here" tabIndex={-1} onKeyDown={(e) => escape(e, close)}>
        <h2>Also change it here <span>{places.length === 1 ? '1 place' : `${places.length} places`}</span></h2>
        <ul role="list">
          {places.map((p, i) => (
            <li key={i}>
              <button type="button" className="once-row" data-fate={fates[i] === undefined ? undefined : fates[i] === 'discarded' ? 'discarded' : 'kept'} disabled={busy || fates[i] !== undefined} onClick={() => show(i)}>
                <Tile app={p.app} />
                <span className="once-words"><b>{p.title}</b>{typeof p.target.expect === 'string' && p.text !== p.old ? <span className="once-line"><Line text={p.text} old={p.old} now={p.new} /></span> : <Swap old={p.old} now={p.new} />}</span>
                {fates[i] !== undefined && <span className="once-fate">{fates[i] === 'discarded' ? 'Discarded' : 'Kept'}</span>}
              </button>
            </li>
          ))}
        </ul>
        {problem && <p className="review-problem" role="alert">{problem}</p>}
        <div className="once-foot">
          <span>Press one to see it</span>
          <button type="button" className="review-btn" disabled={busy} onClick={() => void all(false)}>Discard all</button>
          <button type="button" className="review-btn" data-kind="keep" disabled={busy} onClick={() => void all(true)}>Keep all</button>
        </div>
      </div>
    );
  }

  const kept = fates.filter((f) => typeof f === 'object').length;
  return (
    <div className="once-card" data-once ref={card} role="dialog" aria-label="Changed" tabIndex={-1} onKeyDown={(e) => escape(e, close)}>
      <div className="once-done" role="status">
        <b>{kept === 0 ? 'Nothing else changed' : `Changed in ${kept === 1 ? '1 place' : `${kept} places`}`}</b>
        {kept > 0 && <button type="button" className="review-btn" disabled={busy} onClick={() => void undoAll()}>Undo</button>}
        <button type="button" className="ui-undo-x" aria-label="Close" onClick={close}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8" /></svg></button>
      </div>
      {letter && told === 'asking' && (
        <div className="once-note">
          <Tile app="mail" />
          <div>
            <b>{namesOf(letter.to)} still {letter.to.length === 1 ? 'has' : 'have'} {letter.old}</b>
            <p>From your email{sentOn(letter.day)}, “{letter.subject}”</p>
            <div className="once-acts">
              <button type="button" className="review-btn" disabled={busy} onClick={() => setTold('no')}>Not now</button>
              <button type="button" className="review-btn" data-kind="keep" disabled={busy} onClick={() => void draftNote()}>Draft a note to them</button>
            </div>
          </div>
        </div>
      )}
      {letter && told === 'drafted' && <p className="once-line" role="status">The note is in Drafts. It goes when you press Send.</p>}
      {left.length > 0 && (
        <div className="once-left">
          <h3>Left alone</h3>
          {left.map((p, i) => (
            <div key={i} className="once-note">
              <Tile app={p.app} />
              <div>
                <p>{p.why === 'guests' ? <>“{p.title}” has guests, so it is moved in Calendar.</> : <>“{p.text}” in {p.title} looks like something else.</>}</p>
                <div className="once-acts">
                  {p.why === 'guests' ? <button type="button" className="review-btn" onClick={() => { const t = targetOfPlace(p); if (t) onOpen(t); }}>Open it</button>
                    : <button type="button" className="review-btn" disabled={busy} onClick={() => void alsoThis(p)}>Change it too</button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {problem && <p className="review-problem" role="alert">{problem}</p>}
    </div>
  );
}

/** " on Monday" this past week, " on Dec 2" before it. */
function sentOn(day: string | null): string {
  if (!day) return '';
  const when = new Date(`${day}T12:00:00`);
  return ` on ${daysFrom(when, new Date()) > -7 ? weekdayLabel(when, 'long') : dayLabel(when)}`;
}

/** A place's line with the old words struck and the new ones after them. */
function Line({ text, old, now }: { text: string; old: string; now: string }) {
  const at = wholeAt(text, old);
  if (at < 0) return <>{text} <Swap old={old} now={now} /></>;
  return <>{text.slice(0, at)}<Swap old={old} now={now} />{text.slice(at + old.length)}</>;
}
