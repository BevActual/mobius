/** Mail on a phone: what needs an answer first, one email with its reply under it, and a new one. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PhoneEmail, PhoneMail, PhoneMailRow, PhoneThing } from '@mobius/shared';
import { Bar, Face, Field, From, heldFor, useHere, useSee, useWriting, whenOf } from './here';
import { Icon, Mark, Tile } from './icons';
import { GOES } from './talk';

function MailRow({ m }: { m: PhoneMailRow }) {
  const { open, held } = useHere();
  const waits = heldFor(held, (d) => d.act === 'reply' && d.id === m.id).length > 0;
  return (
    <li><button type="button" className="mail-row" data-unread={m.unread || undefined} onClick={() => open({ at: 'email', id: m.id, name: m.subject })}>
      <Face name={m.from} />
      <span className="mail-words"><span className="mail-from"><b>{m.from}</b><time>{whenOf(m.at)}</time></span><span className="mail-subject">{m.subject}{m.count > 1 && <i>{m.count}</i>}</span>
        {waits ? <span className="mail-ready"><Icon name="clock" size={14} />Goes when your computer is on</span> : m.ready ? <span className="mail-ready">{m.ready === 'mobius' ? <><Mark size={14} />Reply ready</> : <><Icon name="pen" size={13} />You began a reply</>}</span> : m.preview && <span className="mail-preview">{m.preview}</span>}</span>
    </button></li>
  );
}

export function Mail({ label }: { label?: 'transactions' | 'updates' | undefined }) {
  const { open, link, away } = useHere();
  const see = useSee<PhoneMail>({ kind: 'look', at: 'mail', ...(label ? { label } : {}) }), m = see.value;
  const [query, setQuery] = useState(''), [found, setFound] = useState<PhoneThing[] | null>(null);
  const words = query.trim();
  useEffect(() => {
    if (away || words.length < 2) { setFound(null); return undefined; }
    let live = true;
    const t = window.setTimeout(() => { void link.ask<PhoneThing[]>({ kind: 'look', at: 'find', query: words, app: 'mail' }).then((f) => { if (live) setFound(f); }, () => undefined); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [link, away, words]);
  const part = (name: string, rows: readonly PhoneMailRow[]) => rows.length > 0 && <section aria-label={name || 'Mail'}>{name && <h2 className="small">{name}</h2>}<ul>{rows.map((r) => <MailRow key={r.id} m={r} />)}</ul></section>;
  return (
    <main className="screen">
      <Bar name={label === 'transactions' ? 'Transactions' : label === 'updates' ? 'Updates' : 'Inbox'} about={{ app: 'mail' }} />
      <div className="page grow">
        {found ? (found.length ? <ul>{found.map((f) => <li key={f.id}><button type="button" className="mail-row" onClick={() => open({ at: 'email', id: f.id, name: f.title })}><Face name={f.text} /><span className="mail-words"><span className="mail-from"><b>{f.text}</b><time>{f.at ? whenOf(f.at) : ''}</time></span><span className="mail-subject">{f.title}</span></span></button></li>)}</ul> : <p className="none">No email has those words.</p>) : <>
          <From see={see} />
          {m && <>
            {part('Needs an answer', m.asks)}
            {part(m.asks.length ? 'Other mail' : '', m.other)}
            {m.rest.length > 0 && <section aria-label="The rest"><h2 className="small">The rest</h2><ul>{m.rest.map((r) => { const name = r.label === 'updates' ? 'Updates' : 'Transactions'; return <li key={r.label}><button type="button" className="rest" onClick={() => open({ at: 'mail', label: r.label })}><Face name={name} size={32} /><span>{name}</span><i>{r.count}</i></button></li>; })}</ul></section>}
            {m.accounts === 0 ? <p className="none">Connect your mail in Mobius on your computer, and it is here too.</p> : m.asks.length + m.other.length + m.rest.length === 0 && <p className="none">Nothing in your inbox.</p>}
          </>}
        </>}
      </div>
      <div className="foot"><Field hint="Find an email" clears={false} lead={<button type="button" className="tap" aria-label="Write an email" onClick={() => open({ at: 'write' })}><Icon name="compose" size={21} /></button>} onChange={setQuery} onText={() => (document.activeElement as HTMLElement | null)?.blur()} /></div>
    </main>
  );
}

const LINK = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/;
/** An email's words as they were written. Its links open in the phone's browser and show where they lead. */
const Plain = ({ text }: { text: string }) => <>{text.split(/\n{2,}/).map((p, i) => <p key={i}>{p.split(LINK).map((x, j): ReactNode => (j % 2 ? <a key={j} href={x} target="_blank" rel="noopener noreferrer">{x}</a> : x))}</p>)}</>;
/** What was written now, and what it quotes. */
export function unquoted(text: string): { now: string; before: string } {
  const at = text.search(/\n+(?:On [^\n]{4,200}(?:\n[^\n]{0,120})? wrote:\s*\n|-{2,} ?Original Message ?-{2,}|>)/);
  return at > 0 ? { now: text.slice(0, at).trimEnd(), before: text.slice(at).trim() } : { now: text, before: '' };
}

export function Email({ id }: { id: string }) {
  const { act, back, say, held, takeBack, away, open } = useHere();
  const see = useSee<PhoneEmail>({ kind: 'look', at: 'email', id }), m = see.value;
  const [writing, setWriting, forgetWriting] = useWriting<string | null>(`reply:${id}`, null);
  const [change, setChange] = useState(false), [quote, setQuote] = useState(false), [busy, setBusy] = useState(false), [gone, setGone] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const seenOnce = useRef(false);
  useEffect(() => { if (m && see.from === null && !away && !seenOnce.current) { seenOnce.current = true; void act({ act: 'seen', id }, 'mail', ''); } }, [m, see.from, away, act, id]);
  const waits = heldFor(held, (d) => d.act === 'reply' && d.id === id)[0];
  const reply = m && !gone ? m.reply : undefined, first = m?.from.split(' ')[0] ?? '';
  const words = writing ?? reply?.body ?? '';
  const edit = () => { setChange(true); requestAnimationFrame(() => field.current?.focus()); };
  const send = async () => {
    if (!m) return;
    setBusy(true);
    const did = await act({ act: 'reply', id, body: words, ...(reply ? { draft: reply.draft } : {}) }, 'mail', `Reply to ${m.from}`);
    setBusy(false); setChange(false);
    if (did) { forgetWriting(); setWriting(null); }
    if (did && !did.held) { back(); say(did.said); }
  };
  const discard = async () => {
    if (reply && !(await act({ act: 'drop', draft: reply.draft }, 'mail', `Discard the reply to ${m!.from}`))) return;
    setGone(true); setChange(false); setWriting(null); forgetWriting();
  };
  const archive = async () => {
    const on = !m!.archived, did = await act({ act: 'archive', id, on }, 'mail', `${on ? 'Archive' : 'Put back'} “${m!.subject}”`);
    back();
    if (did && !did.held) say(did.said, () => void act({ act: 'archive', id, on: !on }, 'mail', `${on ? 'Put back' : 'Archive'} “${m!.subject}”`));
  };
  const { now, before } = unquoted(m?.text ?? '');
  const card = waits || reply || writing !== null || change;
  return (
    <main className="screen">
      <Bar name="" about={{ app: 'mail', id }} action={m ? { icon: 'archive', label: m.archived ? 'Put back in the inbox' : 'Archive', run: () => void archive() } : undefined} />
      <div className="page grow">
        <From see={see} />
        {m && <>
          <h1 className="subject-line">{m.subject}</h1>
          {m.earlier.length > 0 && <ul className="earlier">{m.earlier.map((e) => <li key={e.id}><button type="button" onClick={() => open({ at: 'email', id: e.id, name: m.subject })}><b>{e.from}</b><span>{e.preview}</span><time>{whenOf(e.at)}</time></button></li>)}</ul>}
          <div className="thing"><Face name={m.from} size={44} /><span className="two"><b>{m.from}</b><span>to {m.to || 'you'}, {whenOf(m.at)}</span></span></div>
          <div className="letter"><Plain text={now} />{before && (quote ? <div className="quoted"><Plain text={before} /></div> : <button type="button" className="pill" onClick={() => setQuote(true)}>Earlier words</button>)}</div>
          {m.files.map((f, i) => <div key={i} className="file"><Tile app="docs" /><span className="two"><b>{f.name}</b><span>Opens on your computer</span></span></div>)}
        </>}
      </div>
      {m && (card ? <section className="reply" aria-label={`Reply to ${m.from}`}>
        <p className="by">{!waits && reply?.by === 'mobius' && writing === null ? <><Mark size={16} />Written by Mobius, to {reply.to.split(' ')[0]}</> : `To ${reply?.to.split(/[ ,]/)[0] || first}`}</p>
        {change && !waits ? <textarea ref={field} aria-label={`Reply to ${m.from}`} value={words} rows={5} onChange={(e) => setWriting(e.target.value)} /> : <div className="reply-words"><Plain text={waits ? (waits.doing as { body: string }).body : words} /></div>}
        {(reply?.files.length ?? 0) > 0 && <p className="with">With {reply!.files.join(', ')}</p>}
        {waits ? <><p className="goes"><Icon name="clock" size={17} /><span>{waits.problem ?? GOES}</span></p><div className="two-buttons"><button type="button" className="soft" onClick={() => { setWriting((waits.doing as { body: string }).body); void takeBack(waits.id); edit(); }}>Change</button><button type="button" className="soft" onClick={() => void takeBack(waits.id)}>Take back</button></div></>
          : <div className="two-buttons"><button type="button" className="soft" disabled={busy} onClick={() => void discard()}>Discard</button>{!change && <button type="button" className="soft" disabled={busy} onClick={edit}>Change</button>}<button type="button" className="main" disabled={busy || !words.trim()} onClick={() => void send()}>Send</button></div>}
      </section> : <div className="foot"><button type="button" className="field as-button" onClick={edit}><span className="lead"><Icon name="reply" size={21} /></span><span>Reply to {first}</span></button></div>)}
    </main>
  );
}

const NEW = { to: '', subject: '', body: '' };
export function Write() {
  const { act, back, say, link, away } = useHere();
  const [w, setW, forgetW] = useWriting('email', NEW);
  const [people, setPeople] = useState<{ email: string; name: string }[]>([]), [busy, setBusy] = useState(false);
  const last = w.to.split(',').at(-1)!.trim();
  useEffect(() => {
    if (away || last.length < 2 || /@[^\s@]+\.\w{2,}$/.test(last)) { setPeople([]); return undefined; }
    let live = true;
    const t = window.setTimeout(() => { void link.ask<typeof people>({ kind: 'look', at: 'people', query: last }).then((p) => { if (live) setPeople(p); }, () => undefined); }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [link, away, last]);
  const send = async () => {
    setBusy(true);
    const did = await act({ act: 'write', to: w.to.replace(/[,\s]+$/, ''), subject: w.subject, body: w.body }, 'mail', w.subject || `Email to ${w.to}`);
    setBusy(false);
    if (did) { forgetW(); back(); say(did.said); }
  };
  return (
    <main className="screen">
      <Bar name="New email" />
      <div className="page grow new-mail">
        <label><span>To</span><input type="email" multiple inputMode="email" autoCapitalize="off" autoCorrect="off" autoComplete="off" aria-label="To" value={w.to} onChange={(e) => setW({ ...w, to: e.target.value })} /></label>
        {people.length > 0 && <ul className="people">{people.map((p) => <li key={p.email}><button type="button" onClick={() => setW({ ...w, to: `${[...w.to.split(',').slice(0, -1).map((x) => x.trim()), p.email].join(', ')}` })}><Face name={p.name || p.email} size={34} /><span className="two"><b>{p.name || p.email}</b>{p.name && <span>{p.email}</span>}</span></button></li>)}</ul>}
        <label><span>Subject</span><input type="text" aria-label="Subject" value={w.subject} onChange={(e) => setW({ ...w, subject: e.target.value })} /></label>
        <textarea aria-label="Your email" placeholder="Write" rows={10} value={w.body} onChange={(e) => setW({ ...w, body: e.target.value })} />
      </div>
      <div className="foot two-buttons"><button type="button" className="soft" disabled={busy} onClick={() => { forgetW(); back(); }}>Discard</button><button type="button" className="main" disabled={busy || !w.to.trim() || !w.body.trim()} onClick={() => void send()}>Send</button></div>
    </main>
  );
}
