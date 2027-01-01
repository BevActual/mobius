import { expect, test } from 'vitest';
import type { ChatMessage } from '@mobius/shared';
import { callOffer, inFigures, lasted } from './phone-call';

// A Friday.
const now = new Date(2027, 0, 1, 14, 20);
const call = (title: string, line: string, ...said: string[]): ChatMessage => ({
  id: 'c', channel: 'n4155550117', author: { id: '+14155550117', name: 'Hollis Sled Hire' }, text: '', at: new Date(2027, 0, 1, 14, 14).getTime(),
  call: { seconds: 70, kind: 'message', title, line, said: [{ text: 'Hi, this is Mobius. Who’s calling?', mobius: true }, ...said.map((text) => ({ text }))] },
});

test('hours said as words are times, and other numbers stay as they are', () => {
  expect(inFigures('Sunday at six, or Monday at two thirty')).toBe('Sunday at 6, or Monday at 2:30');
  expect(inFigures('by five today, half past nine, six o’clock, seven pm')).toBe('by 5 today, 9:30, 6, 7 pm');
  expect(inFigures('the one on Monday, two of them, by one of us')).toBe('the one on Monday, two of them, by one of us');
});

test('a time that was said can be added, and an answer that is due becomes a task', () => {
  const offer = callOffer(call('The sled can come Sunday at 6, not Monday.', 'Marta needs a yes by 5 today.', 'It’s Marta at Hollis. We can bring the sled Sunday at six, but not Monday.', 'By five today.'), now);
  expect(offer.event).toEqual({ draft: { title: 'Hollis Sled Hire', start: '2027-01-03T18:00', end: '2027-01-03T19:00', notes: 'The sled can come Sunday at 6, not Monday.\nMarta needs a yes by 5 today.' }, label: 'Add Sunday 6 PM' });
  expect(offer.task).toMatchObject({ text: 'Answer Hollis Sled Hire: The sled can come Sunday at 6, not Monday', due: '2027-01-01', time: '17:00', label: 'Remind me today at 5 PM' });
});

test('it is found in the caller’s own words when nothing summed them up', () => {
  expect(callOffer(call('We can see you Tuesday at nine thirty am', '', 'We can see you Tuesday at nine thirty am'), now).event?.label).toBe('Add Tuesday 9:30 AM');
});

test('a day to answer by is no time to be somewhere, and nothing said is nothing offered', () => {
  const due = callOffer(call('Needs the signed form by Thursday at 3', '', 'I need the form by Thursday at 3.'), now);
  expect([due.event, due.task?.due]).toEqual([undefined, '2027-01-07']);
  expect(callOffer(call('Asks you to call back', '', 'Just call me back please.'), now)).toEqual({});
  expect(callOffer({ ...call('x', ''), call: { seconds: 3, kind: 'spam', title: 'Sunday at 6', said: [] } }, now)).toEqual({});
});

test('how long it was', () => {
  expect([lasted(45), lasted(60), lasted(70), lasted(725)]).toEqual(['45 s', '1 min', '1 min 10 s', '12 min']);
});
