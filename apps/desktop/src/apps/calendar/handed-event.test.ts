import { describe, expect, it } from 'vitest';
import { eventOf, eventParcel } from './handed-event';

/** A Wednesday. */
const now = new Date(2026, 2, 4, 9, 0);
const of = (lines: string[], from?: Parameters<typeof eventOf>[0]['from'], title = 'Re: Office move') => eventOf({ lines, title, ...(from ? { from } : {}) }, now);

describe('lines from another app become a new event', () => {
  it('the line that says when is its name, without the time and the place; the others are its notes', () => {
    expect(of(['Bring the samples', 'Lunch with Priya friday 1pm at Dock 2'])).toMatchObject({ title: 'Lunch with Priya', start: '2026-03-06T13:00', where: 'Dock 2', allDay: false, notes: 'Bring the samples' });
  });
  it('a day alone is all day', () => {
    expect(of(['Trip to Lisbon march 9'])).toMatchObject({ title: 'Trip to Lisbon', start: '2026-03-09', allDay: true, notes: '' });
  });
  it('"tomorrow" is the day after an email was written, and a day gone by is not taken', () => {
    const mail = { title: 'Re: Office move', with: { kind: 'mail' as const, id: 'm1', title: 'Re: Office move' }, written: new Date(2026, 2, 3, 18).getTime() };
    expect(of(['Keys tomorrow 4pm'], mail)).toMatchObject({ title: 'Keys', start: '2026-03-04T16:00', goesWith: [mail.with] });
    expect(of(['Keys tomorrow 4pm'], { ...mail, written: new Date(2026, 1, 1).getTime() }).start).toBeNull();
  });
  it('a day gone by is taken when its day of the week says it is meant, and a day that does not fit is told', () => {
    expect(of(['Call Sam on Monday March 2 at 10am'])).toMatchObject({ title: 'Call Sam', start: '2026-03-02T10:00' });
    expect(of(['Call Sam on Friday March 9 at 10am'])).toMatchObject({ start: '2026-03-09T10:00', odd: 'March 9, 2026 is a Monday' });
  });
  it('a sentence is its notes, and the thing it is from its name', () => {
    const said = 'Could we go over the plan for the whole move together on Friday at 3pm, so that everyone knows what to pack and when the van comes round to the back door?';
    const e = of([said]);
    expect(e).toMatchObject({ title: 'Office move', start: '2026-03-06T15:00', notes: said });
  });
  it('lines that say no day leave the day open', () => {
    expect(of(['Pack the books', 'Call the van'])).toMatchObject({ title: 'Pack the books', start: null, notes: 'Call the van' });
  });
  it('goes with the document or the note it is from', () => {
    expect(of(['Lunch friday 1pm'], { title: 'Plan', path: 'notes/Work/Plan.md' }).goesWith).toEqual([{ kind: 'note', id: 'Work/Plan.md', title: 'Plan' }]);
    expect(of(['Lunch friday 1pm'], { title: 'Ideas', path: 'boards/Work/Ideas.json' }).goesWith).toEqual([]);
  });
});

it('an event is a heading with its facts for a page, and its facts as lines', () => {
  const p = eventParcel({ title: 'Review *2*', start: '2026-03-06T10:00', end: '2026-03-06T11:00', allDay: false, location: 'Room 4', notes: 'Read it first', attendees: [{ name: 'Ana', email: 'ana@example.com', status: 'accepted' }] }, now);
  expect(p.words).toMatch(/^## Review \\\*2\\\*\n\n- \*\*When:\*\* .*March 6.*\n- \*\*Where:\*\* Room 4\n- \*\*Who:\*\* Ana \(going\)\n\nRead it first$/);
  expect(p.lines!.slice(1)).toEqual(['Where: Room 4', 'Who: Ana (going)', 'Read it first']);
});
