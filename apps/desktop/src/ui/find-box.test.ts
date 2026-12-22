import { describe, expect, it } from 'vitest';
import { asksToFind } from './find-box';

const press = (more: Partial<KeyboardEvent>) => ({ key: 'f', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more });

describe('the key that finds', () => {
  it('is Ctrl+F, or Cmd+F, with or without Caps Lock', () => {
    expect(asksToFind(press({ ctrlKey: true }))).toBe(true);
    expect(asksToFind(press({ metaKey: true }))).toBe(true);
    expect(asksToFind(press({ ctrlKey: true, key: 'F' }))).toBe(true);
  });
  it('leaves F alone, and Ctrl+Shift+F and Ctrl+Alt+F to what they already do', () => {
    expect(asksToFind(press({}))).toBe(false);
    expect(asksToFind(press({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(asksToFind(press({ ctrlKey: true, altKey: true }))).toBe(false);
  });
});
