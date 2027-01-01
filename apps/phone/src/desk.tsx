/** The Desk on a phone: what needs the person, the rest of today, and what to go on with; and a space's own things. */
import { useEffect, useState } from 'react';
import type { PhoneDesk, PhoneThing } from '@mobius/shared';
import { Between, Field, From, Lead, local, lookAt, NAMES, Over, Round, Row, time, useHere, useSee, whenOf, type View } from './here';
import { Icon, Tile } from './icons';
import type { Waiting } from './keep';

export const APPS = ['mail', 'calendar', 'tasks', 'notes'] as const;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Where a thing found or listed opens. */
export const viewOf = (t: PhoneThing): View => (t.app === 'mail' ? { at: 'email', id: t.id, name: t.title } : t.app === 'notes' ? { at: 'note', path: t.id, name: t.title } : t.app === 'tasks' ? { at: 'tasks', view: `list:${t.id}` } : t.app === 'calendar' ? { at: 'calendar', day: t.id } : { at: 'chat', conversation: t.id, name: t.title });
const viewOfItem = (key: string, title: string): View => (key.startsWith('chat:') ? { at: 'chat', conversation: key.slice(5), name: title } : key.startsWith('mail:') ? { at: 'email', id: key.slice(5), name: title } : { at: 'ready', key, name: title });
const verbOf = (key: string) => (key.startsWith('chat:') ? 'Look' : 'Read');

/** What was added on the phone with the computer off, or could not be done there. */
export function Held({ held }: { held: readonly Waiting[] }) {
  const { away, takeBack, open } = useHere();
  if (held.length === 0) return null;
  const nameOf = (w: Waiting) => (w.kind === 'photo' ? 'Photo' : w.kind === 'voice' ? 'Voice note' : w.kind === 'text' ? w.text : w.title);
  const tileOf = (w: Waiting) => (w.kind === 'photo' ? 'photo' : w.kind === 'voice' ? 'note' : w.kind === 'text' ? 'agent' : w.app);
  const opens = (w: Waiting) => (w.kind === 'do' && w.doing.act === 'reply' ? () => open({ at: 'email', id: (w.doing as { id: string }).id, name: w.title }) : undefined);
  return <section className="card"><h2>{away ? 'Goes when your computer is on' : 'Waiting to go'}</h2><ul>{held.map((w) => <Row key={w.id} tile={<Tile app={tileOf(w)} />} title={nameOf(w)} text={w.problem ?? `${w.kind === 'voice' ? `${clock(w.seconds)}, ` : ''}${time(w.at)}`} onClick={opens(w)} end={<button type="button" className="tap" aria-label={`Take back ${nameOf(w)}`} onClick={() => void takeBack(w.id)}><Icon name="close" size={18} /></button>} />)}</ul></section>;
}

function Carry({ things }: { things: readonly PhoneThing[] }) {
  const { open } = useHere();
  return <ul className="carry">{things.map((t) => <li key={`${t.app}${t.id}`}><button type="button" onClick={() => open(viewOf(t))}><span className="paper"><b>{t.title}</b>{t.text && <span>{t.text}</span>}{t.app === 'agent' && t.at && <span>{whenOf(t.at)}</span>}</span><span className="which"><Tile app={t.app} size={20} /><span>{t.title}</span></span></button></li>)}</ul>;
}

/** What is typed in the Desk's field, found in the apps; asking Mobius is always the first of it. */
function Found({ query, onAsk }: { query: string; onAsk: () => void }) {
  const { link, away, open } = useHere();
  const [found, setFound] = useState<PhoneThing[]>([]);
  const words = query.trim(), low = words.toLowerCase();
  useEffect(() => {
    if (away || words.length < 2) { setFound([]); return undefined; }
    let live = true;
    const t = window.setTimeout(() => { void link.ask<PhoneThing[]>({ kind: 'look', at: 'find', query: words }).then((f) => { if (live) setFound(f); }, () => undefined); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [link, away, words]);
  return (
    <ul className="card found">
      <Row tile={<Tile app="agent" />} title={`Ask Mobius “${words}”`} text="" onClick={onAsk} />
      {APPS.filter((a) => NAMES[a].toLowerCase().startsWith(low)).map((a) => <Row key={a} tile={<Tile app={a} />} title={NAMES[a]} text="" onClick={() => open({ at: a })} />)}
      {found.map((f) => <Row key={`${f.app}${f.id}${f.title}`} tile={<Tile app={f.app} />} title={f.title} text={[f.text, f.at ? whenOf(f.at) : ''].filter(Boolean).join(', ')} onClick={() => open(viewOf(f))} />)}
    </ul>
  );
}

export function Desk({ desk, from, old, offer }: { desk: PhoneDesk | null; from: number | null; /** The computer has a Mobius from before the apps came to the phone. */ old: boolean; offer?: { on: () => void } | undefined }) {
  const { away, held, open, ask, photo } = useHere();
  const [between, setBetween] = useState(false), [apps, setApps] = useState(false), [query, setQuery] = useState('');
  // What is said to wait for something is on its own row there; the rest is in a list of its own.
  const waits = (key: string) => held.some((w) => w.kind === 'do' && !w.problem && (('key' in w.doing && w.doing.key === key) || (w.doing.act === 'reply' && key === `mail:${w.doing.id}`)));
  const rest = held.filter((w) => !(w.kind === 'do' && !w.problem && desk?.items.some((i) => ('key' in w.doing && w.doing.key === i.key) || (w.doing.act === 'reply' && i.key === `mail:${w.doing.id}`))));
  return (
    <main className="screen desk">
      <header className="desk-top"><button type="button" className="desk-name" aria-label="Desk. What is open, and your spaces" onClick={() => setBetween(true)}><h1>Desk</h1><Icon name="down" size={18} /></button>{desk && desk.chats.length > 0 && <Round icon="history" label="Threads" onClick={() => open({ at: 'chats' })} />}</header>
      <div className="grow">
        {query.trim() ? <Found query={query} onAsk={() => { const q = query; setQuery(''); void ask(q.trim()); }} /> : <>
          <From see={{ from, problem: away && !desk ? 'Your computer can’t be reached. What you add here waits on your phone.' : '' }} />
          <Held held={rest} />
          {desk && desk.items.length > 0 && <section className="card"><h2>Needs you</h2><ul>{desk.items.map((i) => { const go = () => open(viewOfItem(i.key, i.title)), wait = waits(i.key), told = i.key.startsWith('told:'); return <Row key={i.key} tile={<Tile app={i.app} />} title={i.title} text={wait ? 'Goes when your computer is on' : i.text} onClick={told ? undefined : go} end={told ? undefined : wait ? <span className="waits">Waiting</span> : <button type="button" className="pill" aria-label={`${verbOf(i.key)}: ${i.title}`} onClick={go}>{verbOf(i.key)}</button>} />; })}</ul></section>}
          {desk && desk.today.length > 0 && <section className="card"><h2>Today</h2><ul className="day">{desk.today.map((t, n) => <li key={n}><button type="button" onClick={() => open({ at: t.app })}><time data-late={t.late || undefined}>{t.start ? time(local(t.start)).replace(/\s?[AP]M$/i, '') : t.late ? 'Late' : t.app === 'calendar' ? 'All day' : ''}</time><span>{t.title}</span></button></li>)}</ul></section>}
          {desk && desk.items.length === 0 && desk.today.length === 0 && <p className="none">Nothing is waiting for you.</p>}
          {desk && desk.carry.length > 0 && <><h2 className="carry-name">Carry on</h2><Carry things={desk.carry} /></>}
          {old && <p className="none">Update Mobius on your computer to open your apps here.</p>}
          {offer && <button type="button" className="offer" onClick={offer.on}>Tell me when something waits</button>}
        </>}
      </div>
      <div className="foot with-apps">
        {!old && <button type="button" className="all" aria-label="All apps" onClick={() => setApps(true)}><Icon name="grid" /></button>}
        <Field hint={old ? 'Ask Mobius' : 'Find, open or ask'} lead={<Lead />} onChange={old ? undefined : setQuery} onText={(t) => void ask(t)} onPhoto={(f) => photo(f)} onVoice={() => open({ at: 'voice' })} />
      </div>
      {between && <Between here="Desk" onClose={() => setBetween(false)} />}
      {apps && <AllApps onClose={() => setApps(false)} />}
    </main>
  );
}

function AllApps({ onClose }: { onClose: () => void }) {
  const { open } = useHere();
  return (
    <Over label="All apps" className="apps" onClose={onClose}>
      <ul>{APPS.map((a) => <li key={a}><button type="button" onClick={() => { onClose(); open({ at: a }); }}><Tile app={a} size={56} /><span>{NAMES[a]}</span></button></li>)}</ul>
      <p className="why">Your other apps are on your computer for now.</p>
      <button type="button" className="all" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
    </Over>
  );
}

/** One space: what waits in it, and what it holds that opens here. */
export function Space({ id, name }: { id: string; name: string }) {
  const { open } = useHere(), see = useSee<PhoneDesk>({ kind: 'look', at: 'desk', space: id }), d = see.value;
  const [between, setBetween] = useState(false);
  return (
    <main className="screen desk">
      <header className="desk-top"><button type="button" className="desk-name" aria-label={`${name}. What is open, and your spaces`} onClick={() => setBetween(true)}><h1>{name}</h1><Icon name="down" size={18} /></button></header>
      <div className="grow">
        <From see={see} />
        {d && d.items.length > 0 && <section className="card"><h2>Needs you</h2><ul>{d.items.map((i) => <Row key={i.key} tile={<Tile app={i.app} />} title={i.title} text={i.text} onClick={() => open(viewOfItem(i.key, i.title))} />)}</ul></section>}
        {d && d.carry.length > 0 && <section className="card"><ul>{d.carry.map((t) => <Row key={`${t.app}${t.id}`} tile={<Tile app={t.app} />} title={t.title} text={[t.app === 'agent' ? 'Thread' : 'Note', t.at ? whenOf(t.at) : ''].filter(Boolean).join(', ')} onClick={() => open(viewOf(t))} />)}</ul></section>}
        {d && d.items.length + d.carry.length === 0 && <p className="none">Its threads and notes will be here.</p>}
      </div>
      {between && <Between here={name} onClose={() => setBetween(false)} />}
    </main>
  );
}

/** What is in one app, found by its words. */
export function Find({ app }: { app: (typeof APPS)[number] }) {
  const { link, open, back } = useHere();
  const [query, setQuery] = useState(''), [found, setFound] = useState<PhoneThing[] | null>(null), [problem, setProblem] = useState('');
  const words = query.trim();
  useEffect(() => {
    if (words.length < 2) { setFound(null); return undefined; }
    let live = true;
    const t = window.setTimeout(() => { void lookAt<PhoneThing[]>(link, { kind: 'look', at: 'find', query: words, app }).then((f) => { if (live) { setFound(f); setProblem(''); } }, () => { if (live) setProblem('Finding needs your computer to be on.'); }); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [link, app, words]);
  return (
    <main className="screen">
      <header className="top find"><label className="field"><span className="lead"><Icon name="search" size={21} /></span><input type="text" autoFocus aria-label={`Find in ${NAMES[app]}`} placeholder={`Find in ${NAMES[app]}`} value={query} enterKeyHint="search" autoComplete="off" onChange={(e) => setQuery(e.target.value)} /></label><button type="button" className="quiet" onClick={back}>Cancel</button></header>
      <div className="page grow">
        {problem ? <p className="from" role="status">{problem}</p> : found && (found.length > 0 ? <ul>{found.map((f) => <Row key={`${f.id}${f.title}${f.at ?? ''}`} tile={<Tile app={f.app} />} title={f.title} text={[f.text, f.at ? whenOf(f.at) : ''].filter(Boolean).join(', ')} onClick={() => open(viewOf(f))} />)}</ul> : <p className="none">Nothing found.</p>)}
      </div>
    </main>
  );
}
