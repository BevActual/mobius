import { describe, expect, it } from 'vitest';
import { mailParcel, pickedLines, tasksIn } from './mail-lines';

const WRAPPED = 'Hi Ana,\r\n\r\nCan we also meet at the cafe on Friday at 10:00 AM to measure? The address\r\nis 418 Alder Street, Seattle.\r\n\r\n- Bring the long tape measure and the drawings of the counter, the new ones\r\n- Keys\r\n\r\nThanks,\r\nJonas';

describe('lines picked in a message', () => {
  it('a line the mail broke by itself is one line again', () => {
    expect(pickedLines(WRAPPED, WRAPPED)).toEqual(['Hi Ana,', 'Can we also meet at the cafe on Friday at 10:00 AM to measure? The address is 418 Alder Street, Seattle.', 'Bring the long tape measure and the drawings of the counter, the new ones', 'Keys', 'Thanks,', 'Jonas']);
  });
  it('so is one picked from its middle', () => {
    expect(pickedLines('The address\nis 418 Alder Street', WRAPPED)).toEqual(['The address is 418 Alder Street']);
  });
  it('short lines stay apart', () => {
    expect(pickedLines('Tent\nPegs\n\n1. Rope', 'Tent\nPegs\n\n1. Rope')).toEqual(['Tent', 'Pegs', 'Rope']);
  });
});

it('a whole email goes to a page with who wrote it, without what it answers', () => {
  const text = 'Hi,\n\nIt works *now*:\n- the lamp\n- the switch\n\nThanks,\nRuth\n\nOn Tue, Mar 3, 2026 Sam wrote:\n> Does it?\n';
  const p = mailParcel({ id: 'm1', subject: 'Lamp', dateMs: new Date(2026, 2, 4, 9).getTime(), text, from: { name: 'Ruth', email: 'ruth@example.com' } });
  expect(p.words).toBe('## Lamp\n\n*From Ruth, Wednesday, March 4, 2026*\n\nHi,\n\nIt works \\*now\\*:\n- the lamp\n- the switch\n\nThanks,  \nRuth');
  expect(p.from.with).toEqual({ kind: 'mail', id: 'm1', title: 'Lamp' });
});

describe('lines picked in a message, as tasks', () => {
  const said = new Date(2027, 0, 2, 9), make = (w: string) => tasksIn(w, w, said).map((t) => [t.text, t.due]);
  it('are one each, without what only says what the list is', () => {
    expect(make('Please bring:\n- a short deck\n- could you send the plan by Monday?')).toEqual([['a short deck', null], ['Send the plan', '2027-01-04']]);
    expect(make('Please bring:\na short deck\none picture')).toEqual([['a short deck', null], ['one picture', null]]);
    expect(make('Could you call Ruth?')).toEqual([['Call Ruth', null]]);
    expect(make('- a short deck')).toEqual([['a short deck', null]]);
  });
});
