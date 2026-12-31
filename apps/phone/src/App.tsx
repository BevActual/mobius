import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { PhoneChat, PhoneItem, PhoneReady } from '@mobius/shared';
import { MOST_SECONDS, record, smallPhoto, type Recording } from './capture';
import { Icon, Mark, Tile, type IconName } from './icons';
import { add, computer as keptComputer, drop, forget, setComputer, waiting as keptWaiting, type Computer, type Waiting } from './keep';
import { Away, linkTo, phoneName, readCode, Removed, Said, type Link } from './link';
import { beTold, offerToTell } from './notify';
import { Scan } from './Scan';
import { Words } from './words';

interface Home { items: PhoneItem[]; chats: { conversation: string; title: string; at: number }[] }
type View =
  | { at: 'home' } | { at: 'chats' } | { at: 'voice' }
  | { at: 'ready'; key: string }
  | { at: 'chat'; conversation: string }
  | { at: 'photo'; photo: Blob; url: string };

const LOOK_EVERY = 20_000, READ_EVERY = 1_400;
const once = () => crypto.randomUUID();
const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const wordsOf = (e: unknown) => (e instanceof Said ? e.message : e instanceof Removed ? 'This phone isn’t connected any more.' : e instanceof Away ? 'Your computer can’t be reached.' : 'That didn’t work.');
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

const Round = ({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) => <button type="button" className="tap" aria-label={label} onClick={onClick}><Icon name={icon} size={icon === 'back' || icon === 'close' ? 24 : 22} /></button>;
const Top = ({ title = '', left, right }: { title?: string; left: ReactNode; right?: ReactNode }) => <header className="top">{left}<b>{title}</b>{right ?? <span className="tap" />}</header>;

/** The one field: a photo, words, or the voice. */
function Field({ hint, onText, onPhoto, onVoice, soft }: { hint: string; onText: (text: string) => void; onPhoto?: (file: File) => void; onVoice?: () => void; soft?: boolean }) {
  const [text, setText] = useState('');
  const send = (e: FormEvent) => { e.preventDefault(); const t = text.trim(); if (t) { setText(''); onText(t); } };
  return (
    <form className="field" data-soft={soft || undefined} onSubmit={send}>
      {onPhoto && <label className="tap" aria-label="Take a photo"><Icon name="camera" /><input type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPhoto(f); }} /></label>}
      <input type="text" aria-label={hint} placeholder={hint} value={text} enterKeyHint="send" autoComplete="off" onChange={(e) => setText(e.target.value)} />
      {text.trim() || !onVoice ? <button type="submit" className="tap send" aria-label="Send" disabled={!text.trim()}><Icon name="arrowUp" size={20} /></button> : <Round icon="mic" label="Say something" onClick={onVoice} />}
    </form>
  );
}

const Row = ({ tile, title, text, onClick, end }: { tile: ReactNode; title: string; text: string; onClick?: () => void; end?: ReactNode }) => (
  <li>{onClick ? <button type="button" className="row" onClick={onClick}>{tile}<span className="two"><b>{title}</b><span>{text}</span></span><Icon name="next" size={18} /></button> : <div className="row">{tile}<span className="two"><b>{title}</b><span>{text}</span></span>{end}</div>}</li>
);

export function App() {
  const [mine, setMine] = useState<Computer | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // Two pages with one key would take each other's answers, so the second waits for the first to close.
    void navigator.locks?.request('mobius-phone', { ifAvailable: true }, async (lock) => { if (lock) await new Promise(() => undefined); else setBusy(true); });
    void keptComputer().then((c) => setMine(c ?? null), () => setMine(null));
  }, []);
  if (busy) return <Center title="Mobius is open already">It’s open in another tab or on your Home Screen. Close it there, then open this again.</Center>;
  if (mine === undefined) return null;
  return mine ? <Connected key={mine.computer} mine={mine} onForget={() => { void forget().then(() => setMine(null)); }} /> : <Connect onDone={setMine} />;
}

const Center = ({ title, children, foot }: { title: string; children: ReactNode; foot?: ReactNode }) => (
  <main className="screen">
    <div className="center"><Mark size={64} /><h1>{title}</h1><p>{children}</p></div>
    {foot && <div className="foot">{foot}</div>}
  </main>
);

const onHomeScreen = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const apple = () => /iPhone|iPad/.test(navigator.userAgent);

function Connect({ onDone }: { onDone: (c: Computer) => void }) {
  const [scan, setScan] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [link, setLink] = useState('');
  // On an iPhone, a page in Safari and the one on the Home Screen keep different keys: connect in the one that stays.
  const [here, setHere] = useState(() => !apple() || onHomeScreen());
  const asked = useRef(false);
  const go = useCallback(async (text: string) => {
    const code = readCode(text);
    if (!code) { setProblem('That isn’t a code from Mobius.'); return; }
    setBusy(true); setProblem('');
    const c: Computer = { key: crypto.getRandomValues(new Uint8Array(32)), computer: code.computer, relay: code.relay };
    try {
      await linkTo(c).ask({ kind: 'connect', code: code.code, name: phoneName() });
      await setComputer(c);
      void navigator.storage?.persist?.().catch(() => undefined);
      onDone(c);
    } catch (e) { setProblem(e instanceof Said ? e.message : 'Your computer can’t be reached. Is Mobius open there?'); setBusy(false); }
  }, [onDone]);
  useEffect(() => {
    // Opened by the phone's camera: the code is in the address.
    if (!here || asked.current || !location.hash) return;
    asked.current = true;
    const text = location.href;
    history.replaceState(null, '', location.pathname + location.search);
    void go(text);
  }, [here, go]);
  if (scan) return <Scan onClose={() => setScan(false)} onText={(t) => { if (!readCode(t)) return false; setScan(false); void go(t); return true; }} />;
  if (!here) return (
    <Center title="Put Mobius on your Home Screen" foot={<button type="button" className="quiet" onClick={() => setHere(true)}>Use it here in the browser instead</button>}>
      Tap <span className="inline"><Icon name="share" size={18} /> Share</span>, then <b>Add to Home Screen</b>. Open Mobius from there and scan the code again.
    </Center>
  );
  return (
    <Center title={busy ? 'Connecting…' : 'Connect your computer'} foot={!busy && <>
      <button type="button" className="main" onClick={() => { setProblem(''); setScan(true); }}>Scan the code</button>
      <form className="paste" onSubmit={(e) => { e.preventDefault(); void go(link); }}><input type="text" aria-label="Or paste the link" placeholder="Or paste the link" value={link} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => setLink(e.target.value)} />{link.trim() && <button type="submit">Connect</button>}</form>
      <p className="why">No account. The code makes a key that only your phone and your computer have.</p>
    </>}>
      {problem ? <span role="alert">{problem}</span> : 'On your computer, open Mobius, then Settings, Sync and backup, and Connect a phone.'}
    </Center>
  );
}

function Connected({ mine, onForget }: { mine: Computer; onForget: () => void }) {
  const [link] = useState<Link>(() => linkTo(mine));
  const [home, setHome] = useState<Home | null>(null);
  const [state, setState] = useState<'on' | 'away' | 'removed' | 'looking'>('looking');
  const [held, setHeld] = useState<Waiting[]>([]);
  const [view, setView] = useState<View>({ at: 'home' });
  const [said, setSaid] = useState('');
  const sending = useRef(false);
  const [offer, setOffer] = useState(false);
  useEffect(() => { if (state === 'on') void offerToTell(link).then(setOffer, () => undefined); }, [state, link]);

  const open = (v: View) => { if (view.at === 'home') history.pushState({ in: true }, ''); setSaid(''); setView(v); };
  const back = () => { if (history.state?.in) history.back(); else setView({ at: 'home' }); };
  useEffect(() => {
    const out = () => setView({ at: 'home' });
    window.addEventListener('popstate', out);
    return () => window.removeEventListener('popstate', out);
  }, []);
  useEffect(() => { if (!said) return undefined; const t = window.setTimeout(() => setSaid(''), 4500); return () => clearTimeout(t); }, [said]);

  const deliver = useCallback(async (w: Waiting): Promise<string | undefined> => {
    if (w.kind === 'text') return (await link.ask<{ conversation: string }>({ kind: 'ask', once: w.id, text: w.text })).conversation;
    const heard = await link.ask<{ text?: string; conversation?: string }>({ kind: 'capture', once: w.id, what: w.kind, mime: w.data.type, at: w.at }, await bytes(w.data));
    if (w.kind === 'photo') return heard.conversation;
    if (!heard.text) throw new Said('No words were heard in it.');
    if (w.act === 'note') { await link.ask({ kind: 'do', once: `${w.id}-note`, act: 'note', text: heard.text }); return undefined; }
    return (await link.ask<{ conversation: string }>({ kind: 'ask', once: `${w.id}-ask`, text: heard.text })).conversation;
  }, [link]);

  const look = useCallback(async () => {
    try {
      const now = await link.ask<Home>({ kind: 'waiting' });
      setHome(now); setState('on');
      if (sending.current) return;
      sending.current = true;
      try {
        for (const w of await keptWaiting()) {
          try { await deliver(w); } catch (e) { if (!(e instanceof Said)) throw e; setSaid(`${w.kind === 'photo' ? 'A photo' : w.kind === 'voice' ? 'A voice note' : 'A question'} couldn’t go: ${e.message}`); continue; }
          await drop(w.id);
        }
      } finally { sending.current = false; setHeld(await keptWaiting()); }
    } catch (e) { setState(e instanceof Removed ? 'removed' : 'away'); }
  }, [link, deliver]);
  useEffect(() => {
    void keptWaiting().then(setHeld);
    void look();
    const now = () => { if (document.visibilityState === 'visible') void look(); };
    const timer = window.setInterval(now, LOOK_EVERY);
    document.addEventListener('visibilitychange', now);
    window.addEventListener('online', now);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', now); window.removeEventListener('online', now); };
  }, [look]);

  /** Holds something on the phone until the computer is back. */
  const hold = async (w: Waiting) => { await add(w); setHeld(await keptWaiting()); setState('away'); setView({ at: 'home' }); };
  const ask = async (text: string, conversation?: string) => {
    const w: Waiting = { id: once(), at: Date.now(), kind: 'text', text };
    if (state === 'away' && !conversation) { await hold(w); return; }
    try { open({ at: 'chat', conversation: (await link.ask<{ conversation: string }>({ kind: 'ask', once: w.id, text, ...(conversation ? { conversation } : {}) })).conversation }); }
    catch (e) { if (e instanceof Away && !conversation) await hold(w); else setSaid(wordsOf(e)); }
  };
  const photo = async (file: File) => {
    let small: Blob;
    try { small = await smallPhoto(file); } catch { setSaid('That picture can’t be opened.'); return; }
    if (state === 'away') { await hold({ id: once(), at: Date.now(), kind: 'photo', data: small }); return; }
    open({ at: 'photo', photo: small, url: URL.createObjectURL(small) });
  };
  const shared = { link, onBack: back, onPhoto: (f: File) => void photo(f), onVoice: () => open({ at: 'voice' }) };

  if (state === 'removed') return <Center title="Not connected any more" foot={<button type="button" className="main" onClick={onForget}>Connect again</button>}>This phone was removed on your computer.</Center>;
  switch (view.at) {
    case 'ready': return <OpenReady key={view.key} {...shared} item={view.key} onDone={(words) => { back(); setSaid(words); void look(); }} />;
    case 'chat': return <Chat key={view.conversation} {...shared} conversation={view.conversation} onNew={back} onLeft={() => void look()} />;
    case 'photo': return <Photo {...shared} photo={view.photo} url={view.url} onChat={(conversation) => setView({ at: 'chat', conversation })} onHold={(w) => void hold(w)} onDone={(words) => { back(); setSaid(words); }} />;
    case 'voice': return <Voice onBack={back} onDone={async (data, seconds, act) => {
      const w: Waiting = { id: once(), at: Date.now(), kind: 'voice', data, seconds, act };
      if (state === 'away') { await hold(w); return; }
      try {
        const conversation = await deliver(w);
        if (conversation) setView({ at: 'chat', conversation }); else { back(); setSaid('Kept in Notes, in Phone'); }
      } catch (e) { if (e instanceof Away) await hold(w); else { back(); setSaid(wordsOf(e)); } }
    }} />;
    case 'chats': return (
      <main className="screen">
        <Top title="Chats" left={<Round icon="back" label="Back" onClick={back} />} />
        <ul className="list grow">{home?.chats.map((c) => <Row key={c.conversation} tile={<Tile app="agent" />} title={c.title} text={`${new Date(c.at).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}, ${time(c.at)}`} onClick={() => setView({ at: 'chat', conversation: c.conversation })} />)}</ul>
        <Leave onLeave={onForget} />
      </main>
    );
    default: return (
      <main className="screen home">
        <header className="top"><span className="tap"><Mark size={28} /></span><b />{home && home.chats.length > 0 ? <Round icon="history" label="Chats" onClick={() => open({ at: 'chats' })} /> : <span className="tap" />}</header>
        <h1>{hello(new Date())}</h1>
        <p className="date">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        <div className="grow">
          {state === 'away' && <div className="away" role="status"><Icon name="off" /><span className="two"><b>Your computer can’t be reached</b><span>What you add here waits on your phone.</span></span></div>}
          {held.length > 0 && <><h2>{state === 'away' ? 'Goes when it’s back' : 'Waiting to go'}</h2><ul className="list">{held.map((w) => <Row key={w.id} tile={<Tile app={w.kind === 'photo' ? 'photo' : w.kind === 'voice' ? 'note' : 'agent'} />} title={w.kind === 'photo' ? 'Photo' : w.kind === 'voice' ? 'Voice note' : w.text} text={`${w.kind === 'voice' ? `${clock(w.seconds)} · ` : ''}${time(w.at)}`} end={<button type="button" className="tap" aria-label="Take it out" onClick={() => void drop(w.id).then(keptWaiting).then(setHeld)}><Icon name="close" size={18} /></button>} />)}</ul></>}
          {state === 'on' && home && (home.items.length > 0
            ? <><h2>Waiting for you</h2><ul className="list">{home.items.map((i) => <Row key={i.key} tile={<Tile app={i.app} />} title={i.title} text={i.text} onClick={() => open(i.key.startsWith('chat:') ? { at: 'chat', conversation: i.key.slice(5) } : { at: 'ready', key: i.key })} />)}</ul></>
            : <p className="none">Nothing is waiting for you.</p>)}
          {state === 'on' && home && offer && <button type="button" className="offer" onClick={() => { void beTold(link).then((on) => { setOffer(false); setSaid(on ? 'Mobius will tell you when something waits.' : 'Not turned on. Your phone’s settings can allow it later.'); }, (e: unknown) => setSaid(e instanceof Away || e instanceof Said ? wordsOf(e) : 'Notifications can’t be turned on here.')); }}>Tell me when something waits</button>}
        </div>
        {said && <p className="said" role="status">{said}</p>}
        <div className="foot"><Field hint="Ask Mobius" onText={(t) => void ask(t)} onPhoto={(f) => void photo(f)} onVoice={() => open({ at: 'voice' })} /></div>
      </main>
    );
  }
}

const hello = (now: Date) => (now.getHours() < 5 ? 'Good evening' : now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening');

function Leave({ onLeave }: { onLeave: () => void }) {
  const [sure, setSure] = useState(false);
  return <div className="foot">{sure ? <><p className="why">This phone forgets its key, and what still waits here is lost.</p><div className="two-buttons"><button type="button" className="soft" onClick={() => setSure(false)}>Cancel</button><button type="button" className="main" onClick={onLeave}>Disconnect</button></div></> : <button type="button" className="quiet" onClick={() => setSure(true)}>Disconnect this phone</button>}</div>;
}

interface Shared { link: Link; onBack: () => void; onPhoto: (f: File) => void; onVoice: () => void }

/** Room for all the words where the browser can't size the field to them itself. */
const rowsOf = (text: string) => Math.max(6, text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 34)), 0));

function OpenReady({ link, item, onBack, onDone }: Shared & { item: string; onDone: (said: string) => void }) {
  const [it, setIt] = useState<PhoneReady | null>(null);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const words = useRef<HTMLTextAreaElement>(null);
  // One word for each press that could go through twice, new again after the words change.
  const word = useRef(once());
  useEffect(() => { void link.ask<PhoneReady>({ kind: 'open', key: item }).then((r) => { setIt(r); setBody(r.body); }, (e: unknown) => setProblem(wordsOf(e))); }, [link, item]);
  const act = async (what: 'keep' | 'send' | 'discard') => {
    setBusy(true); setProblem('');
    try { onDone((await link.ask<{ said: string }>({ kind: 'do', once: `${word.current}-${what}`, act: what, key: item, ...(what !== 'discard' ? { body } : {}) })).said); }
    catch (e) { setProblem(wordsOf(e)); setBusy(false); }
  };
  return (
    <main className="screen">
      <Top left={<Round icon="back" label="Back" onClick={onBack} />} />
      <div className="pad grow">
        {it && <>
          <div className="thing"><Tile app={it.app} /><span className="two"><b>{it.title}</b><span>{it.why}</span></span></div>
          <div className="change">
            {(it.to || it.subject) && <div className="to">{it.to && <div><span>To</span> {it.to}</div>}{it.subject && <div className="subject">{it.subject}</div>}</div>}
            <textarea ref={words} aria-label={it.title} rows={rowsOf(body)} value={body} onChange={(e) => { setBody(e.target.value); word.current = once(); }} />
          </div>
          <p className="why">{it.from.replace(/[.\s]*$/, '.')} {it.says}</p>
        </>}
        {problem && <p className="problem" role="alert">{problem}</p>}
      </div>
      {it && <div className="foot two-buttons">
        <button type="button" className="quiet" disabled={busy} onClick={() => words.current?.focus()}>Edit</button>
        <button type="button" className="soft" disabled={busy} onClick={() => void act('discard')}>Discard</button>
        <button type="button" className="main" disabled={busy || !body.trim()} onClick={() => void act(it.sends ? 'send' : 'keep')}>{it.sends ? 'Send' : 'Keep'}</button>
      </div>}
    </main>
  );
}

/** A chat read again and again while Mobius works in it. */
function useChat(link: Link, conversation: string | undefined) {
  const [chat, setChat] = useState<PhoneChat | null>(null);
  const [problem, setProblem] = useState('');
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!conversation) return undefined;
    let live = true;
    void (async () => {
      while (live) {
        try {
          const now = await link.ask<PhoneChat>({ kind: 'chat', conversation });
          if (!live) return;
          setChat(now); setProblem('');
          if (now.state !== 'working') return;
        } catch (e) { if (!live) return; setProblem(wordsOf(e)); if (e instanceof Said || e instanceof Removed) return; await pause(4000); }
        await pause(READ_EVERY);
      }
    })();
    return () => { live = false; };
  }, [link, conversation, turn]);
  return { chat, problem, setProblem, again: () => setTurn((t) => t + 1) };
}

function Chat({ link, conversation, onBack, onNew, onLeft }: Shared & { conversation: string; onNew: () => void; onLeft: () => void }) {
  const { chat, problem, setProblem, again } = useChat(link, conversation);
  const [sent, setSent] = useState<{ text: string; after: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const shown = chat?.messages ?? [];
  const mineCount = shown.filter((m) => m.from === 'you').length;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [shown.length, sent, chat?.state]);
  const left = useRef(onLeft);
  left.current = onLeft;
  useEffect(() => () => left.current(), []);
  const go = async (what: object, text?: string) => {
    setBusy(true); setProblem('');
    if (text) setSent({ text, after: mineCount });
    try { await link.ask({ once: once(), ...what }); again(); } catch (e) { setSent(null); setProblem(wordsOf(e)); } finally { setBusy(false); }
  };
  const { approval, question } = chat ?? {};
  return (
    <main className="screen">
      <Top title={chat?.title ?? ''} left={<Round icon="back" label="Back" onClick={onBack} />} right={<Round icon="compose" label="New thread" onClick={onNew} />} />
      <div className="pad grow chat" aria-live="polite">
        {shown.map((m, i) => (m.from === 'you' ? <div key={i} className="me">{m.text}</div> : <div key={i} className="answer"><Words text={m.text} /></div>))}
        {sent && mineCount <= sent.after && <div className="me">{sent.text}</div>}
        {approval && <div className="change">
          <p><b>Mobius wants to {approval.words}</b></p>
          {approval.detail && <pre>{approval.detail}</pre>}
          {approval.notes.map((n) => <p key={n} className="why">{n}</p>)}
          <div className="two-buttons"><button type="button" className="soft" disabled={busy} onClick={() => void go({ kind: 'do', act: 'deny', conversation, requestId: approval.requestId })}>Don’t allow</button><button type="button" className="main" disabled={busy} onClick={() => void go({ kind: 'do', act: 'allow', conversation, requestId: approval.requestId })}>Allow once</button></div>
        </div>}
        {question && <div className="change"><p><b>{question.text}</b></p>{question.choices.length > 0 && <div className="choices">{question.choices.map((c) => <button key={c} type="button" className="soft" disabled={busy} onClick={() => void go({ kind: 'do', act: 'answer', conversation, callId: question.callId, text: c })}>{c}</button>)}</div>}</div>}
        {(!chat && !problem) || chat?.state === 'working' ? <p className="working" role="status"><Mark size={22} /><span className="sr">Mobius is working</span></p> : null}
        {chat?.state === 'failed' && <p className="problem">Mobius stopped before it was done. The thread on your computer says why.</p>}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div ref={end} />
      </div>
      {!approval && <div className="foot"><Field hint={question ? 'Your answer' : 'Ask for more'} onText={(t) => void go(question ? { kind: 'do', act: 'answer', conversation, callId: question.callId, text: t } : { kind: 'ask', conversation, text: t }, question ? undefined : t)} /></div>}
    </main>
  );
}

function Photo({ link, photo, url, onChat, onHold, onDone }: Shared & { photo: Blob; url: string; onChat: (conversation: string) => void; onHold: (w: Waiting) => void; onDone: (said: string) => void }) {
  const [got, setGot] = useState<{ path: string; conversation?: string; problem?: string } | null>(null);
  const [problem, setProblem] = useState('');
  const started = useRef(false), hold = useRef(onHold);
  hold.current = onHold;
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const id = once(), at = Date.now();
    void bytes(photo).then((b) => link.ask<{ path: string }>({ kind: 'capture', once: id, what: 'photo', mime: photo.type, at }, b)).then(setGot, (e: unknown) => { if (e instanceof Away) hold.current({ id, at, kind: 'photo', data: photo }); else setProblem(wordsOf(e)); });
  }, [link, photo]);
  const { chat, problem: unread } = useChat(link, got?.conversation);
  const answer = chat && chat.state !== 'working' ? chat.messages.filter((m) => m.from === 'mobius').at(-1)?.text : undefined;
  const wrong = problem || got?.problem || unread || (chat?.state === 'failed' ? 'Mobius couldn’t look at it. A model that reads pictures is needed.' : '');
  const more = async (text: string) => {
    if (!got?.conversation) return;
    try { await link.ask({ kind: 'ask', once: once(), conversation: got.conversation, text }); onChat(got.conversation); } catch (e) { setProblem(wordsOf(e)); }
  };
  const close = () => onDone(got ? 'Kept in Files, in Phone photos' : '');
  return (
    <main className="screen photo">
      <img src={url} alt="The photo you took" />
      <button type="button" className="round" aria-label="Close" onClick={close}><Icon name="close" size={24} /></button>
      <div className="foot sheet" role="status">
        {answer ? <Words text={answer} /> : wrong ? <p>{got ? 'The photo is kept in Files. ' : ''}{wrong}</p> : <p className="working"><Mark size={22} /><span>{got ? 'Looking at it…' : 'Sending it to your computer…'}</span></p>}
        <div className="two-buttons"><button type="button" className="soft" onClick={close}>{got || !problem ? 'Just keep the photo' : 'Close'}</button>{answer && <button type="button" className="main" onClick={() => void more('Yes, please do that.')}>Yes</button>}</div>
        {answer && <Field soft hint="Or say what to do with it" onText={(t) => void more(t)} />}
      </div>
    </main>
  );
}

function Voice({ onBack, onDone }: { onBack: () => void; onDone: (sound: Blob, seconds: number, act: 'note' | 'ask') => Promise<void> }) {
  const recording = useRef<Recording | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array<number>(46).fill(0));
  const [state, setState] = useState<'on' | 'sending' | 'refused'>('on');
  useEffect(() => {
    let live = true, timer = 0;
    void record().then((r) => {
      if (!live) { r.cancel(); return; }
      recording.current = r;
      timer = window.setInterval(() => { setSeconds(Math.min(MOST_SECONDS, r.seconds())); setLevels((l) => [...l.slice(1), r.level()]); if (r.seconds() >= MOST_SECONDS) clearInterval(timer); }, 90);
    }, () => { if (live) setState('refused'); });
    return () => { live = false; clearInterval(timer); recording.current?.cancel(); recording.current = null; };
  }, []);
  const done = async (act: 'note' | 'ask') => {
    const r = recording.current;
    if (!r) return;
    recording.current = null;
    const length = r.seconds();
    setState('sending');
    try { await onDone(await r.stop(), length, act); } catch { setState('refused'); }
  };
  return (
    <main className="screen">
      <Top left={<Round icon="close" label="Close" onClick={onBack} />} />
      <div className="voice grow">
        {state === 'refused' ? <p role="alert">Mobius can’t use the microphone. Allow it for this page, then try again.</p> : <>
          <div className="time">{clock(seconds)}</div>
          <div className="wave" aria-hidden="true">{levels.map((l, i) => <i key={i} style={{ height: 6 + l * 76 }} />)}</div>
          <p role="status">{state === 'sending' ? 'Writing it down…' : seconds >= MOST_SECONDS ? 'That is as long as one can be.' : ''}</p>
        </>}
      </div>
      {state === 'on' && <div className="foot two-buttons"><button type="button" className="soft" onClick={() => void done('note')}><Icon name="note" size={20} />Keep as a note</button><button type="button" className="main" onClick={() => void done('ask')}><Mark size={20} />Ask Mobius</button></div>}
    </main>
  );
}
