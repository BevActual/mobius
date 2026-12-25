import { useEffect, useRef, useState } from 'react';
import type { Cut } from '../../common/media/cut-format';
import { MOST_SHOTS, pausesOf, takeOut, talking, withRoom, type Piece } from './film-cuts';

export interface PauseCutter {
  /** How far along, from 0 to 1, while it listens. */
  working: number | null;
  /** How it went, until the film changes again. `cut`: the film it made, for taking it back. */
  said: { text: string; cut?: Cut } | null;
  start(only: string | null): void;
  stop(): void;
  forget(): void;
}

const seconds = (n: number) => (n < 60 ? `${n.toFixed(1)} seconds` : `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, '0')}`);

/**
 * Video's Cut the pauses: hears where nobody speaks, on this computer, and hands back the film closed up. `live` is the
 * film as it is now: a shot trimmed or removed while it listened is left as it is.
 */
export function usePauseCutter(project: string | null, live: { readonly current: { cut: Cut } }, onCut: (cut: Cut, pieces: Piece[]) => void): PauseCutter {
  const [working, setWorking] = useState<number | null>(null);
  const [said, setSaid] = useState<PauseCutter['said']>(null);
  const running = useRef<AbortController | null>(null);
  const done = useRef(onCut);
  done.current = onCut;
  useEffect(() => {
    setSaid(null);
    return () => running.current?.abort();
  }, [project]);

  const start = async (only: string | null) => {
    const video = window.mobius?.video;
    if (!video || !project || running.current) return;
    const shots = talking(live.current.cut, only);
    if (!shots.length) { setSaid({ text: only ? 'The chosen shot plays without its sound.' : 'No shot in this film plays with its sound on.' }); return; }
    const mine = new AbortController();
    running.current = mine;
    setSaid(null);
    setWorking(0);
    try {
      const found = await pausesOf(video, project, shots, setWorking, mine.signal);
      const now = live.current.cut;
      const same = new Map([...found].filter(([id]) => { const a = shots.find((s) => s.id === id)!, b = now.shots.find((s) => s.id === id); return b && a.clip === b.clip && a.in === b.in && a.out === b.out; }));
      const most = withRoom(now, same);
      const got = takeOut(now, most);
      const count = [...most.values()].reduce((n, spans) => n + spans.length, 0);
      if (count === 0 || got.gone <= 0) { setSaid({ text: same.size ? `A film holds ${MOST_SHOTS} shots, and this one is full.` : 'No pauses to cut.' }); return; }
      done.current(got.cut, got.pieces);
      setSaid({ text: `Cut ${count === 1 ? '1 pause' : `${count} pauses`}: ${seconds(got.gone)} shorter.`, cut: got.cut });
    } catch (e) {
      if (!mine.signal.aborted) setSaid({ text: e instanceof Error ? e.message : String(e) });
    } finally {
      running.current = null;
      setWorking(null);
    }
  };
  return { working, said, start: (only) => void start(only), stop: () => running.current?.abort(), forget: () => setSaid(null) };
}
