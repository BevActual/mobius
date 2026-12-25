import { describe, expect, it } from 'vitest';
import { parseForm, writeForm } from './forms-format';
import { sentTo } from './forms-follow';

const form = (send: object) => { const got = parseForm(JSON.stringify({ version: 1, questions: [{ id: 'a', kind: 'short', title: 'Name' }], send })); if (!('form' in got)) throw new Error(got.problem); return writeForm(got.form); };

describe('sentTo', () => {
  it('moves a form with its workbook or sheet, and leaves every other form alone', () => {
    const text = form({ sheet: { workbook: 'Party', sheet: 'Answers' } });
    expect(sentTo(text, { workbook: 'Party' }, { workbook: 'Summer' })).toBe(form({ sheet: { workbook: 'Summer', sheet: 'Answers' } }));
    expect(sentTo(text, { workbook: 'Party', sheet: 'Answers' }, { workbook: 'Party', sheet: 'Guests' })).toBe(form({ sheet: { workbook: 'Party', sheet: 'Guests' } }));
    expect(sentTo(text, { workbook: 'Party', sheet: 'Other' }, { workbook: 'Party', sheet: 'Guests' })).toBeNull();
    expect(sentTo(text, { workbook: 'Work' }, { workbook: 'Summer' })).toBeNull();
    expect(sentTo(form({ database: { name: 'Party', table: 'Answers' } }), { workbook: 'Party' }, { workbook: 'Summer' })).toBeNull();
    expect(sentTo('not a form', { workbook: 'Party' }, { workbook: 'Summer' })).toBeNull();
  });
});
