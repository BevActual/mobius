import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PhoneDesk, PhoneItem } from '@mobius/shared';
import { smallPhoto } from './capture';
import { Calendar, weekOf } from './calendar';
import { Center, Connect } from './connect';
import { Desk, Find, Space } from './desk';
import { bytes, HereContext, isoDay, keptOf, lookAt, nameOf, once, Round, Row, time, wordsOf, type About, type Did, type Here, type View } from './here';
import { Tile } from './icons';
import { add, clearSeen, computer as keptComputer, drop, forget, tidy, waiting as keptWaiting, type Computer, type Doing, type Then, type Waiting } from './keep';
import { Away, linkTo, Removed, Said, type Link } from './link';
import { Email, Mail, Write } from './mail';
import { Note, Notes } from './notes';
import { beTold, offerToTell } from './notify';
import { Chat, OpenReady, Photo, Voice } from './talk';
import { Tasks } from './tasks';

const LOOK_EVERY = 20_000, FILL_EVERY = 10 * 60_000, HOME: View = { at: 'home' };
const DESK = { kind: 'look', at: 'desk' };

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

/** The Desk of a computer whose Mobius is from before the apps came to the phone. */
const oldDesk = (h: { items: PhoneItem[]; chats: PhoneDesk['chats'] }): PhoneDesk => ({ items: h.items, chats: h.chats, today: [], spaces: [], carry: h.chats.slice(0, 6).map((c) => ({ app: 'agent', id: c.conversation, title: c.title, text: '', at: c.at })) });

/** Has the pages most likely wanted with the computer off kept here, one at a time and quietly. */
async function fill(link: Link, desk: PhoneDesk): Promise<void> {
  const look = <T,>(a: object) => lookAt<T>(link, { kind: 'look', ...a }), today = isoDay(new Date()), week = weekOf(today);
  const next = new Date(); next.setDate(next.getDate() + 7);
  const mail = await look<{ asks: { id: string; at: number }[]; other: { id: string; at: number }[] }>({ at: 'mail' });
  await look({ at: 'calendar', from: week }); await look({ at: 'calendar', from: weekOf(isoDay(next)) });
  for (const view of ['today', 'scheduled', 'all']) await look({ at: 'tasks', view });
  const notes = await look<{ path: string; at: number }[]>({ at: 'notes' });
  for (const i of desk.items) if (i.key.startsWith('ready:')) await lookAt(link, { kind: 'open', key: i.key });
  for (const id of [...mail.asks, ...mail.other.slice(0, 20)].map((m) => m.id)) { const a = { kind: 'look', at: 'email', id }; if (!(await keptOf(a))) await lookAt(link, a); }
  for (const n of notes.slice(0, 20)) { const a = { kind: 'look', at: 'note', path: n.path }, was = await keptOf(a); if (!was || was.at < n.at) await lookAt(link, a); }
  await tidy();
}

const thenOf = (a: Then | 'note' | 'ask'): Then => (a === 'note' || a === 'ask' ? { act: a } : a);

function Connected({ mine, onForget }: { mine: Computer; onForget: () => void }) {
  const [link] = useState<Link>(() => linkTo(mine));
  const [desk, setDesk] = useState<PhoneDesk | null>(null);
  const [from, setFrom] = useState<number | null>(null), [old, setOld] = useState(false);
  const [state, setState] = useState<'on' | 'away' | 'removed' | 'looking'>('looking');
  const [held, setHeld] = useState<Waiting[]>([]);
  const [stack, setStack] = useState<View[]>([HOME]);
  const [lately, setLately] = useState<View[]>([]);
  const [said, setSaid] = useState<{ words: string; undo?: (() => void) | undefined } | null>(null);
  const [pulse, setPulse] = useState(0);
  const sending = useRef(false), filled = useRef(0);
  const [offer, setOffer] = useState(false);
  const view = stack.at(-1)!, now = useRef(stack), down = useRef<number[]>([]);
  now.current = stack;
  useEffect(() => { if (state === 'on') void offerToTell(link).then(setOffer, () => undefined); }, [state, link]);
  useEffect(() => { void keptOf(DESK).then((s) => { if (s) { setDesk((d) => d ?? (s.value as PhoneDesk)); setFrom((f) => f ?? s.at); } }); }, []);

  const say = useCallback((words: string, undo?: () => void) => setSaid(words ? { words, undo } : null), []);
  /** Each page further in is a step of the browser's own history, so the phone's way back works everywhere. */
  const open = (v: View) => {
    if (v.at === 'home') { jump(v); return; }
    history.pushState({ deep: now.current.length }, '');
    down.current = [...down.current.slice(0, now.current.length - 1), window.scrollY];
    setStack((s) => [...s, v]);
    if (['mail', 'calendar', 'tasks', 'notes', 'email', 'note', 'chat'].includes(v.at) && !(v.at === 'mail' && v.label)) setLately((l) => [v, ...l.filter((x) => nameOf(x) !== nameOf(v))].slice(0, 5));
  };
  const jump = (v: View) => {
    if (v.at === 'home') { if (now.current.length > 1) { setStack([HOME]); history.go(1 - now.current.length); } return; }
    if (now.current.length === 1) { open(v); return; }
    history.replaceState({ deep: 1 }, '');
    setStack([HOME, v]);
  };
  const swap = (v: View) => setStack((s) => [...s.slice(0, -1), v]);
  const back = () => { if ((history.state as { deep?: number } | null)?.deep) history.back(); else setStack([HOME]); };
  useEffect(() => {
    const out = () => {
      const deep = (history.state as { deep?: number } | null)?.deep ?? 0;
      // Steps left over from pages that were jumped away from lead nowhere: go on to the next.
      if (deep > 0 && deep >= now.current.length - 1 && now.current.length > 1) { history.back(); return; }
      setStack((s) => s.slice(0, deep + 1));
    };
    window.addEventListener('popstate', out);
    return () => window.removeEventListener('popstate', out);
  }, []);
  useEffect(() => { if (!said) return undefined; const t = window.setTimeout(() => setSaid(null), said.undo ? 7000 : 4500); return () => clearTimeout(t); }, [said]);
  useLayoutEffect(() => { window.scrollTo(0, down.current[stack.length - 1] ?? 0); down.current.length = stack.length - 1; }, [stack]);
  useEffect(() => { document.documentElement.dataset.desk = String(view.at === 'home' || view.at === 'space'); }, [view]);

  const deliver = useCallback(async (w: Waiting): Promise<{ conversation?: string; said?: string }> => {
    if (w.kind === 'do') return link.ask({ kind: 'do', once: w.id, ...w.doing });
    if (w.kind === 'text') return link.ask({ kind: 'ask', once: w.id, text: w.text });
    const heard = await link.ask<{ text?: string; conversation?: string; said?: string }>({ kind: 'capture', once: w.id, what: w.kind, mime: w.data.type, at: w.at, ...(w.kind === 'photo' && w.into ? { into: w.into } : {}) }, await bytes(w.data));
    if (w.kind === 'photo') return heard;
    const text = heard.text, then = thenOf(w.act);
    if (!text) throw new Said('No words were heard in it.');
    return then.act === 'ask' ? link.ask({ kind: 'ask', once: `${w.id}-ask`, text }) : link.ask({ kind: 'do', once: `${w.id}-${then.act}`, ...then, text });
  }, [link]);

  const look = useCallback(async () => {
    try {
      let seen: PhoneDesk, before = false;
      try { seen = await lookAt<PhoneDesk>(link, DESK); } catch (e) {
        if (!(e instanceof Said)) throw e;
        seen = oldDesk(await link.ask({ kind: 'waiting' })); before = true;
      }
      setDesk(seen); setOld(before); setFrom(Date.now()); setState('on');
      if (sending.current) return;
      sending.current = true;
      let sent = 0;
      try {
        for (const w of await keptWaiting()) {
          if (w.problem) continue;
          try { await deliver(w); sent++; } catch (e) {
            if (!(e instanceof Said)) throw e;
            // Kept with why, for the person to change or take back; asked again by itself it would only fail again.
            await add({ ...w, problem: e.message });
            continue;
          }
          await drop(w.id);
        }
        if (sent) { setPulse((p) => p + 1); setDesk(before ? seen : await lookAt<PhoneDesk>(link, DESK)); }
        if (!before && Date.now() - filled.current > FILL_EVERY) { filled.current = Date.now(); await fill(link, seen).catch((e: unknown) => { filled.current = 0; if (!(e instanceof Said)) throw e; }); }
      } finally { sending.current = false; setHeld(await keptWaiting()); }
    } catch (e) {
      if (e instanceof Removed) { setState('removed'); void clearSeen().catch(() => undefined); } else setState('away');
    }
  }, [link, deliver]);
  useEffect(() => {
    void keptWaiting().then(setHeld);
    void look();
    const awake = () => { if (document.visibilityState === 'visible') { void look(); setPulse((p) => p + 1); } };
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void look(); }, LOOK_EVERY);
    document.addEventListener('visibilitychange', awake);
    window.addEventListener('online', awake);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', awake); window.removeEventListener('online', awake); };
  }, [look]);

  /** Holds something on the phone until the computer is back. */
  const hold = async (w: Waiting) => { await add(w); setHeld(await keptWaiting()); setState('away'); };
  const act = async (doing: Doing, app: string, title: string): Promise<Did | null> => {
    const w: Waiting = { id: once(), at: Date.now(), kind: 'do', app, title, doing };
    // Whether an email has been read is not worth holding, nor saying when it could not be told.
    const quiet = doing.act === 'seen';
    if (state === 'away' && !quiet) { await hold(w); return { said: '', held: true }; }
    try {
      const did = await link.ask<Did>({ kind: 'do', once: w.id, ...doing });
      setPulse((p) => p + 1);
      if (!quiet) void look();
      return did;
    } catch (e) {
      if (quiet) return null;
      if (e instanceof Away) { await hold(w); return { said: '', held: true }; }
      say(wordsOf(e));
      setPulse((p) => p + 1);
      return null;
    }
  };
  const ask = async (text: string, about?: About) => {
    const w: Waiting = { id: once(), at: Date.now(), kind: 'text', text };
    const wait = async () => { await hold(w); say('Goes when your computer is on.'); };
    if (state === 'away') { await wait(); return; }
    try { const { conversation } = await link.ask<{ conversation: string }>({ kind: 'ask', once: w.id, text, ...(about ? { about } : {}) }); open({ at: 'chat', conversation }); }
    catch (e) { if (e instanceof Away) await wait(); else say(wordsOf(e)); }
  };
  const photo = async (file: File, into?: 'notes') => {
    let small: Blob;
    try { small = await smallPhoto(file); } catch { say('That picture can’t be opened.'); return; }
    const w: Waiting = { id: once(), at: Date.now(), kind: 'photo', data: small, ...(into ? { into } : {}) };
    if (state === 'away') { await hold(w); say('Goes when your computer is on.'); return; }
    if (!into) { open({ at: 'photo', photo: small, url: URL.createObjectURL(small) }); return; }
    try { say((await deliver(w)).said ?? 'Kept in Files, in Phone photos'); setPulse((p) => p + 1); } catch (e) { if (e instanceof Away) await hold(w); else say(wordsOf(e)); }
  };
  const here: Omit<Here, 'before'> = {
    link, away: state === 'away', held, pulse, lately, spaces: desk?.spaces ?? [], open, jump, back, say, act, ask,
    photo: (f, into) => void photo(f, into), takeBack: async (id) => { await drop(id); setHeld(await keptWaiting()); }, gone: () => { setState((s) => (s === 'removed' ? s : 'away')); void look(); },
  };

  if (state === 'removed') return <Center title="Not connected any more" foot={<button type="button" className="main" onClick={onForget}>Connect again</button>}>This phone was removed on your computer.</Center>;
  const page = (view: View) => {
    switch (view.at) {
      case 'space': return <Space id={view.id} name={view.name} />;
      case 'mail': return <Mail label={view.label} />;
      case 'email': return <Email id={view.id} />;
      case 'write': return <Write />;
      case 'calendar': return <Calendar on={view.day} />;
      case 'tasks': return <Tasks view={view.view} />;
      case 'notes': return <Notes />;
      case 'note': return <Note path={view.path} name={view.name} />;
      case 'find': return <Find app={view.app} />;
      case 'ready': return <OpenReady item={view.key} name={view.name} />;
      case 'chat': return <Chat conversation={view.conversation} onNew={() => jump(HOME)} />;
      case 'photo': return <Photo link={link} photo={view.photo} url={view.url} onChat={(conversation) => swap({ at: 'chat', conversation })} onHold={(w) => { void hold(w); back(); }} onDone={(words) => { back(); say(words); }} />;
      case 'voice': return <Voice then={view.then} onBack={back} onDone={async (data, seconds, then) => {
        const w: Waiting = { id: once(), at: Date.now(), kind: 'voice', data, seconds, act: then };
        const wait = async () => { await hold(w); back(); say('Goes when your computer is on.'); };
        if (state === 'away') { await wait(); return; }
        try {
          const did = await deliver(w);
          if (did.conversation) swap({ at: 'chat', conversation: did.conversation }); else { back(); say(did.said ?? ''); setPulse((p) => p + 1); }
        } catch (e) { if (e instanceof Away) await wait(); else { back(); say(wordsOf(e)); } }
      }} />;
      case 'chats': return (
        <main className="screen">
          <header className="top"><Round icon="back" label="Back" onClick={back} /><b>Threads</b><span className="tap" /></header>
          <ul className="page grow">{desk?.chats.map((c) => <Row key={c.conversation} tile={<Tile app="agent" />} title={c.title} text={`${new Date(c.at).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}, ${time(c.at)}`} onClick={() => open({ at: 'chat', conversation: c.conversation, name: c.title })} />)}</ul>
          <Leave onLeave={onForget} />
        </main>
      );
      default: return <Desk desk={desk} from={from} old={old} offer={state === 'on' && offer ? { on: () => { void beTold(link).then((on) => { setOffer(false); say(on ? 'Mobius will tell you when something waits.' : 'Not turned on. Your phone’s settings can allow it later.'); }, (e: unknown) => say(e instanceof Away || e instanceof Said ? wordsOf(e) : 'Notifications can’t be turned on here.')); } } : undefined} />;
    }
  };
  return (
    <>
      {/* The pages under the one shown stay as they were left: the day chosen, and how far down. */}
      {stack.map((v, i) => <div key={`${i}${JSON.stringify(v)}`} hidden={i < stack.length - 1} className={i > 0 ? 'opens' : undefined}><HereContext.Provider value={{ ...here, before: nameOf(stack[i - 1] ?? HOME) }}>{page(v)}</HereContext.Provider></div>)}
      {said && <p className="said" role="status"><span>{said.words}</span>{said.undo && <button type="button" onClick={() => { const { undo } = said; setSaid(null); undo?.(); }}>Undo</button>}</p>}
    </>
  );
}

function Leave({ onLeave }: { onLeave: () => void }) {
  const [sure, setSure] = useState(false);
  return <div className="foot">{sure ? <><p className="why">This phone forgets its key and its copy of your mail, days, tasks and notes. What still waits here is lost.</p><div className="two-buttons"><button type="button" className="soft" onClick={() => setSure(false)}>Cancel</button><button type="button" className="main" onClick={onLeave}>Disconnect</button></div></> : <button type="button" className="quiet" onClick={() => setSure(true)}>Disconnect this phone</button>}</div>;
}
