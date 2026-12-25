import { describe, expect, it } from 'vitest';
import { clozeNumbers, clozeParts, forecast, itemsOf, parseDeck, plainFront, rate, readReviews, starterDeck, today, writeDeck, writeReviews, type Deck } from './cards-format';
import { W, intervalDays, preview, recall, review, waitWords } from './fsrs';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1, 9, 0, 0);

describe('FSRS', () => {
  it('keeps 90% recall at one stability, and asks for a card back then', () => {
    expect(recall(10, 10)).toBeCloseTo(0.9, 6);
    expect(recall(0, 3)).toBe(1);
    expect(intervalDays(10)).toBe(10);
    expect(intervalDays(0.2)).toBe(1);
  });
  it('starts a new card from its first rating', () => {
    const good = review(null, 3, T0);
    expect(good.stability).toBeCloseTo(W[2], 6);
    expect(good.due).toBe(T0 + 3 * DAY);
    expect(review(null, 4, T0).due).toBe(T0 + 16 * DAY);
    expect(review(null, 1, T0).due).toBe(T0 + 10 * 60_000);
    // Easier first answers mean lower difficulty.
    expect(review(null, 4, T0).difficulty).toBeLessThan(review(null, 1, T0).difficulty);
  });
  it('grows stability when remembered on time, and shrinks it when forgotten', () => {
    const first = review(null, 3, T0);
    const second = review(first, 3, first.due);
    expect(second.stability).toBeGreaterThan(first.stability * 2);
    expect(second.reps).toBe(2);
    const lapse = review(second, 1, second.due);
    expect(lapse.stability).toBeLessThan(second.stability);
    expect(lapse.lapses).toBe(1);
    // Hard grows it less than Good, Easy more.
    const hard = review(first, 2, first.due).stability;
    const easy = review(first, 4, first.due).stability;
    expect(hard).toBeLessThan(second.stability);
    expect(easy).toBeGreaterThan(second.stability);
  });
  it('words the waits on the buttons', () => {
    expect(preview(null, T0)).toEqual({ 1: '10 min', 2: '1 day', 3: '3 days', 4: '16 days' });
    expect(waitWords(90 * DAY)).toBe('3 mo');
    expect(waitWords(800 * DAY)).toBe('2.2 yr');
  });
});

const DECK: Deck = { version: 1, newPerDay: 2, cards: [
  { id: 'a', front: 'One?', back: '1' },
  { id: 'b', front: '{{c1::Paris}} is the capital of {{c2::France::a country}}' },
  { id: 'c', front: 'Three?', back: '3' },
] };

describe('A deck', () => {
  it('reads and writes back the same, a card a line', () => {
    const text = writeDeck(DECK);
    expect(text.split('\n').filter((l) => l.includes('"id"'))).toHaveLength(3);
    expect(parseDeck(text)).toEqual({ deck: DECK });
    expect(parseDeck('{"cards":[{"id":"x.y","front":"no"},{"front":"no id"},{"id":"ok","front":"f","picture":"../a.png"}]}')).toEqual({ deck: { version: 1, cards: [{ id: 'ok', front: 'f' }] } });
  });
  it('is the same new from the host as from the window', async () => {
    const fs = await import('node:fs');
    const source = fs.readFileSync(new URL('../../../../../../crates/mobius-workspace/src/notes.rs', import.meta.url), 'utf8');
    const body = source.slice(source.indexOf('pub fn cards_starter'), source.indexOf('.to_owned()', source.indexOf('pub fn cards_starter')));
    const text = [...body.matchAll(/^\s*"((?:[^"\\]|\\.)*)",?$/gm)].map((m) => JSON.parse(`"${m[1]}"`) as string).join('');
    expect(text).toBe(writeDeck(starterDeck()));
  });
  it('keeps its own desired retention, which brings cards back sooner when higher', () => {
    const d: Deck = { version: 1, newPerDay: 5, retention: 0.95, cards: [{ id: 'a', front: 'q' }] };
    expect(parseDeck(writeDeck(d))).toEqual({ deck: d });
    expect(writeDeck({ ...d, retention: undefined })).not.toContain('retention');
    expect(parseDeck('{"retention":2,"cards":[]}')).toEqual({ deck: { version: 1, retention: 0.97, cards: [] } });
    expect(parseDeck('{"retention":0.9,"cards":[]}')).toEqual({ deck: { version: 1, cards: [] } });
    const usual = rate(rate([], 'a', 3, T0), 'a', 3, T0 + 3 * DAY);
    const sure = rate(rate([], 'a', 3, T0, 0.95), 'a', 3, T0 + 3 * DAY, 0.95);
    expect(sure[1]!.memory.due).toBeLessThan(usual[1]!.memory.due);
    expect(intervalDays(20, 0.8)).toBeGreaterThan(intervalDays(20, 0.97));
  });
  it('makes each cloze blank its own card, hiding only that one', () => {
    expect(itemsOf(DECK).map((i) => i.key)).toEqual(['a', 'b.c1', 'b.c2', 'c']);
    expect(clozeNumbers(DECK.cards[1]!.front)).toEqual([1, 2]);
    expect(clozeParts(DECK.cards[1]!.front, 2, false)).toEqual([{ text: 'Paris' }, { text: ' is the capital of ' }, { text: '[a country]', blank: true }]);
    expect(clozeParts(DECK.cards[1]!.front, 1, true)[0]).toEqual({ text: 'Paris', blank: true });
    expect(plainFront(DECK.cards[1]!.front)).toBe('Paris is the capital of France');
  });
});

describe('Today', () => {
  it('shows new cards up to the day limit, then what comes due, forgotten ones first', () => {
    let log = rate([], 'a', 3, T0);
    // Two new a day: one begun today, so one more new card.
    let t = today(DECK, log, T0 + 1000);
    expect(t.queue.map((i) => i.key)).toEqual(['b.c1']);
    expect(t.fresh).toBe(1);
    log = rate(log, 'b.c1', 1, T0 + 2000);
    // Forgotten: back within the learn-ahead window when nothing else is left.
    t = today(DECK, log, T0 + 3000);
    expect(t.queue.map((i) => i.key)).toEqual(['b.c1']);
    expect(t.learning).toBe(0);
    t = today(DECK, log, T0 + 11 * 60_000);
    expect(t.learning).toBe(1);
    // Three days on: the forgotten blank first, then card a now due, then two new cards again.
    t = today(DECK, log, T0 + 3 * DAY + 1000);
    expect(t.queue.map((i) => i.key)).toEqual(['b.c1', 'a', 'b.c2', 'c']);
    expect(t.learning).toBe(1);
    expect(t.due).toBe(1);
    expect(t.fresh).toBe(2);
  });
  it('keeps every review in a CSV that reads back the same', () => {
    const log = rate(rate([], 'a', 3, T0), 'b.c2', 4, T0 + 5000);
    const back = readReviews(writeReviews(log));
    expect(back.map((r) => [r.key, r.at, r.rating, r.memory.due, r.memory.reps])).toEqual(log.map((r) => [r.key, r.at, r.rating, r.memory.due, r.memory.reps]));
    expect(back[0]!.memory.stability).toBeCloseTo(log[0]!.memory.stability, 3);
    expect(readReviews('nonsense\n1,2')).toEqual([]);
  });
  it('forecasts the coming week', () => {
    const log = rate(rate([], 'a', 3, T0), 'c', 2, T0);
    const days = forecast(DECK, log, T0, 7);
    expect(days.reduce((a, b) => a + b, 0)).toBe(2);
    expect(days[3]).toBeGreaterThanOrEqual(1);
  });
});

describe('progress', () => {
  const day = 86_400_000;
  const noon = new Date(2026, 11, 10, 12).getTime();
  const at = (daysBack: number, key = 'c1', rating: 1 | 2 | 3 | 4 = 3, lapses = 0) => ({ key, at: noon - daysBack * day, rating, memory: { stability: 3, difficulty: 5, last: noon - daysBack * day, due: noon, reps: 1, lapses } });
  it('counts days in a row up to today, or yesterday while today has none', async () => {
    const { streak } = await import('./cards-format');
    expect(streak([at(0), at(1), at(2), at(4)], noon)).toBe(3);
    expect(streak([at(1), at(2)], noon)).toBe(2);
    expect(streak([at(3)], noon)).toBe(0);
  });
  it('counts reviews a day, oldest first, and finds the cards forgotten most', async () => {
    const { hardest, reviewsPerDay } = await import('./cards-format');
    const days = reviewsPerDay([at(0), at(0), at(2), at(40)], noon, 5);
    expect(days).toEqual([0, 0, 1, 0, 2]);
    const deck = { version: 1 as const, cards: [{ id: 'c1', front: 'a' }, { id: 'c2', front: '{{c1::b}} and {{c2::c}}' }] };
    const list = [at(3, 'c1', 1, 0), at(2, 'c2.c2', 1, 2), at(1, 'c1', 1, 1)];
    expect(hardest(deck, list).map((h) => [h.item.key, h.lapses])).toEqual([['c2.c2', 2], ['c1', 1]]);
  });
});
