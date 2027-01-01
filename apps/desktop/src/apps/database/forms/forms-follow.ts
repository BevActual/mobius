import { isNotesFailure } from '@mobius/shared';
import { parseForm, writeForm } from './forms-format';

/** The form's text sending its answers to `to`, or null when it does not send them to `from`. */
export function sentTo(text: string, from: { workbook: string; sheet?: string }, to: { workbook: string; sheet?: string }): string | null {
  const got = parseForm(text);
  if (!('form' in got) || !got.form.send || !('sheet' in got.form.send)) return null;
  const now = got.form.send.sheet;
  if (now.workbook !== from.workbook || (from.sheet !== undefined && now.sheet !== from.sheet)) return null;
  return writeForm({ ...got.form, send: { sheet: { workbook: to.workbook, sheet: to.sheet ?? now.sheet } } });
}

/**
 * Forms find the sheet their answers go to by its name, so when a workbook or sheet is renamed the forms that send
 * there are changed with it; otherwise the next answer would make a second workbook under the old name. Gives the
 * titles of forms that could not be changed.
 */
export async function formsFollow(from: { workbook: string; sheet?: string }, to: { workbook: string; sheet?: string }): Promise<string[]> {
  const forms = window.mobius.forms;
  const books = await forms?.list();
  if (!forms || !books || isNotesFailure(books)) return [];
  const stuck: string[] = [];
  for (const form of books.flatMap((b) => b.pages)) {
    const read = await forms.read(form.path);
    if (isNotesFailure(read)) continue;
    const text = sentTo(read.content, from, to);
    if (text === null) continue;
    if (isNotesFailure(await forms.save(form.path, text, read.modified))) stuck.push(form.title);
  }
  return stuck;
}
