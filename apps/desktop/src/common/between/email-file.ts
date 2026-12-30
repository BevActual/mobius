import type { MenuEntry } from '../../ui';

/** Email from Share: a file just made of a document, workbook, deck or board, put on a new message in Mail. Nothing is sent. */
export const EMAIL_FILE_EVENT = 'mobius:email-file';
/** `file` is its path in the workspace, `Exports/Plan.docx` or `pdf/Saved/Plan.pdf`; `title` names the message and the file. */
/** `files`, in place of `file`: work kept in the workspace, which goes as other people open it (file-out.ts); one file names the message itself. */
/** `handed`: pictures and lines from another app ("Use in…"), the pictures attached and the lines a list in the message. */
export interface EmailFile { file: string; title: string; files?: readonly string[]; handed?: { files: readonly File[]; lines: readonly string[] } }
export function emailFile(detail: EmailFile): void {
  window.dispatchEvent(new CustomEvent<EmailFile>(EMAIL_FILE_EVENT, { detail }));
}

/** Share's row while Mail has no account: it opens Mail, where one is added. */
export const EMAIL_NEEDS_ACCOUNT: MenuEntry = { label: 'Email…', detail: 'Add a mail account first', run: () => emailFile({ file: '', title: '' }) };
