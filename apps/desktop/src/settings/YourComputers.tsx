import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { HomeComputer, ServerSyncHome, ServerSyncStatus } from '@mobius/shared';
import { settingPath } from './manifest';
import { Empty, Row } from './primitives';
import { Toggle } from './sections';
import { codeLeft, keyGroups, syncLine } from './ServerSync';

const failed = (r: unknown): r is { ok: false; message: string } => typeof r === 'object' && r !== null && (r as { ok?: unknown }).ok === false;
/** How often the page looks again while it is open: a computer coming or going isn't told to the window. */
const LOOK = 3000;

/** How it is going, in words. */
export function homeLine(s: ServerSyncStatus, now = Date.now()): string {
  const h = s.home;
  if (!h) return syncLine(s, now);
  if (h.over === 'removed') return `${h.name} took this computer off its list.`;
  if (h.over === 'ended') return `This was turned off on ${h.name}.`;
  if (s.state === 'offline' && !h.first) {
    const n = h.waiting;
    return `${h.name} can't be reached.${n > 0 ? ` ${n} ${n === 1 ? 'change waits here and goes' : 'changes wait here and go'} when it is back.` : ''}`;
  }
  return syncLine(s, now);
}

/** When a computer was last here, in words. */
export function seenLine(c: Pick<HomeComputer, 'here' | 'seen'>, now = Date.now()): string {
  if (c.here) return 'Connected';
  const mins = Math.max(1, Math.floor((now - c.seen) / 60_000));
  if (mins < 60) return `Last here ${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `Last here ${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `Last here ${new Date(c.seen).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`;
}

/** A whole code: sixteen letters and digits, however they are spaced. */
export const wholeCode = (typed: string) => typed.replace(/[^a-z0-9]/gi, '').length === 16;

function Sheet({ label, onClose, onSubmit, children }: { label: string; onClose: () => void; onSubmit?: (e: FormEvent) => void; children: ReactNode }) {
  const Box = onSubmit ? 'form' : 'div';
  return createPortal(
    <div className="cal-modal-layer">
      <div className="cal-editor-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <Box className="cal-editor" role="dialog" aria-modal="true" aria-label={label} {...(onSubmit ? { onSubmit } : {})} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
          <h2 className="cal-editor-heading">{label}</h2>
          {children}
        </Box>
      </div>
    </div>,
    document.body,
  );
}

function AddComputer({ code, until, onClose }: { code: string; until: number; onClose: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(t); }, []);
  return (
    <Sheet label="Add a computer" onClose={onClose}>
      <p className="cal-editor-note">On the other computer, open Settings › Computers and phones, choose <strong>Join with a code…</strong> and type this. Both need to be on the same network.</p>
      <p className="sync-recovery-key" aria-label="Code">{keyGroups(code).map((g, i) => <code key={i}>{g}</code>)}</p>
      <p className="cal-editor-note" role="status">{codeLeft(until, now)}</p>
      <div className="cal-editor-actions">
        <span className="spacer" />
        <button type="button" className="btn primary" autoFocus onClick={onClose}>Done</button>
      </div>
    </Sheet>
  );
}

function JoinComputer({ onClose, onDone }: { onClose: () => void; onDone: (s: ServerSyncStatus) => void }) {
  const api = window.mobius.serverSync;
  const [code, setCode] = useState('');
  const [found, setFound] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const whole = wholeCode(code);
  useEffect(() => {
    setFound(null); setProblem(null); setLooking(false);
    if (!whole || !api?.findComputer) return undefined;
    let live = true;
    const t = window.setTimeout(() => {
      setLooking(true);
      void api.findComputer!(code).catch(() => null).then((r) => {
        if (!live) return;
        setLooking(false);
        if (r && failed(r)) setProblem(r.message);
        else if (r?.name) setFound(r.name);
        else setProblem('No computer on this network shows that code. Check the code, and that Mobius is open on the other computer.');
      });
    }, 250);
    return () => { live = false; window.clearTimeout(t); };
  }, [api, code, whole]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!api?.joinComputer || busy) return;
    setBusy(true); setProblem(null);
    const r = await api.joinComputer(code);
    setBusy(false);
    if (failed(r)) setProblem(r.message); else onDone(r);
  };
  return (
    <Sheet label="Join with a code" onClose={() => { if (!busy) onClose(); }} onSubmit={(e) => void submit(e)}>
      <p className="cal-editor-note">Type the code the other computer shows. Files already here are kept.{window.mobius.platform === 'win32' ? ' Windows may ask whether Mobius may use your network: allow private networks.' : ''}</p>
      <input aria-label="Code" placeholder="ABCD-EFGH-JKLM-NPQR" value={code} required autoFocus spellCheck={false} autoComplete="off" onChange={(e) => setCode(e.target.value)} />
      {!problem && <p className="cal-editor-note" role="status">{found ? <>Found <strong>{found}</strong> on this network.</> : looking ? 'Looking on this network…' : ''}</p>}
      {problem && <p className="tasks-message" role="alert">{problem}</p>}
      <div className="cal-editor-actions">
        <span className="spacer" />
        <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="btn primary" disabled={busy || !whole}>{busy ? 'Joining…' : 'Join'}</button>
      </div>
    </Sheet>
  );
}

/** A button that asks once more, in place. */
function Sure({ label, sure, name, onYes }: { label: string; sure: string; name?: string; onYes: () => void }) {
  const [asking, setAsking] = useState(false);
  return asking ? (
    <div className="inline-form">
      <button type="button" className="btn danger" onClick={() => { setAsking(false); onYes(); }}>{sure}</button>
      <button type="button" className="btn" autoFocus onClick={() => setAsking(false)}>Cancel</button>
    </div>
  ) : <button type="button" className="btn" {...(name ? { 'aria-label': `${sure} ${name}` } : {})} onClick={() => setAsking(true)}>{label}</button>;
}

const FIRST = 'This computer passes your changes to the others while Mobius is open on it. Your files are sealed first and stay on your own computers.';

/** Windows asks the moment the switch goes on, in words of its own, so it is said here first. */
const ASKS = ' Windows may then ask whether Mobius may use your network: allow private networks, so your other computers can reach this one.';

/** Settings › Computers and phones › Your computers: one switch, a code for each other computer, and the list of them (docs/design/one-switch.md). */
export function YourComputers({ highlight }: { highlight: string | null }) {
  const api = window.mobius.serverSync;
  const [status, setStatus] = useState<ServerSyncStatus | null>(null);
  const [code, setCode] = useState<{ code: string; until: number; known: readonly string[] } | null>(null);
  const [joining, setJoining] = useState(false);
  const [turning, setTurning] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const load = useCallback(async () => { const s = await api?.status().catch(() => null); if (s) setStatus(s); }, [api]);
  useEffect(() => { void load(); return api?.onChanged((s) => setStatus(s)); }, [api, load]);
  const home: ServerSyncHome | null = status?.home ?? null;
  const on = home !== null;
  useEffect(() => { if (!on) return undefined; const t = window.setInterval(() => void load(), LOOK); return () => window.clearInterval(t); }, [on, load]);
  const act = async (p: Promise<ServerSyncStatus | { ok: false; message: string }> | undefined) => {
    const r = await p?.catch((e: unknown) => ({ ok: false as const, message: String(e) }));
    if (!r) return;
    if (failed(r)) setProblem(r.message); else { setProblem(null); setStatus(r); }
  };
  const closeCode = useCallback(() => { setCode(null); void api?.cancelComputerCode?.(); }, [api]);
  // The sheet closes by itself once a computer has used the code.
  const shown = useRef(code);
  shown.current = code;
  useEffect(() => {
    const one = shown.current && home?.computers.find((c) => !shown.current!.known.includes(c.id));
    if (one) { setCode(null); setSaid(`${one.name} joined.`); }
  }, [home]);
  const showCode = async () => {
    const r = await api?.computerCode?.();
    if (!r) return;
    if (failed(r)) setProblem(r.message); else { setProblem(null); setCode({ ...r, known: home?.computers.map((c) => c.id) ?? [] }); }
  };
  const flip = async (next: boolean) => {
    if (!next && home && home.computers.length > 0) { setAsking(true); return; }
    setTurning(true);
    await act(next ? api?.keepInStep?.() : api?.turnOff());
    setTurning(false);
  };
  const row = (id: string) => ({ path: settingPath('sync', 'computers', id), highlight: highlight === id });
  if (!api?.keepInStep) return <Row {...row('in-step')} title="Keep my computers in step"><Empty>Sync is not available here.</Empty></Row>;
  if (!status) return null;
  const trouble = problem && <p className="field-error" role="alert">{problem}</p>;
  if (status.on && !home) return <Row {...row('in-step')} title="Keep my computers in step" description="Your computers are kept in step through the server below." />;
  const line = <span className="srow-text" role="status" data-home-state={home?.over ?? status.state}>{homeLine(status)}</span>;
  const mine = home && !home.over && (
    <>
      <button type="button" className="btn" disabled={status.paused || status.state === 'syncing'} onClick={() => void act(api.syncNow())}>Sync now</button>
      <button type="button" className="btn" onClick={() => void act(api.pause(!status.paused))}>{status.paused ? 'Resume' : 'Pause'}</button>
    </>
  );
  if (home && !home.first) {
    return (
      <>
        <Row {...row('in-step')} title={home.over ? 'Keep my computers in step' : `In step with ${home.name}`} {...(home.over ? {} : { description: `${home.name} passes your changes on while Mobius is open there.` })}>{line}{trouble}</Row>
        <Row {...row('computers')} title={home.me} description="This computer">
          <div className="inline-form">{mine}<Sure label="Leave…" sure="Leave" onYes={() => void act(api.turnOff())} /></div>
        </Row>
      </>
    );
  }
  return (
    <>
      <Row {...row('in-step')} title="Keep my computers in step" description={!on && window.mobius.platform === 'win32' ? FIRST + ASKS : FIRST}>
        {asking ? (
          <div className="inline-form">
            <span className="srow-text">Every computer keeps its files.</span>
            <button type="button" className="btn danger" onClick={() => { setAsking(false); void act(api.turnOff()); }}>Turn off</button>
            <button type="button" className="btn" autoFocus onClick={() => setAsking(false)}>Cancel</button>
          </div>
        ) : (
          <div className="inline-form">
            {home ? line : turning && <span className="srow-text" role="status">Turning on…</span>}
            <Toggle label="Keep my computers in step" checked={on} disabled={turning} onChange={(next) => void flip(next)} />
          </div>
        )}
        {trouble}
      </Row>
      {!home && (
        <Row {...row('join')} title="Already on at another computer?" description="Type the code it shows.">
          <button type="button" className="btn" disabled={turning} onClick={() => setJoining(true)}>Join with a code…</button>
        </Row>
      )}
      {home && (
        <>
          <Row {...row('computers')} title={home.me} description="This computer"><div className="inline-form">{mine}</div></Row>
          {home.computers.map((c) => (
            <Row key={c.id} path={`${settingPath('sync', 'computers', 'computers')}/${c.id}`} title={c.name} description={seenLine(c)}>
              <Sure label="Remove…" sure="Remove" name={c.name} onYes={() => void act(api.removeComputer?.(c.id))} />
            </Row>
          ))}
          <Row {...row('add-computer')} title="Add a computer" description="Shows a code to type on the other one. It works once, for ten minutes.">
            <button type="button" className={home.computers.length === 0 ? 'btn primary' : 'btn'} onClick={() => void showCode()}>Show a code…</button>
          </Row>
        </>
      )}
      <span className="sr-only" role="status">{said}</span>
      {code && <AddComputer code={code.code} until={code.until} onClose={closeCode} />}
      {joining && <JoinComputer onClose={() => setJoining(false)} onDone={(s) => { setJoining(false); setStatus(s); }} />}
    </>
  );
}
