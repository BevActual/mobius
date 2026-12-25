import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectInfo } from '@mobius/shared';
import { appName, type AppId } from '../../apps';
import { gather, keepFilm, pieceOf, type Grown } from './making-of';
import { chosen, drawFilm, LENGTHS, planFilm, type Film, type Length, type Piece, type Shape } from './making-film';
import { Button, Dialog, Segmented } from '../../ui';
import './making-of.css';

const LENGTH_NAMES: Record<Length, string> = { 15: '15 seconds', 30: '30 seconds', 60: '1 minute', 120: '2 minutes' };
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * The making of a space (docs/guide/the-making-of.md): choose how long and what stays private, watch it at once, then
 * keep it or cut it in Video. It is drawn in the window as it plays, so nothing is written until Keep.
 */
export function MakingOf({ project, onClose, onOpenVideo }: { project: ProjectInfo; onClose: () => void; onOpenVideo: (project: string) => void }) {
  const [files, setFiles] = useState<readonly Grown[] | null>(null);
  const [pieces, setPieces] = useState<ReadonlyMap<string, Piece> | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [seconds, setSeconds] = useState<Length>(60);
  const [shape, setShape] = useState<Shape>('wide');
  const [hide, setHide] = useState(false);
  const [out, setOut] = useState<ReadonlySet<AppId>>(new Set());
  const [watching, setWatching] = useState(false);
  const [keeping, setKeeping] = useState<{ done: number; stop: AbortController } | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const why = (e: unknown, or: string) => setProblem(e instanceof Error && e.message ? e.message : or);

  useEffect(() => {
    let live = true;
    void gather(project).then((got) => { if (live) setFiles(got); }).catch((e: unknown) => { if (live) why(e, 'What this space holds could not be read.'); });
    return () => { live = false; };
    // What it holds when this opens; the space's list may be read again meanwhile.
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!files) return undefined;
    let live = true;
    setPieces(null);
    void (async () => {
      const made = new Map<string, Piece>();
      for (const f of files) {
        if (!live) return;
        const piece = await pieceOf(f, hide).catch(() => null);
        if (piece) made.set(f.path, piece);
      }
      if (live) setPieces(made);
    })();
    return () => { live = false; };
  }, [files, hide]);
  // Leaving stops a film being written.
  const writing = useRef<AbortController | null>(null);
  useEffect(() => () => writing.current?.abort(), []);

  const apps = useMemo(() => [...new Set([...(pieces?.values() ?? [])].map((p) => p.app))], [pieces]);
  const film = useMemo(() => {
    const all = [...(pieces?.values() ?? [])].filter((p) => !out.has(p.app));
    return all.length > 0 ? planFilm(project.name, chosen(all, seconds), seconds, shape) : null;
  }, [pieces, out, seconds, shape, project.name]);

  const keep = async (open: boolean) => {
    if (!film || keeping) return;
    const stop = new AbortController();
    writing.current = stop;
    setProblem(null);
    setKeeping({ done: 0, stop });
    try {
      const name = kept ?? await keepFilm(film, shape, project.name, (done) => setKeeping((k) => (k ? { ...k, done } : k)), stop.signal);
      if (stop.signal.aborted) return;
      setKept(name);
      if (open) { onOpenVideo(name); onClose(); }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) why(e, 'The film could not be kept.');
    } finally { setKeeping(null); writing.current = null; }
  };

  const shown = <Player film={film} loop={!watching} controls={watching} still={keeping !== null} waiting={problem ? null : !pieces ? 'Reading how it grew…' : apps.length === 0 ? 'Nothing here has a history to film yet. Put a document, sheet, deck or design in this space first.' : film ? null : 'Choose at least one app.'} />;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }} title={`The making of ${project.name}`} className={`making-of making-of-${shape}${watching ? ' making-of-watch' : ''}`}
      actions={watching ? (
        kept ? <><span className="making-of-note" role="status">Kept in Video, as {kept}</span><Button onClick={() => void window.mobius.video?.showFolder(kept)}>Show in folder</Button><Button onClick={() => void keep(true)}>Edit in Video</Button><Button kind="primary" onClick={onClose}>Done</Button></>
          : keeping ? <><span className="making-of-note" role="status">Writing the film, {Math.round(keeping.done * 100)}%</span><Button onClick={() => keeping.stop.abort()}>Stop</Button></>
          : <><Button className="making-of-back" onClick={() => setWatching(false)}>Change it</Button><Button onClick={() => void keep(true)}>Edit in Video</Button><Button onClick={onClose}>Discard</Button><Button kind="primary" onClick={() => void keep(false)}>Keep</Button></>
      ) : (
        <><span className="making-of-note">Made on this computer. You see it first.</span><Button onClick={onClose}>Cancel</Button><Button kind="primary" disabled={!film} onClick={() => setWatching(true)}>Make the film</Button></>
      )}>
      {shown}
      {problem && <p className="making-of-problem" role="alert">{problem}</p>}
      {!watching && (
        <div className="making-of-rows">
          <Row name="Length"><Segmented label="Length" value={String(seconds)} onChange={(v) => setSeconds(Number(v) as Length)} choices={LENGTHS.map((l) => ({ value: String(l), label: LENGTH_NAMES[l] }))} /></Row>
          <Row name="Shape"><Segmented label="Shape" value={shape} onChange={setShape} choices={[{ value: 'wide', label: 'Wide' }, { value: 'tall', label: 'Tall' }, { value: 'square', label: 'Square' }]} /></Row>
          {apps.length > 0 && <Row name="In it"><span className="making-of-apps" role="group" aria-label="In it">{apps.map((app) => (
            <Button key={app} pressed={!out.has(app)} onClick={() => setOut((s) => { const next = new Set(s); if (!next.delete(app)) next.add(app); return next; })}>{appName(app)}</Button>
          ))}</span></Row>}
          <Row name="Private things"><Segmented label="Private things" value={hide ? 'hide' : 'show'} onChange={(v) => setHide(v === 'hide')} choices={[{ value: 'hide', label: 'Hide amounts' }, { value: 'show', label: 'Show amounts' }]} /><small>Mail, Messages and locked notes are never in it</small></Row>
        </div>
      )}
    </Dialog>
  );
}

const Row = ({ name, children }: { name: string; children: React.ReactNode }) => <div className="making-of-row"><span>{name}</span>{children}</div>;

/** The film, drawn as it plays. Click it or press Space to pause. */
function Player({ film, loop, controls, still, waiting }: { film: Film | null; loop: boolean; controls: boolean; still: boolean; waiting: string | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const at = useRef(0);
  const [shown, setShown] = useState(0);
  const [playing, setPlaying] = useState(true);
  const seconds = film?.seconds ?? 0;
  // Made: it starts from the beginning.
  useEffect(() => { at.current = 0; setPlaying(true); }, [film, controls]);
  useEffect(() => {
    const c = canvas.current, g = c?.getContext('2d');
    if (!c || !g || !film) return undefined;
    let last = performance.now(), frame = 0;
    const draw = () => {
      const width = Math.min(film.size[0], Math.max(1, Math.round(c.clientWidth * window.devicePixelRatio))), height = Math.round((width * film.size[1]) / film.size[0]);
      if (c.width !== width || c.height !== height) { c.width = width; c.height = height; }
      drawFilm(g, film, at.current);
    };
    const tick = (now: number) => {
      const run = playing && !still;
      if (run) at.current += Math.min(0.1, (now - last) / 1000);
      last = now;
      if (at.current >= seconds) { if (loop) at.current = 0; else { at.current = seconds; if (run) setPlaying(false); } }
      draw();
      setShown(Math.floor(at.current * 10) / 10);
      if (run) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [film, loop, playing, still, seconds]);
  const toggle = () => { if (!playing && at.current >= seconds) at.current = 0; setPlaying((p) => !p); };
  return (
    <div className="making-of-player">
      {waiting && <p className="making-of-waiting" role="status">{waiting}</p>}
      <canvas ref={canvas} role="img" aria-label={film ? `${film.title}: ${film.ending}` : 'The film'} data-at={shown} onClick={toggle} />
      {controls && film && (
        <div className="making-of-controls">
          <button type="button" className="strip-btn" aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play'} onClick={toggle}><svg viewBox="0 0 20 20" aria-hidden="true">{playing ? <path d="M7 5v10M13 5v10" /> : <path d="M7 4.5v11l8.5-5.5z" />}</svg></button>
          <input type="range" aria-label="Position" min={0} max={seconds} step={0.1} value={shown} onChange={(e) => { at.current = Number(e.target.value); setShown(at.current); if (!playing && canvas.current) drawFilm(canvas.current.getContext('2d')!, film, at.current); }} />
          <span>{clock(shown)} of {clock(seconds)}</span>
        </div>
      )}
    </div>
  );
}
