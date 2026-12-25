import { useEffect, useState } from 'react';
import type { DeviceSoundStatus } from '@mobius/shared';
import { Button } from '../../ui';
import { Dialog } from '../../ui/Dialog';
import { Checkbox } from '../../ui/Switch';
import { STEM_NAMES, type MadeStem, type Stem } from './studio-stems';

const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;

/**
 * Separate Stems to New Audio Tracks (Live 12 manual, 22.2): which stems to put on new tracks (all four at first),
 * the stem splitter's one-time set-up when it isn't here yet, and how far a split has got. Stems run on this computer's
 * processor; a song of a few minutes takes a few minutes. Stems not chosen are still kept in the Stems folder, as
 * Live keeps them.
 */
export function StudioStems({ open, clipName, songPath, ask, onClose, onDone }: {
  open: boolean;
  clipName: string;
  songPath: string;
  ask: { file: string; start: number; seconds: number; name: string } | null;
  onClose: () => void;
  onDone: (stems: MadeStem[]) => void;
}) {
  const music = typeof window === 'undefined' ? undefined : window.mobius?.music;
  const [chosen, setChosen] = useState<Set<Stem>>(() => new Set(STEM_NAMES.map((s) => s.stem)));
  const [status, setStatus] = useState<DeviceSoundStatus | null>(null);
  const [splitting, setSplitting] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setProblem(null);
    const fetch = () => void music?.stemsStatus?.().then((r) => { if (live && r && 'state' in r) setStatus(r); }, () => {});
    fetch();
    const stop = music?.onStems?.((next) => { if (live) setStatus(next); });
    const tick = window.setInterval(() => { if (live && status?.state === 'downloading') fetch(); }, 1000);
    const progress = music?.onStemsProgress?.(({ done }) => { if (live) setSplitting((now) => (now === null ? now : done)); });
    return () => { live = false; stop?.(); progress?.(); window.clearInterval(tick); };
  }, [open, music, status?.state]);

  // Where the splitter isn't published (or a stand-in is used), the engine answers for itself.
  const needsSetup = !!status?.available && status.state !== 'ready';
  const separate = async () => {
    if (!music?.separateStems) { setProblem('Separating stems needs the Mobius desktop app.'); return; }
    if (!ask || !songPath) return;
    setProblem(null);
    setSplitting(0);
    try {
      const got = await music.separateStems(songPath, ask);
      if (!got.ok) { setProblem(got.message); return; }
      onDone(got.stems.filter((s) => chosen.has(s.stem)));
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
    } finally { setSplitting(null); }
  };
  const failed = status?.state === 'failed';

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && splitting === null) onClose(); }} title="Separate stems to new audio tracks"
      description={`“${clipName}” split into the stems chosen, each on a new audio track in a group. The clip itself is muted.`}
      actions={<>
        <Button kind="quiet" disabled={splitting !== null} onClick={onClose}>Cancel</Button>
        <Button kind="primary" disabled={splitting !== null || needsSetup || chosen.size === 0} onClick={() => void separate()}>Separate</Button>
      </>}>
      <div className="studio-stems-choice" role="group" aria-label="Stems">
        {STEM_NAMES.map(({ stem, name }) => (
          <Checkbox key={stem} label={name} checked={chosen.has(stem)} disabled={splitting !== null}
            onChange={(on) => setChosen((was) => { const next = new Set(was); if (on) next.add(stem); else next.delete(stem); return next; })} />
        ))}
      </div>
      {needsSetup && status && (
        <div className="studio-make-device" data-testid="stems-device">
          {status.state === 'downloading' && <progress max={status.total || 1} value={status.done ?? 0} aria-label="Downloading the stem splitter" />}
          <p className={failed ? 'field-error' : 'studio-make-note'} role={failed ? 'alert' : undefined} aria-live="polite">
            {status.state === 'downloading' ? `${megabytes(status.done ?? 0)} of ${megabytes(status.total ?? status.bytes)}`
              : failed ? (status.message ?? 'Setting up failed.')
              : 'Stems are separated on this computer by Demucs: a one-time download, and it runs on the processor.'}
          </p>
          <div className="studio-make-row">
            {(status.state === 'absent' || failed) && (
              <Button onClick={() => { setProblem(null); void music?.stemsSetup?.().then((r) => { if (r && 'state' in r) setStatus(r); else if (r) setProblem(r.message); }, () => {}); }}>{failed ? 'Try again' : `Set up (${megabytes(status.bytes)})`}</Button>
            )}
            {status.state === 'downloading' && <Button kind="quiet" onClick={() => void music?.stemsCancel?.()}>Stop</Button>}
          </div>
        </div>
      )}
      {splitting !== null && (
        <div className="studio-stems-progress">
          <progress max={1} value={splitting} aria-label="Separating stems" />
          <p className="studio-make-note" aria-live="polite">{splitting > 0 ? `Separating… ${Math.round(splitting * 100)}%` : 'Separating…'}</p>
        </div>
      )}
      {problem && <p className="field-error" role="alert">{problem}</p>}
    </Dialog>
  );
}
