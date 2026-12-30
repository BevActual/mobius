/** A message that has gone, or that stays in Drafts because of `problem`. */
export interface MailGone { id: string; subject: string; problem?: string }

/** Told to the window, which says it wherever the person is by then (window/MailGoneToast.tsx). */
export const MAIL_GONE = 'mobius:mail-gone-said';
export const sayMail = (gone: MailGone): void => { window.dispatchEvent(new CustomEvent(MAIL_GONE, { detail: gone })); };

export const mailLabel = (subject: string): string => (subject.trim() ? `“${subject.trim()}”` : 'your message');

export function goneWords({ subject, problem }: MailGone): string {
  if (!problem) return `Sent ${mailLabel(subject)}`;
  const label = mailLabel(subject), said = problem.replace(/^The mail could not be sent:\s*/i, '').trim().replace(/[.\s]+$/, '');
  // What the network says of itself is no help to anyone.
  const why = /os error|connection|timed out|dns|resolve/i.test(said) ? 'The mail server could not be reached' : said;
  return `${label[0]!.toUpperCase()}${label.slice(1)} wasn’t sent: ${why}. It’s in Drafts.`;
}
