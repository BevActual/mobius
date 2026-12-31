import { describe, expect, it } from 'vitest';
import type { Contact } from '@mobius/shared';
import { nameAt } from './peek-name';

const who = (name: string, email = '', nickname = '') => ({ id: name, name, nickname, emails: email ? [{ label: '', value: email }] : [] }) as unknown as Contact;
const people = [who('Priya Nair', 'priya@northway.example'), who('Sam Okafor'), who('Sam Reed'), who('Dr Grace Lee'), who('Jo Ann Mills', '', 'Annie')];
const at = (text: string, word: string) => nameAt(text, text.indexOf(word) + 1, people)?.person.name ?? null;

describe('The name under the pointer', () => {
  it('knows a whole name, a nickname and an address, in any case', () => {
    expect(at('Ask priya nair about it', 'nair')).toBe('Priya Nair');
    expect(at('Annie has the keys', 'Annie')).toBe('Jo Ann Mills');
    expect(at('to: PRIYA@northway.example', 'northway')).toBe('Priya Nair');
  });
  it('knows a first name when one person has it, without a title', () => {
    expect(at('Priya, can you?', 'Priya')).toBe('Priya Nair');
    expect(at('Call Grace today', 'Grace')).toBe('Dr Grace Lee');
  });
  it('is nobody when two people have the name, or the word is something else', () => {
    expect(at('Sam needs the curves', 'Sam')).toBeNull();
    expect(at('Sam Reed needs the curves', 'Sam')).toBe('Sam Reed');
    expect(at('the grace period', 'grace')).toBeNull();
    expect(at('Priyanka called', 'Priyanka')).toBeNull();
    expect(at('Priya, can you?', 'can')).toBeNull();
  });
  it('says where the name is', () => {
    expect(nameAt('Hi Priya Nair!', 5, people)).toMatchObject({ from: 3, to: 13 });
  });
});
