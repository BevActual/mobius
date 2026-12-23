import { describe, expect, it } from 'vitest';
import { sameAgain } from './UndoToast';

describe('a press on Undo', () => {
  const send = { x: 500, y: 700, at: 1000 };
  it('is not meant when it is one more quick press where Send was', () => {
    expect(sameAgain(send, { x: 503, y: 698, at: 1400 })).toBe(true);
  });
  it('is meant from somewhere else, after a moment, or with no press before it', () => {
    expect(sameAgain(send, { x: 560, y: 700, at: 1400 })).toBe(false);
    expect(sameAgain(send, { x: 500, y: 700, at: 3500 })).toBe(false);
    expect(sameAgain(null, { x: 500, y: 700, at: 1400 })).toBe(false);
  });
});
