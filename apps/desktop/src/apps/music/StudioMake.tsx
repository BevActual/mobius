import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { DeviceSoundStatus } from '@mobius/shared';
import { Button, NumberField, Segmented, TextField } from '../../ui';
import { SAMPLE_DRAG, sampleName } from './StudioSample';
import { extendSpan, partSpan, repaintSpan, type MakeArrange } from './studio-make';

const STORE = 'mobius.music.make';
/** What Make makes: a sound (MOSS-SoundEffect), a loop in the song's time, a part for the arrangement, or the open
 *  audio clip made again or carried on (ACE-Step). */
export type MakeKind = 'sound' | 'loop' | 'part' | 'clip' | 'song';
type Ask = { kind: MakeKind; prompt: string; seconds: number; bars: number; partBars: number; takes: number; seed: number; clipWay: 'repaint' | 'extend'; moreBars: number };
const ASK: Ask = { kind: 'sound', prompt: '', seconds: 4, bars: 4, partBars: 8, takes: 2, seed: 1, clipWay: 'repaint', moreBars: 4 };
const KINDS = [{ value: 'sound', label: 'Sound' }, { value: 'loop', label: 'Loop' }, { value: 'part', label: 'Part' }, { value: 'clip', label: 'Clip' }, { value: 'song', label: 'Song' }] as const;
const WAYS = [{ value: 'repaint', label: 'Repaint' }, { value: 'extend', label: 'Extend' }] as const;
const WHAT: Record<MakeKind, string> = { sound: 'sound', loop: 'loop', part: 'part', clip: 'new music', song: 'song' };

function load(): Ask {
  try {
    const v = JSON.parse(window.localStorage.getItem(STORE) ?? 'null') as Partial<Ask> | null;
    return { ...ASK, ...v, kind: KINDS.some((k) => k.value === v?.kind) ? v!.kind! : 'sound', clipWay: v?.clipWay === 'extend' ? 'extend' : 'repaint' };
  } catch { return ASK; }
}
const bar = (beat: number, perBar: number) => Math.round(beat / perBar) + 1;
/** A place in the song as bar.beat, counted from 1. */
const place = (beat: number, perBar: number) => `${Math.floor(beat / perBar + 1e-9) + 1}.${Math.floor((beat % perBar) + 1e-9) + 1}`;
const secs = (n: number) => `${Math.round(n * 10) / 10} s`;
/** The song's time as a loop is made in: "120 BPM, C minor, 4/4". */
export function songTimeWords(time: { tempo: number; key: string; signature: readonly [number, number] }): string {
  return `${Math.round(time.tempo)} BPM, ${time.key}, ${time.signature[0]}/${time.signature[1]}`;
}
/** Takes newest first: by name, and by the number a later take of the same words gets ("rain 3" after "rain 2"). */
export function newestFirst(files: readonly string[]): string[] {
  const key = (f: string) => { const m = /^(.*?)(?: (\d+))?\.wav$/i.exec(f); return { stem: m?.[1] ?? f, n: Number(m?.[2] ?? 1) }; };
  return [...files].sort((a, b) => { const x = key(a), y = key(b); return x.stem === y.stem ? y.n - x.n : x.stem < y.stem ? -1 : 1; });
}
const isUrl = (s: string) => /^https?:\/\/\S{3,}$/.test(s.trim());
const gigabytes = (bytes: number) => `${Math.max(0.1, Math.round(bytes / 100_000_000) / 10)} GB`;

/** Mobius's own sound add-on (crates/mobius-host/src/sound/sound_local.rs): a one-time download of the sound program and
 *  model (or, for loops, ACE-Step's models beside the same program), its progress, and Stop. Says nothing when this
 *  computer has no build of it. */
export function SoundSetup({ kind, what = kind === 'loop' ? 'loops' : 'sounds', onReady }: { kind: 'sound' | 'loop'; /** What it is wanted for, in words. */ what?: string; onReady: () => void }) {
  const [status, setStatus] = useState<DeviceSoundStatus | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const music = window.mobius?.music;
  const api = kind === 'loop'
    ? { status: music?.loopStatus, setup: music?.loopSetup, cancel: music?.loopCancel, on: music?.onLoop }
    : { status: music?.soundStatus, setup: music?.soundSetup, cancel: music?.soundCancel, on: music?.onSound };
  useEffect(() => {
    let live = true;
    setStatus(null);
    const fetch = () => void api.status?.().then((r) => { if (live && r && 'state' in r) setStatus(r); }, () => {});
    fetch();
    const stop = api.on?.((next) => { if (live) setStatus(next); });
    // The download says how far it is when asked, so it is asked each second while on its way.
    const tick = window.setInterval(() => { if (live) fetch(); }, 1000);
    return () => { live = false; stop?.(); window.clearInterval(tick); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the calls follow `kind`.
  }, [music, kind]);
  useEffect(() => { if (status?.state === 'ready') onReady(); }, [status?.state, onReady]);
  if (!status?.available) return null;
  const answer = (r: DeviceSoundStatus | { ok: false; message: string } | undefined) => {
    if (r && 'state' in r) setStatus(r);
    else if (r) setProblem(r.message);
  };
  const failed = status.state === 'failed';
  return (
    <div className="studio-make-device" data-testid={`${kind}-device`}>
      {status.state === 'downloading' && <progress max={status.total || 1} value={status.done ?? 0} aria-label={`Downloading what makes ${what}`} />}
      <p className={failed ? 'field-error' : 'studio-make-note'} role={failed ? 'alert' : undefined} aria-live="polite">
        {status.state === 'downloading' ? `${gigabytes(status.done ?? 0)} of ${gigabytes(status.total ?? status.bytes)}`
          : status.state === 'ready' ? `Making ${what} is set up on this computer.`
          : failed ? (status.message ?? 'Setting up failed.')
          : `Make ${what} on this computer: a one-time download, and it needs ${status.needs}.`}
      </p>
      {problem && <p className="field-error" role="alert">{problem}</p>}
      <div className="studio-make-row">
        {(status.state === 'absent' || failed) && (
          <Button onClick={() => { setProblem(null); void api.setup?.().then(answer, () => {}); }}>{failed ? 'Try again' : `Set up (${gigabytes(status.bytes)})`}</Button>
        )}
        {status.state === 'downloading' && <Button kind="quiet" onClick={() => void api.cancel?.()}>Stop</Button>}
      </div>
    </div>
  );
}

/** Make opens at Song: the way in from Music's first page. */
export function openAtSong(): void {
  try { window.localStorage.setItem(STORE, JSON.stringify({ ...load(), kind: 'song' })); } catch { /* not kept */ }
}

/**
 * The Browser's Make place (docs/design/sample-generation.md): a sound from words, made on this computer by a sound
 * server (MOSS-SoundEffect, through openmoss) and kept in the song's Samples/Made folder. Each take is listed under
 * the form, to drag onto a sampler, pad or audio track or put on the chosen track with Enter, like any of the song's
 * samples. Nothing is made until Make is pressed, and nothing is sent off the computer.
 */
export function StudioMake({ songPath, songTime, made, targetName, onMade, onUseSample, arrange, song }: {
  songPath: string;
  /** The song's tempo, key and time signature, which a loop is made in. */
  songTime: { tempo: number; key: string; signature: readonly [number, number] };
  /** The song's samples in Samples/Made. */
  made: string[];
  targetName: string | null;
  /** After takes are saved, so the list is asked for again. */
  onMade: (files: string[]) => void;
  onUseSample?: (file: string) => void;
  /** The arrangement, for a part (its time selection) and Repaint and Extend (its open audio clip). */
  arrange?: MakeArrange;
  /** A whole song with singing (StudioSung.tsx). */
  song?: ReactNode;
}) {
  const [ask, setAsk] = useState<Ask>(load);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [setup, setSetup] = useState(false);
  const [address, setAddress] = useState('');
  useEffect(() => { try { window.localStorage.setItem(STORE, JSON.stringify(ask)); } catch { /* not kept */ } }, [ask]);
  // A loop, a part and a clip all come from the loop server (ACE-Step); only a sound comes from the sound server.
  const loop = ask.kind !== 'sound';
  const what = WHAT[ask.kind];
  const perBar = arrange?.perBar ?? 4;
  const part = arrange ? partSpan(arrange.range, arrange.at, perBar, ask.partBars) : null;
  const clipAt = arrange?.clip ?? null;
  const paint = clipAt && ask.clipWay === 'repaint' ? repaintSpan(clipAt, arrange!.range) : null;
  const stretch = paint ?? (clipAt ? extendSpan(clipAt, ask.moreBars, perBar) : null);
  const blocked = ask.kind === 'clip' ? (!clipAt ? arrange?.clipProblem ?? 'Open an audio clip in Arrange to make it again or longer.' : null)
    : ask.kind === 'part' && !arrange ? 'Parts go in the arrangement.' : null;
  useEffect(() => {
    // Read before the box for it shows, and never over what is typed in it.
    let gone = false;
    setAddress('');
    void window.mobius?.preferences?.get().then((p) => { if (!gone) setAddress((typed) => typed || (loop ? p.loopUrl : p.soundUrl)); }, () => {});
    return () => { gone = true; };
  }, [loop]);
  const music = typeof window === 'undefined' ? undefined : window.mobius?.music;

  const make = async () => {
    if (!music?.makeSound || !music.makeLoop) { setNote('Making sounds needs the Mobius desktop app.'); return; }
    if (!songPath) { setNote('Open a song first: takes are kept in its folder.'); return; }
    if (!ask.prompt.trim()) { setNote(`Say what the ${what} is.`); return; }
    if (blocked) { setNote(blocked); return; }
    if (ask.kind === 'part' || ask.kind === 'clip') { await makeInPlace(); return; }
    setBusy(true);
    setNote(`Making ${ask.takes === 1 ? 'a take' : `${ask.takes} takes`}…`);
    try {
      const { prompt, takes, seed } = ask;
      const done = loop
        ? await music.makeLoop(songPath, { prompt, takes, seed, bars: ask.bars, tempo: songTime.tempo, key: songTime.key, signature: songTime.signature })
        : await music.makeSound(songPath, { prompt, takes, seed, seconds: ask.seconds });
      const files = done.ok ? done.files : done.files ?? [];
      if (files.length) onMade(files);
      setSetup(!done.ok && !!done.setup);
      setNote(done.ok ? null : done.message);
      // The next press makes new takes, not the same ones again.
      if (files.length) setAsk((a) => ({ ...a, seed: a.seed + files.length }));
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally { setBusy(false); }
  };
  /** A part into the arrangement, or the open clip made again or longer: one take, put in place dashed for Keep. */
  const makeInPlace = async () => {
    if (!music?.makeLoop || !arrange) return;
    const time = { prompt: ask.prompt.trim(), tempo: songTime.tempo, key: songTime.key, signature: songTime.signature, seed: ask.seed };
    setBusy(true);
    setNote(ask.kind === 'part' ? 'Making the part…' : ask.clipWay === 'repaint' ? 'Making the stretch again…' : 'Carrying the clip on…');
    try {
      if (ask.kind === 'part' && part) {
        const done = await music.makeLoop(songPath, { ...time, bars: part.bars, takes: 1, part: true });
        const file = done.ok ? done.files[0] : done.files?.[0];
        if (file) { onMade([file]); arrange.onPart(file, part.start, part.bars); }
        setSetup(!done.ok && !!done.setup);
        setNote(done.ok ? 'Made. Keep it or Discard it under the tracks.' : done.message);
      } else if (clipAt && stretch && music.reworkClip) {
        const done = await music.reworkClip(songPath, { ...time, file: clipAt.file, from: stretch.from, to: stretch.to });
        if (done.ok) { onMade([done.file]); arrange.onRework(clipAt, done.file, done.seconds); }
        setSetup(!done.ok && !!done.setup);
        setNote(done.ok ? 'Made. Keep it or Discard it under the tracks.' : done.message);
      }
      setAsk((a) => ({ ...a, seed: a.seed + 1 }));
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err));
    } finally { setBusy(false); }
  };
  const ready = useCallback(() => { setSetup(false); setNote('Ready. Press Make.'); }, []);
  const saveAddress = async () => {
    if (!isUrl(address)) return;
    await window.mobius?.preferences?.set(loop ? { loopUrl: address.trim() } : { soundUrl: address.trim() });
    setSetup(false);
    setNote('Saved. Press Make to try it.');
  };

  const kinds = <Segmented label="Make" value={ask.kind} choices={KINDS} disabled={busy} onChange={(kind) => { setSetup(false); setNote(null); setAsk((a) => ({ ...a, kind })); }} />;
  return (
    <div className="studio-browser-main studio-make">
      {ask.kind === 'song' ? <div className="studio-make-form">{kinds}{song}</div> : <form className="studio-make-form" aria-label={ask.kind === 'clip' ? 'Change a clip' : `Make a ${what}`} onSubmit={(e) => { e.preventDefault(); if (!busy) void make(); }}>
        {kinds}
        <TextField label={`Describe the ${what}`} placeholder={loop ? 'warm rhodes chords over a lazy hip hop beat' : 'a dusty vinyl kick with a short tail'} value={ask.prompt} maxLength={500}
          onChange={(prompt) => setAsk((a) => ({ ...a, prompt }))} />
        {ask.kind === 'clip' && <Segmented label="Do" value={ask.clipWay} choices={WAYS} disabled={busy} onChange={(clipWay) => setAsk((a) => ({ ...a, clipWay }))} />}
        <div className="studio-make-row">
          {ask.kind === 'loop' && <NumberField label="Bars" value={ask.bars} min={1} max={16} step={1} decimals={0} width={2} onChange={(bars) => setAsk((a) => ({ ...a, bars: Math.round(bars) }))} />}
          {ask.kind === 'sound' && <NumberField label="Length" value={ask.seconds} min={0.5} max={30} step={0.5} decimals={1} unit="s" width={4} onChange={(seconds) => setAsk((a) => ({ ...a, seconds }))} />}
          {ask.kind === 'part' && !part?.chosen && <NumberField label="Bars" value={ask.partBars} min={1} max={64} step={1} decimals={0} width={2} onChange={(partBars) => setAsk((a) => ({ ...a, partBars: Math.round(partBars) }))} />}
          {ask.kind === 'clip' && ask.clipWay === 'extend' && <NumberField label="Bars more" value={ask.moreBars} min={1} max={32} step={1} decimals={0} width={2} onChange={(moreBars) => setAsk((a) => ({ ...a, moreBars: Math.round(moreBars) }))} />}
          {(ask.kind === 'sound' || ask.kind === 'loop') && <NumberField label="Takes" value={ask.takes} min={1} max={4} step={1} decimals={0} width={2} onChange={(takes) => setAsk((a) => ({ ...a, takes: Math.round(takes) }))} />}
          <NumberField label="Seed" value={ask.seed} min={1} max={999999} step={1} decimals={0} width={6} onChange={(seed) => setAsk((a) => ({ ...a, seed: Math.round(seed) }))} />
          <span className="studio-gap" />
          <Button type="submit" disabled={busy || !ask.prompt.trim() || !!blocked} title="Make the takes on this computer">{busy ? 'Making…' : 'Make'}</Button>
        </div>
        {ask.kind === 'loop' && <p className="studio-make-note" data-testid="make-time">In time with the song: <span className="studio-mono">{songTimeWords(songTime)}</span>, cut to exactly {ask.bars === 1 ? 'one bar' : `${ask.bars} bars`}.</p>}
        {ask.kind === 'part' && part && (
          <p className="studio-make-note" data-testid="make-where">
            Bars {bar(part.start, perBar)} to {bar(part.start, perBar) + part.bars - 1} on a new audio track, in <span className="studio-mono">{songTimeWords(songTime)}</span>.
            {!part.chosen && ' Select a stretch in Arrange to fill it instead.'}
          </p>
        )}
        {ask.kind === 'clip' && clipAt && stretch && (
          <p className="studio-make-note" data-testid="make-where">
            {paint
              ? <>{paint.whole ? 'All of ' : ''}{clipAt.name}{paint.whole ? '' : ` from ${place(paint.beats.a, perBar)} to ${place(paint.beats.b, perBar)}`} made again ({secs(paint.from)} to {secs(paint.to)} of its sound); the rest stays as it is.{paint.whole && ' Select a stretch over it in Arrange to redo only that.'}</>
              : <>{clipAt.name} carried on {ask.moreBars === 1 ? 'one bar' : `${ask.moreBars} bars`} past its end, following on from its sound.</>}
          </p>
        )}
        {blocked && ask.prompt.trim() && <p className="studio-make-note">{blocked}</p>}
        {note && <p className="studio-make-note" role="status">{note}</p>}
        {setup && (
          <div className="studio-make-setup">
            <SoundSetup key={loop ? 'loop' : 'sound'} kind={loop ? 'loop' : 'sound'} onReady={ready} />
            {loop
              ? <p className="studio-make-note">Or run acestep.cpp’s <span className="studio-mono">ace-server</span> with ACE-Step 1.5 yourself and give its address.</p>
              : <p className="studio-make-note">Or run openmoss’s <span className="studio-mono">moss-tts-server</span> with MOSS-SoundEffect yourself and give its address.</p>}
            <div className="studio-make-row">
              <TextField label={loop ? 'Loop server address' : 'Sound server address'} value={address} onChange={setAddress} error={address && !isUrl(address) ? 'An address starts with http:// or https://.' : undefined} />
              <Button kind="quiet" disabled={!isUrl(address)} onClick={() => void saveAddress()}>Save</Button>
            </div>
          </div>
        )}
      </form>}
      <ul className="studio-library-results" role="listbox" aria-label="Made">
        {made.length === 0 && <li className="side-empty" role="presentation">Takes you make are kept in this song’s Samples, under Made.</li>}
        {newestFirst(made).map((f) => (
          <li key={f} role="option" aria-selected={false} tabIndex={0} draggable className="studio-library-row"
            title={`${targetName ? `Put on ${targetName}` : 'Add as a new Sampler track'} (Enter), or drag onto a sampler, pad or audio track`}
            onDragStart={(e) => { e.dataTransfer.setData(SAMPLE_DRAG, f); e.dataTransfer.effectAllowed = 'copy'; }}
            onDoubleClick={() => onUseSample?.(f)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onUseSample?.(f); } }}>
            <span className="studio-library-name">{sampleName(f)}</span>
            <span className="studio-library-dots" />
            <span className="studio-library-kind">Made</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
