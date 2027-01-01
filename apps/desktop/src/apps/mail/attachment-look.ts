/** What an attachment shows without leaving the message: a picture, a PDF's first page, a list as cells, or its text. */
import type { FilePeek } from '@mobius/shared';
import { extOf, textOf } from '../../common/between/open-file';
import { parseCsv } from '../sheets/sheets-view';

const PICTURES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const LISTS = ['csv', 'tsv'];
const WORDS = ['txt', 'md', 'markdown', 'log', 'json', 'xml', 'yml', 'yaml', 'ics', 'vcf'];
const MOST_TEXT = 100_000;
const MOST_ROWS = 200;
const MOST_COLUMNS = 40;

export type Look = FilePeek | { kind: 'table'; rows: string[][]; cut: boolean };

/** Whether a file can be looked at in place, by its name. */
export const canLook = (name: string): boolean => {
  const ext = extOf(name);
  return ext === 'pdf' || ext in PICTURES || LISTS.includes(ext) || WORDS.includes(ext);
};

/** What stands between a list's cells: a comma, a semicolon or a tab, whichever its first line has most of. */
export function separatorOf(text: string): string {
  const line = (text.split('\n', 1)[0] ?? '').replace(/"[^"]*"/g, '');
  const count = (c: string) => line.split(c).length;
  return count('\t') > Math.max(count(','), count(';')) ? '\t' : count(';') > count(',') ? ';' : ',';
}

export function lookOf(name: string, base64: string): Look {
  const ext = extOf(name);
  const picture = PICTURES[ext];
  if (picture) return { kind: 'image', src: `data:${picture};base64,${base64}` };
  if (ext === 'pdf') return { kind: 'pdf', src: `data:application/pdf;base64,${base64}` };
  const text = textOf(base64);
  if (LISTS.includes(ext)) {
    const all = parseCsv(text, separatorOf(text));
    const wide = all.reduce((most, r) => Math.max(most, r.length), 0);
    return { kind: 'table', rows: all.slice(0, MOST_ROWS).map((r) => r.slice(0, MOST_COLUMNS)), cut: all.length > MOST_ROWS || wide > MOST_COLUMNS };
  }
  return { kind: 'text', text: text.slice(0, MOST_TEXT), cut: text.length > MOST_TEXT, markdown: ext === 'md' || ext === 'markdown' };
}
