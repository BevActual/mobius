import { useEffect, useState } from 'react';
import { isNotesFailure, type MailMessage } from '@mobius/shared';
import type { MailState } from '../../apps/mail/useMail';

/** The inbox itself, whichever folder or search Mail was left in: what the Desk says about mail does not hang on that. */
export function useInbox(mail: MailState): readonly MailMessage[] {
  const [inbox, setInbox] = useState<readonly MailMessage[] | null>(null);
  const { counts, accounts, messages } = mail;
  useEffect(() => {
    let live = true;
    if (accounts.length > 0) void window.mobius.mail?.list('inbox', 'all', '').then((got) => { if (live && !isNotesFailure(got)) setInbox(got); }).catch(() => undefined);
    return () => { live = false; };
  }, [counts, accounts, messages]);
  return inbox ?? messages;
}
