import { describe, expect, it } from 'vitest';
import { eventNameIn, phonesSaid, timesInNote } from './note-when';

const now = new Date(2026, 11, 24, 15, 0);
const times = (text: string, fresh = false) => timesInNote(text, now, fresh).map((t) => `${text.slice(t.from, t.to)} = ${t.start}`);
const phones = (text: string) => phonesSaid(text).map((p) => p.phone);

describe('timesInNote', () => {
  it('finds a day and a time that mean the same whenever they were written', () => {
    expect(times('Fitting on January 7 at 3pm with Ruth')).toEqual(['January 7 at 3pm = 2027-01-07T15:00']);
  });
  it('counts tomorrow and Friday only in a line written now', () => {
    expect(times('Call Mia tomorrow at 10:00')).toEqual([]);
    expect(times('Call Mia tomorrow at 10:00', true)).toEqual(['tomorrow at 10:00 = 2026-12-25T10:00']);
    expect(times('Lunch Monday at 12:30')).toEqual([]);
    expect(times('Lunch Monday at 12:30', true)).toHaveLength(1);
  });
  it('leaves a day with no time, and a time gone by', () => {
    expect(times('Brackets by January 7', true)).toEqual([]);
    expect(times('Dec 1, 2026 at 3pm', true)).toEqual([]);
  });
});

describe('phonesSaid', () => {
  it('finds numbers written as phones', () => {
    expect(phones('Ruth: +44 7700 900123, office (206) 555-0142')).toEqual(['+44 7700 900123', '(206) 555-0142']);
    expect(phones('206-555-0142.')).toEqual(['206-555-0142']);
    expect(phones('0113 496 0000')).toEqual(['0113 496 0000']);
    expect(phones('+12065550142')).toEqual(['+12065550142']);
  });
  it('leaves dates, sums, orders and accounts', () => {
    for (const text of ['2026-12-24', '12/24/2026', '1234567890', 'Order 206-555-0142', 'IBAN 0113 496 0000', '10 000 000', '192.168.100.200', '4111 1111 1111 1111', '1,250.00 + 300']) expect(phones(text), text).toEqual([]);
  });
});

describe('eventNameIn', () => {
  const name = (line: string, said: string) => eventNameIn(line, { from: line.indexOf(said), to: line.indexOf(said) + said.length }, 'Porch');
  it('is the line without its time', () => {
    expect(name('Fitting on January 7 at 3pm with Ruth', 'January 7 at 3pm')).toBe('Fitting with Ruth');
    expect(name('Fitting on Jan 7 at 3pm with Ruth, +44 7700 900123', 'Jan 7 at 3pm')).toBe('Fitting with Ruth');
    expect(name('Call Mia: Jan 7, 10:00', 'Jan 7, 10:00')).toBe('Call Mia');
    expect(name('It was nice. Dinner on Jan 7 at 7pm. Bring wine.', 'Jan 7 at 7pm')).toBe('Dinner');
    expect(name('Jan 7 at 7pm', 'Jan 7 at 7pm')).toBe('Porch');
  });
});
