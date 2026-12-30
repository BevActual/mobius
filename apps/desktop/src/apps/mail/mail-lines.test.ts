import { describe, expect, it } from 'vitest';
import { pickedLines } from './mail-lines';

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
