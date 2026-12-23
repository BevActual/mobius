/** Email from Share: a file just made of a document, workbook or deck, put on a new message in Mail. Nothing is sent. */
export const EMAIL_FILE_EVENT = 'mobius:email-file';
/** `file` is its path in the workspace, `Exports/Plan.docx` or `pdf/Saved/Plan.pdf`; `title` names the message and the file. */
export interface EmailFile { file: string; title: string }
export function emailFile(detail: EmailFile): void {
  window.dispatchEvent(new CustomEvent<EmailFile>(EMAIL_FILE_EVENT, { detail }));
}
