import { describe, expect, it } from 'vitest';
import { isContextItem } from '@mobius/shared';
import { selectedItem, thingFrom, wordsToInsert } from './float-things';

const here = { app: 'Microsoft Edge', title: 'Your battery packs', selected: ' Can you take delivery on Monday? ', writes: true };

describe('what is selected in the program under the field', () => {
  it('goes with the question, saying where it is from', () => {
    expect(selectedItem(here)).toEqual({ kind: 'page', title: 'Selected in Microsoft Edge', source: 'Your battery packs', text: 'Can you take delivery on Monday?' });
  });

  it('is nothing when nothing is selected or nothing could be seen', () => {
    expect(selectedItem({ ...here, selected: '  ' })).toBeNull();
    expect(selectedItem(null)).toBeNull();
  });

  it('is never more than a message may carry', () => {
    expect(isContextItem(selectedItem({ ...here, app: 'A'.repeat(300), title: 't'.repeat(900), selected: 'x'.repeat(50_000) }))).toBe(true);
  });
});

describe('what Insert puts in', () => {
  it('is the draft alone when the answer gives one', () => {
    expect(wordsToInsert('Here is a reply:\n\n> Hi Priya,\n>\n> Monday works.\n\nShall I make it shorter?')).toBe('Hi Priya,\n\nMonday works.');
    expect(wordsToInsert('Use this:\n```sql\nselect 1;\n```\nIt returns one row.')).toBe('select 1;');
  });

  it('is the whole answer as plain words otherwise', () => {
    expect(wordsToInsert('**Monday** at `8:40` works.')).toBe('Monday at 8:40 works.');
  });
});

describe('a file dropped on it', () => {
  it('is read when it holds words', async () => {
    expect(await thingFrom(new File(['name,price\npack,40'], 'quote.csv', { type: 'text/csv' }))).toEqual({ kind: 'words', item: { kind: 'file', title: 'quote.csv', source: 'quote.csv', text: 'name,price\npack,40' } });
  });

  it('says so when it can’t be read here', async () => {
    expect(await thingFrom(new File([new Uint8Array([80, 75, 3, 4, 0, 0])], 'plan.docx'))).toEqual({ problem: expect.stringContaining('Put it in Files in Mobius') });
    expect(await thingFrom(new File([''], 'empty.txt'))).toEqual({ problem: '“empty.txt” is empty.' });
  });
});
