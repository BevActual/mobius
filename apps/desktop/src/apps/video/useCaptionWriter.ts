import { useEffect, useRef, useState } from 'react';
import type { Caption, Cut } from '../../common/media/cut-format';
import { CannotListen, captionsFrom, listensAway, listenTo, partsHeard } from './video-words';

export interface CaptionWriter {
  /** How far along, from 0 to 1, while it listens. */
  working: number | null;
  /** How it went, until the next time. `settings`: the way on is in Settings. */
  said: { text: string; settings?: boolean } | null;
  /** Where the sound is sent, when the chosen listener is not on this computer. */
  away: string | null;
  write(): void;
  stop(): void;
}

/**
 * Video's Write captions. It lives with the editor rather than in the panel, so choosing a shot meanwhile does not stop
 * it; opening another project does. `live` is the cut as it is now: shots moved while it listened are placed as moved.
 */
export function useCaptionWriter(project: string | null, live: { readonly current: { cut: Cut } }, onWritten: (captions: Caption[]) => void): CaptionWriter {
  const [working, setWorking] = useState<number | null>(null);
  const [said, setSaid] = useState<CaptionWriter['said']>(null);
  const [away, setAway] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  const written = useRef(onWritten);
  written.current = onWritten;

  useEffect(() => {
    const preferences = window.mobius?.preferences;
    if (!preferences) return;
    const read = (p: { listenWith: string; listenFallback: string }) => setAway(listensAway(p.listenWith, p.listenFallback));
    void preferences.get().then(read);
    return preferences.onChange(read);
  }, []);
  useEffect(() => {
    setSaid(null);
    return () => running.current?.abort();
  }, [project]);

  const write = async () => {
    const video = window.mobius?.video;
    if (!video || !project || running.current) return;
    const parts = partsHeard(live.current.cut);
    if (!parts.length) { setSaid({ text: 'Nothing in this film plays with its sound on.' }); return; }
    const mine = new AbortController();
    running.current = mine;
    setSaid(null);
    setWorking(0);
    try {
      const words = await listenTo(video, project, parts, setWorking, mine.signal);
      const captions = captionsFrom(live.current.cut, words);
      if (captions.length) written.current(captions);
      setSaid({ text: captions.length ? `Wrote ${captions.length === 1 ? '1 caption' : `${captions.length} captions`}. Undo takes ${captions.length === 1 ? 'it' : 'them'} back.` : 'Nobody was heard speaking in this film.' });
    } catch (e) {
      if (!mine.signal.aborted) setSaid({ text: e instanceof Error ? e.message : String(e), settings: e instanceof CannotListen && e.setup });
    } finally {
      running.current = null;
      setWorking(null);
    }
  };
  return { working, said, away, write: () => void write(), stop: () => running.current?.abort() };
}
