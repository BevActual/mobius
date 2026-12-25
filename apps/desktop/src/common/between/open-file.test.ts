import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canLook, lookOf, separatorOf } from '../../apps/mail/attachment-look';
import { appForFile, bringIn, textOf, type OpenFile } from './open-file';

const b64 = (s: string, how: BufferEncoding = 'utf8') => Buffer.from(s, how).toString('base64');

describe('what an attachment does', () => {
  it('opens in the app for its kind, or in none', () => {
    expect(['Plan.docx', 'a.XLSX', 'prices.csv', 'talk.pptx', 'menu.pdf', 'me.JPG', 'all.zip', 'noend'].map((n) => appForFile(n)?.name ?? null)).toEqual(['Docs', 'Sheets', 'Sheets', 'Slides', 'PDF', 'Photo', null, null]);
  });
  it('is looked at in place when it can be drawn', () => {
    expect(['menu.pdf', 'me.png', 'prices.csv', 'notes.txt', 'Plan.docx', 'all.zip'].map(canLook)).toEqual([true, true, true, true, false, false]);
  });
  it('shows a list as cells, whatever stands between them', () => {
    expect(separatorOf('"a;b;c",d')).toBe(',');
    expect(lookOf('prix.csv', b64('Item;Prix\n"Vis; acier";12\n'))).toEqual({ kind: 'table', rows: [['Item', 'Prix'], ['Vis; acier', '12']], cut: false });
    expect(lookOf('long.csv', b64('a\n'.repeat(500)))).toMatchObject({ kind: 'table', cut: true });
  });
  it('reads text in UTF-8 and in the older Windows letters', () => {
    expect(textOf(b64('Café'))).toBe('Café');
    expect(textOf(b64('Café', 'latin1'))).toBe('Café');
  });
});

describe('opening a file in its app', () => {
  const file: OpenFile = { name: 'prices.csv', base64: b64('Item,Price\nBolt,2'), from: 'mail:a/inbox/1/0', into: 'From Mail' };
  const kept = new Map<string, string>();
  let there: string[] = [];
  const importCsv = vi.fn(async (name: string) => { there.push(name.replace('.csv', '')); return { name: name.replace('.csv', ''), sheet: 'Sheet 1', sheets: ['Sheet 1'], cut: false }; });
  beforeEach(() => {
    kept.clear(); there = []; importCsv.mockClear();
    vi.stubGlobal('window', {
      localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) },
      mobius: { sheets: { importCsv }, files: { list: async () => ({ path: 'sheets', entries: there.map((name) => ({ name })), truncated: false }) }, docs: { importDocx: async () => ({ ok: false, message: 'that is not a Word file.' }) } },
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  it('makes one copy, which opens again the next time', async () => {
    const target = { app: 'sheets', workbook: 'prices', sheet: 'Sheet 1' };
    expect(await bringIn(file)).toEqual({ target });
    expect(await bringIn(file)).toEqual({ target });
    expect(importCsv).toHaveBeenCalledTimes(1);
  });
  it('makes a new one when that copy is gone', async () => {
    await bringIn(file);
    there = [];
    await bringIn(file);
    expect(importCsv).toHaveBeenCalledTimes(2);
  });
  it('says why when it cannot', async () => {
    expect(await bringIn({ ...file, name: 'Plan.docx' })).toEqual({ problem: 'Plan.docx could not be opened: that is not a Word file.' });
    expect(await bringIn({ ...file, name: 'all.zip' })).toEqual({ problem: 'No app in Mobius opens all.zip.' });
  });
});
