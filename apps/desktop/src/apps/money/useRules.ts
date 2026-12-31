/** What the engine knows of rules: what fits one now, a test of one, and those the person started. */
import { useCallback, useEffect, useState } from 'react';
import type { MoneyMatches, MoneyRule, MoneyRun, MoneyTested, MoneyWorking, NotesFailure } from '@mobius/shared';

const AGAIN_MS = 700, RUNS_MS = 60_000;

export interface Worked<T> { value: T | null; /** How far along it is while it is worked out, 0 to 1. */ part: number | null; doing: string; problem: string | null; again: () => void }

/** An answer that may take minutes: asked for again until it is there. A null key asks nothing. */
function useWorked<T extends object>(key: string | null, ask: () => Promise<T | MoneyWorking | NotesFailure> | undefined): Worked<T> {
  const [said, setSaid] = useState<{ key: string; value: T | null; part: number | null; doing: string; problem: string | null } | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (key === null) return undefined;
    let live = true, timer = 0;
    const put = (s: { value?: T; part?: number; doing?: string; problem?: string }) => { if (live) setSaid({ key, value: s.value ?? null, part: s.part ?? null, doing: s.doing ?? '', problem: s.problem ?? null }); };
    const look = () => {
      Promise.resolve(ask()).then((r) => {
        if (!live) return;
        if (!r) put({ problem: 'Rules are not available here.' });
        else if ('working' in r) { put({ part: r.working, doing: r.doing }); timer = window.setTimeout(look, AGAIN_MS); }
        else if ('message' in r) put({ problem: r.message });
        else put({ value: r });
      }, () => put({ problem: 'That could not be worked out.' }));
    };
    put({ part: 0 });
    look();
    return () => { live = false; clearTimeout(timer); };
    // `ask` is what the key stands for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, turn]);
  const again = useCallback(() => setTurn((n) => n + 1), []);
  return said && said.key === key ? { value: said.value, part: said.part, doing: said.doing, problem: said.problem, again } : { value: null, part: key === null ? null : 0, doing: '', problem: null, again };
}
export const useMatches = (rule: MoneyRule | null) => useWorked<MoneyMatches>(rule && JSON.stringify(rule), () => window.mobius.money?.ruleMatches?.(rule!));
export const useTest = (id: string, rule: MoneyRule | null) => useWorked<MoneyTested>(rule && `${id} ${JSON.stringify(rule)}`, () => window.mobius.money?.ruleTest?.(id, rule!));

/** The rules started from a book, kept up with. */
export function useRuns(book: string): { runs: readonly MoneyRun[]; again: () => void } {
  const [runs, setRuns] = useState<readonly MoneyRun[]>([]);
  const again = useCallback(() => { void Promise.resolve(window.mobius.money?.rulesRunning?.(book)).then((r) => { if (Array.isArray(r)) setRuns(r); }, () => undefined); }, [book]);
  useEffect(() => {
    again();
    const off = window.mobius.money?.onRules?.(again), t = setInterval(again, RUNS_MS);
    return () => { off?.(); clearInterval(t); };
  }, [again]);
  return { runs, again };
}
