import { afterEach, describe, expect, it } from 'vitest';
import { mayBeReflex, noteReflex, reflexLine, resetReflexes, takeReflexes } from './reflex';

afterEach(() => resetReflexes());

describe('reflexes', () => {
  it('asks the host only about what starts like a command', () => {
    expect(mayBeReflex('click Save')).toBe(true);
    expect(mayBeReflex('Mobius, scroll down')).toBe(true);
    expect(mayBeReflex('please press enter')).toBe(true);
    expect(mayBeReflex('type a long line of words that goes on for well over ten words, all to be typed')).toBe(true);
    expect(mayBeReflex('switch to Chrome')).toBe(true);
    expect(mayBeReflex('snap this left')).toBe(true);
    expect(mayBeReflex('what is on my calendar today')).toBe(false);
    expect(mayBeReflex('clicking around is fun')).toBe(false);
    expect(mayBeReflex('click the third button from the left in the top toolbar of the window')).toBe(false);
    expect(mayBeReflex('find the iron rope in the list and click it')).toBe(true);
    expect(mayBeReflex('press down 3 times')).toBe(true);
    expect(mayBeReflex('')).toBe(false);
  });

  it('tells the next message what was done, once', () => {
    expect(takeReflexes()).toBeNull();
    noteReflex('click Save', 'Clicked button "Save" in notepad.\nWhat changed:\n+ text "Saved"');
    noteReflex('scroll down', 'Scrolled 6 lines over window in notepad.');
    const item = takeReflexes();
    expect(item?.kind).toBe('note');
    expect(item?.text).toContain('- The person said "click Save": Clicked button "Save" in notepad.');
    expect(item?.text).toContain('- The person said "scroll down": Scrolled 6 lines');
    expect(item?.text).not.toContain('What changed');
    expect(takeReflexes()).toBeNull();
  });

  it('puts the first line on the Live bar', () => {
    expect(reflexLine('Clicked button "Save" in notepad.\nWhat changed:')).toBe('Clicked button "Save" in notepad.');
    expect(reflexLine('x'.repeat(200))).toHaveLength(90);
  });
});
