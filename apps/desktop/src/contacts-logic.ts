/**
 * Contacts' reckoning (docs/design/contacts-app.md): which people a place shows, birthdays coming up, people who are
 * likely the same person, and one card made from several. No React here, so it is tested on its own.
 */
import type { Contact, ContactDraft, ContactValue } from '@mobius/shared';

/** `all`, `birthdays` (the next 30 days), `duplicates`, `suggested` (people you write to, from Mail), a book
 * (`book:<name>`) or a group (`group:<name>`). */
export type ContactsPlace = 'all' | 'birthdays' | 'duplicates' | 'suggested' | `book:${string}` | `group:${string}`;

export const keyOf = (c: Pick<Contact, 'book' | 'id'>) => `${c.book}/${c.id}`;

/** The letters on a round mark when there is no photo: first and last name's initials. */
export function initialsOf(name: string): string {
  const words = name.replace(/[<>()"]/g, ' ').split(/\s+/).filter((w) => /\p{L}|\p{N}/u.test(w));
  if (words.length === 0) return '?';
  const first = [...(words[0] ?? '')][0] ?? '';
  const last = words.length > 1 ? [...(words[words.length - 1] ?? '')][0] ?? '' : '';
  return (first + last).toUpperCase();
}

/** The digits to dial for a number as it is written on a card: no spaces or dashes, and no extension, which would be dialed as part of it. */
export function dialOf(phone: string): string {
  const main = phone.replace(/\(0\)/g, '').split(/\s*(?:;|,|#|x|ext)/i)[0]!;
  return (main.trim().startsWith('+') ? '+' : '') + main.replace(/\D/g, '');
}

/** Starts a call in the computer's own app for calls; what went wrong, or ''. */
export async function callThem(phone: string): Promise<string> {
  const done = await window.mobius.contacts?.call(dialOf(phone)).catch(() => null);
  return !done ? 'The call did not start.' : 'message' in done ? done.message : '';
}

/** What a row says under the name: job and company, else the first email, else the first phone. */
export function subOf(c: Contact): string {
  const work = [c.title, c.org].filter(Boolean).join(', ');
  return work || c.emails[0]?.value || c.phones[0]?.value || '';
}

/** The letter a person is filed under in the list: the name's first letter, or `#`. */
export function letterOf(name: string): string {
  const first = name.trim().normalize('NFD').replace(/\p{M}/gu, '').charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : '#';
}

/** Days from `now` (local day) to the next birthday, 0 being today; null without a birthday. */
export function daysToBirthday(birthday: string, now: Date): number | null {
  const m = /^(?:\d{4}|-)-(\d{2})-(\d{2})$/.exec(birthday);
  if (!m) return null;
  const month = Number(m[1]) - 1;
  const day = Number(m[2]);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (const year of [today.getFullYear(), today.getFullYear() + 1, today.getFullYear() + 2]) {
    // 29 February keeps to 28 February in a year without one.
    const next = new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
    if (next >= today) return Math.round((next.getTime() - today.getTime()) / 86_400_000);
  }
  return null;
}

/** The age a person turns at their next birthday, when the year is known. */
export function turning(birthday: string, now: Date): number | null {
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(birthday);
  const days = daysToBirthday(birthday, now);
  if (!m || days === null) return null;
  const next = new Date(now.getTime() + days * 86_400_000);
  return next.getFullYear() - Number(m[1]);
}

/** A birthday as words: "12 April 1985" or "1 June". */
export function birthdayWords(birthday: string): string {
  const m = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(birthday);
  if (!m) return birthday;
  const date = new Date(2000, Number(m[2]) - 1, Number(m[3]));
  const dayMonth = date.toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
  return m[1] === '-' ? dayMonth : `${dayMonth} ${m[1]}`;
}

/** Birthdays in the next `days` days, soonest first. */
export function birthdaysSoon(people: readonly Contact[], now: Date, days = 30): { contact: Contact; inDays: number }[] {
  return people
    .map((contact) => ({ contact, inDays: daysToBirthday(contact.birthday, now) }))
    .filter((b): b is { contact: Contact; inDays: number } => b.inDays !== null && b.inDays <= days)
    .sort((a, b) => a.inDays - b.inDays || a.contact.name.localeCompare(b.contact.name));
}

const digits = (phone: string) => phone.replace(/\D/g, '').slice(-9);
const plainName = (name: string) => name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * People who are likely the same person: the same email address, the same phone number (its last nine digits, so
 * +44 7700 900123 and 07700 900123 match), or the same name. Each set has two or more, in list order.
 */
export function duplicates(people: readonly Contact[]): Contact[][] {
  const parent = people.map((_, i) => i);
  const find = (i: number): number => { const up = parent[i] ?? i; return up === i ? i : (parent[i] = find(up)); };
  const join = (a: number, b: number) => { parent[find(a)] = find(b); };
  const seen = new Map<string, number>();
  people.forEach((c, i) => {
    const keys = [
      ...c.emails.map((e) => `e:${e.value.toLowerCase()}`),
      ...c.phones.map((p) => digits(p.value)).filter((d) => d.length >= 7).map((d) => `p:${d}`),
      ...(plainName(c.name).includes(' ') ? [`n:${plainName(c.name)}`] : []),
    ];
    for (const k of keys) {
      const was = seen.get(k);
      if (was === undefined) seen.set(k, i); else join(i, was);
    }
  });
  const sets = new Map<number, Contact[]>();
  people.forEach((c, i) => { const r = find(i); sets.set(r, [...(sets.get(r) ?? []), c]); });
  return [...sets.values()].filter((s) => s.length > 1);
}

const fieldCount = (c: Contact) => c.emails.length + c.phones.length + c.addresses.length + c.urls.length + [c.org, c.title, c.note, c.birthday, c.photo].filter(Boolean).length;

/** Which of a set to keep: the one with most filled in (the first of those). */
export function keeperOf(set: readonly [Contact, ...Contact[]] | readonly Contact[]): Contact {
  const [head, ...rest] = set;
  if (!head) throw new Error('an empty set has no keeper');
  return rest.reduce((best, c) => (fieldCount(c) > fieldCount(best) ? c : best), head);
}

function together(lists: readonly ContactValue[][], same: (v: string) => string): ContactValue[] {
  const out: ContactValue[] = [];
  for (const list of lists) for (const v of list) if (!out.some((o) => same(o.value) === same(v.value))) out.push(v);
  return out.slice(0, 20);
}

/**
 * The keeper's card with what the others add: every email, phone, address and website once, groups joined, notes
 * joined, and the keeper's own name, company, title, birthday and photo, else the first other one that has them.
 */
export function mergedDraft(keeper: Contact, others: readonly Contact[]): ContactDraft {
  const all = [keeper, ...others];
  const first = (pick: (c: Contact) => string) => all.map(pick).find(Boolean) ?? '';
  const notes: string[] = [];
  for (const c of all) if (c.note.trim() && !notes.includes(c.note.trim())) notes.push(c.note.trim());
  const groups: string[] = [];
  for (const c of all) for (const g of c.groups) if (!groups.some((x) => x.toLowerCase() === g.toLowerCase())) groups.push(g);
  return {
    name: keeper.name || first((c) => c.name),
    emails: together(all.map((c) => c.emails), (v) => v.toLowerCase()),
    phones: together(all.map((c) => c.phones), (v) => digits(v) || v),
    addresses: together(all.map((c) => c.addresses), (v) => v.toLowerCase().replace(/\s+/g, ' ')),
    urls: together(all.map((c) => c.urls), (v) => v.toLowerCase().replace(/\/$/, '')),
    org: first((c) => c.org),
    title: first((c) => c.title),
    birthday: first((c) => c.birthday),
    note: notes.join('\n\n').slice(0, 10_000),
    groups: groups.slice(0, 20),
    photo: first((c) => c.photo),
  };
}

/** Every group anyone is in, A to Z, with how many are in it. */
export function groupsOf(people: readonly Contact[]): { name: string; count: number }[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const c of people) for (const g of c.groups) {
    const k = g.toLowerCase();
    const was = counts.get(k);
    counts.set(k, { name: was?.name ?? g, count: (was?.count ?? 0) + 1 });
  }
  return [...counts.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Who a place shows, matching the words typed: every word in the name, an email, the company, a phone's digits or a group. */
export function shownIn(people: readonly Contact[], place: ContactsPlace, query: string, now: Date): Contact[] {
  let list: Contact[];
  if (place === 'birthdays') list = birthdaysSoon(people, now).map((b) => b.contact);
  else if (place === 'duplicates') list = duplicates(people).flat();
  else if (place.startsWith('book:')) list = people.filter((c) => c.book === place.slice(5));
  else if (place.startsWith('group:')) { const g = place.slice(6).toLowerCase(); list = people.filter((c) => c.groups.some((x) => x.toLowerCase() === g)); }
  else list = [...people];
  const words = plainName(query).split(' ').filter(Boolean);
  const dial = query.replace(/\D/g, '');
  if (!words.length) return list;
  return list.filter((c) => {
    const hay = plainName([c.name, c.org, c.title, ...c.emails.map((e) => e.value), ...c.groups].join(' '));
    return words.every((w) => hay.includes(w)) || (dial.length >= 4 && c.phones.some((p) => p.value.replace(/\D/g, '').includes(dial)));
  });
}

/** Every field of a card, as an edit form holds them. */
export type EditDraft = Omit<Required<ContactDraft>, 'emails' | 'phones' | 'addresses' | 'urls' | 'related'> & { emails: ContactValue[]; phones: ContactValue[]; addresses: ContactValue[]; urls: ContactValue[]; related: ContactValue[] };

/** The draft a card's fields make, for an edit form to start from. */
export function draftOf(c: Contact): EditDraft {
  return { name: c.name, emails: c.emails, phones: c.phones, org: c.org, title: c.title, note: c.note, birthday: c.birthday, addresses: c.addresses, urls: c.urls, groups: c.groups, photo: c.photo, nickname: c.nickname ?? '', anniversary: c.anniversary ?? '', related: c.related ?? [] };
}

/** A field's value as text to compare, whatever order an object's keys come in. */
const same = (v: unknown): string => JSON.stringify(Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? [(x as ContactValue).value, (x as ContactValue).label] : x)) : v);

/** Only the fields an edit changed, so a card's untouched lines stay exactly as they were. */
export function changedFields(before: Contact, after: EditDraft): ContactDraft {
  const was = draftOf(before);
  const out: ContactDraft = {};
  for (const k of Object.keys(after) as (keyof ContactDraft)[]) {
    if (same(after[k]) !== same(was[k])) (out as Record<string, unknown>)[k] = after[k];
  }
  return out;
}

/** Someone you write to, from Mail's Sent. */
export interface Correspondent { email: string; name: string; count: number; lastMs: number }

/**
 * People to suggest adding: ones you have written to at least `least` times whose address is on no card and who were
 * not put aside with Not now. Most written to first, as Mail gives them.
 */
export function suggestionsFrom(found: readonly Correspondent[], people: readonly Contact[], notNow: readonly string[], least = 2): Correspondent[] {
  const known = new Set(people.flatMap((p) => p.emails.map((e) => e.value.trim().toLowerCase())));
  const aside = new Set(notNow.map((e) => e.toLowerCase()));
  return found.filter((c) => c.count >= least && !known.has(c.email.toLowerCase()) && !aside.has(c.email.toLowerCase())).slice(0, 200);
}

/** A name for someone known only by an address: what Mail had, else the address's first part in words. */
export function nameFromEmail(c: Pick<Correspondent, 'email' | 'name'>): string {
  if (c.name.trim() && !c.name.includes('@')) return c.name.trim();
  const local = c.email.split('@')[0] ?? '';
  return local.split(/[._-]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') || c.email;
}

/** Years since a date (`YYYY-MM-DD`) on its day this year or next: "12 years" for an anniversary; null without a year. */
export function yearsOn(date: string, now: Date): number | null {
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(date);
  const days = daysToBirthday(date, now);
  if (!m || days === null) return null;
  return new Date(now.getTime() + days * 86_400_000).getFullYear() - Number(m[1]);
}

/** Countries that keep one time, by their calling code. One with several (+1, +7, +61) is left out rather than guessed. */
const ZONES: Record<string, string> = {
  20: 'Africa/Cairo', 27: 'Africa/Johannesburg', 30: 'Europe/Athens', 31: 'Europe/Amsterdam', 32: 'Europe/Brussels', 33: 'Europe/Paris', 34: 'Europe/Madrid', 36: 'Europe/Budapest', 39: 'Europe/Rome',
  40: 'Europe/Bucharest', 41: 'Europe/Zurich', 43: 'Europe/Vienna', 44: 'Europe/London', 45: 'Europe/Copenhagen', 46: 'Europe/Stockholm', 47: 'Europe/Oslo', 48: 'Europe/Warsaw', 49: 'Europe/Berlin',
  63: 'Asia/Manila', 65: 'Asia/Singapore', 66: 'Asia/Bangkok', 81: 'Asia/Tokyo', 82: 'Asia/Seoul', 84: 'Asia/Ho_Chi_Minh', 86: 'Asia/Shanghai', 90: 'Europe/Istanbul', 91: 'Asia/Kolkata', 92: 'Asia/Karachi',
  233: 'Africa/Accra', 234: 'Africa/Lagos', 254: 'Africa/Nairobi', 353: 'Europe/Dublin', 358: 'Europe/Helsinki', 420: 'Europe/Prague', 852: 'Asia/Hong_Kong', 971: 'Asia/Dubai', 972: 'Asia/Jerusalem',
};
/**
 * What time it is where someone's phone is from, when that is not the time here: "6:30 AM", with the weekday when it is
 * another day there. Null when the number does not say, or the time is the same.
 */
export function timeThere(phones: readonly { value: string }[], now: Date): string | null {
  for (const { value } of phones) {
    const digits = /^\s*(?:\+|00)([\d\s().-]+)$/.exec(value)?.[1]?.replace(/\D/g, '') ?? '';
    const zone = ZONES[digits.slice(0, 3)] ?? ZONES[digits.slice(0, 2)];
    if (!zone) continue;
    const say = (timeZone?: string) => now.toLocaleString('en-CA', { hour12: false, weekday: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', ...(timeZone ? { timeZone } : {}) });
    if (say(zone) === say()) return null;
    const otherDay = now.toLocaleDateString('en-CA', { timeZone: zone }) !== now.toLocaleDateString('en-CA');
    return now.toLocaleTimeString(undefined, { timeZone: zone, hour: 'numeric', minute: '2-digit', ...(otherDay ? { weekday: 'long' } : {}) });
  }
  return null;
}

/** A card as Mobius is told of it while it is open: who they are and how to write to them. Phone numbers and postal addresses stay out until they are asked for. */
export function cardWords(c: Contact): string {
  const lines: [string, string | undefined][] = [
    ['Name', c.name], ['Called', c.nickname], ['Work', [c.title, c.org].filter(Boolean).join(', ')], ['Email', c.emails.map((e) => (e.label ? `${e.value} (${e.label})` : e.value)).join(', ')],
    ['Birthday', c.birthday], ['Groups', c.groups.join(', ')], ['Note', c.note],
  ];
  const held = [c.phones.length ? 'phone numbers' : '', c.addresses.length ? 'postal addresses' : ''].filter(Boolean).join(' and ');
  return [`A person in my contacts. Their id is ${c.id}, in the book ${c.book}.`, ...lines.flatMap(([k, v]) => (v ? [`${k}: ${v}`] : [])), ...(held ? [`The card also has ${held}: contacts.search has them.`] : [])].join('\n');
}
