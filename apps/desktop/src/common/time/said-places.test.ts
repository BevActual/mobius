import { describe, expect, it } from 'vitest';
import { meetingSaid, placeFor } from './said-places';

const at = (text: string, words: string) => [text, text.indexOf(words), text.indexOf(words) + words.length] as const;
const JONAS = 'We have to open on January 22.\n\nCan we also meet at the cafe on Wednesday, January 6 at 10:00 AM to measure? The address\nis 418 Alder Street, Seattle.\n\nThanks,\nJonas\n\nJonas Weber\nAlder Cafe\n+1 555 010 0177';

describe('where a time in an email is', () => {
  it('takes the address said beside it, across a cut line', () => {
    expect(placeFor(...at(JONAS, 'Wednesday, January 6 at 10:00 AM'))).toBe('418 Alder Street, Seattle');
    expect(placeFor(...at('Friday at 3pm, 12 King St, Suite 4, Portland, OR 97204. See you!', 'Friday at 3pm'))).toBe('12 King St, Suite 4, Portland, OR 97204');
    expect(placeFor(...at('Friday at 3pm suits.\n\nOur address is 9 Mill Lane, Leeds.', 'Friday at 3pm'))).toBe('9 Mill Lane, Leeds');
  });
  it('takes a line that names it, or the place they meet at', () => {
    expect(placeFor(...at('When: Friday at 3pm\nWhere: Room 4, second floor\nBring notes', 'Friday at 3pm'))).toBe('Room 4, second floor');
    expect(placeFor(...at('Shall we meet at the cafe on Friday at 3pm?', 'Friday at 3pm'))).toBe('The cafe');
    expect(placeFor(...at("Lunch at Moretti's on Friday at noon?", 'Friday at noon'))).toBe("Moretti's");
  });
  it('leaves it empty rather than guess', () => {
    for (const text of [
      'Friday at 3pm works.\n\nSam Okafor\nAxion Ltd\n12 King Street, Portland',
      'Let us meet at the latest Friday at 3pm.',
      'Can we meet at noon or Friday at 3pm?',
      'Friday at 3pm: we compare 12 King Street and 40 Queen Street.',
      'We need 12 Steel Brackets by Friday at 3pm.',
      'Where: TBC\nFriday at 3pm',
      'Friday at 3pm suits.\n\nOn Mon, Dec 21 Sam wrote:\nLocation: Room 9',
    ]) expect(placeFor(...at(text, 'Friday at 3pm')), text).toBe('');
  });
  it('says what kind of meeting its sentence speaks of', () => {
    expect(meetingSaid(...at(JONAS, 'Wednesday, January 6 at 10:00 AM'))).toBe('Meeting');
    expect(meetingSaid(...at('Prices are attached. A call Friday at 3pm?', 'Friday at 3pm'))).toBe('Call');
    expect(meetingSaid(...at('We should meet soon. The parts arrive Friday at 3pm.', 'Friday at 3pm'))).toBeNull();
  });
});
