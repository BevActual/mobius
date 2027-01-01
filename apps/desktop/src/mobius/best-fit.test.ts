import { describe, expect, it } from 'vitest';
import { BEST_FIT_ATTACHED, BEST_FIT_SHORT, bestFitQuick } from './chat-mode';

describe('Best fit', () => {
  it('sends a short one-line question to the quick model', () => {
    for (const ask of ['what time is it in Tokyo?', "What's 18% of 2,450?", "what's the phone number for Northwind Packaging?", 'what year did it open?', 'ok, who is Priya']) {
      expect(bestFitQuick(ask, 0, 'agent'), ask).toBe(true);
    }
    expect(bestFitQuick('what does this mean', 0, 'ask')).toBe(true);
  });
  it('keeps anything to be done on the chat model, however short', () => {
    for (const ask of ['Rename the 20 photos in the Lisbon trip folder to Lisbon 01.jpg', 'Add a task to call the bank on Friday.', 'can you move my 3 pm?', 'Could you email Sam?', 'yes, go ahead', 'Add a total row', 'Kannst du die Fotos umbenennen?']) {
      expect(bestFitQuick(ask, 0, 'agent'), ask).toBe(false);
    }
  });
  it('answers a short question with a page open beside it', () => {
    expect(bestFitQuick('what is the capital of Egypt?', 900, 'agent')).toBe(true);
  });
  it('keeps long, much attached, multi-line or planned work on the chat model', () => {
    expect(bestFitQuick(`what ${'x'.repeat(BEST_FIT_SHORT)}`, 0, 'agent')).toBe(false);
    expect(bestFitQuick('what is this', BEST_FIT_ATTACHED + 1, 'agent')).toBe(false);
    expect(bestFitQuick('what is\nthis', 0, 'agent')).toBe(false);
    expect(bestFitQuick('what is next week like', 0, 'plan')).toBe(false);
    expect(bestFitQuick('   ', 0, 'agent')).toBe(false);
  });
  it('leaves a chat with the model that is in it', () => {
    expect(bestFitQuick('why?', 0, 'agent', 'chat')).toBe(false);
    expect(bestFitQuick('why?', 0, 'agent', 'quick')).toBe(true);
  });
});
