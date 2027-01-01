/** The cards over the map: one place, a way on foot, the next thing today, a sheet, something in the sky. */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { CalendarEvent } from '@mobius/shared';
import { Button, Select, TextField } from '../../ui';
import { PLACE_COLORS, type Place, type PlaceColor, type Spot } from './maps-format';
import { distanceWords, spotWords, usesMiles } from './maps-geo';
import { MAP_ICONS } from './maps-icons';
import { NO_NUMBER, ramp, type Row, type Scale } from './maps-sheet';
import { brightness, compass, constellationOf, FACTS, farKm, lightWords, moon, risesAndSets, roundTheSun, whereInSky, whereWords, type BodyId, type InSky, type Look } from './maps-sky';
import type { Step, Walk } from './maps-walk';
import { clock, hourWords } from './MapsTime';
import type { SkyThing } from './SkyView';
import type { Shown } from './useSheets';
import type { Way } from './useWay';

export function Card({ label, title, line, over, onClose, children, side }: { label: string; title: ReactNode; line?: ReactNode; over?: ReactNode; onClose?: () => void; children?: ReactNode; side?: 'right' }) {
  return (
    <section className="maps-card" aria-label={label} data-side={side}>
      {onClose && <button type="button" className="maps-x" aria-label={`Close ${label}`} onClick={onClose}>{MAP_ICONS.close}</button>}
      {over && <p className="maps-over">{over}</p>}
      <h2>{title}</h2>{line && <p className="maps-line">{line}</p>}
      {children}
    </section>
  );
}
const Facts = ({ all }: { all: readonly (readonly [string, ReactNode] | null)[] }) => (all.some(Boolean) ? <dl className="maps-facts">{all.map((f) => f && <div key={f[0]}><dt>{f[0]}</dt><dd>{f[1]}</dd></div>)}</dl> : null);

const short = (s: Step): string => { const on = s.name || 'a path', far = distanceWords(s.metres); return s.turn === 'left' ? `Left on ${on}, ${far}` : s.turn === 'right' ? `Right on ${on}, ${far}` : s.turn === 'on' ? `On along ${on}, ${far}` : `${on[0]!.toUpperCase()}${on.slice(1)}, ${far}`; };
export const wayText = (w: Walk): string => w.steps.map((s, i) => `${i + 1}. ${short(s)}`).join('\n');
/** How to get there on foot, and when to leave for something that starts at an hour. */
export function WayPart({ way, starts, now }: { way: Way | null; starts?: Date; now: Date }) {
  const [all, setAll] = useState(false);
  if (!way) return null;
  if (way.is === 'looking') return <p className="maps-small" role="status">Finding a way on foot…</p>;
  if (way.is === 'none') return <p className="maps-small">{way.why}</p>;
  // Five minutes to spare, and a round five: the pace is only a guess.
  const { walk } = way, leave = starts && new Date(Math.floor((+starts - (walk.minutes + 5) * 60_000) / 300_000) * 300_000), steps = all ? walk.steps : walk.steps.slice(0, 5);
  return (
    <div className="maps-way">
      <p className="maps-leave">{MAP_ICONS.clock}<span><b>{leave ? (+leave > +now ? `Leave at ${clock(leave)}` : 'Leave now') : `About ${walk.minutes} ${walk.minutes === 1 ? 'minute' : 'minutes'} on foot`}</b>{leave ? `About ${walk.minutes} ${walk.minutes === 1 ? 'minute' : 'minutes'} on foot, ${distanceWords(walk.metres)}` : distanceWords(walk.metres)}</span></p>
      <ol>{steps.map((s, i) => <li key={i}>{short(s)}</li>)}</ol>
      {walk.steps.length > 5 && <button type="button" className="maps-link" onClick={() => setAll(!all)}>{all ? 'Fewer steps' : `${walk.steps.length - 5} more steps`}</button>}
    </div>
  );
}

const COLOR_NAMES: Record<PlaceColor, string> = { red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', blue: 'Blue', violet: 'Violet', grey: 'Grey' };
export function PlaceCard({ place, away, onChange, onRemove, onClose, children }: { place: Place; away: string | null; onChange: (p: Partial<Place>) => void; onRemove: () => void; onClose: () => void; children?: ReactNode }) {
  const [name, setName] = useState(place.name), [note, setNote] = useState(place.note ?? '');
  useEffect(() => { setName(place.name); setNote(place.note ?? ''); }, [place.id, place.name, place.note]);
  const keep = () => { if (name.trim() && name !== place.name) onChange({ name: name.trim() }); else setName(place.name); };
  return (
    <Card label={place.name} onClose={onClose} title={<input className="maps-name" aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} onBlur={keep} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />} line={away ?? spotWords(place)}>
      <textarea className="maps-note" aria-label="Note" placeholder="Note" rows={note.includes('\n') || note.length > 40 ? 3 : 1} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note !== (place.note ?? '')) onChange({ note: note.trim() || undefined }); }} />
      <div className="maps-colors" role="radiogroup" aria-label="Color">{PLACE_COLORS.map((c) => <button key={c} type="button" role="radio" aria-checked={(place.color ?? 'red') === c} aria-label={COLOR_NAMES[c]} title={COLOR_NAMES[c]} data-color={c} onClick={() => onChange({ color: c })} />)}</div>
      {children}
      <div className="maps-row maps-end"><Button kind="quiet" danger onClick={onRemove}>Remove</Button></div>
    </Card>
  );
}

/** Where the person is: said by them, never taken. */
export function HereCard({ home, guess, onSet, onForget, onClose }: { home: (Spot & { name: string }) | null; guess: string | null; onSet: (words: string) => Promise<string | null>; onForget: () => void; onClose: () => void }) {
  const [words, setWords] = useState(''), [problem, setProblem] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const go = async () => { if (!words.trim() || busy) return; setBusy(true); setProblem(null); const p = await onSet(words.trim()); setBusy(false); if (p) setProblem(p); else onClose(); };
  return (
    <Card label="Where you are" onClose={onClose} title={home ? home.name : 'Where are you?'} line={home ? 'Where ways start, and the sky is seen from' : `Maps doesn’t look this up by itself.${guess ? ` Until you say, the sky is the one over ${guess}, by your clock.` : ''}`}>
      <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <TextField label="Address or city" hideLabel placeholder={home ? 'Another address or city' : 'Address or city'} value={words} onChange={setWords} />
        {problem && <p className="maps-small" role="alert">{problem}</p>}
        <p className="maps-small">An address is sent to OpenStreetMap to find it. A city is not. Or press the map and choose I’m here.</p>
        <div className="maps-row"><Button kind="primary" type="submit" disabled={busy || !words.trim()}>{busy ? 'Looking…' : 'Set'}</Button>{home && <Button onClick={onForget}>Forget it</Button>}</div>
      </form>
    </Card>
  );
}

export function DayCard({ event, others, spot, home, way, now, looking, problem, onShow, onHere, onEvent, onSend, onClose }: { event: CalendarEvent; others: readonly CalendarEvent[]; spot: (Spot & { name: string }) | null; home: boolean; way: Way | null; now: Date; looking: boolean; problem: string | null; onShow: () => void; onHere: () => void; onEvent: (e: CalendarEvent) => void; onSend: ((w: Walk) => void) | null; onClose: () => void }) {
  const who = event.attendees?.[0], walkWay = way?.is === 'found' ? way.walk : null;
  return (
    <Card label="Your day" over={`${clock(new Date(event.start))}, from your calendar`} title={event.title} line={event.location.split('\n')[0]} onClose={onClose}>
      {spot ? <WayPart way={way} starts={new Date(event.start)} now={now} /> : problem && <p className="maps-small" role="alert">{problem}</p>}
      <div className="maps-row">
        {!spot && <Button kind="primary" disabled={looking} title="Sends the address to OpenStreetMap to find it" onClick={onShow}>{looking ? 'Looking…' : 'Find on the map'}</Button>}
        {spot && !home && <Button kind="primary" onClick={onHere}>Say where you are</Button>}
        {walkWay && <Button onClick={() => void navigator.clipboard.writeText(wayText(walkWay))}>Copy the steps</Button>}
        {walkWay && who && onSend && <Button onClick={() => onSend(walkWay)}>Send to {(who.name || who.email).split(/[ @]/)[0]}</Button>}
      </div>
      {others.length > 0 && <ul className="maps-later" aria-label="Later today">{others.slice(0, 4).map((e) => <li key={`${e.id}${e.start}`}><button type="button" onClick={() => onEvent(e)}><span>{clock(new Date(e.start))}</span>{e.title}</button></li>)}</ul>}
    </Card>
  );
}

const plain = (n: number) => (Math.abs(n) >= 1000 ? n.toLocaleString() : String(+n.toPrecision(6)));
function Legend({ scale, dark }: { scale: Scale; dark: boolean }) {
  return <div className="maps-legend"><div aria-hidden="true">{ramp(dark).map((c) => <i key={c} style={{ background: c }} />)}</div><p>{Array.from({ length: scale.steps + 1 }, (_, i) => <span key={i}>{plain(scale.from + i * scale.step)}{i === scale.steps ? '+' : ''}</span>)}</p></div>;
}
export function SheetCard({ shown, dark, point, onColor, onOpen, onRemove, onShow, onClosePoint }: { shown: Shown; dark: boolean; point: Row | null; onColor: (head: string | undefined) => void; onOpen: () => void; onRemove: () => void; onShow: () => void; onClosePoint: () => void }) {
  const { layer, rows, without, scale, problem, heads } = shown, said = layer.color ? `${layer.color}` : '';
  const choices = [{ value: '', label: 'One color' }, ...heads.filter((h) => h !== layer.lat && h !== layer.lon && h !== layer.city && h !== layer.name).map((h) => ({ value: h, label: h }))];
  return (
    <Card label={`${layer.workbook}, places`} title={layer.workbook} line={problem ?? `${rows.length} ${rows.length === 1 ? 'row' : 'rows'} from Sheets${layer.sheet === 'Sheet 1' ? '' : `, ${layer.sheet}`}`}>
      {without > 0 && <p className="maps-small">{without} {without === 1 ? 'row says' : 'rows say'} no place Maps knows, so {without === 1 ? 'it isn’t' : 'they aren’t'} shown.</p>}
      {heads.length > 0 && <Select label="Color by" value={said} choices={choices} onChange={(v) => onColor(v || undefined)} />}
      {scale && <Legend scale={scale} dark={dark} />}
      {scale && rows.some((r) => r.value === null) && <p className="maps-small"><i className="maps-dot" style={{ background: NO_NUMBER }} /> No number there</p>}
      {point && <div className="maps-point"><button type="button" className="maps-x" aria-label="Close this row" onClick={onClosePoint}>{MAP_ICONS.close}</button><h3>{point.name}</h3><Facts all={point.cells.slice(0, 7).map((c) => [c.head, c.said] as const)} /></div>}
      <div className="maps-row"><Button onClick={onOpen}>Open sheet</Button>{rows.length > 0 && <Button onClick={onShow}>Show all</Button>}<Button kind="quiet" danger onClick={onRemove}>Remove</Button></div>
    </Card>
  );
}

const million = (km: number): string => { const v = usesMiles() ? km / 1.609344 : km, u = usesMiles() ? 'mi' : 'km'; return v >= 1e9 ? `${(v / 1e9).toFixed(2)} billion ${u}` : v >= 1e6 ? `${Math.round(v / 1e6)} million ${u}` : `${Math.round(v / 100) * 100} ${u}`.replace(/^\d+/, (n) => (+n).toLocaleString()); };
const AU = 149_597_870.7;
/** Between two bodies, straight across, in kilometers. */
export const between = (a: BodyId, b: BodyId, when: Date): number => { const p = roundTheSun(a, when), q = roundTheSun(b, when); return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) * AU; };
export function PlanetCard({ id, when, onFly, onSky, onEarth, onClose }: { id: BodyId; when: Date; onFly: () => void; onSky: () => void; onEarth: () => void; onClose: () => void }) {
  const f = FACTS[id], km = farKm(id, when), years = (f.year ?? 0) / 365.25, hours = f.day ?? 0;
  return (
    <Card label={id} title={id} line={f.place} onClose={onClose}>
      <Facts all={[
        id === 'Earth' ? null : ['From Earth', million(km)], id === 'Earth' ? null : ['Its light takes', lightWords(km)],
        f.year ? ['A year there', years < 2 ? `${Math.round(f.year)} days` : `${years.toFixed(years < 100 ? 1 : 0)} years`] : null, hours ? [id === 'Sun' ? 'Turns in' : 'A day there', hours > 72 ? `${Math.round(hours / 24)} days` : `${+hours.toFixed(1)} hours`] : null,
        ['Across', million(f.across)], f.moons ? ['Known moons', f.moons] : null]} />
      <div className="maps-row"><Button kind="primary" onClick={onFly}>Fly there</Button>{id === 'Earth' ? <Button onClick={onEarth}>Open the map</Button> : <Button onClick={onSky}>In {hourWords(when).startsWith('Tonight') ? 'tonight’s' : 'the'} sky</Button>}</div>
    </Card>
  );
}
export function BetweenCard({ pair, when, onClose }: { pair: readonly BodyId[]; when: Date; onClose: () => void }) {
  const km = pair.length === 2 ? between(pair[0]!, pair[1]!, when) : 0;
  return <Card label="Measuring" title={km ? million(km) : 'Measure'} line={km ? `From ${pair[0]} to ${pair[1]}, ${hourWords(when).toLowerCase().replace(/ (am|pm)$/, (m) => m.toUpperCase())}` : pair.length ? `From ${pair[0]} to… press another` : 'Press two planets'} onClose={onClose}>{km > 0 && <Facts all={[['Light takes', lightWords(km)], ['Times Earth to Sun', (km / AU).toFixed(2)]]} />}</Card>;
}

export function SkyCard({ thing, stands, means, at, place, when, look, onChoose, onPlanets, onClose }: { thing: SkyThing | null; stands: InSky | null; means: string | null; at: Spot; place: string; when: Date; look: Look; onChoose: (t: SkyThing) => void; onPlanets: (id: BodyId) => void; onClose: () => void }) {
  const minute = Math.floor(+when / 60_000), body = thing?.is === 'body' ? thing.id : null;
  const seen = useMemo(() => (body ? { ...risesAndSets(body, at, when), light: brightness(body, when), among: constellationOf(body, when) } : null), [body, at, minute]); // eslint-disable-line react-hooks/exhaustive-deps
  const up = useMemo(() => (['Moon', 'Venus', 'Jupiter', 'Mars', 'Saturn', 'Mercury', 'Sun'] as BodyId[]).map((id) => ({ id, ...whereInSky(id, at, when) })).filter((b) => b.alt > 0), [at, minute]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = moon(when);
  if (thing && stands) return (
    <Card label={thing.is === 'body' ? thing.id : thing.name} title={thing.is === 'body' ? thing.id : thing.name} line={whereWords(stands)} side="right" onClose={onClose}>
      <Facts all={[
        body === 'Moon' ? ['Tonight it is', m.name] : null, body === 'Moon' ? ['Lit', `${Math.round(m.lit * 100)}%`] : null, thing.is === 'constellation' && means ? ['It means', means] : null, thing.is === 'star' ? ['What it is', 'A star'] : null,
        seen && seen.among && body !== 'Sun' ? ['Among the stars of', seen.among] : null, seen?.rises ? ['Rises', clock(seen.rises)] : null, seen?.sets ? ['Sets', clock(seen.sets)] : null,
        seen && seen.light !== null && body !== 'Sun' && body !== 'Moon' ? ['To see it', seen.light < 5.5 ? 'Your eyes are enough' : seen.light < 9 ? 'Binoculars' : 'A telescope'] : null]} />
      {body && body !== 'Moon' && <div className="maps-row"><Button onClick={() => onPlanets(body)}>Among the planets</Button></div>}
    </Card>
  );
  return (
    <Card label="The sky" title={hourWords(when)} line={`${place}, facing ${compass(look.az)}`} side="right">
      {up.length ? <ul className="maps-up">{up.slice(0, 6).map((b) => <li key={b.id}><button type="button" onClick={() => onChoose({ is: 'body', id: b.id })}><b>{b.id}</b><span>{b.id === 'Moon' ? m.name : whereWords(b).replace(/^A third of the way up/, 'Fairly low')}</span></button></li>)}</ul> : <p className="maps-small">No planet is up at this hour.</p>}
    </Card>
  );
}
