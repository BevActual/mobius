import type { MyVoice } from '@mobius/shared';

/** A name for a voice from what it was asked for as, or its recording's file. */
export const shortName = (called: string): string => called.slice(0, 36).replace(/\p{Cc}/gu, ' ').trim() || 'My voice';

/** That name, or with a number after it when a kept voice has it already. */
export function freeName(kept: readonly MyVoice[], name: string): string {
  let free = name;
  for (let n = 2; kept.some((m) => m.name === free); n++) free = `${name} ${n}`;
  return free;
}

/** Keeps a voice under a free name among the person's own, without making it the one Mobius speaks in. Null when it could not be saved. */
export async function addVoice(called: string, voice: Omit<MyVoice, 'name' | 'speed'>): Promise<MyVoice | null> {
  const store = window.mobius?.preferences;
  const now = (await store?.get().catch(() => null))?.myVoices;
  if (!store || !now) return null;
  const kept: MyVoice = { name: freeName(now, shortName(called)), speed: 1, ...voice };
  const saved = await store.set({ myVoices: [...now.slice(-99), kept] }).catch(() => null);
  return saved ? kept : null;
}
