import type { SpeakTune } from '@mobius/shared';

/** One voice made from a description, to be heard before it is kept. */
export type Take = { voice: string; tune: SpeakTune; sample: string; kept?: string };
/** The takes of the last description. `making` is the one on its way, counted from 1, or 0. */
export type Takes = { asked: string; takes: readonly Take[]; making: number; stopping: boolean; problem: string | null };
type Voice = Pick<NonNullable<typeof window.mobius.voice>, 'make' | 'forget'>;

export const TAKES = 3;
const NONE: Takes = { asked: '', takes: [], making: 0, stopping: false, problem: null };

/** Makes voices one after another, each shown as soon as it can be heard. It outlives the page, so leaving Settings
 * while they are being made loses nothing. */
export function takesMaker(voice: () => Voice | undefined) {
  let now = NONE;
  const listeners = new Set<() => void>();
  const set = (change: Partial<Takes>) => { now = { ...now, ...change }; listeners.forEach((l) => l()); };
  return {
    get: () => now,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    /** Starts over with a new description. Takes nobody kept are removed from the computer. */
    async make(asked: string) {
      if (now.making) return;
      for (const t of now.takes) if (!t.kept) void voice()?.forget?.(t.voice).catch(() => undefined);
      set({ ...NONE, asked, making: 1 });
      for (let n = 1; n <= TAKES && !now.stopping; n++) {
        set({ making: n });
        const r = await voice()?.make?.(asked).catch(() => null);
        if (!r?.ok) { set({ problem: r?.error ?? 'Mobius could not make that voice.' }); break; }
        set({ takes: [...now.takes, { voice: r.voice, tune: r.speakTune, sample: r.sample }] });
      }
      set({ making: 0, stopping: false });
    },
    /** No more after the one on its way. */
    stop() { if (now.making) set({ stopping: true }); },
    /** Marks a take as kept under this name, and makes no more. */
    kept(take: string, name: string) { set({ takes: now.takes.map((t) => (t.voice === take ? { ...t, kept: name } : t)), stopping: now.making > 0 }); },
  };
}

export const voiceTakes = takesMaker(() => window.mobius.voice);
