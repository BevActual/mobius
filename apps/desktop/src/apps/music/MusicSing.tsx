import { useEffect, useId, useState } from 'react';
import type { DeviceSoundStatus, MyVoice } from '@mobius/shared';
import { Button, Select } from '../../ui';
import { Dialog } from '../../ui/Dialog';
import { lyricWords, movedBy, noteLyrics, singers, wordsOnNotes, type SungNote } from './studio-sing';
import type { Sung } from './song-format';
import type { VoiceSource } from './studio-voice';

const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;
const gigabytes = (bytes: number) => (bytes >= 1_000_000_000 ? `${(bytes / 1_000_000_000).toFixed(1)} GB` : megabytes(bytes));

/** Lyrics written for a clip this session, by song and clip, so singing it again starts from them. */
const written = new Map<string, string>();
/** The example singer: SoulX-Singer's own English singer, set up with the model. */
const OWN = 'own';

type Status = DeviceSoundStatus | null;
type Music = NonNullable<NonNullable<typeof window.mobius>['music']>;

/** One add-on's set-up: what it needs, its download, and trying again when it failed. */
export function SetUp({ status, what, onSetup, onStop }: { status: DeviceSoundStatus; what: string; onSetup: () => void; onStop: () => void }) {
  const failed = status.state === 'failed';
  return (
    <div className="studio-make-device" data-testid="sing-device">
      {status.state === 'downloading' && <progress max={status.total || 1} value={status.done ?? 0} aria-label={`Downloading ${what}`} />}
      <p className={failed ? 'field-error' : 'studio-make-note'} role={failed ? 'alert' : undefined} aria-live="polite">
        {status.state === 'downloading' ? `${gigabytes(status.done ?? 0)} of ${gigabytes(status.total ?? status.bytes)}`
          : failed ? (status.message ?? 'Setting up failed.')
          : `${what[0]!.toUpperCase()}${what.slice(1)} runs on this computer by SoulX-Singer: a one-time download. It needs ${status.needs}.`}
      </p>
      <div className="studio-make-row">
        {(status.state === 'absent' || failed) && <Button onClick={onSetup}>{failed ? 'Try again' : `Set up (${gigabytes(status.bytes)})`}</Button>}
        {status.state === 'downloading' && <Button kind="quiet" onClick={onStop}>Stop</Button>}
      </div>
    </div>
  );
}

/** An add-on's status, kept up to date while the window is open. */
export function useStatus(open: boolean, read: (() => Promise<DeviceSoundStatus | { ok: false; message: string }>) | undefined, listen: ((l: (s: DeviceSoundStatus) => void) => () => void) | undefined): [Status, (s: Status) => void] {
  const [status, setStatus] = useState<Status>(null);
  useEffect(() => {
    if (!open || !read) return;
    let live = true;
    const fetch = () => void read().then((r) => { if (live && r && 'state' in r) setStatus(r); }, () => {});
    fetch();
    const stop = listen?.((next) => { if (live) setStatus(next); });
    const tick = window.setInterval(() => { if (live && status?.state === 'downloading') fetch(); }, 1000);
    return () => { live = false; stop?.(); window.clearInterval(tick); };
  }, [open, read, listen, status?.state]);
  return [status, setStatus];
}

/**
 * Sing (docs/design/voice-designer.md, "Voice instrument in Music"): lyrics for a MIDI clip's notes, one word a note,
 * sung by SoulX-Singer's example singer, by any voice Mobius speaks in, or, through Change voice, in the voice of
 * another of the song's audio clips.
 * Each add-on's one-time set-up shows when it isn't here yet. Try another sings it again a different way.
 */
export function StudioSing({ open, clipKey, clipName, songPath, notes, sources, onClose, onDone }: {
  open: boolean;
  clipKey: string;
  clipName: string;
  songPath: string;
  notes: SungNote[];
  sources: VoiceSource[];
  onClose: () => void;
  /** `sung` is what was sung and by whom, when it can be sung again (not once moved into another clip's voice). */
  onDone: (file: string, name: string, sung?: Omit<Sung, 'file' | 'from'>) => void;
}) {
  const music: Music | undefined = typeof window === 'undefined' ? undefined : window.mobius?.music;
  // The words written on the notes come first; else what was typed here for this clip this session.
  const [lyrics, setLyrics] = useState(() => noteLyrics(notes) || (written.get(clipKey) ?? ''));
  const [voiceId, setVoiceId] = useState(OWN);
  const [seed, setSeed] = useState(42);
  const [working, setWorking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [singStatus, setSingStatus] = useStatus(open, music?.singStatus, music?.onSing);
  const [voiceStatus, setVoiceStatus] = useStatus(open && sources.some((s) => s.id === voiceId), music?.voiceStatus, music?.onVoice);
  const [mine, setMine] = useState<readonly MyVoice[]>([]);
  useEffect(() => { if (open) void window.mobius?.preferences?.get().then((p) => setMine(p.myVoices ?? []), () => {}); }, [open]);
  const lyricsId = useId();

  const voice = sources.find((s) => s.id === voiceId);
  const list = singers(mine);
  const singer = list.find((s) => s.id === voiceId);
  const needs = (s: Status) => !!s?.available && s.state !== 'ready';
  const needsSetup = needs(singStatus) || (!!voice && needs(voiceStatus));
  const words = lyricWords(lyrics);
  const name = `${clipName} (${voice?.short ?? singer?.short ?? 'Sung'})`;
  const run = async (again: boolean) => {
    if (!music?.sing) { setProblem('Singing needs the Mobius desktop app.'); return; }
    if (!songPath) return;
    const useSeed = again ? (seed * 1103515245 + 12345) % 2147483647 : seed;
    setSeed(useSeed);
    written.set(clipKey, lyrics);
    setProblem(null);
    setWorking('Singing…');
    try {
      const got = await music.sing(songPath, { notes, lyrics, name: voice ? `${clipName} (Sung)` : name, seed: useSeed, ...(singer ? { singer: singer.singer } : {}) });
      if (!got.ok) { setProblem(got.message); return; }
      if (!voice) {
        onDone(got.file, singer ? `${clipName} (${singer.short}${movedBy(got.octaves ?? 0)})` : name,
          { name: singer?.short ?? 'Example', ...(singer ? singer.singer : {}), seed: useSeed, ...(got.octaves ? { octaves: got.octaves } : {}), notes: wordsOnNotes(notes, lyrics) });
        return;
      }
      if (!music.changeVoice) { setProblem('Changing a voice needs the Mobius desktop app.'); return; }
      setWorking(`Moving it into ${voice.short}’s voice…`);
      const end = notes.reduce((m, n) => Math.max(m, n.start + n.length), 0) + 0.5;
      const moved = await music.changeVoice(songPath, { take: { file: got.file, start: 0, seconds: end }, voice: { file: voice.file, start: voice.start, seconds: voice.seconds }, shift: 0, matchPitch: false, name });
      if (!moved.ok) { setProblem(moved.message); return; }
      onDone(moved.file, name);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally { setWorking(null); }
  };
  const setUp = (call: (() => Promise<DeviceSoundStatus | { ok: false; message: string }>) | undefined, set: (s: Status) => void) => {
    setProblem(null);
    void call?.().then((r) => { if (r && 'state' in r) set(r); else if (r) setProblem(r.message); }, () => {});
  };
  const extra = words > notes.length ? words - notes.length : 0;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !working) onClose(); }} title="Sing"
      description={`“${clipName}” sung to your words, one word a note, on a new track under it. The clip itself is muted.`}
      actions={<>
        <Button kind="quiet" disabled={!!working} onClick={onClose}>Cancel</Button>
        <Button disabled={!!working || needsSetup || notes.length === 0} onClick={() => void run(true)}>Try another</Button>
        <Button kind="primary" disabled={!!working || needsSetup || notes.length === 0} onClick={() => void run(false)}>Sing</Button>
      </>}>
      {notes.length === 0 ? (
        <p className="studio-make-note">The clip has no notes to sing. Write a melody in it first.</p>
      ) : (
        <div className="studio-voice-fields">
          <div className="ui-field studio-sing-lyrics">
            <label className="ui-field-label" htmlFor={lyricsId}>Lyrics</label>
            <div className="ui-field-box">
              <textarea id={lyricsId} className="ui-field-input" rows={3} maxLength={4000} spellCheck value={lyrics} disabled={!!working}
                placeholder="One word a note. A dash holds the word before into the next note." onChange={(e) => setLyrics(e.target.value)} />
            </div>
            <p className="studio-make-note" aria-live="polite">
              {words === 0 ? `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}, sung to “la” with no words.`
                : extra > 0 ? `${words} words for ${notes.length} notes: the last ${extra === 1 ? 'word is' : `${extra} words are`} left out.`
                : `${words} of ${notes.length} notes have words${words < notes.length ? '; the rest hold the last word' : ''}.`}
            </p>
          </div>
          <Select label="Voice" value={voiceId} disabled={!!working}
            choices={[{ value: OWN, label: 'Example singer' }, ...list.map((s) => ({ value: s.id, label: s.label })), ...sources.map((s) => ({ value: s.id, label: `In the voice of ${s.label}` }))]} onChange={setVoiceId} />
          {voice && <p className="studio-make-note">You’re making a voice from a recording. What you do with it is your responsibility.</p>}
        </div>
      )}
      {needs(singStatus) && singStatus && <SetUp status={singStatus} what="singing" onSetup={() => setUp(music?.singSetup, setSingStatus)} onStop={() => void music?.singCancel?.()} />}
      {voice && needs(voiceStatus) && voiceStatus && <SetUp status={voiceStatus} what="the voice changer" onSetup={() => setUp(music?.voiceSetup, setVoiceStatus)} onStop={() => void music?.voiceCancel?.()} />}
      {working && (
        <div className="studio-stems-progress">
          <progress aria-label={working} />
          <p className="studio-make-note" aria-live="polite">{working} A minute of singing takes a few minutes.</p>
        </div>
      )}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </Dialog>
  );
}
