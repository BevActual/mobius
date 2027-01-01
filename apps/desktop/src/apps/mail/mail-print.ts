import type { MailContent } from '@mobius/shared';
import { emailToPrint, printDoc } from '../../common/pages/print-doc';

/** Prints the open message as it is shown: formatted or plain, its pictures held back or not. */
export function printMessage(content: MailContent): void {
  const shown = document.querySelector<HTMLIFrameElement>('.mail-reader iframe.mail-html');
  const people = (all: MailContent['to']) => all.map((p) => (p.name && p.name !== p.email ? `${p.name} <${p.email}>` : p.email)).join(', ');
  void printDoc(emailToPrint({
    subject: content.subject || '(no subject)',
    lines: [['From', people([content.from])], ['To', people(content.to)], ['Cc', people(content.cc)], ['Date', content.dateMs ? new Date(content.dateMs).toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' }) : '']],
  }, shown?.srcdoc ?? null, content.text));
}
