import { useEffect, useState } from 'react';
import { isNotesFailure, type CallWaiting } from '@mobius/shared';

/** The calls Mobius answered that wait for the person, oldest first, read again whenever Messages changes. */
export function useCallsWaiting(): readonly CallWaiting[] {
  const [calls, setCalls] = useState<readonly CallWaiting[]>([]);
  useEffect(() => {
    const api = window.mobius.messages;
    if (!api?.callsWaiting) return undefined;
    let live = true;
    const load = () => void api.callsWaiting!().then((got) => { if (live && !isNotesFailure(got)) setCalls(got); }).catch(() => undefined);
    load();
    const off = api.onChanged(load);
    return () => { live = false; off(); };
  }, []);
  return calls;
}
