/** A message that has gone, or that stays in Drafts because of `problem`. */
export interface MailGone { id: string; subject: string; problem?: string }

/** Told to the window, which says it wherever the person is by then (window/MailGoneToast.tsx). */
export const MAIL_GONE = 'mobius:mail-gone-said';
export const sayMail = (gone: MailGone): void => { window.dispatchEvent(new CustomEvent(MAIL_GONE, { detail: gone })); };

export const mailLabel = (subject: string): string => (subject.trim() ? `“${subject.trim()}”` : 'your message');

const RAW = /^The mail could not be sent:\s*/i;

/** The mail server's own words, or the network's, for Details; undefined when `problem` is already Mobius's own sentence. */
export const serverWords = (problem = ''): string | undefined => (RAW.test(problem) ? problem.replace(RAW, '').trim() : undefined);

/** Why it wasn't sent, in words for a person. What none of these know is not guessed at: Details has it. */
const WHYS: readonly [RegExp, string][] = [
  [/incomplete|response error|unexpected eof|early eof/i, 'The mail server stopped answering'],
  [/os error|connection|timed out|timeout|dns|resolve|network/i, 'The mail server could not be reached'],
  [/\b53[0458]\b|authenticat|credential|password/i, 'The mail server did not take the account’s password'],
  [/certificate|\btls\b|\bssl\b/i, 'No safe connection to the mail server could be made'],
  [/\b5\.1\.[0-36]\b|user unknown|no such user|unknown (?:user|recipient)|mailbox (?:unavailable|not found)/i, 'The mail server does not know an address it goes to'],
  [/\b552\b|\b5\.3\.4\b|too (?:large|big)|message size/i, 'It is too large for the mail server'],
];

export function goneWords({ subject, problem }: MailGone): string {
  if (!problem) return `Sent ${mailLabel(subject)}`;
  const label = mailLabel(subject), raw = serverWords(problem);
  const why = raw === undefined ? problem.trim().replace(/[.\s]+$/, '') : WHYS.find(([is]) => is.test(raw))?.[1] ?? 'The mail server did not take it';
  return `${label[0]!.toUpperCase()}${label.slice(1)} wasn’t sent: ${why}. It’s in Drafts.`;
}
