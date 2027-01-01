import { describe, expect, it } from 'vitest';
import type { MadeCard } from '@mobius/shared';
import type { Item } from '../../mobius/conversation';
import { changedCard, namedIn } from './about';

const cards = [{ title: 'Lisbon in March' }, { title: 'Kestrel launch' }, { title: 'Notes' }, { title: 'P2 budget' }];

describe('the card a question names', () => {
  it('is found by its title or a word only it has', () => {
    expect(namedIn('Could I stay in Lisbon until Monday?', cards)?.title).toBe('Lisbon in March');
    expect(namedIn('how far along is the kestrel launch', cards)?.title).toBe('Kestrel launch');
    expect(namedIn('What is left of the P2 budget?', cards)?.title).toBe('P2 budget');
  });
  it('is none for common words, parts of words, or two that fit', () => {
    expect(namedIn('What is on in March?', cards)).toBeNull();
    expect(namedIn('Find my notes on tents', cards)).toBeNull();
    expect(namedIn('When is the launch?', cards)).toBeNull();
    expect(namedIn('Lisbon or Porto?', [...cards, { title: 'Lisbon office' }])).toBeNull();
  });
});

describe('what an answer makes of the card', () => {
  const card: MadeCard = { title: 'Trip', rows: [{ text: 'Sunday' }] };
  const shown = (title: string, text: string): Item => ({ kind: 'tool', id: title + text, name: 'show.card', args: { title, rows: [{ text, done: false }] }, status: 'done' }) as unknown as Item;
  const asked = { kind: 'user', id: 'u', text: 'And Monday?' } as unknown as Item;
  it('is the last one under its own title, in this turn', () => {
    expect(changedCard([asked, shown('trip', 'Monday')], 'Trip', card)?.rows?.[0]?.text).toBe('Monday');
    expect(changedCard([shown('Trip', 'Monday'), asked], 'Trip', card)).toBeNull();
    expect(changedCard([asked, shown('Hotels', 'Casa do Rio')], 'Trip', card)).toBeNull();
  });
});
