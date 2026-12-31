import { useEffect, useRef, useState } from 'react';
import type { PhoneChat, PhoneReady } from '@mobius/shared';
import { MOST_SECONDS, record, type Recording } from './capture';
import { Bar, bytes, Field, From, keptOf, lookAt, once, pause, Round, useHere, useSee, wordsOf } from './here';
import { Icon, Mark, Tile } from './icons';
import type { Then, Waiting } from './keep';
import { Away, Removed, Said, type Link } from './link';
import { Words } from './words';

const READ_EVERY = 1_400;
/** What is written with the computer off, and when it goes. */
export const GOES = 'Goes when you open Mobius here and your computer is on';
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Room for all the words where the browser can't size the field to them itself. */
const rowsOf = (text: string) => Math.max(6, text.split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 34)), 0));

export function OpenReady({ item, name }: { item: string; name: string }) {
  const { act, back, say, held, takeBack } = useHere();
  const see = useSee<PhoneReady>({ kind: 'open', key: item }), it = see.value;
  const [body, setBody] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const words = useRef<HTMLTextAreaElement>(null);
  const waits = held.find((w) => w.kind === 'do' && 'key' in w.doing && w.doing.key === item);
  const now = body ?? (waits?.kind === 'do' && 'body' in waits.doing ? waits.doing.body : undefined) ?? it?.body ?? '';
  const go = async (what: 'keep' | 'send' | 'discard') => {
    setBusy(true);
    const did = await act({ act: what, key: item, ...(what !== 'discard' ? { body: now } : {}) }, it!.app, it!.title);
    setBusy(false);
    if (did && !did.held) { back(); say(did.said); }
  };
  return (
    <main className="screen">
      <Bar name={it?.app === 'mail' ? '' : name} />
      <div className="page grow">
        <From see={see} />
        {it && <>
          <div className="thing"><Tile app={it.app} /><span className="two"><b>{it.title}</b><span>{it.why}</span></span></div>
          <div className="change">
            {(it.to || it.subject) && <div className="to">{it.to && <div><span>To</span> {it.to}</div>}{it.subject && <div className="subject">{it.subject}</div>}</div>}
            <textarea ref={words} aria-label={it.title} rows={rowsOf(now)} readOnly={!!waits} value={now} onChange={(e) => setBody(e.target.value)} />
          </div>
          <p className="why">{it.from.replace(/[.\s]*$/, '.')} {it.says}</p>
        </>}
      </div>
      {it && (waits ? <div className="foot"><p className="goes"><Icon name="clock" size={17} /><span>{GOES}</span></p><div className="two-buttons"><button type="button" className="soft" onClick={() => void takeBack(waits.id)}>Take back</button></div></div> : <div className="foot two-buttons">
        <button type="button" className="quiet" disabled={busy} onClick={() => words.current?.focus()}>Edit</button>
        <button type="button" className="soft" disabled={busy} onClick={() => void go('discard')}>Discard</button>
        <button type="button" className="main" disabled={busy || !now.trim()} onClick={() => void go(it.sends ? 'send' : 'keep')}>{it.sends ? 'Send' : 'Keep'}</button>
      </div>)}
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
    void keptOf({ kind: 'chat', conversation }).then((s) => { if (s && live) setChat((c) => c ?? (s.value as PhoneChat)); });
    void (async () => {
      while (live) {
        try {
          const now = await lookAt<PhoneChat>(link, { kind: 'chat', conversation });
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

export function Chat({ conversation, onNew }: { conversation: string; onNew: () => void }) {
  const { link, away, gone } = useHere();
  const { chat, problem, setProblem, again } = useChat(link, conversation);
  const [sent, setSent] = useState<{ text: string; after: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const shown = chat?.messages ?? [];
  const mineCount = shown.filter((m) => m.from === 'you').length;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [shown.length, sent, chat?.state]);
  const go = async (what: object, text?: string) => {
    setBusy(true); setProblem('');
    if (text) setSent({ text, after: mineCount });
    try { await link.ask({ once: once(), ...what }); again(); } catch (e) { setSent(null); setProblem(wordsOf(e)); if (e instanceof Away) gone(); } finally { setBusy(false); }
  };
  const { approval, question } = chat ?? {};
  return (
    <main className="screen">
      <Bar name={chat?.title ?? ''} action={{ icon: 'compose', label: 'New thread', run: onNew }} />
      <div className="page grow chat" aria-live="polite">
        {shown.map((m, i) => (m.from === 'you' ? <div key={i} className="me">{m.text}</div> : <div key={i} className="answer"><Words text={m.text} /></div>))}
        {sent && mineCount <= sent.after && <div className="me">{sent.text}</div>}
        {approval && !away && <div className="change">
          <p><b>Mobius wants to {approval.words}</b></p>
          {approval.detail && <pre>{approval.detail}</pre>}
          {approval.notes.map((n) => <p key={n} className="why">{n}</p>)}
          <div className="two-buttons"><button type="button" className="soft" disabled={busy} onClick={() => void go({ kind: 'do', act: 'deny', conversation, requestId: approval.requestId })}>Don’t allow</button><button type="button" className="main" disabled={busy} onClick={() => void go({ kind: 'do', act: 'allow', conversation, requestId: approval.requestId })}>Allow once</button></div>
        </div>}
        {question && <div className="change"><p><b>{question.text}</b></p>{question.choices.length > 0 && <div className="choices">{question.choices.map((c) => <button key={c} type="button" className="soft" disabled={busy} onClick={() => void go({ kind: 'do', act: 'answer', conversation, callId: question.callId, text: c })}>{c}</button>)}</div>}</div>}
        {!away && ((!chat && !problem) || chat?.state === 'working') ? <p className="working" role="status"><Mark size={22} /><span className="sr">Mobius is working</span></p> : null}
        {chat?.state === 'failed' && <p className="problem">Mobius stopped before it was done. The thread on your computer says why.</p>}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div ref={end} />
      </div>
      {!approval && !away && <div className="foot"><Field hint={question ? 'Your answer' : 'Ask for more'} onText={(t) => void go(question ? { kind: 'do', act: 'answer', conversation, callId: question.callId, text: t } : { kind: 'ask', conversation, text: t }, question ? undefined : t)} /></div>}
    </main>
  );
}

export function Photo({ link, photo, url, onChat, onHold, onDone }: { link: Link; photo: Blob; url: string; onChat: (conversation: string) => void; onHold: (w: Waiting) => void; onDone: (said: string) => void }) {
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

export function Voice({ then, onBack, onDone }: { /** What it becomes, when it was begun in an app. */ then?: Then | undefined; onBack: () => void; onDone: (sound: Blob, seconds: number, act: Then) => Promise<void> }) {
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
  const done = async (act: Then) => {
    const r = recording.current;
    if (!r) return;
    recording.current = null;
    const length = r.seconds();
    setState('sending');
    try { await onDone(await r.stop(), length, act); } catch { setState('refused'); }
  };
  return (
    <main className="screen">
      <header className="top"><Round icon="close" label="Close" onClick={onBack} /></header>
      <div className="voice grow">
        {state === 'refused' ? <p role="alert">Mobius can’t use the microphone. Allow it for this page, then try again.</p> : <>
          <div className="time">{clock(seconds)}</div>
          <div className="wave" aria-hidden="true">{levels.map((l, i) => <i key={i} style={{ height: 6 + l * 76 }} />)}</div>
          <p role="status">{state === 'sending' ? 'Writing it down…' : seconds >= MOST_SECONDS ? 'That is as long as one can be.' : ''}</p>
        </>}
      </div>
      {state === 'on' && then && <div className="foot two-buttons"><button type="button" className="main" onClick={() => void done(then)}>{then.act === 'task' ? 'Add to Tasks' : then.act === 'event' ? 'Add to Calendar' : 'Keep as a note'}</button></div>}
      {state === 'on' && !then && <div className="foot two-buttons"><button type="button" className="soft" onClick={() => void done({ act: 'note' })}><Icon name="note" size={20} />Keep as a note</button><button type="button" className="main" onClick={() => void done({ act: 'ask' })}><Mark size={20} />Ask Mobius</button></div>}
    </main>
  );
}
