import { useEffect, useRef, type ReactNode } from 'react';
import type { MailMessage } from '@mobius/shared';
import { Button } from '../../ui';
import { LongRows } from '../../common/library/LongRows';
import type { OlderMail } from './useOlder';

/** About how tall a row of the list is, with the space between rows. */
export const ROW_HEIGHT = 78;

/** The end of what is shown: said once each time it comes into view. */
function AtEnd({ onSeen }: { onSeen: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  const seen = useRef(onSeen);
  seen.current = onSeen;
  useEffect(() => {
    if (!el.current || typeof IntersectionObserver === 'undefined') return undefined;
    const look = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) seen.current(); });
    look.observe(el.current);
    return () => look.disconnect();
  }, []);
  return <div ref={el} className="mail-older-end" aria-hidden="true" />;
}

/** Under a list: mail that is not kept on this computer. Once asked for, it goes on as the list is scrolled. */
export function MailOlder({ older, searching, above, open, row }: { older: OlderMail; searching: boolean; /** How many rows stand above it. */ above: number; open: string | null; row: (m: MailMessage) => ReactNode }) {
  if (!older.offered) return null;
  const { state, messages } = older, name = searching ? 'Also on your mail server' : 'Older email';
  return (
    <section className="mail-older" aria-label={name}>
      {messages.length > 0 && <>
        <h3 className="mail-group-name" aria-hidden="true">{name}</h3>
        <div role="listbox" aria-label={name} className="mail-list">
          <LongRows items={messages} row={row} height={ROW_HEIGHT} before={above} total={above + messages.length} keep={messages.findIndex((m) => m.id === open)} />
        </div>
      </>}
      {state === 'more' && <AtEnd key={messages.length} onSeen={older.next} />}
      {state === 'idle' && !searching && <Button className="mail-older-ask" onClick={older.next}>Show older email</Button>}
      <p className="mail-older-says" role="status">
        {state === 'looking' ? 'Looking on your mail server…'
          : state === 'failed' ? older.problem
            : state === 'all' && !searching ? (messages.length > 0 ? 'That’s everything.' : 'There is nothing older.') : ''}
      </p>
      {state === 'failed' && <Button className="mail-older-ask" onClick={older.next}>Try again</Button>}
    </section>
  );
}
