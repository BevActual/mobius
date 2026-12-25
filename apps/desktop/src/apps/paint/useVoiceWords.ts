import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isNotesFailure } from '@mobius/shared';
import { hearPhrases } from '../video/film-words';
import { loudStretches, reworded, type Said } from './paint-mouths';
import { saidOf, type PaintSound } from './paint-sound';
import { CannotListen, listensAway } from '../video/video-words';
import type { PaintState } from './usePaint';

export interface VoiceWords {
  /** How far along, from 0 to 1, while it listens. */
  working: number | null;
  /** How it went, until the next time. `settings`: the way on is in Settings. */
  told: { text: string; settings?: boolean } | null;
  /** Who the sound is sent to, when the chosen listener is not on this computer. */
  away: string | null;
  /** Writes down what is said in sound `id`. Whether there are words now. */
  listen(id: string): Promise<boolean>;
  /** The words of sound `id` as a person typed them. */
  type(id: string, text: string): Promise<boolean>;
  stop(): void;
}

const kept = (said: readonly Said[]): NonNullable<PaintSound['said']> => said.map((s) => [s.from, s.to, s.text]);

/**
 * What is said in a voice under Paint's animation, heard by the listener chosen in Settings or typed. It lives with the
 * editor rather than in the Mouths panel, so hiding the panel does not stop it; opening another picture does.
 */
export function useVoiceWords(paint: PaintState): VoiceWords {
  const [working, setWorking] = useState<number | null>(null);
  const [told, setTold] = useState<VoiceWords['told']>(null);
  const [away, setAway] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  const now = useRef(paint);
  now.current = paint;
  const picture = paint.open?.name ?? null;

  useEffect(() => {
    const preferences = window.mobius?.preferences;
    if (!preferences) return;
    const read = (p: { listenWith: string; listenFallback: string }) => setAway(listensAway(p.listenWith, p.listenFallback));
    void preferences.get().then(read);
    return preferences.onChange(read);
  }, []);
  useEffect(() => {
    setTold(null);
    return () => running.current?.abort();
  }, [picture]);

  const listen = useCallback(async (id: string) => {
    const api = window.mobius?.paint, at = now.current, heard = at.heardSounds.get(id)?.heard;
    if (!api || !at.open || !heard || running.current) return false;
    const { name } = at.open;
    const mine = new AbortController();
    running.current = mine;
    setTold(null);
    setWorking(0);
    try {
      if (!api.spoken || !api.writeDown) throw new CannotListen('This version of Mobius cannot write down what is said.', false);
      // The sound is listened to in the picture's file, so it has to be there.
      await at.save();
      mine.signal.throwIfAborted();
      let said: Said[] = [];
      await hearPhrases(api, name, [{ clip: id, from: 0, to: heard.seconds }], (_part, phrases) => { said = [...phrases]; }, setWorking, mine.signal);
      if (now.current.open?.name !== name) return false;
      if (said.length) now.current.setSaid(id, kept(said));
      else setTold({ text: 'Nobody was heard speaking in it. Type what is said above.' });
      return said.length > 0;
    } catch (e) {
      if (!mine.signal.aborted) setTold({ text: e instanceof Error ? e.message : String(e), settings: e instanceof CannotListen && e.setup });
      return false;
    } finally {
      running.current = null;
      setWorking(null);
    }
  }, []);

  const type = useCallback(async (id: string, text: string) => {
    const api = window.mobius?.paint, at = now.current, sound = at.open?.sounds?.find((s) => s.id === id), heard = at.heardSounds.get(id)?.heard;
    if (!at.open || !sound || !heard) return false;
    const { name } = at.open;
    setTold(null);
    const was = saidOf(sound);
    let stretches: [number, number][] = [];
    if (text.trim() && !was.length) {
      // Where someone speaks is found on this computer, whoever listens.
      if (api?.spoken) {
        await at.save();
        const got = await api.spoken(name, id, 0, heard.seconds).catch(() => null);
        if (got && !isNotesFailure(got)) stretches = got.stretches;
      }
      if (!stretches.length) stretches = loudStretches(heard);
      if (!stretches.length) stretches = [[0, heard.seconds]];
      void api?.doneListening?.();
      if (now.current.open?.name !== name) return false;
    }
    const said = reworded(was, text, stretches);
    now.current.setSaid(id, said.length ? kept(said) : null);
    return said.length > 0;
  }, []);
  const stop = useCallback(() => running.current?.abort(), []);
  return useMemo(() => ({ working, told, away, listen, type, stop }), [working, told, away, listen, type, stop]);
}
