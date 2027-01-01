import { expect, it } from 'vitest';
import { hearTyping, inAWord } from './typed-just-now';

it('a key right behind another is part of a word, and one pressed alone is a shortcut', () => {
  const win = new EventTarget();
  const was = globalThis.window;
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
  const press = (key: string, at: number, held: object = {}) => win.dispatchEvent(Object.defineProperties(new Event('keydown'), { key: { value: key }, timeStamp: { value: at }, ctrlKey: { value: false }, metaKey: { value: false }, altKey: { value: false }, ...Object.fromEntries(Object.entries(held).map(([k, value]) => [k, { value }])) }));
  const stop = hearTyping();
  try {
    press('?', 1000);
    expect(inAWord()).toBe(false);
    press('a', 5000); press('?', 5200);
    expect(inAWord()).toBe(true);
    press('?', 9000);
    expect(inAWord()).toBe(false);
    press('s', 9900, { ctrlKey: true }); press('?', 10_000);
    expect(inAWord()).toBe(false);
  } finally { stop(); Object.defineProperty(globalThis, 'window', { value: was, configurable: true, writable: true }); }
});
