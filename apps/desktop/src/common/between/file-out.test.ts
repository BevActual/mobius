import { describe, expect, it } from 'vitest';
import type { FoundEntry } from '@mobius/shared';
import { goesAs, goesOut, offered, typeOfFile, workspaceFile } from './file-out';
import { eventsIn, personIn } from '../library/file-cards';
import { ownerOf } from '../../review/review-view';

const file = (path: string): FoundEntry => ({ path, name: path.split('/').pop()!, type: 'file' });

describe('what can leave Mobius', () => {
  it('is work others can open, never an app’s own data', () => {
    for (const p of ['docs/Trip/Plan.md', 'sheets/Budget/Sheet 1.csv', 'slides/Decks/Q4.md', 'cad/Untitled files/Untitled.png', 'Downloads/a.zip', 'contacts/Contacts/1.vcf', 'notes.json']) expect(goesOut(p), p).toBe(true);
    for (const p of ['cad/Untitled.json', 'boards/Plan.json', 'photos/Trip/sun.jpg.edits.json', 'tasks/Inbox.md', 'calendar/Calendar.ics', 'code/site/app.ts', 'databases/crm.sqlite']) expect(goesOut(p), p).toBe(false);
  });
  it('a workbook is offered once, and a picture ask gets only pictures', () => {
    const all = ['sheets/Budget/Sheet 1.csv', 'sheets/Budget/Costs.csv', 'cad/P files/P.png', 'docs/A/B.md'].map(file);
    expect(offered(all, 'any').map((e) => e.path)).toEqual(['sheets/Budget/Sheet 1.csv', 'cad/P files/P.png', 'docs/A/B.md']);
    expect(offered(all, 'picture').map((e) => e.path)).toEqual(['cad/P files/P.png']);
    // A whiteboard goes as a picture of it, where a picture is asked for.
    expect([goesOut('boards/Ideas/Plan.json', 'picture'), goesOut('designs/A.json', 'picture'), goesAs('boards/Ideas/Plan.json')]).toEqual([true, false, 'picture']);
  });
  it('says what it goes as', () => {
    expect([goesAs('docs/A/B.md'), goesAs('sheets/A/B.csv'), goesAs('slides/A/B.md'), goesAs('photos/a.png')]).toEqual(['Word', 'Excel', 'PowerPoint', null]);
    expect([typeOfFile('a.SVG'), typeOfFile('a.jpg'), typeOfFile('a')]).toEqual(['image/svg+xml', 'image/jpeg', 'application/octet-stream']);
  });
  it('comes with its name, type and bytes, or says why not', async () => {
    const asked: unknown[][] = [];
    (globalThis as { window?: unknown }).window = { mobius: { files: { copyOut: async (...a: unknown[]) => { asked.push(a); return a[0] === 'big.png' ? { ok: false, error: 'it is bigger than 20 MB' } : { ok: true, name: 'P.png', base64: 'AQID' }; } } } };
    const got = await workspaceFile('cad/P files/P.png', { most: 5 });
    expect([got.name, got.type, got.size, asked[0]]).toEqual(['P.png', 'image/png', 3, ['cad/P files/P.png', 5, undefined]]);
    await expect(workspaceFile('big.png')).rejects.toThrow('“big.png” could not be used: it is bigger than 20 MB.');
    await expect(workspaceFile('cad/P.json')).rejects.toThrow('Export it');
    delete (globalThis as { window?: unknown }).window;
  });
});

describe('a file’s owner', () => {
  it('is what it is, not only where it is', () => {
    expect(ownerOf('cad/Untitled files/Untitled.png')).toBeNull();
    expect(ownerOf('cad/Untitled.json')).toBe('cad');
    expect(ownerOf('photos/Trip/sun.jpg')).toBe('photo');
    expect(ownerOf('pdf/Saved/a.pdf')).toBe('pdf');
  });
});

describe('small pictures of cards', () => {
  const now = new Date(2026, 11, 24, 12);
  const event = (title: string, start: string, more = '') => `BEGIN:VEVENT\r\nSUMMARY:${title}\r\n${start}\r\n${more}END:VEVENT\r\n`;
  it('a calendar shows what comes next', () => {
    const ics = `BEGIN:VCALENDAR\r\n${event('Old', 'DTSTART:20250101T100000')}${event('Design\\, re\r\n view', 'DTSTART;TZID=America/New_York:20270106T100000', 'BEGIN:VALARM\r\nSUMMARY:Alarm\r\nEND:VALARM\r\n')}${event('Trip', 'DTSTART;VALUE=DATE:20261224')}END:VCALENDAR`;
    expect(eventsIn(ics, now).map((e) => e.title)).toEqual(['Trip', 'Design, review']);
    expect(eventsIn(`BEGIN:VCALENDAR\n${event('Old', 'DTSTART:20250101')}`, now).map((e) => e.title)).toEqual(['Old']);
  });
  it('a person’s card shows who they are', () => {
    expect(personIn('BEGIN:VCARD\r\nUID:1a2\r\nFN:Jonas Weber\r\nORG:Alder Cafe;\r\nitem1.EMAIL;TYPE=work:jonas@aldercafe.example\r\nEND:VCARD')).toEqual({ name: 'Jonas Weber', lines: ['Alder Cafe', 'jonas@aldercafe.example'] });
    expect(personIn('nothing')).toBeNull();
  });
});
