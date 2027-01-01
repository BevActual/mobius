import { useEffect, useRef, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import type { Cut } from '../../common/media/cut-format';
import { filmLines, hearPhrases, readWords, toHear, withHeard, writeWords, type ClipWords } from './film-words';
import { CannotListen } from './video-words';

export interface FilmWords {
  words: ClipWords;
  /** How far along, from 0 to 1, while it listens. */
  working: number | null;
  /** Why it stopped, or that nobody speaks, until the next time. `settings`: the way on is in Settings. */
  said: { text: string; settings?: boolean } | null;
  listen(): void;
  stop(): void;
}

/**
 * What is said in the open project's clips: read from its `words.json`, listened to when asked, and kept there, so a
 * clip is listened to once. It lives with the editor, so another panel in front does not stop it; another project does.
 */
export function useFilmWords(project: string | null, live: { readonly current: { cut: Cut } }): FilmWords {
  const [words, setWords] = useState<ClipWords>({});
  const [working, setWorking] = useState<number | null>(null);
  const [said, setSaid] = useState<FilmWords['said']>(null);
  const running = useRef<AbortController | null>(null);
  const here = useRef(project);
  here.current = project;
  const known = useRef<ClipWords>({});
  const keep = (next: ClipWords) => { known.current = next; setWords(next); };

  useEffect(() => {
    keep({});
    setSaid(null);
    let current = true;
    if (project) void window.mobius?.video?.readWords?.(project).then((got) => { if (current && !isNotesFailure(got)) keep(readWords(got.text)); }).catch(() => undefined);
    return () => { current = false; running.current?.abort(); };
  }, [project]);

  const listen = async () => {
    const video = window.mobius?.video;
    if (!video || !project || running.current) return;
    const mine = new AbortController();
    running.current = mine;
    setSaid(null);
    setWorking(0);
    try {
      // This project's words, whatever is open by the time each part is written down.
      const kept = await video.readWords?.(project);
      let all = kept && !isNotesFailure(kept) ? readWords(kept.text) : known.current;
      await hearPhrases(video, project, toHear(live.current.cut, all), (part, phrases) => {
        all = withHeard(all, part, phrases);
        void video.saveWords?.(project, writeWords(all)).catch(() => undefined);
        if (here.current === project) keep(all);
      }, setWorking, mine.signal);
      if (!filmLines(live.current.cut, known.current).length) setSaid({ text: 'Nobody was heard speaking in this film.' });
    } catch (e) {
      if (!mine.signal.aborted) setSaid({ text: e instanceof Error ? e.message : String(e), settings: e instanceof CannotListen && e.setup });
    } finally {
      running.current = null;
      setWorking(null);
    }
  };
  return { words, working, said, listen: () => void listen(), stop: () => running.current?.abort() };
}
