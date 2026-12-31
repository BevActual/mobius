/**
 * Recorder (docs/design/recorder.md): the screen, the camera, the voice and screenshots. What is recorded is kept in
 * `recordings/`, finished by a few switches (recorder-film.ts) or marked up (markup.ts), and goes on to other apps.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Recording, RecordingKind } from '@mobius/shared';
import { isNotesFailure } from '@mobius/shared';
import { EmptyState } from '../../common/basics/EmptyState';
import { fileNamed, useIn, type Make } from '../../common/between/handing';
import { aboutClip } from '../../common/media/clip-about';
import { APP_ICONS } from '../../common/basics/Rail';
import { cutLength, locate, overlayTimeAt, shotStart, shotTimeAt, type Cut } from '../../common/media/cut-format';
import { captionAt } from '../../common/media/cut-captions';
import { drawFrame, exportSize } from '../../common/media/video-export';
import { filmFrom, filmOf, firstWords, lengthWords, pausesOfRecording, pauseWords, zoomsOf } from './recorder-film';
import { byDay, cutSeconds, recordingPicture, shownOf, trackSource, type RecorderPlace, type RecorderState } from './recorder-state';
import { toBase64, type Part } from './recorder-capture';
import { isMarked, readMarkup, type Markup } from './markup';
import { BackgroundChoice, finishedPicture, MarkUpCanvas, MarkUpLook, useMarkUp } from './MarkUpCanvas';
import type { SentFile } from './recorder-send';
import { ChooseOther, CompareShots } from './CompareShots';
import { CameraLook, ChooseDialog } from './recorder-choose';
import { Cover, inkOf, Wave, whenOf } from './RecorderCover';
import { Level, RecorderHome } from './RecorderHome';
import { Loupe } from './Loupe';
import { longWords } from './recorder-long';
import { KIND_ICONS, PAGE, PAUSE, PIN, PLAY, RECORD, STOP } from './recorder-icons';
import { AppSidebar, BAR_ICONS, Busy, Button, Dialog, FootTools, OneBarEnd, OneBarTools, OneTool, PointMenu, SidebarRow, SidebarSearch, SidebarSection, Switch, TextField, useNoSide, useStepBack, type BarTool, type MenuEntry, type ToolList } from '../../ui';
import './recorder-app.css';

const KINDS: { place: RecordingKind; label: string }[] = [{ place: 'screen', label: 'Screen' }, { place: 'camera', label: 'Camera' }, { place: 'voice', label: 'Voice' }, { place: 'screenshot', label: 'Screenshots' }];
const collectionsOf = (all: readonly Recording[]) => [...new Set(all.map((r) => r.about.collection).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b));

export function RecorderSidebar({ recorder: r }: { recorder: RecorderState }) {
  const noSide = useNoSide();
  const collections = collectionsOf(r.all);
  const count = (p: RecorderPlace) => shownOf(r.all, p, '').length;
  const row = (place: RecorderPlace, label: string, icon: ReactNode) => <SidebarRow key={place} icon={<span className="side-icon rec-side">{icon}</span>} label={label} count={count(place)} current={r.place === place && !r.open && (!noSide || r.browsing)} onSelect={() => r.setPlace(place)} />;
  return (
    <AppSidebar label="Recorder" className="rec-sidebar">
      <SidebarSearch label="Search recordings" value={r.query} onChange={(q) => { r.setQuery(q); r.setBrowsing(true); if (r.open) r.openRecording(null); }} />
      <SidebarSection title="Library">
        {row('all', 'Everything', RECORD)}
        {KINDS.map((k) => row(k.place, k.label, KIND_ICONS[k.place]))}
      </SidebarSection>
      {collections.length > 0 && <SidebarSection title="Collections">{collections.map((c) => row(`collection:${c}`, c, BAR_ICONS.folder))}</SidebarSection>}
    </AppSidebar>
  );
}

/** Where a recording goes on to. Each answers what went wrong, or nothing. */
export interface RecorderTo {
  video: (project: string) => void;
  slide: (name: string, file: SentFile) => Promise<string | null>;
  note: (name: string, file: SentFile, words: string) => Promise<string | null>;
  doc: (name: string, file: SentFile) => Promise<string | null>;
  /** Into Photo's library, as a photo of its own. */
  photo: (file: File) => void;
  mail: (name: string, file: SentFile) => Promise<string | null>;
  paint: (name: string, picture: HTMLCanvasElement) => void;
  settings: () => void;
}
/** The most a slide, a note or an email takes. */
const MOST = 20 * 1024 * 1024;

export function RecorderView({ recorder: r, to }: { recorder: RecorderState; to: RecorderTo }) {
  const [menu, setMenu] = useState<{ x: number; y: number; rec: Recording } | null>(null);
  const [naming, setNaming] = useState<{ rec: Recording; what: 'name' | 'collection' } | null>(null);
  /** The two screenshots compared, and the one whose other is being chosen. */
  const [pair, setPair] = useState<{ first: string; second: string } | null>(null);
  const [pairing, setPairing] = useState<Recording | null>(null);
  const { message, setMessage } = r;
  useEffect(() => { if (!message) return undefined; const t = window.setTimeout(() => setMessage(''), 8000); return () => window.clearTimeout(t); }, [message, setMessage]);
  const busy = r.state !== 'idle';
  // With the Desk on there is a page to record from, so Record is on it and not in the bar.
  const noSide = useNoSide();
  const { choosing, setChoosing, openRecording, setBrowsing, setPlace, setQuery } = r;
  const home = useCallback(() => { setPlace('all'); setQuery(''); setBrowsing(false); }, [setPlace, setQuery, setBrowsing]);
  useEffect(() => { if (noSide && choosing === 'record') { setChoosing(null); home(); } }, [noSide, choosing, setChoosing, home]);
  const entries = (rec: Recording): MenuEntry[] => [
    { label: 'Rename…', run: () => setNaming({ rec, what: 'name' }) },
    { label: rec.about.collection ? 'Move to another collection…' : 'Put in a collection…', run: () => setNaming({ rec, what: 'collection' }) },
    ...(rec.about.collection ? [{ label: `Take out of ${rec.about.collection}`, run: () => void r.changeAbout(rec.name, { collection: null }) }] : []),
    ...(rec.kind === 'screenshot' ? [{ label: 'Compare with…', separated: true, run: () => setPairing(rec) }] : []),
    { label: 'Show in folder', run: () => void window.mobius.recordings?.showFolder(rec.name), separated: true },
    { label: 'Move to Trash', run: () => void r.trash(rec.name), separated: true },
  ];
  const record = { label: 'Record', title: 'Record the screen, camera or voice', icon: <span className="rec-red">{RECORD}</span>, disabled: busy, run: () => r.setChoosing('record') };
  const shoot = { label: 'Screenshot', title: 'Take a screenshot', icon: KIND_ICONS.screenshot, disabled: busy, run: () => r.setChoosing('screenshot') };

  const second = pair && r.open?.name === pair.first ? r.all.find((x) => x.name === pair.second) : undefined;

  useStepBack('recorder', !noSide || busy || r.fresh ? null
    : second ? { label: 'Screenshot', run: () => setPair(null) }
      : r.open ? (r.browsing ? { label: 'Recordings', run: () => openRecording(null) } : { label: 'Recorder', run: () => openRecording(null) })
        : r.browsing ? { label: 'Recorder', run: home } : null);
  const starts = [{ label: 'Recorder', entries: [{ label: 'Record', icon: record.icon, disabled: busy, run: record.run }, { label: 'Screenshot', icon: shoot.icon, disabled: busy, run: shoot.run }] }];
  const base = noSide ? [] : [record, shoot];

  let body: ReactNode;
  if (r.fresh) body = <PartChooser r={r} />;
  else if (busy) body = <RecordingNow r={r} />;
  else if (r.open && second) body = <div className="rec-page"><OneBarTools app="recorder" groups={[base]} tools={noSide ? starts : undefined} /><CompareShots key={`${r.open.name}\n${second.name}`} r={r} first={r.open} second={second} onClose={() => setPair(null)} /></div>;
  else if (r.open?.kind === 'screenshot') body = <ShotPage key={r.open.name} r={r} rec={r.open} to={to} base={base} starts={noSide ? starts : undefined} more={entries(r.open)} />;
  else if (r.open) body = <FilmPage key={r.open.name} r={r} rec={r.open} to={to} base={base} starts={noSide ? starts : undefined} more={entries(r.open)} />;
  else if (noSide && !r.browsing) body = <RecorderHome r={r} bar={{ tools: starts }} onMenu={(x, y, rec) => setMenu({ x, y, rec })} />;
  else body = <Library r={r} onMenu={(x, y, rec) => setMenu({ x, y, rec })} />;

  return (
    <section className="rec-view" aria-label="Recorder">
      {(r.fresh || busy || (!r.open && (!noSide || r.browsing))) && <OneBarTools app="recorder" groups={[base]} tools={noSide ? starts : undefined} />}
      {noSide && !busy && !r.fresh && <OneBarEnd><OneTool align="end" tool={shoot} /></OneBarEnd>}
      {body}
      {message && <p className="rec-toast" role="status">{message}{/Settings, Voice/.test(message) && <button type="button" className="rec-link" onClick={to.settings}>Open Settings</button>}</p>}
      {r.choosing && !(noSide && r.choosing === 'record') && <ChooseDialog r={r} what={r.choosing} />}
      {menu && <PointMenu x={menu.x} y={menu.y} label={menu.rec.name} entries={entries(menu.rec)} onClose={() => setMenu(null)} />}
      {pairing && <ChooseOther r={r} rec={pairing} cover={(x) => <Cover rec={x} />} onClose={() => setPairing(null)} onChoose={(other) => { setPair({ first: pairing.name, second: other }); setPairing(null); r.openRecording(pairing.name); }} />}
      {naming && <NameDialog r={r} {...naming} onClose={() => setNaming(null)} />}
    </section>
  );
}

function NameDialog({ r, rec, what, onClose }: { r: RecorderState; rec: Recording; what: 'name' | 'collection'; onClose: () => void }) {
  const [text, setText] = useState(what === 'name' ? rec.name : rec.about.collection ?? '');
  const done = () => { onClose(); if (what === 'name') void r.rename(rec.name, text); else void r.changeAbout(rec.name, { collection: text.trim() || null }); };
  const others = what === 'collection' ? collectionsOf(r.all).filter((c) => c !== rec.about.collection) : [];
  return (
    <Dialog open onOpenChange={(on) => { if (!on) onClose(); }} title={what === 'name' ? 'Rename' : 'Collection'} actions={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!text.trim()} onClick={done}>{what === 'name' ? 'Rename' : 'Put there'}</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) done(); }}>
        <TextField label={what === 'name' ? 'Name' : 'Collection'} value={text} onChange={setText} />
        {others.length > 0 && <div className="rec-names">{others.map((c) => <button key={c} type="button" className="rec-link" onClick={() => setText(c)}>{c}</button>)}</div>}
      </form>
    </Dialog>
  );
}

// ---- the library ----------------------------------------------------------------------------------------------------

function Library({ r, onMenu }: { r: RecorderState; onMenu: (x: number, y: number, rec: Recording) => void }) {
  const list = useMemo(() => shownOf(r.all, r.place, r.query), [r.all, r.place, r.query]);
  if (!r.ready) return <div className="rec-wait"><Busy label="Opening your recordings" /></div>;
  if (!r.all.length) return <EmptyState app="recorder" title="Nothing recorded yet" line="Record your screen, your camera or your voice, or take a screenshot. It all stays on this computer." action={{ label: 'Record', run: () => r.setChoosing('record') }} />;
  return (
    <div className="rec-library">
      {!list.length && <p className="rec-none">{r.query.trim() ? 'Nothing found.' : 'Nothing here yet.'}</p>}
      {byDay(list, new Date()).map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h2>{g.title}</h2>
          <ul>
            {g.items.map((rec) => (
              <li key={rec.name}>
                <button type="button" onClick={() => r.openRecording(rec.name)} onContextMenu={(e) => { e.preventDefault(); onMenu(e.clientX, e.clientY, rec); }}>
                  <Cover rec={rec} />
                  <b>{rec.name}</b>
                  <span className="rec-sub">{rec.about.said?.length ? `“${firstWords(rec.about.said, 44)}”` : / at \d/.test(rec.name) ? '' : whenOf(rec)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** A recording being made, as Mobius's own window shows it. */
function RecordingNow({ r }: { r: RecorderState }) {
  const noSide = useNoSide();
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 250); return () => window.clearInterval(t); }, []);
  const on = r.state === 'running' || r.state === 'paused';
  const now = r.running.current;
  if (r.longNow && on) return (
    <div className="rec-now" onKeyDown={(e) => { if (e.key === 'Escape') void r.stop(); }}>
      <span className="rec-lamp" aria-hidden="true">{PAGE}</span>
      <p className="rec-long" role="status">{longWords(r.longNow)}</p>
      <div className="rec-now-tools"><Button kind="primary" autoFocus onClick={() => void r.stop()}>Done</Button><Button kind="quiet" onClick={() => void r.discard()}>Discard</Button></div>
    </div>
  );
  if (noSide && on && now) {
    const seen = now.picture ? <LiveLook track={now.picture} /> : now.camera ? <CameraLook stream={now.camera} /> : <div className="rec-stage-voice"><Level track={now.heard} bars={40} still={r.state === 'paused'} /></div>;
    return (
      <div className="rec-live" data-state={r.state}>
        <div className="rec-room"><div className="rec-seen">{seen}{now.picture && now.camera && <CameraLook stream={now.camera} round />}</div></div>
        <div className="rec-pill" role="group" aria-label="Recording">
          <button type="button" className="rec-stop" aria-label="Stop" title="Stop" onClick={() => void r.stop()}>{STOP}</button>
          <p className="rec-clock" role="timer" aria-label="Recorded so far">{lengthWords(r.elapsed())}</p>
          {now.heard && <Level track={now.heard} still={r.state === 'paused'} />}
          <button type="button" onClick={() => (r.state === 'paused' ? r.resume() : r.pause())}>{r.state === 'paused' ? 'Go on' : 'Pause'}</button>
          <button type="button" data-quiet title="This one goes to the Trash, and it records from the beginning" onClick={() => void r.again()}>Start again</button>
          <button type="button" data-quiet title="Stop, and put it in the Trash" onClick={() => void r.discard()}>Discard</button>
        </div>
        <p className="rec-none">{r.state === 'paused' ? 'Paused' : now.wish.kind === 'screen' ? 'Recording your screen' : now.wish.kind === 'camera' ? 'Recording your camera' : 'Recording your voice'}</p>
      </div>
    );
  }
  return (
    <div className="rec-now" data-state={r.state}>
      {r.countdown > 0 ? <p className="rec-count" role="timer" aria-label={`Starts in ${r.countdown}`}>{r.countdown}</p>
        : r.state === 'starting' ? <Busy label="Getting ready" />
          : r.state === 'finishing' ? <Busy label="Finishing your recording" />
            : <>
              {now?.camera ? <CameraLook stream={now.camera} round={now.wish.kind === 'screen'} /> : <span className="rec-lamp" aria-hidden="true">{now ? KIND_ICONS[now.wish.kind] : null}</span>}
              <p className="rec-clock" role="timer" aria-label="Recorded so far"><i aria-hidden="true" />{lengthWords(r.elapsed())}</p>
              <p className="rec-none">{r.state === 'paused' ? 'Paused' : now?.wish.kind === 'screen' ? 'Recording your screen' : now?.wish.kind === 'camera' ? 'Recording your camera' : 'Recording your voice'}</p>
            </>}
      {on && <div className="rec-now-tools">
        <Button onClick={() => (r.state === 'paused' ? r.resume() : r.pause())}>{r.state === 'paused' ? 'Go on' : 'Pause'}</Button>
        <Button kind="primary" className="rec-go" onClick={() => void r.stop()}>Stop</Button>
        <Button kind="quiet" onClick={() => void r.discard()}>Discard</Button>
      </div>}
    </div>
  );
}

/** The screen or window as it is being recorded. */
function LiveLook({ track }: { track: MediaStreamTrack }) {
  const el = useRef<HTMLVideoElement>(null);
  useEffect(() => { const film = el.current; if (film) film.srcObject = new MediaStream([track]); return () => { if (film) film.srcObject = null; }; }, [track]);
  return <video ref={el} className="rec-live-look" muted autoPlay playsInline aria-label="What is being recorded"
    onLoadedMetadata={(e) => { const v = e.currentTarget; if (v.videoHeight) v.closest<HTMLElement>('.rec-seen')?.style.setProperty('--ratio', String(v.videoWidth / v.videoHeight)); }} />;
}

/** The part of the screen, drawn on the picture just taken. */
function PartChooser({ r }: { r: RecorderState }) {
  const fresh = r.fresh!;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [part, setPart] = useState<Part | null>(null);
  const from = useRef<{ x: number; y: number } | null>(null);
  /** Where the pointer is, for the magnifier. */
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const { width, height } = fresh.picture;
  useEffect(() => { const el = canvas.current; if (!el) return; el.width = width; el.height = height; el.getContext('2d')!.drawImage(fresh.picture, 0, 0); el.parentElement?.focus(); }, [fresh.picture, width, height]);
  const at = (e: { clientX: number; clientY: number }) => { const b = canvas.current!.getBoundingClientRect(); const in1 = (n: number) => Math.min(1, Math.max(0, n)); return { x: in1((e.clientX - b.left) / b.width), y: in1((e.clientY - b.top) / b.height) }; };
  /** The arrows move the corner at the lower right by one point of the picture. */
  const nudge = (p: Part, key: string, by: number) => {
    const w = Math.min(1 - p.x, Math.max(1 / width, p.w + ((key === 'ArrowRight' ? by : key === 'ArrowLeft' ? -by : 0) / width)));
    const h = Math.min(1 - p.y, Math.max(1 / height, p.h + ((key === 'ArrowDown' ? by : key === 'ArrowUp' ? -by : 0) / height)));
    setPart({ ...p, w, h });
    setSpot({ x: p.x + w, y: p.y + h });
  };
  const good = part !== null && part.w * width >= 8 && part.h * height >= 8;
  const pc = (n: number) => `${n * 100}%`;
  return (
    <div className="rec-part" tabIndex={-1} onKeyDown={(e) => { if (e.key === 'Escape') void r.choosePart(null); else if (e.key === 'Enter' && good) { e.preventDefault(); void r.choosePart(part); } else if (part && e.key.startsWith('Arrow') && !(e.target as HTMLElement).closest('button')) { e.preventDefault(); nudge(part, e.key, e.shiftKey ? 10 : 1); } }}>
      <div className="rec-part-pic" style={{ '--ratio': width / Math.max(1, height) } as React.CSSProperties} tabIndex={0} role="group" aria-label="Your screen. Drag over the part you want.">
        <canvas ref={canvas} onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); from.current = at(e); setPart(null); }}
          onPointerMove={(e) => { const p = at(e); setSpot(p); const f = from.current; if (!f) return; setPart({ x: Math.min(f.x, p.x), y: Math.min(f.y, p.y), w: Math.abs(p.x - f.x), h: Math.abs(p.y - f.y) }); }}
          onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }} onPointerLeave={() => setSpot(null)} />
        {part && <i className="rec-part-box" aria-hidden="true" style={{ left: pc(part.x), top: pc(part.y), width: pc(part.w), height: pc(part.h) }}><span>{Math.round(part.w * width)} × {Math.round(part.h * height)}</span></i>}
        {spot && <Loupe picture={fresh.picture} width={width} height={height} at={{ x: spot.x * width, y: spot.y * height }} x={spot.x} y={spot.y} />}
      </div>
      <div className="rec-now-tools">
        <span className="rec-none">{part ? 'Drag again to choose another part.' : 'Drag over the part you want.'}</span>
        <Button onClick={() => void r.choosePart(null)}>Cancel</Button>
        <Button kind="primary" disabled={!good} onClick={() => void r.choosePart(part)}>{fresh.then === 'record' ? 'Record this part' : 'Keep this part'}</Button>
      </div>
    </div>
  );
}

// ---- a recording, open ----------------------------------------------------------------------------------------------

interface PageProps { r: RecorderState; rec: Recording; to: RecorderTo; base: BarTool[]; /** Record and Screenshot for Ctrl+K, where the bar has them not. */ starts?: ToolList[] | undefined; more: MenuEntry[] }

function UseIn({ rows }: { rows: { app: string; label: string; run: () => void; disabled?: boolean }[] }) {
  return (
    <div className="rec-use">
      <h3>Use it in</h3>
      {rows.map((x) => <button key={x.label} type="button" disabled={x.disabled} onClick={x.run}><span className="rec-use-tile" aria-hidden="true" style={{ background: `var(--app-${x.app})` }}><svg viewBox="0 0 20 20">{APP_ICONS[x.app as keyof typeof APP_ICONS]}</svg></span>{x.label}</button>)}
    </div>
  );
}

function FilmPage({ r, rec, to, base, starts, more }: PageProps) {
  const seconds = rec.about.seconds ?? 0;
  const cut = useMemo(() => filmFrom(rec, seconds), [rec, seconds]);
  const how = filmOf(rec.about);
  const zooms = useMemo(() => zoomsOf(rec.about.clicks ?? [], seconds), [rec.about.clicks, seconds]);
  const pauses = useMemo(() => (rec.about.spoken ? pausesOfRecording(rec.about, seconds) : null), [rec.about, seconds]);
  const working = r.exporting?.name === rec.name ? r.exporting : null;
  const listening = r.listening?.name === rec.name ? r.listening : null;
  const words = (rec.about.said ?? []).map((s) => s.text).join(' ');
  const film = async (use: (file: SentFile) => Promise<string | null>, here = true) => {
    const got = await r.makeFilm(rec, here);
    if (!got) return;
    if (got.film.size > MOST) { r.setMessage('It is too big for that (20 MB at most). Use it in Video, or save it as a file.'); return; }
    const problem = await use({ name: `${rec.name}.${got.ext}`, data: await toBase64(got.film), picture: false, ratio: rec.kind === 'voice' ? 1 : (await aboutClip(got.film)).ratio });
    if (problem) r.setMessage(problem);
  };
  // As another app is given it ("Use in…"): a voice is a sound, the rest are films.
  const from = { title: rec.name };
  const made: Make = async ({ signal }) => {
    signal.addEventListener('abort', r.stopExporting, { once: true });
    const got = await r.makeFilm(rec, true);
    if (!got) throw new Error('The recording could not be made ready.');
    return new File([got.film], fileNamed(rec.name, got.ext, 'Recording'), { type: `${rec.kind === 'voice' ? 'audio' : 'video'}/${got.ext}` });
  };
  const sound = rec.about.sound !== false;
  const save = { label: 'Save as a file', name: 'Save the film as a file', title: 'Save the film as a file', icon: BAR_ICONS.share, disabled: !!working || !seconds, run: () => void r.exportFilm(rec) };
  return (
    <div className="rec-page">
      <OneBarTools app="recorder" groups={[base]} tools={starts} name={more} />
      <OneBarEnd last><OneTool align="end" tool={save} /></OneBarEnd>
      <div className="rec-main">
        {rec.kind === 'voice' ? <VoicePlayer rec={rec} cut={cut} /> : <FilmPlayer rec={rec} cut={cut} zooms={how.zoom ? zooms : []} sound={sound} />}
        {rec.kind === 'voice' && (words ? <p className="rec-words">{rec.about.said!.map((s, i) => <span key={i}>{s.text} </span>)}</p>
          : <div className="rec-words"><Button disabled={!!listening || !sound} onClick={() => void r.writeWords(rec)}>Write down the words</Button></div>)}
      </div>
      <aside className="rec-side-panel" aria-label="The finished film">
        <h2>{working ? 'Making the film' : listening ? 'Listening' : 'Ready to share'}</h2>
        {(working ?? listening) && <div className="rec-progress"><progress value={(working ?? listening)!.done} max={1} aria-label={working ? 'Making the film' : 'Listening'} /><Button kind="quiet" onClick={working ? r.stopExporting : r.stopListening}>Stop</Button></div>}
        <fieldset disabled={!!working || !!listening} className="rec-switches">
          {rec.kind === 'screen' && <Switch label="Zoom where I clicked" detail={zooms.length ? (zooms.length === 1 ? '1 zoom' : `${zooms.length} zooms`) : 'No clicks in this one'} disabled={!zooms.length} checked={how.zoom && zooms.length > 0} onChange={(on) => void r.setFilm(rec, { zoom: on })} />}
          {rec.kind !== 'voice' && <Switch label="Captions" detail={rec.about.said ? (rec.about.said.length ? 'From what you said' : 'Nobody was heard speaking') : 'Listens, then writes what you said'} disabled={!sound || !!listening} checked={how.captions} onChange={(on) => void r.setFilm(rec, { captions: on })} />}
          <Switch label="Pauses cut" detail={pauses ? pauseWords(pauses) : 'Closes up the quiet'} disabled={!sound || !!listening} checked={how.pauses} onChange={(on) => void r.setFilm(rec, { pauses: on })} />
          {rec.kind === 'screen' && rec.clips.includes('Camera.webm') && <>
            <Switch label="Camera in the corner" detail="Your face, in a circle" checked={how.camera !== 'off'} onChange={(on) => void r.setFilm(rec, { camera: on ? 'br' : 'off' })} />
            {how.camera !== 'off' && <div className="rec-corners" role="radiogroup" aria-label="Which corner">{([['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right']] as const).map(([id, name]) => <button key={id} type="button" role="radio" aria-checked={how.camera === id} aria-label={name} title={name} data-at={id} onClick={() => void r.setFilm(rec, { camera: id })}><i /></button>)}</div>}
          </>}
          {rec.kind === 'screen' && <><h3>Background</h3><BackgroundChoice value={how.background} onChange={(id) => void r.setFilm(rec, { background: id ?? 'none' })} /></>}
        </fieldset>
        <UseIn rows={[
          { app: 'video', label: 'Video', disabled: !!working, run: () => void r.toVideo(rec.name).then((p) => { if (p) to.video(p); }) },
          { app: 'slides', label: 'A slide', disabled: !!working || rec.kind === 'voice', run: () => void film((f) => to.slide(rec.name, f)) },
          { app: 'notes', label: 'A note', disabled: !!working, run: () => void film((f) => to.note(rec.name, f, words)) },
          { app: 'mail', label: 'An email', disabled: !!working, run: () => void film((f) => to.mail(rec.name, f), false) },
          { app: rec.kind === 'voice' ? 'studio' : 'video', label: 'Something you have…', disabled: !!working, run: () => useIn([rec.kind === 'voice' ? { from, sound: made } : { from, film: made }]) },
        ].filter((x) => !(rec.kind === 'voice' && x.app === 'slides'))} />
      </aside>
    </div>
  );
}

/** The film as it will be saved: drawn frame by frame by what makes the file, so what is seen is what is sent. */
function FilmPlayer({ rec, cut, zooms, sound }: { rec: Recording; cut: Cut; zooms: { from: number; to: number }[]; sound: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const main = useRef<HTMLVideoElement>(null);
  const side = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const at = useRef({ t: 0, index: 0, playing: false, seeking: false });
  const live = useRef(cut);
  live.current = cut;
  const total = cutLength(cut);
  const clip = cut.shots[0]?.clip ?? '';
  const beside = rec.kind === 'screen' && rec.clips.includes('Camera.webm');
  const [problem, setProblem] = useState(false);

  const draw = useCallback(() => {
    const el = main.current, c = canvas.current, now = live.current;
    if (!el || !c || el.readyState < 2 || !el.videoWidth) return;
    const size = exportSize(el.videoWidth, el.videoHeight, null, 1080);
    if (c.width !== size.width || c.height !== size.height) { c.width = size.width; c.height = size.height; }
    const shot = now.shots[at.current.index], g = c.getContext('2d');
    if (!shot || !g) return;
    const over = side.current && side.current.readyState >= 2 ? (now.overlays ?? []).filter((o) => overlayTimeAt(o, at.current.t) !== null).slice(0, 1).map((overlay) => ({ el: side.current!, overlay })) : [];
    drawFrame(g, el, shot, shotTimeAt(shot, el.currentTime), c.width, c.height, over, captionAt(now, at.current.t)?.text ?? null, now.background);
  }, []);
  const cue = useCallback((to: number) => {
    const el = main.current, now = live.current;
    if (!el) return;
    const where = locate(now, Math.min(Math.max(0, to), Math.max(0, cutLength(now) - 0.05)));
    if (!where) return;
    at.current.index = where.index;
    at.current.t = shotStart(now, where.index) + shotTimeAt(now.shots[where.index]!, where.clipTime);
    at.current.seeking = Math.abs(el.currentTime - where.clipTime) > 0.01;
    el.currentTime = where.clipTime;
    if (side.current) side.current.currentTime = where.clipTime;
    setT(at.current.t);
  }, []);
  useEffect(() => {
    let live1 = true;
    const load = (el: HTMLVideoElement | null, file: string) => { if (el) void trackSource(rec.name, file).then((src) => { if (live1) el.src = src; }); };
    load(main.current, clip);
    if (beside) load(side.current, 'Camera.webm');
    return () => { live1 = false; };
  }, [rec.name, clip, beside]);
  // A switch changed the film: the same moment of the recording stays in view.
  useEffect(() => {
    const el = main.current;
    if (!el || el.readyState < 1) return;
    const clipTime = el.currentTime;
    const i = Math.max(0, cut.shots.findIndex((s) => clipTime < s.out));
    cue(shotStart(cut, i) + shotTimeAt(cut.shots[i]!, Math.max(cut.shots[i]!.in, clipTime)));
    window.requestAnimationFrame(draw);
  }, [cut, cue, draw]);
  const setGoing = useCallback((on: boolean) => {
    const el = main.current;
    if (!el) return;
    at.current.playing = on;
    setPlaying(on);
    if (on) { if (at.current.t >= cutLength(live.current) - 0.1) cue(0); void el.play().catch(() => { at.current.playing = false; setPlaying(false); }); void side.current?.play().catch(() => undefined); } else { el.pause(); side.current?.pause(); }
  }, [cue]);
  useEffect(() => {
    if (!playing) return undefined;
    let id = 0;
    const step = () => {
      const el = main.current, now = live.current, i = at.current.index, shot = now.shots[i];
      if (el && shot && !at.current.seeking) {
        at.current.t = shotStart(now, i) + shotTimeAt(shot, el.currentTime);
        if (el.currentTime >= shot.out - 0.02 || el.ended) {
          if (i + 1 < now.shots.length) cue(shotStart(now, i + 1) + 0.001);
          else { at.current.t = cutLength(now); setT(at.current.t); setGoing(false); return; }
        }
        // The two were recorded apart: the face is kept on the voice.
        if (side.current && Math.abs(side.current.currentTime - el.currentTime) > 0.15 && !side.current.seeking) side.current.currentTime = el.currentTime;
      }
      draw();
      setT(at.current.t);
      id = window.requestAnimationFrame(step);
    };
    id = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(id);
  }, [playing, cue, draw, setGoing]);
  useEffect(() => { const film = main.current, face = side.current; return () => { letGo(film); letGo(face ?? side.current); }; }, []);
  const bars = 150;
  const track = useRef<HTMLDivElement>(null);
  const scrub = (e: { clientX: number }) => { const b = track.current!.getBoundingClientRect(); setGoing(false); cue(((e.clientX - b.left) / b.width) * total); };
  // A zoom is at a moment of the recording; the pauses before it have gone from the film.
  const placed = zooms.map((z) => {
    const on = (clipTime: number) => { const i = cut.shots.findIndex((s) => clipTime < s.out); const k = i < 0 ? cut.shots.length - 1 : i; return shotStart(cut, k) + shotTimeAt(cut.shots[k]!, Math.max(cut.shots[k]!.in, Math.min(cut.shots[k]!.out, clipTime))); };
    return { from: on(z.from), to: on(z.to) };
  });
  return (
    <div className="rec-film" tabIndex={0} role="group" aria-label={rec.name} onKeyDown={(e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (e.key === ' ') { e.preventDefault(); setGoing(!playing); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); cue(at.current.t + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1)); }
    }}>
      <div className="rec-screen">
        <canvas ref={canvas} role="img" aria-label="The finished film" onClick={() => setGoing(!playing)} data-background={cut.background} />
        {problem && <p className="rec-none">This recording cannot be played here.</p>}
      </div>
      <video ref={main} hidden playsInline preload="auto" crossOrigin="anonymous" onLoadedData={() => { setProblem(false); cue(0); draw(); }} onSeeked={() => { at.current.seeking = false; if (!at.current.playing) draw(); }} onError={(e) => { if (e.currentTarget.getAttribute('src')) setProblem(true); }} />
      {beside && <video ref={side} hidden muted playsInline preload="auto" crossOrigin="anonymous" onLoadedData={draw} onSeeked={() => { if (!at.current.playing) draw(); }} />}
      <div className="rec-play"><time>{lengthWords(t)}</time><button type="button" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause (Space)' : 'Play (Space)'} onClick={() => setGoing(!playing)}>{playing ? PAUSE : PLAY}</button><time>{lengthWords(total)}</time></div>
      <div className="rec-track" ref={track} role="slider" tabIndex={0} aria-label="Where the film is" aria-valuemin={0} aria-valuemax={Math.round(total * 10) / 10} aria-valuenow={Math.round(t * 10) / 10} aria-valuetext={lengthWords(t)}
        onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); scrub(e); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e); }}>
        {placed.length > 0 && <div className="rec-zooms" aria-hidden="true">{placed.filter((z) => z.to - z.from > 0.2).map((z, i) => <i key={i} style={{ left: `${(z.from / total) * 100}%`, width: `${((z.to - z.from) / total) * 100}%` }}>Zoom</i>)}</div>}
        <div className="rec-strip">{sound ? <Wave rec={rec} clip={clip} bars={bars} at={t / Math.max(0.1, total)} /> : <span className="rec-none">No sound</span>}</div>
        <i className="rec-head" aria-hidden="true" style={{ left: `${Math.min(100, (t / Math.max(0.1, total)) * 100)}%` }} />
      </div>
    </div>
  );
}

/** Stops a player and lets go of its file, which Windows can't move to the Trash while it is open. */
function letGo(el: HTMLMediaElement | null): void {
  if (!el) return;
  el.pause();
  el.removeAttribute('src');
  el.load();
}

function VoicePlayer({ rec, cut }: { rec: Recording; cut: Cut }) {
  const el = useRef<HTMLAudioElement>(null);
  const [src, setSrc] = useState('');
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const total = rec.about.seconds ?? 0;
  useEffect(() => { const sound = el.current; return () => letGo(sound); }, []);
  useEffect(() => { let live = true; void trackSource(rec.name, 'Voice.webm').then((s) => { if (live) setSrc(s); }); return () => { live = false; }; }, [rec.name]);
  useEffect(() => {
    if (!playing) return undefined;
    let id = 0;
    const step = () => {
      const a = el.current;
      if (a) {
        // The pauses are jumped over.
        const next = cut.shots.find((s) => a.currentTime < s.out - 0.02);
        if (!next) { a.pause(); a.currentTime = 0; } else if (a.currentTime < next.in - 0.02 && !a.seeking) a.currentTime = next.in;
        setT(a.currentTime);
      }
      id = window.requestAnimationFrame(step);
    };
    id = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(id);
  }, [playing, cut]);
  const toggle = () => { const a = el.current; if (!a) return; if (a.paused) void a.play().catch(() => undefined); else a.pause(); };
  return (
    <div className="rec-voice" style={{ background: inkOf(rec.name) }} tabIndex={0} role="group" aria-label={rec.name} onKeyDown={(e) => { if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) { e.preventDefault(); toggle(); } }}>
      <audio ref={el} src={src || undefined} preload="auto" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
      <button type="button" className="rec-voice-track" aria-label="Go to a moment" onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); if (el.current && e.detail > 0) { el.current.currentTime = ((e.clientX - b.left) / b.width) * total; setT(el.current.currentTime); } }}><Wave rec={rec} bars={96} at={t / Math.max(0.1, total)} /></button>
      <div className="rec-play"><time>{lengthWords(t)}</time><button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>{playing ? PAUSE : PLAY}</button><time>{lengthWords(cutSeconds(rec))}</time></div>
    </div>
  );
}

// ---- a screenshot, open ---------------------------------------------------------------------------------------------

function ShotPage({ r, rec, to, base, starts, more }: PageProps) {
  const [picture, setPicture] = useState<HTMLImageElement | null>(null);
  const [markup, setMarkup] = useState<Markup>(() => readMarkup(rec.about.marks));
  const { setMessage, changeAbout } = r;
  useEffect(() => {
    let live = true;
    void recordingPicture(rec.name, 'Screenshot.png').then((src) => {
      if (!src) { if (live) setMessage('This screenshot could not be opened.'); return; }
      const img = new Image();
      img.onload = () => { if (live) setPicture(img); };
      img.src = src;
    });
    return () => { live = false; };
  }, [rec.name, setMessage]);
  // Kept shortly after each change: the marks as they are, and the picture with them drawn in.
  const timer = useRef<number | undefined>(undefined);
  const waiting = useRef<(() => Promise<void>) | null>(null);
  const onChange = useCallback((next: Markup) => {
    setMarkup(next);
    window.clearTimeout(timer.current);
    waiting.current = () => {
      waiting.current = null;
      return (async () => {
        if (!picture) return;
        const data = finishedPicture(picture, next).toDataURL('image/png');
        const saved = await window.mobius.recordings?.savePicture(rec.name, 'Marked up.png', data.slice(data.indexOf(',') + 1));
        if (saved && isNotesFailure(saved)) { setMessage(saved.message); return; }
        await changeAbout(rec.name, { marks: next });
      })();
    };
    timer.current = window.setTimeout(() => void waiting.current?.(), 600);
  }, [picture, rec.name, setMessage, changeAbout]);
  useEffect(() => () => { window.clearTimeout(timer.current); void waiting.current?.(); }, []);
  const m = useMarkUp(picture, markup, onChange);
  const done = () => (picture ? finishedPicture(picture, markup) : null);
  const blobOf = (c: HTMLCanvasElement) => new Promise<Blob | null>((ok) => { c.toBlob(ok, 'image/png'); });
  const copy = async () => {
    const c = done();
    if (!c) return;
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobOf(c).then((b) => b ?? new Blob()) })]); setMessage('Copied.'); } catch { setMessage('It could not be copied.'); }
  };
  const file = async () => { const c = done(), b = c ? await blobOf(c) : null; return b ? { name: `${rec.name}.png`, data: await toBase64(b), picture: true, ratio: c!.width / c!.height } : null; };
  const send = async (use: (f: SentFile) => Promise<string | null>) => { const f = await file(); const problem = f ? await use(f) : 'The picture could not be made.'; if (problem) setMessage(problem); };
  const save = async () => { const f = await file(); if (!f) return; const got = await window.mobius.recordings?.saveExport(rec.name, f.name, f.data); if (got && isNotesFailure(got)) setMessage(got.message); else if (got) { setMessage(`Saved as ${got.file}`); void window.mobius.recordings?.showExports(rec.name); } };
  return (
    <div className="rec-page" onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'c' && !(e.target as HTMLElement).closest('input, textarea')) { e.preventDefault(); void copy(); } }}>
      <OneBarTools app="recorder" groups={starts ? [m.history] : [base, m.history, m.tools]} name={more}
        tools={starts && [...starts, { label: 'Marks', entries: m.tools.map((t) => ({ label: t.label, icon: t.icon, checked: t.pressed ?? false, run: t.run! })) }]} />
      <OneBarEnd last><OneTool align="end" tool={{ label: 'Pin on top', title: 'Keep it on top of everything', icon: PIN, run: () => void (async () => { window.clearTimeout(timer.current); await waiting.current?.(); await r.pin(rec.name); })() }} /><OneTool align="end" tool={{ label: 'Copy', title: 'Copy the picture (Ctrl+C)', icon: BAR_ICONS.copy, run: () => void copy() }} /><OneTool align="end" tool={{ label: 'Save as a file', title: 'Save the picture as a file', icon: BAR_ICONS.share, run: () => void save() }} /></OneBarEnd>
      <div className="rec-main" data-foot={starts ? true : undefined}><MarkUpCanvas m={m} name={rec.name} />{starts && <FootTools label="Mark it up" tools={m.tools} />}</div>
      <aside className="rec-side-panel" aria-label="Marks">
        <h2>{isMarked(markup) ? 'Marked up' : 'Mark it up'}</h2>
        <MarkUpLook m={m} />
        <UseIn rows={[
          { app: 'canvas', label: 'Paint', run: () => { const c = done(); if (c) to.paint(rec.name, c); } },
          { app: 'photo', label: 'Photo', run: () => void (async () => { const c = done(), b = c ? await blobOf(c) : null; if (b) to.photo(new File([b], `${rec.name}.png`, { type: 'image/png' })); else setMessage('The picture could not be made.'); })() },
          { app: 'docs', label: 'A document', run: () => void send((f) => to.doc(rec.name, f)) },
          { app: 'slides', label: 'A slide', run: () => void send((f) => to.slide(rec.name, f)) },
          { app: 'notes', label: 'A note', run: () => void send((f) => to.note(rec.name, f, '')) },
          { app: 'mail', label: 'An email', run: () => void send((f) => to.mail(rec.name, f)) },
        ]} />
      </aside>
    </div>
  );
}
