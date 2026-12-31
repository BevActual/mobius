import { useEffect, useRef, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { VideoDialog } from '../../common/media/VideoDialog';
import { addOverlay, addSound, cutLength, parseCut, writeCut } from '../../common/media/cut-format';
import { paintClip } from '../../common/media/paint-link';
import { Button, Dialog, Segmented } from '../../ui';
import { cutWithClip, filmSize, recordDrawn } from '../video/motion/motion-render';
import { drawPicture } from '../../common/media/clip-picture';
import { toBase64 } from '../../common/media/video-export';

/** Where Paint sends an animation: how far the film is in Video, and showing it once it is there. */
export interface ToVideo { at: (project: string) => number; sent: (project: string, show: boolean) => void }

/**
 * Send to Video: the animation goes over a project's shots, see-through and still the one in Paint, or is recorded as
 * a film of its own at the end of the cut.
 */
export function PaintToVideo({ name, fps, seconds, sound, onSave, to, onSay, onClose }: { name: string; fps: number; seconds: number; /** Whether something is heard under it. */ sound: boolean; /** Keeps the picture, so the film has it as it is now. */ onSave: () => Promise<boolean>; to: ToVideo; onSay: (message: string) => void; onClose: () => void }) {
  const [how, setHow] = useState<'over' | 'film'>('over');
  const [done, setDone] = useState<number | null>(null);
  const [error, setError] = useState('');
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const send = async (project: string) => {
    const video = window.mobius.video;
    if (!video) return;
    const halt = stop.current = new AbortController();
    setError('');
    try {
      if (!await onSave()) throw new Error('The picture could not be saved, so it was not sent.');
      if (how === 'over') {
        const got = await video.readCut(project);
        if (isNotesFailure(got)) throw new Error(got.message);
        const cut = parseCut(got.text);
        if (!cut.shots.length) throw new Error(`${project} has no shots to go over yet. Send it as a film, or add a shot in Video first.`);
        const put = addOverlay(cut, paintClip(name), to.at(project), seconds, 'full', { shadow: true, volume: sound ? 1 : 0 });
        if (!put) throw new Error(`${project} has as many clips over its shots as it can hold.`);
        const saved = await video.saveCut(project, writeCut(put.cut), got.modified);
        if (isNotesFailure(saved)) throw new Error(saved.message);
        to.sent(project, true);
        onClose();
        return;
      }
      setDone(0);
      const { paintPicture } = await import('./paint-clip');
      const pic = await paintPicture(name, true);
      const overlay = { id: 'v1', clip: paintClip(name), at: 0, in: 0, out: seconds, place: 'full' as const, volume: 0 };
      // A film has no see-through: where nothing is painted it is white, as Paint's paper is.
      const film = await recordDrawn({ ...filmSize(pic.width, pic.height), fps, seconds, frames: Math.max(1, Math.round(seconds * fps)), draw: (g, t) => {
        const { width, height } = g.canvas;
        g.fillStyle = '#fff'; g.fillRect(0, 0, width, height);
        drawPicture(g, { pic, at: t, overlay }, width, height);
      } }, setDone, halt.signal);
      const added = await video.addClip(project, `${name}.${film.ext}`, await toBase64(film.blob));
      if (isNotesFailure(added)) throw new Error(added.message);
      const cut = await video.readCut(project);
      if (isNotesFailure(cut)) throw new Error(cut.message);
      // Its sounds go in the sounds lane under it, where they can still be moved and made softer.
      let next = parseCut(cutWithClip(cut.text, added.clip, seconds));
      const start = cutLength(next) - seconds;
      for (const s of pic.sounds) {
        const read = await window.mobius.paint?.soundData?.(name, s.id);
        const long = Math.min(s.seconds - s.from, seconds - s.at);
        if (!read || isNotesFailure(read) || long <= 0.05) continue;
        const kept = await video.addClip(project, `${name} ${s.file}`, read.data);
        const put = isNotesFailure(kept) ? null : addSound(next, kept.clip, start + s.at, long);
        if (put) next = { ...put.cut, sounds: put.cut.sounds!.map((a) => (a.id === put.id ? { ...a, in: s.from, out: s.from + long, volume: s.volume } : a)) };
      }
      const saved = await video.saveCut(project, writeCut(next), cut.modified);
      if (isNotesFailure(saved)) throw new Error(saved.message);
      to.sent(project, false);
      onSay(`Added to the end of ${project}'s cut in Video, as ${added.clip}.`);
      onClose();
    } catch (e) {
      setDone(null);
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : 'The animation could not go to Video.');
    }
  };
  if (done !== null) {
    return (
      <Dialog open onOpenChange={(o) => { if (!o) stop.current?.abort(); }} title="Send to Video" description={`${name} is being recorded as a film.`} actions={<Button onClick={() => stop.current?.abort()}>Stop</Button>}>
        <p role="status">{`${Math.round(done * 100)}%`}</p>
      </Dialog>
    );
  }
  return (
    <VideoDialog open onOpenChange={(o) => { if (!o) onClose(); }} seconds={seconds} onSend={(project) => void send(project)} action={how === 'over' ? 'Put over the shots' : 'Record and add'}
      description={how === 'over' ? 'The drawings go over the film, see-through where nothing is painted. Change one here and it changes in the film.' : `The whole picture is recorded as a film (it takes about ${Math.max(1, Math.ceil(seconds))} seconds) and added to the end of the project's cut.`}>
      <Segmented<'over' | 'film'> label="How it goes to Video" wide value={how} onChange={setHow} choices={[{ value: 'over', label: 'Over the shots' }, { value: 'film', label: 'As a film' }]} />
      {error && <p className="tasks-message" role="alert">{error}</p>}
    </VideoDialog>
  );
}
