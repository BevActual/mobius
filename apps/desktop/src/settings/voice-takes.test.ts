import { describe, expect, it } from 'vitest';
import { takesMaker, type Take } from './voice-takes';

const fake = (fail = 0) => {
  const forgot: string[] = [];
  let n = 0;
  let hold: Promise<void> | null = null;
  const voice = {
    make: async () => {
      await hold;
      n++;
      return n === fail ? { ok: false as const, error: 'Out of memory.' } : { ok: true as const, voice: `nano:mine-${n}`, speakTune: {}, sample: `data:${n}` };
    },
    forget: async (gone: string) => { forgot.push(gone); return { ok: true as const }; },
  };
  return { maker: takesMaker(() => voice), forgot, wait: () => { let go = () => {}; hold = new Promise((r) => { go = r; }); return () => { hold = null; go(); }; } };
};
const names = (takes: readonly Take[]) => takes.map((t) => t.voice);

describe('takes of a new voice', () => {
  it('makes three, and a new description forgets only those nobody kept', async () => {
    const { maker, forgot } = fake();
    await maker.make('a villain');
    expect(names(maker.get().takes)).toEqual(['nano:mine-1', 'nano:mine-2', 'nano:mine-3']);
    expect(maker.get()).toMatchObject({ making: 0, problem: null });
    maker.kept('nano:mine-2', 'Villain');
    await maker.make('a wizard');
    expect(forgot).toEqual(['nano:mine-1', 'nano:mine-3']);
    expect(maker.get().takes).toHaveLength(3);
  });

  it('keeps what was made when a later one fails', async () => {
    const { maker } = fake(2);
    await maker.make('a villain');
    expect(names(maker.get().takes)).toEqual(['nano:mine-1']);
    expect(maker.get()).toMatchObject({ making: 0, problem: 'Out of memory.' });
  });

  it('stops after the one on its way, and keeping one stops too', async () => {
    const { maker, wait } = fake();
    const go = wait();
    const done = maker.make('a villain');
    maker.stop();
    void maker.make('another while busy');
    go();
    await done;
    expect(maker.get()).toMatchObject({ asked: 'a villain', making: 0, stopping: false });
    expect(maker.get().takes).toHaveLength(1);
  });
});
