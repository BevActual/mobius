/**
 * Cards (docs/design/new-apps.md): a deck is `cards/<folder>/<deck>.json`, its review history one CSV beside it
 * (`<deck> files/reviews.csv`, a row a review) and its pictures in the same files folder. Format, for people and for
 * Mobius (docs/agent/cards.md):
 *
 *   { "version": 1, "newPerDay": 20, "retention": 0.9,
 *     "cards": [ { "id": "c1", "front": "Capital of France?", "back": "Paris" },
 *                { "id": "c2", "front": "{{c1::Mitochondria}} make the cell's {{c2::energy}}" } ] }
 *
 * A front with {{c1::…}} is a cloze: each number is its own card to learn, the rest of the text shown around the
 * blank. A card's `picture` is a file in the deck's files folder, shown with the front. Where a card is in its
 * learning lives only in the history, never in the deck, so changing the cards never loses a schedule. `retention`
 * (0.7 to 0.97, 0.9 when left out) is how sure you want to be of remembering a card when it comes back (FSRS's desired
 * retention): higher brings cards back sooner.
 */
import { parseCsv } from '../../money/money-format';
import { RETENTION, review, type Memory, type Rating } from './fsrs';
import { apartId } from '../../../common/basics/apart-id';

export interface Card { id: string; front: string; back?: string; picture?: string; tags?: string[] }
export interface Deck { version: 1; newPerDay?: number; retention?: number; cards: Card[] }
/** One thing to learn: a plain card, or one blank of a cloze card. */
export interface Item { key: string; card: Card; cloze?: number }
export interface Review { key: string; at: number; rating: Rating; memory: Memory }

export const NEW_PER_DAY = 20;
/** The retention a deck may ask for, as Anki's FSRS allows (0.7 to 0.97). */
export const RETENTIONS = [0.8, 0.85, 0.9, 0.93, 0.95, 0.97] as const;
export const retentionOf = (d: Deck): number => d.retention ?? RETENTION;
const str = (v: unknown, or = ''): string => (typeof v === 'string' ? v : or);

export function parseDeck(text: string): { deck: Deck } | { problem: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { problem: 'This deck is not JSON.' }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { problem: 'This deck is not a JSON object.' };
  const r = raw as Record<string, unknown>;
  const seen = new Set<string>();
  const cards = (Array.isArray(r.cards) ? r.cards : []).flatMap((x): Card[] => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    const id = str(o.id).trim();
    if (!id || seen.has(id) || id.includes('.') || id.includes(',')) return [];
    seen.add(id);
    const c: Card = { id, front: str(o.front) };
    if (str(o.back)) c.back = str(o.back);
    if (str(o.picture) && !/[\\/]/.test(str(o.picture))) c.picture = str(o.picture);
    if (Array.isArray(o.tags)) { const tags = o.tags.filter((t): t is string => typeof t === 'string' && !!t.trim()); if (tags.length) c.tags = tags; }
    return [c];
  });
  const deck: Deck = { version: 1, cards };
  const n = r.newPerDay;
  if (typeof n === 'number' && Number.isFinite(n) && n >= 0 && Math.round(n) !== NEW_PER_DAY) deck.newPerDay = Math.min(9999, Math.round(n));
  const r2 = r.retention;
  if (typeof r2 === 'number' && Number.isFinite(r2) && r2 !== RETENTION) deck.retention = Math.round(Math.min(0.97, Math.max(0.7, r2)) * 100) / 100;
  return { deck };
}

/** The deck's file text: one card a line, so a change reads as one line in history. */
export function writeDeck(d: Deck): string {
  const cards = d.cards.length ? `[\n${d.cards.map((c) => `    ${JSON.stringify(c)}`).join(',\n')}\n  ]` : '[]';
  return `{\n  "version": 1,${d.newPerDay !== undefined ? `\n  "newPerDay": ${d.newPerDay},` : ''}${d.retention !== undefined ? `\n  "retention": ${d.retention},` : ''}\n  "cards": ${cards}\n}\n`;
}

/** What a new deck holds, as `cards_starter` in crates/mobius-workspace/src/notes.rs writes it (a test checks). */
export function starterDeck(): Deck {
  return { version: 1, cards: [
    { id: 'c1', front: 'What does a card ask?', back: 'Its front. Its answer is on the back.' },
    { id: 'c2', front: 'A cloze hides {{c1::a word}} in a sentence.' },
  ] };
}

/** A deck holding these cards, each a front with its back or a line with a blank (starts.ts). */
export const startedDeck = (cards: readonly (readonly [front: string, back?: string])[]): Deck => ({ version: 1, cards: cards.map(([front, back], i) => ({ id: `c${i + 1}`, front, ...(back ? { back } : {}) })) });

export function newCardId(d: Deck): string {
  const used = new Set(d.cards.map((c) => c.id));
  return apartId('c', d.cards.length + 1, used);
}

const CLOZE = /\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g;
/** The blanks a cloze front has, by number, in order. */
export function clozeNumbers(front: string): number[] {
  return [...new Set([...front.matchAll(CLOZE)].map((m) => Number(m[1])).filter((n) => n > 0))].sort((a, b) => a - b);
}
/** What there is to learn in the deck: each plain card once, each blank of a cloze card once. */
export function itemsOf(d: Deck): Item[] {
  return d.cards.flatMap((card): Item[] => {
    const ns = clozeNumbers(card.front);
    return ns.length ? ns.map((n) => ({ key: `${card.id}.c${n}`, card, cloze: n })) : card.front.trim() ? [{ key: card.id, card }] : [];
  });
}
/**
 * A cloze front as parts to show: the asked blank hidden (`[…]`, or its hint) until the answer shows, then marked;
 * the other blanks shown as plain text.
 */
export function clozeParts(front: string, n: number, shown: boolean): { text: string; blank?: boolean }[] {
  const out: { text: string; blank?: boolean }[] = [];
  let at = 0;
  for (const m of front.matchAll(CLOZE)) {
    if (m.index! > at) out.push({ text: front.slice(at, m.index) });
    out.push(Number(m[1]) === n ? { text: shown ? m[2]! : `[${m[3] || '…'}]`, blank: true } : { text: m[2]! });
    at = m.index! + m[0].length;
  }
  if (at < front.length) out.push({ text: front.slice(at) });
  return out;
}
/** The words of a front with its cloze marks taken out, for lists and search. */
export const plainFront = (front: string): string => front.replace(CLOZE, (_m, _n, word: string) => word);

// ---- History -------------------------------------------------------------------------------------------------------

const HEAD = ['card', 'reviewed', 'rating', 'stability', 'difficulty', 'due', 'reps', 'lapses'];
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
export function readReviews(text: string): Review[] {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const col = (name: string) => rows[0]!.indexOf(name);
  const [k, a, r, s, d, due, reps, lapses] = HEAD.map(col);
  if ([k, a, r, s, d, due].some((i) => i === undefined || i < 0)) return [];
  return rows.slice(1).flatMap((row): Review[] => {
    const at = Date.parse(row[a!] ?? '');
    const rating = Number(row[r!]);
    const memory: Memory = { stability: Number(row[s!]), difficulty: Number(row[d!]), last: at, due: Date.parse(row[due!] ?? ''), reps: Number(row[reps!] ?? 0) || 0, lapses: Number(row[lapses!] ?? 0) || 0 };
    if (!row[k!] || !Number.isFinite(at) || ![1, 2, 3, 4].includes(rating) || !Number.isFinite(memory.stability) || !Number.isFinite(memory.difficulty) || !Number.isFinite(memory.due)) return [];
    return [{ key: row[k!]!, at, rating: rating as Rating, memory }];
  });
}
export function writeReviews(list: readonly Review[]): string {
  const rows = list.map((v) => [v.key, iso(v.at), String(v.rating), v.memory.stability.toFixed(4), v.memory.difficulty.toFixed(4), iso(v.memory.due), String(v.memory.reps), String(v.memory.lapses)]);
  return [HEAD, ...rows].map((r) => r.join(',')).join('\n') + '\n';
}
/** Where each item is now: its latest review's memory. */
export function memories(list: readonly Review[]): Map<string, Memory> {
  const out = new Map<string, Memory>();
  for (const v of list) out.set(v.key, v.memory);
  return out;
}
/** A review added: the item's memory after rating it at `now`. */
export function rate(list: readonly Review[], key: string, rating: Rating, now: number, retention: number = RETENTION): Review[] {
  const prev = memories(list).get(key) ?? null;
  return [...list, { key, at: now, rating, memory: review(prev, rating, now, retention) }];
}

// ---- Today ---------------------------------------------------------------------------------------------------------

const startOfDay = (now: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); };
/** Cards come back early within this long when nothing else is left (as Anki's "learn ahead"). */
export const AHEAD_MS = 20 * 60_000;

export interface Today { queue: Item[]; due: number; fresh: number; learning: number; next: number | null }
/**
 * What to study now: cards forgotten this session first (when their few minutes are up), then cards due, oldest
 * first, then new cards in deck order up to the day's new-card limit, less those already begun today.
 */
export function today(d: Deck, list: readonly Review[], now: number): Today {
  const mem = memories(list);
  const items = itemsOf(d);
  const dayStart = startOfDay(now);
  const firstSeen = new Map<string, number>();
  for (const v of list) if (!firstSeen.has(v.key)) firstSeen.set(v.key, v.at);
  const begunToday = [...firstSeen.values()].filter((t) => t >= dayStart).length;
  const room = Math.max(0, (d.newPerDay ?? NEW_PER_DAY) - begunToday);
  const learning = items.filter((i) => { const m = mem.get(i.key); return m && m.due <= now && m.due - m.last < 86_400_000; });
  const due = items.filter((i) => { const m = mem.get(i.key); return m && m.due <= now && m.due - m.last >= 86_400_000; });
  const byDue = (a: Item, b: Item) => mem.get(a.key)!.due - mem.get(b.key)!.due;
  const fresh = items.filter((i) => !mem.has(i.key)).slice(0, room);
  let queue = [...learning.sort(byDue), ...due.sort(byDue), ...fresh];
  const later = items.map((i) => mem.get(i.key)?.due).filter((t): t is number => t !== undefined && t > now);
  if (!queue.length) {
    const soon = items.filter((i) => { const m = mem.get(i.key); return m && m.due > now && m.due - now <= AHEAD_MS; }).sort(byDue);
    queue = soon;
  }
  return { queue, due: due.length, fresh: fresh.length, learning: learning.length, next: later.length ? Math.min(...later) : null };
}

/** How many cards come back on each of the next `days` days (today first, counting what is due now). */
export function forecast(d: Deck, list: readonly Review[], now: number, days = 7): number[] {
  const mem = memories(list);
  const dayStart = startOfDay(now);
  const out = Array.from({ length: days }, () => 0);
  for (const i of itemsOf(d)) {
    const m = mem.get(i.key);
    if (!m) continue;
    const n = Math.max(0, Math.floor((m.due - dayStart) / 86_400_000));
    if (n < days) out[n]! += 1;
  }
  return out;
}

// ---- Progress ------------------------------------------------------------------------------------------------------

/** Days in a row with at least one review, ending today (or yesterday, while today has none yet). */
export function streak(list: readonly Review[], now: number): number {
  const days = new Set(list.map((v) => startOfDay(v.at)));
  let day = startOfDay(now);
  if (!days.has(day)) day = startOfDay(day - 43_200_000);
  let n = 0;
  while (days.has(day)) { n += 1; day = startOfDay(day - 43_200_000); }
  return n;
}
/** Reviews on each of the last `days` days, oldest first, today last. */
export function reviewsPerDay(list: readonly Review[], now: number, days = 30): number[] {
  const out = Array.from({ length: days }, () => 0);
  const today0 = startOfDay(now);
  for (const v of list) {
    // Days counted by calendar, so a change of clocks does not move a review to another day.
    const back = Math.round((today0 - startOfDay(v.at)) / 86_400_000);
    if (back >= 0 && back < days) out[days - 1 - back]! += 1;
  }
  return out;
}
/** The items forgotten most (Again on a card already learned once), most first; at most `n`, only those forgotten. */
export function hardest(d: Deck, list: readonly Review[], n = 5): { item: Item; lapses: number }[] {
  const mem = memories(list);
  return itemsOf(d).map((item) => ({ item, lapses: mem.get(item.key)?.lapses ?? 0 })).filter((x) => x.lapses > 0).sort((a, b) => b.lapses - a.lapses).slice(0, n);
}
