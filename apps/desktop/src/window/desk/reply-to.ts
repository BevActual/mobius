import { useEffect, useMemo, useState } from 'react';
import { isNotesFailure, type MailMessage } from '@mobius/shared';
import type { Ready } from '../../apps/home/foresight';

/** Who Mail answers: whoever wrote the message, or for one of the person's own, whom it went to. */
export const answersTo = (m: MailMessage): string => (m.box === 'sent' ? m.to[0]?.email : m.from.email) ?? '';

/** The address a reply that is ready goes to: its own, or the one of the message it answers. '' until it is known. */
export function useReplyTo(ready: readonly Ready[], mail: { messages: readonly MailMessage[] }): (r: Ready) => string {
  const [found, setFound] = useState<ReadonlyMap<string, string>>(new Map());
  const missing = useMemo(() => ready.flatMap(({ work }) => (work.type === 'mail' && !work.to.trim() && work.replyTo ? [work.replyTo] : [])).sort().join('\n'), [ready]);
  useEffect(() => {
    if (!missing) return undefined;
    let gone = false;
    void window.mobius.mail?.list('all', 'all', '').then((all) => {
      if (gone || isNotesFailure(all)) return;
      const ids = new Set(missing.split('\n'));
      setFound(new Map(all.filter((m) => ids.has(m.id)).map((m) => [m.id, answersTo(m)])));
    });
    return () => { gone = true; };
  }, [missing, mail.messages]);
  return ({ work }) => (work.type !== 'mail' ? '' : work.to.trim() || (work.replyTo && found.get(work.replyTo)) || '');
}
