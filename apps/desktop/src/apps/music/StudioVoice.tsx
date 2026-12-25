import { useEffect, useState } from 'react';
import type { DeviceSoundStatus } from '@mobius/shared';
import { Button, NumberField, Select } from '../../ui';
import { Dialog } from '../../ui/Dialog';
import { Checkbox } from '../../ui/Switch';
import type { VoiceSource } from './studio-voice';

const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;
const gigabytes = (bytes: number) => (bytes >= 1_000_000_000 ? `${(bytes / 1_000_000_000).toFixed(1)} GB` : megabytes(bytes));

/**
 * Change voice (docs/design/voice-designer.md): which of the song's other audio clips to take the voice from, whether
 * to move the take into that voice's range or by a set number of semitones, the voice changer's one-time set-up when it
 * isn't here yet, and that it is working. The design's warning shows each time, with no gate: what is made is the
 * person's responsibility (Andrew, 2026-11-29).
 */
export function StudioVoice({ open, clipName, songPath, take, sources, onClose, onDone }: {
  open: boolean;
  clipName: string;
  songPath: string;
  take: { file: string; start: number; seconds: number } | null;
  sources: VoiceSource[];
  onClose: () => void;
  onDone: (file: string, voice: VoiceSource) => void;
}) {
  const music = typeof window === 'undefined' ? undefined : window.mobius?.music;
  const [voiceId, setVoiceId] = useState(sources[0]?.id ?? '');
  const [matchPitch, setMatchPitch] = useState(true);
  const [shift, setShift] = useState(0);
  const [status, setStatus] = useState<DeviceSoundStatus | null>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setProblem(null);
    const fetch = () => void music?.voiceStatus?.().then((r) => { if (live && r && 'state' in r) setStatus(r); }, () => {});
    fetch();
    const stop = music?.onVoice?.((next) => { if (live) setStatus(next); });
    const tick = window.setInterval(() => { if (live && status?.state === 'downloading') fetch(); }, 1000);
    return () => { live = false; stop?.(); window.clearInterval(tick); };
  }, [open, music, status?.state]);

  const voice = sources.find((s) => s.id === voiceId) ?? sources[0];
  // Where the voice changer isn't published (or a stand-in is used), the engine answers for itself.
  const needsSetup = !!status?.available && status.state !== 'ready';
  const changeIt = async () => {
    if (!music?.changeVoice) { setProblem('Changing a voice needs the Mobius desktop app.'); return; }
    if (!take || !voice || !songPath) return;
    setProblem(null);
    setWorking(true);
    try {
      const got = await music.changeVoice(songPath, { take, voice: { file: voice.file, start: voice.start, seconds: voice.seconds }, shift: matchPitch ? 0 : shift, matchPitch, name: `${clipName} (${voice.short})` });
      if (!got.ok) { setProblem(got.message); return; }
      onDone(got.file, voice);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally { setWorking(false); }
  };
  const failed = status?.state === 'failed';

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !working) onClose(); }} title="Change voice"
      description={`“${clipName}” sung again in another voice, on a new track under it. The clip itself is muted. A voice on its own works best: separate the stems first.`}
      actions={<>
        <Button kind="quiet" disabled={working} onClick={onClose}>Cancel</Button>
        <Button kind="primary" disabled={working || needsSetup || !voice} onClick={() => void changeIt()}>Change voice</Button>
      </>}>
      {voice ? (
        <div className="studio-voice-fields">
          <Select label="Voice to sing in" value={voice.id} choices={sources.map((s) => ({ value: s.id, label: s.label }))} onChange={setVoiceId} disabled={working} />
          <Checkbox label="Move into that voice’s range" checked={matchPitch} onChange={setMatchPitch} disabled={working} />
          <NumberField label="Transpose" value={shift} onChange={setShift} min={-24} max={24} reset={0} unit="st" signed disabled={working || matchPitch} />
          <p className="studio-make-note">You’re making a voice from a recording. What you do with it is your responsibility.</p>
        </div>
      ) : (
        <p className="studio-make-note">Add a clip of the voice you want to the song first: a few seconds of it singing or speaking, on its own.</p>
      )}
      {needsSetup && status && (
        <div className="studio-make-device" data-testid="voice-device">
          {status.state === 'downloading' && <progress max={status.total || 1} value={status.done ?? 0} aria-label="Downloading the voice changer" />}
          <p className={failed ? 'field-error' : 'studio-make-note'} role={failed ? 'alert' : undefined} aria-live="polite">
            {status.state === 'downloading' ? `${gigabytes(status.done ?? 0)} of ${gigabytes(status.total ?? status.bytes)}`
              : failed ? (status.message ?? 'Setting up failed.')
              : `Voices are changed on this computer by SoulX-Singer: a one-time download. It needs ${status.needs}.`}
          </p>
          <div className="studio-make-row">
            {(status.state === 'absent' || failed) && (
              <Button onClick={() => { setProblem(null); void music?.voiceSetup?.().then((r) => { if (r && 'state' in r) setStatus(r); else if (r) setProblem(r.message); }, () => {}); }}>{failed ? 'Try again' : `Set up (${gigabytes(status.bytes)})`}</Button>
            )}
            {status.state === 'downloading' && <Button kind="quiet" onClick={() => void music?.voiceCancel?.()}>Stop</Button>}
          </div>
        </div>
      )}
      {working && (
        <div className="studio-stems-progress">
          <progress aria-label="Changing the voice" />
          <p className="studio-make-note" aria-live="polite">Changing the voice… A minute of singing takes a few minutes.</p>
        </div>
      )}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </Dialog>
  );
}
