import { describe, expect, it } from 'vitest';
import { readCities } from '../../common/earth/earth';
import { byName, citiesIn, factsIn, worthLaying } from './mail-facts';

const cities = byName(readCities(['Lisbon\t\tPortugal\t38.72\t-9.13\t2812000\tEurope/Lisbon\t1\t1', 'Porto\t\tPortugal\t41.15\t-8.62\t1337000\tEurope/Lisbon\t3\t0', 'Nice\t\tFrance\t43.7\t7.27\t927000\tEurope/Paris\t4\t0', 'Reading\t\tUnited Kingdom\t51.45\t-0.97\t244000\tEurope/London\t6\t0', 'Portland\tOregon\tUnited States\t45.5\t-122.6\t1875000\tAmerica/Los_Angeles\t2\t0', 'Portland\tMaine\tUnited States\t43.66\t-70.2\t200000\tAmerica/New_York\t5\t0'].join('\n')));
const sent = new Date(2027, 1, 20, 9), TRIP = `Hi Ada,

The flight from Porto to Lisbon leaves on Thursday, March 11 at 9:35 and costs €64. We see the studio on
Friday, March 12 at 10:00.

Hotel: €280
Getting around: €40
Total: €384

Sam

On Fri, Feb 19, 2027 at 9:00 AM Ada wrote:
> Is Nice in France cheaper, at €20?
`;

describe('an email at a glance', () => {
  const facts = factsIn(TRIP, sent, cities, sent);
  it('has its days in order, each with what the sentence says', () => {
    expect(facts.days.map((d) => d.start)).toEqual(['2027-03-11T09:35', '2027-03-12T10:00']);
    expect(facts.days[1]!.about).toBe('We see the studio');
  });
  it('has its amounts as written, the total last, and makes no sum', () => {
    expect(facts.sums.map((s) => [s.about, s.words])).toEqual([['The flight from Porto to Lisbon leaves on Thursday, March 11 at 9:35', '€64'], ['Hotel', '€280'], ['Getting around', '€40'], ['Total', '€384']]);
  });
  it('has the cities and the way between them, and nothing of what it quotes', () => {
    expect(facts.cities.map((c) => c.city.name)).toEqual(['Porto', 'Lisbon']);
    expect(facts.ways).toEqual([[0, 1]]);
    expect(worthLaying(facts)).toBe(true);
  });
  it('takes a name for a city only where the words say so', () => {
    const named = (t: string) => citiesIn(t, cities).cities.map((c) => `${c.city.name} ${c.city.region || c.city.country}`);
    expect(named('Nice to meet you. Reading your note now.')).toEqual([]);
    expect(named('We drive to Nice and on to Reading')).toEqual(['Nice France', 'Reading United Kingdom']);
    expect(named('The office is Portland, Maine these days')).toEqual(['Portland Maine']);
  });
  it('keeps two amounts of one sentence apart, and a way named late', () => {
    const f = factsIn('We meet in Lisbon. The flights are €312 and the hotel is €228 for three nights. Getting around is about €120. Trains from Porto to Lisbon run daily.', sent, cities, sent);
    expect(f.sums.map((s) => s.about)).toEqual(['The flights', 'The hotel for three nights', 'Getting around']);
    expect(f.sums.map((s) => s.near)).toEqual(['', '', 'about']);
    expect(f.ways.map(([a, b]) => [f.cities[a]!.words, f.cities[b]!.words])).toEqual([['Porto', 'Lisbon']]);
  });
  it('leaves out a day that is only asked about', () => {
    expect(factsIn('We open on Monday, March 1. Tell me if Tuesday suits you. Could you come on March 4?', sent, cities, sent).days.map((d) => d.start)).toEqual(['2027-03-01']);
  });
  it('leaves an email with little in it alone', () => {
    expect(worthLaying(factsIn('Lunch on Thursday at 12:30? It is €12.', sent, cities, sent))).toBe(false);
  });
  it('reads a statement of thousands of payments without holding the window, and still finds its total', () => {
    const text = `${Array.from({ length: 3000 }, (_, i) => `March ${1 + (i % 28)}, 2027  Shop ${i}  €${i + 1}.00`).join('\n')}\n\nTotal: €4,501,500.00\n`, began = performance.now();
    const facts = factsIn(text, sent, cities, sent);
    expect(facts.sums).toHaveLength(6);
    expect(facts.sums.at(-1)!.words).toBe('€4,501,500.00');
    expect(performance.now() - began).toBeLessThan(1000);
  });
});
