import { useEffect, useState } from 'react';
import type { HelpersState } from '@mobius/shared';
import { copyNames } from '../../apps/lab/test-format';

/** The small helpers as they stand (docs/design/small-helpers.md): null until known, and where there are none. */
export function useHelpers(): HelpersState | null {
  const [state, setState] = useState<HelpersState | null>(null);
  useEffect(() => {
    const api = window.mobius.helpers;
    if (!api) return undefined;
    let live = true, asked = 0;
    const load = () => { const mine = ++asked; void api.state().then((s) => { if (live && mine === asked) setState(s); }, () => {}); };
    load();
    const off = [api.onChange(load), window.mobius.preferences.onChange(load)];
    return () => { live = false; for (const stop of off) stop(); };
  }, []);
  return state;
}

export interface SortingModel { /** '' where none is chosen yet. */ name: string; here: boolean }

/** The model that reads the emails the small sorter is unsure of: the one chosen for sorting mail, or the chat's. */
export function useSortingModel(chosen: string): SortingModel | null {
  const [model, setModel] = useState<SortingModel | null>(null);
  useEffect(() => {
    const id = chosen.replace(/^local\|/, '');
    const local = (of: string) => copyNames([of]).get(of)?.name ?? of;
    if (id) { setModel({ name: local(id), here: true }); return undefined; }
    let live = true;
    const load = () => void window.mobius.agent.getSettings().then((s) => { if (live) setModel({ name: s.chatHere ? local(s.model) : s.model, here: s.chatHere === true }); }, () => {});
    load();
    const off = window.mobius.agent.onSettings?.(load);
    return () => { live = false; off?.(); };
  }, [chosen]);
  return model;
}
