import { daysNamed, quotedIn, saidTimes } from '../../common/time/said-times';
import { isoDay } from '../../common/time/calendar-view';
import { simple, type City } from '../../common/earth/earth';
import { splitBody } from './mail-body';

/**
 * An email at a glance (docs/design/mail.md): the days, amounts and cities it says, each with the words around it. Found on
 * this computer by rule, so nothing in it is a guess of a model's and nothing is sent anywhere. Sums are never made.
 */
export interface Fact { /** Where its words stand in the text. */ from: number; to: number; words: string; /** What the sentence says about it. */ about: string }
export interface DayFact extends Fact { /** Local; a day alone has no clock time. */ start: string; end: string }
export interface SumFact extends Fact { /** The email itself calls it the total. */ total: boolean; /** The word that keeps it from being exact: "about" €120. */ near: string }
export interface CityFact extends Fact { city: City }
export interface MailFacts { days: DayFact[]; sums: SumFact[]; cities: CityFact[]; /** Cities the email goes between, as places in `cities`. */ ways: [number, number][] }

const MOST = 6;
const NUMBER = '\\d{1,3}(?:[,.\\u00a0 ]\\d{3})*(?:[.,]\\d{2})?(?![\\d%])|\\d+(?:[.,]\\d{1,2})?(?![\\d%])';
const CODE = 'USD|EUR|GBP|CAD|AUD|CHF|SEK|NOK|DKK|PLN|JPY';
const SUM = new RegExp(`(?<![\\w.])(?:(?:US|CA|AU|A|C)?[$€£¥]\\s?(?:${NUMBER})|(?:${CODE})\\s(?:${NUMBER})|(?:${NUMBER})\\s?(?:€|£|(?:${CODE})\\b))`, 'g');

/** How far a sentence is looked for on each side, so a statement of thousands of lines opens as fast as a short email. */
const REACH = 600;
/** Where the sentence, the line of a list, or the part of a sentence that a fact stands in begins and ends. */
function around(text: string, from: number, to: number): [number, number] {
  const base = Math.max(0, from - REACH), before = text.slice(base, from), after = text.slice(to, to + REACH);
  const start = base + Math.max(0, ...[...before.matchAll(/[.!?;](?=["'”’)]*\s)["'”’)]*\s+|\n\s*\n|\n(?=\s*(?:[-•*·–]|\d+[.)])\s)|,\s+(?:and|then|but)\s+/g)].map((m) => m.index + m[0].length));
  const end = /[.!?;](?=["'”’)]*(?:\s|$))|\n\s*\n|\n\s*(?:[-•*·–]|\d+[.)])\s|,\s+(?:and|then|but)\s/.exec(after);
  // Mail cuts its lines anywhere; a short line is one of its own ("Hotel: €280"), unless the one before it was cut there.
  const line = after.indexOf('\n'), whole = text.lastIndexOf('\n', from - 1) + 1, cut = whole > 0 && whole - 1 - (text.lastIndexOf('\n', whole - 2) + 1) >= 55;
  const short = line >= 0 && !cut && to + line - whole < 50;
  return [short ? Math.max(start, whole) : start, to + Math.min(end ? end.index : after.length, short ? line : after.length)];
}

/** A day only asked about ("if Monday suits you", "Tuesday or Wednesday?") is not one the email says. */
const wondered = (text: string, d: { from: number; to: number }): boolean => { const [a, b] = around(text, d.from, d.to); return text[b] === '?' || /\b(?:if|whether|or|instead)\b/i.test(text.slice(a, b)); };

const LOOSE = '(?:on|at|from|to|by|for|of|is|are|was|the|this|next|until|till|and|in|costs?|comes? to|:|,|-|–|—|\\(|\\)|•|\\*|·|@|\\|)';
/** What is said about it: its sentence without the fact itself and the small words left hanging where it was. */
function aboutIt(text: string, from: number, to: number, others: readonly { from: number; to: number }[] = []): string {
  let [a, b] = around(text, from, to);
  // Two amounts in one sentence are two things: each has the words on its own side ("the flights are €312 and the hotel is €228").
  for (const o of others) if (o.to <= from && o.to > a) a = o.to; else if (o.from >= to && o.from < b) b = to + Math.max(0, text.slice(to, o.from).search(/\s+(?:and|plus|or)\s|[,;]/));
  const join = (s: string) => s.replace(/\s+/g, ' ');
  const before = join(text.slice(a, from)).replace(/^\s*(?:,\s*)?(?:and|plus|or)\s+/i, '').replace(/\s+(?:about|around|roughly|approximately|up to|under|over|at least|at most|only)\s*$/i, '').replace(new RegExp(`(?:\\s*(?<!\\w)${LOOSE}(?!\\w)\\s*)+$`, 'i'), ''), after = join(text.slice(to, b)).replace(new RegExp(`^(?:\\s*(?<!\\w)(?:${LOOSE.slice(3, -1)})(?!\\w)\\s*)+(?=\\s*$)|^[\\s,:)–—-]+`, 'i'), '');
  const said = `${before} ${after}`.replace(/\s+/g, ' ').replace(/^[\s\-•*·–,:]+|[\s,:–-]+$/g, '').trim();
  return said ? said[0]!.toUpperCase() + said.slice(1) : '';
}

const NAME = /\p{Lu}[\p{L}'’.-]*(?:[ -](?:(?:de|da|do|del|di|la|le|el|am|upon|sur|of) )?\p{Lu}[\p{L}'’.-]*){0,3}/gu;
/** A word that says what follows is a place; without one, and no country or region after it, a name is left alone ("Nice to meet you"). */
const TOWARDS = /(?:\b(?:to|from|in|near|via|through|into|leaves?|leaving|reach(?:ing|es)?|visit(?:ing)?|around|outside|for|arriv(?:e|es|ing) (?:in|at)|depart(?:s|ing)?|flights?|trains?)\s+|[→>–—-]\s*)$/i;

/** The cities named in the text, biggest of a name first, each once. */
export function citiesIn(text: string, cities: ReadonlyMap<string, readonly City[]>, inQuote: (at: number) => boolean = () => false): { cities: CityFact[]; ways: [number, number][] } {
  const out: CityFact[] = [], told: { from: number; to: number; at: number }[] = [];
  for (const hit of text.matchAll(NAME)) {
    const said = hit[0].replace(/[.'’-]+$/, '').split(/(?<=[ -])/);
    if (inQuote(hit.index)) continue;
    // "Porto Monday" is Porto: the longest start of the words that is a city.
    for (let n = said.length; n > 0; n--) {
      const words = said.slice(0, n).join('').replace(/[ .-]+$/, ''), found = cities.get(simple(words));
      if (!found) continue;
      const from = hit.index, to = from + words.length, after = text.slice(to, to + 40);
      const where = simple(/^,\s*([\p{L} .]+)/u.exec(after)?.[1] ?? ''), there = where ? found.find((c) => [c.country, c.region].some((w) => simple(w) && where.startsWith(simple(w)))) : undefined;
      const goes = TOWARDS.test(text.slice(Math.max(0, from - 24), from)) || /^\s*(?:→|to\s+\p{Lu})/u.test(after);
      if (!there && !(goes && found[0]!.people >= 50_000)) break;
      const city = there ?? found[0]!;
      if (!out.some((o) => o.city === city)) out.push({ from, to, words, about: aboutIt(text, from, to), city });
      told.push({ from, to, at: out.findIndex((o) => o.city === city) });
      break;
    }
  }
  // "Porto to Lisbon", "Porto → Lisbon": the way goes there, wherever in the email each was named first.
  const ways = told.flatMap((b, i): [number, number][] => { const a = told[i - 1]; return a && a.at !== b.at && Math.max(a.at, b.at) < MOST && /^\s*(?:,[\p{L} ]+)?\s*(?:→|to|-|–|—)\s*$/iu.test(text.slice(a.to, b.from)) ? [[a.at, b.at]] : []; });
  return { cities: out.slice(0, MOST), ways };
}

/** Cities by their plain name, biggest first: what `citiesIn` looks names up in. */
export function byName(all: readonly City[]): Map<string, City[]> {
  const map = new Map<string, City[]>();
  for (const c of [...all].sort((a, b) => b.people - a.people)) map.set(c.plain, [...(map.get(c.plain) ?? []), c]);
  return map;
}

export function factsIn(body: string, sent: Date, cities: ReadonlyMap<string, readonly City[]>, now: Date = new Date()): MailFacts {
  const text = splitBody(body).own, inQuote = quotedIn(text), today = isoDay(now);
  const fact = (f: { from: number; to: number }, others: readonly { from: number; to: number }[] = []): Fact => {
    // "at 6:20 PM. The hotel": the stop is the sentence's.
    const to = text[f.to - 1] === '.' && /^\s*(?:\p{Lu}|$)/u.test(text.slice(f.to)) ? f.to - 1 : f.to;
    return { from: f.from, to, words: text.slice(f.from, to).replace(/\s+/g, ' '), about: aboutIt(text, f.from, to, others) };
  };
  const times = saidTimes(text, sent, now).map((t): DayFact => ({ ...fact(t), start: t.start, end: t.end }));
  const days = daysNamed(text, sent).filter((d) => d.last >= today && !inQuote(d.from) && !wondered(text, d) && !times.some((t) => d.from < t.to + 2 && t.from < d.to + 2)).map((d): DayFact => ({ ...fact(d), start: d.first, end: d.last }));
  const seen = new Set<string>();
  const all = [...times, ...days].sort((a, b) => a.start.localeCompare(b.start) || a.from - b.from).filter((d) => { const key = `${d.start} ${d.about}`; return !seen.has(key) && seen.add(key); });
  const amounts = [...text.matchAll(SUM)].filter((m) => !inQuote(m.index)).map((m) => ({ from: m.index, to: m.index + m[0].length }));
  const told = new Set<string>();
  const sums = amounts.map((m, i): SumFact => { const f = fact(m, amounts.slice(Math.max(0, i - 1), i + 2)); return { ...f, near: /(?:\b(?:about|around|roughly|approximately|up to|under|over|from|at least|at most))\s*$/i.exec(text.slice(Math.max(0, m.from - 16), m.from))?.[0].trim().toLowerCase() ?? '', total: /\b(?:total|altogether|in all|amount due|to pay)\b/i.test(f.about) }; });
  // What it comes to is kept, however many amounts come before it.
  const once = sums.filter((s) => { const key = `${s.words} ${s.about}`; return !told.has(key) && told.add(key); }), totals = once.filter((s) => s.total).slice(0, MOST);
  return { days: all.slice(0, MOST), sums: [...once.filter((s) => !s.total).slice(0, MOST - totals.length), ...totals], ...citiesIn(text, cities, inQuote) };
}

/** Whether laying it out says more at a glance than the email does: three things at least, of more than one kind, or a way between two cities. */
export const worthLaying = (f: MailFacts): boolean => f.ways.length > 0 || (f.days.length + f.sums.length + f.cities.length >= 3 && [f.days, f.sums, f.cities].filter((k) => k.length > 0).length > 1);
