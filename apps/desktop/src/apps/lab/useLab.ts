import { useCallback, useEffect, useRef, useState } from 'react';
import type { LabAnswer, LabModel, LabQuestion } from '@mobius/shared';

const MISSING = { ok: false as const, message: 'Lab is not available.' };

/** The model on this computer: there, on its way, or not fetched yet. */
export function useLabModel() {
  const [model, setModel] = useState<LabModel | null>(null);
  const look = useCallback(() => void window.mobius.lab?.model().then(setModel), []);
  useEffect(() => { look(); return window.mobius.lab?.onModel(look); }, [look]);
  return { model, get: () => void window.mobius.lab?.getModel().then(look), stop: () => void window.mobius.lab?.stopGetting().then(look), remove: async () => { const r = await window.mobius.lab?.removeModel(); look(); return r ?? MISSING; } };
}

/**
 * The model's answer to a question that changes while it is being answered: one question at a time, and after each the
 * newest, so a slider that is dragged never leaves a line of old questions behind it. The last answer stays until the next.
 */
export function useAnswer<K extends LabQuestion['ask']>(question: Extract<LabQuestion, { ask: K }> | null): { answer: LabAnswer<K> | null; of: string | null; problem: string | null; busy: boolean } {
  const key = question ? JSON.stringify(question) : null;
  const [got, setGot] = useState<{ answer: LabAnswer<K> | null; of: string | null; problem: string | null }>({ answer: null, of: null, problem: null });
  const want = useRef(key), busy = useRef(false), gone = useRef(false);
  want.current = key;
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  useEffect(() => {
    if (!key || busy.current) return;
    busy.current = true;
    void (async () => {
      let asked: string | null = null;
      while (want.current && want.current !== asked && !gone.current) {
        asked = want.current;
        const r = (await window.mobius.lab?.ask(JSON.parse(asked) as LabQuestion).catch(() => MISSING)) ?? MISSING;
        if (gone.current) break;
        const of = asked;
        setGot((was) => (r.ok ? { answer: r as unknown as LabAnswer<K>, of, problem: null } : { answer: was.answer, of, problem: r.message }));
      }
      busy.current = false;
    })();
  }, [key]);
  return { ...got, busy: key !== null && got.of !== key };
}
