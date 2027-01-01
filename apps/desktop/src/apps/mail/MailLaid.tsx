import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MailContent } from '@mobius/shared';
import { formatWith } from '../../common/time/dates';
import { clock, localDate } from '../../common/time/calendar-view';
import { calm, canMove, EASE_SPRING } from '../../common/basics/spring';
import { cityWhere, countriesOf, readCities, type City } from '../../common/earth/earth';
import { byName, factsIn, worthLaying, type DayFact, type Fact, type MailFacts } from './mail-facts';
import type { PickedTime } from './MailTimes';
import './mail-laid.css';

/** The cities that come with Mobius, read once; none where Maps is not there. */
let cities: Promise<Map<string, City[]>> | null = null;
const readAll = () => (cities ??= (window.mobius.maps?.cities() ?? Promise.resolve('')).then((text) => byName(readCities(text))).catch(() => new Map<string, City[]>()));

/** What the email holds at a glance, when it holds enough for that to help. */
export function useFacts(content: MailContent): MailFacts | null {
  const [known, setKnown] = useState<Map<string, City[]> | null>(null);
  useEffect(() => { let gone = false; void readAll().then((all) => { if (!gone) setKnown(all); }); return () => { gone = true; }; }, []);
  return useMemo(() => {
    const facts = known && factsIn(content.text, new Date(content.dateMs), known);
    return facts && worthLaying(facts) ? facts : null;
  }, [known, content.text, content.dateMs]);
}

/** Where words stand on screen in the open email, whichever way it is drawn; null when they are not there as written. */
export function wordsAt(reader: HTMLElement | null, words: string): { rect: DOMRect; range: Range } | null {
  const frame = reader?.querySelector<HTMLIFrameElement>('iframe'), root = frame?.contentDocument?.body ?? reader?.querySelector('.mail-text');
  if (!root) return null;
  const all = (root.ownerDocument).createTreeWalker(root, NodeFilter.SHOW_TEXT), at: [Text, number][] = [];
  let text = '';
  for (let n = all.nextNode(); n; n = all.nextNode()) { const t = n as Text; for (let i = 0; i < t.data.length; i++) { const c = /\s/.test(t.data[i]!) ? ' ' : t.data[i]!; if (c === ' ' && text.endsWith(' ')) continue; text += c; at.push([t, i]); } }
  const i = text.indexOf(words), first = at[i], last = at[i + words.length - 1];
  if (i < 0 || !first || !last) return null;
  const range = root.ownerDocument.createRange();
  range.setStart(...first); range.setEnd(last[0], last[1] + 1);
  const r = range.getBoundingClientRect(), f = frame?.getBoundingClientRect();
  return { rect: new DOMRect(r.left + (f?.left ?? 0), r.top + (f?.top ?? 0), r.width, r.height), range };
}

const MS = 560;
/** The words go from where they stood to where they are now, or back. They are their own words the whole way. */
function carry(words: string, from: DOMRect, to: DOMRect, look: HTMLElement, delay: number): void {
  const copy = document.createElement('span'), { font, color } = getComputedStyle(look);
  copy.className = 'mail-laid-flies';
  copy.setAttribute('aria-hidden', 'true');
  copy.textContent = words;
  Object.assign(copy.style, { left: `${to.left}px`, top: `${to.top}px`, font, color });
  document.body.append(copy);
  const run = copy.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)`, opacity: 1 }, { opacity: 1, offset: 0.96 }, { transform: 'none', opacity: 0 }], { duration: MS, delay, easing: EASE_SPRING, fill: 'backwards' });
  run.onfinish = run.oncancel = () => copy.remove();
}

const dayWords = (d: DayFact): string => {
  const day = (iso: string) => formatWith(localDate(iso), { weekday: 'short', month: 'short', day: 'numeric' });
  return d.start.length > 10 ? `${day(d.start)}, ${clock(d.start)}` : d.end > d.start ? `${day(d.start)} to ${day(d.end)}` : day(d.start);
};

/**
 * An email laid out: its days, amounts and cities lift out of its words into one card over it, and go back when it closes.
 * Each is a press away from where it says so; a day opens that day.
 */
export function MailLaid({ facts, text, reader, closing, onClosed, onClose, onPick }: {
  facts: MailFacts; text: string; reader: () => HTMLElement | null;
  /** It is on its way out: the words go back, then it is gone. */ closing: boolean; onClosed: () => void; onClose: () => void;
  onPick: (picked: PickedTime) => void;
}) {
  const box = useRef<HTMLElement>(null), [near, setNear] = useState<Fact | null>(null);
  const moves = () => canMove() && !calm();
  /** The room between the card and what is under it, which comes and goes with it. */
  const gap = () => parseFloat(getComputedStyle(box.current!.parentElement!).rowGap) || 0;
  const fly = (back: boolean) => {
    const all = [...(box.current?.querySelectorAll<HTMLElement>('[data-words]') ?? [])], high = (box.current?.offsetHeight ?? 0) + gap();
    all.forEach((el, i) => {
      const said = wordsAt(reader(), el.dataset['words']!)?.rect, here = el.getBoundingClientRect();
      if (!said || !moves() || here.top > window.innerHeight) return;
      // The email's text stands lower while the card is over it: the words start, and end, where it is without it.
      const without = new DOMRect(said.left, said.top - high, said.width, said.height);
      if (without.top > window.innerHeight) return;
      if (back) { el.style.visibility = 'hidden'; carry(el.dataset['words']!, here, without, el, 0); }
      else { carry(el.dataset['words']!, without, here, el, i * 24); el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.9 }, { opacity: 1 }], { duration: MS, delay: i * 24, easing: EASE_SPRING, fill: 'backwards' }); }
    });
  };
  const opens = (back: boolean) => {
    const el = box.current!, from = { height: '0px', marginBottom: `-${gap()}px`, opacity: 0 }, to = { height: `${el.offsetHeight}px`, marginBottom: '0px', opacity: 1 };
    return moves() ? el.animate(back ? [to, from] : [from, to], { duration: MS, easing: EASE_SPRING, fill: back ? 'forwards' : 'none' }) : el.animate([{ opacity: back ? 1 : 0 }, { opacity: back ? 0 : 1 }], { duration: canMove() ? 150 : 0, fill: back ? 'forwards' : 'none' });
  };
  useLayoutEffect(() => { fly(false); opens(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { if (closing) { fly(true); const run = opens(true); run.onfinish = onClosed; } }, [closing]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Shows where the email says it. */
  const show = (f: Fact) => {
    const at = wordsAt(reader(), f.words);
    if (!at) return;
    at.range.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
    const page = at.range.startContainer.ownerDocument?.getSelection();
    page?.removeAllRanges(); page?.addRange(at.range);
  };
  const places = facts.cities.length > 0;
  const on = near ? facts.cities.filter((c) => near.about.includes(c.words) || near === c) : [];
  const lit = (f: Fact) => ({ onPointerEnter: () => setNear(f), onPointerLeave: () => setNear(null), onFocus: () => setNear(f), onBlur: () => setNear(null) });
  return (
    <section ref={box} className="mail-laid" aria-label="At a glance" data-map={places || undefined} onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <button type="button" className="mail-laid-close" aria-label="Close at a glance" title="Close (Esc)" onClick={onClose}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.500 5.500 9 9M14.500 5.500l-9 9" /></svg></button>
      {places && <FactMap facts={facts} on={on.map((c) => c.city)} onShow={show} lit={lit} />}
      <div className="mail-laid-facts">
        {facts.days.length > 0 && (
          <div role="group" aria-label="Days"><h2>Days</h2><ul>{facts.days.map((d) => (
            <li key={d.from}><button type="button" {...lit(d)} title="See your day" onClick={(e) => { const el = e.currentTarget; onPick({ time: { from: d.from, to: d.to, start: d.start, end: d.end }, text, where: () => el.getBoundingClientRect() }); }}>
              <b data-words={d.words}>{dayWords(d)}</b><span className="mail-laid-about">{d.about}</span>
            </button></li>))}</ul></div>)}
        {facts.sums.length > 0 && (
          <div role="group" aria-label="Costs"><h2>Costs</h2><ul>{facts.sums.map((s) => (
            <li key={s.from} data-total={s.total || undefined}><button type="button" {...lit(s)} title="Show it in the email" onClick={() => show(s)}>
              <span className="mail-laid-about">{s.about || 'Amount'}</span><b>{s.near && <i>{s.near} </i>}<span data-words={s.words}>{s.words}</span></b>
            </button></li>))}</ul></div>)}
      </div>
    </section>
  );
}

const W = 640, H = 220;
/** The cities on Mobius's own Earth: nothing is asked of the web for it. */
function FactMap({ facts, on, onShow, lit }: { facts: MailFacts; on: readonly City[]; onShow: (f: Fact) => void; lit: (f: Fact) => object }) {
  const [land, setLand] = useState<[number, number][][] | null>(null);
  useEffect(() => {
    let gone = false;
    void import('../../common/earth/earth.json').then((m) => {
      const rings = countriesOf(m.default).features.flatMap((f) => (f.geometry.type === 'Polygon' ? f.geometry.coordinates : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates.flat() : []));
      if (!gone) setLand(rings as [number, number][][]);
    });
    return () => { gone = true; };
  }, []);
  const view = useMemo(() => {
    const flat = (lon: number, lat: number): [number, number] => [lon, -Math.log(Math.tan(Math.PI / 4 + (Math.max(-84, Math.min(84, lat)) * Math.PI) / 360)) * (180 / Math.PI)];
    const spots = facts.cities.map((c) => flat(c.city.lon, c.city.lat)), xs = spots.map((p) => p[0]), ys = spots.map((p) => p[1]);
    const mid = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2] as const;
    // At least some twelve degrees across, so one city still has its country around it.
    const scale = Math.min(W / Math.max(12, (Math.max(...xs) - Math.min(...xs)) * 1.7), H / Math.max(5, (Math.max(...ys) - Math.min(...ys)) * 2));
    const at = (p: readonly [number, number]): [number, number] => [(p[0] - mid[0]) * scale + W / 2, (p[1] - mid[1]) * scale + H / 2];
    const line = (ring: readonly [number, number][]) => {
      const all = ring.map(([lon, lat]) => at(flat(lon, lat)));
      if (all.every((p) => p[0] < 0) || all.every((p) => p[0] > W) || all.every((p) => p[1] < 0) || all.every((p) => p[1] > H)) return '';
      return `M${all.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}Z`;
    };
    return { dots: spots.map(at), land: land?.map(line).join('') ?? '' };
  }, [facts.cities, land]);
  return (
    <div className="mail-laid-map" role="group" aria-label="Places">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        {view.land && <path className="mail-laid-land" d={view.land} />}
        {facts.ways.map(([a, b]) => { const [x1, y1] = view.dots[a]!, [x2, y2] = view.dots[b]!; return <path key={`${a}-${b}`} className="mail-laid-way" pathLength={1} d={`M${x1} ${y1}Q${(x1 + x2) / 2 + (y2 - y1) * 0.18} ${(y1 + y2) / 2 - (x2 - x1) * 0.18} ${x2} ${y2}`} />; })}
      </svg>
      {facts.cities.map((c, i) => (
        <button key={c.from} type="button" className="mail-laid-city" data-on={on.includes(c.city) || undefined} data-left={view.dots[i]![0] > W * 0.7 || undefined} style={{ left: `${(view.dots[i]![0] / W) * 100}%`, top: `${(view.dots[i]![1] / H) * 100}%` }} title={`${cityWhere(c.city)}. Show it in the email`} onClick={() => onShow(c)} {...lit(c)}>
          <i aria-hidden="true" /><b data-words={c.words}>{c.words}</b>
        </button>
      ))}
    </div>
  );
}
