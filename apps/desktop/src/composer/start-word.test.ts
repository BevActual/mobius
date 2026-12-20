import { describe, expect, it } from 'vitest';
import { afterStartWord, startWordCanListen } from './start-word';

describe('the start word', () => {
  it('starts on Hey Mobius as listening models write it, and keeps what came after', () => {
    expect(afterStartWord('Hey Mobius.')).toBe('');
    expect(afterStartWord('Hey, Möbius, move it to Friday.')).toBe('move it to Friday.');
    expect(afterStartWord('okay mobeus what time is it')).toBe('what time is it');
    expect(afterStartWord('Mobius')).toBe('');
  });

  it('does not start on other talk, or on the word said later on', () => {
    expect(afterStartWord('I was reading about the Mobius strip')).toBeNull();
    expect(afterStartWord('Hey Mobile, call me')).toBeNull();
    expect(afterStartWord('')).toBeNull();
  });

  it('listens only when nothing said can leave this computer', () => {
    expect(startWordCanListen('device', 'off')).toBe(true);
    expect(startWordCanListen('local', 'device')).toBe(true);
    expect(startWordCanListen('chat', 'off')).toBe(false);
    expect(startWordCanListen('device', 'chat')).toBe(false);
    expect(startWordCanListen('device', 'elevenlabs')).toBe(false);
    expect(startWordCanListen('off', 'off')).toBe(false);
  });
});
